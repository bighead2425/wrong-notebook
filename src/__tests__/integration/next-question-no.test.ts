/**
 * GET /api/error-items/next-question-no —— 下一题号预览。
 *
 * 【2026-12-26 修】流水号改为「当天已有号的最大流水 +1」，不再用「今日创建条数 +1」：
 * 硬删中间一条（001/003/005 里删 004）后，预览必须是 006 而不是 004；13 位旧号也要计入。
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
    mockPrismaErrorItem: { findMany: vi.fn() },
    mockGetServerSession: vi.fn(),
    mockResolveDataUser: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: { errorItem: mocks.mockPrismaErrorItem } }));
vi.mock("next-auth", () => ({ getServerSession: mocks.mockGetServerSession }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/data-owner", () => ({ resolveDataUser: mocks.mockResolveDataUser }));

import { GET } from "@/app/api/error-items/next-question-no/route";
import { formatDateStamp, formatQuestionNo } from "@/lib/question-no";

function req(subjectKey = "math") {
    return new Request(`http://localhost/api/error-items/next-question-no?subjectKey=${subjectKey}`);
}

describe("GET /api/error-items/next-question-no", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(mocks.mockGetServerSession).mockResolvedValue({
            user: { email: "kid@example.com" },
            expires: "2099-01-01T00:00:00.000Z",
        });
        mocks.mockResolveDataUser.mockResolvedValue({ id: "owner-1", email: "owner@example.com" });
    });

    it("没有当天记录 ⇒ 001", async () => {
        mocks.mockPrismaErrorItem.findMany.mockResolvedValue([]);
        const res = await GET(req());
        expect(res.status).toBe(200);
        const data = await res.json();
        const dateStamp = formatDateStamp(new Date());
        expect(data.serial).toBe(1);
        expect(data.questionNo).toBe(formatQuestionNo("SX", dateStamp, 1));
    });

    it("按当天最大流水 +1：001/003/005 ⇒ 006（硬删 004 后不复用）", async () => {
        const dateStamp = formatDateStamp(new Date());
        mocks.mockPrismaErrorItem.findMany.mockResolvedValue([
            { source: formatQuestionNo("SX", dateStamp, 1), legacySource: null },
            { source: formatQuestionNo("SX", dateStamp, 3), legacySource: null },
            { source: formatQuestionNo("SX", dateStamp, 5), legacySource: null },
        ]);

        const res = await GET(req());
        const data = await res.json();
        expect(data.serial).toBe(6);
        expect(data.questionNo).toBe(formatQuestionNo("SX", dateStamp, 6));
        // 只查当天同前缀的题号（且同时查 source / legacySource）
        expect(mocks.mockPrismaErrorItem.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({
                    userId: "owner-1",
                    OR: expect.arrayContaining([expect.objectContaining({ source: expect.objectContaining({ startsWith: `SX${dateStamp}` }) })]),
                }),
            }),
        );
    });

    it("13 位旧号（legacySource）也计入流水", async () => {
        const dateStamp = formatDateStamp(new Date());
        mocks.mockPrismaErrorItem.findMany.mockResolvedValue([
            { source: null, legacySource: `SX${dateStamp}007` },
        ]);

        const res = await GET(req());
        const data = await res.json();
        expect(data.serial).toBe(8);
    });
});
