import { describe, expect, it } from "vitest";
import { NARRATION_RATES, nextRate, readStorage, segmentIndexAt, writeStorage } from "@/lib/svg-narration/timing";

const SEGMENTS = [
    { begin: 0, text: "第一段" },
    { begin: 5, text: "第二段" },
    { begin: 11, text: "第三段" },
];

describe("segmentIndexAt", () => {
    it("还没到第一段 → -1；到 begin 时进段；段间保持；超过最后一段仍停在最后一段", () => {
        expect(segmentIndexAt(SEGMENTS, -0.5)).toBe(-1);
        expect(segmentIndexAt(SEGMENTS, 0)).toBe(0);
        expect(segmentIndexAt(SEGMENTS, 4.9)).toBe(0);
        expect(segmentIndexAt(SEGMENTS, 5)).toBe(1);
        expect(segmentIndexAt(SEGMENTS, 10.9)).toBe(1);
        expect(segmentIndexAt(SEGMENTS, 11)).toBe(2);
        expect(segmentIndexAt(SEGMENTS, 60)).toBe(2);
        expect(segmentIndexAt([], 1)).toBe(-1);
        expect(segmentIndexAt(null, 1)).toBe(-1);
    });
});

describe("nextRate", () => {
    it("在档位里循环：1 → 1.25 → 1.5 → 1；未知值从第一档开始", () => {
        expect(NARRATION_RATES).toEqual([1, 1.25, 1.5]);
        expect(nextRate(1)).toBe(1.25);
        expect(nextRate(1.25)).toBe(1.5);
        expect(nextRate(1.5)).toBe(1);
        expect(nextRate(2)).toBe(1);
    });
});

describe("本地偏好读写（无 localStorage 环境不抛错）", () => {
    it("读取失败返回 null；写入失败不抛错", () => {
        expect(readStorage("wn:test")).toBeNull();
        expect(() => writeStorage("wn:test", "1")).not.toThrow();
    });
});
