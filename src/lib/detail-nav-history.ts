/**
 * 详情页导航「返回上次位置」的纯逻辑（【2026-12-30】）。
 * 语义：单槽交换 —— 通过导航/回顶从 A 到 B 记下 A；在 C 处点返回 → 回到 A，同时把 C 记为下次返回目标；
 * 再点返回 → 回到 C。普通滚动不改写记录。
 * 位置用「板块 id + 板块内偏移」记录（展开/收起会改变上方高度，纯像素会落偏）。
 */
export interface ScrollAnchor {
    /** 所在板块 id；在最顶部/元信息区时为 null（只用 fallbackY） */
    sectionId: string | null;
    /** 视口上沿相对板块顶部的像素偏移（通常 >= 0） */
    offset: number;
    /** 兜底像素位置 */
    fallbackY: number;
}

/** 目标板块滚动偏移（留呼吸空间由调用方把 anchor.offset 设为 -DETAIL_SECTION_SCROLL_MARGIN；
 *  恢复记录时 anchor.offset 是精确偏移，不能再减，否则每次返回都会往上偏 8px） */
export const DETAIL_SECTION_SCROLL_MARGIN = 8;

/** 由各板块的文档绝对顶部与当前 scrollY 算出当前阅读锚点 */
export function captureScrollAnchor(scrollY: number, sections: readonly { id: string; top: number }[]): ScrollAnchor {
    const y = Math.max(0, scrollY);
    let current: { id: string; top: number } | null = null;
    for (const section of sections) {
        if (section.top <= y + DETAIL_SECTION_SCROLL_MARGIN) current = section;
        else break;
    }
    if (current) {
        return {
            sectionId: current.id,
            offset: Math.round(y - current.top),
            fallbackY: Math.round(y),
        };
    }
    return { sectionId: null, offset: 0, fallbackY: Math.round(y) };
}

/** 由锚点算目标滚动位置；目标板块找不到时退回 fallbackY */
export function targetScrollTop(anchor: ScrollAnchor, sectionTop: number | null): number {
    if (anchor.sectionId && sectionTop !== null && Number.isFinite(sectionTop)) {
        return Math.max(0, Math.round(sectionTop + anchor.offset));
    }
    return Math.max(0, Math.round(anchor.fallbackY));
}

/**
 * 返回操作的交换：返回 target（旧记录），并把当前锚点写回为下一次的返回目标。
 * 没有记录时返回 null（界面把「返回」置灰）。
 */
export function swapReturn(
    saved: ScrollAnchor | null,
    current: ScrollAnchor,
): { target: ScrollAnchor; nextSaved: ScrollAnchor } | null {
    if (!saved) return null;
    return { target: saved, nextSaved: current };
}
