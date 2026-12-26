import { describe, expect, it } from "vitest";
import {
    PRACTICE_SMALL_SAMPLE,
    PRACTICE_STALE_DAYS,
    PRACTICE_SUMMARY_N,
    summarizePracticeAttempts,
    type PracticeAttemptLike,
} from "@/lib/kg/practice-summary";

/**
 * T3 · 「最近练一练」只读汇总纯函数的行为护栏。
 * 口径见交付/T3-掌握度聚合-方案.md：仅 practice、最近 10 条、按次、无 30 天硬过滤只标较早、
 * 未知 verdict 忽略、1–2 条给样本少提示；不改入参。
 */

const NOW = new Date(2026, 11, 27, 12, 0, 0);
const DAY = 24 * 60 * 60 * 1000;

function attempt(verdict: string, daysAgo: number, hourOffset = 0): PracticeAttemptLike {
    return { verdict, createdAt: new Date(NOW.getTime() - daysAgo * DAY + hourOffset) };
}

describe("summarizePracticeAttempts · 常量", () => {
    it("口径常量固定：N=10、小样本阈值=3、较早天数=30", () => {
        expect(PRACTICE_SUMMARY_N).toBe(10);
        expect(PRACTICE_SMALL_SAMPLE).toBe(3);
        expect(PRACTICE_STALE_DAYS).toBe(30);
    });
});

describe("summarizePracticeAttempts · 空与无数据态", () => {
    it("空数组 → 全 0 / lastAt null / smallSample false / stale false", () => {
        expect(summarizePracticeAttempts([], NOW)).toEqual({
            total: 0,
            correct: 0,
            wrong: 0,
            lastAt: null,
            smallSample: false,
            stale: false,
        });
    });

    it("只有未知 verdict → 与空输入等价，不污染 lastAt", () => {
        const rows = [attempt("skipped", 0), attempt("unknown", 1), attempt("", 2)];
        expect(summarizePracticeAttempts(rows, NOW)).toEqual({
            total: 0,
            correct: 0,
            wrong: 0,
            lastAt: null,
            smallSample: false,
            stale: false,
        });
    });
});

describe("summarizePracticeAttempts · 计数与样本提示", () => {
    it("1 条对 → 计数正确且 smallSample=true", () => {
        const s = summarizePracticeAttempts([attempt("correct", 0)], NOW);
        expect(s.total).toBe(1);
        expect(s.correct).toBe(1);
        expect(s.wrong).toBe(0);
        expect(s.smallSample).toBe(true);
        expect(s.lastAt?.getTime()).toBe(attempt("correct", 0).createdAt.getTime());
    });

    it("2 条错 → smallSample 仍为 true", () => {
        const s = summarizePracticeAttempts([attempt("wrong", 0), attempt("wrong", 0, -1000)], NOW);
        expect(s).toMatchObject({ total: 2, correct: 0, wrong: 2, smallSample: true });
    });

    it("恰好 3 条 → smallSample=false（阈值边界）", () => {
        const s = summarizePracticeAttempts(
            [attempt("correct", 0), attempt("correct", 0, -1000), attempt("wrong", 0, -2000)],
            NOW,
        );
        expect(s).toMatchObject({ total: 3, correct: 2, wrong: 1, smallSample: false });
    });

    it("全对 / 全错 / 混合（对 7 错 3）", () => {
        const allCorrect = Array.from({ length: 4 }, (_, i) => attempt("correct", i));
        expect(summarizePracticeAttempts(allCorrect, NOW)).toMatchObject({ total: 4, correct: 4, wrong: 0 });
        const allWrong = Array.from({ length: 4 }, (_, i) => attempt("wrong", i));
        expect(summarizePracticeAttempts(allWrong, NOW)).toMatchObject({ total: 4, correct: 0, wrong: 4 });
        const mixed = [
            ...Array.from({ length: 7 }, (_, i) => attempt("correct", i * 0.1)),
            ...Array.from({ length: 3 }, (_, i) => attempt("wrong", 2 + i * 0.1)),
        ];
        expect(summarizePracticeAttempts(mixed, NOW)).toMatchObject({ total: 10, correct: 7, wrong: 3 });
    });

    it("未知 verdict 混在有效记录中只被忽略，不影响计数", () => {
        const rows = [attempt("correct", 1), attempt("skipped", 0), attempt("wrong", 2)];
        expect(summarizePracticeAttempts(rows, NOW)).toMatchObject({ total: 2, correct: 1, wrong: 1 });
    });
});

