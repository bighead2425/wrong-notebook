"use client";

import { cn } from "@/lib/utils";

interface CollapseButtonProps {
    /** true = 已收起（下实心三角，点击展开）；false = 已展开（上空心上三角，点击收起） */
    collapsed: boolean;
    onToggle: () => void;
    /** 板块名（用于 aria-label / title：收起解析 / 展开解析） */
    label: string;
    className?: string;
}

/**
 * 板块折叠按钮（【2026-12-30】）：
 * 已展开 = 空心上三角 △（细边、muted 色）；已收起 = 实心下三角 ▼（实心、品牌色）。
 * 方向表示动作（向上收 / 向下放），空心 vs 实心在黑白墨水屏与深色模式下都能区分。
 */
export function CollapseButton({ collapsed, onToggle, label, className }: CollapseButtonProps) {
    const text = collapsed ? `展开${label}` : `收起${label}`;
    return (
        <button
            type="button"
            onClick={(event) => {
                event.stopPropagation();
                onToggle();
            }}
            aria-expanded={!collapsed}
            aria-label={text}
            title={text}
            className={cn(
                "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                collapsed ? "text-brand" : "text-muted-foreground",
                className,
            )}
        >
            {collapsed ? (
                <svg viewBox="0 0 16 16" className="h-[18px] w-[18px]" aria-hidden="true">
                    <path d="M2.5 3.5h11L8 12.5z" fill="currentColor" />
                </svg>
            ) : (
                <svg viewBox="0 0 16 16" className="h-[18px] w-[18px]" aria-hidden="true">
                    <path d="M8 3.5 13.5 12.5h-11z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                </svg>
            )}
        </button>
    );
}
