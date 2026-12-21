"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, X } from "lucide-react";
import { QuestionFigure } from "@/components/kg/question-figure";
import { kgDifficultyLabel } from "@/lib/kg/labels";

/**
 * 诊断运行器（客户端）：负责一题一题地问与展示报告。
 *
 * 【2026-12-05】判分在服务端：这里只提交“我选的/我写的”，
 * 由接口返回对错、正确答案与解析。所以题目对象里没有 answer 字段。
 *
 * 【2026-12-22 视觉重做】与练一练共用同一套答题语言：
 *   · 顶部一张轻卡：正在诊断的知识点 + 第几题 / 最多几题 + 细进度条；
 *   · 题干 16~17px、配图放大、通栏橙色提交/继续；
 *   · 报告：总分卡 → 根因高亮 → 薄弱/不稳/已掌握分组 → 补学顺序（圆形序号）。
 */

type Question = {
    sessionId: string;
    topicId: string;
    topicName: string;
    questionId: string;
    prompt: string;
    difficulty: string;
    choices: Array<{ key: string; text: string }> | null;
    figure: string | null;
    answered: number;
    limit: number;
};

type Feedback = { verdict: "correct" | "wrong"; answer: string; explanation: string | null };

type Report = {
    sessionId: string;
    answered: number;
    mastered: Array<{ id: string; name: string; grade: number }>;
    shaky: Array<{ id: string; name: string; grade: number }>;
    weak: Array<{ id: string; name: string; grade: number }>;
    roots: Array<{ id: string; name: string; grade: number }>;
    path: Array<{ id: string; name: string; grade: number }>;
};

