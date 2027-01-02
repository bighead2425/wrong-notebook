import type { CSSProperties } from "react";

/**
 * 详情页悬浮导航球的显示、外观与位置设置（【2026-12-30】）：
 * 按设备存在 localStorage（电子书 / 手机 / 电脑各调各的，不进数据库、不进备份）。
 * 默认：显示、48px、2px 主题色边框、跟随主题的半透明填充（70%）、固定右下角。
 * 位置两种模式：固定方位（8 个方位可选）/ 自由拖动（按住圆球拖，松手记住中心点百分比）。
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
    /** 位置模式：preset=固定方位（8 个可选），free=自由拖动 */
    positionMode: NavBallPositionMode;
    /** 固定方位模式下选定的方位（默认右下角） */
    presetPosition: NavBallPreset;
    /** 自由拖动模式：圆球中心相对视口的百分比（0~100） */
    freeX: number;
    freeY: number;
}

export type NavBallPositionMode = "preset" | "free";

export type NavBallPreset =
    | "top-left"
    | "top-center"
    | "top-right"
    | "middle-left"
    | "middle-right"
    | "bottom-left"
    | "bottom-center"
    | "bottom-right";

export interface NavBallPresetMeta {
    id: NavBallPreset;
    zh: string;
    en: string;
    row: "top" | "middle" | "bottom";
    col: "left" | "center" | "right";
}

/** 8 个方位（按 3×3 网格顺序：上排 → 中排左右 → 下排；中间空着不放） */
export const NAV_BALL_PRESETS: readonly NavBallPresetMeta[] = [
    { id: "top-left", zh: "左上", en: "Top left", row: "top", col: "left" },
    { id: "top-center", zh: "上中", en: "Top center", row: "top", col: "center" },
    { id: "top-right", zh: "右上", en: "Top right", row: "top", col: "right" },
    { id: "middle-left", zh: "左中", en: "Middle left", row: "middle", col: "left" },
    { id: "middle-right", zh: "右中", en: "Middle right", row: "middle", col: "right" },
    { id: "bottom-left", zh: "左下", en: "Bottom left", row: "bottom", col: "left" },
    { id: "bottom-center", zh: "下中", en: "Bottom center", row: "bottom", col: "center" },
    { id: "bottom-right", zh: "右下", en: "Bottom right", row: "bottom", col: "right" },
];

export const NAV_BALL_PRESET_MAP: Record<NavBallPreset, NavBallPresetMeta> = Object.fromEntries(
    NAV_BALL_PRESETS.map((preset) => [preset.id, preset]),
) as Record<NavBallPreset, NavBallPresetMeta>;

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
    positionMode: "preset",
    presetPosition: "bottom-right",
    freeX: 92,
    freeY: 90,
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
    const presetPosition = typeof source.presetPosition === "string" && source.presetPosition in NAV_BALL_PRESET_MAP
        ? (source.presetPosition as NavBallPreset)
        : DETAIL_NAV_BALL_DEFAULTS.presetPosition;
    return {
        enabled: typeof source.enabled === "boolean" ? source.enabled : DETAIL_NAV_BALL_DEFAULTS.enabled,
        size: clampNumber(source.size, NAV_BALL_SIZE_MIN, NAV_BALL_SIZE_MAX, DETAIL_NAV_BALL_DEFAULTS.size),
        borderColor: normalizeColor(source.borderColor),
        borderWidth: clampNumber(source.borderWidth, 0, NAV_BALL_BORDER_MAX, DETAIL_NAV_BALL_DEFAULTS.borderWidth),
        fillColor: normalizeColor(source.fillColor),
        fillOpacity: clampNumber(source.fillOpacity, 0, 100, DETAIL_NAV_BALL_DEFAULTS.fillOpacity),
        iconColor: normalizeColor(source.iconColor),
        positionMode: source.positionMode === "free" ? "free" : "preset",
        presetPosition,
        freeX: clampNumber(source.freeX, 0, 100, DETAIL_NAV_BALL_DEFAULTS.freeX),
        freeY: clampNumber(source.freeY, 0, 100, DETAIL_NAV_BALL_DEFAULTS.freeY),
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

/** 固定方位 → 外边距定位（尊重刘海/底部安全区）：用 left/right/top/bottom 贴合，居中方位用 50% + translate */
export function navBallPresetPositionStyle(preset: NavBallPreset): CSSProperties {
    const meta = NAV_BALL_PRESET_MAP[preset] ?? NAV_BALL_PRESET_MAP["bottom-right"];
    const style: CSSProperties = {};
    if (meta.col === "left") style.left = "max(12px, env(safe-area-inset-left))";
    else if (meta.col === "right") style.right = "max(12px, env(safe-area-inset-right))";
    else style.left = "50%";

    if (meta.row === "top") style.top = "max(12px, env(safe-area-inset-top))";
    else if (meta.row === "bottom") style.bottom = "calc(env(safe-area-inset-bottom, 0px) + 16px)";
    else style.top = "50%";

    const tx = meta.col === "center" ? "-50%" : "0";
    const ty = meta.row === "middle" ? "-50%" : "0";
    if (tx !== "0" || ty !== "0") style.transform = `translate(${tx}, ${ty})`;
    return style;
}

/** 自由拖动：用视口百分比定位圆球中心，并用 clamp 把中心夹在「边距+半径」内（换窗口/旋转也在屏内） */
export function navBallFreePositionStyle(settings: DetailNavBallSettings): CSSProperties {
    const s = normalizeNavBallSettings(settings);
    const minCenter = 6 + s.size / 2;
    return {
        left: `clamp(${minCenter}px, ${s.freeX}%, calc(100vw - ${minCenter}px))`,
        top: `clamp(${minCenter}px, ${s.freeY}%, calc(100vh - ${minCenter}px))`,
        transform: "translate(-50%, -50%)",
    };
}

/** 固定方位对应的大致百分比（切换到「自由拖动」时从当前位置起步，避免圆球突然跳走） */
export function presetToFreePercent(preset: NavBallPreset): { x: number; y: number } {
    const meta = NAV_BALL_PRESET_MAP[preset] ?? NAV_BALL_PRESET_MAP["bottom-right"];
    return {
        x: meta.col === "left" ? 10 : meta.col === "right" ? 90 : 50,
        y: meta.row === "top" ? 10 : meta.row === "bottom" ? 90 : 50,
    };
}
