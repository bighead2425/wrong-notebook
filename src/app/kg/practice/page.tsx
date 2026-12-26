import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { KgQuiz, type QuizQuestion } from "@/components/kg/quiz";

/**
 * 【2026-12-04】知识点练习（P2-lite）。
 *
 * 只做一件事：把这个知识点的 4 道题按 basic → challenge 排好，做完给解析。
 * 不做选题策略、不做回溯——那是自适应诊断（下一步），要单独写引擎与测试。
 *
 * 【2026-12-22 视觉重做】页头压成「模式标签 + 路径 / 知识点名 / 说明」三层；
 * 版权与 AI 初稿提示收进底部折叠，不再和题目抢视线。
 *
 * 【2026-12-26 T2】判分在服务端：这里不再 select/下发 `answer` 与 `explanation`，
 * 由 `POST /api/kg/practice/answer` 判分并写 KgAttempt 后才返回（见 lib/kg/practice-service.ts）。
 */

export const dynamic = "force-dynamic";

const RANK: Record<string, number> = { basic: 0, standard: 1, challenge: 2, advanced: 3 };

export default async function KgPracticePage({
    searchParams,
}: {
    searchParams: Promise<{ topic?: string }>;
}) {
    const sp = await searchParams;
    const topicId = sp.topic || "";

    const topic = topicId
        ? await prisma.kgTopic.findUnique({
              where: { id: topicId },
              select: { id: true, name: true, grade: true, semester: true, chapter: true, description: true },
          })
        : null;

    if (!topic) {
        return (
            <div className="mx-auto max-w-[620px] px-4 py-12">
                <p className="text-sm text-muted-foreground">找不到这个知识点。</p>
                <Link href="/kg" className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium underline underline-offset-4">
                    <ArrowLeft className="h-4 w-4" /> 回知识图谱
                </Link>
            </div>
        );
    }

    const rows = await prisma.kgQuestion.findMany({
        where: { topicId },
        select: {
            id: true,
            prompt: true,
            type: true,
            difficulty: true,
            choices: true,
            figure: true,
        },
    });

    const questions: QuizQuestion[] = rows
        .slice()
        .sort((a, b) => (RANK[a.difficulty] ?? 9) - (RANK[b.difficulty] ?? 9))
        .slice(0, 4)
        .map((q) => {
            let choices: QuizQuestion["choices"] = null;
            if (q.choices) {
                try {
                    const parsed = JSON.parse(q.choices);
                    if (Array.isArray(parsed)) choices = parsed;
                } catch {
                    choices = null;
                }
            }
            return {
                id: q.id,
                prompt: q.prompt,
                type: q.type,
                difficulty: q.difficulty,
                choices,
                figure: q.figure,
            };
        });

    return (
        <div className="mx-auto max-w-[620px] px-4 py-6 sm:py-10">
            <header className="mb-5 flex items-start gap-3">
                <Link
                    href="/kg"
                    aria-label="回知识图谱"
                    className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border/70 bg-card text-muted-foreground transition-colors hover:text-foreground"
                >
                    <ArrowLeft className="h-4 w-4" />
                </Link>
                <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-muted-foreground">
                        <span className="rounded-full bg-brand px-2 py-0.5 text-brand-foreground">练一练</span>
                        <span>{topic.chapter || `${topic.grade} 年级 · ${topic.semester || "—"}`}</span>
                    </div>
                    <h1 className="mt-1.5 text-xl font-semibold leading-snug tracking-tight sm:text-2xl">
                        {topic.name}
                    </h1>
                    {topic.description && (
                        <p className="mt-1.5 text-sm leading-6 text-muted-foreground">{topic.description}</p>
                    )}
                </div>
            </header>

            <KgQuiz topicName={topic.name} questions={questions} />

            <details className="mt-8 text-[11px] leading-relaxed text-muted-foreground">
                <summary className="cursor-pointer list-none text-muted-foreground/80 hover:text-foreground">
                    题目来源与说明
                </summary>
                <p className="mt-2">
                    题目来自开源知识图谱项目（CC BY-NC 4.0），为 AI 生成初稿、未经教师审核；答案若有疑问以课本为准。
                </p>
            </details>
        </div>
    );
}
