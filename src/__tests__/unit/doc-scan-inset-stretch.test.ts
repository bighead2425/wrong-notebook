import { describe, expect, it } from "vitest";
import {
    AUTO_CORNER_INSET,
    PAPER_ASPECT_RATIO,
    insetCorners,
    stretchToPaperSize,
    type Corners,
} from "@/lib/doc-scan";

const RECT: Corners = {
    topLeftCorner: { x: 100, y: 50 },
    topRightCorner: { x: 1900, y: 50 },
    bottomRightCorner: { x: 1900, y: 1250 },
    bottomLeftCorner: { x: 100, y: 1250 },
};

function area(c: Corners): number {
    const pts = [c.topLeftCorner, c.topRightCorner, c.bottomRightCorner, c.bottomLeftCorner];
    let s = 0;
    for (let i = 0; i < 4; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % 4];
        s += a.x * b.y - b.x * a.y;
    }
    return Math.abs(s) / 2;
}

describe("insetCorners（自动四角内缩去杂边）", () => {
    it("默认内缩 0.6%：每个角朝几何中心移动，中心不变，顺序不变", () => {
        expect(AUTO_CORNER_INSET).toBe(0.006);
        const out = insetCorners(RECT);
        const cx = (100 + 1900 + 1900 + 100) / 4;
        const cy = (50 + 50 + 1250 + 1250) / 4;
        // 左上角 x 朝中心移动 0.6%：100 + (100 - 1000) * -0.006 = 105.4；y 同理 53.6
        expect(out.topLeftCorner.x).toBeCloseTo(cx + (100 - cx) * (1 - 0.006), 6);
        expect(out.topLeftCorner.y).toBeCloseTo(cy + (50 - cy) * (1 - 0.006), 6);
        expect(out.topLeftCorner.x).toBeCloseTo(105.4, 6);
        expect(out.topLeftCorner.y).toBeCloseTo(53.6, 6);
        // 中心保持不动
        const outCx = (out.topLeftCorner.x + out.topRightCorner.x + out.bottomRightCorner.x + out.bottomLeftCorner.x) / 4;
        const outCy = (out.topLeftCorner.y + out.topRightCorner.y + out.bottomRightCorner.y + out.bottomLeftCorner.y) / 4;
        expect(outCx).toBeCloseTo(cx, 6);
        expect(outCy).toBeCloseTo(cy, 6);
        // 顺序：左上角仍在左上
        expect(out.topLeftCorner.x).toBeLessThan(out.topRightCorner.x);
        expect(out.topLeftCorner.y).toBeLessThan(out.bottomLeftCorner.y);
        // 面积按 (1-k)^2 缩小
        expect(area(out)).toBeCloseTo(area(RECT) * (1 - 0.006) ** 2, 2);
    });

    it("k=0 原样返回；不修改入参；k 可调", () => {
        const copy = JSON.parse(JSON.stringify(RECT));
        const same = insetCorners(RECT, 0);
        expect(same).toEqual(RECT);
        expect(RECT).toEqual(copy);
        const out = insetCorners(RECT, 0.01);
        expect(out.topLeftCorner.x).toBeCloseTo(1000 + (100 - 1000) * 0.99, 6);
        expect(RECT.topLeftCorner).toEqual({ x: 100, y: 50 }); // 入参未被改
    });
});

describe("stretchToPaperSize（√2:1 拉伸，自动横/竖）", () => {
    it("常量 √2 ≈ 1.4142", () => {
        expect(PAPER_ASPECT_RATIO).toBeCloseTo(Math.SQRT2, 10);
    });

    it("横图：长边（宽）不变，高重算为 宽/√2", () => {
        expect(stretchToPaperSize(1920, 1357)).toEqual({ width: 1920, height: 1358 });
        expect(stretchToPaperSize(1800, 1000)).toEqual({ width: 1800, height: 1273 });
        const wide = stretchToPaperSize(1500, 1400);
        expect(wide).toEqual({ width: 1500, height: 1061 });
        expect(wide.width / wide.height).toBeCloseTo(Math.SQRT2, 2);
        // 接近正方形（1:1）更接近竖版 1/√2，按竖版拉
        expect(stretchToPaperSize(1400, 1400)).toEqual({ width: 990, height: 1400 });
    });

    it("竖图：长边（高）不变，宽重算为 高/√2", () => {
        expect(stretchToPaperSize(1000, 1400)).toEqual({ width: 990, height: 1400 });
        expect(stretchToPaperSize(700, 1200)).toEqual({ width: 849, height: 1200 });
        const out = stretchToPaperSize(900, 1400);
        expect(out).toEqual({ width: 990, height: 1400 });
    });

    it("方向按「最接近 √2 或 1/√2」选择（分界 ≈ 1.0607）：1.05 竖、1.07 横", () => {
        expect(stretchToPaperSize(1050, 1000)).toEqual({ width: 742, height: 1050 }); // 竖版：高 1050 为长边
        expect(stretchToPaperSize(1070, 1000)).toEqual({ width: 1070, height: 757 }); // 横版
    });

    it("极小值/异常值不炸、输出至少 1px", () => {
        expect(stretchToPaperSize(1, 1)).toEqual({ width: 1, height: 1 });
        const out = stretchToPaperSize(2, 100);
        expect(out.width).toBeGreaterThanOrEqual(1);
        expect(out.height).toBe(100);
        const weird = stretchToPaperSize(0, 0);
        expect(weird.width).toBeGreaterThanOrEqual(1);
        expect(weird.height).toBeGreaterThanOrEqual(1);
    });
});
