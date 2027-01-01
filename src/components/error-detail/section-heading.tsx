"use client";

import { CardTitle } from "@/components/ui/card";
import { CollapseButton } from "@/components/error-detail/collapse-button";
import { DETAIL_SECTION_META, detailSectionLabel, type DetailSectionId } from "@/components/error-detail/detail-sections";
import { cn } from "@/lib/utils";

interface SectionHeadingProps {
    id: DetailSectionId;
    language: string;
    collapsed?: boolean;
    onToggleCollapse?: () => void;
    /** 覆盖默认板块名（如动画卡片叫「动画讲解」）；传了就同时隐藏默认图标由调用方自己给 */
    title?: string;
    showIcon?: boolean;
    className?: string;
}

/** 详情页板块标题：折叠三角（有 onToggleCollapse 且可折叠时）+ 品牌色板块图标 + 名称 */
export function SectionHeading({ id, language, collapsed, onToggleCollapse, title, showIcon = true, className }: SectionHeadingProps) {
    const meta = DETAIL_SECTION_META[id];
    const Icon = meta.icon;
    const label = detailSectionLabel(id, language);
    return (
        <CardTitle className={cn("flex items-center gap-1.5 text-base", className)}>
            {meta.collapsible && onToggleCollapse && (
                <CollapseButton collapsed={!!collapsed} onToggle={onToggleCollapse} label={label} />
            )}
            {showIcon && <Icon className="h-4 w-4 shrink-0 text-brand" aria-hidden="true" />}
            {title ?? label}
        </CardTitle>
    );
}
