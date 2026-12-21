"use client";

import Link from "next/link";
import { Check, X } from "lucide-react";
import { QuestionFigure } from "@/components/kg/question-figure";
import { kgDifficultyLabel } from "@/lib/kg/labels";
import { useMemo, useState } from "react";

/**
 * 知识点练习：一次 4 题（basic → standard → challenge）。
 *
 * 【2026-12-04】为什么先做“练一练”而不是直接上自适应诊断：
 *   自适应诊断要先把“连对判掌握 / 答错回溯先修”的引擎写对（并配测试），
 *   而题库与判分这条链路可以先独立验证。练一练跑顺了，诊断只是在它上面加一层选题策略。
 *
 * 判分：选项题比 key，数值/填空比规范化后的文本（去空格、全角转半角、分数写法归一）。
 *
 * 【2026-12-22 视觉重做】
 *   · 顶部只留「第 X / N 题 + 进度段 + 已对」，难度换中文小标签；
 *   · 题干 16~17px 成为主角，配图放大居中；
 *   · 输入/选项更像"答题"，「提交 / 下一题」改通栏 48px 品牌橙主按钮；
 *   · 结果页改成「分数卡 + 逐题回顾」，不再是 4 条边框小字。
 */

export type QuizQuestion = {
    id: string;
    prompt: string;
    type: string;
    difficulty: string;
    choices: Array<{ key: string; text: string }> | null;
    answer: string;
    explanation: string | null;
    figure: string | null;
};

function normalize(s: string): string {
    return s
        .trim()
        .replace(/\s+/g, "")
        .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
        .replace(/[，。；：]/g, (c) => ({ "，": ",", "。": ".", "；": ";", "：": ":" })[c] || c)
        .toLowerCase();
}

function isCorrect(q: QuizQuestion, input: string): boolean {
    if (q.choices?.length) return normalize(input).toUpperCase() === normalize(q.answer).toUpperCase();
    return normalize(input) === normalize(q.answer);
}

export function KgQuiz({ topicName, questions }: { topicName: string; questions: QuizQuestion[] }) {
    const [index, setIndex] = useState(0);
    const [input, setInput] = useState("");
    const [checked, setChecked] = useState(false);
    const [results, setResults] = useState<boolean[]>([]);

    const q = questions[index];
    const done = index >= questions.length;
    const score = useMemo(() => results.filter(Boolean).length, [results]);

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
                        const ok = results[i];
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
                                    答案：{item.answer}
                                    {item.explanation ? ` · ${item.explanation}` : ""}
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

    const submit = () => {
        if (!input.trim()) return;
        const ok = isCorrect(q, input);
        setResults((prev) => [...prev, ok]);
        setChecked(true);
    };

    const next = () => {
        setIndex((i) => i + 1);
        setInput("");
        setChecked(false);
    };

    const difficulty = kgDifficultyLabel(q.difficulty);
    const lastCorrect = results[results.length - 1];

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
                                        ? results[i]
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
                                    }`}
                                >
                                    <input
                                        type="radio"
                                        name={q.id}
                                        value={c.key}
                                        checked={on}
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
                            onChange={(e) => setInput(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === "Enter") submit();
                            }}
                            placeholder="在这里写答案"
                            className="mt-1.5 h-12 w-full rounded-xl border border-border bg-background px-4 text-base outline-none transition-shadow placeholder:text-muted-foreground/70 focus:border-brand focus:ring-2 focus:ring-brand/20"
                        />
                    </div>
                )}
            </div>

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
                        {lastCorrect ? "答对了" : `不对，正确答案是 ${q.answer}`}
                    </div>
                    {q.explanation && <p className="mt-2 text-sm leading-6 opacity-90">{q.explanation}</p>}
                    <button
                        onClick={next}
                        className="mt-4 h-11 w-full rounded-xl bg-brand text-sm font-semibold text-brand-foreground transition-opacity hover:opacity-90"
                    >
                        {index + 1 === questions.length ? "看结果" : "下一题"}
                    </button>
                </div>
            ) : (
                <button
                    onClick={submit}
                    disabled={!input.trim()}
                    className="h-12 w-full rounded-xl bg-brand text-[15px] font-semibold text-brand-foreground transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:bg-secondary disabled:text-muted-foreground"
                >
                    提交
                </button>
            )}
        </div>
    );
}
