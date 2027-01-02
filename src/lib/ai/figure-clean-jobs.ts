/**
 * 题图 AI 去手写任务的进程内登记表（【2027-01-02】），与动画讲解任务同一套路：
 *  - 服务端后台调视觉模型（可能几十秒），手机/WebView 不保持长连接；
 *  - 前端 POST 立即返回 202，然后每 2.5 秒 GET 查状态；完成时拿到 SVG，前端转 PNG 保存；
 *  - 保留 15 分钟；用户可在完成应用后 DELETE 清掉（防止重开对话框把旧结果又套上去）。
 */

export type FigureCleanJobState = 'generating' | 'done' | 'error';

export interface FigureCleanJob {
    key: string;
    state: FigureCleanJobState;
    startedAt: number;
    finishedAt?: number;
    expiresAt?: number;
    svg?: string;
    message?: string;
}

export const FIGURE_CLEAN_JOB_TTL_MS = 15 * 60 * 1000;

const jobs = new Map<string, FigureCleanJob>();

export function figureCleanJobKey(userId: string, itemId: string): string {
    return `${userId}:${itemId}`;
}

function prune(now: number): void {
    for (const [key, job] of jobs) {
        if (job.expiresAt !== undefined && job.expiresAt <= now) jobs.delete(key);
    }
}

export function getFigureCleanJob(key: string): FigureCleanJob | null {
    prune(Date.now());
    return jobs.get(key) ?? null;
}

/** 登记任务；同一道题已有去手写任务在跑 → null（调用方回 409） */
export function startFigureCleanJob(key: string): FigureCleanJob | null {
    prune(Date.now());
    const existing = jobs.get(key);
    if (existing && existing.state === 'generating') return null;
    const job: FigureCleanJob = { key, state: 'generating', startedAt: Date.now() };
    jobs.set(key, job);
    return job;
}

export function finishFigureCleanJobSuccess(job: FigureCleanJob, svg: string): void {
    const now = Date.now();
    job.state = 'done';
    job.svg = svg;
    job.finishedAt = now;
    job.expiresAt = now + FIGURE_CLEAN_JOB_TTL_MS;
}

export function finishFigureCleanJobError(job: FigureCleanJob, message: string): void {
    const now = Date.now();
    job.state = 'error';
    job.message = message;
    job.finishedAt = now;
    job.expiresAt = now + FIGURE_CLEAN_JOB_TTL_MS;
}

/** 清掉这道题的去手写任务记录（不取消已完成结果；生成中清掉后后台仍会跑，但前端查不到） */
export function clearFigureCleanJob(key: string): void {
    jobs.delete(key);
}

export function resetFigureCleanJobsForTest(): void {
    jobs.clear();
}
