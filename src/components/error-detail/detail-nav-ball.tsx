"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import { ArrowUp, ChevronLeft, ChevronRight, Eye, EyeOff, ListTree, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    DETAIL_SECTION_META,
    detailSectionDomId,
    detailSectionLabel,
    type DetailSectionId,
} from "@/components/error-detail/detail-sections";
import {
    captureScrollAnchor,
    swapReturn,
    targetScrollTop,
    DETAIL_SECTION_SCROLL_MARGIN,
    type ScrollAnchor,
} from "@/lib/detail-nav-history";
import {
    DETAIL_NAV_BALL_DEFAULTS,
    navBallFreePositionStyle,
    navBallPresetPositionStyle,
    navBallVisualStyle,
    readNavBallSettings,
    subscribeNavBallSettings,
    writeNavBallSettings,
    type DetailNavBallSettings,
} from "@/lib/detail-nav-ball";
import { isCollapsibleSection } from "@/lib/detail-section-collapse";
import { cn } from "@/lib/utils";

interface DetailNavBallProps {
    language: string;
    /** 页面上实际出现的板块（按 DOM 顺序；关联题没有时不含 related） */
    sections: DetailSectionId[];
    collapsed: ReadonlySet<string>;
    onToggleSection: (id: string) => void;
    onExpandSection: (id: string) => void;
    onHideAll: () => void;
    onShowAll: () => void;
    hasPrev: boolean;
    hasNext: boolean;
    onPrev: () => void;
    onNext: () => void;
}

/** 等两帧让 React 提交展开/收起后的布局，再滚动（不用平滑滚动：电子书会拖影） */
function afterLayout(callback: () => void) {
    requestAnimationFrame(() => requestAnimationFrame(callback));
}

function scrollInstant(top: number) {
    window.scrollTo({ top: Math.max(0, Math.round(top)), left: 0, behavior: "auto" });
}

/**
 * 详情页悬浮导航球（【2026-12-30】）：
 * - 固定右下角、不拖动；单击开/关菜单，**没有双击**（慢终端上误触代价大，返回只在菜单里）。
 * - 菜单：板块目录（点行跳转并强制展开隐藏板块，右侧眼睛只切显隐不跳转）
 *   ｜ 全隐/全显 ｜ 上题/下题 ｜ 顶部/返回。分组只用分割线，不写组名。
 * - 返回：单槽交换（A→B 后到 C，返回 A 并把 C 记成下一次目标；再返回回 C）。
 * - 外观（显示开关/大小/边框/填充/图标色）来自 localStorage，设置页可实时调。
 */
