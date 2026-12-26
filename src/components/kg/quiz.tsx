"use client";

import Link from "next/link";
import { Check, X } from "lucide-react";
import { QuestionFigure } from "@/components/kg/question-figure";
import { kgDifficultyLabel } from "@/lib/kg/labels";
import { useMemo, useRef, useState } from "react";

/**
 * 知识点练习：一次 4 题（basic → standard → challenge）。
 *
 * 【2026-12-04】为什么先做“练一练”而不是直接上自适应诊断：
 *   自适应诊断要先把“连对判掌握 / 答错回溯先修”的引擎写对（并配测试），
 *   而题库与判分这条链路可以先独立验证。练一练跑顺了，诊断只是在它上面加一层选题策略。
 *
 * 【2026-12-22 视觉重做】
 *   · 顶部只留「第 X / N 题 + 进度段 + 已对」，难度换中文小标签；
 *   · 题干 16~17px 成为主角，配图放大居中；
 *   · 输入/选项更像"答题"，「提交 / 下一题」改通栏 48px 品牌橙主按钮；
 *   · 结果页改成「分数卡 + 逐题回顾」，不再是 4 条边框小字。
 *
 * 【2026-12-26 T2】判分改在服务端：
 *   · 题目对象不再带 answer / explanation；提交 POST /api/kg/practice/answer，
 *     服务端判分并写 KgAttempt(source='practice') 成功后才返回 feedback；
 *   · 提交中禁用 + 单飞锁防连点；失败给内联错误提示，保留输入、可手动重试（不自动重试）。
 */

export type QuizQuestion = {
    id: string;
    prompt: string;
    type: string;
    difficulty: string;
    choices: Array<{ key: string; text: string }> | null;
    figure: string | null;
};

type QuizFeedback = {
    verdict: "correct" | "wrong";
    answer: string;
    explanation: string | null;
};

