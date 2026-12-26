/**
 * T3 · 知识点「最近练一练」只读汇总（纯函数，无 React / Prisma 依赖）。
 *
 * 口径（空空 2026-12-27 批准，见 `交付/T3-掌握度聚合-方案.md`）：
 * - 只看 `source='practice'`（调用方在查询里过滤；诊断流水含确认/探针题，混入会失真）；
 * - 最近 N = 10 条，**按次**统计不去重（「再做一遍」是练习频次事实）；
 * - 不设时间窗硬过滤；最近一次距今 ≥ 30 天时用 `stale` 标「较早」；
 * - `verdict` 只认 `correct` / `wrong`，其它未知值忽略（不猜）；
 * - 1–2 条时 `smallSample=true`，页面提示「记录还少，先只看事实」；
 * - 不给「已掌握/需练」之类文字结论，避免成为第三套掌握判据。
 */

export const PRACTICE_SUMMARY_N = 10;
/** 少于 3 条给「记录还少」提示 */
export const PRACTICE_SMALL_SAMPLE = 3;
/** 最近一次距今 ≥ 30 天算「较早」 */
export const PRACTICE_STALE_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface PracticeAttemptLike {
    verdict: string;
    createdAt: Date;
}

export interface PracticeSummary {
    /** 纳入统计的有效记录数（≤ PRACTICE_SUMMARY_N） */
    total: number;
    correct: number;
    wrong: number;
    /** 最近一次（按 createdAt 最大值）；无有效记录为 null */
    lastAt: Date | null;
    /** 0 < total < PRACTICE_SMALL_SAMPLE */
    smallSample: boolean;
    /** lastAt 存在且 now - lastAt ≥ PRACTICE_STALE_DAYS 天 */
    stale: boolean;
}

/**
 * 汇总最近练习记录。
 * 不修改入参（filter 已产生新数组）；即使调用方给的是乱序或超量数据，
 * 这里也会重新按时间倒序并截取前 N 条，防御 DB 返回顺序不稳。
 */
export function summarizePracticeAttempts(
    attempts: readonly PracticeAttemptLike[],
    now: Date = new Date(),
): PracticeSummary {
    const recent = attempts
        .filter((a) => a.verdict === "correct" || a.verdict === "wrong")
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, PRACTICE_SUMMARY_N);

    let correct = 0;
    let wrong = 0;
    for (const a of recent) {
        if (a.verdict === "correct") correct += 1;
        else wrong += 1;
    }
    const total = recent.length;
    const lastAt = total > 0 ? recent[0].createdAt : null;
    return {
        total,
        correct,
        wrong,
        lastAt,
        smallSample: total > 0 && total < PRACTICE_SMALL_SAMPLE,
        stale: lastAt !== null && now.getTime() - lastAt.getTime() >= PRACTICE_STALE_DAYS * DAY_MS,
    };
}
