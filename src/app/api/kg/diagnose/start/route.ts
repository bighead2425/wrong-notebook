import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { resolveDataUser } from "@/lib/data-owner";
import { choicesOf, startDiagnosis } from "@/lib/kg/diagnose-service";
import { badRequest, internalError, unauthorized } from "@/lib/api-errors";

/** 开始一次知识点诊断：{ targetId } → 第一题 */
export async function POST(req: Request) {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) return unauthorized();

    let body: { targetId?: string };
    try {
        body = (await req.json()) as { targetId?: string };
    } catch {
        return badRequest("请求体不是合法 JSON");
    }
    if (!body.targetId) return badRequest("缺少 targetId");

    try {
        const user = await resolveDataUser(session);
        const result = await startDiagnosis(body.targetId, user?.id ?? null);
        if (!result) return badRequest("知识点不存在或无法建立诊断");

        if (result.question) {
            const choices = await choicesOf(result.question.questionId);
            return NextResponse.json({ ...result, question: { ...result.question, choices } });
        }
        return NextResponse.json(result);
    } catch (e) {
        return internalError(e instanceof Error ? e.message : String(e));
    }
}
