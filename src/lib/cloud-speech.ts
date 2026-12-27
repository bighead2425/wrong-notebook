/**
 * 云端语音讲解的前端部分：查询朗读方式（GET /api/tts）、请求合成（POST /api/tts/batch）、
 * 用同一个 audio 元素播放（GET /api/tts/:id?v=版本）。
 * iOS Safari 只允许在用户点击里开始播放：在点击中用这个元素播一段静音解锁后，之后换音频自动播放也能出声。
 */

import { apiClient } from "@/lib/api-client";

export type SpeechMode = "browser" | "cloud";

let infoPromise: Promise<{ mode: SpeechMode; provider: string | null }> | null = null;

function getSpeechInfo(): Promise<{ mode: SpeechMode; provider: string | null }> {
    infoPromise ??= apiClient.get<{ mode?: string; provider?: string | null }>("/api/tts")
        .then((res) => ({
            mode: (res.mode === "cloud" ? "cloud" : "browser") as SpeechMode,
            provider: typeof res.provider === "string" ? res.provider : null,
        }))
        .catch(() => ({ mode: "browser" as SpeechMode, provider: null }));
    return infoPromise;
}

/** 当前的朗读方式（整页只查询一次）；未登录或查询失败时用浏览器语音 */
export function getSpeechMode(): Promise<SpeechMode> {
    return getSpeechInfo().then((info) => info.mode);
}

let audioElement: HTMLAudioElement | null = null;
let audioUnlocked = false;

export function getSpeechAudio(): HTMLAudioElement | null {
    if (typeof window === "undefined" || typeof Audio === "undefined") return null;
    audioElement ??= new Audio();
    return audioElement;
}

/** 0.1 秒的静音 WAV，用于在点击中解锁播放 */
function silentWavUrl(): string {
    const sampleRate = 8000;
    const samples = 800;
    const view = new DataView(new ArrayBuffer(44 + samples * 2));
    const text = (offset: number, value: string) => [...value].forEach((char, i) => view.setUint8(offset + i, char.charCodeAt(0)));
    text(0, "RIFF");
    view.setUint32(4, 36 + samples * 2, true);
    text(8, "WAVE");
    text(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    text(36, "data");
    view.setUint32(40, samples * 2, true);
    let binary = "";
    new Uint8Array(view.buffer).forEach((byte) => { binary += String.fromCharCode(byte); });
    return `data:audio/wav;base64,${btoa(binary)}`;
}

/** 在用户点击中调用：播放一段静音解锁 audio 元素（整个页面只需一次） */
export function unlockSpeechAudio() {
    const audio = getSpeechAudio();
    if (!audio || audioUnlocked) return;
    audioUnlocked = true;
    audio.src = silentWavUrl();
    audio.play().catch(() => {
        // 没有在点击中调用时会被拒绝，下次点击再试
        audioUnlocked = false;
    });
}

export function isSpeechAudioUnlocked() {
    return audioUnlocked;
}

const BATCH_TIMEOUT_MS = 5 * 60 * 1000;
const speechUrls = new Map<string, Promise<string>>();

/** 一次合成多段讲解；服务端按内容哈希缓存，已合成过的直接命中 */
async function postBatch(texts: string[], regenerate: boolean): Promise<string[]> {
    const { items } = await apiClient.post<{ items: { id: string; version: number }[] }>(
        "/api/tts/batch",
        { texts, ...(regenerate ? { regenerate } : {}) },
        { timeout: BATCH_TIMEOUT_MS },
    );
    return items.map(({ id, version }) => `/api/tts/${id}?v=${version}`);
}

/** 请求服务端合成一段讲解，返回音频地址；失败时清除记录，下次重新请求 */
export function requestSpeech(text: string): Promise<string> {
    let url = speechUrls.get(text);
    if (!url) {
        url = postBatch([text], false).then((urls) => urls[0]);
        url.catch(() => speechUrls.delete(text));
        speechUrls.set(text, url);
    }
    return url;
}

/**
 * 一次合成动画的全部讲解（播放前预合成，播放时不用逐段等待）；
 * 已请求过的段落不重复请求。失败时清除记录，播放时再逐段请求（失败会退回浏览器语音）。
 */
export function prepareSpeech(texts: string[]): Promise<void> {
    const missing = [...new Set(texts)].filter((text) => !speechUrls.has(text));
    if (!missing.length) return Promise.resolve();
    const batch = postBatch(missing, false);
    missing.forEach((text, index) => {
        const url = batch.then((urls) => urls[index]);
        url.catch(() => speechUrls.delete(text));
        speechUrls.set(text, url);
    });
    return batch.then(() => undefined);
}

/** 仅供测试：重置模块状态 */
export function resetCloudSpeechForTest() {
    infoPromise = null;
    audioElement = null;
    audioUnlocked = false;
    speechUrls.clear();
}
