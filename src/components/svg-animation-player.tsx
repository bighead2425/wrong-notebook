"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Maximize, Minimize, Pause, Play, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import {
    buildSvgAnimationDocument,
    extractSubtitleNarration,
    getEmbeddedNarration,
    getSvgAnimationDuration,
    getSvgAspectRatio,
    type NarrationSegment,
} from "@/lib/svg-animation";
import { cn } from "@/lib/utils";
import { NarrationControls } from "@/components/svg-animation/narration-controls";
import { useSvgNarration } from "@/lib/hooks/use-svg-narration";

/**
 * SVG 动画播放器（【2026-12-27 动画讲解】）：播放/暂停、拖动进度、重播、全屏，
 * 以及「步骤文字稿」列表（点子 B：电子墨水屏刷新慢、静音场景也能一步步读，点某步跳到对应秒）。
 *
 * 实现参考 margrop/wrong-notebook 的 svg-animation-player.tsx（MIT，见 ACKNOWLEDGMENTS.md）：
 *  - SVG 放进 `sandbox="allow-same-origin"` 的 iframe（srcDoc 里带 CSP，禁外部资源与脚本）；
 *  - 父页面用浏览器原生 SMIL 接口（pauseAnimations/unpauseAnimations/setCurrentTime/getCurrentTime）
 *    控制时间轴，不引任何动画库；进度条 = setCurrentTime；首帧停在 0 秒，点了播放才动；
 *  - 全屏优先 Fullscreen API，iPhone Safari 不支持时退化为铺满窗口的浮层（Esc 退出）。
 */

interface SvgAnimationPlayerProps {
    svg: string;
}

