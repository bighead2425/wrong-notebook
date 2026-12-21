import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { gradeLabel } from "@/lib/kg/labels";
import { DiagnoseRunner } from "@/components/kg/diagnose-runner";

/**
 * 【2026-12-05】知识点诊断页。
 *
 * 从目标点出发，连对 3 题判掌握并推断 hard 祖先；
 * 答错先给基础确认题，确认仍错就沿 hard 先修回溯，直到找到根因。
 * 会话与作答都落库（KgDiagSession / KgAttempt），刷新不会丢。
 *
 * 【2026-12-22 视觉重做】与练一练同一套页头：橙色「诊断」标签 + 路径 → 知识点名 → 说明；
 * 诊断规则与题目说明收进底部折叠。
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
            <div className="mx-auto max-w-[620px] px-4 py-12">
                <p className="text-sm text-muted-foreground">找不到这个知识点。</p>
                <Link href="/kg" className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium underline underline-offset-4">
                    <ArrowLeft className="h-4 w-4" /> 回知识图谱
                </Link>
            </div>
        );
    }

    const hardPrereqCount = await prisma.kgEdge.count({
        where: { topicId: topic.id, strength: "hard" },
    });

    return (
        <div className="mx-auto max-w-[620px] px-4 py-6 sm:py-10">
            <header className="mb-5 flex items-start gap-3">
                <Link
                    href={`/kg?topic=${topic.id}`}
                    aria-label="回知识图谱"
                    className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border/70 bg-card text-muted-foreground transition-colors hover:text-foreground"
                >
                    <ArrowLeft className="h-4 w-4" />
                </Link>
                <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-muted-foreground">
                        <span className="rounded-full bg-brand px-2 py-0.5 text-brand-foreground">诊断</span>
                        <span>{topic.chapter || `${gradeLabel(topic.grade)} · ${topic.semester || "—"}`}</span>
                        {hardPrereqCount > 0 && <span>· 含 {hardPrereqCount} 个硬先修</span>}
                    </div>
                    <h1 className="mt-1.5 text-xl font-semibold leading-snug tracking-tight sm:text-2xl">
                        {topic.name}
                    </h1>
                    {topic.description && (
                        <p className="mt-1.5 text-sm leading-6 text-muted-foreground">{topic.description}</p>
                    )}
                </div>
            </header>

            <DiagnoseRunner targetId={topic.id} targetName={topic.name} />

            <details className="mt-8 text-[11px] leading-relaxed text-muted-foreground">
                <summary className="cursor-pointer list-none text-muted-foreground/80 hover:text-foreground">
                    诊断规则与题目说明
                </summary>
                <p className="mt-2">
                    诊断规则：连对 3 题判掌握（并推断先修也已掌握）；答错先补一道更基础的题，仍错则沿硬先修往回找根因。
                </p>
                <p className="mt-1">
                    题目来自开源知识图谱项目（CC BY-NC 4.0），为 AI 生成初稿、未经教师审核；答案若有疑问以课本为准。
                </p>
            </details>
        </div>
    );
}
