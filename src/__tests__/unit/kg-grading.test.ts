import { describe, expect, it } from "vitest";
import { judgeAnswer, normalizeAnswer } from "@/lib/kg/grading";

/**
 * 练一练判分纯函数（从 quiz.tsx 的 normalize / isCorrect 迁出）的行为护栏。
 * 期望值直接写结果，不复算实现。
 */

describe("normalizeAnswer", () => {
    it("去首尾空白与所有空白/换行", () => {
        expect(normalizeAnswer("  A B\tC \n ")).toBe("abc");
    });

    it("全角数字转半角", () => {
        expect(normalizeAnswer("１２３")).toBe("123");
    });

    it("中文标点 ，。；： 转半角", () => {
        expect(normalizeAnswer("一，二。三；四：")).toBe("一,二.三;四:");
    });

    it("转小写", () => {
        expect(normalizeAnswer("XCm")).toBe("xcm");
    });
});

describe("judgeAnswer · 文本题", () => {
    const text = (expected: string, submitted: string) => judgeAnswer({ hasChoices: false, expected, submitted });

    it("全角数字与空格归一后算对", () => {
        expect(text("12", " １２ ")).toBe("correct");
    });

    it("标点与大小写归一后算对", () => {
        expect(text("x=2。", "X=2.")).toBe("correct");
        expect(text("quite", "QUITE")).toBe("correct");
    });

    it("答案不同/多字少字算错", () => {
        expect(text("12", "13")).toBe("wrong");
        expect(text("12", "120")).toBe("wrong");
    });

    it("选择题的 key 不能因为文本题规则被动放宽：文本题下 a 与 A 仍等价（大小写归一）但 A 与 B 不等", () => {
        expect(text("A", "a")).toBe("correct");
        expect(text("A", "B")).toBe("wrong");
    });
});

describe("judgeAnswer · 选择题", () => {
    const choice = (expected: string, submitted: string) => judgeAnswer({ hasChoices: true, expected, submitted });

    it("大小写、空白归一后比 key", () => {
        expect(choice("A", "a")).toBe("correct");
        expect(choice("B", " b ")).toBe("correct");
    });

    it("选了别的 key 算错", () => {
        expect(choice("A", "B")).toBe("wrong");
    });

    it("全角字母/数字不会被错误匹配（规则只做全角数字转半角）", () => {
        expect(choice("A", "Ａ")).toBe("wrong");
        expect(choice("1", "１")).toBe("correct");
    });
});
