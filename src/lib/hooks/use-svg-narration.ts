"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getSpeechAudio, getSpeechMode, isSpeechAudioUnlocked, prepareSpeech, refreshSpeechMode, unlockSpeechAudio } from "@/lib/cloud-speech";
import type { SpeechMode } from "@/lib/cloud-speech";
import { findVoice, getSynth, isSpeechUnlocked, unlockSpeech } from "@/lib/svg-narration/browser-speech";
import { createSvgNarrationPlayback } from "@/lib/svg-narration/playback";
import type { SvgNarrationPlayback, SvgNarrationPlaybackDeps } from "@/lib/svg-narration/playback";
import { ENABLED_KEY, NARRATION_RATES, RATE_KEY, nextRate, readStorage, writeStorage } from "@/lib/svg-narration/timing";
import type { NarrationSegment } from "@/lib/svg-animation";

export { NARRATION_RATES };

export interface UseSvgNarrationOptions {
    segments: NarrationSegment[] | null;
    /** 上一段还没读完、画面快到下一段时暂停画面，读完再恢复 */
    holdAnimation: (hold: boolean) => void;
}

export interface SvgNarrationState {
    /** 当前是否有可用的朗读方式（云端语音已配置，或浏览器有中文语音） */
    supported: boolean;
    enabled: boolean;
    rate: number;
    speaking: boolean;
    holding: boolean;
    /** 云端语音没成功、临时退回设备语音时给界面提示 */
    fallbackNotice: boolean;
    setEnabled: (value: boolean, time: number) => void;
    cycleRate: () => void;
    /** 停止朗读，time 为当前时间（继续播放时从该时间所在段开头重读） */
    stop: (time: number) => void;
    /** 播放中每帧调用 */
    update: (time: number) => void;
    /** 用户点击（开启语音/播放/重播）时调用，解锁 iOS 朗读/播放 */
    prime: () => void;
}

/**
 * 动画语音讲解：优先使用设置里配置的云端 TTS（失败自动退回浏览器语音）；
 * 未配置云端时用浏览器 Web Speech（免费，音色取决于设备）。
 * 开关/语速记在 localStorage（整页通用）。
 */
