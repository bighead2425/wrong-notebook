import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { getServerSession } from "next-auth";
import { unauthorized } from "@/lib/api-errors";
import { resolveDataUser } from "@/lib/data-owner";
import {
    subjectKeyToCode,
    subjectNameToCode,
    formatDateStamp,
} from "@/lib/question-no";
import { allocateNextQuestionNo } from "@/lib/question-no-store";

/**
 * GET /api/error-items/next-question-no?subjectKey=math&subjectName=数学
 *
 * 返回该用户下一道题的题号预览（不落库）：
 *   <学科2字简拼> + <8位日期 YYYYMMDD> + <3位当日流水(已存在数+1)>
 * 前端在保存前用它自动填充“题号”输入框。
 *
 * 学科简拼优先级：subjectKey（math/english/...）> subjectName（中文/脏名）> 兜底 "ot"
 */
export async function GET(req: Request) {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) {
        return unauthorized("No user found in session");
    }

    const user = await resolveDataUser(session);
    if (!user) {
        return unauthorized("No user found in DB");
    }

    const url = new URL(req.url);
    const subjectKey = url.searchParams.get("subjectKey") || undefined;
    const subjectName = url.searchParams.get("subjectName") || undefined;

    // ⚠️ Q2：简拼已统一大写，兜底码是 "OT"
    const keyCode = subjectKeyToCode(subjectKey);
    const code = keyCode !== "OT" ? keyCode : subjectNameToCode(subjectName);

    const dateStamp = formatDateStamp(new Date());

    /** 【2026-12-26 修】按当天已有题号的最大流水 +1（不是“今日条数 +1”，否则硬删后会撞号/复用旧号） */
    const { questionNo, serial } = await allocateNextQuestionNo(user.id, code, dateStamp);

    return NextResponse.json({ questionNo, code, dateStamp, serial });
}
