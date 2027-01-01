/**
 * 详情页板块折叠状态（【2026-12-30】）：
 * 纯 localStorage 的阅读偏好（全局，不分题），不写数据库。
 * 「题目」板块永不隐藏；其余板块可折叠、可全隐/全显。
 */
export const DETAIL_COLLAPSE_STORAGE_KEY = "wn:detail:collapsedSections:v1";
/** 同页广播：折叠状态变化后通知所有订阅者（详情页与导航球共享同一份状态） */
export const DETAIL_COLLAPSE_EVENT = "wn:detail-collapse-change";

export const COLLAPSIBLE_SECTION_IDS = [
    "attrs",
    "takeaways",
    "answer",
    "analysis",
    "mistake",
    "animation",
    "related",
] as const;

export type CollapsibleSectionId = (typeof COLLAPSIBLE_SECTION_IDS)[number];

const COLLAPSIBLE_SET: ReadonlySet<string> = new Set(COLLAPSIBLE_SECTION_IDS);

export function isCollapsibleSection(id: string): id is CollapsibleSectionId {
    return COLLAPSIBLE_SET.has(id);
}

/** 过滤掉不认识的/非可折叠 id（题目、旧版本残留、坏数据） */
export function normalizeCollapsedSections(raw: unknown): CollapsibleSectionId[] {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<CollapsibleSectionId>();
    for (const item of raw) {
        if (typeof item === "string" && isCollapsibleSection(item)) seen.add(item);
    }
    return [...seen];
}

export function readCollapsedSections(): CollapsibleSectionId[] {
    if (typeof window === "undefined") return [];
    try {
        const raw = window.localStorage.getItem(DETAIL_COLLAPSE_STORAGE_KEY);
        if (!raw) return [];
        return normalizeCollapsedSections(JSON.parse(raw));
    } catch {
        return [];
    }
}

export function writeCollapsedSections(ids: Iterable<string>): CollapsibleSectionId[] {
    const normalized = normalizeCollapsedSections([...ids]);
    if (typeof window !== "undefined") {
        try {
            window.localStorage.setItem(DETAIL_COLLAPSE_STORAGE_KEY, JSON.stringify(normalized));
        } catch {
            // 存储不可用时忽略（仅本次会话生效）
        }
        window.dispatchEvent(new Event(DETAIL_COLLAPSE_EVENT));
    }
    return normalized;
}

/** 是否所有可折叠板块都已收起（决定「全隐」按钮是否置灰） */
export function isAllSectionsCollapsed(collapsed: ReadonlySet<string>): boolean {
    return COLLAPSIBLE_SECTION_IDS.every((id) => collapsed.has(id));
}

/** 是否所有可折叠板块都展开（决定「全显」按钮是否置灰） */
export function isAllSectionsExpanded(collapsed: ReadonlySet<string>): boolean {
    return COLLAPSIBLE_SECTION_IDS.every((id) => !collapsed.has(id));
}
