/**
 * 云端语音合成：按 TTS 配置调用服务商，返回音频字节。
 * 独立于通用 AI 配置（自己的 apiKey / baseUrl / model / voice / style）。
 *
 * 两种协议：
 *  - mimo  ：POST {baseUrl}/chat/completions（api-key 头），messages[assistant] 放朗读文本，
 *            audio: { format: 'wav', voice }；音频在 choices[0].message.audio.data（base64）。
 *  - openai：POST {baseUrl}/audio/speech（Bearer 头），{ model, input, voice, response_format: 'wav' }，
 *            直接返回音频二进制（OpenAI / 智谱 GLM-TTS / 其他兼容服务）。
 */

import {
    MIMO_DEFAULT_STYLE,
    TTS_PROVIDER_DEFAULTS,
    normalizeTtsProvider,
    type TtsConfig,
    type TtsProvider,
} from "./constants";

const REQUEST_TIMEOUT_MS = 90_000;
/** 单段语音响应上限（300 字的 24k 单声道 WAV 约 1.5MB，这里给足） */
const MAX_AUDIO_BYTES = 20 * 1024 * 1024;

export class TtsError extends Error {
    constructor(public code: 'TTS_NOT_CONFIGURED' | 'TTS_PROVIDER_ERROR', message: string) {
        super(message);
        this.name = 'TtsError';
    }
}

export interface ResolvedTtsSettings {
    provider: TtsProvider;
    endpoint: string;
    apiKey: string;
    model: string;
    voice: string;
    style: string;
}

function trimSlash(url: string): string {
    return url.replace(/\/+$/, '');
}

/** 按配置与默认值拼出完整接口地址（endpoint 优先，其次 baseUrl + 协议路径） */
export function resolveTtsEndpoint(config: TtsConfig | undefined, provider: TtsProvider): string {
    const endpoint = config?.endpoint?.trim();
    if (endpoint) return endpoint;
    const defaults = TTS_PROVIDER_DEFAULTS[provider];
    const base = trimSlash(config?.baseUrl?.trim() || defaults.baseUrl);
    return `${base}${defaults.path}`;
}

/**
 * 解析出可用的云端语音设置；未选择云端模式、或没填 API Key 时返回 null（调用方按「未配置」处理）。
 */
export function resolveTtsSettings(config: TtsConfig | undefined): ResolvedTtsSettings | null {
    if (!config || config.mode !== 'cloud') return null;
    const apiKey = config.apiKey?.trim() || '';
    if (!apiKey) return null;
    const provider = normalizeTtsProvider(config.provider);
    const defaults = TTS_PROVIDER_DEFAULTS[provider];
    const model = config.model?.trim() || defaults.model;
    const voice = config.voice?.trim() || defaults.voice;
    let style = config.style?.trim() || '';
    if (provider === 'mimo' && !style) {
        // voicedesign 必须带风格/音色描述；普通模型也给一个默认的讲题语气
        style = MIMO_DEFAULT_STYLE;
    }
    return {
        provider,
        endpoint: resolveTtsEndpoint(config, provider),
        apiKey,
        model,
        voice,
        style,
    };
}

/** 从响应头/文件头判断音频类型（WAV / MP3 / 兜底） */
export function detectAudioContentType(bytes: Buffer, headerType?: string | null): string {
    if (bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WAVE') {
        return 'audio/wav';
    }
    if (bytes.length >= 3 && bytes.subarray(0, 3).toString('ascii') === 'ID3') return 'audio/mpeg';
    if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return 'audio/mpeg';
    const header = (headerType || '').split(';')[0].trim().toLowerCase();
    return header.startsWith('audio/') ? header : 'audio/wav';
}

function providerErrorMessage(data: unknown, fallback: string): string {
    const body = data as { message?: unknown; error?: { message?: unknown; code?: unknown } } | null;
    const message = body?.message ?? body?.error?.message;
    const code = body?.error?.code;
    if (typeof message === 'string' && message) {
        return typeof code === 'string' && code ? `${code}: ${message}` : message;
    }
    return fallback.slice(0, 200);
}

