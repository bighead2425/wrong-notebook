"use client";

import { useState } from "react";
import type { CSSProperties } from "react";
import { ListTree } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import {
    DETAIL_NAV_BALL_DEFAULTS,
    NAV_BALL_BORDER_MAX,
    NAV_BALL_PRESET_MAP,
    NAV_BALL_SIZE_MAX,
    NAV_BALL_SIZE_MIN,
    navBallVisualStyle,
    normalizeNavBallSettings,
    presetToFreePercent,
    readNavBallSettings,
    writeNavBallSettings,
    type DetailNavBallSettings,
    type NavBallPresetMeta,
} from "@/lib/detail-nav-ball";
import { cn } from "@/lib/utils";

/** 一行颜色设置：原生取色器（自定义）+「跟随主题」按钮（重置为 null） */
function ColorRow({
    label,
    value,
    fallback,
    themeLabel,
    disabled,
    onChange,
}: {
    label: string;
    value: string | null;
    fallback: string;
    themeLabel: string;
    disabled: boolean;
    onChange: (value: string | null) => void;
}) {
    return (
        <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-muted-foreground">{label}</span>
            <div className="flex items-center gap-2">
                <input
                    type="color"
                    value={value ?? fallback}
                    onChange={(event) => onChange(event.target.value)}
                    disabled={disabled}
                    aria-label={label}
                    className="h-7 w-9 cursor-pointer rounded border bg-background p-0.5 disabled:cursor-not-allowed"
                />
                <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={disabled}
                    className={cn("h-7 px-2 text-xs", value === null && "border-brand text-brand")}
                    onClick={() => onChange(null)}
                >
                    {themeLabel}
                </Button>
            </div>
        </div>
    );
}

/** 设置页「屏幕示意」里圆球的定位（与详情页定位规则一致，但用固定百分比适配小预览框） */
function previewPositionStyle(settings: DetailNavBallSettings): CSSProperties {
    if (settings.positionMode === "free") {
        return { left: `${settings.freeX}%`, top: `${settings.freeY}%`, transform: "translate(-50%, -50%)" };
    }
    const meta = NAV_BALL_PRESET_MAP[settings.presetPosition] ?? NAV_BALL_PRESET_MAP["bottom-right"];
    const style: CSSProperties = {};
    if (meta.col === "left") style.left = "7%";
    else if (meta.col === "right") style.right = "7%";
    else style.left = "50%";
    if (meta.row === "top") style.top = "16%";
    else if (meta.row === "bottom") style.bottom = "12%";
    else style.top = "50%";
    const tx = meta.col === "center" ? "-50%" : "0";
    const ty = meta.row === "middle" ? "-50%" : "0";
    if (tx !== "0" || ty !== "0") style.transform = `translate(${tx}, ${ty})`;
    return style;
}

/** 3×3 方位格：8 个可点方位 + 中间空一格（示意屏幕位置） */
const PRESET_GRID_SLOTS: (NavBallPresetMeta | null)[] = [
    NAV_BALL_PRESET_MAP["top-left"], NAV_BALL_PRESET_MAP["top-center"], NAV_BALL_PRESET_MAP["top-right"],
    NAV_BALL_PRESET_MAP["middle-left"], null, NAV_BALL_PRESET_MAP["middle-right"],
    NAV_BALL_PRESET_MAP["bottom-left"], NAV_BALL_PRESET_MAP["bottom-center"], NAV_BALL_PRESET_MAP["bottom-right"],
];

/**
 * 设置 → 通用 → 详情页悬浮导航球（【2026-12-30】）：
 * 显示开关 + 位置方式（固定 8 方位 / 自由拖动）+ 大小 / 边框颜色 / 边框粗细 / 填充颜色 / 填充透明度 / 图标颜色
 * + 屏幕示意实时预览 + 恢复默认。按设备保存在 localStorage（wn:detailNavBall:v1），改动即时生效。
 */