export function DiagnoseRunner({ targetId, targetName }: { targetId: string; targetName: string }) {
    const [question, setQuestion] = useState<Question | null>(null);
    const [pending, setPending] = useState<Question | null>(null);
    const [feedback, setFeedback] = useState<Feedback | null>(null);
    const [report, setReport] = useState<Report | null>(null);
    const [input, setInput] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const started = useRef(false);

    const start = useCallback(async () => {
        setBusy(true);
        setError(null);
        setReport(null);
        setFeedback(null);
        setPending(null);
        setInput("");
        try {
            const r = await fetch("/api/kg/diagnose/start", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ targetId }),
            });
            const d = await r.json();
            if (!r.ok) throw new Error(d?.error?.message || d?.message || "开始失败");
            if (d.question) setQuestion(d.question);
            else if (d.report) setReport(d.report);
            else throw new Error("没有拿到题目");
        } catch (e) {
            setError(e instanceof Error ? e.message : "开始失败");
        } finally {
            setBusy(false);
        }
    }, [targetId]);

    useEffect(() => {
        if (started.current) return;
        started.current = true;
        void start();
    }, [start]);

    const submit = async () => {
        if (!question || !input.trim() || busy) return;
        setBusy(true);
        setError(null);
        try {
            const r = await fetch("/api/kg/diagnose/answer", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ sessionId: question.sessionId, answer: input }),
            });
            const d = await r.json();
            if (!r.ok) throw new Error(d?.error?.message || d?.message || "提交失败");
            setFeedback(d.feedback);
            if (d.question) setPending(d.question);
            if (d.report) setReport(d.report);
        } catch (e) {
            setError(e instanceof Error ? e.message : "提交失败");
        } finally {
            setBusy(false);
        }
    };

    const next = () => {
        setFeedback(null);
        setInput("");
        if (pending) {
            setQuestion(pending);
            setPending(null);
        } else {
            setQuestion(null);
        }
    };

    if (error) {
        return (
            <div className="rounded-2xl border border-rose-300/70 bg-rose-50/70 p-5 text-sm text-rose-900 dark:border-rose-800 dark:bg-rose-950/30 dark:text-rose-200">
                <p>{error}</p>
                <button
                    onClick={() => void start()}
                    className="mt-3 h-10 rounded-xl border border-rose-300 bg-card px-4 text-sm font-medium text-foreground transition-colors hover:bg-accent dark:border-rose-800"
                >
                    重试
                </button>
            </div>
        );
    }

    if (report) {
        const groups = [
            { title: "薄弱", items: report.weak, dot: "bg-rose-500" },
            { title: "不稳", items: report.shaky, dot: "bg-amber-500" },
            { title: "已掌握", items: report.mastered, dot: "bg-emerald-500" },
        ].filter((g) => g.items.length > 0);

        return (
            <div className="space-y-4">
                <div className="rounded-2xl border border-border/70 bg-card p-5 sm:p-6">
                    <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                            <p className="text-xs font-medium tracking-wide text-muted-foreground">诊断完成</p>
                            <h2 className="mt-1 text-xl font-semibold leading-snug tracking-tight">{targetName}</h2>
                            <p className="mt-1 text-sm text-muted-foreground">共答 {report.answered} 题</p>
                        </div>
                        <span className="shrink-0 rounded-full bg-secondary px-3 py-1 text-[11px] tabular-nums text-muted-foreground">
                            {report.answered} 题
                        </span>
                    </div>
                </div>

                {report.roots.length > 0 && (
                    <div className="rounded-2xl border border-amber-300/80 bg-amber-50 p-5 dark:border-amber-700/60 dark:bg-amber-950/30">
                        <div className="text-sm font-semibold text-amber-900 dark:text-amber-200">根因可能在这里</div>
                        <ul className="mt-2.5 space-y-1.5 text-sm">
                            {report.roots.map((t) => (
                                <li key={t.id} className="flex items-baseline justify-between gap-3">
                                    <Link
                                        href={`/kg?topic=${t.id}`}
                                        className="font-medium text-amber-950 underline decoration-amber-400/70 underline-offset-4 transition-colors hover:decoration-amber-700 dark:text-amber-100"
                                    >
                                        {t.name}
                                    </Link>
                                    <span className="shrink-0 text-[11px] text-amber-900/65 dark:text-amber-200/65">
                                        {t.grade} 年级
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </div>
                )}

                {groups.length > 0 && (
                    <div className={`grid gap-3 ${groups.length > 1 ? "sm:grid-cols-2" : ""}`}>
                        {groups.map((g) => (
                            <section key={g.title} className="rounded-2xl border border-border/70 bg-card p-4">
                                <h3 className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                                    <span className={`h-1.5 w-1.5 rounded-full ${g.dot}`} />
                                    {g.title}
                                    <span className="font-normal tabular-nums">{g.items.length}</span>
                                </h3>
                                <ul className="mt-2 space-y-1.5 text-sm">
                                    {g.items.map((t) => (
                                        <li key={t.id} className="flex items-baseline justify-between gap-3">
                                            <Link
                                                href={`/kg?topic=${t.id}`}
                                                className="underline decoration-border underline-offset-4 transition-colors hover:decoration-brand"
                                            >
                                                {t.name}
                                            </Link>
                                            <span className="shrink-0 text-[11px] text-muted-foreground">{t.grade} 年级</span>
                                        </li>
                                    ))}
                                </ul>
                            </section>
                        ))}
                    </div>
                )}

                {report.path.length > 0 && (
                    <section className="rounded-2xl border border-border/70 bg-card p-4 sm:p-5">
                        <h3 className="text-xs font-semibold tracking-wide text-muted-foreground">建议补学顺序</h3>
                        <ol className="mt-3 space-y-2">
                            {report.path.map((t, i) => (
                                <li key={t.id} className="flex items-start gap-2.5 text-sm leading-snug">
                                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand text-[11px] font-semibold tabular-nums text-brand-foreground">
                                        {i + 1}
                                    </span>
                                    <span className="min-w-0 flex-1">
                                        {t.name}
                                        <span className="ml-1.5 text-[11px] text-muted-foreground">{t.grade} 年级</span>
                                    </span>
                                </li>
                            ))}
                        </ol>
                    </section>
                )}

                <div className="flex gap-2">
                    <button
                        onClick={() => void start()}
                        className="h-11 flex-1 rounded-xl bg-brand text-sm font-semibold text-brand-foreground transition-opacity hover:opacity-90"
                    >
                        再测一次
                    </button>
                    <Link
                        href="/kg"
                        className="inline-flex h-11 flex-1 items-center justify-center rounded-xl border border-border bg-card text-sm font-medium transition-colors hover:bg-accent"
                    >
                        回图谱
                    </Link>
                </div>
            </div>
        );
    }

    if (!question) {
        return (
            <div className="rounded-2xl border border-border/70 bg-card p-10 text-center">
                <div
                    className="mx-auto mb-3 h-6 w-6 animate-spin rounded-full border-2 border-border border-t-brand"
                    aria-hidden="true"
                />
                <p className="text-sm text-muted-foreground">{busy ? "正在准备题目…" : "准备中…"}</p>
            </div>
        );
    }

    const diff = kgDifficultyLabel(question.difficulty);
    const progressPct = Math.min(100, Math.round((question.answered / Math.max(1, question.limit)) * 100));
    const locked = Boolean(feedback);

    return (
        <div className="space-y-4">
            {/* 进度轻卡：当前知识点 + 第几题 + 细进度条 */}
            <div className="rounded-2xl border border-border/70 bg-card px-4 py-3.5 sm:px-5">
                <div className="flex items-end justify-between gap-3">
                    <div className="min-w-0">
                        <p className="text-[11px] text-muted-foreground">正在诊断</p>
                        <p className="mt-0.5 truncate text-sm font-semibold">{question.topicName}</p>
                    </div>
                    <div className="shrink-0 text-right">
                        <p className="text-sm font-semibold tabular-nums">第 {question.answered + 1} 题</p>
                        <p className="text-[11px] text-muted-foreground">
                            最多 {question.limit} 题{diff ? ` · ${diff}` : ""}
                        </p>
                    </div>
                </div>
                <div
                    className="mt-3 h-1 overflow-hidden rounded-full bg-secondary"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={question.limit}
                    aria-valuenow={question.answered}
                >
                    <div
                        className="h-full rounded-full bg-brand transition-[width] duration-300"
                        style={{ width: `${progressPct}%` }}
                    />
                </div>
            </div>

            {/* 题卡 */}
            <div className="rounded-2xl border border-border/70 bg-card p-5 sm:p-6">
                <p className="whitespace-pre-wrap text-[16px] leading-[1.8] text-foreground sm:text-[17px]">{question.prompt}</p>

                <QuestionFigure figure={question.figure} />

                {question.choices?.length ? (
                    <div className="mt-5 space-y-2.5">
                        {question.choices.map((c) => {
                            const on = input === c.key;
                            return (
                                <label
                                    key={c.key}
                                    className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-[15px] leading-relaxed transition-colors focus-within:ring-2 focus-within:ring-brand/25 ${
                                        locked ? "pointer-events-none opacity-75" : "cursor-pointer"
                                    } ${
                                        on
                                            ? "border-brand bg-brand-soft text-foreground"
                                            : "border-border bg-background/40 hover:bg-accent/50"
                                    }`}
                                >
                                    <input
                                        type="radio"
                                        name={question.questionId}
                                        value={c.key}
                                        checked={on}
                                        onChange={() => setInput(c.key)}
                                        disabled={locked}
                                        className="sr-only"
                                    />
                                    <span
                                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold ${
                                            on
                                                ? "border-brand bg-brand text-brand-foreground"
                                                : "border-border text-muted-foreground"
                                        }`}
                                    >
                                        {c.key}
                                    </span>
                                    <span>{c.text}</span>
                                </label>
                            );
                        })}
                    </div>
                ) : (
                    <div className="mt-5">
                        <label className="text-xs font-medium text-muted-foreground" htmlFor={`diag-answer-${question.questionId}`}>
                            你的答案
                        </label>
                        <input
                            id={`diag-answer-${question.questionId}`}
                            value={input}
                            onChange={(e) => setInput(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === "Enter") void submit();
                            }}
                            disabled={locked}
                            placeholder="在这里写答案"
                            className="mt-1.5 h-12 w-full rounded-xl border border-border bg-background px-4 text-base outline-none transition-shadow placeholder:text-muted-foreground/70 focus:border-brand focus:ring-2 focus:ring-brand/20 disabled:opacity-70"
                        />
                    </div>
                )}
            </div>

            {feedback ? (
                <div
                    className={`rounded-2xl border p-4 text-sm sm:p-5 ${
                        feedback.verdict === "correct"
                            ? "border-emerald-300/70 bg-emerald-50 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100"
                            : "border-rose-300/70 bg-rose-50 text-rose-950 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-100"
                    }`}
                >
                    <div className="flex items-center gap-2 text-[15px] font-semibold">
                        {feedback.verdict === "correct" ? (
                            <Check className="h-4 w-4 shrink-0" strokeWidth={2.5} />
                        ) : (
                            <X className="h-4 w-4 shrink-0" strokeWidth={2.5} />
                        )}
                        {feedback.verdict === "correct" ? "答对了" : `不对，正确答案是 ${feedback.answer}`}
                    </div>
                    {feedback.explanation && <p className="mt-2 text-sm leading-6 opacity-90">{feedback.explanation}</p>}
                    <button
                        onClick={next}
                        className="mt-4 h-11 w-full rounded-xl bg-brand text-sm font-semibold text-brand-foreground transition-opacity hover:opacity-90"
                    >
                        继续
                    </button>
                </div>
            ) : (
                <button
                    onClick={() => void submit()}
                    disabled={!input.trim() || busy}
                    className="h-12 w-full rounded-xl bg-brand text-[15px] font-semibold text-brand-foreground transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:bg-secondary disabled:text-muted-foreground"
                >
                    {busy ? "判分中…" : "提交"}
                </button>
            )}
        </div>
    );
}
