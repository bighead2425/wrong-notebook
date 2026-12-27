/**
 * 语音讲解的时间/偏好纯函数：语速档位、localStorage 读写（隐私模式容错）、
 * 当前时间落在第几段讲解稿。可在任何环境运行。
 */

import type { NarrationSegment } from "@/lib/svg-animation";

export const NARRATION_RATES = [1, 1.25, 1.5] as const;
export const ENABLED_KEY = "wn:svgNarrationEnabled";
export const RATE_KEY = "wn:svgNarrationRate";

export function nextRate(rate: number): number {
    const idx = NARRATION_RATES.indexOf(rate as (typeof NARRATION_RATES)[number]);
    return NARRATION_RATES[(idx + 1) % NARRATION_RATES.length];
}

export function readStorage(key: string): string | null {
    try {
        return typeof localStorage === "undefined" ? null : localStorage.getItem(key);
    } catch {
        return null;
    }
}

export function writeStorage(key: string, value: string): void {
    try {
        if (typeof localStorage !== "undefined") localStorage.setItem(key, value);
    } catch {
        /* 隐私模式禁用存储：不影响本次使用 */
    }
}

/** 当前时间落在第几段讲解稿（0 起；还没到第一段返回 -1） */
export function segmentIndexAt(segments: readonly NarrationSegment[] | null | undefined, time: number): number {
    if (!segments?.length) return -1;
    let idx = -1;
    for (let i = 0; i < segments.length; i++) {
        if (segments[i].begin <= time + 0.05) idx = i;
        else break;
    }
    return idx;
}
