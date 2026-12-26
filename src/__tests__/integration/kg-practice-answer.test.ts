/**
 * /api/kg/practice/answer 集成测试（T2：练一练作答落库）。
 *
 * 钉住：
 *   1) 鉴权：未登录 401（middleware 不拦 /api/*，路由必须自己查）；
 *   2) 参数校验：非法 JSON / 缺字段 / 类型错 / 空答案 / 超长 → 400，不写库；
 *   3) 题目不存在 → 404，不写库；
 *   4) 服务端判分 + 写 KgAttempt 的字段取值（source='practice'、userId=数据主人、
 *      topicId 取自题目行、sessionId=null、verdict=correct/wrong），且答案只在提交成功后返回；
 *   5) 写库失败 → 500，响应不含答案；
 *   6) 页面护栏：practice/page.tsx 不再 select/透出 answer / explanation。
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const mocks = vi.hoisted(() => ({
    mockPrismaKgQuestion: {
        findUnique: vi.fn(),
    },
    mockPrismaKgAttempt: {
        create: vi.fn(),
    },
    mockResolveDataUser: vi.fn(),
    mockSession: {
        user: {
            id: "session-user-999",
            email: "kid@example.com",
            name: "Kid",
        },
        expires: "2026-12-31",
    },
}));

vi.mock("@/lib/prisma", () => ({
    prisma: {
        kgQuestion: mocks.mockPrismaKgQuestion,
        kgAttempt: mocks.mockPrismaKgAttempt,
    },
}));

vi.mock("next-auth", () => ({
    getServerSession: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
    authOptions: {},
}));

vi.mock("@/lib/data-owner", () => ({
    resolveDataUser: mocks.mockResolveDataUser,
}));

import { POST } from "@/app/api/kg/practice/answer/route";
import { getServerSession } from "next-auth";

const OWNER_ID = "owner-1001";

function post(body: unknown, rawBody?: string) {
    return POST(
        new Request("http://localhost/api/kg/practice/answer", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: rawBody ?? JSON.stringify(body),
        }),
    );
}

const CHOICE_QUESTION = {
    id: "cnm_q_choice_1",
    topicId: "cnm_p147",
    answer: "A",
    explanation: "因为 2+2=4",
    choices: JSON.stringify([
        { key: "A", text: "4" },
        { key: "B", text: "5" },
    ]),
};

const TEXT_QUESTION = {
    id: "cnm_q_text_1",
    topicId: "cnm_p148",
    answer: "12",
    explanation: null,
    choices: null,
};

describe("POST /api/kg/practice/answer", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getServerSession).mockResolvedValue(mocks.mockSession);
        mocks.mockResolveDataUser.mockResolvedValue({ id: OWNER_ID, email: "owner@example.com" });
        mocks.mockPrismaKgQuestion.findUnique.mockResolvedValue(CHOICE_QUESTION);
        mocks.mockPrismaKgAttempt.create.mockResolvedValue({ id: "attempt-1" });
    });

    it("未登录 ⇒ 401，不查题不写库", async () => {
        vi.mocked(getServerSession).mockResolvedValue(null);
        const res = await post({ questionId: CHOICE_QUESTION.id, answer: "A" });
        expect(res.status).toBe(401);
        expect(await res.json()).toMatchObject({ code: "UNAUTHORIZED" });
        expect(mocks.mockPrismaKgQuestion.findUnique).not.toHaveBeenCalled();
        expect(mocks.mockPrismaKgAttempt.create).not.toHaveBeenCalled();
    });

    it("请求体不是合法 JSON / 不是对象 ⇒ 400，不写库", async () => {
        for (const raw of ["{bad", "null", "[]", '"abc"']) {
            const res = await post(null, raw);
            expect(res.status).toBe(400);
            expect((await res.json()).code).toBe("BAD_REQUEST");
        }
        expect(mocks.mockPrismaKgQuestion.findUnique).not.toHaveBeenCalled();
        expect(mocks.mockPrismaKgAttempt.create).not.toHaveBeenCalled();
    });

    it("缺/错字段、空答案、超长 ⇒ 400，不写库", async () => {
        const badBodies: unknown[] = [
            { answer: "A" },
            { questionId: "   ", answer: "A" },
            { questionId: 123, answer: "A" },
            { questionId: "q1" },
            { questionId: "q1", answer: 123 },
            { questionId: "q1", answer: "   " },
            { questionId: "q".repeat(129), answer: "A" },
            { questionId: "q1", answer: "x".repeat(501) },
        ];
        for (const body of badBodies) {
            const res = await post(body);
            expect(res.status).toBe(400);
            expect((await res.json()).code).toBe("BAD_REQUEST");
        }
        expect(mocks.mockPrismaKgQuestion.findUnique).not.toHaveBeenCalled();
        expect(mocks.mockPrismaKgAttempt.create).not.toHaveBeenCalled();
    });

    it("题目不存在 ⇒ 404，不写库", async () => {
        mocks.mockPrismaKgQuestion.findUnique.mockResolvedValue(null);
        const res = await post({ questionId: "missing", answer: "A" });
        expect(res.status).toBe(404);
        expect((await res.json()).code).toBe("NOT_FOUND");
        expect(mocks.mockPrismaKgAttempt.create).not.toHaveBeenCalled();
    });

    it("选择题答对 ⇒ 200，写 source='practice' 流水，提交后才返回答案/解析", async () => {
        const res = await post({ questionId: CHOICE_QUESTION.id, answer: "a", topicId: "evil-topic" });
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body).toEqual({
            feedback: { verdict: "correct", answer: "A", explanation: "因为 2+2=4" },
        });

        expect(mocks.mockPrismaKgQuestion.findUnique).toHaveBeenCalledWith({
            where: { id: CHOICE_QUESTION.id },
            select: { id: true, topicId: true, answer: true, explanation: true, choices: true },
        });
        expect(mocks.mockPrismaKgAttempt.create).toHaveBeenCalledTimes(1);
        expect(mocks.mockPrismaKgAttempt.create).toHaveBeenCalledWith({
            data: {
                sessionId: null,
                userId: OWNER_ID, // resolveDataUser 的数据主人，不是 session.user.id
                topicId: "cnm_p147", // 取自题目行，忽略客户端塞的 topicId
                questionId: "cnm_q_choice_1",
                verdict: "correct",
                source: "practice",
            },
        });
        expect(OWNER_ID).not.toBe(mocks.mockSession.user.id);
    });

    it("选择题答错 ⇒ 200，verdict='wrong'，答案与解析照常返回", async () => {
        const res = await post({ questionId: CHOICE_QUESTION.id, answer: "B" });
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            feedback: { verdict: "wrong", answer: "A", explanation: "因为 2+2=4" },
        });
        expect(mocks.mockPrismaKgAttempt.create).toHaveBeenCalledWith({
            data: {
                sessionId: null,
                userId: OWNER_ID,
                topicId: "cnm_p147",
                questionId: "cnm_q_choice_1",
                verdict: "wrong",
                source: "practice",
            },
        });
    });

    it("文本题：全角数字归一后判对；explanation 为 null 时正常返回", async () => {
        mocks.mockPrismaKgQuestion.findUnique.mockResolvedValue(TEXT_QUESTION);
        const res = await post({ questionId: TEXT_QUESTION.id, answer: " １２ " });
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            feedback: { verdict: "correct", answer: "12", explanation: null },
        });
        expect(mocks.mockPrismaKgAttempt.create).toHaveBeenCalledWith({
            data: {
                sessionId: null,
                userId: OWNER_ID,
                topicId: "cnm_p148",
                questionId: "cnm_q_text_1",
                verdict: "correct",
                source: "practice",
            },
        });
    });

    it("文本题答错 ⇒ verdict='wrong'", async () => {
        mocks.mockPrismaKgQuestion.findUnique.mockResolvedValue(TEXT_QUESTION);
        const res = await post({ questionId: TEXT_QUESTION.id, answer: "13" });
        expect(res.status).toBe(200);
        expect((await res.json()).feedback.verdict).toBe("wrong");
        expect(mocks.mockPrismaKgAttempt.create.mock.calls[0][0].data.verdict).toBe("wrong");
    });

    it("写库失败 ⇒ 500，且响应里不带答案/解析", async () => {
        mocks.mockPrismaKgAttempt.create.mockRejectedValue(new Error("db down"));
        const res = await post({ questionId: CHOICE_QUESTION.id, answer: "A" });
        expect(res.status).toBe(500);
        const body = await res.json();
        expect(body.code).toBe("INTERNAL_ERROR");
        expect(body.feedback).toBeUndefined();
        expect(JSON.stringify(body)).not.toContain("因为 2+2=4");
        expect(JSON.stringify(body)).not.toContain('"answer"');
    });
});

describe("练一练页面护栏：不把答案下发给客户端", () => {
    it("practice/page.tsx 不再出现 answer / explanation 字段（select 与映射都已移除）", () => {
        const src = readFileSync(join(process.cwd(), "src/app/kg/practice/page.tsx"), "utf8");
        expect(src).not.toMatch(/\banswer\s*:/);
        expect(src).not.toMatch(/\bexplanation\s*:/);
    });
});
