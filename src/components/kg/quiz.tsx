"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

/**
 * 知识点练习：一次 4 题（basic → standard → challenge）。
 *
 * 【2026-12-04】为什么先做“练一练”而不是直接上自适应诊断：
 *   自适应诊断要先把“连对判掌握 / 答错回溯先修”的引擎写对（并配测试），
 *   而题库与判分这条链路可以先独立验证。练一练跑顺了，诊断只是在它上面加一层选题策略。
 *
 * 判分：选项题比 key，数值/填空比规范化后的文本（去空格、全角转半角、分数写法归一）。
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
                <div className="text-lg font-semibold">
                    {topicName} · 完成 {questions.length} 题，对 {score} 题
                </div>
                <div className="space-y-2">
                    {questions.map((item, i) => (
                        <div key={item.id} className="rounded-lg border bg-card px-3 py-2 text-sm">
                            <span className={results[i] ? "text-emerald-600" : "text-rose-600"}>
                                {results[i] ? "✓" : "✗"}
                            </span>{" "}
                            <span className="text-muted-foreground">第 {i + 1} 题</span>
                            <div className="mt-1">{item.prompt}</div>
                            <div className="mt-1 text-xs text-muted-foreground">
                                答案：{item.answer}
                                {item.explanation ? ` · ${item.explanation}` : ""}
                            </div>
                        </div>
                    ))}
                </div>
                <div className="flex gap-2">
                    <button
                        onClick={() => {
                            setIndex(0);
                            setInput("");
                            setChecked(false);
                            setResults([]);
                        }}
                        className="rounded-lg border px-3 py-1.5 text-sm hover:bg-accent"
                    >
                        再做一遍
                    </button>
                    <Link href="/kg" className="rounded-lg border px-3 py-1.5 text-sm hover:bg-accent">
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

    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>
                    {topicName} · 第 {index + 1} / {questions.length} 题 · {q.difficulty}
                </span>
                <span>已对 {score}</span>
            </div>

            <div className="rounded-xl border bg-card p-4">
                <div className="whitespace-pre-wrap text-sm leading-relaxed">{q.prompt}</div>
                {q.figure && (
                    // 上游 figure 是相对路径或外部图；先用纯文本兜底，避免裂图
                    <div className="mt-2 text-xs text-muted-foreground">（本题配图：{q.figure}）</div>
                )}

                {q.choices?.length ? (
                    <div className="mt-4 space-y-2">
                        {q.choices.map((c) => (
                            <label
                                key={c.key}
                                className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm transition-colors ${
                                    input === c.key ? "border-primary bg-accent/50" : "hover:bg-accent/40"
                                }`}
                            >
                                <input
                                    type="radio"
                                    name={q.id}
                                    value={c.key}
                                    checked={input === c.key}
                                    onChange={() => setInput(c.key)}
                                    className="mt-0.5"
                                />
                                <span>
                                    <span className="mr-1 font-medium">{c.key}.</span>
                                    {c.text}
                                </span>
                            </label>
                        ))}
                    </div>
                ) : (
                    <input
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === "Enter") submit();
                        }}
                        placeholder="在这里写答案"
                        className="mt-4 w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-ring"
                    />
                )}
            </div>

            {checked ? (
                <div
                    className={`rounded-xl border p-4 text-sm ${
                        results[results.length - 1]
                            ? "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
                            : "border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200"
                    }`}
                >
                    <div className="font-medium">
                        {results[results.length - 1] ? "对了" : `不对，正确答案是 ${q.answer}`}
                    </div>
                    {q.explanation && <div className="mt-1 leading-relaxed opacity-90">{q.explanation}</div>}
                    <button onClick={next} className="mt-3 rounded-lg border px-3 py-1.5">
                        {index + 1 === questions.length ? "看结果" : "下一题"}
                    </button>
                </div>
            ) : (
                <button
                    onClick={submit}
                    disabled={!input.trim()}
                    className="rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-40"
                >
                    提交
                </button>
            )}
        </div>
    );
}