export function KgQuiz({ topicName, questions }: { topicName: string; questions: QuizQuestion[] }) {
    const [index, setIndex] = useState(0);
    const [input, setInput] = useState("");
    const [checked, setChecked] = useState(false);
    const [results, setResults] = useState<QuizFeedback[]>([]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const inFlight = useRef(false);

    const q = questions[index];
    const done = index >= questions.length;
    const score = useMemo(() => results.filter((r) => r.verdict === "correct").length, [results]);

    if (!questions.length) {
        return <p className="text-sm text-muted-foreground">这个知识点暂时没有练习题。</p>;
    }

    if (done) {
        return (
            <div className="space-y-4">
                <div className="rounded-2xl border border-border/70 bg-card px-5 py-6 text-center">
                    <p className="text-xs text-muted-foreground">{topicName}</p>
                    <p className="mt-1.5 text-3xl font-semibold tabular-nums tracking-tight">
                        {score}
                        <span className="text-lg font-normal text-muted-foreground"> / {questions.length}</span>
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">
                        完成 {questions.length} 题，答对 {score} 题
                    </p>
                </div>

                <ul className="space-y-2">
                    {questions.map((item, i) => {
                        const fb = results[i];
                        const ok = fb?.verdict === "correct";
                        return (
                            <li key={item.id} className="rounded-2xl border border-border/60 bg-card px-4 py-3.5">
                                <div className="flex items-center gap-2 text-xs">
                                    <span
                                        className={`inline-flex h-5 w-5 items-center justify-center rounded-full ${
                                            ok
                                                ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                                                : "bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                                        }`}
                                    >
                                        {ok ? <Check className="h-3 w-3" strokeWidth={3} /> : <X className="h-3 w-3" strokeWidth={3} />}
                                    </span>
                                    <span className="font-medium text-muted-foreground">第 {i + 1} 题</span>
                                </div>
                                <p className="mt-2 text-sm leading-relaxed">{item.prompt}</p>
                                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                                    答案：{fb?.answer ?? "—"}
                                    {fb?.explanation ? ` · ${fb.explanation}` : ""}
                                </p>
                            </li>
                        );
                    })}
                </ul>

                <div className="flex gap-2">
                    <button
                        onClick={() => {
                            setIndex(0);
                            setInput("");
                            setChecked(false);
                            setResults([]);
                            setError(null);
                        }}
                        className="h-11 flex-1 rounded-xl border border-border bg-card text-sm font-medium transition-colors hover:bg-accent"
                    >
                        再做一遍
                    </button>
                    <Link
                        href="/kg"
                        className="inline-flex h-11 flex-1 items-center justify-center rounded-xl bg-brand text-sm font-semibold text-brand-foreground transition-opacity hover:opacity-90"
                    >
                        回图谱
                    </Link>
                </div>
            </div>
        );
    }

    const submit = async () => {
        if (!input.trim() || busy || checked || inFlight.current) return;
        inFlight.current = true;
        setBusy(true);
        setError(null);
        try {
            const r = await fetch("/api/kg/practice/answer", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ questionId: q.id, answer: input }),
            });
            let d: unknown = null;
            try {
                d = await r.json();
            } catch {
                d = null;
            }
            if (!r.ok) {
                const errBody = d as { message?: unknown } | null;
                const msg =
                    typeof errBody?.message === "string" && errBody.message
                        ? errBody.message
                        : "提交失败，请检查网络后重试";
                throw new Error(msg);
            }
            const fb = (d as { feedback?: unknown } | null)?.feedback as Partial<QuizFeedback> | null | undefined;
            if (!fb) throw new Error("服务端返回格式异常，请重试");
            const verdict = fb.verdict;
            const answer = fb.answer;
            if ((verdict !== "correct" && verdict !== "wrong") || typeof answer !== "string") {
                throw new Error("服务端返回格式异常，请重试");
            }
            const feedback: QuizFeedback = {
                verdict,
                answer,
                explanation: typeof fb.explanation === "string" ? fb.explanation : null,
            };
            setResults((prev) => [...prev, feedback]);
            setChecked(true);
        } catch (e) {
            // fetch 网络失败抛 TypeError（"Failed to fetch"）⇒ 统一中文提示；
            // 服务端返回的错误 / 格式异常保留自己的 message。
            const msg =
                e instanceof Error && e.name !== "TypeError" && e.message
                    ? e.message
                    : "提交失败，请检查网络后重试";
            setError(msg);
        } finally {
            inFlight.current = false;
            setBusy(false);
        }
    };

    const next = () => {
        setIndex((i) => i + 1);
        setInput("");
        setChecked(false);
        setError(null);
    };

    const difficulty = kgDifficultyLabel(q.difficulty);
    const lastFeedback = results[results.length - 1];
    const lastCorrect = lastFeedback?.verdict === "correct";

    return (
        <div className="space-y-4">
            {/* 进度条：只留「第几题 / 每题的彩色小段 / 已对」 */}
            <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold tabular-nums">
                        第 {index + 1} / {questions.length} 题
                    </span>
                    <span className="flex items-center gap-1" aria-hidden="true">
                        {questions.map((_, i) => (
                            <span
                                key={i}
                                className={`h-1.5 w-5 rounded-full transition-colors ${
                                    i < results.length
                                        ? results[i]?.verdict === "correct"
                                            ? "bg-emerald-500"
                                            : "bg-rose-500"
                                        : i === index
                                          ? "bg-brand"
                                          : "bg-secondary"
                                }`}
                            />
                        ))}
                    </span>
                    {difficulty && (
                        <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] text-muted-foreground">
                            {difficulty}
                        </span>
                    )}
                </div>
                <span className="shrink-0 text-xs text-muted-foreground">
                    已对 <span className="font-semibold tabular-nums text-foreground">{score}</span>
                </span>
            </div>

            {/* 题卡：题干是主角 */}
            <div className="rounded-2xl border border-border/70 bg-card p-5 sm:p-6">
                <p className="whitespace-pre-wrap text-[16px] leading-[1.8] text-foreground sm:text-[17px]">{q.prompt}</p>

                <QuestionFigure figure={q.figure} />

                {q.choices?.length ? (
                    <div className="mt-5 space-y-2.5">
                        {q.choices.map((c) => {
                            const on = input === c.key;
                            return (
                                <label
                                    key={c.key}
                                    className={`flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 text-[15px] leading-relaxed transition-colors focus-within:ring-2 focus-within:ring-brand/25 ${
                                        on
                                            ? "border-brand bg-brand-soft text-foreground"
                                            : "border-border bg-background/40 hover:bg-accent/50"
                                    } ${busy ? "cursor-not-allowed opacity-70" : ""}`}
                                >
                                    <input
                                        type="radio"
                                        name={q.id}
                                        value={c.key}
                                        checked={on}
                                        disabled={busy}
                                        onChange={() => setInput(c.key)}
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
                        <label className="text-xs font-medium text-muted-foreground" htmlFor={`kg-answer-${q.id}`}>
                            你的答案
                        </label>
                        <input
                            id={`kg-answer-${q.id}`}
                            value={input}
                            disabled={busy}
                            onChange={(e) => setInput(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === "Enter") void submit();
                            }}
                            placeholder="在这里写答案"
                            className="mt-1.5 h-12 w-full rounded-xl border border-border bg-background px-4 text-base outline-none transition-shadow placeholder:text-muted-foreground/70 focus:border-brand focus:ring-2 focus:ring-brand/20 disabled:cursor-not-allowed disabled:opacity-70"
                        />
                    </div>
                )}
            </div>

            {error && (
                <p
                    role="alert"
                    className="rounded-2xl border border-rose-300/70 bg-rose-50 px-4 py-3 text-sm leading-relaxed text-rose-950 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-100"
                >
                    {error}
                </p>
            )}

            {checked ? (
                <div
                    className={`rounded-2xl border p-4 text-sm sm:p-5 ${
                        lastCorrect
                            ? "border-emerald-300/70 bg-emerald-50 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100"
                            : "border-rose-300/70 bg-rose-50 text-rose-950 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-100"
                    }`}
                >
                    <div className="flex items-center gap-2 text-[15px] font-semibold">
                        {lastCorrect ? (
                            <Check className="h-4 w-4 shrink-0" strokeWidth={2.5} />
                        ) : (
                            <X className="h-4 w-4 shrink-0" strokeWidth={2.5} />
                        )}
                        {lastCorrect ? "答对了" : `不对，正确答案是 ${lastFeedback?.answer ?? ""}`}
                    </div>
                    {lastFeedback?.explanation && (
                        <p className="mt-2 text-sm leading-6 opacity-90">{lastFeedback.explanation}</p>
                    )}
                    <button
                        onClick={next}
                        className="mt-4 h-11 w-full rounded-xl bg-brand text-sm font-semibold text-brand-foreground transition-opacity hover:opacity-90"
                    >
                        {index + 1 === questions.length ? "看结果" : "下一题"}
                    </button>
                </div>
            ) : (
                <button
                    onClick={() => void submit()}
                    disabled={!input.trim() || busy}
                    className="h-12 w-full rounded-xl bg-brand text-[15px] font-semibold text-brand-foreground transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:bg-secondary disabled:text-muted-foreground"
                >
                    {busy ? "提交中…" : "提交"}
                </button>
            )}
        </div>
    );
}
