/**
 * 练一练服务层：判分、写 `KgAttempt(source='practice')`。
 *
 * 【2026-12-26】与诊断分开：只处理单题提交，没有会话/选题策略；
 * 判分规则在 `lib/kg/grading.ts`（纯函数），这里只负责取题与落库。
 * 写入字段与诊断（`diagnose-service.ts:215-224`）同一套口径：
 *   userId   = resolveDataUser(session)?.id ?? null（数据主人，不是 session.user.id）
 *   topicId  = 题目行的 topicId（不信任客户端）
 *   verdict  = "correct" | "wrong"
 *   source   = "practice"
 */

import { prisma } from "@/lib/prisma";
import { judgeAnswer, type AnswerVerdict } from "./grading";

export type PracticeFeedback = {
    verdict: AnswerVerdict;
    answer: string;
    explanation: string | null;
};

export type PracticeAnswerResult =
    | { ok: true; feedback: PracticeFeedback }
    | { ok: false; reason: "question-not-found" };

/** 选择题判据与页面渲染一致：choices 能解析成非空数组才算选择题 */
function hasChoices(raw: string | null): boolean {
    if (!raw) return false;
    try {
        const parsed: unknown = JSON.parse(raw);
        return Array.isArray(parsed) && parsed.length > 0;
    } catch {
        return false;
    }
}

/**
 * 提交一道练一练作答：
 *   1. 按 questionId 查题（查不到返回 question-not-found）；
 *   2. 服务端判分（客户端不接触正确答案）；
 *   3. 写一条 KgAttempt(source='practice')；
 *   4. 成功后才把正确答案与解析返回。
 */
export async function answerPractice(
    questionId: string,
    submitted: string,
    userId: string | null,
): Promise<PracticeAnswerResult> {
    const q = await prisma.kgQuestion.findUnique({
        where: { id: questionId },
        select: { id: true, topicId: true, answer: true, explanation: true, choices: true },
    });
    if (!q) return { ok: false, reason: "question-not-found" };

    const verdict = judgeAnswer({
        hasChoices: hasChoices(q.choices),
        expected: q.answer,
        submitted,
    });

    await prisma.kgAttempt.create({
        data: {
            sessionId: null,
            userId,
            topicId: q.topicId,
            questionId: q.id,
            verdict,
            source: "practice",
        },
    });

    return { ok: true, feedback: { verdict, answer: q.answer, explanation: q.explanation } };
}
