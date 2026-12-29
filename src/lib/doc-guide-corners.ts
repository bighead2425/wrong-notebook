/**
 * 取景页「四角对准引导」—— 在每个引导圆里**局部**找纸张顶点（纯逻辑 + OpenCV，不碰 DOM）。
 *
 * 背景（2026-12-29 空空）：
 *   取景页本来就有 √2 参考框的四个直角基准线。空空的想法：在四个尖角处各画一个半透明圆，
 *   用户拍的时候有意识把纸的四个角放进四个圆里，软件就只在各自的圆附近找顶点 ——
 *   用户不用来回变换姿势，软件也不用满全屏找角。
 *
 * 为什么以前说"不现实"：全屏找角走的是**轮廓法**（Canny → 轮廓 → 近似四边形），
 *   要求整张纸的四条边连成**一条闭合轮廓**；把画布裁成四个小圈，轮廓在圈里根本闭不上。
 *   ⇒ 正确做法不是把老算法裁小，而是**换算法**：每个圆里各找两条纸边（一条近横、一条近竖）的直线，
 *   求交点作为纸角。
 *
 * 每个圆的做法（四角独立，共约 2~4ms / 帧，实测 Node WASM）：
 *   1. 以圆心为中心开小窗（约 1.9 倍半径），灰度 → 高斯 → 低阈值 Canny → HoughLinesP 抽线段；
 *      （先严后松共三档参数，前一档认不出再放宽）
 *   2. 线段按角度分「近横 / 近竖」两组，两两求交点，要求交点在圆内（≤半径）；
 *   3. 用**亮度证据**确认「纸在圈内」：
 *      · 沿每条边取内外两侧亮度差（纸侧应明显比外侧亮）—— 排除纸面上的文字横线/表格线；
 *      · 空空提的**象限特征**：左上圆内「右下 1/4」应是纸，左下圆「右上」是纸……
 *        即朝向画面中心的那一象限亮、背向中心的象限暗；这一项与两张边线的亮度差一并参与筛选；
 *   4. 四角按圆顺序归类（找到的用算出点、没找到的用圆心占位），再做与 `findPaperCorners`
 *      相同的 0.6% 自动内缩。
 *
 * 【2026-12-29 空空新要求：永远给一个框，绝不"没有结果"】
 *   - 不再要求四个角全部找到：**哪个圆算出角就用算出的，没算出来的角就以圆心占位**；
 *     四个结果的组合总会是一个框 —— 用户能看见、能判断准不准；拍完还能在审核页微调四角。
 *   - 也不再返回 null 让上层回退全屏找角：引导模式下"没有兜底"（上层不回退全屏），
 *     结果只可能是"有框"（全部找到=准，部分/全没找到=圆心占位、置信标低）。
 */

import {
    findPaperCorners,
    insetCorners,
    type Corner,
    type CornerConfidence,
    type Corners,
} from "./doc-scan";
import {
    guideCircleRadius,
    guideCornerPoints,
} from "./doc-live-corners";

type CvModule = Parameters<typeof findPaperCorners>[0];
type CvMat = Parameters<typeof findPaperCorners>[1];

export interface GuidedCornerOptions {
    /** 引导圆半径（检测画布像素）；缺省用 guideCircleRadius(短边 6.5%) */
    radius?: number;
    /** 单条边/象限的最小亮度差（灰度级）：低于它认为"不是纸边" */
    minContrast?: number;
    /** 置信度分界：四个角都找到且最小亮度差 ≥ 它 → high（青色），否则 low（琥珀） */
    highContrast?: number;
}

export interface GuidedCornerResult {
    /** 永远给四角（只要图像尺寸有效）：找到的用找到的点，没找到的用圆心占位 */
    corners: Corners | null;
    confidence: CornerConfidence;
    stage: "guided" | "guided-partial" | "guided-fallback" | "none";
    /** 每个角是否真的在圆里找到了（false = 圆心占位） */
    found: boolean[];
    foundCount: number;
}

const NO_IMAGE: GuidedCornerResult = {
    corners: null,
    confidence: "none",
    stage: "none",
    found: [false, false, false, false],
    foundCount: 0,
};

const TOL_DEG = 42;
/** 由严到松三档 Hough 参数：threshold、minLineLength(占窗宽比例)、maxLineGap */
const HOUGH_PASSES = [
    { threshold: 12, minLenRatio: 0.15, maxGap: 8 },
    { threshold: 8, minLenRatio: 0.1, maxGap: 12 },
    { threshold: 6, minLenRatio: 0.07, maxGap: 16 },
] as const;

