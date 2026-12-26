/**
 * 【2026-12-26 修】/api/update 必须管理员才能触发重建。
 *
 * 触发 watchtower 会把生产容器杀掉重建（全家服务中断），
 * 之前只检查 session.user.email 非空 —— 任何普通账号都能调。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mocks = vi.hoisted(() => ({
    mockGetServerSession: vi.fn(),
    mockGetAppConfig: vi.fn(() => ({
        updater: { watchtowerToken: "wt-token", watchtowerUrl: "http://watchtower:8080" },
    })),
}));

vi.mock("next-auth", () => ({ getServerSession: mocks.mockGetServerSession }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/config", () => ({ getAppConfig: mocks.mockGetAppConfig }));

import { POST } from "@/app/api/update/route";

describe("POST /api/update", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("未登录 ⇒ 401，不调用 watchtower", async () => {
        mocks.mockGetServerSession.mockResolvedValue(null);
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);

        const res = await POST();
        expect(res.status).toBe(401);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("普通登录用户 ⇒ 403，不调用 watchtower", async () => {
        mocks.mockGetServerSession.mockResolvedValue({
            user: { email: "kid@example.com", role: "user" },
            expires: "2099-01-01T00:00:00.000Z",
        });
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);

        const res = await POST();
        expect(res.status).toBe(403);
        expect((await res.json()).code).toBe("FORBIDDEN");
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("管理员 ⇒ 200，按配置调用 watchtower /v1/update", async () => {
        mocks.mockGetServerSession.mockResolvedValue({
            user: { email: "admin@example.com", role: "admin" },
            expires: "2099-01-01T00:00:00.000Z",
        });
        const fetchMock = vi.fn(async () => new Response("ok", { status: 200 }));
        vi.stubGlobal("fetch", fetchMock);

        const res = await POST();
        expect(res.status).toBe(200);
        expect((await res.json()).triggered).toBe(true);
        expect(fetchMock).toHaveBeenCalledWith(
            "http://watchtower:8080/v1/update",
            expect.objectContaining({
                method: "POST",
                headers: { Authorization: "Bearer wt-token" },
            }),
        );
    });
});
