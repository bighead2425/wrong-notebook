/**
 * 诊断服务层：把纯函数引擎（lib/kg/diagnose.ts）接到数据库上。
 *
 * 【2026-12-05】为什么单独一层：
 *   · 引擎不碰 Prisma，便于测试；
 *   · 这一层负责“取图 → 建会话 → 存状态 → 记流水”，接口只做参数校验与鉴权。
 *
 * 范围控制：一次只加载目标点的 **hard 先修闭包**（最多 60 个点）。
 * 回溯只会沿 hard 走，所以 soft 先修与无关学科不必进内存。
 */

import { prisma } from "@/lib/prisma";
import {
    applyAnswer,
    buildGraph,
    createSession,
    nextItem,
    summarize,
    type DiagGraph,
    type DiagSession,
} from "./diagnose";

const MAX_SCOPE = 60;

export type DiagnoseQuestionView = {
    sessionId: string;
    topicId: string;
    topicName: string;
    questionId: string;
    prompt: string;
    difficulty: string;
    choices: Array<{ key: string; text: string }> | null;
    /** 题目配图（上游是内联 SVG 或 URL） */
    figure: string | null;
    /** 进度（已答题数 / 上限） */
    answered: number;
    limit: number;
};

export type DiagnoseReportView = {
    sessionId: string;
    answered: number;
    mastered: Array<{ id: string; name: string; grade: number }>;
    shaky: Array<{ id: string; name: string; grade: number }>;
    weak: Array<{ id: string; name: string; grade: number }>;
    roots: Array<{ id: string; name: string; grade: number }>;
    path: Array<{ id: string; name: string; grade: number }>;
};

/** 按给定范围建图（会话恢复时用存下来的 scope，保证前后一致） */
async function buildGraphByIds(ids: string[]): Promise<DiagGraph | null> {
    if (!ids.length) return null;
    const [topics, edges, questions] = await Promise.all([
        prisma.kgTopic.findMany({
            where: { id: { in: ids } },
            select: { id: true, name: true, grade: true, semester: true },
        }),
        prisma.kgEdge.findMany({
            where: { topicId: { in: ids }, prerequisiteId: { in: ids } },
            select: { topicId: true, prerequisiteId: true, strength: true },
        }),
        prisma.kgQuestion.findMany({
            where: { topicId: { in: ids } },
            select: { id: true, topicId: true, difficulty: true, prompt: true, answer: true },
        }),
    ]);
    if (!topics.length) return null;
    return buildGraph(
        topics,
        edges.map((e) => ({
            topicId: e.topicId,
            prerequisiteId: e.prerequisiteId,
            strength: e.strength === "soft" ? "soft" : "hard",
        })),
        questions.map((q) => ({ id: q.id, topicId: q.topicId, difficulty: q.difficulty, prompt: q.prompt, answer: q.answer })),
    );
}

/** 目标点 + hard 先修闭包（广度优先，限制规模） */
export async function collectScope(targetId: string): Promise<string[] | null> {
    const exists = await prisma.kgTopic.findUnique({ where: { id: targetId }, select: { id: true } });
    if (!exists) return null;

    const edges = await prisma.kgEdge.findMany({
        where: { strength: "hard" },
        select: { topicId: true, prerequisiteId: true },
    });
    const prereqs = new Map<string, string[]>();
    for (const e of edges) {
        if (!prereqs.has(e.topicId)) prereqs.set(e.topicId, []);
        prereqs.get(e.topicId)!.push(e.prerequisiteId);
    }

    const scope = new Set<string>([targetId]);
    const queue = [targetId];
    while (queue.length && scope.size < MAX_SCOPE) {
        const id = queue.shift()!;
        for (const p of prereqs.get(id) || []) {
            if (scope.has(p)) continue;
            scope.add(p);
            queue.push(p);
        }
    }
    return [...scope];
}

function toView(
    sessionId: string,
    graph: DiagGraph,
    session: DiagSession,
    item: { topicId: string; question: { id: string; prompt: string; difficulty: string } },
): DiagnoseQuestionView {
    return {
        sessionId,
        topicId: item.topicId,
        topicName: graph.topics.get(item.topicId)?.name || item.topicId,
        questionId: item.question.id,
        prompt: item.question.prompt,
        difficulty: item.question.difficulty,
        choices: null, // 由接口层补（需要查 choices 字段）
        figure: null,
        answered: session.askedTotal,
        limit: session.limit,
    };
}

/** 开始一次诊断 */
export type DiagnoseStart = {
    sessionId: string;
    question: DiagnoseQuestionView | null;
    report: DiagnoseReportView | null;
};

export type DiagnoseStep = {
    sessionId: string;
    feedback: DiagnoseFeedback;
    question: DiagnoseQuestionView | null;
    report: DiagnoseReportView | null;
};

