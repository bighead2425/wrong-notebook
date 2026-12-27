"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Clapperboard, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient, ApiError } from "@/lib/api-client";
import { getEmbeddedSourceHash } from "@/lib/svg-animation";
import { cn } from "@/lib/utils";
import { seedSpeechUrls } from "@/lib/cloud-speech";
import { SvgAnimationPlayer } from "@/components/svg-animation-player";

/**
 * 错题详情页「动画讲解」卡片（【2026-12-27】）。
 *
 * 状态：没有 → 虚线框 +「生成讲解」；有 → 播放器 +「重新生成 / 删除」；
 * 生成中显示已用秒数（AI 一般要 1~3 分钟；同题重复请求服务端返回 409）。
 * 题目/答案/解析/错因改过（与生成时的来源哈希不一致）⇒ 黄条提示「可能对不上，建议换一版」（点子 C）。
 * 只显示在网页，不进纸（红线 6）。
 */

/** 前端等待上限：与服务端默认 600 秒超时对齐，略留余量 */
const GENERATE_TIMEOUT_MS = 610_000;

interface SvgAnimationExplainerProps {
    errorItemId: string;
    svgAnimation?: string | null;
    /** 由题目/答案/解析/错因现算的来源哈希（sourceHashOf） */
    sourceHash: string;
    hasQuestionText: boolean;
    onChange: (svgAnimation: string | null) => void;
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
}: SvgAnimationExplainerProps) {
    const { language } = useLanguage();
    const L = (zh: string, en: string) => (language === "zh" ? zh : en);

    const [generating, setGenerating] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [elapsed, setElapsed] = useState(0);
    const [error, setError] = useState<string | null>(null);
    const [feedbackOpen, setFeedbackOpen] = useState(false);
    const [reasons, setReasons] = useState<string[]>([]);
    const [feedbackText, setFeedbackText] = useState("");

    useEffect(() => {
        if (!generating) return;
        setElapsed(0);
        const timer = setInterval(() => setElapsed((s) => s + 1), 1000);
        return () => clearInterval(timer);
    }, [generating]);

    // 切到别的题时清掉上一题的报错/反馈草稿
    useEffect(() => {
        setError(null);
        setFeedbackOpen(false);
        setReasons([]);
        setFeedbackText("");
    }, [errorItemId]);

    // 配了云端语音时生成完会顺带合成语音（多几秒），提示一下避免以为卡住
    const cloudHint = L("（配了云端语音时会一并合成语音）", " (cloud voice is synthesized too if configured)");
    const embeddedHash = svgAnimation ? getEmbeddedSourceHash(svgAnimation) : null;
    const outdated = Boolean(svgAnimation && embeddedHash && embeddedHash !== sourceHash);
    const busy = generating || deleting;

    const messageOf = (err: unknown, fallback: string): string => {
        if (err instanceof ApiError) {
            const data = err.data as { message?: unknown } | null;
            if (err.status === 408) return L("生成超时了，请稍后重试", "Generation timed out, please try again");
            if (typeof data?.message === "string" && data.message) return data.message;
        }
        return fallback;
    };

    const runGenerate = async (feedback: string) => {
        if (generating || deleting || !hasQuestionText) return;
        setFeedbackOpen(false);
        setGenerating(true);
        setError(null);
        try {
            const res = await apiClient.post<{
                svgAnimation: string;
                tts?: { items?: { text: string; id: string; version: number }[] };
            }>(
                `/api/error-items/${errorItemId}/svg-animation`,
                feedback ? { feedback } : {},
                { timeout: GENERATE_TIMEOUT_MS },
            );
            if (res?.svgAnimation) {
                // 生成时服务端已顺手合成好语音：把音频地址预热进内存表，点喇叭不再请求 TTS
                if (res.tts?.items?.length) seedSpeechUrls(res.tts.items);
                onChange(res.svgAnimation);
                setReasons([]);
                setFeedbackText("");
            } else {
                setError(L("AI 没有返回有效的动画讲解，请重试", "AI did not return a valid animation, please try again"));
            }
        } catch (err) {
            setError(messageOf(err, L("生成动画讲解失败，请稍后重试", "Failed to generate the animation, please try again later")));
        } finally {
            setGenerating(false);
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
        <Card data-testid="svg-animation-card">
            <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle className="flex items-center gap-2 text-base">
                        <Clapperboard className="h-4 w-4 text-brand" />
                        {L("动画讲解", "Animated explanation")}
                    </CardTitle>
                    {svgAnimation && (
                        <div className="flex items-center gap-1">
                            <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 gap-1 px-2 text-xs"
                                onClick={openFeedback}
                                disabled={busy || !hasQuestionText}
                                title={hasQuestionText ? undefined : L("题目文字为空，无法生成", "No question text")}
                            >
                                {generating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                                {generating ? L("生成中…", "Generating…") : L("换一版", "Regenerate")}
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
                </div>
            </CardHeader>
            <CardContent className="space-y-3">
                {outdated && !generating && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-200">
                        <span className="flex items-start gap-2">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            {L("题目或解析改过了，这份讲解可能对不上，建议换一版。", "The question or analysis has changed since this animation was made; consider regenerating it.")}
                        </span>
                        <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={openFeedback} disabled={busy}>
                            {L("换一版", "Regenerate")}
                        </Button>
                    </div>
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
                            {L("正在生成动画讲解…", "Generating animated explanation…")}
                        </p>
                        <p className="text-xs tabular-nums text-muted-foreground">
                            {L(`已用 ${formatElapsed(elapsed)} · 一般需要 1~3 分钟，请不要重复点击${cloudHint}`, `${formatElapsed(elapsed)} elapsed · usually takes 1-3 minutes, please don't click repeatedly${cloudHint}`)}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                            {L("即使离开本页，服务端也会继续生成并保存，回来后刷新即可看到。", "Generation continues on the server even if you leave this page; refresh later to see the result.")}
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
