import { describe, it, expect } from "vitest";
import {
    formatQuestionNo,
    nextDailySerialFromExisting,
    nextQuestionNoFromExisting,
    questionNoCheckChar,
    verifyQuestionNo,
} from "@/lib/question-no";
import { parseQuestionNo } from "@/lib/recover-analysis";
import { isValidQuestionNo, parsePrintInstanceCode } from "@/lib/print-instance";

/**
 * 【2026-12-08】题号校验位（ISO 7064 MOD 37-2）。
 *
 * 钉住三件事：
 *  ① 校验字符的唯一算法（含"负余数"这一个真实踩过的坑）；
 *  ② 13 位旧号继续有效、14 位必须校验；
 *  ③ 解析层**绝不把 14 位截成 13 位**（否则错一位会被当成另一道题）。
 */
describe("题号校验位", () => {
    it("校验字符与实算样例一致", () => {
        expect(questionNoCheckChar("SX20261206001")).toBe("Y");
        expect(questionNoCheckChar("SX20261206002")).toBe("W");
        expect(questionNoCheckChar("YW20261208001")).toBe("C");
    });

    it("13 位旧号不需要校验；14 位要过校验", () => {
        expect(verifyQuestionNo("SX20261206001")).toBe(true);
        expect(verifyQuestionNo("SX20261206001Y")).toBe(true);
        expect(verifyQuestionNo("SX20261206001Z")).toBe(false);
        expect(verifyQuestionNo("SX2026120600")).toBe(false);
    });

    it("生成出来就是 14 位", () => {
        expect(formatQuestionNo("SX", "20261206", 1)).toBe("SX20261206001Y");
        expect(formatQuestionNo("SX", "20261206", 12)).toHaveLength(14);
    });

    it("当日流水超过 999 必须报错，而不是悄悄拼出歧义编号", () => {
        expect(() => formatQuestionNo("SX", "20261206", 1000)).toThrow();
    });

    it("解析：旧号照收，新号校验，错校验位直接拒绝", () => {
        expect(parseQuestionNo("SX20261206001")).toBe("SX20261206001");
        expect(parseQuestionNo("sx20261206001y")).toBe("SX20261206001Y");
        expect(parseQuestionNo("SX20261206001Z")).toBeNull();
        // 关键：14 位校验失败时不能被截成 13 位放行
        expect(parseQuestionNo("SX20261206001ZZ")).toBeNull();
    });

    it("打印实例码同时认 13 位与 14 位", () => {
        expect(isValidQuestionNo("SX20261206001")).toBe(true);
        expect(isValidQuestionNo("SX20261206001Y")).toBe(true);
        expect(isValidQuestionNo("SX20261206001Z")).toBe(false);

        expect(parsePrintInstanceCode("SX20261206001-R2-B")?.questionNo).toBe("SX20261206001");
        const withCheck = parsePrintInstanceCode("SX20261206001Y-R2-B");
        expect(withCheck?.questionNo).toBe("SX20261206001Y");
        expect(withCheck?.instanceNo).toBe(2);
    });

    it("【2026-12-26 修】当天下一笔流水按已有号的最大值 +1（不是条数 +1）", () => {
        // 空 ⇒ 001
        expect(nextDailySerialFromExisting([], "SX", "20261206")).toBe(1);
        // 001/003/005（中间有空缺，典型于硬删过 004）⇒ 006，不是 004
        expect(nextDailySerialFromExisting(["SX20261206001Y", "SX20261206003Y", "SX20261206005Y"], "SX", "20261206")).toBe(6);
        // 13 位旧号也要算进去
        expect(nextDailySerialFromExisting(["SX20261206001", "SX20261206007"], "SX", "20261206")).toBe(8);
        // 14 位新号与 13 位混合
        expect(nextDailySerialFromExisting(["SX20261206002Y", "SX20261206004"], "SX", "20261206")).toBe(5);
    });

    it("【2026-12-26 修】其它日期、其它学科、脏数据不参与当天流水", () => {
        expect(
            nextDailySerialFromExisting(
                ["SX20261205099Y", "YW20261206088C", "Midterm Exam", null, undefined, "SX20261206"],
                "SX",
                "20261206",
            ),
        ).toBe(1);
    });

    it("【2026-12-26 修】nextQuestionNoFromExisting 返回完整 14 位号", () => {
        const no = nextQuestionNoFromExisting(["SX20261206005Y"], "sx", "20261206");
        expect(no).toBe(formatQuestionNo("SX", "20261206", 6));
        expect(no).toHaveLength(14);
        expect(verifyQuestionNo(no)).toBe(true);
    });
});
