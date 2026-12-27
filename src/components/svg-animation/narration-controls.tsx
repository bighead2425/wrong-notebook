"use client";

import { Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import { cn } from "@/lib/utils";

interface NarrationControlsProps {
    supported: boolean;
    enabled: boolean;
    rate: number;
    /** 全屏时控制栏为深色背景 */
    fullscreen: boolean;
    onToggle: () => void;
    onCycleRate: () => void;
}

/**
 * 播放器控制栏里的语音讲解开关与语速：没有可用朗读方式时按钮禁用并提示原因。
 * （云端 TTS 已配置时 supported 恒为 true；仅浏览器语音时要看设备有没有中文语音。）
 */
export function NarrationControls({ supported, enabled, rate, fullscreen, onToggle, onCycleRate }: NarrationControlsProps) {
    const { language } = useLanguage();
    const L = (zh: string, en: string) => (language === "zh" ? zh : en);
    const ghost = cn("h-9 shrink-0", fullscreen && "text-white hover:bg-white/20 hover:text-white");
    const label = !supported
        ? L("当前没有可用的朗读语音（可在设置里配置云端语音）", "No voice available (configure cloud TTS in settings)")
        : enabled
          ? L("关闭语音讲解", "Turn voice off")
          : L("开启语音讲解", "Turn voice on");

    return (
        <>
            {/* 禁用的按钮不触发悬停提示，外层 span 承载 title */}
            <span title={label} className="shrink-0">
                <Button
                    variant="ghost"
                    size="sm"
                    className={cn(ghost, "w-9 p-0", enabled && supported && !fullscreen && "text-brand")}
                    onClick={onToggle}
                    disabled={!supported}
                    aria-label={label}
                    aria-pressed={enabled && supported}
                >
                    {enabled && supported ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                </Button>
            </span>
            {enabled && supported && (
                <Button
                    variant="ghost"
                    size="sm"
                    className={cn(ghost, "px-1.5 text-xs tabular-nums")}
                    onClick={onCycleRate}
                    aria-label={L("朗读语速", "Speech rate")}
                    title={L("朗读语速", "Speech rate")}
                >
                    {rate}×
                </Button>
            )}
        </>
    );
}
