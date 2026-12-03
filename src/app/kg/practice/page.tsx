import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { KgQuiz, type QuizQuestion } from "@/components/kg/quiz";

/**
 * 【2026-12-04】知识点练习（P2-lite）。
 *
 * 只做一件事：把这个知识点的 4 道题按 basic → challenge 排好，做完给解析。
 * 不做选题策略、不做回溯——那是自适应诊断（下一步），要单独写引擎与测试。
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
            <div className="mx-auto max-w-2xl px-4 py-10">
                <p className="text-sm text-muted-foreground">找不到这个知识点。</p>
                <Link href="/kg" className="mt-3 inline-flex items-center gap-1 text-sm underline">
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
            answer: true,
            explanation: true,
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
                answer: q.answer,
                explanation: q.explanation,
                figure: q.figure,
            };
        });

    return (
        <div className="mx-auto max-w-2xl space-y-5 px-4 py-8">
            <div className="flex items-center gap-3">
                <Link
                    href="/kg"
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
                    aria-label="回图谱"
                >
                    <ArrowLeft className="h-4 w-4" />
                </Link>
                <div>
                    <h1 className="text-lg font-semibold">{topic.name}</h1>
                    <p className="text-xs text-muted-foreground">
                        {topic.grade} 年级 · {topic.semester || "—"} · {topic.chapter || ""}
                    </p>
                </div>
            </div>

            {topic.description && <p className="text-sm leading-relaxed text-muted-foreground">{topic.description}</p>}

            <KgQuiz topicName={topic.name} questions={questions} />

            <p className="text-xs text-muted-foreground">
                题目来自开源知识图谱项目（CC BY-NC 4.0），为 AI 生成初稿、未经教师审核；答案若有疑问以课本为准。
            </p>
        </div>
    );
}
