"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, AudioLines, Clapperboard, Loader2, RefreshCw, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient, ApiError } from "@/lib/api-client";
import { getEmbeddedNarration, getEmbeddedSourceHash } from "@/lib/svg-animation";
import { cn } from "@/lib/utils";
import { getSpeechMode, seedSpeechUrls } from "@/lib/cloud-speech";
import { SvgAnimationPlayer } from "@/components/svg-animation-player";
import { CollapseButton } from "@/components/error-detail/collapse-button";
import { resolveFigureInputForAi } from "@/lib/figure-client";

/**
 * 错题详情页「动画讲解」卡片（【2026-12-27】）。
 *
 * 状态：没有 → 虚线框 +「生成讲解」；有 → 播放器 +「换一版 / 删除」；
 * 生成中显示已用秒数。题目/答案/解析/错因改过（与生成时的来源哈希不一致）⇒ 黄条提示（点子 C）。
 * 只显示在网页，不进纸（红线 6）。
 *
 * 【2026-12-27 手机端生成报错修复】生成改为「启动即返回 + 轮询短请求」：
 *  - POST 只登记后台任务并立即返回 202，不再保持一条 1~3 分钟的长连接（手机浏览器 / 飞牛 APP
 *    切后台、锁屏、弱网空闲超时都会把长连接掐断，导致"报错但其实已经生成好"）；
 *  - 每 2.5 秒 GET 一次状态（generating / done / error / idle）；
 *  - 切后台/锁屏/刷新都没关系：服务端继续跑；回到页面（visibilitychange）立即查一次，
 *    刷新页面若任务还在生成会自动接上轮询；另一台设备收到 409 也转为轮询而不是报错。
 */

const START_TIMEOUT_MS = 30_000;
const POLL_INTERVAL_MS = 2_500;
const POLL_TIMEOUT_MS = 15_000;
/** 轮询连续失败多少次才报错（约 20 秒） */
const MAX_POLL_ERRORS = 8;
/** 服务端说 idle 多少次算"任务丢了"（容器重启等） */
const MAX_IDLE_POLLS = 2;

interface SvgAnimationExplainerProps {
    errorItemId: string;
    svgAnimation?: string | null;
    /** 由题目/答案/解析/错因现算的来源哈希（sourceHashOf） */
    sourceHash: string;
    hasQuestionText: boolean;
    onChange: (svgAnimation: string | null) => void;
    /** 【2027-01-02 动画看配图】题图来源：整理图优先，否则按橙框坐标从原图现裁（都没有则不带图） */
    figureImage?: string | null;
    cropRegions?: string | null;
    originalImageUrl?: string | null;
    /** 【2026-12-30】详情页板块折叠：传了 onToggleCollapse 才在标题左侧显示折叠三角 */
    collapsed?: boolean;
    onToggleCollapse?: () => void;
}

interface TtsSeed {
    items?: { text: string; id: string; version: number }[];
}

interface JobStatusResponse {
    state?: "generating" | "done" | "error" | "idle" | string;
    svgAnimation?: string;
    tts?: TtsSeed;
    message?: string;
}

function formatElapsed(seconds: number): string {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
}

/** 「换一版」时可勾选的常见不满意原因（写进提示词 {{feedback}}，让模型针对性改） */
const FEEDBACK_REASONS = [
    { key: "out", zh: "画出界了", en: "Drawing goes out of frame" },
    { key: "crowded", zh: "太挤 / 重叠", en: "Too crowded / overlapping" },
    { key: "wrong", zh: "讲错了", en: "Explanation is wrong" },
    { key: "long", zh: "太长 / 太快", en: "Too long / too fast" },
    { key: "subtitle", zh: "字幕看不清", en: "Subtitles unclear" },
] as const;

