import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * 【2026-11-22】共享数据的总闸：resolveDataUser
 *
 * 这个函数决定"这次请求能看见谁的数据"，是全项目 60 多个接口的公共入口。
 * 它错了不会报错，只会让某个账号"看不见题"或"看见别人的题"——所以必须有测试钉住。
 */
const mocks = vi.hoisted(() => ({
    findUnique: vi.fn(),
    config: { dataOwnerEmail: undefined as string | undefined },
}));

vi.mock("@/lib/prisma", () => ({
    prisma: { user: { findUnique: mocks.findUnique } },
}));

vi.mock("@/lib/config", () => ({
    getAppConfig: () => mocks.config,
}));

vi.mock("@/lib/logger", () => ({
    createLogger: () => ({ warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}));

import { resolveDataUser } from "@/lib/data-owner";

const OWNER = {
    id: "owner-id",
    email: "victor@2010",
    name: "victor",
    role: "admin",
    educationStage: "primary",
    enrollmentYear: null,
    gradeTerm: "五年级上",
};

describe("resolveDataUser（共享数据总闸）", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.config.dataOwnerEmail = undefined;
        mocks.findUnique.mockResolvedValue(OWNER);
    });

    it("配置了数据主人 ⇒ 一律按主人取（不管谁登录）", async () => {
        mocks.config.dataOwnerEmail = "victor@2010";
        const u = await resolveDataUser({ user: { email: "peanut@2015" } });
        expect(mocks.findUnique).toHaveBeenCalledWith(
            expect.objectContaining({ where: { email: "victor@2010" } }),
        );
        expect(u?.id).toBe("owner-id");
    });

    it("没配置主人 ⇒ 退回登录人（与改造前行为一致）", async () => {
        const u = await resolveDataUser({ user: { email: "peanut@2015" } });
        expect(mocks.findUnique).toHaveBeenCalledWith(
            expect.objectContaining({ where: { email: "peanut@2015" } }),
        );
        expect(u?.id).toBe("owner-id");
    });

    it("查不到档案（数据库抖动/替身缺失）⇒ 退回会话身份，不把整站打成 500", async () => {
        mocks.findUnique.mockRejectedValue(new Error("db down"));
        const u = await resolveDataUser({ user: { id: "session-id", email: "peanut@2015" } });
        expect(u?.id).toBe("session-id");
    });

    it("既没有主人也没有登录人 ⇒ null", async () => {
        const u = await resolveDataUser(null);
        expect(u).toBeNull();
    });
});
