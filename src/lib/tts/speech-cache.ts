/**
 * 服务端语音合成缓存：按「服务商 + 接口地址 + 模型 + 音色 + 语气 + 文本」的哈希缓存合成结果，
 * 同一段讲解只调用一次服务商；改配置或文字自动换新缓存。
 * 缓存目录：<项目>/config/tts-cache/<id>.audio + <id>.json（随 config 目录持久化，非关键数据，可随时清空重建）。
 */

import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { getAppConfig } from "@/lib/config";
import { createLogger } from "@/lib/logger";
import { resolveTtsSettings, synthesizeWithProvider, type ResolvedTtsSettings } from "./providers";
import type { TtsProvider } from "./constants";

const logger = createLogger('tts');

/**
 * 缓存总大小上限，超出时删除最早合成的文件（按文件修改时间，LRU 近似）。
 * 【2026-12-27 空空】500MB 太小（约两百多段动画的语音）→ 提到 2GB（约八百段左右，按 40 秒动画约 2MB 估）。
 */
const MAX_CACHE_BYTES = 2 * 1024 * 1024 * 1024;
/** 缓存内容的版本：协议或编码变化时递增，使旧缓存失效 */
const CACHE_VERSION = 1;
const SPEECH_ID_PATTERN = /^[a-f0-9]{64}$/;
/** 单段文字上限（与讲解稿单段上限一致） */
const MAX_TEXT_LENGTH = 300;

export interface SpeechSource {
    provider: TtsProvider;
    endpoint: string;
    model: string;
    voice: string;
    style: string;
    text: string;
}

export interface SpeechResult {
    id: string;
    version: number;
}

export interface SpeechInfo {
    mode: 'browser' | 'cloud';
    provider: TtsProvider | null;
}

interface SpeechMeta {
    source: SpeechSource;
    contentType: string;
}

function cacheDir(): string {
    return path.join(process.cwd(), 'config', 'tts-cache');
}

function audioPath(id: string): string {
    return path.join(cacheDir(), `${id}.audio`);
}

function metaPath(id: string): string {
    return path.join(cacheDir(), `${id}.json`);
}

export function speechId({ provider, endpoint, model, voice, style, text }: SpeechSource): string {
    const key = [CACHE_VERSION, provider, endpoint, model, voice, style, text];
    return crypto.createHash('sha256').update(JSON.stringify(key)).digest('hex');
}

function currentSettings(): ResolvedTtsSettings | null {
    return resolveTtsSettings(getAppConfig().tts);
}

/** 前端问「现在用浏览器语音还是云端语音」（不含任何密钥） */
export function getSpeechInfo(): SpeechInfo {
    const settings = currentSettings();
    return settings ? { mode: 'cloud', provider: settings.provider } : { mode: 'browser', provider: null };
}

/** 从最早合成的开始删除缓存，直到总大小低于上限 */
async function pruneCache(): Promise<void> {
    const dir = cacheDir();
    let names: string[];
    try {
        names = (await fs.readdir(dir)).filter((name) => name.endsWith('.audio'));
    } catch {
        return;
    }
    const files = await Promise.all(names.map(async (name) => {
        const stat = await fs.stat(path.join(dir, name)).catch(() => null);
        return { id: name.slice(0, -'.audio'.length), size: stat?.size ?? 0, time: stat?.mtimeMs ?? 0 };
    }));
    let total = files.reduce((sum, file) => sum + file.size, 0);
    for (const file of files.sort((a, b) => a.time - b.time)) {
        if (total <= MAX_CACHE_BYTES) break;
        await fs.rm(audioPath(file.id), { force: true }).catch(() => undefined);
        await fs.rm(metaPath(file.id), { force: true }).catch(() => undefined);
        total -= file.size;
    }
}

/** 写入一段语音与描述文件；先写唯一临时文件再原子改名，避免并发写同一 id 互相覆盖 */
async function writeSpeech(id: string, meta: SpeechMeta, audio: Buffer): Promise<void> {
    await fs.mkdir(cacheDir(), { recursive: true });
    const suffix = `${process.pid}.${crypto.randomUUID()}`;
    const audioTmp = `${audioPath(id)}.${suffix}.tmp`;
    const metaTmp = `${metaPath(id)}.${suffix}.tmp`;
    try {
        // 先落音频再落描述：描述失败时不会留下指向不存在音频的孤儿元数据
        await fs.writeFile(audioTmp, audio);
        await fs.writeFile(metaTmp, JSON.stringify(meta));
        await fs.rename(audioTmp, audioPath(id));
        await fs.rename(metaTmp, metaPath(id));
    } catch (error) {
        await Promise.all([
            fs.rm(audioTmp, { force: true }).catch(() => undefined),
            fs.rm(metaTmp, { force: true }).catch(() => undefined),
        ]);
        throw error;
    }
}

/** 语音文件的版本（修改时间），重新合成后变化，前端据此绕过浏览器缓存 */
async function speechVersion(id: string): Promise<number | null> {
    const stat = await fs.stat(audioPath(id)).catch(() => null);
    return stat ? Math.floor(stat.mtimeMs) : null;
}

const pending = new Map<string, Promise<SpeechResult>>();

/**
 * 合成一段讲解，返回语音编号和版本（用 GET /api/tts/:id?v=版本 取音频）；已有缓存直接返回。
 * 云端语音未配置时返回 null（前端退回浏览器语音）。
 */
export async function synthesizeSpeech(
    text: string,
    { regenerate = false }: { regenerate?: boolean } = {},
): Promise<SpeechResult | null> {
    const content = text.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT_LENGTH);
    if (!content) return null;
    const settings = currentSettings();
    if (!settings) return null;

    const source: SpeechSource = {
        provider: settings.provider,
        endpoint: settings.endpoint,
        model: settings.model,
        voice: settings.voice,
        style: settings.style,
        text: content,
    };
    const id = speechId(source);
    const running = pending.get(id);
    if (running) return running;
    if (!regenerate) {
        const version = await speechVersion(id);
        if (version !== null) return { id, version };
    }
    const task = (async () => {
        const started = Date.now();
        const { audio, contentType } = await synthesizeWithProvider(content, settings);
        await writeSpeech(id, { source, contentType }, audio);
        logger.info(
            { provider: settings.provider, model: settings.model, chars: content.length, bytes: audio.length, regenerate, ms: Date.now() - started },
            'Speech synthesized',
        );
        pruneCache().catch((error) => logger.warn({ error }, 'Failed to prune TTS cache'));
        return { id, version: (await speechVersion(id)) ?? Date.now() };
    })().finally(() => pending.delete(id));
    pending.set(id, task);
    return task;
}

/** 读取已合成的语音；编号无效或缓存已删除时返回 null */
export async function readSpeech(id: string): Promise<{ buffer: Buffer; contentType: string } | null> {
    if (!SPEECH_ID_PATTERN.test(id)) return null;
    try {
        const buffer = await fs.readFile(audioPath(id));
        let contentType = 'audio/wav';
        try {
            const meta = JSON.parse(await fs.readFile(metaPath(id), 'utf-8')) as Partial<SpeechMeta>;
            if (typeof meta.contentType === 'string' && meta.contentType.startsWith('audio/')) contentType = meta.contentType;
        } catch {
            /* 描述文件缺失时按 WAV 处理 */
        }
        return { buffer, contentType };
    } catch {
        return null;
    }
}
