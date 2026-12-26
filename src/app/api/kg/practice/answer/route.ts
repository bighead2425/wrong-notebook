import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { resolveDataUser } from "@/lib/data-owner";
import { answerPractice } from "@/lib/kg/practice-service";
import { badRequest, internalError, notFound, unauthorized } from "@/lib/api-errors";

const MAX_QUESTION_ID_LEN = 128;
const MAX_ANSWER_LEN = 500;

/**
 * 【2026-12-26】练一练提交一题：{ questionId, answer } →
 *   { feedback: { verdict: "correct" | "wrong", answer, explanation } }
 *
 * 判分在服务端：初始页面不把 answer / explanation 下发；只有提交成功（已写流水）后
 * 才返回正确答案与解析。topicId / userId 都以服务端为准，不信任客户端。
 */
export async function POST(req: Request) {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) return unauthorized();

    let raw: unknown;
    try {
        raw = await req.json();
    } catch {
        return badRequest("请求体不是合法 JSON");
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return badRequest("请求体不是合法 JSON");
    const body = raw as Record<string, unknown>;

    if (typeof body.questionId !== "string") return badRequest("缺少 questionId");
    const questionId = body.questionId.trim();
    if (!questionId) return badRequest("缺少 questionId");
    if (questionId.length > MAX_QUESTION_ID_LEN) return badRequest("questionId 过长");

    if (typeof body.answer !== "string") return badRequest("缺少 answer");
    if (!body.answer.trim()) return badRequest("answer 不能为空");
    if (body.answer.length > MAX_ANSWER_LEN) return badRequest("answer 过长");

    try {
        const user = await resolveDataUser(session);
        const result = await answerPractice(questionId, body.answer, user?.id ?? null);
        if (!result.ok) return notFound("题目不存在");
        return NextResponse.json({ feedback: result.feedback });
    } catch (e) {
        return internalError(e instanceof Error ? e.message : String(e));
    }
}
