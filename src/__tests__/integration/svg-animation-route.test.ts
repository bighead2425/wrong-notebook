/**
 * /api/error-items/:id/svg-animation —— 异步任务化后的路由测试：
 * POST 立即返回 202（不再长连接）；GET 查状态；DELETE 取消并清空。
 * 只钉路由职责（鉴权、归属、空题、防重、写库字段、后台完成/失败、取消语义）。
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

import { POST, GET, DELETE } from "@/app/api/error-items/[id]/svg-animation/route";
import { resetSvgAnimationJobsForTest } from "@/lib/ai/svg-animation-jobs";

const ctx = (id = "item-1") => ({ params: Promise.resolve({ id }) });
const postReq = (body: unknown = {}, id = "item-1") =>
    new Request(`http://localhost/api/error-items/${id}/svg-animation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });
const getReq = (id = "item-1") => new Request(`http://localhost/api/error-items/${id}/svg-animation`, { method: "GET" });
const delReq = (id = "item-1") => new Request(`http://localhost/api/error-items/${id}/svg-animation`, { method: "DELETE" });

const ITEM = {
    id: "item-1",
    userId: "owner-1",
    questionText: "求底 6 高 4 的三角形面积",
    answerText: "12",
    analysis: "6×4÷2=12",
    mistakeAnalysis: "忘记除以 2",
    wrongAnswerText: "24",
};

/** 等后台任务推进（轮询到条件满足或超时） */
async function waitFor(check: () => Promise<boolean> | boolean, timeoutMs = 1500): Promise<void> {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
        if (await check()) return;
        await new Promise((r) => setTimeout(r, 5));
    }
    throw new Error("waitFor timeout");
}

function deferred<T>() {
    let resolve!: (v: T) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}

