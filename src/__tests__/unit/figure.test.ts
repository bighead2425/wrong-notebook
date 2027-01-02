// @vitest-environment node
/**
 * 题图整理纯函数单测（【2027-01-02】）：
 * data URL 校验/上限、来源与对齐归一化、徽标文案、取图优先级（字段 > 橙框 > 无图）。
 */
import { describe, expect, it } from "vitest";
import {
    FIGURE_IMAGE_MAX_CHARS,
    figureAlignToFlex,
    figureSourceBadge,
    isValidFigureImageDataUrl,
    normalizeFigureAlign,
    normalizeFigureImageSource,
    resolveFigureKind,
} from "@/lib/figure";

const PNG = `data:image/png;base64,${"A".repeat(64)}`;
const JPEG = `data:image/jpeg;base64,${"A".repeat(64)}`;

describe("题图校验与归一化", () => {
    it("合法 data URL：png/jpeg/webp 且不超过长度上限", () => {
        expect(isValidFigureImageDataUrl(PNG)).toBe(true);
        expect(isValidFigureImageDataUrl(JPEG)).toBe(true);
        expect(isValidFigureImageDataUrl(`data:image/webp;base64,${"A".repeat(64)}`)).toBe(true);
    });

    it("拒绝非 data URL / 非白名单格式 / 超长 / 空值", () => {
        expect(isValidFigureImageDataUrl(null)).toBe(false);
        expect(isValidFigureImageDataUrl("https://example.com/a.png")).toBe(false);
        expect(isValidFigureImageDataUrl("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=")).toBe(false);
        expect(isValidFigureImageDataUrl("data:image/png;base64,not base64!!")).toBe(false);
        expect(isValidFigureImageDataUrl(PNG.slice(0, 20))).toBe(false);
        const huge = `data:image/png;base64,${"A".repeat(FIGURE_IMAGE_MAX_CHARS)}`;
        expect(huge.length).toBeGreaterThan(FIGURE_IMAGE_MAX_CHARS);
        expect(isValidFigureImageDataUrl(huge)).toBe(false);
    });

    it("来源与对齐归一化：非法值回退（对齐 = left）", () => {
        expect(normalizeFigureImageSource("ai")).toBe("ai");
        expect(normalizeFigureImageSource("erase")).toBe("erase");
        expect(normalizeFigureImageSource("upload")).toBe("upload");
        expect(normalizeFigureImageSource("other")).toBeNull();
        expect(normalizeFigureAlign(null)).toBe("left");
        expect(normalizeFigureAlign("center")).toBe("center");
        expect(normalizeFigureAlign("right")).toBe("right");
        expect(normalizeFigureAlign("weird")).toBe("left");
        expect(figureAlignToFlex(null)).toBe("flex-start");
        expect(figureAlignToFlex("center")).toBe("center");
        expect(figureAlignToFlex("right")).toBe("flex-end");
    });

    it("来源徽标：没有字段图时显示坐标裁图；有图时看来源", () => {
        expect(figureSourceBadge("ai", false, "zh")).toBe("坐标裁图");
        expect(figureSourceBadge("ai", true, "zh")).toBe("AI 去手写");
        expect(figureSourceBadge("erase", true, "zh")).toBe("手动擦除整理");
        expect(figureSourceBadge("upload", true, "en")).toBe("Uploaded");
        expect(figureSourceBadge(null, true, "zh")).toBe("整理图");
    });
});

describe("取图优先级（resolveFigureKind）", () => {
    const cropWithFigure = JSON.stringify({ base: { w: 100, h: 100 }, boxes: [{ kind: "figure", x: 1, y: 2, w: 10, h: 20 }] });
    const cropWithoutFigure = JSON.stringify({ base: { w: 100, h: 100 }, boxes: [{ kind: "question", x: 1, y: 2, w: 10, h: 20 }] });

    it("字段整理图合法 ⇒ field（即使没有橙框）", () => {
        expect(resolveFigureKind({ figureImage: PNG, cropRegions: null })).toBe("field");
        expect(resolveFigureKind({ figureImage: PNG, cropRegions: cropWithFigure })).toBe("field");
    });

    it("没有合法字段图但有橙框 ⇒ crop；都没有/坏坐标 ⇒ none", () => {
        expect(resolveFigureKind({ figureImage: null, cropRegions: cropWithFigure })).toBe("crop");
        expect(resolveFigureKind({ figureImage: "bad", cropRegions: cropWithFigure })).toBe("crop");
        expect(resolveFigureKind({ figureImage: null, cropRegions: cropWithoutFigure })).toBe("none");
        expect(resolveFigureKind({ figureImage: null, cropRegions: "{bad json" })).toBe("none");
        expect(resolveFigureKind({})).toBe("none");
    });
});
