import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { resolveDataUser } from "@/lib/data-owner";
import { badRequest, conflict, forbidden, internalError, notFound, unauthorized } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { generateSvgNarration, type GenerateSvgNarrationResult } from "@/lib/ai/svg-animation-service";
import type { SvgAnimationPromptFields } from "@/lib/ai/svg-animation-prompt";
import { prewarmSpeechForSvg } from "@/lib/tts/prewarm";
import {
    finishSvgAnimationJobError,
    finishSvgAnimationJobSuccess,
    startSvgAnimationJob,
    svgAnimationJobKey,
    type SvgAnimationJob,
} from "@/lib/ai/svg-animation-jobs";

const logger = createLogger('api:error-items:svg-narration');

/**
 * 【2026-12-29 重写演讲稿】参考 margrop/wrong-notebook 的 POST /svg-animation/narration（MIT）：
 * 为已生成的动画重写语音讲解稿，画面不变（替换 SVG 内 <metadata id="narration"> 后保存）。
 *
 * 与生成动画共用同一套异步任务表（lib/ai/svg-animation-jobs.ts）与状态接口：
 *  - POST /api/error-items/:id/svg-animation/narration → 202 { state: "generating" }
 *    同一道题已有生成/重写任务在跑 → 409；没有动画 → 400。
 *  - 前端继续轮询 GET /api/error-items/:id/svg-animation，done 时拿回新 svgAnimation 与预热好的 tts.items。
 *  - 后台重写完成后顺手按新讲解稿预热云端语音（旧讲解稿的语音缓存按文本哈希自然失效）。
 */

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
            svgAnimation: true,
        },
    });
    if (!item) return { error: notFound("Item not found") as NextResponse };
    if (item.userId !== userId) return { error: forbidden("Not authorized to access this item") as NextResponse };
    return { item };
}

function failureMessage(result: Extract<GenerateSvgNarrationResult, { ok: false }>): string {
    if (result.reason === 'invalid') return "AI 没有返回有效的讲解稿，请重试";
    if (result.reason === 'timeout') return "AI 生成超时，请稍后重试";
    return result.message || "重写演讲稿失败";
}

async function runNarrationJob(
    job: SvgAnimationJob,
    itemId: string,
    fields: SvgAnimationPromptFields,
    svgAnimation: string,
): Promise<void> {
    try {
        const result = await generateSvgNarration(fields, svgAnimation);
        if (job.cancelled) return;
        if (!result.ok) {
            finishSvgAnimationJobError(job, failureMessage(result));
            return;
        }
        await prisma.errorItem.update({
            where: { id: itemId },
            data: { svgAnimation: result.svgAnimation },
        });
        if (job.cancelled) return;
        logger.info({ errorItemId: itemId, chars: result.svgAnimation.length }, 'SVG narration saved');
        const prewarm = await prewarmSpeechForSvg(result.svgAnimation).catch(() => null);
        if (job.cancelled) return;
        finishSvgAnimationJobSuccess(job, result.svgAnimation, prewarm?.items ?? []);
    } catch (error) {
        logger.error({ error, itemId }, 'SVG narration background job failed');
        finishSvgAnimationJobError(job, error instanceof Error ? error.message : "Failed to rewrite narration");
    }
}

export async function POST(_req: Request, { params }: RouteContext) {
    const { id } = await params;
    const session = await getServerSession(authOptions);
    try {
        const user = await resolveDataUser(session);
        if (!user) return unauthorized("Authentication required");

        const owned = await findOwnedItem(id, user.id);
        if ("error" in owned) return owned.error;
        const item = owned.item;
        if (!item.svgAnimation?.trim()) {
            return badRequest("这道题还没有动画讲解，请先生成动画");
        }

        const key = svgAnimationJobKey(user.id, id);
        const job = startSvgAnimationJob(key);
        if (!job) return conflict("这道题的动画讲解任务正在处理中，请稍候");

        const fields: SvgAnimationPromptFields = {
            questionText: item.questionText,
            answerText: item.answerText,
            analysis: item.analysis,
            mistakeAnalysis: item.mistakeAnalysis,
            wrongAnswerText: item.wrongAnswerText,
        };

        void runNarrationJob(job, id, fields, item.svgAnimation);
        return NextResponse.json({ state: "generating" }, { status: 202 });
    } catch (error) {
        logger.error({ error, id }, 'Error starting SVG narration job');
        return internalError(error instanceof Error ? error.message : "Failed to start SVG narration");
    }
}
