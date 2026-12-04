import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { DiagnoseRunner } from "@/components/kg/diagnose-runner";

/**
 * 【2026-12-05】知识点诊断页。
 *
 * 从目标点出发，连对 3 题判掌握并推断 hard 祖先；
 * 答错先给基础确认题，确认仍错就沿 hard 先修回溯，直到找到根因。
 * 会话与作答都落库（KgDiagSession / KgAttempt），刷新不会丢。
 */

export const dynamic = "force-dynamic";

export default async function KgDiagnosePage({
    searchParams,
}: {
    searchParams: Promise<{ target?: string }>;
}) {
    const sp = await searchParams;
    const targetId = sp.target || "";

    const topic = targetId
        ? await prisma.kgTopic.findUnique({
              where: { id: targetId },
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

    const hardPrereqCount = await prisma.kgEdge.count({
        where: { topicId: topic.id, strength: "hard" },
    });

    return (
        <div className="mx-auto max-w-2xl space-y-5 px-4 py-8">
            <div className="flex items-center gap-3">
                <Link
                    href={`/kg?topic=${topic.id}`}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
                    aria-label="回图谱"
                >
                    <ArrowLeft className="h-4 w-4" />
                </Link>
                <div>
                    <h1 className="text-lg font-semibold">诊断：{topic.name}</h1>
                    <p className="text-xs text-muted-foreground">
                        {topic.grade} 年级 · {topic.semester || "—"} · {topic.chapter || ""}
                        {hardPrereqCount > 0 ? ` · 有 ${hardPrereqCount} 个硬先修` : ""}
                    </p>
                </div>
            </div>

            {topic.description && <p className="text-sm leading-relaxed text-muted-foreground">{topic.description}</p>}

            <DiagnoseRunner targetId={topic.id} targetName={topic.name} />

            <p className="text-xs text-muted-foreground">
                诊断规则：连对 3 题判掌握（并推断先修也已掌握）；答错先补一道更基础的题，仍错则沿硬先修往回找根因。
                题目为 AI 生成初稿、未经教师审核，答案以课本为准。
            </p>
        </div>
    );
}