export async function startDiagnosis(targetId: string, userId: string | null): Promise<DiagnoseStart | null> {
    const scope = await collectScope(targetId);
    if (!scope) return null;
    const graph = await buildGraphByIds(scope);
    if (!graph) return null;

    const session = createSession(graph, targetId, 15);
    const item = nextItem(graph, session);
    const row = await prisma.kgDiagSession.create({
        data: {
            userId,
            targetId,
            state: JSON.stringify(session),
            scope: JSON.stringify(scope),
            status: item ? "active" : "done",
            report: item ? null : JSON.stringify(summarize(graph, session)),
        },
    });

    if (!item) {
        return { sessionId: row.id, question: null, report: await buildReport(row.id) };
    }
    return { sessionId: row.id, question: toView(row.id, graph, session, item), report: null };
}

/** 判分：选择题比 key，文本题归一化后比 */
function normalize(s: string): string {
    return s
        .trim()
        .replace(/\s+/g, "")
        .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
        .replace(/[，。；：]/g, (c) => ({ "，": ",", "。": ".", "；": ";", "：": ":" })[c] || c)
        .toLowerCase();
}

export type DiagnoseFeedback = {
    verdict: "correct" | "wrong";
    answer: string;
    explanation: string | null;
};

/**
 * 提交一题：{ sessionId, userAnswer }
 *
 * 判分放服务端：题目视图里不带答案，浏览器拿不到正确答案；
 * 客户端只提交自己写的/选的，服务端比对后返回「对错 + 正确答案 + 解析」。
 */
export async function answerDiagnosis(
    sessionId: string,
    userAnswer: string,
    userId: string | null,
): Promise<DiagnoseStep | null> {
    const row = await prisma.kgDiagSession.findUnique({ where: { id: sessionId } });
    if (!row || row.status !== "active") return null;

    const scope = JSON.parse(row.scope) as string[];
    const graph = await buildGraphByIds(scope);
    if (!graph) return null;

    const session = JSON.parse(row.state) as DiagSession;
    if (!session.current) return null;

    const q = await prisma.kgQuestion.findUnique({
        where: { id: session.current.questionId },
        select: { answer: true, explanation: true, choices: true },
    });
    if (!q) return null;

    const isChoice = Boolean(q.choices);
    const ok = isChoice
        ? normalize(userAnswer).toUpperCase() === normalize(q.answer).toUpperCase()
        : normalize(userAnswer) === normalize(q.answer);
    const verdict: "correct" | "wrong" = ok ? "correct" : "wrong";

    await prisma.kgAttempt.create({
        data: {
            sessionId,
            userId,
            topicId: session.current.topicId,
            questionId: session.current.questionId,
            verdict,
            source: "diagnose",
        },
    });

    const next = applyAnswer(graph, session, verdict);
    const item = nextItem(graph, next);
    const feedback: DiagnoseFeedback = { verdict, answer: q.answer, explanation: q.explanation };

    if (!item) {
        const report = summarize(graph, next);
        await prisma.kgDiagSession.update({
            where: { id: sessionId },
            data: { state: JSON.stringify(next), status: "done", report: JSON.stringify(report) },
        });
        return { sessionId, feedback, question: null, report: await buildReport(sessionId) };
    }

    await prisma.kgDiagSession.update({
        where: { id: sessionId },
        data: { state: JSON.stringify(next) },
    });
    return { sessionId, feedback, question: toView(sessionId, graph, next, item), report: null };
}

/** 报告视图（从库里读，保证刷新后仍能看到） */
export async function buildReport(sessionId: string): Promise<DiagnoseReportView | null> {
    const row = await prisma.kgDiagSession.findUnique({ where: { id: sessionId } });
    if (!row) return null;
    const raw = row.report ? JSON.parse(row.report) : null;
    if (!raw) return null;
    const pick = (list: Array<{ id: string; name: string; grade: number }>) =>
        (list || []).map((t) => ({ id: t.id, name: t.name, grade: t.grade }));
    return {
        sessionId,
        answered: raw.answered ?? 0,
        mastered: pick(raw.mastered),
        shaky: pick(raw.shaky),
        weak: pick(raw.weak),
        roots: pick(raw.roots),
        path: pick(raw.path),
    };
}

/**
 * 【2026-12-05】题目附加信息：选项 + 配图。
 *
 * 上游 869 道题带**内联 SVG** 配图（几何题离了图没法做）。
 * 这里单独查一次，避免把整个题库塞进内存；渲染端用 data URI 交给 <img>，
 * 不把 SVG 直接注入 DOM（避免 script 注入面）。
 */
export async function extrasOf(questionId: string): Promise<{
    choices: Array<{ key: string; text: string }> | null;
    figure: string | null;
}> {
    const q = await prisma.kgQuestion.findUnique({
        where: { id: questionId },
        select: { choices: true, figure: true },
    });
    let choices: Array<{ key: string; text: string }> | null = null;
    if (q?.choices) {
        try {
            const parsed = JSON.parse(q.choices);
            if (Array.isArray(parsed)) choices = parsed;
        } catch {
            choices = null;
        }
    }
    return { choices, figure: q?.figure ?? null };
}
