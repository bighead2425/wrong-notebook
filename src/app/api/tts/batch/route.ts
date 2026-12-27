import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { badRequest, internalError, unauthorized } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { synthesizeSpeech } from "@/lib/tts/speech-cache";
import { TtsError } from "@/lib/tts/providers";

const logger = createLogger('api:tts:batch');

const MAX_TEXTS = 20;
const MAX_TEXT_LENGTH = 300;

/**
 * POST /api/tts/batch —— 一次合成动画讲解的全部段落：{ texts: string[], regenerate?: boolean }
 * 返回 { items: [{ id, version }] }；前端用 GET /api/tts/:id?v=version 取音频。
 * 已有缓存直接命中；云端语音未配置时返回 400（前端自动退回浏览器语音）。
 */
export async function POST(req: Request) {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) return unauthorized("Authentication required");

    let raw: unknown;
    try {
        raw = await req.json();
    } catch {
        return badRequest("请求体不是合法 JSON");
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return badRequest("请求体不是合法 JSON");
    const body = raw as Record<string, unknown>;

    if (!Array.isArray(body.texts)) return badRequest("缺少 texts");
    const texts = body.texts.filter((t): t is string => typeof t === "string").map((t) => t.trim());
    if (texts.length === 0) return badRequest("texts 不能为空");
    if (texts.length > MAX_TEXTS) return badRequest(`一次最多合成 ${MAX_TEXTS} 段`);
    if (texts.some((t) => !t || t.length > MAX_TEXT_LENGTH)) return badRequest(`每段文字需为 1~${MAX_TEXT_LENGTH} 字`);
    const regenerate = body.regenerate === true;

    try {
        const items: { id: string; version: number }[] = [];
        for (const text of texts) {
            const result = await synthesizeSpeech(text, { regenerate });
            if (!result) return badRequest("未配置云端语音（请在设置 → AI → 动画语音讲解里填写语音模型与 API Key）");
            items.push(result);
        }
        return NextResponse.json({ items });
    } catch (error) {
        if (error instanceof TtsError) {
            logger.error({ code: error.code, message: error.message }, 'TTS batch failed');
            return internalError(error.message);
        }
        logger.error({ error }, 'TTS batch unexpected error');
        return internalError(error instanceof Error ? error.message : "语音合成失败");
    }
}
