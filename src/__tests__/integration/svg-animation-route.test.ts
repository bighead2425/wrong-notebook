/**
 * POST / DELETE /api/error-items/:id/svg-animation —— 动画讲解生成/删除路由。
 * AI 服务用 mock：这里只钉路由职责（鉴权、归属、空题、防重、写库字段、错误映射、删除清空）。
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
    mockErrorItem: { findUnique: vi.fn(), update: vi.fn() },
    mockGetServerSession: vi.fn(),
    mockResolveDataUser: vi.fn(),
    mockGenerate: vi.fn(),
    mockGetAppConfig: vi.fn(),
    mockPrewarmSpeechForSvg: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: { errorItem: mocks.mockErrorItem } }));
vi.mock("next-auth", () => ({ getServerSession: mocks.mockGetServerSession }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/data-owner", () => ({ resolveDataUser: mocks.mockResolveDataUser }));
vi.mock("@/lib/ai/svg-animation-service", () => ({ generateSvgAnimation: mocks.mockGenerate }));
vi.mock("@/lib/config", () => ({ getAppConfig: mocks.mockGetAppConfig }));
vi.mock("@/lib/tts/prewarm", () => ({ prewarmSpeechForSvg: mocks.mockPrewarmSpeechForSvg }));

import { POST, DELETE } from "@/app/api/error-items/[id]/svg-animation/route";

const ctx = (id = "item-1") => ({ params: Promise.resolve({ id }) });
const postReq = () => new Request("http://localhost/api/error-items/item-1/svg-animation", { method: "POST", body: "{}" });
const delReq = () => new Request("http://localhost/api/error-items/item-1/svg-animation", { method: "DELETE" });

const ITEM = {
    id: "item-1",
    userId: "owner-1",
    questionText: "求底 6 高 4 的三角形面积",
    answerText: "12",
    analysis: "6×4÷2=12",
    mistakeAnalysis: "忘记除以 2",
    wrongAnswerText: "24",
};

describe("POST /api/error-items/:id/svg-animation", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.mockGetAppConfig.mockReturnValue({ prompts: { svgAnimation: "" } });
        mocks.mockPrewarmSpeechForSvg.mockResolvedValue({ attempted: 0, ready: 0, failed: 0, items: [], skipped: "no-cloud" });
        mocks.mockGetServerSession.mockResolvedValue({ user: { email: "kid@example.com" }, expires: "2099-01-01" });
        mocks.mockResolveDataUser.mockResolvedValue({ id: "owner-1" });
        mocks.mockErrorItem.findUnique.mockResolvedValue(ITEM);
        mocks.mockErrorItem.update.mockResolvedValue({ id: "item-1" });
    });

    it("未登录 → 401，不查题、不调 AI", async () => {
        mocks.mockResolveDataUser.mockResolvedValue(null);
        const res = await POST(postReq(), ctx());
        expect(res.status).toBe(401);
        expect(mocks.mockErrorItem.findUnique).not.toHaveBeenCalled();
        expect(mocks.mockGenerate).not.toHaveBeenCalled();
    });

    it("题目不存在 → 404；不属于当前数据主人 → 403；都不调 AI", async () => {
        mocks.mockErrorItem.findUnique.mockResolvedValueOnce(null);
        expect((await POST(postReq(), ctx())).status).toBe(404);
        expect(mocks.mockGenerate).not.toHaveBeenCalled();

        mocks.mockErrorItem.findUnique.mockResolvedValueOnce({ ...ITEM, userId: "someone-else" });
        expect((await POST(postReq(), ctx())).status).toBe(403);
        expect(mocks.mockGenerate).not.toHaveBeenCalled();
    });

    it("题目文字为空 → 400，不调 AI", async () => {
        mocks.mockErrorItem.findUnique.mockResolvedValue({ ...ITEM, questionText: "   " });
        const res = await POST(postReq(), ctx());
        expect(res.status).toBe(400);
        expect(mocks.mockGenerate).not.toHaveBeenCalled();
    });

    it("成功：用题目/答案/解析/错因调用生成，写入 svgAnimation 并返回", async () => {
        mocks.mockGenerate.mockResolvedValue({ ok: true, svgAnimation: "<svg>动画</svg>" });
        const res = await POST(postReq(), ctx());
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ svgAnimation: "<svg>动画</svg>" });
        expect(mocks.mockGenerate).toHaveBeenCalledWith(
            {
                questionText: ITEM.questionText,
                answerText: ITEM.answerText,
                analysis: ITEM.analysis,
                mistakeAnalysis: ITEM.mistakeAnalysis,
                wrongAnswerText: ITEM.wrongAnswerText,
            },
            { template: "", feedback: "" },
        );
        expect(mocks.mockErrorItem.update).toHaveBeenCalledWith({
            where: { id: "item-1" },
            data: { svgAnimation: "<svg>动画</svg>" },
        });
        // 保存后顺手预热语音
        expect(mocks.mockPrewarmSpeechForSvg).toHaveBeenCalledWith("<svg>动画</svg>");
    });

    it("生成并写库后顺手合成语音：预热结果里的 { text, id, version } 随响应返回给前端", async () => {
        mocks.mockGenerate.mockResolvedValue({ ok: true, svgAnimation: "<svg>动画</svg>" });
        mocks.mockPrewarmSpeechForSvg.mockResolvedValue({
            attempted: 2, ready: 2, failed: 0,
            items: [{ text: "第一步", id: "a".repeat(64), version: 1 }, { text: "第二步", id: "b".repeat(64), version: 2 }],
        });
        const res = await POST(postReq(), ctx());
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            svgAnimation: "<svg>动画</svg>",
            tts: { items: [{ text: "第一步", id: "a".repeat(64), version: 1 }, { text: "第二步", id: "b".repeat(64), version: 2 }] },
        });
    });

    it("语音预热失败不影响动画保存与返回（仍 200，只是没有 tts 字段）", async () => {
        mocks.mockGenerate.mockResolvedValue({ ok: true, svgAnimation: "<svg>动画</svg>" });
        mocks.mockPrewarmSpeechForSvg.mockRejectedValue(new Error("tts down"));
        const res = await POST(postReq(), ctx());
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ svgAnimation: "<svg>动画</svg>" });
        expect(mocks.mockErrorItem.update).toHaveBeenCalledTimes(1);
    });

    it("设置里的自定义提示词会传给生成服务", async () => {
        mocks.mockGetAppConfig.mockReturnValue({ prompts: { svgAnimation: "我的提示词 {{question_text}}" } });
        mocks.mockGenerate.mockResolvedValue({ ok: true, svgAnimation: "<svg>ok</svg>" });
        await POST(postReq(), ctx());
        expect(mocks.mockGenerate.mock.calls[0][1]).toEqual({ template: "我的提示词 {{question_text}}", feedback: "" });
    });

    it("换一版带 feedback：去空白、超 500 字截断后传给生成服务", async () => {
        mocks.mockGenerate.mockResolvedValue({ ok: true, svgAnimation: "<svg>ok</svg>" });
        const long = "画" + "出".repeat(600);
        await POST(new Request("http://localhost/api/error-items/item-1/svg-animation", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ feedback: `  画出界了  ` }),
        }), ctx());
        expect(mocks.mockGenerate.mock.calls[0][1]).toEqual({ template: "", feedback: "画出界了" });

        await POST(new Request("http://localhost/api/error-items/item-1/svg-animation", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ feedback: long }),
        }), ctx());
        expect(mocks.mockGenerate.mock.calls[1][1].feedback.length).toBe(500);
    });

    it("AI 未返回有效 SVG → 400 且不写库；AI 报错 → 500 且不写库", async () => {
        mocks.mockGenerate.mockResolvedValueOnce({ ok: false, reason: "invalid" });
        const r1 = await POST(postReq(), ctx());
        expect(r1.status).toBe(400);
        expect((await r1.json()).message).toContain("没有返回有效的动画讲解");

        mocks.mockGenerate.mockResolvedValueOnce({ ok: false, reason: "ai-error", message: "AI 接口返回 500" });
        const r2 = await POST(postReq(), ctx());
        expect(r2.status).toBe(500);
        expect(mocks.mockErrorItem.update).not.toHaveBeenCalled();
    });

    it("同一道题生成中再次点击 → 409，只调一次 AI，不重复写库", async () => {
        let resolveFirst!: (v: { ok: true; svgAnimation: string }) => void;
        mocks.mockGenerate.mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }));

        const first = POST(postReq(), ctx());
        await Promise.resolve();
        await Promise.resolve();
        const second = await POST(postReq(), ctx());
        expect(second.status).toBe(409);
        expect((await second.json()).message).toContain("正在生成");

        resolveFirst({ ok: true, svgAnimation: "<svg>first</svg>" });
        const firstRes = await first;
        expect(firstRes.status).toBe(200);
        expect(mocks.mockGenerate).toHaveBeenCalledTimes(1);
        expect(mocks.mockErrorItem.update).toHaveBeenCalledTimes(1);

        // 第一次完成后锁已释放：可以再生成（换一版）
        mocks.mockGenerate.mockResolvedValueOnce({ ok: true, svgAnimation: "<svg>second</svg>" });
        const third = await POST(postReq(), ctx());
        expect(third.status).toBe(200);
        expect(await third.json()).toEqual({ svgAnimation: "<svg>second</svg>" });
    });
});

describe("DELETE /api/error-items/:id/svg-animation", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.mockGetServerSession.mockResolvedValue({ user: { email: "kid@example.com" }, expires: "2099-01-01" });
        mocks.mockResolveDataUser.mockResolvedValue({ id: "owner-1" });
        mocks.mockErrorItem.findUnique.mockResolvedValue(ITEM);
        mocks.mockErrorItem.update.mockResolvedValue({ id: "item-1" });
    });

    it("成功删除：只把 svgAnimation 置空，不动别的字段", async () => {
        const res = await DELETE(delReq(), ctx());
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ success: true });
        expect(mocks.mockErrorItem.update).toHaveBeenCalledWith({
            where: { id: "item-1" },
            data: { svgAnimation: null },
        });
    });

    it("未登录 401 / 不存在 404 / 非本人 403，均不写库", async () => {
        mocks.mockResolveDataUser.mockResolvedValueOnce(null);
        expect((await DELETE(delReq(), ctx())).status).toBe(401);

        mocks.mockErrorItem.findUnique.mockResolvedValueOnce(null);
        expect((await DELETE(delReq(), ctx())).status).toBe(404);

        mocks.mockErrorItem.findUnique.mockResolvedValueOnce({ ...ITEM, userId: "other" });
        expect((await DELETE(delReq(), ctx())).status).toBe(403);

        expect(mocks.mockErrorItem.update).not.toHaveBeenCalled();
    });
});
