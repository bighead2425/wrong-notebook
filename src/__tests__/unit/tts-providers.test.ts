import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MIMO_DEFAULT_STYLE } from "@/lib/tts/constants";
import {
    TtsError,
    detectAudioContentType,
    resolveTtsEndpoint,
    resolveTtsSettings,
    synthesizeWithProvider,
} from "@/lib/tts/providers";

const WAV_BYTES = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WAVEfmt "), Buffer.alloc(16)]);
const B64 = WAV_BYTES.toString("base64");

describe("resolveTtsSettings / endpoint", () => {
    it("未选云端模式、缺 Key 时返回 null（前端会退回浏览器语音）", () => {
        expect(resolveTtsSettings(undefined)).toBeNull();
        expect(resolveTtsSettings({ mode: "browser", apiKey: "k", provider: "mimo" })).toBeNull();
        expect(resolveTtsSettings({ mode: "cloud", provider: "mimo" })).toBeNull();
        expect(resolveTtsSettings({ mode: "cloud", provider: "mimo", apiKey: "   " })).toBeNull();
    });

    it("MiMo 默认值：chat/completions 地址、mimo-v2.5-tts、mimo_default、默认讲题语气", () => {
        const s = resolveTtsSettings({ mode: "cloud", provider: "mimo", apiKey: "mimo-key" });
        expect(s).toEqual({
            provider: "mimo",
            endpoint: "https://api.xiaomimimo.com/v1/chat/completions",
            apiKey: "mimo-key",
            model: "mimo-v2.5-tts",
            voice: "mimo_default",
            style: MIMO_DEFAULT_STYLE,
        });
    });

    it("OpenAI 兼容默认值；自定义 baseUrl / endpoint / model / voice / style 生效", () => {
        expect(resolveTtsSettings({ mode: "cloud", provider: "openai", apiKey: "k" })).toMatchObject({
            endpoint: "https://api.openai.com/v1/audio/speech",
            model: "gpt-4o-mini-tts",
            voice: "alloy",
            style: "",
        });
        const glm = resolveTtsSettings({
            mode: "cloud",
            provider: "openai",
            apiKey: "zhipu-key",
            baseUrl: "https://open.bigmodel.cn/api/paas/v4/",
            model: "glm-tts",
            voice: "xiaochen",
        });
        expect(glm).toMatchObject({
            endpoint: "https://open.bigmodel.cn/api/paas/v4/audio/speech",
            model: "glm-tts",
            voice: "xiaochen",
            style: "",
        });
        expect(resolveTtsEndpoint({ endpoint: "https://tts.example.com/custom" }, "mimo")).toBe("https://tts.example.com/custom");
    });

    it("detectAudioContentType：WAV / MP3 / 响应头兜底", () => {
        expect(detectAudioContentType(WAV_BYTES)).toBe("audio/wav");
        expect(detectAudioContentType(Buffer.from([0x49, 0x44, 0x33, 0x04]), "application/octet-stream")).toBe("audio/mpeg");
        expect(detectAudioContentType(Buffer.from([0xff, 0xfb, 0x90, 0x00]))).toBe("audio/mpeg");
        expect(detectAudioContentType(Buffer.from([1, 2, 3]), "audio/mpeg; charset=binary")).toBe("audio/mpeg");
        expect(detectAudioContentType(Buffer.from([1, 2, 3]))).toBe("audio/wav");
    });
});

