/**
 * 动画讲解的「版面检查」（确定性、纯函数、不渲染）。
 *
 * 背景（2026-12-27 空空反馈）：单次生成的 SVG 偶尔画出框、标签压线、图形挤进字幕区。
 * 服务端没有浏览器可用，这里用轻量几何解析做第一道兜底：
 *  - 扫图形与文字坐标：是否超出画布/安全区（x 30~770、y 30~405）；
 *  - 估算文字宽度（汉字≈1×字号、ASCII≈0.6×字号）：是否超出右边界；
 *  - 图形是否整块画进底部字幕区（y 420~500，通栏字幕背景 rect 除外）；
 *  - 动画总时长是否超过硬上限 90 秒、讲解稿步骤是否超过 10 段。
 *
 * 返回可读的中文问题清单（最多 8 条），交给模型做一次「复查修复」；
 * 检查不渲染、不抛错：解析不到的写法直接跳过（宁可漏报，不误报刷屏）。
 */

import { getEmbeddedNarration, getSvgAnimationDuration } from "@/lib/svg-animation";

export const ANIMATION_CANVAS = { width: 800, height: 500 } as const;
export const ANIMATION_SAFE = { minX: 30, maxX: 770, minY: 30, maxY: 405 } as const;
export const ANIMATION_SUBTITLE_TOP = 420;
export const ANIMATION_MAX_SECONDS = 90;
export const ANIMATION_MAX_STEPS = 10;
const MAX_ISSUES = 8;

/** 需要从扫描里剔除的非画面内容（渐变、标记、裁切、元数据等） */
const NON_DRAWING_BLOCK = /<(defs|metadata|clipPath|mask|marker|pattern|style|title|desc)\b[\s\S]*?<\/\1\s*>/gi;

function attrOf(attrs: string, name: string): string | null {
    const m = attrs.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i'));
    return m ? (m[2] ?? m[3] ?? '').trim() : null;
}

function numAttr(attrs: string, name: string, fallback: number | null = null): number | null {
    const raw = attrOf(attrs, name);
    if (raw === null) return fallback;
    const v = parseFloat(raw);
    return Number.isFinite(v) ? v : fallback;
}

function round(v: number): string {
    return String(Math.round(v * 10) / 10);
}

/** 估算一行文字的宽度（单位与坐标一致）：CJK/全角 ≈ 1×字号，ASCII ≈ 0.6×字号 */
export function estimateTextWidth(text: string, fontSize: number): number {
    let width = 0;
    for (const ch of text) {
        const code = ch.codePointAt(0) ?? 0;
        // CJK 统一表意文字、全角标点、常见符号按一个字号宽；其余按 0.6
        if (code >= 0x2e80) width += fontSize;
        else width += fontSize * 0.6;
    }
    return width;
}

function stripTags(text: string): string {
    return text.replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();
}

