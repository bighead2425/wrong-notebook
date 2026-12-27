import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { resolveDataUser } from "@/lib/data-owner";
import { getAppConfig } from "@/lib/config";
import { badRequest, conflict, forbidden, internalError, notFound, unauthorized } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { generateSvgAnimation } from "@/lib/ai/svg-animation-service";
import { prewarmSpeechForSvg } from "@/lib/tts/prewarm";

const logger = createLogger('api:error-items:svg-animation');

/**
 * 【2026-12-27 动画讲解】
 * POST /api/error-items/:id/svg-animation
 *   用 AI 为这道题生成 SVG 动画讲解（覆盖旧的）。请求体忽略（不需要参数）。
 *   同一道题同一时刻只允许一个生成请求（内存防重，重复点返回 409）。
 *   AI 通常要 1~3 分钟：请求超时上限 600 秒；页面关掉服务端也会跑完并写库。
 *   写库后若设置了「云端语音」，会**顺手把讲解稿逐段合成语音并缓存**（prewarm），
 *   返回 `tts.items` 供前端直接预热音频地址，点喇叭时不再调 TTS 模型。
 *   请求体可选 { feedback?: string }：点「换一版」时用户给的不满意原因（≤500 字），填进提示词 {{feedback}}。
 * DELETE /api/error-items/:id/svg-animation
 *   删除这道题已生成的动画讲解。
 *
 * 只写 ErrorItem.svgAnimation 一列；不碰纸上打印（红线 6：动画只在网页端显示）。
 */

/** 正在生成的题（进程内防重；NAS 单实例够用） */
const generating = new Set<string>();

type RouteContext = { params: Promise<{ id: string }> };

async function findOwnedItem(id: string, userId: string) {
    const item = await prisma.errorItem.findUnique({
        where: { id },
        select: {
            id: true,
            userId: true,
            questionText: true,
            answerText: true,
            analysis: true,
            mistakeAnalysis: true,
            wrongAnswerText: true,
        },
    });
    if (!item) return { error: notFound("Item not found") as NextResponse };
    if (item.userId !== userId) return { error: forbidden("Not authorized to access this item") as NextResponse };
    return { item };
}

const MAX_FEEDBACK_LENGTH = 500;

export async function POST(req: Request, { params }: RouteContext) {
    const { id } = await params;
    const session = await getServerSession(authOptions);
    try {
        const user = await resolveDataUser(session);
        if (!user) return unauthorized("Authentication required");

        const owned = await findOwnedItem(id, user.id);
        if ("error" in owned) return owned.error;
        const item = owned.item;
        if (!(item.questionText || '').trim()) {
            return badRequest("题目文字为空，无法生成动画讲解");
        }

        const key = `${user.id}:${id}`;
        if (generating.has(key)) {
            return conflict("这道题的动画讲解正在生成中，请稍候");
        }
        generating.add(key);
        try {
            const customTemplate = getAppConfig().prompts?.svgAnimation;
            const body = (await req.json().catch(() => null)) as { feedback?: unknown } | null;
            const feedback = typeof body?.feedback === 'string' ? body.feedback.trim().slice(0, MAX_FEEDBACK_LENGTH) : '';
            const result = await generateSvgAnimation(
                {
                    questionText: item.questionText,
                    answerText: item.answerText,
                    analysis: item.analysis,
                    mistakeAnalysis: item.mistakeAnalysis,
                    wrongAnswerText: item.wrongAnswerText,
                },
                { template: customTemplate, feedback },
            );
            if (!result.ok) {
                if (result.reason === 'empty-question') return badRequest("题目文字为空，无法生成动画讲解");
                if (result.reason === 'invalid') return badRequest("AI 没有返回有效的动画讲解，请重试");
                if (result.reason === 'timeout') return internalError("AI 生成超时，请稍后重试");
                return internalError(result.message || "生成动画讲解失败");
            }
            await prisma.errorItem.update({
                where: { id },
                data: { svgAnimation: result.svgAnimation },
            });
            logger.info({ errorItemId: id, chars: result.svgAnimation.length }, 'SVG animation saved');
            // 顺手合成语音（失败不影响动画保存；前端仍可退回浏览器语音或稍后重试）
            const prewarm = await prewarmSpeechForSvg(result.svgAnimation).catch(() => null);
            return NextResponse.json({
                svgAnimation: result.svgAnimation,
                ...(prewarm && prewarm.items.length > 0 ? { tts: { items: prewarm.items } } : {}),
            });
        } finally {
            generating.delete(key);
        }
    } catch (error) {
        logger.error({ error, id }, 'Error generating SVG animation');
        return internalError(error instanceof Error ? error.message : "Failed to generate SVG animation");
    }
}

export async function DELETE(_req: Request, { params }: RouteContext) {
    const { id } = await params;
    const session = await getServerSession(authOptions);
    try {
        const user = await resolveDataUser(session);
        if (!user) return unauthorized("Authentication required");

        const owned = await findOwnedItem(id, user.id);
        if ("error" in owned) return owned.error;

        await prisma.errorItem.update({
            where: { id },
            data: { svgAnimation: null },
        });
        logger.info({ errorItemId: id }, 'SVG animation deleted');
        return NextResponse.json({ success: true });
    } catch (error) {
        logger.error({ error, id }, 'Error deleting SVG animation');
        return internalError("Failed to delete SVG animation");
    }
}
