/**
 * 动画语音讲解的播放控制（与 React 无关，便于单独理解与测试）：
 *  - 画面时间轴走到某段讲解稿的 begin → 朗读该段（云端语音优先，失败自动退回浏览器语音）；
 *  - 上一段还没读完、画面快到下一段（或已进入下一段）→ 暂停画面（hold），读完再继续；
 *  - 暂停/拖动进度 → 停止朗读，继续播放时从当前所在段的开头重新朗读。
 *
 * 由 useSvgNarration hook 每帧把当前时间喂给 update(time)。
 */

import { getSpeechAudio, requestSpeech } from "@/lib/cloud-speech";
import { speakBrowser } from "./browser-speech";
import { segmentIndexAt } from "./timing";
import type { NarrationSegment } from "@/lib/svg-animation";

export interface SvgNarrationPlaybackDeps {
    segments: NarrationSegment[] | null;
    enabled: boolean;
    mode: "browser" | "cloud";
    voice?: SpeechSynthesisVoice;
    /** 浏览器语音是否可用（云端失败时能否退回） */
    browserSupported: boolean;
    /** 朗读方式已确定（防止手机弱网时模式还没查回来就先用浏览器语音读了第一段） */
    modeReady: boolean;
    rate: number;
    setSpeaking: (value: boolean) => void;
    setHolding: (value: boolean) => void;
    hold: (value: boolean) => void;
    /** 云端语音失败、退回浏览器语音时通知界面（给个可见提示，别让人以为云端没生效） */
    onCloudFallback?: () => void;
}

export interface SvgNarrationPlayback {
    /** 播放中每帧调用 */
    update: (time: number) => void;
    /** 暂停 / 拖动 / 关闭语音 / 换动画时调用：停掉当前朗读，time 为当前（或拖动到的）时间 */
    stop: (time: number) => void;
    dispose: () => void;
}

/** 画面快到下一段前多少秒开始等语音 */
const HOLD_LOOKAHEAD_SECONDS = 0.25;

export function createSvgNarrationPlayback(deps: SvgNarrationPlaybackDeps): SvgNarrationPlayback {
    /** 下一段该开口的讲解稿下标（跳过 seek 越过的段） */
    let cursor = 0;
    /** 正在读的段下标；null = 当前没在读 */
    let speakingIdx: number | null = null;
    let holding = false;
    /** 每次开口/停止自增：旧回调（语音结束、网络返回）对不上就丢掉 */
    let token = 0;
    let cancelCurrent: (() => void) | null = null;

    const releaseHold = () => {
        if (holding) {
            holding = false;
            deps.setHolding(false);
            deps.hold(false);
        }
    };

    const stopCurrent = () => {
        token += 1;
        const cancel = cancelCurrent;
        cancelCurrent = null;
        if (cancel) {
            try {
                cancel();
            } catch {
                /* ignore */
            }
        }
    };

    const finish = (myToken: number) => {
        if (myToken !== token) return;
        speakingIdx = null;
        cancelCurrent = null;
        deps.setSpeaking(false);
        releaseHold();
    };

    const speak = (idx: number) => {
        const segment = deps.segments?.[idx];
        if (!segment) return;
        const myToken = ++token;
        cursor = idx + 1;
        speakingIdx = idx;
        deps.setSpeaking(true);
        const end = () => finish(myToken);

        if (deps.mode === "cloud") {
            let cancelled = false;
            cancelCurrent = () => {
                cancelled = true;
                const audio = getSpeechAudio();
                if (audio) {
                    audio.onended = null;
                    audio.onerror = null;
                    audio.pause();
                }
            };
            const fallbackBrowser = () => {
                if (myToken !== token) return;
                deps.onCloudFallback?.();
                if (!deps.browserSupported) {
                    end();
                    return;
                }
                cancelCurrent = speakBrowser(segment.text, { voice: deps.voice, rate: deps.rate, onEnd: end, onError: end });
            };
            requestSpeech(segment.text)
                .then((url) => {
                    if (cancelled || myToken !== token) return;
                    const audio = getSpeechAudio();
                    if (!audio) {
                        fallbackBrowser();
                        return;
                    }
                    audio.onended = end;
                    audio.onerror = fallbackBrowser;
                    audio.src = url;
                    audio.currentTime = 0;
                    audio.playbackRate = deps.rate;
                    audio.play().catch(fallbackBrowser);
                })
                .catch(fallbackBrowser);
            return;
        }

        cancelCurrent = speakBrowser(segment.text, { voice: deps.voice, rate: deps.rate, onEnd: end, onError: end });
    };

    return {
        update(time) {
            if (!deps.enabled || !deps.modeReady || !deps.segments?.length) return;
            const idx = segmentIndexAt(deps.segments, time);
            if (idx < 0) return;

            // 1) 正在读上一段，画面快到/已到下一段 ⇒ 暂停画面等语音读完
            if (speakingIdx !== null && !holding) {
                const nextBegin = deps.segments[speakingIdx + 1]?.begin;
                const reachedNext = idx > speakingIdx;
                const nearNext = nextBegin !== undefined && time >= nextBegin - HOLD_LOOKAHEAD_SECONDS;
                if (reachedNext || nearNext) {
                    holding = true;
                    deps.setHolding(true);
                    deps.hold(true);
                    return;
                }
            }

            // 2) 没在朗读且已经到了该读的段 ⇒ 开口
            if (speakingIdx === null && cursor <= idx) {
                speak(idx);
            }
        },

        stop(time) {
            stopCurrent();
            if (speakingIdx !== null) {
                speakingIdx = null;
                deps.setSpeaking(false);
            }
            releaseHold();
            cursor = Math.max(0, segmentIndexAt(deps.segments, time));
        },

        dispose() {
            stopCurrent();
            holding = false;
            deps.hold(false);
        },
    };
}