export function DetailNavBall({
    language,
    sections,
    collapsed,
    onToggleSection,
    onExpandSection,
    onHideAll,
    onShowAll,
    hasPrev,
    hasNext,
    onPrev,
    onNext,
}: DetailNavBallProps) {
    const zh = language === "zh";
    const L = (a: string, b: string) => (zh ? a : b);

    const [settings, setSettings] = useState<DetailNavBallSettings>(DETAIL_NAV_BALL_DEFAULTS);
    const [open, setOpen] = useState(false);
    const [saved, setSaved] = useState<ScrollAnchor | null>(null);
    const [activeId, setActiveId] = useState<DetailSectionId | null>(null);
    /** 自由拖动时的实时像素位置（拖完清空，改由 freeX/freeY 百分比定位） */
    const [dragPos, setDragPos] = useState<{ left: number; top: number } | null>(null);
    const dragRef = useRef<{
        pointerId: number;
        startX: number;
        startY: number;
        rectLeft: number;
        rectTop: number;
        moved: boolean;
    } | null>(null);
    const dragPosRef = useRef<{ left: number; top: number } | null>(null);
    const suppressClickRef = useRef(false);

    useEffect(() => {
        const sync = () => setSettings(readNavBallSettings());
        sync();
        return subscribeNavBallSettings(sync);
    }, []);

    // 菜单打开时锁背景滚动 + Esc 关闭（圆球被设置关掉时也要解除锁定）
    useEffect(() => {
        if (!open || !settings.enabled) return;
        const handleKey = (event: KeyboardEvent) => {
            if (event.key === "Escape") setOpen(false);
        };
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        document.addEventListener("keydown", handleKey);
        return () => {
            document.body.style.overflow = previousOverflow;
            document.removeEventListener("keydown", handleKey);
        };
    }, [open, settings.enabled]);

    const collapsibleIds = useMemo(
        () => sections.filter((id) => DETAIL_SECTION_META[id].collapsible),
        [sections],
    );
    const allHidden = collapsibleIds.length > 0 && collapsibleIds.every((id) => collapsed.has(id));
    const allShown = collapsibleIds.every((id) => !collapsed.has(id));

    const getSectionEl = useCallback((id: string): HTMLElement | null => {
        return document.getElementById(detailSectionDomId(id));
    }, []);

    const captureCurrent = useCallback((): ScrollAnchor => {
        const scrollY = window.scrollY;
        const tops = sections
            .map((id) => ({ id, el: getSectionEl(id) }))
            .filter((entry): entry is { id: DetailSectionId; el: HTMLElement } => !!entry.el)
            .map(({ id, el }) => ({ id, top: el.getBoundingClientRect().top + scrollY }));
        return captureScrollAnchor(scrollY, tops);
    }, [sections, getSectionEl]);

    /** 按锚点滚回（不改变展开状态；目标隐藏时由调用方决定先展开） */
    const scrollToAnchor = useCallback((anchor: ScrollAnchor) => {
        afterLayout(() => {
            const el = anchor.sectionId ? getSectionEl(anchor.sectionId) : null;
            scrollInstant(targetScrollTop(anchor, el ? el.getBoundingClientRect().top + window.scrollY : null));
        });
    }, [getSectionEl]);

    /** 收起后如果当前位置的板块被折叠，偏移归零（滚到该板块标题处，而不是越过它） */
    const clampOffsetForCollapsed = useCallback((anchor: ScrollAnchor, nextCollapsed: ReadonlySet<string>): ScrollAnchor => {
        if (anchor.sectionId && nextCollapsed.has(anchor.sectionId)) {
            return { ...anchor, offset: 0, fallbackY: anchor.fallbackY };
        }
        return anchor;
    }, []);

    const openMenu = () => {
        const anchor = captureCurrent();
        setActiveId((anchor.sectionId && sections.includes(anchor.sectionId as DetailSectionId)
            ? anchor.sectionId
            : null) as DetailSectionId | null);
        setOpen(true);
    };

    const toggleMenu = () => {
        if (open) setOpen(false);
        else openMenu();
    };

    /** 点目录行：记录当前位置 → 若隐藏则强制展开 → 跳到板块顶端 */
    const jumpToSection = (id: DetailSectionId) => {
        setSaved(captureCurrent());
        if (id !== "question" && collapsed.has(id)) onExpandSection(id);
        setOpen(false);
        afterLayout(() => {
            const el = getSectionEl(id);
            const top = el ? el.getBoundingClientRect().top + window.scrollY : null;
            // 跳到板块顶端：留 8px 呼吸空间（顶部不顶格）
            scrollInstant(targetScrollTop({ sectionId: id, offset: -DETAIL_SECTION_SCROLL_MARGIN, fallbackY: 0 }, top));
        });
    };

    const goTop = () => {
        setSaved(captureCurrent());
        setOpen(false);
        scrollInstant(0);
    };

    const goBack = () => {
        const current = captureCurrent();
        const swap = swapReturn(saved, current);
        if (!swap) return;
        setSaved(swap.nextSaved);
        const target = swap.target;
        if (target.sectionId && isCollapsibleSection(target.sectionId) && collapsed.has(target.sectionId)) {
            onExpandSection(target.sectionId);
        }
        setOpen(false);
        scrollToAnchor(target);
    };

    /** 眼睛 / 全隐 / 全显：只改显隐，不写返回记录，并保持当前阅读位置不跳 */
    const toggleSectionKeepPlace = (id: DetailSectionId) => {
        const anchor = captureCurrent();
        const next = new Set(collapsed);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        onToggleSection(id);
        scrollToAnchor(clampOffsetForCollapsed(anchor, next));
    };

    const hideAllKeepPlace = () => {
        const anchor = captureCurrent();
        onHideAll();
        const next = new Set(collapsibleIds);
        scrollToAnchor(clampOffsetForCollapsed(anchor, next));
    };

    const showAllKeepPlace = () => {
        const anchor = captureCurrent();
        onShowAll();
        scrollToAnchor(anchor);
    };

    /* ---------- 【2026-12-30】自由拖动模式：按住圆球拖，松手记住位置（中心点百分比） ---------- */
    const ballPositionStyle: CSSProperties = dragPos
        ? { left: dragPos.left, top: dragPos.top }
        : settings.positionMode === "free"
          ? navBallFreePositionStyle(settings)
          : navBallPresetPositionStyle(settings.presetPosition);

    const handlePointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
        if (settings.positionMode !== "free" || open) return;
        if (event.pointerType === "mouse" && event.button !== 0) return;
        const rect = event.currentTarget.getBoundingClientRect();
        dragRef.current = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            rectLeft: rect.left,
            rectTop: rect.top,
            moved: false,
        };
        dragPosRef.current = null;
        try {
            event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
            // 个别旧 WebView 不支持 pointer capture：仍可在元素内拖动
        }
    };

    const handlePointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        const dx = event.clientX - drag.startX;
        const dy = event.clientY - drag.startY;
        if (!drag.moved && Math.hypot(dx, dy) < 6) return;
        drag.moved = true;
        const size = settings.size;
        const margin = 6;
        const maxLeft = Math.max(margin, window.innerWidth - size - margin);
        const maxTop = Math.max(margin, window.innerHeight - size - margin);
        const left = Math.min(maxLeft, Math.max(margin, drag.rectLeft + dx));
        const top = Math.min(maxTop, Math.max(margin, drag.rectTop + dy));
        dragPosRef.current = { left, top };
        setDragPos({ left, top });
    };

    const finishDrag = (event: ReactPointerEvent<HTMLButtonElement>, cancelled: boolean) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        dragRef.current = null;
        try {
            event.currentTarget.releasePointerCapture(event.pointerId);
        } catch {
            // ignore
        }
        if (!drag.moved) return;
        // 拖动结束浏览器仍会补发一次 click：用短标记吞掉，避免拖完误开菜单（没补发时 80ms 后自动失效）
        suppressClickRef.current = true;
        window.setTimeout(() => { suppressClickRef.current = false; }, 80);
        const pos = cancelled ? null : dragPosRef.current;
        if (pos) {
            const size = settings.size;
            const margin = 6;
            const half = size / 2;
            const minX = ((margin + half) / window.innerWidth) * 100;
            const maxX = 100 - minX;
            const minY = ((margin + half) / window.innerHeight) * 100;
            const maxY = 100 - minY;
            const freeX = Math.min(maxX, Math.max(minX, ((pos.left + half) / window.innerWidth) * 100));
            const freeY = Math.min(maxY, Math.max(minY, ((pos.top + half) / window.innerHeight) * 100));
            writeNavBallSettings({
                ...settings,
                positionMode: "free",
                freeX: Math.round(freeX * 10) / 10,
                freeY: Math.round(freeY * 10) / 10,
            });
        }
        dragPosRef.current = null;
        setDragPos(null);
    };

    if (!settings.enabled) return null;

    const isFree = settings.positionMode === "free";
    const visual = navBallVisualStyle(settings);
    const iconSize = Math.max(16, Math.round(settings.size * 0.42));
    const fillOpacity = open
        ? Math.min(1, Math.max(settings.fillOpacity, 85) / 100)
        : settings.fillOpacity / 100;
    const actionClass = "h-10 justify-center gap-1.5 rounded-xl text-[13px]";

    return (
        <>
            <button
                type="button"
                data-testid="detail-nav-ball"
                aria-label={open ? L("关闭导航", "Close navigation") : L("打开导航", "Open navigation")}
                aria-expanded={open}
                onClick={() => {
                    if (suppressClickRef.current) return;
                    toggleMenu();
                }}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={(event) => finishDrag(event, false)}
                onPointerCancel={(event) => finishDrag(event, true)}
                title={isFree && !open ? L("按住可拖动位置；点一下打开导航", "Hold and drag to move; tap to open navigation") : undefined}
                className={cn(
                    "fixed flex select-none items-center justify-center rounded-full shadow-md print:hidden",
                    open ? "z-[60]" : "z-40",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                )}
                style={{
                    ...visual.button,
                    ...ballPositionStyle,
                    touchAction: isFree && !open ? "none" : "manipulation",
                    cursor: isFree ? (dragPos ? "grabbing" : "grab") : "pointer",
                }}
            >
                <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-full"
                    style={{ ...visual.fill, opacity: fillOpacity }}
                />
                <ListTree
                    aria-hidden="true"
                    className={cn("relative shrink-0", visual.iconClassName)}
                    style={{ width: iconSize, height: iconSize, ...visual.icon }}
                />
            </button>

            {open && (
                <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
                    <div
                        className="absolute inset-0 bg-black/40"
                        aria-hidden="true"
                        onClick={() => setOpen(false)}
                    />
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-label={L("页面导航", "Page navigation")}
                        data-testid="detail-nav-menu"
                        className="relative mb-[calc(env(safe-area-inset-bottom,0px)+72px)] max-h-[82vh] w-full overflow-y-auto rounded-2xl border bg-card p-3 pb-3 shadow-xl sm:mb-0 sm:max-w-sm"
                    >
                        <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-border sm:hidden" aria-hidden="true" />

                        {/* 板块目录 */}
                        <div role="group" aria-label={L("页面板块", "Sections")}>
                            {sections.map((id) => {
                                const meta = DETAIL_SECTION_META[id];
                                const Icon = meta.icon;
                                const label = detailSectionLabel(id, language);
                                const isCollapsed = meta.collapsible && collapsed.has(id);
                                const active = activeId === id;
                                const eyeLabel = isCollapsed
                                    ? (zh ? `显示${label}` : `Show ${label}`)
                                    : (zh ? `隐藏${label}` : `Hide ${label}`);
                                return (
                                    <div key={id} className="flex items-center gap-1">
                                        <button
                                            type="button"
                                            onClick={() => jumpToSection(id)}
                                            className={cn(
                                                "flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm",
                                                active ? "bg-brand/10 font-medium text-foreground" : "hover:bg-accent",
                                            )}
                                        >
                                            <Icon className="h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
                                            <span className="truncate">{label}</span>
                                        </button>
                                        {meta.collapsible ? (
                                            <button
                                                type="button"
                                                onClick={() => toggleSectionKeepPlace(id)}
                                                aria-label={eyeLabel}
                                                title={eyeLabel}
                                                aria-pressed={!isCollapsed}
                                                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                            >
                                                {isCollapsed
                                                    ? <EyeOff className="h-4 w-4" aria-hidden="true" />
                                                    : <Eye className="h-4 w-4" aria-hidden="true" />}
                                            </button>
                                        ) : (
                                            <span className="h-9 w-9 shrink-0" aria-hidden="true" />
                                        )}
                                    </div>
                                );
                            })}
                        </div>

                        <div className="my-2 h-px bg-border" />

                        {/* 显隐：全隐 / 全显 */}
                        <div className="grid grid-cols-2 gap-2" role="group" aria-label={L("显示", "Visibility")}>
                            <Button variant="outline" size="sm" className={actionClass} onClick={hideAllKeepPlace} disabled={allHidden}>
                                <EyeOff className="h-4 w-4" aria-hidden="true" />
                                {L("全隐", "Hide all")}
                            </Button>
                            <Button variant="outline" size="sm" className={actionClass} onClick={showAllKeepPlace} disabled={allShown}>
                                <Eye className="h-4 w-4" aria-hidden="true" />
                                {L("全显", "Show all")}
                            </Button>
                        </div>

                        <div className="my-2 h-px bg-border" />

                        {/* 换题：上题 / 下题 */}
                        <div className="grid grid-cols-2 gap-2" role="group" aria-label={L("换题", "Switch question")}>
                            <Button
                                variant="outline"
                                size="sm"
                                className={actionClass}
                                disabled={!hasPrev}
                                onClick={() => { setOpen(false); onPrev(); }}
                            >
                                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                                {L("上题", "Prev")}
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                className={actionClass}
                                disabled={!hasNext}
                                onClick={() => { setOpen(false); onNext(); }}
                            >
                                {L("下题", "Next")}
                                <ChevronRight className="h-4 w-4" aria-hidden="true" />
                            </Button>
                        </div>

                        <div className="my-2 h-px bg-border" />

                        {/* 页面：顶部 / 返回 */}
                        <div className="grid grid-cols-2 gap-2" role="group" aria-label={L("页面", "Page")}>
                            <Button variant="outline" size="sm" className={actionClass} onClick={goTop}>
                                <ArrowUp className="h-4 w-4" aria-hidden="true" />
                                {L("顶部", "Top")}
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                className={actionClass}
                                onClick={goBack}
                                disabled={!saved}
                                title={saved ? L("返回到上一次跳转前的位置", "Back to where you were before the last jump") : undefined}
                            >
                                <Undo2 className="h-4 w-4" aria-hidden="true" />
                                {L("返回", "Back")}
                            </Button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}
