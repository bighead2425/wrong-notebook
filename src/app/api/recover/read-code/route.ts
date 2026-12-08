import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { chatVision } from "@/lib/ai/text-chat";
import { badRequest, internalError, unauthorized } from "@/lib/api-errors";
import { extractQuestionNoFromOcr } from "@/lib/qr-fallback";
import { createLogger } from "@/lib/logger";

const logger = createLogger("api:recover:read-code");

/**
 * 【2026-12-08】二维码读不出时的兜底：读左上角的题号。
 *
 * 体量：只收**裁剪后的**左上角（客户端按比例裁好再发），一般 30~80KB。
 * 因此这里不需要再做压缩；但要挡住异常大包，避免匿名/误用把内存打满。
 */
const MAX_BASE64_CHARS = 4_000_000; // ≈ 3MB 原图

export async function POST(req: Request) {
    const session = await getServerSession(authOptions);
    if (!session?.user) return unauthorized("Authentication required");

    let body: { imageBase64?: string };
    try {
        body = (await req.json()) as { imageBase64?: string };
    } catch {
        return badRequest("请求体不是合法 JSON");
    }

    const imageBase64 = typeof body.imageBase64 === "string" ? body.imageBase64 : "";
    if (!imageBase64) return badRequest("imageBase64 is required");
    if (imageBase64.length > MAX_BASE64_CHARS) return badRequest("图片太大（只应上传左上角裁切）");

    try {
        const text = await chatVision({
            system: [
                "你是 OCR。只做一件事：读出图中那行**题目编号**。",
                "编号格式是两个大写字母 + 11 位数字，末尾可能还有 1 位校验字符（字母或数字），例如 SX20261206001 或 SX20261206001Y。",
                "请**原样完整**输出（13 或 14 位），不要省略末尾那位。",
                "编号左边可能有一个红色「数学」或「语文」章，忽略它；右边的年级文字也忽略。",
                "只输出编号本身，不要解释、不要标点。图里没有编号就输出 NONE。",
            ].join("\n"),
            user: "读出这行编号。",
            imageBase64,
            timeoutMs: 25_000,
        });

        const code = extractQuestionNoFromOcr(text);
        if (!code) logger.warn({ raw: text.slice(0, 80) }, "Corner OCR found no question no");
        return NextResponse.json({ code });
    } catch (e) {
        // 兜底失败不该让整张卡"崩"——前端会退回手输题号
        logger.error({ error: e instanceof Error ? e.message : String(e) }, "Corner OCR failed");
        return internalError(e instanceof Error ? e.message : String(e));
    }
}
