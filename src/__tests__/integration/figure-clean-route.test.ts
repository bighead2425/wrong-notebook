/**
 * /api/error-items/:id/figure/clean —— AI 去手写（异步任务路由）：
 * 鉴权、归属、图片校验、防重 409、后台完成/失败、GET 状态、DELETE 清理。
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
    mockErrorItem: { findUnique: vi.fn() },
    mockGetServerSession: vi.fn(),
    mockResolveDataUser: vi.fn(),
    mockGenerate: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: { errorItem: mocks.mockErrorItem } }));
vi.mock("next-auth", () => ({ getServerSession: mocks.mockGetServerSession }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/data-owner", () => ({ resolveDataUser: mocks.mockResolveDataUser }));
vi.mock("@/lib/ai/figure-clean-service", () => ({ generateCleanFigure: mocks.mockGenerate }));

import { POST, GET, DELETE } from "@/app/api/error-items/[id]/figure/clean/route";
import { resetFigureCleanJobsForTest } from "@/lib/ai/figure-clean-jobs";

const ID = "item-1";
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) });
const IMAGE = `data:image/png;base64,${"A".repeat(64)}`;
const postReq = (body: unknown = { imageDataUrl: IMAGE }, id = ID) =>
    new Request(`http://localhost/api/error-items/${id}/figure/clean`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });
const getReq = (id = ID) => new Request(`http://localhost/api/error-items/${id}/figure/clean`, { method: "GET" });
const delReq = (id = ID) => new Request(`http://localhost/api/error-items/${id}/figure/clean`, { method: "DELETE" });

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
    const promise = new Promise<T>((res) => { resolve = res; });
    return { promise, resolve };
}

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="10" height="10"/></svg>';

describe("/api/error-items/:id/figure/clean", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        resetFigureCleanJobsForTest();
        mocks.mockGetServerSession.mockResolvedValue({ user: { email: "kid@example.com" }, expires: "2099-01-01" });
        mocks.mockResolveDataUser.mockResolvedValue({ id: "owner-1" });
        mocks.mockErrorItem.findUnique.mockResolvedValue({ id: ID, userId: "owner-1" });
    });

    it("未登录 401；不存在 404；非本人 403；无效/过大图片 400 —— 都不调 AI", async () => {
        mocks.mockResolveDataUser.mockResolvedValueOnce(null);
        expect((await POST(postReq(), ctx())).status).toBe(401);

        mocks.mockErrorItem.findUnique.mockResolvedValueOnce(null);
        expect((await POST(postReq(), ctx())).status).toBe(404);

        mocks.mockErrorItem.findUnique.mockResolvedValueOnce({ id: ID, userId: "other" });
        expect((await POST(postReq(), ctx())).status).toBe(403);

        expect((await POST(postReq({ imageDataUrl: "not-an-image" }), ctx())).status).toBe(400);
        expect((await POST(postReq({}), ctx())).status).toBe(400);

        expect(mocks.mockGenerate).not.toHaveBeenCalled();
    });

    it("成功：POST 立即 202；后台完成后 GET 返回 done + svg；DELETE 清掉任务", async () => {
        const gate = deferred<{ ok: true; svg: string }>();
        mocks.mockGenerate.mockReturnValue(gate.promise);
        const res = await POST(postReq(), ctx());
        expect(res.status).toBe(202);
        expect(await res.json()).toEqual({ state: "generating" });
        expect((await (await GET(getReq(), ctx())).json()).state).toBe("generating");
        expect(mocks.mockGenerate).toHaveBeenCalledWith(IMAGE);

        gate.resolve({ ok: true, svg: SVG });
        await waitFor(async () => (await (await GET(getReq(), ctx())).json()).state === "done");
        expect(await (await GET(getReq(), ctx())).json()).toEqual({ state: "done", svg: SVG });

        expect((await DELETE(delReq(), ctx())).status).toBe(200);
        expect(await (await GET(getReq(), ctx())).json()).toEqual({ state: "idle" });
    });

    it("正在生成时再次 POST → 409，不重复调 AI", async () => {
        const gate = deferred<{ ok: true; svg: string }>();
        mocks.mockGenerate.mockReturnValue(gate.promise);
        expect((await POST(postReq(), ctx())).status).toBe(202);
        const second = await POST(postReq(), ctx());
        expect(second.status).toBe(409);
        expect(mocks.mockGenerate).toHaveBeenCalledTimes(1);
        gate.resolve({ ok: true, svg: SVG });
        await waitFor(async () => (await (await GET(getReq(), ctx())).json()).state === "done");
    });

    it("AI 无效/报错 → GET 返回 error 与可读文案；没有任务时 idle", async () => {
        expect(await (await GET(getReq(), ctx())).json()).toEqual({ state: "idle" });

        mocks.mockGenerate.mockResolvedValueOnce({ ok: false, reason: "invalid" });
        await POST(postReq(), ctx());
        await waitFor(async () => (await (await GET(getReq(), ctx())).json()).state === "error");
        expect((await (await GET(getReq(), ctx())).json()).message).toContain("没有返回有效的配图");

        resetFigureCleanJobsForTest();
        mocks.mockGenerate.mockResolvedValueOnce({ ok: false, reason: "ai-error", message: "AI 接口返回 500" });
        await POST(postReq(), ctx());
        await waitFor(async () => (await (await GET(getReq(), ctx())).json()).state === "error");
        expect((await (await GET(getReq(), ctx())).json()).message).toBe("AI 接口返回 500");
    });

    it("GET 也需要登录/归属校验", async () => {
        mocks.mockResolveDataUser.mockResolvedValueOnce(null);
        expect((await GET(getReq(), ctx())).status).toBe(401);
        mocks.mockErrorItem.findUnique.mockResolvedValueOnce({ id: ID, userId: "other" });
        expect((await GET(getReq(), ctx())).status).toBe(403);
    });
});