async function postJson(url: string, headers: Record<string, string>, body: unknown): Promise<unknown> {
    let res: Response;
    try {
        res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...headers },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
    } catch (error) {
        throw new TtsError('TTS_PROVIDER_ERROR', `请求语音服务失败：${error instanceof Error ? error.message : String(error)}`);
    }
    const text = await res.text();
    let data: unknown = null;
    try {
        data = text ? JSON.parse(text) : null;
    } catch {
        /* 非 JSON 响应按文本处理 */
    }
    if (!res.ok) {
        throw new TtsError('TTS_PROVIDER_ERROR', `HTTP ${res.status}: ${providerErrorMessage(data, text)}`);
    }
    if (data === null) {
        throw new TtsError('TTS_PROVIDER_ERROR', `语音服务返回了非 JSON 内容：${text.slice(0, 120)}`);
    }
    return data;
}

interface MimoChatResponse {
    choices?: { message?: { audio?: { data?: string } | null } }[];
    error?: { message?: string; code?: string };
    message?: string;
}

/** 小米 MiMo TTS：chat/completions 协议，音频在 choices[0].message.audio.data（base64） */
async function synthesizeMimo(text: string, settings: ResolvedTtsSettings): Promise<{ audio: Buffer; contentType: string }> {
    const isVoiceDesign = settings.model.includes('voicedesign');
    const messages: { role: 'user' | 'assistant'; content: string }[] = [];
    if (settings.style) messages.push({ role: 'user', content: settings.style });
    messages.push({ role: 'assistant', content: text });
    const audio: Record<string, unknown> = { format: 'wav' };
    if (!isVoiceDesign) audio.voice = settings.voice;
    const data = (await postJson(
        settings.endpoint,
        { 'api-key': settings.apiKey },
        { model: settings.model, messages, audio },
    )) as MimoChatResponse;
    const b64 = data?.choices?.[0]?.message?.audio?.data;
    if (typeof b64 !== 'string' || !b64) {
        throw new TtsError('TTS_PROVIDER_ERROR', `MiMo 没有返回音频：${providerErrorMessage(data, 'no audio')}`);
    }
    const audioBytes = Buffer.from(b64, 'base64');
    if (audioBytes.length === 0) throw new TtsError('TTS_PROVIDER_ERROR', 'MiMo 返回了空的音频');
    if (audioBytes.length > MAX_AUDIO_BYTES) throw new TtsError('TTS_PROVIDER_ERROR', 'MiMo 返回的音频过大');
    return { audio: audioBytes, contentType: detectAudioContentType(audioBytes) };
}

/** OpenAI 兼容 /audio/speech：请求 wav，直接返回音频二进制 */
async function synthesizeOpenAiCompatible(text: string, settings: ResolvedTtsSettings): Promise<{ audio: Buffer; contentType: string }> {
    const body: Record<string, unknown> = {
        model: settings.model,
        input: text,
        voice: settings.voice,
        response_format: 'wav',
    };
    // gpt-4o-mini-tts 等支持 instructions；tts-1 系列不支持
    if (settings.style && !/^tts-/.test(settings.model)) body.instructions = settings.style;
    let res: Response;
    try {
        res = await fetch(settings.endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${settings.apiKey}` },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
    } catch (error) {
        throw new TtsError('TTS_PROVIDER_ERROR', `请求语音服务失败：${error instanceof Error ? error.message : String(error)}`);
    }
    const contentType = res.headers.get('content-type') ?? '';
    if (!res.ok) {
        const textBody = await res.text().catch(() => '');
        let data: unknown = null;
        try {
            data = textBody ? JSON.parse(textBody) : null;
        } catch {
            /* 文本报错 */
        }
        throw new TtsError('TTS_PROVIDER_ERROR', `HTTP ${res.status}: ${providerErrorMessage(data, textBody)}`);
    }
    if (contentType.includes('json') || contentType.startsWith('text/')) {
        const textBody = await res.text().catch(() => '');
        throw new TtsError('TTS_PROVIDER_ERROR', `语音服务没有返回音频：${textBody.slice(0, 160)}`);
    }
    const audio = Buffer.from(await res.arrayBuffer());
    if (audio.length === 0) throw new TtsError('TTS_PROVIDER_ERROR', '语音服务返回了空的音频');
    if (audio.length > MAX_AUDIO_BYTES) throw new TtsError('TTS_PROVIDER_ERROR', '语音服务返回的音频过大');
    return { audio, contentType: detectAudioContentType(audio, contentType) };
}

export async function synthesizeWithProvider(
    text: string,
    settings: ResolvedTtsSettings,
): Promise<{ audio: Buffer; contentType: string }> {
    if (settings.provider === 'mimo') return synthesizeMimo(text, settings);
    return synthesizeOpenAiCompatible(text, settings);
}