describe("summarizePracticeAttempts · 取最近 N 条与不改入参", () => {
    it("超过 10 条且乱序 → 按 createdAt 倒序取最新 10 条，lastAt=最新时间", () => {
        const rows: PracticeAttemptLike[] = [];
        // 14 条：最近 10 条（0..9 天前）全部答对，更早 4 条（10..13 天前）全部答错
        for (let d = 0; d < 14; d++) rows.push(attempt(d < 10 ? "correct" : "wrong", d));
        // 打乱顺序
        const shuffled = [rows[12], rows[0], rows[13], rows[5], rows[2], ...rows.filter((_, i) => ![12, 0, 13, 5, 2].includes(i))];
        const before = [...shuffled];
        const s = summarizePracticeAttempts(shuffled, NOW);
        expect(s.total).toBe(10);
        expect(s.correct).toBe(10);
        expect(s.wrong).toBe(0);
        expect(s.lastAt?.getTime()).toBe(rows[0].createdAt.getTime());
        // 入参数组顺序不被修改
        expect(shuffled).toEqual(before);
        expect(shuffled.map((r) => r.createdAt.getTime())).toEqual(before.map((r) => r.createdAt.getTime()));
    });

    it("超过 10 条时混入未知 verdict：先过滤再截取，不占 10 条名额", () => {
        const rows: PracticeAttemptLike[] = [
            ...Array.from({ length: 10 }, (_, i) => attempt("wrong", i + 1)),
            attempt("skipped", 0),
        ];
        const s = summarizePracticeAttempts(rows, NOW);
        expect(s).toMatchObject({ total: 10, correct: 0, wrong: 10 });
        expect(s.lastAt?.getTime()).toBe(attempt("wrong", 1).createdAt.getTime());
    });
});

describe("summarizePracticeAttempts · 按次统计不去重", () => {
    it("同题重复作答（同样 verdict 或不同 verdict）按次分别计入", () => {
        const rows = [
            { verdict: "wrong", createdAt: new Date(NOW.getTime() - 3000) },
            { verdict: "wrong", createdAt: new Date(NOW.getTime() - 2000) },
            { verdict: "correct", createdAt: new Date(NOW.getTime() - 1000) },
            { verdict: "correct", createdAt: NOW },
        ];
        expect(summarizePracticeAttempts(rows, NOW)).toMatchObject({ total: 4, correct: 2, wrong: 2 });
    });
});

describe("summarizePracticeAttempts · 较早（30 天）边界", () => {
    it("最近一次距今 29 天 → stale=false", () => {
        const s = summarizePracticeAttempts([attempt("correct", 29)], NOW);
        expect(s.stale).toBe(false);
    });

    it("恰好 30 天 → stale=true", () => {
        const s = summarizePracticeAttempts([attempt("correct", 30)], NOW);
        expect(s.stale).toBe(true);
    });

    it("31 天 → stale=true", () => {
        const s = summarizePracticeAttempts([attempt("wrong", 31)], NOW);
        expect(s.stale).toBe(true);
    });

    it("老记录与新记录混合：lastAt 取最新一条，stale 只看最新", () => {
        const s = summarizePracticeAttempts([attempt("correct", 45), attempt("correct", 1)], NOW);
        expect(s.stale).toBe(false);
        expect(s.lastAt?.getTime()).toBe(attempt("correct", 1).createdAt.getTime());
    });

    it("stale 边界精确到毫秒：30 天差 1ms → false；正好 30 天 → true", () => {
        const exactly30 = new Date(NOW.getTime() - PRACTICE_STALE_DAYS * DAY);
        expect(summarizePracticeAttempts([{ verdict: "correct", createdAt: exactly30 }], NOW).stale).toBe(true);
        const justUnder = new Date(exactly30.getTime() + 1);
        expect(summarizePracticeAttempts([{ verdict: "correct", createdAt: justUnder }], NOW).stale).toBe(false);
    });
});