interface Seg {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    len: number;
}

export function findGuidedCorners(
    cv: CvModule,
    srcMat: CvMat,
    opts: GuidedCornerOptions = {},
): GuidedCornerResult {
    const w = srcMat?.cols ?? 0;
    const h = srcMat?.rows ?? 0;
    if (!(w > 24 && h > 24)) return NO_IMAGE;

    const guide = guideCornerPoints(w, h);
    const center = { x: w / 2, y: h / 2 };
    const radius = opts.radius ?? guideCircleRadius(w, h);
    const minContrast = opts.minContrast ?? 8;
    const highContrast = opts.highContrast ?? 50;
    const win = Math.round(radius * 1.9);

    // 默认四角 = 圆心（未找到时的占位）；算到哪个换哪个
    const rawPoints: Corner[] = guide.map((g) => ({ x: g.x, y: g.y }));
    const foundFlags: boolean[] = [false, false, false, false];
    let lowestContrast = Infinity;

    const gray = new cv.Mat();
    try {
        cv.cvtColor(srcMat, gray, cv.COLOR_RGBA2GRAY);
        const gd = gray.data as Uint8Array;

        /** 沿线段法向采内外亮度差：朝画面中心一侧（纸）减背向一侧（桌面） */
        const lineContrast = (seg: Seg, p: Corner): number => {
            const dx = seg.x2 - seg.x1;
            const dy = seg.y2 - seg.y1;
            const len = Math.hypot(dx, dy) || 1;
            let nx = -dy / len;
            let ny = dx / len;
            if ((center.x - p.x) * nx + (center.y - p.y) * ny < 0) {
                nx = -nx;
                ny = -ny;
            }
            let sumIn = 0;
            let sumOut = 0;
            let nIn = 0;
            let nOut = 0;
            for (let t = 0.2; t <= 0.8; t += 0.1) {
                const px = seg.x1 + dx * t;
                const py = seg.y1 + dy * t;
                for (const off of [3, 4, 5, 6, 7]) {
                    const ix = Math.round(px + nx * off);
                    const iy = Math.round(py + ny * off);
                    const ox = Math.round(px - nx * off);
                    const oy = Math.round(py - ny * off);
                    if (ix >= 0 && ix < w && iy >= 0 && iy < h) {
                        sumIn += gd[iy * w + ix];
                        nIn += 1;
                    }
                    if (ox >= 0 && ox < w && oy >= 0 && oy < h) {
                        sumOut += gd[oy * w + ox];
                        nOut += 1;
                    }
                }
            }
            if (!nIn || !nOut) return 0;
            return sumIn / nIn - sumOut / nOut;
        };

        /**
         * 空空提的象限特征：朝画面中心的那个象限应是有纸的一侧（亮），反方向象限是桌面（暗）。
         * 例：左上角（纸在右下）→ 右下象限亮、左上象限暗；其余三角同理。
         */
        const quadrantContrast = (p: Corner, signX: number, signY: number): number => {
            let sumIn = 0;
            let sumOut = 0;
            let nIn = 0;
            let nOut = 0;
            for (const d of [4, 6, 8, 10, 12]) {
                for (const e of [4, 6, 8, 10, 12]) {
                    const ix = Math.round(p.x + signX * d);
                    const iy = Math.round(p.y + signY * e);
                    const ox = Math.round(p.x - signX * d);
                    const oy = Math.round(p.y - signY * e);
                    if (ix >= 0 && ix < w && iy >= 0 && iy < h) {
                        sumIn += gd[iy * w + ix];
                        nIn += 1;
                    }
                    if (ox >= 0 && ox < w && oy >= 0 && oy < h) {
                        sumOut += gd[oy * w + ox];
                        nOut += 1;
                    }
                }
            }
            if (!nIn || !nOut) return 0;
            return sumIn / nIn - sumOut / nOut;
        };

        for (let k = 0; k < 4; k++) {
            const g = guide[k];
            const signX = center.x >= g.x ? 1 : -1;
            const signY = center.y >= g.y ? 1 : -1;
            let best: { p: Corner; score: number; cmin: number } | null = null;

            for (const pass of HOUGH_PASSES) {
                const rx = Math.max(0, Math.round(g.x - win));
                const ry = Math.max(0, Math.round(g.y - win));
                const rw = Math.min(w - rx, Math.round(2 * win));
                const rh = Math.min(h - ry, Math.round(2 * win));
                if (rw < 8 || rh < 8) break;

                const roi = srcMat.roi(new cv.Rect(rx, ry, rw, rh));
                const roiGray = new cv.Mat();
                const edges = new cv.Mat();
                const lines = new cv.Mat();
                try {
                    cv.cvtColor(roi, roiGray, cv.COLOR_RGBA2GRAY);
                    cv.GaussianBlur(roiGray, roiGray, new cv.Size(5, 5), 0);
                    cv.Canny(roiGray, edges, 20, 60);
                    cv.HoughLinesP(
                        edges,
                        lines,
                        1,
                        Math.PI / 180,
                        pass.threshold,
                        Math.max(8, Math.round(rw * pass.minLenRatio)),
                        pass.maxGap,
                    );
                    const raw = lines.data32S as Int32Array | undefined;
                    const horiz: Seg[] = [];
                    const vert: Seg[] = [];
                    if (raw) {
                        for (let i = 0; i + 3 < raw.length; i += 4) {
                            const seg: Seg = {
                                x1: raw[i] + rx,
                                y1: raw[i + 1] + ry,
                                x2: raw[i + 2] + rx,
                                y2: raw[i + 3] + ry,
                                len: 0,
                            };
                            const dx = seg.x2 - seg.x1;
                            const dy = seg.y2 - seg.y1;
                            seg.len = Math.hypot(dx, dy);
                            if (seg.len < 8) continue;
                            let ang = (Math.atan2(dy, dx) * 180) / Math.PI;
                            while (ang <= -90) ang += 180;
                            while (ang > 90) ang -= 180;
                            const a = Math.abs(ang);
                            if (a <= TOL_DEG) horiz.push(seg);
                            else if (Math.abs(a - 90) <= TOL_DEG) vert.push(seg);
                        }
                    }
                    for (const hSeg of horiz) {
                        for (const vSeg of vert) {
                            const d1x = hSeg.x2 - hSeg.x1;
                            const d1y = hSeg.y2 - hSeg.y1;
                            const d2x = vSeg.x2 - vSeg.x1;
                            const d2y = vSeg.y2 - vSeg.y1;
                            const den = d1x * d2y - d1y * d2x;
                            if (Math.abs(den) < 1e-6) continue;
                            const t = ((vSeg.x1 - hSeg.x1) * d2y - (vSeg.y1 - hSeg.y1) * d2x) / den;
                            const u = ((vSeg.x1 - hSeg.x1) * d1y - (vSeg.y1 - hSeg.y1) * d1x) / den;
                            // 允许交点在两条线段的延长线上（Hough 段常常不到纸角），但不许离太远
                            if (t < -0.6 || t > 1.6 || u < -0.6 || u > 1.6) continue;
                            const p: Corner = { x: hSeg.x1 + d1x * t, y: hSeg.y1 + d1y * t };
                            const dist = Math.hypot(p.x - g.x, p.y - g.y);
                            if (dist > radius * 1.02) continue;
                            const ch = lineContrast(hSeg, p);
                            const cvv = lineContrast(vSeg, p);
                            const cmin = Math.min(ch, cvv);
                            if (cmin < minContrast) continue;
                            const qd = quadrantContrast(p, signX, signY);
                            if (qd < minContrast) continue;
                            const score = cmin * 1.5 + qd * 1.5 + (hSeg.len + vSeg.len) * 0.15 - dist * 0.5;
                            if (!best || score > best.score) best = { p, score, cmin };
                        }
                    }
                } finally {
                    roi.delete();
                    roiGray.delete();
                    edges.delete();
                    lines.delete();
                }
                if (best) break;
            }

            if (best) {
                rawPoints[k] = best.p;
                foundFlags[k] = true;
                if (best.cmin < lowestContrast) lowestContrast = best.cmin;
            }
        }
    } catch {
        // 即使 OpenCV 某步异常，也保留「圆心占位」的四角框，绝不让框消失
    } finally {
        gray.delete();
    }

    const raw: Corners = {
        topLeftCorner: rawPoints[0],
        topRightCorner: rawPoints[1],
        bottomRightCorner: rawPoints[2],
        bottomLeftCorner: rawPoints[3],
    };
    const foundCount = foundFlags.filter(Boolean).length;
    return {
        corners: insetCorners(raw),
        confidence: foundCount === 4 && lowestContrast >= highContrast ? "high" : "low",
        stage: foundCount === 4 ? "guided" : foundCount === 0 ? "guided-fallback" : "guided-partial",
        found: foundFlags,
        foundCount,
    };
}