export function useSvgNarration({ segments, holdAnimation }: UseSvgNarrationOptions): SvgNarrationState {
    const [mode, setMode] = useState<SpeechMode>("browser");
    const [browserSupported, setBrowserSupported] = useState(false);
    const [enabled, setEnabledState] = useState(false);
    const [rate, setRateState] = useState(1);
    const [speaking, setSpeaking] = useState(false);
    const [holding, setHolding] = useState(false);
    const [fallbackNotice, setFallbackNotice] = useState(false);

    const modeRef = useRef<SpeechMode>("browser");
    const modeReadyRef = useRef(false);
    const voiceRef = useRef<SpeechSynthesisVoice | undefined>(undefined);
    const browserSupportedRef = useRef(false);
    const enabledRef = useRef(false);
    const rateRef = useRef(1);
    const holdRef = useRef(holdAnimation);

    useEffect(() => {
        holdRef.current = holdAnimation;
    }, [holdAnimation]);

    // 朗读方式：默认浏览器语音；服务端配置了云端 TTS 才切 cloud
    useEffect(() => {
        let active = true;
        getSpeechMode().then((value) => {
            if (!active) return;
            modeRef.current = value;
            modeReadyRef.current = true;
            setMode(value);
        });
        return () => {
            active = false;
        };
    }, []);

    // 语音列表可能异步加载；列表非空但没有中文语音时视为不支持浏览器朗读
    useEffect(() => {
        const synth = getSynth();
        if (!synth) return;
        const update = () => {
            const voices = synth.getVoices();
            const voice = findVoice(voices);
            voiceRef.current = voice;
            browserSupportedRef.current = voices.length === 0 || !!voice;
            setBrowserSupported(browserSupportedRef.current);
        };
        update();
        synth.addEventListener?.("voiceschanged", update);
        return () => synth.removeEventListener?.("voiceschanged", update);
    }, []);

    // 读取记住的开关与语速（只在挂载时一次）。
    // 【2026-12-27 空空】默认带声音：点播放就该有语音；只有用户明确点过关闭（存了 "0"）才保持静音。
    useEffect(() => {
        const savedEnabled = readStorage(ENABLED_KEY) !== "0";
        enabledRef.current = savedEnabled;
        if (savedEnabled) setEnabledState(true);
        const saved = Number(readStorage(RATE_KEY));
        if ((NARRATION_RATES as readonly number[]).includes(saved)) {
            rateRef.current = saved;
            setRateState(saved);
        }
    }, []);

    const playbackRef = useRef<{ playback: SvgNarrationPlayback; deps: SvgNarrationPlaybackDeps } | null>(null);

    // 每次渲染后把最新值同步进 playback 的可变 deps（不重建对象）
    useEffect(() => {
        const current = playbackRef.current;
        if (!current) return;
        current.deps.segments = segments;
        current.deps.enabled = enabledRef.current;
        current.deps.mode = modeRef.current;
        current.deps.modeReady = modeReadyRef.current;
        current.deps.voice = voiceRef.current;
        current.deps.browserSupported = browserSupportedRef.current;
        current.deps.rate = rateRef.current;
    });

    useEffect(() => {
        const deps: SvgNarrationPlaybackDeps = {
            segments,
            enabled: enabledRef.current,
            mode: modeRef.current,
            modeReady: modeReadyRef.current,
            voice: voiceRef.current,
            browserSupported: browserSupportedRef.current,
            rate: rateRef.current,
            setSpeaking,
            setHolding,
            hold: (value: boolean) => {
                holdRef.current(value);
            },
            onCloudFallback: () => setFallbackNotice(true),
        };
        const instance = createSvgNarrationPlayback(deps);
        playbackRef.current = { playback: instance, deps };
        return () => {
            instance.dispose();
            playbackRef.current = null;
        };
        // 只在挂载时创建一次；segments / enabled 等经 deps 同步 effect 更新
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const getPlayback = useCallback(() => playbackRef.current?.playback ?? null, []);

    // 换动画或卸载时停止朗读
    useEffect(() => () => {
        getPlayback()?.dispose();
    }, [segments, getPlayback]);

    const stop = useCallback((time: number) => {
        getPlayback()?.stop(time);
    }, [getPlayback]);

    const update = useCallback((time: number) => {
        getPlayback()?.update(time);
    }, [getPlayback]);

    const prime = useCallback(() => {
        if (!enabledRef.current) return;
        unlockSpeech();
        if (modeRef.current === "cloud") unlockSpeechAudio();
    }, []);

    const setEnabled = useCallback((value: boolean, time: number) => {
        getPlayback()?.stop(time);
        enabledRef.current = value;
        setEnabledState(value);
        writeStorage(ENABLED_KEY, value ? "1" : "0");
        if (value) {
            setFallbackNotice(false);
            unlockSpeech();
            if (modeRef.current === "cloud") unlockSpeechAudio();
        }
    }, [getPlayback]);

    // 开启语音 / 换动画时重查一次朗读方式：手机弱网第一次查询失败不至于整页都用浏览器语音
    useEffect(() => {
        if (!enabled) return;
        let active = true;
        refreshSpeechMode().then((value) => {
            if (!active) return;
            modeRef.current = value;
            modeReadyRef.current = true;
            setMode(value);
        });
        return () => {
            active = false;
        };
    }, [enabled, segments]);

    const cycleRate = useCallback(() => {
        const next = nextRate(rateRef.current);
        rateRef.current = next;
        setRateState(next);
        if (modeRef.current === "cloud") {
            const audio = getSpeechAudio();
            if (audio) audio.playbackRate = next;
        }
        writeStorage(RATE_KEY, String(next));
    }, []);

    // 已开启云端语音时一次合成全部段落（服务端按内容哈希缓存），播放时不用逐段等待
    useEffect(() => {
        if (!enabled || mode !== "cloud" || !segments?.length) return;
        prepareSpeech(segments.map((s) => s.text)).catch(() => undefined);
    }, [enabled, mode, segments]);

    // 已开启语音但本页还没在点击里解锁过（如刷新后记住了开启状态），在页面下一次点击中解锁
    useEffect(() => {
        const needsSpeech = enabled && !isSpeechUnlocked() && !!getSynth();
        const needsAudio = enabled && mode === "cloud" && !isSpeechAudioUnlocked();
        if (!needsSpeech && !needsAudio) return;
        const handle = () => {
            if (needsSpeech) unlockSpeech();
            if (needsAudio) unlockSpeechAudio();
        };
        document.addEventListener("click", handle, { capture: true, once: true });
        document.addEventListener("touchend", handle, { capture: true, once: true });
        return () => {
            document.removeEventListener("click", handle, { capture: true });
            document.removeEventListener("touchend", handle, { capture: true });
        };
    }, [enabled, mode]);

    return {
        supported: mode === "cloud" || browserSupported,
        enabled,
        rate,
        speaking,
        holding,
        fallbackNotice,
        setEnabled,
        cycleRate,
        stop,
        update,
        prime,
    };
}
