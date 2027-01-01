"use client";

import { useState } from "react";
import { ListTree } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import {
    DETAIL_NAV_BALL_DEFAULTS,
    NAV_BALL_BORDER_MAX,
    NAV_BALL_SIZE_MAX,
    NAV_BALL_SIZE_MIN,
    navBallVisualStyle,
    normalizeNavBallSettings,
    readNavBallSettings,
    writeNavBallSettings,
    type DetailNavBallSettings,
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

/**
 * 设置 → 通用 → 详情页悬浮导航球（【2026-12-30】）：
 * 显示开关 + 大小 / 边框颜色 / 边框粗细 / 填充颜色 / 填充透明度 / 图标颜色 + 实时预览 + 恢复默认。
 * 按设备保存在 localStorage（wn:detailNavBall:v1），改动即时生效、不需要保存按钮。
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

    const visual = navBallVisualStyle(settings);
    const iconSize = Math.max(16, Math.round(settings.size * 0.42));
    const invisible = settings.borderWidth === 0 && settings.fillOpacity === 0;

    return (
        <div className="space-y-3 border-t pt-4">
            <div>
                <Label>{L("详情页悬浮导航球", "Detail page navigation ball")}</Label>
                <p className="mt-1 text-xs text-muted-foreground">
                    {L(
                        "显示在错题详情页右下角的圆形按钮：点一下打开目录，可跳板块、显隐板块、换题、回顶、返回上次位置。按设备保存外观，不进备份。",
                        "The round button at the bottom-right of the question detail page: tap to jump between sections, show/hide sections, switch questions, go to top or back. Appearance is saved per device.",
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

            <div className="flex items-center gap-4 rounded-lg border bg-muted/30 p-3">
                <span
                    aria-hidden="true"
                    className="relative inline-flex shrink-0 items-center justify-center rounded-full shadow-sm"
                    style={visual.button}
                >
                    <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-full"
                        style={visual.fill}
                    />
                    <ListTree
                        aria-hidden="true"
                        className={cn("relative shrink-0", visual.iconClassName)}
                        style={{ width: iconSize, height: iconSize, ...visual.icon }}
                    />
                </span>
                <div className="min-w-0 space-y-0.5 text-xs text-muted-foreground">
                    <p className="font-medium text-foreground">{L("实时预览", "Live preview")}</p>
                    <p className="tabular-nums">
                        {L(
                            `${settings.size}px · 边框 ${settings.borderWidth}px · 填充 ${settings.fillOpacity}%`,
                            `${settings.size}px · border ${settings.borderWidth}px · fill ${settings.fillOpacity}%`,
                        )}
                    </p>
                    {invisible && (
                        <p className="text-amber-600 dark:text-amber-400">
                            {L("边框粗细和填充透明度都为 0 时，圆球会完全看不见。", "With border width 0 and fill opacity 0 the ball is invisible.")}
                        </p>
                    )}
                </div>
            </div>

            <fieldset disabled={!settings.enabled} className={cn("space-y-3", !settings.enabled && "opacity-50")}>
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
