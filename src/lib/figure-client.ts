"use client";

/**
 * 题图的浏览器端图像工具（【2027-01-02】）：
 *  - 按橙框坐标从原图现裁（与打印端同一套几何：toPixelRects）；
 *  - 多张坐标裁图横向拼成一张白底图（送 AI 去手写 / 橡皮擦起点）；
 *  - 统一取图（字段整理图优先，否则坐标现裁，都没有 = null）；
 *  - AI 返回的 SVG 转白底 PNG；本地上传图片压到长边 ≤1600。
 * 所有输出都过 canvasToFigureDataUrl（PNG 优先，过大退 JPEG/降采样，保证 ≤ 上限）。
 */

import { parseCropRegions, planNetVersion, toPixelRects } from '@/lib/crop-regions';
import { getSvgAspectRatio } from '@/lib/svg-animation';
import {
    FIGURE_IMAGE_MAX_CHARS,
    FIGURE_IMAGE_MAX_EDGE,
    isValidFigureImageDataUrl,
} from '@/lib/figure';

export interface FigureClientItem {
    originalImageUrl?: string | null;
    cropRegions?: string | null;
    figureImage?: string | null;
    figureImageSource?: string | null;
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('图片加载失败'));
        img.src = src;
    });
}

/** 画布导出：PNG 优先；超过上限时退 JPEG / 逐级缩小，仍超限则抛错 */
export function canvasToFigureDataUrl(canvas: HTMLCanvasElement): string {
    const png = canvas.toDataURL('image/png');
    if (png.length <= FIGURE_IMAGE_MAX_CHARS) return png;
    const jpeg = canvas.toDataURL('image/jpeg', 0.9);
    if (jpeg.length <= FIGURE_IMAGE_MAX_CHARS) return jpeg;

    let scale = 0.75;
    while (scale >= 0.35) {
        const w = Math.max(1, Math.round(canvas.width * scale));
        const h = Math.max(1, Math.round(canvas.height * scale));
        const small = document.createElement('canvas');
        small.width = w;
        small.height = h;
        const ctx = small.getContext('2d');
        if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(canvas, 0, 0, w, h);
            const out = small.toDataURL('image/jpeg', 0.85);
            if (out.length <= FIGURE_IMAGE_MAX_CHARS) return out;
        }
        scale -= 0.15;
    }
    throw new Error('配图过大，压缩后仍超过大小上限');
}

/** 按橙框坐标从原图现裁出题图数组（无橙框/无原图返回空数组；出错也返回空数组） */
export async function cropFigureDataUrls(item: {
    originalImageUrl?: string | null;
    cropRegions?: string | null;
}): Promise<string[]> {
    const regions = parseCropRegions(item.cropRegions ?? null);
    if (!regions || !item.originalImageUrl) return [];
    const plan = planNetVersion(regions);
    if (plan.figures.length === 0) return [];
    try {
        const img = await loadImageElement(item.originalImageUrl);
        const natW = img.naturalWidth;
        const natH = img.naturalHeight;
        if (!natW || !natH) return [];
        const rects = toPixelRects(plan.figures, regions.base, natW, natH);
        const urls: string[] = [];
        for (const r of rects) {
            const x = Math.max(0, Math.floor(r.x));
            const y = Math.max(0, Math.floor(r.y));
            const w = Math.min(natW - x, Math.ceil(r.w));
            const h = Math.min(natH - y, Math.ceil(r.h));
            if (w <= 0 || h <= 0) continue;
            const shrink = Math.min(1, FIGURE_IMAGE_MAX_EDGE / Math.max(w, h));
            const cw = Math.max(1, Math.round(w * shrink));
            const ch = Math.max(1, Math.round(h * shrink));
            const canvas = document.createElement('canvas');
            canvas.width = cw;
            canvas.height = ch;
            const ctx = canvas.getContext('2d');
            if (!ctx) continue;
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, cw, ch);
            ctx.drawImage(img, x, y, w, h, 0, 0, cw, ch);
            try {
                urls.push(canvasToFigureDataUrl(canvas));
            } catch {
                // 单张过大跳过
            }
        }
        return urls;
    } catch {
        return [];
    }
}

/** 多张图横向拼成一张白底图（间距 16px；总长边超过 1600 时整体等比缩小）；单张直接返回 */
export async function combineFigureDataUrls(urls: string[]): Promise<string> {
    if (urls.length === 0) return '';
    if (urls.length === 1) return urls[0];
    const images = await Promise.all(urls.map((url) => loadImageElement(url)));
    const gap = 16;
    const totalGap = gap * (images.length - 1);
    const baseWidth = images.reduce((sum, img) => sum + Math.max(1, img.naturalWidth || 1), 0) + totalGap;
    const baseHeight = Math.max(...images.map((img) => Math.max(1, img.naturalHeight || 1)));
    const scale = Math.min(1, FIGURE_IMAGE_MAX_EDGE / Math.max(baseWidth, baseHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(baseWidth * scale));
    canvas.height = Math.max(1, Math.round(baseHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建画布');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    let cursor = 0;
    for (const img of images) {
        const w = Math.max(1, (img.naturalWidth || 1) * scale);
        const h = Math.max(1, (img.naturalHeight || 1) * scale);
        const y = (canvas.height - h) / 2;
        ctx.drawImage(img, cursor, y, w, h);
        cursor += w + gap * scale;
    }
    return canvasToFigureDataUrl(canvas);
}

/**
 * 当前有效题图（单张）：
 * 1) 字段整理图合法 → 直接用；2) 否则橙框现裁（多张横向拼接）；3) 无图 → null。
 * 用于送 AI 去手写、橡皮擦起点、动画配图参考。忽略 printFigure（那只管纸面）。
 */
export async function resolveFigureInputForAi(item: FigureClientItem): Promise<string | null> {
    if (isValidFigureImageDataUrl(item.figureImage)) return item.figureImage;
    const crops = await cropFigureDataUrls(item);
    if (crops.length === 0) return null;
    if (crops.length === 1) return crops[0];
    return combineFigureDataUrls(crops);
}

/** AI 返回的 SVG → 白底 PNG data URL（按 viewBox 宽高比，长边 ≤1600） */
export async function svgToFigureDataUrl(svg: string, maxEdge = FIGURE_IMAGE_MAX_EDGE): Promise<string | null> {
    try {
        const aspect = getSvgAspectRatio(svg);
        const width = aspect >= 1 ? maxEdge : Math.max(1, Math.round(maxEdge * aspect));
        const height = aspect >= 1 ? Math.max(1, Math.round(maxEdge / aspect)) : maxEdge;
        const encoded = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
        const img = await loadImageElement(encoded);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        return canvasToFigureDataUrl(canvas);
    } catch {
        return null;
    }
}

/** 上传图片 → 白底图 data URL（长边 ≤1600；透明 PNG 铺白底） */
export async function fileToFigureDataUrl(file: File): Promise<string> {
    const objectUrl = URL.createObjectURL(file);
    try {
        const img = await loadImageElement(objectUrl);
        const natW = img.naturalWidth || 1;
        const natH = img.naturalHeight || 1;
        const shrink = Math.min(1, FIGURE_IMAGE_MAX_EDGE / Math.max(natW, natH));
        const width = Math.max(1, Math.round(natW * shrink));
        const height = Math.max(1, Math.round(natH * shrink));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('无法创建画布');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        return canvasToFigureDataUrl(canvas);
    } finally {
        URL.revokeObjectURL(objectUrl);
    }
}

