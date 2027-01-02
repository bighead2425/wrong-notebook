import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { resolveDataUser } from "@/lib/data-owner";
import { badRequest, conflict, forbidden, internalError, notFound, unauthorized } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { isValidFigureImageDataUrl } from "@/lib/figure";
import { generateCleanFigure, type CleanFigureResult } from "@/lib/ai/figure-clean-service";
import {
    clearFigureCleanJob,
    figureCleanJobKey,
    finishFigureCleanJobError,
    finishFigureCleanJobSuccess,
    getFigureCleanJob,
    startFigureCleanJob,
    type FigureCleanJob,
} from "@/lib/ai/figure-clean-jobs";

const logger = createLogger('api:error-items:figure-clean');

/**
 * 【2027-01-02 题图整理】AI 去手写（异步任务）：
 *  - POST /api/error-items/:id/figure/clean  { imageDataUrl } → 202 { state: "generating" }
 *    前端把"当前有效题图"（整理图优先，否则橙框现裁/拼接的白底图）发过来，服务端视觉模型重绘成干净 SVG；
 *  - GET  → { state: "idle" | "generating" | "done", svg? } / error{message}（前端每 2.5 秒轮询）
 *  - DELETE → 清掉任务记录（前端拿到 SVG 转成 PNG 保存成功后调用，避免重开对话框又套用旧结果）。
 * 任务表在内存（单实例），完成/失败保留 15 分钟。
 */

type RouteContext = { params: Promise<{ id: string }> };

async function findOwnedItem(id: string, userId: string) {
    const item = await prisma.errorItem.findUnique({
        where: { id },
        select: { id: true, userId: true },
    });
    if (!item) return { error: notFound("Item not found") as NextResponse };
    if (item.userId !== userId) return { error: forbidden("Not authorized to access this item") as NextResponse };
    return { item };
}

function failureMessage(result: Extract<CleanFigureResult, { ok: false }>): string {
    if (result.reason === 'invalid') return "AI 没有返回有效的配图，请重试";
    if (result.reason === 'timeout') return "AI 生成超时，请稍后重试";
    return result.message || "AI 去手写失败";
}

async function runFigureCleanJob(job: FigureCleanJob, imageDataUrl: string): Promise<void> {
    try {
        const result = await generateCleanFigure(imageDataUrl);
        if (getFigureCleanJob(job.key) !== job) return; // 已被清掉（前端应用完删了或换新任务）
        if (!result.ok) {
            finishFigureCleanJobError(job, failureMessage(result));
            return;
        }
        finishFigureCleanJobSuccess(job, result.svg);
        logger.info({ chars: result.svg.length }, 'Figure clean job finished');
    } catch (error) {
        logger.error({ error }, 'Figure clean background job failed');
        if (getFigureCleanJob(job.key) === job) {
            finishFigureCleanJobError(job, error instanceof Error ? error.message : "AI 去手写失败");
        }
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

        const body = (await req.json().catch(() => null)) as { imageDataUrl?: unknown } | null;
        const imageDataUrl = body?.imageDataUrl;
        if (!isValidFigureImageDataUrl(imageDataUrl)) {
            return badRequest("配图数据无效或过大（仅支持 PNG/JPEG/WebP，约 1.6MB 以内）");
        }

        const key = figureCleanJobKey(user.id, id);
        const job = startFigureCleanJob(key);
        if (!job) return conflict("这道题的题图正在处理中，请稍候");

        void runFigureCleanJob(job, imageDataUrl);
        return NextResponse.json({ state: "generating" }, { status: 202 });
    } catch (error) {
        logger.error({ error, id }, 'Error starting figure clean job');
        return internalError(error instanceof Error ? error.message : "Failed to start figure clean");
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

        const job = getFigureCleanJob(figureCleanJobKey(user.id, id));
        if (!job) return NextResponse.json({ state: "idle" });
        if (job.state === "generating") return NextResponse.json({ state: "generating", startedAt: job.startedAt });
        if (job.state === "error") return NextResponse.json({ state: "error", message: job.message || "AI 去手写失败" });
        return NextResponse.json({ state: "done", svg: job.svg });
    } catch (error) {
        logger.error({ error, id }, 'Error reading figure clean job');
        return internalError(error instanceof Error ? error.message : "Failed to read figure clean status");
    }
}

export async function DELETE(_req: Request, { params }: RouteContext) {
    const { id } = await params;
    const session = await getServerSession(authOptions);
    try {
        const user = await resolveDataUser(session);
        if (!user) return unauthorized("Authentication required");
        clearFigureCleanJob(figureCleanJobKey(user.id, id));
        return NextResponse.json({ success: true });
    } catch (error) {
        logger.error({ error, id }, 'Error clearing figure clean job');
        return internalError(error instanceof Error ? error.message : "Failed to clear figure clean job");
    }
}
