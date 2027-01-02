// @vitest-environment node
/**
 * AI 去手写服务单测：提示词/标签抽取；视觉调用成功返回净化 SVG；无效重试一次；报错/超时分类。
 */
import { describe, expect, it, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
    mockChatVision: vi.fn(),
    mockGetAppConfig: vi.fn(),
}));

vi.mock("@/lib/config", () => ({ getAppConfig: mocks.mockGetAppConfig }));
vi.mock("@/lib/ai/text-chat", () => ({ chatVision: mocks.mockChatVision }));

import { buildFigureCleanPrompt, extractFigureSvgTag } from "@/lib/ai/figure-clean-prompt";
import { generateCleanFigure } from "@/lib/ai/figure-clean-service";

const IMAGE = `data:image/png;base64,${"A".repeat(64)}`;
const VALID_SVG = `<figure_svg>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><line x1="0" y1="0" x2="100" y2="100" stroke="#000"/><text x="10" y="20" font-size="16">A</text></svg>
</figure_svg>`;

describe("AI 去手写提示词", () => {
    it("提示词要求保留印刷内容、去掉手写，并输出 <figure_svg>", () => {
        const prompt = buildFigureCleanPrompt();
        expect(prompt.system).toContain("<figure_svg>");
        expect(prompt.system).toContain("手写");
        expect(prompt.system).toContain("不要使用 <image>");
        expect(prompt.user).toContain("SVG");
    });

    it("extractFigureSvgTag：有标签取标签内，没标签按原文", () => {
        expect(extractFigureSvgTag(VALID_SVG)).toContain("<svg");
        expect(extractFigureSvgTag("前缀").trim()).toBe("前缀");
        const noClose = "<figure_svg><svg></svg>";
        expect(extractFigureSvgTag(noClose)).toBe(noClose);
    });
});

describe("generateCleanFigure", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.mockGetAppConfig.mockReturnValue({ timeouts: { analyze: 123456 } });
    });

    it("成功：调用视觉模型并把结果净化成完整 SVG（带 xmlns）", async () => {
        mocks.mockChatVision.mockResolvedValue(VALID_SVG);
        const r = await generateCleanFigure(IMAGE);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.svg).toContain("<svg");
        expect(r.svg).toContain("<line");
        expect(r.svg).toContain('xmlns="http://www.w3.org/2000/svg"');
        expect(mocks.mockChatVision).toHaveBeenCalledTimes(1);
        expect(mocks.mockChatVision.mock.calls[0][0]).toEqual(
            expect.objectContaining({
                imageBase64: IMAGE,
                timeoutMs: 123456,
            }),
        );
    });

    it("输出不是有效 SVG → 重试一次；两次都无效返回 invalid", async () => {
        mocks.mockChatVision.mockResolvedValueOnce("我画不出来").mockResolvedValueOnce("<figure_svg>还是不行</figure_svg>");
        const r = await generateCleanFigure(IMAGE);
        expect(r).toEqual({ ok: false, reason: "invalid" });
        expect(mocks.mockChatVision).toHaveBeenCalledTimes(2);
    });

    it("第一次无效第二次有效 → 成功", async () => {
        mocks.mockChatVision.mockResolvedValueOnce("oops").mockResolvedValueOnce(VALID_SVG);
        const r = await generateCleanFigure(IMAGE);
        expect(r.ok).toBe(true);
        expect(mocks.mockChatVision).toHaveBeenCalledTimes(2);
    });

    it("AI 报错 → ai-error（不重试）；超时 → timeout", async () => {
        mocks.mockChatVision.mockRejectedValueOnce(new Error("AI 接口返回 500"));
        expect(await generateCleanFigure(IMAGE)).toMatchObject({ ok: false, reason: "ai-error" });
        expect(mocks.mockChatVision).toHaveBeenCalledTimes(1);

        const abort = new Error("This operation was aborted");
        abort.name = "AbortError";
        mocks.mockChatVision.mockRejectedValueOnce(abort);
        expect(await generateCleanFigure(IMAGE)).toMatchObject({ ok: false, reason: "timeout" });
    });
});