function formatTime(seconds: number): string {
    const total = Math.max(0, Math.floor(seconds));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** 当前时间落在第几段讲解稿（0 起；还没到第一段返回 -1） */
function activeSegmentIndex(segments: NarrationSegment[] | null, time: number): number {
    if (!segments?.length) return -1;
    let idx = -1;
    for (let i = 0; i < segments.length; i++) {
        if (segments[i].begin <= time + 0.05) idx = i;
        else break;
    }
    return idx;
}

export function SvgAnimationPlayer({ svg }: SvgAnimationPlayerProps) {
    const { language } = useLanguage();
    const L = (zh: string, en: string) => (language === "zh" ? zh : en);

    const containerRef = useRef<HTMLDivElement>(null);
    const iframeRef = useRef<HTMLIFrameElement>(null);
    const svgRef = useRef<SVGSVGElement | null>(null);
    const [loadedSvg, setLoadedSvg] = useState<string | null>(null);
    const [playing, setPlaying] = useState(false);
    const [current, setCurrent] = useState(0);
    const [nativeFullscreen, setNativeFullscreen] = useState(false);
    const [overlayFullscreen, setOverlayFullscreen] = useState(false);
    const fullscreen = nativeFullscreen || overlayFullscreen;

    const duration = useMemo(() => getSvgAnimationDuration(svg), [svg]);
    const aspectRatio = useMemo(() => getSvgAspectRatio(svg), [svg]);
    const srcDoc = useMemo(() => buildSvgAnimationDocument(svg), [svg]);
    const embeddedNarration = useMemo(() => getEmbeddedNarration(svg), [svg]);
    const [subtitleNarration, setSubtitleNarration] = useState<NarrationSegment[] | null>(null);
    const segments = embeddedNarration ?? subtitleNarration;

    /** CSS 动画（若有）跟随 SMIL 时间轴 */
    const cssAnimations = useCallback(() => {
        const doc = iframeRef.current?.contentDocument;
        return typeof doc?.getAnimations === "function" ? doc.getAnimations() : [];
    }, []);

    /** 等语音读完时只暂停/恢复画面，不改播放状态 */
    const holdAnimation = useCallback((hold: boolean) => {
        if (hold) svgRef.current?.pauseAnimations();
        else svgRef.current?.unpauseAnimations();
        cssAnimations().forEach((animation) => (hold ? animation.pause() : animation.play()));
    }, [cssAnimations]);

    const narration = useSvgNarration({ segments, holdAnimation });
    const { stop: stopNarration, update: updateNarration, prime: primeNarration } = narration;
    // 画面在等朗读（等待中或动画已播完、语音还在读）时，只在外框提示，不遮挡内容
    const waitingForVoice = narration.enabled && (narration.holding || (!playing && narration.speaking));

    const pauseAnimation = useCallback(() => {
        svgRef.current?.pauseAnimations();
        cssAnimations().forEach((animation) => animation.pause());
        setPlaying(false);
    }, [cssAnimations]);

    /** 用户点暂停：先停止朗读（会恢复等待中的画面），再暂停画面 */
    const pause = useCallback(() => {
        stopNarration(svgRef.current?.getCurrentTime() ?? 0);
        pauseAnimation();
    }, [pauseAnimation, stopNarration]);

    const seek = useCallback((time: number) => {
        const target = Math.max(0, duration > 0 ? Math.min(time, duration) : time);
        svgRef.current?.setCurrentTime(target);
        cssAnimations().forEach((animation) => { animation.currentTime = target * 1000; });
        setCurrent(target);
        stopNarration(target);
    }, [cssAnimations, duration, stopNarration]);

    const play = useCallback(() => {
        const element = svgRef.current;
        if (!element) return;
        // 已播完时从头开始
        if (duration > 0 && element.getCurrentTime() >= duration) seek(0);
        element.unpauseAnimations();
        cssAnimations().forEach((animation) => animation.play());
        setPlaying(true);
        // 播放和重播由点击触发，借此解锁 iOS 上的朗读/播放
        primeNarration();
    }, [cssAnimations, duration, seek, primeNarration]);

    const handleLoad = useCallback(() => {
        svgRef.current = iframeRef.current?.contentDocument?.querySelector("svg") ?? null;
        // SMIL 和 CSS 时间轴都停在首帧，只有用户点击播放/重播才动
        stopNarration(0);
        pauseAnimation();
        svgRef.current?.setCurrentTime(0);
        cssAnimations().forEach((animation) => { animation.currentTime = 0; });
        setSubtitleNarration(svgRef.current ? extractSubtitleNarration(svgRef.current) : null);
        setCurrent(0);
        setLoadedSvg(svgRef.current ? svg : null);
        // pauseAnimation 里会 setPlaying(false)
    }, [cssAnimations, pauseAnimation, stopNarration, svg]);

    const toggleFullscreen = async () => {
        if (overlayFullscreen) {
            setOverlayFullscreen(false);
            return;
        }
        if (document.fullscreenElement) {
            await document.exitFullscreen().catch(() => undefined);
            return;
        }
        const container = containerRef.current;
        if (container && typeof container.requestFullscreen === "function") {
            try {
                await container.requestFullscreen();
                return;
            } catch {
                // 浏览器拒绝时退回浮层
            }
        }
        setOverlayFullscreen(true);
    };

    // 跟随浏览器全屏状态（包括按 Esc 退出）
    useEffect(() => {
        const handleChange = () => setNativeFullscreen(document.fullscreenElement === containerRef.current);
        document.addEventListener("fullscreenchange", handleChange);
        return () => document.removeEventListener("fullscreenchange", handleChange);
    }, []);

    // 浮层全屏：按 Esc 退出，并禁止背后页面滚动
    useEffect(() => {
        if (!overlayFullscreen) return;
        const handleKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOverlayFullscreen(false); };
        const overflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        document.addEventListener("keydown", handleKey);
        return () => {
            document.body.style.overflow = overflow;
            document.removeEventListener("keydown", handleKey);
        };
    }, [overlayFullscreen]);

    // 播放时跟踪进度，到结尾自动暂停在最后一帧
    useEffect(() => {
        if (!playing) return;
        let frame = 0;
        const tick = () => {
            const time = svgRef.current?.getCurrentTime() ?? 0;
            updateNarration(time);
            if (duration > 0 && time >= duration) {
                svgRef.current?.setCurrentTime(duration);
                // 播完自动暂停时不打断最后一段朗读
                pauseAnimation();
                setCurrent(duration);
                return;
            }
            setCurrent(time);
            frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [playing, duration, pauseAnimation, updateNarration]);

    const loaded = loadedSvg === svg;
    const activeIdx = activeSegmentIndex(segments, current);

    return (
        <div
            ref={containerRef}
            data-testid="svg-animation-player"
            className={cn(
                "space-y-2",
                fullscreen && "flex flex-col items-center justify-center bg-black",
                nativeFullscreen && "p-4",
                overlayFullscreen && "fixed inset-0 z-50 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]"
            )}
        >
            <iframe
                ref={iframeRef}
                srcDoc={srcDoc}
                sandbox="allow-same-origin"
                title={L("动画讲解", "Animated explanation")}
                onLoad={handleLoad}
                className={cn(
                    "mx-auto block rounded-lg border bg-white transition-shadow",
                    !fullscreen && "w-full max-w-3xl",
                    waitingForVoice && "border-brand ring-2 ring-brand/40"
                )}
                // 全屏时按宽高比放到最大，留出控制栏的高度
                style={{
                    visibility: loaded ? "visible" : "hidden",
                    ...(fullscreen
                        ? { aspectRatio, width: `min(100%, calc((100dvh - 96px) * ${aspectRatio}))` }
                        : { aspectRatio }),
                }}
            />
            <div className={cn("mx-auto w-full space-y-2", fullscreen ? "max-w-5xl text-white" : "max-w-3xl")}>
                {/* 手机竖屏：进度条独占一行，按钮在下一行，拖动空间不被挤扁 */}
                {duration > 0 && (
                    <div className="flex items-center gap-2 sm:hidden">
                        <input
                            type="range"
                            min={0}
                            max={duration}
                            step={0.1}
                            value={Math.min(current, duration)}
                            onChange={(e) => seek(Number(e.target.value))}
                            disabled={!loaded}
                            aria-label={L("动画进度", "Animation progress")}
                            className="h-2 min-w-0 flex-1 cursor-pointer accent-brand"
                        />
                        <span className={cn("shrink-0 text-xs tabular-nums", fullscreen ? "text-white/80" : "text-muted-foreground")}>
                            {formatTime(current)} / {formatTime(duration)}
                        </span>
                    </div>
                )}
                <div className="flex items-center gap-2">
                    <Button
                        variant="outline"
                        size="sm"
                        className="h-9 w-9 shrink-0 p-0 text-foreground"
                        onClick={playing ? pause : play}
                        disabled={!loaded}
                        aria-label={playing ? L("暂停", "Pause") : L("播放", "Play")}
                        title={playing ? L("暂停", "Pause") : L("播放", "Play")}
                    >
                        {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                    </Button>
                    <Button
                        variant="ghost"
                        size="sm"
                        className={cn("h-9 w-9 shrink-0 p-0", fullscreen && "text-white hover:bg-white/20 hover:text-white")}
                        onClick={() => { seek(0); play(); }}
                        disabled={!loaded}
                        aria-label={L("从头播放", "Replay")}
                        title={L("从头播放", "Replay")}
                    >
                        <RotateCcw className="h-4 w-4" />
                    </Button>
                    {duration > 0 && (
                        <>
                            <input
                                type="range"
                                min={0}
                                max={duration}
                                step={0.1}
                                value={Math.min(current, duration)}
                                onChange={(e) => seek(Number(e.target.value))}
                                disabled={!loaded}
                                aria-label={L("动画进度", "Animation progress")}
                                className="hidden h-2 min-w-0 flex-1 cursor-pointer accent-brand sm:block"
                            />
                            <span className={cn("hidden shrink-0 text-xs tabular-nums sm:inline", fullscreen ? "text-white/80" : "text-muted-foreground")}>
                                {formatTime(current)} / {formatTime(duration)}
                            </span>
                        </>
                    )}
                    <div className="ml-auto flex shrink-0 items-center gap-1">
                        {!!segments?.length && (
                            <NarrationControls
                                supported={narration.supported}
                                enabled={narration.enabled}
                                rate={narration.rate}
                                fullscreen={fullscreen}
                                onToggle={() => narration.setEnabled(!narration.enabled, svgRef.current?.getCurrentTime() ?? 0)}
                                onCycleRate={narration.cycleRate}
                            />
                        )}
                        <Button
                            variant="ghost"
                            size="sm"
                            className={cn("h-9 w-9 shrink-0 p-0", fullscreen && "text-white hover:bg-white/20 hover:text-white")}
                            onClick={toggleFullscreen}
                            aria-label={fullscreen ? L("退出全屏", "Exit fullscreen") : L("全屏", "Fullscreen")}
                            title={fullscreen ? L("退出全屏", "Exit fullscreen") : L("全屏", "Fullscreen")}
                        >
                            {fullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
                        </Button>
                    </div>
                </div>

                {narration.fallbackNotice && (
                    <p role="status" className={cn("text-[11px] leading-relaxed", fullscreen ? "text-amber-200" : "text-amber-700 dark:text-amber-300")}>
                        {L("云端语音没加载成功，已临时改用设备自带朗读。", "Cloud voice failed to load; using the device voice for now.")}
                    </p>
                )}

                {/* 步骤文字稿（点子 B）：按讲解稿分段列出来，点一步跳到那一步 */}
                {segments && segments.length > 0 && (
                    <details className={cn("rounded-lg border px-3 py-2 text-sm", fullscreen ? "border-white/25 bg-white/5 text-white" : "border-border/60 bg-background/40")}>
                        <summary className={cn("cursor-pointer select-none text-xs font-medium", fullscreen ? "text-white/80" : "text-muted-foreground")}>
                            {L(`步骤文字稿（${segments.length} 步，点一步跳到那一步）`, `Step text (${segments.length} steps, tap to jump)`)}
                        </summary>
                        <ol className="mt-2 space-y-1.5">
                            {segments.map((seg, i) => (
                                <li key={`${seg.begin}-${i}`}>
                                    <button
                                        type="button"
                                        onClick={() => { seek(seg.begin); }}
                                        disabled={!loaded}
                                        className={cn(
                                            "flex w-full items-start gap-2 rounded-md px-2 py-1 text-left text-[13px] leading-relaxed transition-colors",
                                            i === activeIdx
                                                ? (fullscreen ? "bg-white/15 text-white" : "bg-brand/10 text-foreground")
                                                : (fullscreen ? "text-white/80 hover:bg-white/10" : "text-foreground/80 hover:bg-accent")
                                        )}
                                    >
                                        <span className={cn("mt-[1px] shrink-0 text-[11px] tabular-nums", fullscreen ? "text-white/60" : "text-muted-foreground")}>
                                            {formatTime(seg.begin)}
                                        </span>
                                        <span>{seg.text}</span>
                                    </button>
                                </li>
                            ))}
                        </ol>
                    </details>
                )}
            </div>
        </div>
    );
}
