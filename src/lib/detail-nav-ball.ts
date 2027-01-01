import type { CSSProperties } from "react";

/**
 * 详情页悬浮导航球的显示与外观设置（【2026-12-30】）：
 * 按设备存在 localStorage（电子书 / 手机 / 电脑各调各的，不进数据库、不进备份）。
 * 默认：显示、48px、2px 主题色边框、跟随主题的半透明填充（70%）。
 */
export interface DetailNavBallSettings {
    enabled: boolean;
    /** 圆球直径（px），40~64 */
    size: number;
    /** 边框颜色（#RRGGBB），null = 跟随主题（--brand） */
    borderColor: string | null;
    /** 边框粗细（px），0~4 */
    borderWidth: number;
    /** 填充颜色（#RRGGBB），null = 跟随主题（--card） */
    fillColor: string | null;
    /** 填充透明度（0~100） */
    fillOpacity: number;
    /** 图标颜色（#RRGGBB），null = 跟随主题（品牌色） */
    iconColor: string | null;
}

export const DETAIL_NAV_BALL_STORAGE_KEY = "wn:detailNavBall:v1";
export const DETAIL_NAV_BALL_EVENT = "wn:detail-nav-ball-change";

export const DETAIL_NAV_BALL_DEFAULTS: DetailNavBallSettings = {
    enabled: true,
    size: 48,
    borderColor: null,
    borderWidth: 2,
    fillColor: null,
    fillOpacity: 70,
    iconColor: null,
};

export const NAV_BALL_SIZE_MIN = 40;
export const NAV_BALL_SIZE_MAX = 64;
export const NAV_BALL_BORDER_MAX = 4;

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
    if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
    return Math.min(max, Math.max(min, Math.round(value * 10) / 10));
}

function normalizeColor(value: unknown): string | null {
    return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value.trim()) ? value.trim().toLowerCase() : null;
}

/** 把外部输入（localStorage 旧值/坏值）收窄成合法设置；缺失或非法项回退默认 */
export function normalizeNavBallSettings(raw: unknown): DetailNavBallSettings {
    const source = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
    return {
        enabled: typeof source.enabled === "boolean" ? source.enabled : DETAIL_NAV_BALL_DEFAULTS.enabled,
        size: clampNumber(source.size, NAV_BALL_SIZE_MIN, NAV_BALL_SIZE_MAX, DETAIL_NAV_BALL_DEFAULTS.size),
        borderColor: normalizeColor(source.borderColor),
        borderWidth: clampNumber(source.borderWidth, 0, NAV_BALL_BORDER_MAX, DETAIL_NAV_BALL_DEFAULTS.borderWidth),
        fillColor: normalizeColor(source.fillColor),
        fillOpacity: clampNumber(source.fillOpacity, 0, 100, DETAIL_NAV_BALL_DEFAULTS.fillOpacity),
        iconColor: normalizeColor(source.iconColor),
    };
}

export function readNavBallSettings(): DetailNavBallSettings {
    if (typeof window === "undefined") return { ...DETAIL_NAV_BALL_DEFAULTS };
    try {
        const raw = window.localStorage.getItem(DETAIL_NAV_BALL_STORAGE_KEY);
        if (!raw) return { ...DETAIL_NAV_BALL_DEFAULTS };
        return normalizeNavBallSettings(JSON.parse(raw));
    } catch {
        return { ...DETAIL_NAV_BALL_DEFAULTS };
    }
}

/** 保存设置并通知同页监听者（导航球实时更新；设置页内也可直接读返回值） */
export function writeNavBallSettings(next: DetailNavBallSettings): DetailNavBallSettings {
    const settings = normalizeNavBallSettings(next);
    if (typeof window !== "undefined") {
        try {
            window.localStorage.setItem(DETAIL_NAV_BALL_STORAGE_KEY, JSON.stringify(settings));
        } catch {
            // 隐身模式/存储满时忽略：本次仍按内存里的值生效
        }
        window.dispatchEvent(new Event(DETAIL_NAV_BALL_EVENT));
    }
    return settings;
}

/** 订阅设置变化（同页自定义事件 + 其它标签页的 storage 事件） */
export function subscribeNavBallSettings(listener: () => void): () => void {
    if (typeof window === "undefined") return () => undefined;
    const onStorage = (event: StorageEvent) => {
        if (event.key === null || event.key === DETAIL_NAV_BALL_STORAGE_KEY) listener();
    };
    window.addEventListener(DETAIL_NAV_BALL_EVENT, listener);
    window.addEventListener("storage", onStorage);
    return () => {
        window.removeEventListener(DETAIL_NAV_BALL_EVENT, listener);
        window.removeEventListener("storage", onStorage);
    };
}

/** 由设置算出圆球样式（导航球与设置页预览共用同一份，避免两处不一致） */
export function navBallVisualStyle(settings: DetailNavBallSettings): {
    button: CSSProperties;
    fill: CSSProperties;
    icon: CSSProperties | undefined;
    iconClassName: string;
} {
    const s = normalizeNavBallSettings(settings);
    return {
        button: {
            width: s.size,
            height: s.size,
            borderStyle: s.borderWidth > 0 ? "solid" : "none",
            borderWidth: s.borderWidth,
            borderColor: s.borderColor ?? "var(--brand)",
        },
        fill: {
            backgroundColor: s.fillColor ?? "var(--card)",
            opacity: s.fillOpacity / 100,
        },
        icon: s.iconColor ? { color: s.iconColor } : undefined,
        iconClassName: s.iconColor ? "" : "text-brand",
    };
}
