/**
 * 取景页「四角对准引导」局部找角测试（真实 OpenCV + 合成取景帧）。
 *
 * 验证：纸角放进引导圆（含靠近圆边）时能找到、误差小；浅色/低对比桌面也能找到（置信降为 low）；
 * 【2026-12-29 新要求】永远给一个框：没有纸 / 纸角不在圆内 → 该角用圆心占位（不返回 none、不回退全屏）；
 * 部分角找到 → 找到的用算出的点、其余用圆心，置信 low。
 */
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { findGuidedCorners } from "@/lib/doc-guide-corners";
import { guideCircleRadius, guideCornerPoints } from "@/lib/doc-live-corners";
import type { Corner, Corners } from "@/lib/doc-scan";

type CvModule = Parameters<typeof findGuidedCorners>[0];

let cvCache: CvModule | null = null;
async function loadCvForTest(): Promise<CvModule> {
    if (cvCache) return cvCache;
    const req = createRequire(import.meta.url);
    let cv: CvModule = req("@techstark/opencv-js");
    if (cv && cv.default) cv = cv.default;
    if (typeof cv === "function") cv = await cv();
    if (cv && typeof cv.then === "function") cv = await cv;
    if (!cv || !cv.Mat) {
        await new Promise<void>((resolve, reject) => {
            const t = setTimeout(() => reject(new Error("OpenCV 初始化超时")), 20000);
            cv.onRuntimeInitialized = () => {
                clearTimeout(t);
                resolve();
            };
        });
    }
    cvCache = cv;
    return cv;
}

const W = 800;
const H = 1422;

function inPoly(x: number, y: number, poly: Corner[]): boolean {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const xi = poly[i].x;
        const yi = poly[i].y;
        const xj = poly[j].x;
        const yj = poly[j].y;
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}

function makeFrame(req: {
    desk?: number;
    paper?: number;
    noise?: number;
    seed?: number;
    offsets?: [number, number][];
    noPaper?: boolean;
    /** 把某个引导角周围整块小窗涂成桌面色（模拟这个角找不到） */
    hideCorner?: number;
}) {
    const { desk = 45, paper = 235, noise = 5, seed = 1, offsets = [[18, 14], [-18, 20], [-20, -12], [16, -20]] as [number, number][], noPaper = false, hideCorner } = req;
    const guide = guideCornerPoints(W, H);
    const P = guide.map((g, i) => ({ x: g.x + offsets[i][0], y: g.y + offsets[i][1] }));
    const data = new Uint8ClampedArray(W * H * 4);
    let s = seed;
    const rnd = () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 4294967296;
    };
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            let v = !noPaper && inPoly(x + 0.5, y + 0.5, P) ? paper : desk;
            v += (rnd() - 0.5) * 2 * noise;
            const i = (y * W + x) * 4;
            data[i] = data[i + 1] = data[i + 2] = Math.max(0, Math.min(255, v));
            data[i + 3] = 255;
        }
    }
    // 纸面印一些文字横线（模拟练习册，检验不会把字线当纸边）
    if (!noPaper) {
        for (let k = 0; k < 10; k++) {
            const yy = 160 + k * 90;
            const xa = 180;
            const xb = 620 - (k % 3) * 60;
            for (let y = yy; y < yy + 8 && y < H; y++) {
                for (let x = xa; x < xb; x++) {
                    const i = (y * W + x) * 4;
                    data[i] = data[i + 1] = data[i + 2] = 30;
                }
            }
        }
    }
    if (hideCorner !== undefined) {
        const g = guideCornerPoints(W, H)[hideCorner];
        const win = Math.round(guideCircleRadius(W, H) * 1.9);
        for (let y = Math.max(0, Math.floor(g.y - win)); y < Math.min(H, Math.ceil(g.y + win)); y++) {
            for (let x = Math.max(0, Math.floor(g.x - win)); x < Math.min(W, Math.ceil(g.x + win)); x++) {
                const i = (y * W + x) * 4;
                data[i] = data[i + 1] = data[i + 2] = desk;
            }
        }
    }
    return { data, P };
}

function cornersOf(c: Corners): Corner[] {
    return [c.topLeftCorner, c.topRightCorner, c.bottomRightCorner, c.bottomLeftCorner];
}

async function run(frameOpts: Parameters<typeof makeFrame>[0]) {
    const cv = await loadCvForTest();
    const { data, P } = makeFrame(frameOpts);
    const mat = cv.matFromImageData({ data, width: W, height: H });
    try {
        const res = findGuidedCorners(cv, mat);
        return { res, P };
    } finally {
        mat.delete();
    }
}

