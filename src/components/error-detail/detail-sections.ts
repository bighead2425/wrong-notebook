import type { LucideIcon } from "lucide-react";
import { AlertTriangle, CheckCircle2, Clapperboard, FileText, Lightbulb, Link2, ListTree, SlidersHorizontal } from "lucide-react";

/** 详情页 7 个固定板块 + 可选的「关联」板块（导航与页面标题共用同一份定义） */
export type DetailSectionId = "question" | "attrs" | "takeaways" | "answer" | "analysis" | "mistake" | "animation" | "related";

export interface DetailSectionMeta {
    id: DetailSectionId;
    zh: string;
    en: string;
    icon: LucideIcon;
    collapsible: boolean;
}

export const DETAIL_SECTION_META: Record<DetailSectionId, DetailSectionMeta> = {
    question: { id: "question", zh: "题目", en: "Question", icon: FileText, collapsible: false },
    attrs: { id: "attrs", zh: "属性", en: "Details", icon: SlidersHorizontal, collapsible: true },
    takeaways: { id: "takeaways", zh: "积累", en: "Takeaways", icon: Lightbulb, collapsible: true },
    answer: { id: "answer", zh: "答案", en: "Answer", icon: CheckCircle2, collapsible: true },
    analysis: { id: "analysis", zh: "解析", en: "Analysis", icon: ListTree, collapsible: true },
    mistake: { id: "mistake", zh: "错因", en: "Mistake", icon: AlertTriangle, collapsible: true },
    animation: { id: "animation", zh: "动画", en: "Animation", icon: Clapperboard, collapsible: true },
    related: { id: "related", zh: "关联", en: "Related", icon: Link2, collapsible: true },
};

export const FIXED_DETAIL_SECTION_IDS: DetailSectionId[] = ["question", "attrs", "takeaways", "answer", "analysis", "mistake", "animation"];

export function detailSectionLabel(id: DetailSectionId, language: string): string {
    const meta = DETAIL_SECTION_META[id];
    return language === "zh" ? meta.zh : meta.en;
}

/** 页面锚点与 data-section 用同一个 id 规则 */
export function detailSectionDomId(id: DetailSectionId | string): string {
    return `section-${id}`;
}
