import { describe, it, expect } from "vitest";
import { extractQuestionNoFromOcr } from "@/lib/qr-fallback";

/**
 * 【2026-12-08】二维码失败后的兜底：从 AI 读到的文字里抠题号。
 *
 * 这些用例钉的是"真实 AI 回复会长什么样"：
 * 有时只回编号、有时带"编号："前缀、有时数字被空格隔开、有时干脆回 NONE。
 * 关键一条：**卷页码（RE…-02）不能被当成题号**，否则会拿错纸去查题。
 */
describe("extractQuestionNoFromOcr", () => {
    it("只回编号", () => {
        expect(extractQuestionNoFromOcr("SX20261206001")).toBe("SX20261206001");
    });

    it("带前缀和多余文字", () => {
        expect(extractQuestionNoFromOcr("编号：SX20261206001 五年级·上学期")).toBe("SX20261206001");
    });

    it("数字被空格/换行隔开", () => {
        expect(extractQuestionNoFromOcr("SX 2026 1206 001")).toBe("SX20261206001");
        expect(extractQuestionNoFromOcr("SX2026\n1206001")).toBe("SX20261206001");
    });

    it("小写也认", () => {
        expect(extractQuestionNoFromOcr("sx20261206001")).toBe("SX20261206001");
    });

    it("模型说没有编号", () => {
        expect(extractQuestionNoFromOcr("NONE")).toBeNull();
        expect(extractQuestionNoFromOcr("")).toBeNull();
        expect(extractQuestionNoFromOcr(null)).toBeNull();
    });

    it("卷页码不能被当成题号", () => {
        expect(extractQuestionNoFromOcr("RE20260926001-02")).toBeNull();
        expect(extractQuestionNoFromOcr("BU20261206001-05")).toBeNull();
    });

    it("学科前缀不对的编号不认", () => {
        // QQ 不在学科简拼里
        expect(extractQuestionNoFromOcr("QQ20261206001")).toBeNull();
    });

    it("【2026-12-26】14 位新号校验通过仍认（原样返回 14 位）", () => {
        expect(extractQuestionNoFromOcr("SX20261206001Y")).toBe("SX20261206001Y");
    });

    it("【2026-12-26】14 位校验位错误 ⇒ null（绝不截成 13 位旧号）", () => {
        // SX20261206001 的合法校验位是 Y；Z 是错的，截前 13 位碰巧是一个合法旧号
        expect(extractQuestionNoFromOcr("SX20261206001Z")).toBeNull();
        // AI 把后面的年级字粘上来，拼成校验不过的 14 位：同样判认不出
        expect(extractQuestionNoFromOcr("编号：SX20261206001Z 五年级")).toBeNull();
    });

    it("【2026-12-26】13 位旧号（无校验位）照旧接受", () => {
        expect(extractQuestionNoFromOcr("SX20261206001")).toBe("SX20261206001");
    });
});
