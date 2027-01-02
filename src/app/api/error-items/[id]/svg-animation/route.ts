import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { resolveDataUser } from "@/lib/data-owner";
import { getAppConfig } from "@/lib/config";
import { badRequest, conflict, forbidden, internalError, notFound, unauthorized } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { generateSvgAnimation, type GenerateSvgAnimationResult } from "@/lib/ai/svg-animation-service";
import type { SvgAnimationPromptFields } from "@/lib/ai/svg-animation-prompt";
import { prewarmSpeechForSvg } from "@/lib/tts/prewarm";
import { isValidFigureImageDataUrl } from "@/lib/figure";
import {
    cancelSvgAnimationJob,
    finishSvgAnimationJobError,
    finishSvgAnimationJobSuccess,
    getSvgAnimationJob,
    startSvgAnimationJob,
    svgAnimationJobKey,
    type SvgAnimationJob,
} from "@/lib/ai/svg-animation-jobs";

const logger = createLogger('api:error-items:svg-animation');

/**
 * 【2026-12-27 动画讲解 · 改为异步任务】
 *
 * 原来 POST 是同步长请求（等 AI 1~3 分钟才响应）。电脑上正常，但手机浏览器 / 飞牛 APP
 * 的 WebView 切后台、锁屏或弱网空闲超时会把长连接掐断，前端显示"生成失败"；服务端其实
 * 还在跑，过一会儿刷新已经写库了。
 *
 * 现在：
 *  - POST /api/error-items/:id/svg-animation  { feedback? } → 202 { state: "generating" }
 *    登记任务后立即返回；生成（+ 写库 + 云端语音预热）在服务端后台继续，不依赖长连接。
 *    同一道题已在生成中 → 409（前端收到 409 改为进入轮询，不报错）。
 *  - GET  /api/error-items/:id/svg-animation → { state: "generating" | "done" | "error" | "idle", ... }
 *    done 时带 svgAnimation（及预热好的 tts.items）；前端每 2.5 秒轮询这个短请求。
 *  - DELETE /api/error-items/:id/svg-animation → 取消生成中的任务并清空 svgAnimation。
 *
 * 页面关掉/切后台/刷新都不影响：任务在内存表里跑完写库，回来后轮询或刷新即可看到结果。
 * 任务表见 `lib/ai/svg-animation-jobs.ts`（单实例内存，完成/失败保留 15 分钟）。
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
        },
    });
    if (!item) return { error: notFound("Item not found") as NextResponse };
    if (item.userId !== userId) return { error: forbidden("Not authorized to access this item") as NextResponse };
    return { item };
}

const MAX_FEEDBACK_LENGTH = 500;

function failureMessage(result: Extract<GenerateSvgAnimationResult, { ok: false }>): string {
    if (result.reason === 'empty-question') return "题目文字为空，无法生成动画讲解";
    if (result.reason === 'invalid') return "AI 没有返回有效的动画讲解，请重试";
    if (result.reason === 'timeout') return "AI 生成超时，请稍后重试";
    return result.message || "生成动画讲解失败";
}

/** 后台生成任务：AI 生成 → 写库 → 预热语音 → 记结果。绝不抛错。 */
async function runSvgAnimationJob(
    job: SvgAnimationJob,
    itemId: string,
    fields: SvgAnimationPromptFields,
    options: { template?: string | null; feedback?: string },
): Promise<void> {
    try {
        const result = await generateSvgAnimation(fields, options);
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
        logger.info({ errorItemId: itemId, chars: result.svgAnimation.length }, 'SVG animation saved');
        // 顺手合成语音（失败不影响动画保存；前端仍可退回浏览器语音或稍后重试）
        const prewarm = await prewarmSpeechForSvg(result.svgAnimation).catch(() => null);
        if (job.cancelled) return;
        finishSvgAnimationJobSuccess(job, result.svgAnimation, prewarm?.items ?? []);
    } catch (error) {
        logger.error({ error, itemId }, 'SVG animation background job failed');
        finishSvgAnimationJobError(job, error instanceof Error ? error.message : "Failed to generate SVG animation");
    }
}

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

        const key = svgAnimationJobKey(user.id, id);
        const job = startSvgAnimationJob(key);
        if (!job) return conflict("这道题的动画讲解正在生成中，请稍候");

        const body = (await req.json().catch(() => null)) as { feedback?: unknown; figureDataUrl?: unknown } | null;
        const feedback = typeof body?.feedback === 'string' ? body.feedback.trim().slice(0, MAX_FEEDBACK_LENGTH) : '';
        // 【2027-01-02 动画看配图】前端按"整理图优先，否则橙框现裁"送来的题图；非法/过大当没给
        const figureImage = isValidFigureImageDataUrl(body?.figureDataUrl) ? body.figureDataUrl : undefined;
        const template = getAppConfig().prompts?.svgAnimation;
        const fields: SvgAnimationPromptFields = {
            questionText: item.questionText,
            answerText: item.answerText,
            analysis: item.analysis,
            mistakeAnalysis: item.mistakeAnalysis,
            wrongAnswerText: item.wrongAnswerText,
            ...(figureImage ? { figureImage } : {}),
        };

        // 后台继续跑；不等它结束再响应（长连接会被手机/WebView 掐断）
        void runSvgAnimationJob(job, id, fields, { template, feedback });
        return NextResponse.json({ state: "generating" }, { status: 202 });
    } catch (error) {
        logger.error({ error, id }, 'Error starting SVG animation job');
        return internalError(error instanceof Error ? error.message : "Failed to start SVG animation");
    }
}

export async function GET(_req: Request, { params }: RouteContext) {
    const { id } = await params;
    const session = await getServerSession(authOptions);
    try {
        const user = await resolveDataUser(session);
        if (!user) return unauthorized("Authentication required");

        const owned = await findOwnedItem(id, user.id);
        if ("error" in owned) return owned.error;

        const job = getSvgAnimationJob(svgAnimationJobKey(user.id, id));
        if (!job) return NextResponse.json({ state: "idle" });
        if (job.state === "generating") {
            return NextResponse.json({ state: "generating", startedAt: job.startedAt });
        }
        if (job.state === "error") {
            return NextResponse.json({ state: "error", message: job.message || "生成动画讲解失败" });
        }
        return NextResponse.json({
            state: "done",
            svgAnimation: job.svgAnimation,
            ...(job.ttsItems && job.ttsItems.length > 0 ? { tts: { items: job.ttsItems } } : {}),
        });
    } catch (error) {
        logger.error({ error, id }, 'Error reading SVG animation job');
        return internalError(error instanceof Error ? error.message : "Failed to read SVG animation status");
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

        // 生成中删除：先取消任务（后台跑完也不再写库），再清空已保存的动画
        cancelSvgAnimationJob(svgAnimationJobKey(user.id, id));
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
