import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { resolveDataUser } from "@/lib/data-owner";
import { answerDiagnosis, choicesOf } from "@/lib/kg/diagnose-service";
import { badRequest, internalError, notFound, unauthorized } from "@/lib/api-errors";

/**
 * 提交一题：{ sessionId, answer }
 *
 * 判分在服务端做（题目视图不含答案），返回：
 *   { feedback: { verdict, answer, explanation }, question: 下一题 | null, report: 报告 | null }
 */
export async function POST(req: Request) {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) return unauthorized();

    let body: { sessionId?: string; answer?: string };
    try {
        body = (await req.json()) as { sessionId?: string; answer?: string };
    } catch {
        return badRequest("请求体不是合法 JSON");
    }
    if (!body.sessionId) return badRequest("缺少 sessionId");
    if (typeof body.answer !== "string") return badRequest("缺少 answer");

    try {
        const user = await resolveDataUser(session);
        const result = await answerDiagnosis(body.sessionId, body.answer, user?.id ?? null);
        if (!result) return notFound("诊断会话不存在或已结束");

        if (result.question) {
            const choices = await choicesOf(result.question.questionId);
            return NextResponse.json({ ...result, question: { ...result.question, choices } });
        }
        return NextResponse.json(result);
    } catch (e) {
        return internalError(e instanceof Error ? e.message : String(e));
    }
}
