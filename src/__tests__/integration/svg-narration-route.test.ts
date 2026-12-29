/**
 * /api/error-items/:id/svg-animation/narration —— 重写演讲稿（异步任务，与生成动画共用任务表/状态接口）：
 * 鉴权、归属、没动画 400、防重 409、成功写库+预热语音、失败记 error。
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
    mockErrorItem: { findUnique: vi.fn(), update: vi.fn() },
    mockGetServerSession: vi.fn(),
    mockResolveDataUser: vi.fn(),
    mockGenerateNarration: vi.fn(),
    mockPrewarmSpeechForSvg: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: { errorItem: mocks.mockErrorItem } }));
vi.mock("next-auth", () => ({ getServerSession: mocks.mockGetServerSession }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/data-owner", () => ({ resolveDataUser: mocks.mockResolveDataUser }));
vi.mock("@/lib/ai/svg-animation-service", () => ({ generateSvgNarration: mocks.mockGenerateNarration }));
vi.mock("@/lib/tts/prewarm", () => ({ prewarmSpeechForSvg: mocks.mockPrewarmSpeechForSvg }));

import { POST } from "@/app/api/error-items/[id]/svg-animation/narration/route";
import {
    getSvgAnimationJob,
    resetSvgAnimationJobsForTest,
    startSvgAnimationJob,
    svgAnimationJobKey,
} from "@/lib/ai/svg-animation-jobs";

const ctx = (id = "item-1") => ({ params: Promise.resolve({ id }) });
const postReq = (id = "item-1") =>
    new Request(`http://localhost/api/error-items/${id}/svg-animation/narration`, { method: "POST" });

const ITEM = {
    id: "item-1",
    userId: "owner-1",
    questionText: "求底 6 高 4 的三角形面积",
    answerText: "12",
    analysis: "6×4÷2=12",
    mistakeAnalysis: "忘记除以 2",
    wrongAnswerText: "24",
    svgAnimation: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500"><rect width="10" height="10"/></svg>',
};

async function waitFor(check: () => boolean, timeoutMs = 1500): Promise<void> {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
        if (check()) return;
        await new Promise((r) => setTimeout(r, 5));
    }
    throw new Error("waitFor timeout");
}

function deferred<T>() {
    let resolve!: (v: T) => void;
    const promise = new Promise<T>((res) => { resolve = res; });
    return { promise, resolve };
}

describe("POST /api/error-items/:id/svg-animation/narration", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        resetSvgAnimationJobsForTest();
        mocks.mockPrewarmSpeechForSvg.mockResolvedValue({ attempted: 0, ready: 0, failed: 0, items: [], skipped: "no-cloud" });
        mocks.mockGetServerSession.mockResolvedValue({ user: { email: "kid@example.com" }, expires: "2099-01-01" });
        mocks.mockResolveDataUser.mockResolvedValue({ id: "owner-1" });
        mocks.mockErrorItem.findUnique.mockResolvedValue(ITEM);
        mocks.mockErrorItem.update.mockResolvedValue({ id: "item-1" });
    });

    it("未登录 401；不存在 404；非本人 403；还没有动画 400 —— 都不调 AI、不写库", async () => {
        mocks.mockResolveDataUser.mockResolvedValueOnce(null);
        expect((await POST(postReq(), ctx())).status).toBe(401);

        mocks.mockErrorItem.findUnique.mockResolvedValueOnce(null);
        expect((await POST(postReq(), ctx())).status).toBe(404);

        mocks.mockErrorItem.findUnique.mockResolvedValueOnce({ ...ITEM, userId: "someone-else" });
        expect((await POST(postReq(), ctx())).status).toBe(403);

        mocks.mockErrorItem.findUnique.mockResolvedValueOnce({ ...ITEM, svgAnimation: null });
        expect((await POST(postReq(), ctx())).status).toBe(400);

        expect(mocks.mockGenerateNarration).not.toHaveBeenCalled();
        expect(mocks.mockErrorItem.update).not.toHaveBeenCalled();
    });

    it("同一道题已有任务在跑 → 409，不重复调用 AI", async () => {
        startSvgAnimationJob(svgAnimationJobKey("owner-1", "item-1"));
        const res = await POST(postReq(), ctx());
        expect(res.status).toBe(409);
        expect((await res.json()).message).toContain("正在处理");
        expect(mocks.mockGenerateNarration).not.toHaveBeenCalled();
    });

    it("成功：立刻返回 202；后台重写完成写回 svgAnimation + 预热语音，任务状态 done 带 tts.items", async () => {
        const gate = deferred<{ ok: true; svgAnimation: string }>();
        mocks.mockGenerateNarration.mockReturnValue(gate.promise);
        mocks.mockPrewarmSpeechForSvg.mockResolvedValue({
            attempted: 1, ready: 1, failed: 0,
            items: [{ text: "新讲解", id: "a".repeat(64), version: 2 }],
        });

        const res = await POST(postReq(), ctx());
        expect(res.status).toBe(202);
        expect(await res.json()).toEqual({ state: "generating" });
        expect(mocks.mockErrorItem.update).not.toHaveBeenCalled();

        gate.resolve({ ok: true, svgAnimation: "<svg>新讲解</svg>" });
        const job = getSvgAnimationJob(svgAnimationJobKey("owner-1", "item-1"));
        await waitFor(() => job?.state === "done");
        expect(job?.svgAnimation).toBe("<svg>新讲解</svg>");
        expect(job?.ttsItems).toEqual([{ text: "新讲解", id: "a".repeat(64), version: 2 }]);
        expect(mocks.mockGenerateNarration).toHaveBeenCalledWith(
            {
                questionText: ITEM.questionText,
                answerText: ITEM.answerText,
                analysis: ITEM.analysis,
                mistakeAnalysis: ITEM.mistakeAnalysis,
                wrongAnswerText: ITEM.wrongAnswerText,
            },
            ITEM.svgAnimation,
        );
        expect(mocks.mockErrorItem.update).toHaveBeenCalledWith({
            where: { id: "item-1" },
            data: { svgAnimation: "<svg>新讲解</svg>" },
        });
        expect(mocks.mockPrewarmSpeechForSvg).toHaveBeenCalledWith("<svg>新讲解</svg>");
    });

    it("AI 没返回有效讲解稿 → 任务记 error（不写库）；写库异常也记 error 不崩", async () => {
        mocks.mockGenerateNarration.mockResolvedValueOnce({ ok: false, reason: "invalid" });
        await POST(postReq(), ctx());
        const job = getSvgAnimationJob(svgAnimationJobKey("owner-1", "item-1"));
        await waitFor(() => job?.state === "error");
        expect(job?.message).toContain("没有返回有效的讲解稿");
        expect(mocks.mockErrorItem.update).not.toHaveBeenCalled();

        resetSvgAnimationJobsForTest();
        mocks.mockGenerateNarration.mockResolvedValue({ ok: true, svgAnimation: "<svg>新讲解</svg>" });
        mocks.mockErrorItem.update.mockRejectedValueOnce(new Error("db busy"));
        await POST(postReq(), ctx());
        const second = getSvgAnimationJob(svgAnimationJobKey("owner-1", "item-1"));
        await waitFor(() => second?.state === "error");
        expect(second?.message).toContain("db busy");
    });
});
