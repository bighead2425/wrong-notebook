/**
 * 动画生成后顺手预热语音（prewarmSpeechForSvg）：按讲解稿去重逐段调用 synthesizeSpeech，
 * 失败不抛出，未配置云端或没有讲解稿时跳过。
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
    mockGetSpeechInfo: vi.fn(),
    mockSynthesizeSpeech: vi.fn(),
}));

vi.mock("@/lib/tts/speech-cache", () => ({
    getSpeechInfo: mocks.mockGetSpeechInfo,
    synthesizeSpeech: mocks.mockSynthesizeSpeech,
}));

import { prewarmSpeechForSvg } from "@/lib/tts/prewarm";
import { embedNarration } from "@/lib/svg-animation";

const BASE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500"><rect width="10" height="10" fill="#fff"/></svg>';
const SVG = embedNarration(BASE_SVG, [
    { begin: 0, text: "第一步" },
    { begin: 5, text: "第二步" },
    { begin: 9, text: "第一步" },
]);

describe("prewarmSpeechForSvg", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.mockGetSpeechInfo.mockReturnValue({ mode: "cloud", provider: "mimo" });
        mocks.mockSynthesizeSpeech.mockImplementation(async (text: string) => ({ id: String(text.length).padStart(64, "a"), version: 7 }));
    });

    it("云端模式：按讲解稿顺序去重合成，返回 { text, id, version } 列表", async () => {
        const r = await prewarmSpeechForSvg(SVG);
        expect(mocks.mockSynthesizeSpeech.mock.calls.map((c) => c[0])).toEqual(["第一步", "第二步"]);
        expect(r).toMatchObject({ attempted: 2, ready: 2, failed: 0 });
        expect(r.items).toEqual([
            { text: "第一步", id: "3".padStart(64, "a"), version: 7 },
            { text: "第二步", id: "3".padStart(64, "a"), version: 7 },
        ]);
    });

    it("未配置云端 / 没有讲解稿：跳过，不调用合成", async () => {
        mocks.mockGetSpeechInfo.mockReturnValue({ mode: "browser", provider: null });
        expect(await prewarmSpeechForSvg(SVG)).toMatchObject({ attempted: 0, items: [], skipped: "no-cloud" });
        expect(mocks.mockSynthesizeSpeech).not.toHaveBeenCalled();

        mocks.mockGetSpeechInfo.mockReturnValue({ mode: "cloud", provider: "mimo" });
        expect(await prewarmSpeechForSvg(BASE_SVG)).toMatchObject({ skipped: "no-narration", items: [] });
    });

    it("某一段失败：继续其余段，failed 计数，不抛出", async () => {
        mocks.mockSynthesizeSpeech
            .mockResolvedValueOnce({ id: "1".repeat(64), version: 1 })
            .mockRejectedValueOnce(new Error("provider 500"));
        const r = await prewarmSpeechForSvg(SVG);
        expect(r).toMatchObject({ attempted: 2, ready: 1, failed: 1 });
        expect(r.items).toEqual([{ text: "第一步", id: "1".repeat(64), version: 1 }]);
    });
});