describe("POST /api/error-items/:id/svg-animation （异步启动）", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        resetSvgAnimationJobsForTest();
        mocks.mockGetAppConfig.mockReturnValue({ prompts: { svgAnimation: "" } });
        mocks.mockPrewarmSpeechForSvg.mockResolvedValue({ attempted: 0, ready: 0, failed: 0, items: [], skipped: "no-cloud" });
        mocks.mockGetServerSession.mockResolvedValue({ user: { email: "kid@example.com" }, expires: "2099-01-01" });
        mocks.mockResolveDataUser.mockResolvedValue({ id: "owner-1" });
        mocks.mockErrorItem.findUnique.mockResolvedValue(ITEM);
        mocks.mockErrorItem.update.mockResolvedValue({ id: "item-1" });
    });

    it("未登录 401；不存在 404；非本人 403；题目文字为空 400 —— 都不调 AI、不写库", async () => {
        mocks.mockResolveDataUser.mockResolvedValueOnce(null);
        expect((await POST(postReq(), ctx())).status).toBe(401);

        mocks.mockErrorItem.findUnique.mockResolvedValueOnce(null);
        expect((await POST(postReq(), ctx())).status).toBe(404);

        mocks.mockErrorItem.findUnique.mockResolvedValueOnce({ ...ITEM, userId: "someone-else" });
        expect((await POST(postReq(), ctx())).status).toBe(403);

        mocks.mockErrorItem.findUnique.mockResolvedValueOnce({ ...ITEM, questionText: "   " });
        expect((await POST(postReq(), ctx())).status).toBe(400);

        expect(mocks.mockGenerate).not.toHaveBeenCalled();
        expect(mocks.mockErrorItem.update).not.toHaveBeenCalled();
    });

    it("成功：POST 立刻返回 202 generating（不等 AI）；后台生成完成后写库 + 预热语音，GET 返回 done 与 tts.items", async () => {
        const gate = deferred<{ ok: true; svgAnimation: string }>();
        mocks.mockGenerate.mockReturnValue(gate.promise);
        mocks.mockPrewarmSpeechForSvg.mockResolvedValue({
            attempted: 1, ready: 1, failed: 0,
            items: [{ text: "第一步", id: "a".repeat(64), version: 1 }],
        });

        const res = await POST(postReq({}), ctx());
        expect(res.status).toBe(202);
        expect(await res.json()).toEqual({ state: "generating" });
        // POST 返回时 AI 还没结束、没写库
        expect(mocks.mockErrorItem.update).not.toHaveBeenCalled();
        const mid = await GET(getReq(), ctx());
        expect(mid.status).toBe(200);
        expect((await mid.json()).state).toBe("generating");

        gate.resolve({ ok: true, svgAnimation: "<svg>动画</svg>" });
        await waitFor(async () => (await (await GET(getReq(), ctx())).json()).state === "done");
        const done = await (await GET(getReq(), ctx())).json();
        expect(done).toEqual({
            state: "done",
            svgAnimation: "<svg>动画</svg>",
            tts: { items: [{ text: "第一步", id: "a".repeat(64), version: 1 }] },
        });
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
        expect(mocks.mockPrewarmSpeechForSvg).toHaveBeenCalledWith("<svg>动画</svg>");
    });

    it("设置里的自定义提示词与换一版 feedback 透传给生成服务（feedback 超 500 字截断）", async () => {
        mocks.mockGetAppConfig.mockReturnValue({ prompts: { svgAnimation: "我的提示词 {{question_text}}" } });
        mocks.mockGenerate.mockResolvedValue({ ok: true, svgAnimation: "<svg>ok</svg>" });
        await POST(postReq({ feedback: "  画出界了  " }), ctx());
        await waitFor(() => mocks.mockErrorItem.update.mock.calls.length > 0);
        expect(mocks.mockGenerate.mock.calls[0][1]).toEqual({ template: "我的提示词 {{question_text}}", feedback: "画出界了" });

        await POST(postReq({ feedback: "画".repeat(600) }), ctx());
        await waitFor(() => mocks.mockGenerate.mock.calls.length > 1);
        expect(mocks.mockGenerate.mock.calls[1][1].feedback.length).toBe(500);
    });

    it("AI 未返回有效 SVG / AI 报错 / 超时 → 任务记 error，GET 返回可读文案，不写库", async () => {
        mocks.mockGenerate.mockResolvedValueOnce({ ok: false, reason: "invalid" });
        await POST(postReq(), ctx());
        await waitFor(async () => (await (await GET(getReq(), ctx())).json()).state === "error");
        expect((await (await GET(getReq(), ctx())).json()).message).toContain("没有返回有效的动画讲解");

        resetSvgAnimationJobsForTest();
        mocks.mockGenerate.mockResolvedValueOnce({ ok: false, reason: "ai-error", message: "AI 接口返回 500" });
        await POST(postReq(), ctx());
        await waitFor(async () => (await (await GET(getReq(), ctx())).json()).state === "error");
        expect((await (await GET(getReq(), ctx())).json()).message).toBe("AI 接口返回 500");

        resetSvgAnimationJobsForTest();
        mocks.mockGenerate.mockResolvedValueOnce({ ok: false, reason: "timeout", message: "aborted" });
        await POST(postReq(), ctx());
        await waitFor(async () => (await (await GET(getReq(), ctx())).json()).state === "error");
        expect((await (await GET(getReq(), ctx())).json()).message).toContain("超时");
        expect(mocks.mockErrorItem.update).not.toHaveBeenCalled();
    });

    it("同一道题生成中再次 POST → 409（只有一次 AI 调用）；完成后可再次生成（换一版）", async () => {
        const gate = deferred<{ ok: true; svgAnimation: string }>();
        mocks.mockGenerate.mockReturnValueOnce(gate.promise);

        const first = await POST(postReq(), ctx());
        expect(first.status).toBe(202);
        const second = await POST(postReq(), ctx());
        expect(second.status).toBe(409);
        expect((await second.json()).message).toContain("正在生成");
        expect(mocks.mockGenerate).toHaveBeenCalledTimes(1);

        gate.resolve({ ok: true, svgAnimation: "<svg>first</svg>" });
        await waitFor(async () => (await (await GET(getReq(), ctx())).json()).state === "done");

        mocks.mockGenerate.mockResolvedValueOnce({ ok: true, svgAnimation: "<svg>second</svg>" });
        expect((await POST(postReq(), ctx())).status).toBe(202);
        await waitFor(async () => (await (await GET(getReq(), ctx())).json()).svgAnimation === "<svg>second</svg>");
        const done = await (await GET(getReq(), ctx())).json();
        expect(done.svgAnimation).toBe("<svg>second</svg>");
        expect(done.tts).toBeUndefined(); // 没预热结果时不带 tts 字段
    });

    it("语音预热失败不影响任务完成（done 仍返回动画，只是没有 tts 字段）", async () => {
        mocks.mockGenerate.mockResolvedValue({ ok: true, svgAnimation: "<svg>动画</svg>" });
        mocks.mockPrewarmSpeechForSvg.mockRejectedValue(new Error("tts down"));
        await POST(postReq(), ctx());
        await waitFor(async () => (await (await GET(getReq(), ctx())).json()).state === "done");
        const done = await (await GET(getReq(), ctx())).json();
        expect(done).toEqual({ state: "done", svgAnimation: "<svg>动画</svg>" });
        expect(mocks.mockErrorItem.update).toHaveBeenCalledTimes(1);
    });

    it("后台任务异常（写库失败等）→ 记 error，不把请求挂死/不崩溃", async () => {
        mocks.mockGenerate.mockResolvedValue({ ok: true, svgAnimation: "<svg>动画</svg>" });
        mocks.mockErrorItem.update.mockRejectedValueOnce(new Error("db busy"));
        await POST(postReq(), ctx());
        await waitFor(async () => (await (await GET(getReq(), ctx())).json()).state === "error");
        expect((await (await GET(getReq(), ctx())).json()).message).toContain("db busy");
    });

    it("题图参考：figureDataUrl 合法时进 fields.figureImage；非法/过大当没带（不阻断生成）", async () => {
        const validFigure = `data:image/png;base64,${"A".repeat(64)}`;
        mocks.mockGenerate.mockResolvedValue({ ok: true, svgAnimation: "<svg>动画</svg>" });
        await POST(postReq({ figureDataUrl: validFigure }), ctx());
        await waitFor(() => mocks.mockErrorItem.update.mock.calls.length > 0);
        expect(mocks.mockGenerate.mock.calls.at(-1)?.[0]).toMatchObject({ figureImage: validFigure });

        resetSvgAnimationJobsForTest();
        await POST(postReq({ figureDataUrl: "not-an-image" }), ctx());
        await waitFor(() => mocks.mockErrorItem.update.mock.calls.length > 1);
        expect(mocks.mockGenerate.mock.calls.at(-1)?.[0]).not.toHaveProperty("figureImage");
    });
});