export function DetailNavBallSettings() {
    const { language } = useLanguage();
    const zh = language === "zh";
    const L = (a: string, b: string) => (zh ? a : b);
    const [settings, setSettings] = useState<DetailNavBallSettings>(() =>
        typeof window === "undefined" ? { ...DETAIL_NAV_BALL_DEFAULTS } : readNavBallSettings(),
    );

    const update = (patch: Partial<DetailNavBallSettings>) => {
        const next = writeNavBallSettings(normalizeNavBallSettings({ ...settings, ...patch }));
        setSettings(next);
    };

    const reset = () => {
        const next = writeNavBallSettings({ ...DETAIL_NAV_BALL_DEFAULTS });
        setSettings(next);
    };

    const selectPositionMode = (mode: "preset" | "free") => {
        if (mode === settings.positionMode) return;
        if (mode === "free") {
            // 从当前固定方位附近起步，避免切换到自由拖动时圆球突然跑回默认位置
            const start = presetToFreePercent(settings.presetPosition);
            update({ positionMode: "free", freeX: start.x, freeY: start.y });
        } else {
            update({ positionMode: "preset" });
        }
    };

    const visual = navBallVisualStyle(settings);
    const iconSize = Math.max(16, Math.round(settings.size * 0.42));
    const invisible = settings.borderWidth === 0 && settings.fillOpacity === 0;
    const presetMeta = NAV_BALL_PRESET_MAP[settings.presetPosition] ?? NAV_BALL_PRESET_MAP["bottom-right"];
    const positionText = settings.positionMode === "preset"
        ? (zh ? presetMeta.zh : presetMeta.en)
        : L("自由拖动（拖动后记住）", "Draggable (remembered)");

    return (
        <div className="space-y-3 border-t pt-4">
            <div>
                <Label>{L("详情页悬浮导航球", "Detail page navigation ball")}</Label>
                <p className="mt-1 text-xs text-muted-foreground">
                    {L(
                        "显示在错题详情页右下角的圆形按钮：点一下打开目录，可跳板块、显隐板块、换题、回顶、返回上次位置。按设备保存外观与位置，不进备份。",
                        "The round button on the question detail page: tap to jump between sections, show/hide sections, switch questions, go to top or back. Appearance and position are saved per device.",
                    )}
                </p>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input
                    type="checkbox"
                    checked={settings.enabled}
                    onChange={(event) => update({ enabled: event.target.checked })}
                    className="h-4 w-4 accent-brand"
                />
                {L("显示悬浮导航球", "Show the navigation ball")}
            </label>

            {/* 屏幕示意：直接看大小 / 颜色 / 停靠位置的效果 */}
            <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
                <div className="relative h-36 w-full overflow-hidden rounded-md border border-dashed bg-background/60" aria-hidden="true">
                    <span className="absolute left-2 top-1.5 text-[10px] text-muted-foreground/70">
                        {L("屏幕示意", "Screen preview")}
                    </span>
                    <span
                        className="absolute inline-flex items-center justify-center rounded-full shadow-sm"
                        style={{ ...visual.button, position: "absolute", ...previewPositionStyle(settings) }}
                    >
                        <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-full" style={visual.fill} />
                        <ListTree
                            aria-hidden="true"
                            className={cn("relative shrink-0", visual.iconClassName)}
                            style={{ width: iconSize, height: iconSize, ...visual.icon }}
                        />
                    </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">{L("实时预览", "Live preview")}</span>
                    <span className="tabular-nums">
                        {L(
                            `${settings.size}px · 边框 ${settings.borderWidth}px · 填充 ${settings.fillOpacity}%`,
                            `${settings.size}px · border ${settings.borderWidth}px · fill ${settings.fillOpacity}%`,
                        )}
                    </span>
                    <span>{positionText}</span>
                </div>
                {invisible && (
                    <p className="text-xs text-amber-600 dark:text-amber-400">
                        {L("边框粗细和填充透明度都为 0 时，圆球会完全看不见。", "With border width 0 and fill opacity 0 the ball is invisible.")}
                    </p>
                )}
            </div>

            <fieldset disabled={!settings.enabled} className={cn("space-y-3", !settings.enabled && "opacity-50")}>
                <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm text-muted-foreground">{L("位置方式", "Position mode")}</span>
                        <div className="inline-flex rounded-lg border bg-background p-0.5" role="group" aria-label={L("位置方式", "Position mode")}>
                            <button
                                type="button"
                                aria-pressed={settings.positionMode === "preset"}
                                onClick={() => selectPositionMode("preset")}
                                className={cn(
                                    "rounded-md px-2.5 py-1 text-xs",
                                    settings.positionMode === "preset" ? "bg-brand text-brand-foreground" : "text-muted-foreground hover:bg-accent",
                                )}
                            >
                                {L("固定方位", "Fixed")}
                            </button>
                            <button
                                type="button"
                                aria-pressed={settings.positionMode === "free"}
                                onClick={() => selectPositionMode("free")}
                                className={cn(
                                    "rounded-md px-2.5 py-1 text-xs",
                                    settings.positionMode === "free" ? "bg-brand text-brand-foreground" : "text-muted-foreground hover:bg-accent",
                                )}
                            >
                                {L("自由拖动", "Draggable")}
                            </button>
                        </div>
                    </div>

                    {settings.positionMode === "preset" ? (
                        <div className="flex items-center gap-4">
                            <div className="grid w-36 shrink-0 grid-cols-3 gap-1" role="group" aria-label={L("圆球停靠方位", "Ball position")}>
                                {PRESET_GRID_SLOTS.map((meta, index) => {
                                    if (!meta) {
                                        return (
                                            <span key={`blank-${index}`} aria-hidden="true" className="flex h-8 items-center justify-center text-[9px] text-muted-foreground/50">
                                                {L("屏", "屏")}
                                            </span>
                                        );
                                    }
                                    const selected = settings.presetPosition === meta.id;
                                    const label = zh ? meta.zh : meta.en;
                                    return (
                                        <button
                                            key={meta.id}
                                            type="button"
                                            aria-label={label}
                                            title={label}
                                            aria-pressed={selected}
                                            onClick={() => update({ presetPosition: meta.id })}
                                            className={cn(
                                                "flex h-8 items-center justify-center rounded-md border",
                                                selected ? "border-brand bg-brand/10" : "border-border/70 hover:bg-accent",
                                            )}
                                        >
                                            <span className={cn("h-2.5 w-2.5 rounded-full", selected ? "bg-brand" : "bg-muted-foreground/40")} />
                                        </button>
                                    );
                                })}
                            </div>
                            <p className="text-xs text-muted-foreground">
                                {L(
                                    "点选屏幕 8 个方位之一（默认右下角）。固定方位会自动避开屏幕圆角与底部安全区。",
                                    "Pick one of 8 fixed positions on the screen (default bottom-right). Fixed positions respect safe areas.",
                                )}
                            </p>
                        </div>
                    ) : (
                        <p className="text-xs text-muted-foreground">
                            {L(
                                "回到错题详情页，按住圆球拖到任意位置，松手即记住；圆球始终会被限制在屏幕内（换窗口大小或横竖屏也不会跑出去）。",
                                "On the detail page, hold the ball and drag it anywhere; release to remember. It always stays inside the screen even after resizing or rotating.",
                            )}
                        </p>
                    )}
                </div>

                <div className="space-y-1">
                    <div className="flex items-center justify-between text-sm">
                        <span className="text-muted-foreground">{L("圆球大小", "Ball size")}</span>
                        <span className="tabular-nums text-xs">{settings.size}px</span>
                    </div>
                    <input
                        type="range"
                        min={NAV_BALL_SIZE_MIN}
                        max={NAV_BALL_SIZE_MAX}
                        step={1}
                        value={settings.size}
                        onChange={(event) => update({ size: Number(event.target.value) })}
                        className="h-2 w-full cursor-pointer accent-brand disabled:cursor-not-allowed"
                        aria-label={L("圆球大小", "Ball size")}
                    />
                    {settings.size < 44 && (
                        <p className="text-[11px] text-muted-foreground">
                            {L("小于 44px 时手指不太容易点准。", "Below 44px it is harder to tap accurately.")}
                        </p>
                    )}
                </div>

                <ColorRow
                    label={L("边框颜色", "Border color")}
                    value={settings.borderColor}
                    fallback="#B05672"
                    themeLabel={L("跟随主题", "Theme default")}
                    disabled={!settings.enabled}
                    onChange={(borderColor) => update({ borderColor })}
                />

                <div className="space-y-1">
                    <div className="flex items-center justify-between text-sm">
                        <span className="text-muted-foreground">{L("边框粗细", "Border width")}</span>
                        <span className="tabular-nums text-xs">{settings.borderWidth}px</span>
                    </div>
                    <input
                        type="range"
                        min={0}
                        max={NAV_BALL_BORDER_MAX}
                        step={1}
                        value={settings.borderWidth}
                        onChange={(event) => update({ borderWidth: Number(event.target.value) })}
                        className="h-2 w-full cursor-pointer accent-brand disabled:cursor-not-allowed"
                        aria-label={L("边框粗细", "Border width")}
                    />
                </div>

                <ColorRow
                    label={L("填充颜色", "Fill color")}
                    value={settings.fillColor}
                    fallback="#FFF8FA"
                    themeLabel={L("跟随主题", "Theme default")}
                    disabled={!settings.enabled}
                    onChange={(fillColor) => update({ fillColor })}
                />

                <div className="space-y-1">
                    <div className="flex items-center justify-between text-sm">
                        <span className="text-muted-foreground">{L("填充透明度", "Fill opacity")}</span>
                        <span className="tabular-nums text-xs">{settings.fillOpacity}%</span>
                    </div>
                    <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={settings.fillOpacity}
                        onChange={(event) => update({ fillOpacity: Number(event.target.value) })}
                        className="h-2 w-full cursor-pointer accent-brand disabled:cursor-not-allowed"
                        aria-label={L("填充透明度", "Fill opacity")}
                    />
                </div>

                <ColorRow
                    label={L("图标颜色", "Icon color")}
                    value={settings.iconColor}
                    fallback="#B05672"
                    themeLabel={L("跟随主题", "Theme default")}
                    disabled={!settings.enabled}
                    onChange={(iconColor) => update({ iconColor })}
                />
            </fieldset>

            <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] text-muted-foreground">
                    {L("只保存在这台设备上，不影响其他设备，也不进备份。", "Saved on this device only; not synced or backed up.")}
                </p>
                <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={reset}>
                    {L("恢复默认", "Reset")}
                </Button>
            </div>
        </div>
    );
}
