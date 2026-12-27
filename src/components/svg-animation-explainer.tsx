"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Clapperboard, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient, ApiError } from "@/lib/api-client";
import { getEmbeddedSourceHash } from "@/lib/svg-animation";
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

    useEffect(() => {
        if (!generating) return;
        setElapsed(0);
        const timer = setInterval(() => setElapsed((s) => s + 1), 1000);
        return () => clearInterval(timer);
    }, [generating]);

    // 切到别的题时清掉上一题的报错/忙碌状态
    useEffect(() => {
        setError(null);
    }, [errorItemId]);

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

    const handleGenerate = async () => {
        if (generating || deleting || !hasQuestionText) return;
        if (svgAnimation && !window.confirm(L("重新生成会覆盖现有动画讲解，继续吗？", "Regenerate will overwrite the current explanation. Continue?"))) {
            return;
        }
        setGenerating(true);
        setError(null);
        try {
            const res = await apiClient.post<{ svgAnimation: string }>(
                `/api/error-items/${errorItemId}/svg-animation`,
                {},
                { timeout: GENERATE_TIMEOUT_MS },
            );
            if (res?.svgAnimation) onChange(res.svgAnimation);
            else setError(L("AI 没有返回有效的动画讲解，请重试", "AI did not return a valid animation, please try again"));
        } catch (err) {
            setError(messageOf(err, L("生成动画讲解失败，请稍后重试", "Failed to generate the animation, please try again later")));
        } finally {
            setGenerating(false);
        }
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
                                onClick={handleGenerate}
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
                        <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={handleGenerate} disabled={busy}>
                            {L("换一版", "Regenerate")}
                        </Button>
                    </div>
                )}

                {generating ? (
                    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-10 text-center">
                        <Loader2 className="h-6 w-6 animate-spin text-brand" />
                        <p className="text-sm font-medium">
                            {L("正在生成动画讲解…", "Generating animated explanation…")}
                        </p>
                        <p className="text-xs tabular-nums text-muted-foreground">
                            {L(`已用 ${formatElapsed(elapsed)} · 一般需要 1~3 分钟，请不要重复点击`, `${formatElapsed(elapsed)} elapsed · usually takes 1-3 minutes, please don't click repeatedly`)}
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
                            onClick={handleGenerate}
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
