"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { QuestionFigure } from "@/components/kg/question-figure";

/**
 * 诊断运行器（客户端）：负责一题一题地问与展示报告。
 *
 * 【2026-12-05】判分在服务端：这里只提交“我选的/我写的”，
 * 由接口返回对错、正确答案与解析。所以题目对象里没有 answer 字段。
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
            <div className="space-y-3">
                <p className="text-sm text-rose-600">{error}</p>
                <button onClick={() => void start()} className="rounded-lg border px-3 py-1.5 text-sm hover:bg-accent">
                    重试
                </button>
            </div>
        );
    }

    if (report) {
        const list = (title: string, items: Report["weak"], tone: string) =>
            items.length ? (
                <div>
                    <div className={`mb-1 text-xs font-medium ${tone}`}>{title}</div>
                    <ul className="space-y-0.5 text-sm">
                        {items.map((t) => (
                            <li key={t.id}>
                                <Link href={`/kg?topic=${t.id}`} className="underline decoration-dotted">
                                    {t.name}
                                </Link>
                                <span className="ml-1 text-xs text-muted-foreground">{t.grade} 年级</span>
                            </li>
                        ))}
                    </ul>
                </div>
            ) : null;

        return (
            <div className="space-y-4">
                <div>
                    <div className="text-lg font-semibold">诊断完成</div>
                    <p className="mt-1 text-sm text-muted-foreground">
                        {targetName} · 共答 {report.answered} 题
                    </p>
                </div>

                {report.roots.length > 0 && (
                    <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/40">
                        <div className="text-sm font-medium text-amber-900 dark:text-amber-200">根因可能在这里</div>
                        <ul className="mt-1 space-y-0.5 text-sm text-amber-900/90 dark:text-amber-200/90">
                            {report.roots.map((t) => (
                                <li key={t.id}>
                                    <Link href={`/kg?topic=${t.id}`} className="underline decoration-dotted">
                                        {t.name}
                                    </Link>
                                    <span className="ml-1 text-xs opacity-70">{t.grade} 年级</span>
                                </li>
                            ))}
                        </ul>
                    </div>
                )}

                <div className="grid gap-4 sm:grid-cols-2">
                    {list("薄弱", report.weak, "text-rose-600")}
                    {list("不稳", report.shaky, "text-amber-600")}
                    {list("已掌握", report.mastered, "text-emerald-600")}
                </div>

                {report.path.length > 0 && (
                    <div>
                        <div className="mb-1 text-xs font-medium text-muted-foreground">建议补学顺序（从低年级到高年级）</div>
                        <ol className="list-decimal space-y-0.5 pl-5 text-sm">
                            {report.path.map((t) => (
                                <li key={t.id}>
                                    {t.name}
                                    <span className="ml-1 text-xs text-muted-foreground">{t.grade} 年级</span>
                                </li>
                            ))}
                        </ol>
                    </div>
                )}

                <div className="flex gap-2">
                    <button onClick={() => void start()} className="rounded-lg border px-3 py-1.5 text-sm hover:bg-accent">
                        再测一次
                    </button>
                    <Link href="/kg" className="rounded-lg border px-3 py-1.5 text-sm hover:bg-accent">
                        回图谱
                    </Link>
                </div>
            </div>
        );
    }

    if (!question) {
        return <p className="text-sm text-muted-foreground">{busy ? "正在准备题目…" : "准备中…"}</p>;
    }

    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>
                    {question.topicName} · {question.difficulty} · 第 {question.answered + 1} 题（本次最多 {question.limit} 题）
                </span>
            </div>

            <div className="rounded-xl border bg-card p-4">
                <div className="whitespace-pre-wrap text-sm leading-relaxed">{question.prompt}</div>

                <QuestionFigure figure={question.figure} />

                {question.choices?.length ? (
                    <div className="mt-4 space-y-2">
                        {question.choices.map((c) => (
                            <label
                                key={c.key}
                                className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm transition-colors ${
                                    input === c.key ? "border-primary bg-accent/50" : "hover:bg-accent/40"
                                }`}
                            >
                                <input
                                    type="radio"
                                    name={question.questionId}
                                    value={c.key}
                                    checked={input === c.key}
                                    onChange={() => setInput(c.key)}
                                    disabled={Boolean(feedback)}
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
                            if (e.key === "Enter") void submit();
                        }}
                        disabled={Boolean(feedback)}
                        placeholder="在这里写答案"
                        className="mt-4 w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-ring"
                    />
                )}
            </div>

            {feedback ? (
                <div
                    className={`rounded-xl border p-4 text-sm ${
                        feedback.verdict === "correct"
                            ? "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
                            : "border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200"
                    }`}
                >
                    <div className="font-medium">
                        {feedback.verdict === "correct" ? "对了" : `不对，正确答案是 ${feedback.answer}`}
                    </div>
                    {feedback.explanation && <div className="mt-1 leading-relaxed opacity-90">{feedback.explanation}</div>}
                    <button onClick={next} className="mt-3 rounded-lg border px-3 py-1.5">
                        继续
                    </button>
                </div>
            ) : (
                <button
                    onClick={() => void submit()}
                    disabled={!input.trim() || busy}
                    className="rounded-lg bg-brand px-4 py-2 text-sm text-brand-foreground disabled:opacity-40"
                >
                    {busy ? "判分中…" : "提交"}
                </button>
            )}
        </div>
    );
}