describe("synthesizeWithProvider · MiMo（chat/completions + message.audio.data）", () => {
    let fetchMock: ReturnType<typeof vi.fn>;
    beforeEach(() => {
        fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    const settings = resolveTtsSettings({ mode: "cloud", provider: "mimo", apiKey: "mimo-key", voice: "茉莉", style: "温柔一点" })!;

    it("请求：api-key 头、assistant 放朗读文本、user 放风格、audio.format=wav + voice；解析 base64 音频", async () => {
        fetchMock.mockResolvedValue(new Response(JSON.stringify({
            choices: [{ message: { audio: { data: B64 } } }],
        }), { status: 200, headers: { "content-type": "application/json" } }));

        const result = await synthesizeWithProvider("三角形的面积是十二平方厘米。", settings);
        expect(result.contentType).toBe("audio/wav");
        expect(result.audio.equals(WAV_BYTES)).toBe(true);

        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe("https://api.xiaomimimo.com/v1/chat/completions");
        expect(init.method).toBe("POST");
        expect(init.headers["api-key"]).toBe("mimo-key");
        const body = JSON.parse(init.body as string);
        expect(body.model).toBe("mimo-v2.5-tts");
        expect(body.messages).toEqual([
            { role: "user", content: "温柔一点" },
            { role: "assistant", content: "三角形的面积是十二平方厘米。" },
        ]);
        expect(body.audio).toEqual({ format: "wav", voice: "茉莉" });
    });

    it("voicedesign 模型：audio 不带 voice，user 消息放音色描述", async () => {
        const design = resolveTtsSettings({
            mode: "cloud", provider: "mimo", apiKey: "k", model: "mimo-v2.5-tts-voicedesign", voice: "ignored", style: "年轻女老师的声音",
        })!;
        fetchMock.mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { audio: { data: B64 } } }] }), { status: 200 }));
        await synthesizeWithProvider("你好", design);
        const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
        expect(body.audio).toEqual({ format: "wav" });
        expect(body.messages[0]).toEqual({ role: "user", content: "年轻女老师的声音" });
    });

    it("没有音频 / HTTP 报错 → TtsError（带服务商说明）", async () => {
        fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: {} }] }), { status: 200 }));
        await expect(synthesizeWithProvider("你好", settings)).rejects.toBeInstanceOf(TtsError);

        fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: "invalid_api_key", message: "bad key" } }), { status: 401 }));
        await expect(synthesizeWithProvider("你好", settings)).rejects.toThrow(/HTTP 401.*bad key/);
    });
});

describe("synthesizeWithProvider · OpenAI 兼容 /audio/speech（GLM-TTS 等）", () => {
    let fetchMock: ReturnType<typeof vi.fn>;
    beforeEach(() => {
        fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("智谱 GLM-TTS 配置：请求 /audio/speech、Bearer Key、response_format=wav；返回二进制音频", async () => {
        const glm = resolveTtsSettings({
            mode: "cloud", provider: "openai", apiKey: "zhipu-key",
            baseUrl: "https://open.bigmodel.cn/api/paas/v4", model: "glm-tts", voice: "xiaochen",
        })!;
        fetchMock.mockResolvedValue(new Response(new Uint8Array(WAV_BYTES), { status: 200, headers: { "content-type": "audio/wav" } }));
        const result = await synthesizeWithProvider("第一步", glm);
        expect(result.contentType).toBe("audio/wav");
        expect(result.audio.equals(WAV_BYTES)).toBe(true);
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe("https://open.bigmodel.cn/api/paas/v4/audio/speech");
        expect(init.headers.Authorization).toBe("Bearer zhipu-key");
        const body = JSON.parse(init.body as string);
        expect(body).toEqual({ model: "glm-tts", input: "第一步", voice: "xiaochen", response_format: "wav" });
    });

    it("有风格描述时给 gpt-4o-mini-tts 发 instructions；tts-1 不发", async () => {
        fetchMock.mockImplementation(() => Promise.resolve(new Response(new Uint8Array(WAV_BYTES), { status: 200, headers: { "content-type": "audio/wav" } })));
        const mini = resolveTtsSettings({ mode: "cloud", provider: "openai", apiKey: "k", model: "gpt-4o-mini-tts", style: "亲切" })!;
        await synthesizeWithProvider("你好", mini);
        expect(JSON.parse(fetchMock.mock.calls[0][1].body as string).instructions).toBe("亲切");
        const old = resolveTtsSettings({ mode: "cloud", provider: "openai", apiKey: "k", model: "tts-1", style: "亲切" })!;
        await synthesizeWithProvider("你好", old);
        expect(JSON.parse(fetchMock.mock.calls[1][1].body as string).instructions).toBeUndefined();
    });

    it("服务商返回 JSON 报错 → TtsError", async () => {
        const cfg = resolveTtsSettings({ mode: "cloud", provider: "openai", apiKey: "k" })!;
        fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "insufficient balance" } }), { status: 402, headers: { "content-type": "application/json" } }));
        await expect(synthesizeWithProvider("你好", cfg)).rejects.toThrow(/HTTP 402.*insufficient balance/);
    });
});