describe("findGuidedCorners —— 四个引导圆里局部找纸角（真实 OpenCV）", () => {
    it("深色桌面、纸角在圆心附近 → 四角都找到（含 0.6% 内缩后误差 ≤7px），高置信 guided", async () => {
        const { res, P } = await run({ desk: 45, paper: 235, noise: 5 });
        expect(res.corners).not.toBeNull();
        expect(res.confidence).toBe("high");
        expect(res.stage).toBe("guided");
        const got = cornersOf(res.corners!);
        for (let i = 0; i < 4; i++) {
            expect(Math.hypot(got[i].x - P[i].x, got[i].y - P[i].y)).toBeLessThanOrEqual(7);
        }
    });

    it("纸角靠近圆边（离圆心约 35px / 半径 40px）仍能找到", async () => {
        const { res, P } = await run({
            desk: 45, paper: 235, noise: 6,
            offsets: [[28, 22], [-28, 24], [-26, -26], [24, 28]],
        });
        expect(res.corners).not.toBeNull();
        const got = cornersOf(res.corners!);
        for (let i = 0; i < 4; i++) {
            expect(Math.hypot(got[i].x - P[i].x, got[i].y - P[i].y)).toBeLessThanOrEqual(8);
        }
    });

    it("浅色桌面（灰度差 35）→ 能找到但置信降为 low（琥珀）", async () => {
        const { res, P } = await run({ desk: 200, paper: 235, noise: 5 });
        expect(res.corners).not.toBeNull();
        expect(res.confidence).toBe("low");
        const got = cornersOf(res.corners!);
        for (let i = 0; i < 4; i++) {
            expect(Math.hypot(got[i].x - P[i].x, got[i].y - P[i].y)).toBeLessThanOrEqual(8);
        }
    });

    it("低对比（灰度差 20）也能找到", async () => {
        const { res, P } = await run({ desk: 215, paper: 235, noise: 4 });
        expect(res.corners).not.toBeNull();
        expect(res.confidence).toBe("low");
        const got = cornersOf(res.corners!);
        for (let i = 0; i < 4; i++) {
            expect(Math.hypot(got[i].x - P[i].x, got[i].y - P[i].y)).toBeLessThanOrEqual(7);
        }
    });

    it("画面里没有纸（只有桌面 + 噪声）→ 四个角用圆心占位，仍给出框，低置信 guided-fallback", async () => {
        const { res } = await run({ desk: 45, paper: 45, noise: 8, noPaper: true });
        expect(res.corners).not.toBeNull();
        expect(res.confidence).toBe("low");
        expect(res.stage).toBe("guided-fallback");
        expect(res.foundCount).toBe(0);
        const guide = guideCornerPoints(W, H);
        const got = cornersOf(res.corners!);
        for (let i = 0; i < 4; i++) {
            // 允许 0.6% 内缩带来的几像素偏移
            expect(Math.hypot(got[i].x - guide[i].x, got[i].y - guide[i].y)).toBeLessThanOrEqual(8);
        }
    });

    it("纸角不在圆内（偏移约 78px > 半径）→ 该角仍用圆心占位，不返回 none", async () => {
        const { res } = await run({
            desk: 45, paper: 235, noise: 5,
            offsets: [[55, 55], [-55, 55], [-55, -55], [55, -55]],
        });
        expect(res.corners).not.toBeNull();
        expect(res.confidence).toBe("low");
        expect(res.foundCount).toBe(0);
        const guide = guideCornerPoints(W, H);
        const got = cornersOf(res.corners!);
        for (let i = 0; i < 4; i++) {
            expect(Math.hypot(got[i].x - guide[i].x, got[i].y - guide[i].y)).toBeLessThanOrEqual(8);
        }
    });

    it("只有三个角能找到（左上角区域被抹掉）→ 找到的用算出点、缺的用圆心，低置信 guided-partial", async () => {
        const { res, P } = await run({
            desk: 45, paper: 235, noise: 5,
            offsets: [[18, 14], [-18, 20], [-20, -12], [16, -20]],
            hideCorner: 0,
        });
        expect(res.corners).not.toBeNull();
        expect(res.confidence).toBe("low");
        expect(res.stage).toBe("guided-partial");
        expect(res.foundCount).toBe(3);
        expect(res.found).toEqual([false, true, true, true]);
        const guide = guideCornerPoints(W, H);
        const got = cornersOf(res.corners!);
        // 左上角 = 圆心（含内缩偏移）
        expect(Math.hypot(got[0].x - guide[0].x, got[0].y - guide[0].y)).toBeLessThanOrEqual(8);
        // 其余三角仍是找到的纸角
        for (let i = 1; i < 4; i++) {
            expect(Math.hypot(got[i].x - P[i].x, got[i].y - P[i].y)).toBeLessThanOrEqual(8);
        }
    });
});