describe("GET /api/error-items/:id/svg-animation （状态查询）", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        resetSvgAnimationJobsForTest();
        mocks.mockGetServerSession.mockResolvedValue({ user: { email: "kid@example.com" }, expires: "2099-01-01" });
        mocks.mockResolveDataUser.mockResolvedValue({ id: "owner-1" });
        mocks.mockErrorItem.findUnique.mockResolvedValue(ITEM);
    });

    it("没有任务 → idle；未登录 401；不存在 404；非本人 403", async () => {
        const idle = await GET(getReq(), ctx());
        expect(idle.status).toBe(200);
        expect(await idle.json()).toEqual({ state: "idle" });

        mocks.mockResolveDataUser.mockResolvedValueOnce(null);
        expect((await GET(getReq(), ctx())).status).toBe(401);

        mocks.mockErrorItem.findUnique.mockResolvedValueOnce(null);
        expect((await GET(getReq(), ctx())).status).toBe(404);

        mocks.mockErrorItem.findUnique.mockResolvedValueOnce({ ...ITEM, userId: "other" });
        expect((await GET(getReq(), ctx())).status).toBe(403);
    });
});

describe("DELETE /api/error-items/:id/svg-animation", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        resetSvgAnimationJobsForTest();
        mocks.mockGetAppConfig.mockReturnValue({ prompts: { svgAnimation: "" } });
        mocks.mockPrewarmSpeechForSvg.mockResolvedValue({ attempted: 0, ready: 0, failed: 0, items: [], skipped: "no-cloud" });
        mocks.mockGetServerSession.mockResolvedValue({ user: { email: "kid@example.com" }, expires: "2099-01-01" });
        mocks.mockResolveDataUser.mockResolvedValue({ id: "owner-1" });
        mocks.mockErrorItem.findUnique.mockResolvedValue(ITEM);
        mocks.mockErrorItem.update.mockResolvedValue({ id: "item-1" });
    });

    it("成功删除：把 svgAnimation 置空", async () => {
        const res = await DELETE(delReq(), ctx());
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ success: true });
        expect(mocks.mockErrorItem.update).toHaveBeenCalledWith({ where: { id: "item-1" }, data: { svgAnimation: null } });
    });

    it("生成中删除：取消后台任务 —— 之后 AI 返回也不再写库，GET 变回 idle", async () => {
        const gate = deferred<{ ok: true; svgAnimation: string }>();
        mocks.mockGenerate.mockReturnValue(gate.promise);
        expect((await POST(postReq(), ctx())).status).toBe(202);

        expect((await DELETE(delReq(), ctx())).status).toBe(200);
        expect(mocks.mockErrorItem.update).toHaveBeenCalledWith({ where: { id: "item-1" }, data: { svgAnimation: null } });

        gate.resolve({ ok: true, svgAnimation: "<svg>迟到的动画</svg>" });
        await new Promise((r) => setTimeout(r, 20));
        // 只有删除那一次写库，后台任务没有再把动画写回去
        expect(mocks.mockErrorItem.update).toHaveBeenCalledTimes(1);
        expect(await (await GET(getReq(), ctx())).json()).toEqual({ state: "idle" });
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
