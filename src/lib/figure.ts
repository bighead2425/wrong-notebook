/**
 * 题图整理相关纯函数与常量（【2027-01-02】）：
 *  - figureImage：整理后的题图 data URL（PNG/JPEG/WebP，长边 ≤1600px，字符串上限约 1.6M）；
 *  - figureImageSource：整理来源 ai / erase / upload；
 *  - figureAlign：打印对齐 left / center / right（空视为 left）；
 *  - 取图优先级：字段图（合法）> 橙框坐标现裁 > 无图。printFigure 只控制纸面。
 */

import { hasFigureBox, parseCropRegions } from '@/lib/crop-regions';

export type FigureImageSource = 'ai' | 'erase' | 'upload';
export type FigureAlign = 'left' | 'center' | 'right';

/** 题图整理用到的 ErrorItem 字段子集（详情页/对话框/动画入口共用） */
export interface FigureItemFields {
    id: string;
    cropRegions?: string | null;
    originalImageUrl?: string | null;
    figureImage?: string | null;
    figureImageSource?: string | null;
    figureAlign?: string | null;
    printFigure?: boolean | null;
}

/** 单张整理图 data URL 的字符串长度上限（约 1.2MB 二进制；1600px 线稿 PNG 通常几十 KB） */
export const FIGURE_IMAGE_MAX_CHARS = 1_600_000;
export const FIGURE_IMAGE_MAX_EDGE = 1600;

const FIGURE_DATA_URL_PATTERN = /^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

export function isValidFigureImageDataUrl(value: unknown): value is string {
    return (
        typeof value === 'string' &&
        value.length > 30 &&
        value.length <= FIGURE_IMAGE_MAX_CHARS &&
        FIGURE_DATA_URL_PATTERN.test(value)
    );
}

export function normalizeFigureImageSource(value: unknown): FigureImageSource | null {
    return value === 'ai' || value === 'erase' || value === 'upload' ? value : null;
}

export function normalizeFigureAlign(value: unknown): FigureAlign {
    return value === 'center' || value === 'right' ? value : 'left';
}

/** 打印样式用：左/中/右 → flex 对齐值 */
export function figureAlignToFlex(align: unknown): 'flex-start' | 'center' | 'flex-end' {
    const normalized = normalizeFigureAlign(align);
    return normalized === 'center' ? 'center' : normalized === 'right' ? 'flex-end' : 'flex-start';
}

/** 来源徽标文案（坐标裁图 = 没有字段图，从橙框现裁） */
export function figureSourceBadge(source: unknown, hasFieldImage: boolean, language: string): string {
    const zh = language === 'zh';
    if (!hasFieldImage) return zh ? '坐标裁图' : 'Cropped from photo';
    const normalized = normalizeFigureImageSource(source);
    if (normalized === 'ai') return zh ? 'AI 去手写' : 'AI cleaned';
    if (normalized === 'erase') return zh ? '手动擦除整理' : 'Manually erased';
    if (normalized === 'upload') return zh ? '手动上传' : 'Uploaded';
    return zh ? '整理图' : 'Edited figure';
}

/** 这道题有没有可用的题图（字段图合法，或有橙框坐标可现裁） */
export function resolveFigureKind(item: {
    figureImage?: string | null;
    cropRegions?: string | null;
}): 'field' | 'crop' | 'none' {
    if (isValidFigureImageDataUrl(item.figureImage)) return 'field';
    return hasFigureBox(parseCropRegions(item.cropRegions ?? null)) ? 'crop' : 'none';
}
