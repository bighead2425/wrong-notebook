/**
 * 浏览器本地朗读（Web Speech API）：免费，音色取决于设备自带语音。
 * 在没有语音合成的设备上优雅降级（调用方隐藏/禁用喇叭按钮）。
 */

let speechUnlocked = false;

export function getSynth(): SpeechSynthesis | null {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
    return window.speechSynthesis;
}

/** 选一个中文语音：优先 zh-CN，其次任意 zh */
export function findVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | undefined {
    return (
        voices.find((v) => v.lang?.toLowerCase() === "zh-cn" || v.lang?.toLowerCase() === "zh_cn") ??
        voices.find((v) => v.lang?.toLowerCase().startsWith("zh")) ??
        undefined
    );
}

export function isSpeechUnlocked(): boolean {
    return speechUnlocked;
}

/** 在用户点击中调用：读一句空话解锁 iOS 上的朗读（整页一次即可） */
export function unlockSpeech(): void {
    const synth = getSynth();
    if (!synth || speechUnlocked) return;
    try {
        const utterance = new SpeechSynthesisUtterance("");
        utterance.volume = 0;
        synth.speak(utterance);
        speechUnlocked = true;
    } catch {
        /* 不支持时忽略 */
    }
}

/** 仅供测试 */
export function resetSpeechUnlockForTest(): void {
    speechUnlocked = false;
}

export interface SpeakBrowserOptions {
    voice?: SpeechSynthesisVoice;
    rate: number;
    onEnd: () => void;
    onError: () => void;
}

/** 用浏览器语音读一段文字；返回取消函数。没有语音合成时立刻 onError */
export function speakBrowser(text: string, options: SpeakBrowserOptions): () => void {
    const synth = getSynth();
    if (!synth || typeof SpeechSynthesisUtterance === "undefined") {
        options.onError();
        return () => undefined;
    }
    let settled = false;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = options.voice?.lang || "zh-CN";
    if (options.voice) utterance.voice = options.voice;
    utterance.rate = options.rate;
    utterance.pitch = 1;
    const settle = (cb: () => void) => {
        if (settled) return;
        settled = true;
        cb();
    };
    utterance.onend = () => settle(options.onEnd);
    utterance.onerror = () => settle(options.onError);
    try {
        synth.cancel();
        synth.speak(utterance);
    } catch {
        settle(options.onError);
        return () => undefined;
    }
    return () => {
        settled = true;
        try {
            synth.cancel();
        } catch {
            /* ignore */
        }
    };
}
