/**
 * 动画讲解生成服务的预算/重试逻辑（AI 调用用 mock）：
 * 成功时写入来源哈希；格式不对会再生成一次；报错不抛异常、按 reason 返回。
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
    mockChatText: vi.fn(),
    mockChatVision: vi.fn(),
    mockGetAppConfig: vi.fn(),
}));

vi.mock("@/lib/config", () => ({
    getAppConfig: mocks.mockGetAppConfig,
    getActiveOpenAIConfig: () => undefined,
}));

vi.mock("@/lib/ai/text-chat", () => {
    class TextChatError extends Error {
        constructor(message: string, public detail?: string) {
            super(message);
            this.name = "TextChatError";
        }
    }
    return { chatText: mocks.mockChatText, chatVision: mocks.mockChatVision, TextChatError };
});

import { generateSvgAnimation, generateSvgNarration } from "@/lib/ai/svg-animation-service";
import { getEmbeddedNarration, getEmbeddedSourceHash, sourceHashOf } from "@/lib/svg-animation";

const FIELDS = {
    questionText: "求底 6 高 4 的三角形面积",
    answerText: "12",
    analysis: "6×4÷2=12",
    mistakeAnalysis: "忘记除以 2",
    wrongAnswerText: "24",
};

const VALID = `<svg_animation>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500">
  <metadata id="narration">[{"begin":0,"text":"先看底和高"}]</metadata>
  <rect width="800" height="500" fill="#ffffff"/>
  <line x1="0" y1="300" x2="400" y2="300" stroke="#000"><animate attributeName="opacity" begin="0s" dur="1s" from="0" to="1" fill="freeze"/></line>
  <text x="40" y="60" font-size="24">三角形的面积</text>
</svg>
</svg_animation>`;

describe("generateSvgAnimation", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.mockGetAppConfig.mockReturnValue({ timeouts: { svgAnimation: 123456 }, prompts: {} });
    });

    it("题目文字为空 → 不调 AI，返回 empty-question", async () => {
        const r = await generateSvgAnimation({ questionText: "  " });
        expect(r).toEqual({ ok: false, reason: "empty-question" });
        expect(mocks.mockChatText).not.toHaveBeenCalled();
    });

    it("成功：预算给足（32768 / 65536）、超时用配置值、retryOnTruncated，并把来源哈希嵌进 SVG", async () => {
        mocks.mockChatText.mockResolvedValue(VALID);
        const r = await generateSvgAnimation(FIELDS, { template: "" });
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.svgAnimation).toContain('<metadata id="narration">');
        expect(r.svgAnimation).toContain('<animate attributeName="opacity"');
        expect(getEmbeddedSourceHash(r.svgAnimation)).toBe(sourceHashOf(FIELDS));
        expect(mocks.mockChatText).toHaveBeenCalledTimes(1);
        expect(mocks.mockChatText.mock.calls[0][0]).toEqual(
            expect.objectContaining({
                timeoutMs: 123456,
                maxTokens: 32768,
                retryMaxTokens: 65536,
                retryOnTruncated: true,
            }),
        );
        // 提示词里带上了错因（点子 A）
        expect(mocks.mockChatText.mock.calls[0][0].system).toContain("忘记除以 2");
    });

    it("换一版反馈填进提示词 {{feedback}}", async () => {
        mocks.mockChatText.mockResolvedValue(VALID);
        await generateSvgAnimation(FIELDS, { feedback: "画出界了；太挤" });
        expect(mocks.mockChatText.mock.calls[0][0].system).toContain("画出界了；太挤");
    });

    it("版面检查发现问题 → 自动带问题清单修复一次，返回修复后的 SVG", async () => {
        const BAD = VALID.replace('x2="400"', 'x2="870"');
        expect(BAD).not.toBe(VALID);
        const FIXED = VALID.replace("三角形的面积", "三角形面积（已修正）");
        mocks.mockChatText.mockResolvedValueOnce(BAD).mockResolvedValueOnce(FIXED);
        const r = await generateSvgAnimation(FIELDS);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(mocks.mockChatText).toHaveBeenCalledTimes(2);
        expect(mocks.mockChatText.mock.calls[1][0].system).toContain("自动复查修复");
        expect(mocks.mockChatText.mock.calls[1][0].system).toContain("画到了画布外");
        expect(r.svgAnimation).toContain("已修正");
        expect(getEmbeddedSourceHash(r.svgAnimation)).toBe(sourceHashOf(FIELDS));
    });

    it("修复调用失败 → 保留初稿照常返回（不让孩子空手而归）", async () => {
        const BAD = VALID.replace('x2="400"', 'x2="870"');
        mocks.mockChatText.mockResolvedValueOnce(BAD).mockRejectedValueOnce(new Error("repair boom"));
        const r = await generateSvgAnimation(FIELDS);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.svgAnimation).toContain("<svg");
        expect(mocks.mockChatText).toHaveBeenCalledTimes(2);
    });

    it("第一次输出不是有效 SVG → 自动再生成一次；第二次有效则成功", async () => {
        mocks.mockChatText.mockResolvedValueOnce("抱歉，我无法完成").mockResolvedValueOnce(VALID);
        const r = await generateSvgAnimation(FIELDS);
        expect(r.ok).toBe(true);
        expect(mocks.mockChatText).toHaveBeenCalledTimes(2);
    });

    it("两次都无效 → 返回 invalid，不抛错", async () => {
        mocks.mockChatText.mockResolvedValue("还是不行");
        const r = await generateSvgAnimation(FIELDS);
        expect(r).toEqual({ ok: false, reason: "invalid" });
        expect(mocks.mockChatText).toHaveBeenCalledTimes(2);
    });

    it("AI 调用报错 → 返回 ai-error（带消息），不重试", async () => {
        mocks.mockChatText.mockRejectedValue(new Error("AI 接口返回 500"));
        const r = await generateSvgAnimation(FIELDS);
        expect(r.ok).toBe(false);
        if (r.ok) return;
        expect(r.reason).toBe("ai-error");
        expect(r.message).toContain("500");
        expect(mocks.mockChatText).toHaveBeenCalledTimes(1);
    });

    it("超时（AbortError）→ 返回 timeout", async () => {
        const abort = new Error("This operation was aborted");
        abort.name = "AbortError";
        mocks.mockChatText.mockRejectedValue(abort);
        const r = await generateSvgAnimation(FIELDS);
        expect(r.ok).toBe(false);
        if (r.ok) return;
        expect(r.reason).toBe("timeout");
    });
});

describe("generateSvgNarration（重写演讲稿）", () => {
    const SVG_WITH_NARRATION = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500"><metadata id="source-hash">abcd1234</metadata><metadata id="narration">[{"begin":0,"text":"旧讲解"}]</metadata><rect width="800" height="500" fill="#ffffff"/></svg>';

    beforeEach(() => {
        vi.clearAllMocks();
        mocks.mockGetAppConfig.mockReturnValue({ timeouts: { svgAnimation: 123456 }, prompts: {} });
    });

    it("成功：写回新讲解稿，画面与来源哈希不变；提示词带题目/错因且先去掉旧讲解稿", async () => {
        mocks.mockChatText.mockResolvedValue('<narration>[{"begin":0,"text":"先画三角形"},{"begin":5,"text":"面积等于底乘高除以二"}]</narration>');
        const r = await generateSvgNarration(FIELDS, SVG_WITH_NARRATION);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(getEmbeddedNarration(r.svgAnimation)).toEqual([
            { begin: 0, text: "先画三角形" },
            { begin: 5, text: "面积等于底乘高除以二" },
        ]);
        expect(getEmbeddedSourceHash(r.svgAnimation)).toBe("abcd1234");
        expect(r.svgAnimation).toContain("<rect");
        const call = mocks.mockChatText.mock.calls[0][0];
        expect(call.system).not.toContain("旧讲解");
        expect(call.system).toContain("忘记除以 2");
        expect(call.system).toContain("<rect");
        expect(call).toEqual(expect.objectContaining({
            timeoutMs: 123456,
            maxTokens: 8192,
            retryMaxTokens: 16384,
            retryOnTruncated: true,
        }));
        expect(mocks.mockChatText).toHaveBeenCalledTimes(1);
    });

    it("没包 <narration> 标签但给了 JSON 数组也能解析", async () => {
        mocks.mockChatText.mockResolvedValue('[{"begin":0,"text":"讲解"}]');
        const r = await generateSvgNarration(FIELDS, SVG_WITH_NARRATION);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(getEmbeddedNarration(r.svgAnimation)).toEqual([{ begin: 0, text: "讲解" }]);
    });

    it("输出不是有效讲解稿 → 重试一次，仍无效返回 invalid", async () => {
        mocks.mockChatText.mockResolvedValue("我写不出来");
        const r = await generateSvgNarration(FIELDS, SVG_WITH_NARRATION);
        expect(r).toEqual({ ok: false, reason: "invalid" });
        expect(mocks.mockChatText).toHaveBeenCalledTimes(2);
    });

    it("第一次无效第二次有效 → 成功", async () => {
        mocks.mockChatText
            .mockResolvedValueOnce("oops")
            .mockResolvedValueOnce('<narration>[{"begin":0,"text":"好"}]</narration>');
        const r = await generateSvgNarration(FIELDS, SVG_WITH_NARRATION);
        expect(r.ok).toBe(true);
        expect(mocks.mockChatText).toHaveBeenCalledTimes(2);
    });

    it("AI 报错 → ai-error；超时 → timeout，不重试", async () => {
        mocks.mockChatText.mockRejectedValueOnce(new Error("AI 接口返回 500"));
        const err = await generateSvgNarration(FIELDS, SVG_WITH_NARRATION);
        expect(err).toMatchObject({ ok: false, reason: "ai-error" });
        expect(mocks.mockChatText).toHaveBeenCalledTimes(1);

        const abort = new Error("This operation was aborted");
        abort.name = "AbortError";
        mocks.mockChatText.mockRejectedValueOnce(abort);
        const timeout = await generateSvgNarration(FIELDS, SVG_WITH_NARRATION);
        expect(timeout).toMatchObject({ ok: false, reason: "timeout" });
    });
});


describe("generateSvgAnimation · 题目配图参考（2027-01-02）", () => {
    const FIGURE = `data:image/png;base64,${"A".repeat(64)}`;
    const FIG_SVG = '<figure_svg><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 60"><rect x="5" y="5" width="30" height="20" stroke="#000" fill="none"/><text x="5" y="50" font-size="14">A</text></svg></figure_svg>';

    beforeEach(() => {
        vi.clearAllMocks();
        mocks.mockGetAppConfig.mockReturnValue({ timeouts: { svgAnimation: 123456, analyze: 111 }, prompts: {} });
    });

    it("有配图：先用视觉模型把图整理成干净 SVG，再把配图参考注入动画提示词；来源哈希不含配图", async () => {
        mocks.mockChatVision.mockResolvedValue(FIG_SVG);
        mocks.mockChatText.mockResolvedValue(VALID);
        const r = await generateSvgAnimation({ ...FIELDS, figureImage: FIGURE });
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(mocks.mockChatVision).toHaveBeenCalledTimes(1);
        expect(mocks.mockChatVision.mock.calls[0][0]).toEqual(expect.objectContaining({ imageBase64: FIGURE, timeoutMs: 111 }));
        const system = mocks.mockChatText.mock.calls[0][0].system;
        expect(system).toContain("题目配图如下");
        expect(system).toContain('<rect x="5" y="5"');
        // 配图不参与来源哈希：与不带配图时的哈希一致
        expect(getEmbeddedSourceHash(r.svgAnimation)).toBe(sourceHashOf(FIELDS));
    });

    it("视觉预处理失败：继续生成动画，提示词里配图是占位文字（不阻断）", async () => {
        mocks.mockChatVision.mockRejectedValue(new Error("vision down"));
        mocks.mockChatText.mockResolvedValue(VALID);
        const r = await generateSvgAnimation({ ...FIELDS, figureImage: FIGURE });
        expect(r.ok).toBe(true);
        expect(mocks.mockChatText.mock.calls[0][0].system).toContain("本题没有配图");
    });

    it("配图 data URL 非法：不调视觉模型，按没有配图生成", async () => {
        mocks.mockChatText.mockResolvedValue(VALID);
        const r = await generateSvgAnimation({ ...FIELDS, figureImage: "not-a-data-url" });
        expect(r.ok).toBe(true);
        expect(mocks.mockChatVision).not.toHaveBeenCalled();
        expect(mocks.mockChatText.mock.calls[0][0].system).toContain("本题没有配图");
    });
});
