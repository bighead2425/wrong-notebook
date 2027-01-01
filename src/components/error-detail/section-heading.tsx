"use client";

import type { MouseEvent } from "react";
import { CardTitle } from "@/components/ui/card";
import { DETAIL_SECTION_META, detailSectionLabel, type DetailSectionId } from "@/components/error-detail/detail-sections";
import { cn } from "@/lib/utils";

interface SectionHeadingProps {
    id: DetailSectionId;
    language: string;
    /** 传了就支持双击标题收起/展开（折叠三角由调用方放在标题行最右侧） */
    onToggleCollapse?: () => void;
    /** 覆盖默认板块名（如「参考答案」「日积月累」）；图标仍用板块图标 */
    title?: string;
    showIcon?: boolean;
    className?: string;
}

/** 详情页板块标题：品牌色板块图标 + 名称；双击标题可收起/展开（三角按钮在标题行最右） */
export function SectionHeading({ id, language, onToggleCollapse, title, showIcon = true, className }: SectionHeadingProps) {
    const meta = DETAIL_SECTION_META[id];
    const Icon = meta.icon;
    const label = detailSectionLabel(id, language);
    const handleDoubleClick = onToggleCollapse
        ? (event: MouseEvent<HTMLDivElement>) => {
              event.preventDefault();
              onToggleCollapse();
          }
        : undefined;
    return (
        <CardTitle
            className={cn("flex select-none items-center gap-1.5 text-base", onToggleCollapse && "cursor-default", className)}
            onDoubleClick={handleDoubleClick}
            title={onToggleCollapse ? `双击${title ?? label}可收起/展开` : undefined}
        >
            {showIcon && <Icon className="h-4 w-4 shrink-0 text-brand" aria-hidden="true" />}
            {title ?? label}
        </CardTitle>
    );
}