export function SvgAnimationExplainer({
    errorItemId,
    svgAnimation,
    sourceHash,
    hasQuestionText,
    onChange,
    figureImage = null,
    cropRegions = null,
    originalImageUrl = null,
    collapsed = false,
    onToggleCollapse,
}: SvgAnimationExplainerProps) {
    const { language } = useLanguage();
    const L = (zh: string, en: string) => (language === "zh" ? zh : en);

    const [generating, setGenerating] = useState(false);
    const [polling, setPolling] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [elapsed, setElapsed] = useState(0);
    const [error, setError] = useState<string | null>(null);
    /** 正在跑的后台任务类型：整段重新生成 or 只重写演讲稿（两者共用同一套轮询/状态接口） */
    const [jobKind, setJobKind] = useState<"animation" | "narration">("animation");
    /** 云端语音已配置时才显示「重新生成语音」 */
    const [cloudVoice, setCloudVoice] = useState(false);
    const [voiceBusy, setVoiceBusy] = useState(false);
    const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
    const [feedbackOpen, setFeedbackOpen] = useState(false);
    const [reasons, setReasons] = useState<string[]>([]);
    const [feedbackText, setFeedbackText] = useState("");

    const narrationSegments = useMemo(
        () => (svgAnimation ? getEmbeddedNarration(svgAnimation) : null),
        [svgAnimation],
    );

    useEffect(() => {
        let active = true;
        getSpeechMode().then((mode) => {
            if (active) setCloudVoice(mode === "cloud");
        });
        return () => {
            active = false;
        };
    }, []);

    const onChangeRef = useRef(onChange);
    const pollErrorsRef = useRef(0);
    const idlePollsRef = useRef(0);
    const resumeCheckedRef = useRef<string | null>(null);
    useEffect(() => {
        onChangeRef.current = onChange;
    });

    useEffect(() => {
        if (!generating) return;
        setElapsed(0);
        const timer = setInterval(() => setElapsed((s) => s + 1), 1000);
        return () => clearInterval(timer);
    }, [generating]);

    // 切到别的题时清掉上一题的报错/反馈草稿/生成状态
    useEffect(() => {
        setError(null);
        setFeedbackOpen(false);
        setReasons([]);
        setFeedbackText("");
        setVoiceNotice(null);
        setGenerating(false);
        setPolling(false);
        pollErrorsRef.current = 0;
        idlePollsRef.current = 0;
    }, [errorItemId]);

    const applyDone = (svg: string, tts?: TtsSeed) => {
        // 生成时服务端已顺手合成好语音：把音频地址预热进内存表，点喇叭不再请求 TTS
        if (tts?.items?.length) seedSpeechUrls(tts.items);
        onChangeRef.current(svg);
        setGenerating(false);
        setPolling(false);
        setError(null);
        setVoiceNotice(null);
        setReasons([]);
        setFeedbackText("");
    };

    // 打开页面/刷新后：这道题还没动画时问一次服务端——若后台正在生成就自动接上进度，若已完成就直接显示
    useEffect(() => {
        if (svgAnimation) return;
        if (resumeCheckedRef.current === errorItemId) return;
        resumeCheckedRef.current = errorItemId;
        let active = true;
        apiClient.get<JobStatusResponse>(`/api/error-items/${errorItemId}/svg-animation`, { timeout: POLL_TIMEOUT_MS })
            .then((res) => {
                if (!active) return;
                if (res?.state === "generating") {
                    pollErrorsRef.current = 0;
                    idlePollsRef.current = 0;
                    setError(null);
                    setGenerating(true);
                    setPolling(true);
                } else if (res?.state === "done" && res.svgAnimation) {
                    applyDone(res.svgAnimation, res.tts);
                }
            })
            .catch(() => undefined);
        return () => {
            active = false;
        };
    }, [errorItemId, svgAnimation]);

    // 轮询后台任务状态（短请求；切后台/锁屏只是定时器变慢，回来时 visibilitychange 立即查一次）
    useEffect(() => {
        if (!polling) return;
        let cancelled = false;
        const poll = async () => {
            try {
                const res = await apiClient.get<JobStatusResponse>(`/api/error-items/${errorItemId}/svg-animation`, { timeout: POLL_TIMEOUT_MS });
                if (cancelled) return;
                if (res?.state === "done") {
                    if (res.svgAnimation) {
                        applyDone(res.svgAnimation, res.tts);
                    } else {
                        setGenerating(false);
                        setPolling(false);
                        setError(language === "zh" ? "AI 没有返回有效的动画讲解，请重试" : "AI did not return a valid animation, please try again");
                    }
                    return;
                }
                if (res?.state === "error") {
                    setGenerating(false);
                    setPolling(false);
                    setError(res.message || (language === "zh" ? "生成动画讲解失败，请稍后重试" : "Failed to generate the animation, please try again later"));
                    return;
                }
                if (res?.state === "idle") {
                    idlePollsRef.current += 1;
                    if (idlePollsRef.current >= MAX_IDLE_POLLS) {
                        setGenerating(false);
                        setPolling(false);
                        setError(language === "zh"
                            ? "生成任务中断了（服务可能刚重启）。可以重新点生成，或刷新页面看看是否已经生成好。"
                            : "The generation task was interrupted (the server may have restarted). Try again or refresh to see if it finished.");
                    }
                    return;
                }
                // generating：一切正常
                idlePollsRef.current = 0;
                pollErrorsRef.current = 0;
            } catch (err) {
                if (cancelled) return;
                // 偶发网络抖动不算失败（任务在服务端继续跑）；连续多次失败才提示
                if (err instanceof ApiError && (err.status === 401 || err.status === 403 || err.status === 404)) {
                    setGenerating(false);
                    setPolling(false);
                    setError(err.status === 404
                        ? (language === "zh" ? "题目不存在或已被删除" : "Item not found")
                        : (language === "zh" ? "登录状态失效，请重新登录后刷新" : "Session expired, please sign in again"));
                    return;
                }
                pollErrorsRef.current += 1;
                if (pollErrorsRef.current >= MAX_POLL_ERRORS) {
                    setGenerating(false);
                    setPolling(false);
                    setError(language === "zh"
                        ? "网络不稳定，暂时查不到生成进度；服务端可能仍在生成，稍后刷新页面查看。"
                        : "Network unstable — the server may still be generating; refresh later to check.");
                }
            }
        };
        void poll();
        const timer = setInterval(() => { void poll(); }, POLL_INTERVAL_MS);
        const onVisible = () => {
            if (document.visibilityState === "visible") void poll();
        };
        document.addEventListener("visibilitychange", onVisible);
        return () => {
            cancelled = true;
            clearInterval(timer);
            document.removeEventListener("visibilitychange", onVisible);
        };
    }, [polling, errorItemId, language]);

    // 配了云端语音时生成完会顺带合成语音（多几秒），提示一下避免以为卡住
    const cloudHint = L("（配了云端语音时会一并合成语音）", " (cloud voice is synthesized too if configured)");
    const embeddedHash = svgAnimation ? getEmbeddedSourceHash(svgAnimation) : null;
    const outdated = Boolean(svgAnimation && embeddedHash && embeddedHash !== sourceHash);
    const busy = generating || deleting || voiceBusy;

    const messageOf = (err: unknown, fallback: string): string => {
        if (err instanceof ApiError) {
            const data = err.data as { message?: unknown } | null;
            if (err.status === 408) return L("请求超时了，请稍后重试", "Request timed out, please try again");
            if (typeof data?.message === "string" && data.message) return data.message;
        }
        return fallback;
    };

    const runGenerate = async (feedback: string) => {
        if (generating || deleting || !hasQuestionText) return;
        setJobKind("animation");
        setFeedbackOpen(false);
        setVoiceNotice(null);
        setGenerating(true);
        setError(null);
        pollErrorsRef.current = 0;
        idlePollsRef.current = 0;
        try {
            // 【2027-01-02 动画看配图】先按"整理图优先，否则橙框现裁（多张横向拼接）"准备题图；失败不影响生成
            let figureDataUrl: string | null = null;
            try {
                figureDataUrl = await resolveFigureInputForAi({ figureImage, cropRegions, originalImageUrl });
            } catch (figErr) {
                console.warn("[SvgAnimation] resolve figure failed, continue without figure", figErr);
            }
            // 只负责"启动任务"：服务端登记后立即返回（202 generating），不等 AI 生成完
            const res = await apiClient.post<JobStatusResponse & { svgAnimation?: string }>(
                `/api/error-items/${errorItemId}/svg-animation`,
                {
                    ...(feedback ? { feedback } : {}),
                    ...(figureDataUrl ? { figureDataUrl } : {}),
                },
                { timeout: START_TIMEOUT_MS },
            );
            // 兼容一次性返回（防御性）
            if (res?.svgAnimation && res.state !== "generating") {
                applyDone(res.svgAnimation, res.tts);
                return;
            }
            setPolling(true);
        } catch (err) {
            if (err instanceof ApiError && err.status === 409) {
                // 另一台设备/上一次点击已在生成：直接进入轮询，不报错
                setPolling(true);
                return;
            }
            setGenerating(false);
            setError(messageOf(err, L("启动生成失败，请稍后重试", "Failed to start generation, please try again later")));
        }
    };

    /** 空状态第一次生成：直接开始 */
    const handleFirstGenerate = () => { void runGenerate(""); };

    /** 已有动画：点「换一版」先打开反馈面板（可不选不填直接重新生成） */
    const openFeedback = () => {
        if (busy || !hasQuestionText) return;
        setError(null);
        setFeedbackOpen(true);
    };

    const handleRegenerateSubmit = () => {
        const fb = [...reasons, feedbackText.trim()].filter(Boolean).join("；").slice(0, 500);
        void runGenerate(fb);
    };

    /** 【2026-12-29 重写演讲稿】画面不变，只让 AI 按现有动画重写语音讲解稿（成功后自动预热新语音） */
    const runNarration = async () => {
        if (busy || !svgAnimation) return;
        setJobKind("narration");
        setGenerating(true);
        setError(null);
        setVoiceNotice(null);
        pollErrorsRef.current = 0;
        idlePollsRef.current = 0;
        try {
            const res = await apiClient.post<JobStatusResponse & { svgAnimation?: string }>(
                `/api/error-items/${errorItemId}/svg-animation/narration`,
                {},
                { timeout: START_TIMEOUT_MS },
            );
            if (res?.svgAnimation && res.state !== "generating") {
                applyDone(res.svgAnimation, res.tts);
                return;
            }
            setPolling(true);
        } catch (err) {
            if (err instanceof ApiError && err.status === 409) {
                setPolling(true);
                return;
            }
            setGenerating(false);
            setError(messageOf(err, L("启动重写演讲稿失败，请稍后重试", "Failed to start rewriting the script, please try again later")));
        }
    };

    /** 【2026-12-29 重新生成语音】忽略缓存重新合成全部段落的云端语音（仅云端语音模式显示） */
    const handleRegenerateVoice = async () => {
        if (voiceBusy || generating || deleting || !svgAnimation) return;
        const texts = (narrationSegments ?? []).map((segment) => segment.text);
        if (texts.length === 0) return;
        setVoiceBusy(true);
        setVoiceNotice(null);
        setError(null);
        try {
            const res = await apiClient.post<{ items?: { id: string; version: number }[] }>(
                "/api/tts/batch",
                { texts, regenerate: true },
                { timeout: 5 * 60 * 1000 },
            );
            const items = res?.items ?? [];
            // 新语音版本号写回内存地址表：播放时直接取新音频（?v=新版本绕过浏览器缓存）
            if (items.length === texts.length) {
                seedSpeechUrls(items.map((item, index) => ({ text: texts[index], id: item.id, version: item.version })));
            }
            setVoiceNotice(L("语音已重新生成，点播放即用新语音。", "Voice regenerated; press play to hear the new voice."));
        } catch (err) {
            if (err instanceof ApiError && err.status === 409) {
                setError(L("语音正在生成中，请稍候。", "Voice is already being generated, please wait."));
            } else {
                setError(messageOf(err, L("重新生成语音失败，请检查云端语音配置后重试", "Failed to regenerate voice; check the cloud voice settings and try again")));
            }
        } finally {
            setVoiceBusy(false);
        }
    };

    const toggleReason = (label: string) => {
        setReasons((prev) => (prev.includes(label) ? prev.filter((x) => x !== label) : [...prev, label]));
    };

    const handleDelete = async () => {
        if (busy) return;
        if (!window.confirm(L("确定删除这道题的动画讲解吗？删除后无法恢复。", "Delete the animated explanation for this question? This cannot be undone."))) {
            return;
        }
        setDeleting(true);
        setError(null);
        try {
            await apiClient.delete(`/api/error-items/${errorItemId}/svg-animation`);
            onChange(null);
        } catch (err) {
            setError(messageOf(err, L("删除动画讲解失败，请稍后重试", "Failed to delete the animation, please try again")));
        } finally {
            setDeleting(false);
        }
    };

    return (
        <Card data-testid="svg-animation-card" id="section-animation" data-section="animation" className={collapsed ? "scroll-mt-4 !py-1.5" : "scroll-mt-4"}>
            <CardHeader className={collapsed ? "!gap-0" : undefined}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle
                        className="flex select-none items-center gap-1.5 text-base"
                        onDoubleClick={onToggleCollapse ? (event) => { event.preventDefault(); onToggleCollapse(); } : undefined}
                        title={onToggleCollapse ? L("双击动画标题可收起/展开", "Double-click to collapse/expand") : undefined}
                    >
                        <Clapperboard className="h-4 w-4 shrink-0 text-brand" />
                        {L("动画讲解", "Animated explanation")}
                    </CardTitle>
                    <div className="ml-auto flex items-center gap-2">
                    {svgAnimation && !collapsed && (
                        <div className="flex flex-wrap items-center gap-1">
                            <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 gap-1 px-2 text-xs"
                                onClick={() => { void runNarration(); }}
                                disabled={busy}
                                title={L("重写演讲稿：让 AI 按当前动画重写语音讲解稿，画面不变", "Rewrite script: rewrite the voice script; the animation stays the same")}
                            >
                                {generating && jobKind === "narration" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <AudioLines className="h-3.5 w-3.5" />}
                                {generating && jobKind === "narration" ? L("改稿中…", "Rewriting…") : L("改稿", "Rewrite script")}
                            </Button>
                            {cloudVoice && !!narrationSegments?.length && (
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-8 gap-1 px-2 text-xs"
                                    onClick={() => { void handleRegenerateVoice(); }}
                                    disabled={busy}
                                    title={L("重新生成语音：忽略缓存，重新合成这个动画的云端语音（会消耗语音服务商额度）", "Re-voice: synthesize the cloud voice again, ignoring the cache (uses your TTS quota)")}
                                >
                                    {voiceBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                                    {voiceBusy ? L("重录中…", "Re-voicing…") : L("重录", "Re-voice")}
                                </Button>
                            )}
                            <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 gap-1 px-2 text-xs"
                                onClick={openFeedback}
                                disabled={busy || !hasQuestionText}
                                title={hasQuestionText ? L("换一版：整段重新生成，可填写哪里不满意", "Redo: regenerate the whole animation, optionally with feedback") : L("题目文字为空，无法生成", "No question text")}
                            >
                                {generating && jobKind === "animation" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                                {generating && jobKind === "animation" ? L("改版中…", "Regenerating…") : L("改版", "Redo")}
                            </Button>
                            <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 gap-1 px-2 text-xs text-destructive hover:text-destructive"
                                onClick={handleDelete}
                                disabled={busy}
                            >
                                {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                                {L("删除", "Delete")}
                            </Button>
                        </div>
                    )}
                    {onToggleCollapse && (
                        <CollapseButton collapsed={collapsed} onToggle={onToggleCollapse} label={L("动画", "Animation")} />
                    )}
                    </div>
                </div>
            </CardHeader>
            <CardContent className="space-y-3" hidden={collapsed}>
                {outdated && !generating && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-200">
                        <span className="flex items-start gap-2">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            {L("题目或解析改过了，这份讲解可能对不上，建议改版。", "The question or analysis has changed since this animation was made; consider redoing it.")}
                        </span>
                        <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={openFeedback} disabled={busy}>
                            {L("改版", "Redo")}
                        </Button>
                    </div>
                )}

                {voiceNotice && !generating && (
                    <p role="status" className="rounded-lg bg-brand/10 px-3 py-2 text-xs text-foreground">
                        {voiceNotice}
                    </p>
                )}

                {feedbackOpen && !generating && svgAnimation && (
                    <div className="space-y-2 rounded-xl border border-border/70 bg-background/40 p-3">
                        <p className="text-xs font-medium">
                            {L("哪里不满意？（可多选，可不填直接重新生成）", "What's wrong with it? (optional; pick any and regenerate)")}
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                            {FEEDBACK_REASONS.map((r) => {
                                const label = L(r.zh, r.en);
                                const active = reasons.includes(label);
                                return (
                                    <button
                                        key={r.key}
                                        type="button"
                                        aria-pressed={active}
                                        onClick={() => toggleReason(label)}
                                        className={cn(
                                            "rounded-full border px-2.5 py-1 text-xs transition-colors",
                                            active
                                                ? "border-brand bg-brand/10 text-brand"
                                                : "border-border text-muted-foreground hover:bg-accent"
                                        )}
                                    >
                                        {label}
                                    </button>
                                );
                            })}
                        </div>
                        <textarea
                            value={feedbackText}
                            onChange={(e) => setFeedbackText(e.target.value.slice(0, 300))}
                            rows={2}
                            placeholder={L("也可以自己写一句，比如：辅助线画到右边框外了", "Or describe it, e.g. the auxiliary line goes past the right edge")}
                            className="w-full resize-none rounded-lg border border-border/80 bg-background/70 px-2.5 py-1.5 text-xs leading-relaxed focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        />
                        <div className="flex flex-wrap gap-2">
                            <Button
                                size="sm"
                                className="h-8 gap-1.5 rounded-lg bg-brand px-3 text-xs text-brand-foreground hover:bg-brand/90"
                                onClick={handleRegenerateSubmit}
                                disabled={busy}
                            >
                                {generating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                                {L("重新生成", "Regenerate")}
                            </Button>
                            <Button
                                size="sm"
                                variant="outline"
                                className="h-8 rounded-lg px-3 text-xs"
                                onClick={() => setFeedbackOpen(false)}
                                disabled={busy}
                            >
                                {L("取消", "Cancel")}
                            </Button>
                        </div>
                    </div>
                )}

                {generating ? (
                    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-10 text-center">
                        <Loader2 className="h-6 w-6 animate-spin text-brand" />
                        <p className="text-sm font-medium">
                            {jobKind === "narration"
                                ? L("正在改稿…", "Rewriting the voice script…")
                                : L("正在生成动画讲解…", "Generating animated explanation…")}
                        </p>
                        <p className="text-xs tabular-nums text-muted-foreground">
                            {jobKind === "narration"
                                ? L(`已用 ${formatElapsed(elapsed)} · 画面不变，只重写朗读文字`, `${formatElapsed(elapsed)} elapsed · the animation stays the same, only the script is rewritten`)
                                : L(`已用 ${formatElapsed(elapsed)} · 一般需要 1~3 分钟，请不要重复点击${cloudHint}`, `${formatElapsed(elapsed)} elapsed · usually takes 1-3 minutes, please don't click repeatedly${cloudHint}`)}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                            {L("可以离开本页或锁屏，服务端会继续处理；回来自动显示结果（刷新也不会丢）。", "You can leave this page or lock the screen; processing continues on the server and will show up when you return (even after a refresh).")}
                        </p>
                    </div>
                ) : svgAnimation ? (
                    <SvgAnimationPlayer svg={svgAnimation} />
                ) : (
                    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-6 text-center">
                        <p className="text-sm text-foreground/85">
                            {L("让 AI 把这道题的解法演一遍：分步动画 + 画面下方字幕。", "Let AI act out the solution: a step-by-step animation with subtitles.")}
                        </p>
                        <Button
                            size="sm"
                            className="h-9 gap-1.5 rounded-xl bg-brand px-4 text-brand-foreground hover:bg-brand/90"
                            onClick={handleFirstGenerate}
                            disabled={busy || !hasQuestionText}
                            title={hasQuestionText ? undefined : L("题目文字为空，无法生成", "No question text")}
                        >
                            {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Clapperboard className="h-4 w-4" />}
                            {L("生成讲解", "Generate explanation")}
                        </Button>
                        <p className="text-[11px] text-muted-foreground">
                            {hasQuestionText
                                ? L("只在网页上看，不会打印到纸上。约需 1~3 分钟。", "Shown on the web page only — never printed. Takes about 1-3 minutes.")
                                : L("题目文字为空，先在左边补全题目再生成。", "Question text is empty; fill it in first.")}
                        </p>
                    </div>
                )}

                {error && (
                    <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">
                        {error}
                    </p>
                )}
            </CardContent>
        </Card>
    );
}
