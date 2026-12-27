/**
 * 动画讲解生成任务的进程内登记表（【2026-12-27 手机端生成报错修复】）。
 *
 * 背景：原来 POST /api/error-items/:id/svg-animation 是「同步长请求」——要等 AI 1~3 分钟
 * 才返回。电脑上没问题，但手机浏览器 / 飞牛 APP 的 WebView 切后台、锁屏、弱网空闲超时
 * 会把这条连接掐断，前端就显示"生成失败"；其实服务端还在跑，过一会儿刷新已经写库了。
 *
 * 现在改成「启动即返回 + 轮询状态」：
 *  - POST 只把任务登记成 generating 就立刻返回 202（不保持长连接）；
 *  - 生成在服务端后台继续，完成后把结果（SVG + 预热好的语音地址）放进任务里，并写库；
 *  - 前端每 2.5 秒 GET 一次状态（每次都是很短的请求）：generating / done / error / idle；
 *  - 哪怕手机切后台、锁屏、刷新：服务端照常跑；回来后轮询或刷新页面都能拿到结果。
 *
 * 任务表在内存里（NAS 单实例够用）；完成/失败后保留 15 分钟供刚回来的页面取结果，
 * 之后自动清理（数据库里已有 svgAnimation，不影响）。容器重启时任务丢失：轮询会得到
 * idle，前端提示"生成中断，请重新生成"。
 */

import type { SpeechSeedItem } from "@/lib/tts/prewarm";

export type SvgAnimationJobState = "generating" | "done" | "error";

export interface SvgAnimationJob {
    key: string;
    state: SvgAnimationJobState;
    startedAt: number;
    finishedAt?: number;
    expiresAt?: number;
    svgAnimation?: string;
    ttsItems?: SpeechSeedItem[];
    message?: string;
    /** DELETE 时置 true：后台任务跑完后看到它就不再写库/预热 */
    cancelled?: boolean;
}

/** 完成/失败后的任务保留多久（毫秒） */
export const SVG_ANIMATION_JOB_TTL_MS = 15 * 60 * 1000;

const jobs = new Map<string, SvgAnimationJob>();

export function svgAnimationJobKey(userId: string, itemId: string): string {
    return `${userId}:${itemId}`;
}

function prune(now: number): void {
    for (const [key, job] of jobs) {
        if (job.expiresAt !== undefined && job.expiresAt <= now) jobs.delete(key);
    }
}

export function getSvgAnimationJob(key: string): SvgAnimationJob | null {
    prune(Date.now());
    return jobs.get(key) ?? null;
}

/** 登记一个新任务；同一道题已在生成中时返回 null（调用方回 409） */
export function startSvgAnimationJob(key: string): SvgAnimationJob | null {
    prune(Date.now());
    const existing = jobs.get(key);
    if (existing && existing.state === "generating") return null;
    const job: SvgAnimationJob = { key, state: "generating", startedAt: Date.now() };
    jobs.set(key, job);
    return job;
}

export function finishSvgAnimationJobSuccess(job: SvgAnimationJob, svgAnimation: string, ttsItems: SpeechSeedItem[]): void {
    if (job.cancelled) {
        jobs.delete(job.key);
        return;
    }
    const now = Date.now();
    job.state = "done";
    job.svgAnimation = svgAnimation;
    job.ttsItems = ttsItems;
    job.finishedAt = now;
    job.expiresAt = now + SVG_ANIMATION_JOB_TTL_MS;
}

export function finishSvgAnimationJobError(job: SvgAnimationJob, message: string): void {
    if (job.cancelled) {
        jobs.delete(job.key);
        return;
    }
    const now = Date.now();
    job.state = "error";
    job.message = message;
    job.finishedAt = now;
    job.expiresAt = now + SVG_ANIMATION_JOB_TTL_MS;
}

/**
 * 取消/删除任务：生成中的任务标记 cancelled 并立即移出表（后台协程结束后不再写库）。
 * 返回被取消的任务（没有则 null）。
 */
export function cancelSvgAnimationJob(key: string): SvgAnimationJob | null {
    const job = jobs.get(key) ?? null;
    if (job) {
        job.cancelled = true;
        jobs.delete(key);
    }
    return job;
}

/** 仅供测试：清空任务表 */
export function resetSvgAnimationJobsForTest(): void {
    jobs.clear();
}