/** 检查一段 SVG 的版面；返回中文问题清单（空数组 = 没发现明显问题） */
export function lintSvgAnimationLayout(svg: string): string[] {
    const issues: string[] = [];
    const push = (msg: string) => {
        if (issues.length < MAX_ISSUES && !issues.includes(msg)) issues.push(msg);
    };

    // 去掉 defs/metadata 等非画面块；保留剩余内容做扫描
    const body = svg.replace(NON_DRAWING_BLOCK, '');

    const W = ANIMATION_CANVAS.width;
    const H = ANIMATION_CANVAS.height;
    const outOfCanvas = (x: number | null, y: number | null): boolean =>
        (x !== null && (x < -5 || x > W + 5)) || (y !== null && (y < -5 || y > H + 5));

    // ---- 文字：估宽 + 边界 + 字幕区 ----
    const textRe = /<text\b([^>]*)>([\s\S]*?)<\/text\s*>/gi;
    for (const m of body.matchAll(textRe)) {
        const attrs = m[1];
        if (/\btransform\s*=/i.test(attrs)) continue;
        const x = numAttr(attrs, 'x', 0) ?? 0;
        const y = numAttr(attrs, 'y', 0) ?? 0;
        if (outOfCanvas(x, y)) {
            push(`有文字画到了画布外（x=${round(x)}, y=${round(y)}）：${stripTags(m[2]).slice(0, 12)}`);
            continue;
        }
        const inSubtitleBand = y >= ANIMATION_SUBTITLE_TOP - 2;
        if (inSubtitleBand) continue; // 字幕条内的文字单独由字幕规则管（最多 24 字/行）
        const fontSize = numAttr(attrs, 'font-size', 20) ?? 20;
        const content = stripTags(m[2]);
        if (!content) continue;
        const width = estimateTextWidth(content, fontSize);
        if (x < ANIMATION_SAFE.minX - 10) {
            push(`标注文字太靠左（x=${round(x)}，左边界应 ≥ ${ANIMATION_SAFE.minX}）："${content.slice(0, 12)}"`);
        }
        if (x + width > W - 5) {
            push(`标注文字超出右边界（估算右边缘 ${round(x + width)} > ${W - 5}，字号 ${round(fontSize)}）："${content.slice(0, 16)}"`);
        } else if (x + width > ANIMATION_SAFE.maxX + 15) {
            push(`标注文字超出安全区右界（估算右边缘 ${round(x + width)} > ${ANIMATION_SAFE.maxX}）："${content.slice(0, 16)}"，请缩短文字或换行`);
        }
        if (y > ANIMATION_SAFE.maxY + 5 && y < ANIMATION_SUBTITLE_TOP - 2) {
            push(`标注文字压进字幕上沿（y=${round(y)}，图形区应 ≤ ${ANIMATION_SAFE.maxY}）："${content.slice(0, 12)}"`);
        }
    }

    // ---- 图形 ----
    const tagRe = /<(line|rect|circle|ellipse|polyline|polygon)\b([^>]*?)\/?>/gi;
    for (const m of body.matchAll(tagRe)) {
        const tag = m[1].toLowerCase();
        const attrs = m[2];
        if (/\btransform\s*=/i.test(attrs)) continue;

        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        let label = tag;
        if (tag === 'line') {
            const x1 = numAttr(attrs, 'x1', 0) ?? 0, y1 = numAttr(attrs, 'y1', 0) ?? 0;
            const x2 = numAttr(attrs, 'x2', 0) ?? 0, y2 = numAttr(attrs, 'y2', 0) ?? 0;
            minX = Math.min(x1, x2); maxX = Math.max(x1, x2); minY = Math.min(y1, y2); maxY = Math.max(y1, y2);
            label = `line(${round(x1)},${round(y1)}→${round(x2)},${round(y2)})`;
            if (outOfCanvas(x1, y1) || outOfCanvas(x2, y2)) {
                push(`有线条画到了画布外：${label}`);
                continue;
            }
        } else if (tag === 'rect') {
            const x = numAttr(attrs, 'x', 0) ?? 0, y = numAttr(attrs, 'y', 0) ?? 0;
            const w = numAttr(attrs, 'width', 0) ?? 0, h = numAttr(attrs, 'height', 0) ?? 0;
            minX = x; maxX = x + w; minY = y; maxY = y + h;
            label = `rect(x=${round(x)},y=${round(y)},w=${round(w)},h=${round(h)})`;
            if (outOfCanvas(x, y) || outOfCanvas(x + w, y + h)) {
                push(`有矩形画到了画布外：${label}`);
                continue;
            }
        } else if (tag === 'circle' || tag === 'ellipse') {
            const cx = numAttr(attrs, 'cx', 0) ?? 0, cy = numAttr(attrs, 'cy', 0) ?? 0;
            const rx = tag === 'circle' ? (numAttr(attrs, 'r', 0) ?? 0) : (numAttr(attrs, 'rx', 0) ?? 0);
            const ry = tag === 'circle' ? rx : (numAttr(attrs, 'ry', 0) ?? 0);
            minX = cx - rx; maxX = cx + rx; minY = cy - ry; maxY = cy + ry;
            label = `${tag}(cx=${round(cx)},cy=${round(cy)},r=${round(Math.max(rx, ry))})`;
            if (outOfCanvas(cx, cy) || outOfCanvas(minX, maxX) || outOfCanvas(minY, maxY)) {
                push(`有圆形/椭圆画到了画布外：${label}`);
                continue;
            }
        } else {
            // polyline / polygon
            const pts = (attrOf(attrs, 'points') ?? '').trim().split(/[\s,]+/).map(Number).filter(Number.isFinite);
            if (pts.length < 4) continue;
            for (let i = 0; i + 1 < pts.length; i += 2) {
                minX = Math.min(minX, pts[i]); maxX = Math.max(maxX, pts[i]);
                minY = Math.min(minY, pts[i + 1]); maxY = Math.max(maxY, pts[i + 1]);
            }
            label = `${tag}(points…)`;
            if (outOfCanvas(minX, minY) || outOfCanvas(maxX, maxY)) {
                push(`有多边形/折线画到了画布外：${label}（x ${round(minX)}~${round(maxX)}, y ${round(minY)}~${round(maxY)}）`);
                continue;
            }
        }

        if (!Number.isFinite(minX) || !Number.isFinite(minY)) continue;

        // 整块落在底部字幕区里（通栏字幕背景 rect 除外）
        const isSubtitleBackground = tag === 'rect' && (maxX - minX) >= W - 40 && minY >= ANIMATION_SUBTITLE_TOP - 15;
        if (!isSubtitleBackground && minY >= ANIMATION_SUBTITLE_TOP - 8 && maxY <= H + 5) {
            push(`有图形画进了底部字幕区（y=${round(minY)}~${round(maxY)}，字幕区从 y=${ANIMATION_SUBTITLE_TOP} 开始只留给字幕）：${label}`);
        }
    }

    // ---- 总时长 / 步骤数 ----
    const duration = getSvgAnimationDuration(svg);
    if (duration > ANIMATION_MAX_SECONDS + 0.5) {
        push(`动画总时长约 ${Math.round(duration)} 秒，超过上限 ${ANIMATION_MAX_SECONDS} 秒：请压缩步骤或每步时长`);
    }
    const narration = getEmbeddedNarration(svg);
    if (narration && narration.length > ANIMATION_MAX_STEPS) {
        push(`讲解稿有 ${narration.length} 段，步骤太多（上限 ${ANIMATION_MAX_STEPS} 步）：请合并步骤`);
    }
    return issues;
}
