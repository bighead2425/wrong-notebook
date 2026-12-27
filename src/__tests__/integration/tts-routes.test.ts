/**
 * /api/tts、/api/tts/batch、/api/tts/[id] 路由测试（语音缓存用 mock）。
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
    mockGetSpeechInfo: vi.fn(),
    mockSynthesizeSpeech: vi.fn(),
    mockReadSpeech: vi.fn(),
    mockGetServerSession: vi.fn(),
}));

vi.mock("@/lib/tts/speech-cache", () => ({
    getSpeechInfo: mocks.mockGetSpeechInfo,
    synthesizeSpeech: mocks.mockSynthesizeSpeech,
    readSpeech: mocks.mockReadSpeech,
}));
vi.mock("next-auth", () => ({ getServerSession: mocks.mockGetServerSession }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));

import { GET as getInfo } from "@/app/api/tts/route";
import { POST as postBatch } from "@/app/api/tts/batch/route";
import { GET as getAudio } from "@/app/api/tts/[id]/route";
import { TtsError } from "@/lib/tts/providers";

function batchReq(body: unknown) {
    return new Request("http://localhost/api/tts/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: typeof body === "string" ? body : JSON.stringify(body),
    });
}

describe("GET /api/tts", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.mockGetServerSession.mockResolvedValue({ user: { email: "kid@example.com" }, expires: "2099-01-01" });
    });

    it("未登录 → 401", async () => {
        mocks.mockGetServerSession.mockResolvedValue(null);
        expect((await getInfo()).status).toBe(401);
    });

    it("已登录 → 返回 { mode, provider }（不含密钥）", async () => {
        mocks.mockGetSpeechInfo.mockReturnValue({ mode: "cloud", provider: "mimo" });
        const res = await getInfo();
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ mode: "cloud", provider: "mimo" });
    });
});

describe("POST /api/tts/batch", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.mockGetServerSession.mockResolvedValue({ user: { email: "kid@example.com" }, expires: "2099-01-01" });
        mocks.mockSynthesizeSpeech.mockResolvedValue({ id: "a".repeat(64), version: 123 });
    });

    it("未登录 401；非法 JSON / 缺 texts / 空数组 / 超长 400；均不调用合成", async () => {
        mocks.mockGetServerSession.mockResolvedValueOnce(null);
        expect((await postBatch(batchReq({ texts: ["你好"] }))).status).toBe(401);

        expect((await postBatch(batchReq("not json"))).status).toBe(400);
        expect((await postBatch(batchReq({}))).status).toBe(400);
        expect((await postBatch(batchReq({ texts: [] }))).status).toBe(400);
        expect((await postBatch(batchReq({ texts: Array.from({ length: 21 }, () => "句") }))).status).toBe(400);
        expect((await postBatch(batchReq({ texts: ["长".repeat(301)] }))).status).toBe(400);
        expect(mocks.mockSynthesizeSpeech).not.toHaveBeenCalled();
    });

    it("成功：逐段合成并按顺序返回 { items: [{id, version}] }", async () => {
        mocks.mockSynthesizeSpeech
            .mockResolvedValueOnce({ id: "1".repeat(64), version: 11 })
            .mockResolvedValueOnce({ id: "2".repeat(64), version: 22 });
        const res = await postBatch(batchReq({ texts: [" 第一步 ", "第二步"], regenerate: true }));
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            items: [{ id: "1".repeat(64), version: 11 }, { id: "2".repeat(64), version: 22 }],
        });
        expect(mocks.mockSynthesizeSpeech).toHaveBeenNthCalledWith(1, "第一步", { regenerate: true });
        expect(mocks.mockSynthesizeSpeech).toHaveBeenNthCalledWith(2, "第二步", { regenerate: true });
    });

    it("云端语音未配置（合成返回 null）→ 400 提示去设置；服务商报错 → 500 带说明", async () => {
        mocks.mockSynthesizeSpeech.mockResolvedValueOnce(null);
        const r1 = await postBatch(batchReq({ texts: ["你好"] }));
        expect(r1.status).toBe(400);
        expect((await r1.json()).message).toContain("未配置云端语音");

        mocks.mockSynthesizeSpeech.mockRejectedValueOnce(new TtsError("TTS_PROVIDER_ERROR", "HTTP 401: bad key"));
        const r2 = await postBatch(batchReq({ texts: ["你好"] }));
        expect(r2.status).toBe(500);
        expect((await r2.json()).message).toBe("HTTP 401: bad key");
    });
});

describe("GET /api/tts/[id]", () => {
    const validId = "a".repeat(64);
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.mockGetServerSession.mockResolvedValue({ user: { email: "kid@example.com" }, expires: "2099-01-01" });
    });

    it("支持 HTTP Range（手机 <audio> 需要）：bytes=0-1 → 206 分段；越界 → 416", async () => {
        const bytes = Buffer.from("RIFF0123456789WAVEfmt ");
        mocks.mockReadSpeech.mockResolvedValue({ buffer: bytes, contentType: "audio/wav" });

        const r206 = await getAudio(new Request("http://localhost", { headers: { Range: "bytes=0-3" } }), { params: Promise.resolve({ id: validId }) });
        expect(r206.status).toBe(206);
        expect(r206.headers.get("content-range")).toBe(`bytes 0-3/${bytes.length}`);
        expect(r206.headers.get("accept-ranges")).toBe("bytes");
        expect(Buffer.from(await r206.arrayBuffer()).toString()).toBe("RIFF");

        const openEnded = await getAudio(new Request("http://localhost", { headers: { Range: `bytes=${bytes.length - 4}-` } }), { params: Promise.resolve({ id: validId }) });
        expect(openEnded.status).toBe(206);
        expect(openEnded.headers.get("content-range")).toBe(`bytes ${bytes.length - 4}-${bytes.length - 1}/${bytes.length}`);

        const r416 = await getAudio(new Request("http://localhost", { headers: { Range: `bytes=${bytes.length + 10}-` } }), { params: Promise.resolve({ id: validId }) });
        expect(r416.status).toBe(416);
        expect(r416.headers.get("content-range")).toBe(`bytes */${bytes.length}`);

        const rBad = await getAudio(new Request("http://localhost", { headers: { Range: "items=0-1" } }), { params: Promise.resolve({ id: validId }) });
        expect(rBad.status).toBe(416);
    });

    it("未登录 401；编号无效/缓存不存在 404；成功返回音频字节与缓存头", async () => {
        mocks.mockGetServerSession.mockResolvedValueOnce(null);
        expect((await getAudio(new Request("http://localhost"), { params: Promise.resolve({ id: "bad" }) })).status).toBe(401);

        mocks.mockReadSpeech.mockResolvedValueOnce(null);
        expect((await getAudio(new Request("http://localhost"), { params: Promise.resolve({ id: "bad" }) })).status).toBe(404);

        const bytes = Buffer.from("RIFF----WAVEfmt ");
        mocks.mockReadSpeech.mockResolvedValueOnce({ buffer: bytes, contentType: "audio/wav" });
        const res = await getAudio(new Request("http://localhost"), { params: Promise.resolve({ id: validId }) });
        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toBe("audio/wav");
        expect(res.headers.get("cache-control")).toContain("immutable");
        expect(Buffer.from(await res.arrayBuffer()).equals(bytes)).toBe(true);
        expect(mocks.mockReadSpeech).toHaveBeenCalledWith(validId);
    });
});
