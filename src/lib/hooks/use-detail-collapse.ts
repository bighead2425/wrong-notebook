"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import {
    COLLAPSIBLE_SECTION_IDS,
    DETAIL_COLLAPSE_EVENT,
    DETAIL_COLLAPSE_STORAGE_KEY,
    isCollapsibleSection,
    normalizeCollapsedSections,
    writeCollapsedSections,
    type CollapsibleSectionId,
} from "@/lib/detail-section-collapse";

function subscribe(listener: () => void): () => void {
    if (typeof window === "undefined") return () => undefined;
    const onStorage = (event: StorageEvent) => {
        if (event.key === null || event.key === DETAIL_COLLAPSE_STORAGE_KEY) listener();
    };
    window.addEventListener(DETAIL_COLLAPSE_EVENT, listener);
    window.addEventListener("storage", onStorage);
    return () => {
        window.removeEventListener(DETAIL_COLLAPSE_EVENT, listener);
        window.removeEventListener("storage", onStorage);
    };
}

/** 快照必须是稳定原始值（字符串），不能每次返回新数组，否则 useSyncExternalStore 会死循环 */
function getSnapshot(): string {
    try {
        return window.localStorage.getItem(DETAIL_COLLAPSE_STORAGE_KEY) ?? "[]";
    } catch {
        return "[]";
    }
}

function getServerSnapshot(): string {
    return "[]";
}

function parseSnapshot(raw: string): CollapsibleSectionId[] {
    try {
        return normalizeCollapsedSections(JSON.parse(raw));
    } catch {
        return [];
    }
}

/**
 * 详情页板块折叠状态（localStorage 全局偏好；题目永不隐藏）。
 * 用 useSyncExternalStore 订阅 localStorage 快照：服务端渲染按「全部展开」输出，
 * 水合后立刻跟上本机已存偏好，不需要在 effect 里 setState（项目 lint 禁止）。
 * 内容用 hidden 隐藏而不是卸载：正在编辑的草稿与动画 iframe 都保留。
 */
export function useDetailCollapse() {
    const snapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
    const collapsed = useMemo(() => new Set<string>(parseSnapshot(snapshot)), [snapshot]);

    const toggle = useCallback((id: string) => {
        if (!isCollapsibleSection(id)) return;
        const next = new Set(collapsed);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        writeCollapsedSections(next);
    }, [collapsed]);

    /** 强制展开某个板块（导航跳转到隐藏板块时用）；已展开则不动 */
    const expand = useCallback((id: string) => {
        if (!isCollapsibleSection(id) || !collapsed.has(id)) return;
        const next = new Set(collapsed);
        next.delete(id);
        writeCollapsedSections(next);
    }, [collapsed]);

    /** 全隐：除「题目」外的所有板块都收起 */
    const hideAll = useCallback(() => {
        writeCollapsedSections(COLLAPSIBLE_SECTION_IDS);
    }, []);

    /** 全显：全部展开 */
    const showAll = useCallback(() => {
        writeCollapsedSections([]);
    }, []);

    return { collapsed, toggle, expand, hideAll, showAll };
}
