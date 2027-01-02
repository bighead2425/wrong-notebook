// @vitest-environment node
/**
 * 详情页导航球与折叠的纯逻辑单测（【2026-12-30】）：
 * 返回的单槽交换语义、锚点滚动、折叠清单过滤、圆球设置归一化与样式。
 */
import { describe, expect, it } from "vitest";
import {
    captureScrollAnchor,
    swapReturn,
    targetScrollTop,
    DETAIL_SECTION_SCROLL_MARGIN,
    type ScrollAnchor,
} from "@/lib/detail-nav-history";
import {
    DETAIL_NAV_BALL_DEFAULTS,
    NAV_BALL_PRESETS,
    navBallFreePositionStyle,
    navBallPresetPositionStyle,
    navBallVisualStyle,
    normalizeNavBallSettings,
    presetToFreePercent,
} from "@/lib/detail-nav-ball";
import {
    COLLAPSIBLE_SECTION_IDS,
    isAllSectionsCollapsed,
    isAllSectionsExpanded,
    isCollapsibleSection,
    normalizeCollapsedSections,
} from "@/lib/detail-section-collapse";

const SECTIONS = [
    { id: "question", top: 0 },
    { id: "attrs", top: 900 },
    { id: "takeaways", top: 2000 },
    { id: "answer", top: 2400 },
];

describe("详情页导航 · 返回单槽交换", () => {
    it("captureScrollAnchor：取最后一个「顶部已滚过」的板块，并算板块内偏移", () => {
        expect(captureScrollAnchor(0, SECTIONS)).toEqual({ sectionId: "question", offset: 0, fallbackY: 0 });
        expect(captureScrollAnchor(950, SECTIONS)).toEqual({ sectionId: "attrs", offset: 50, fallbackY: 950 });
        expect(captureScrollAnchor(2390, SECTIONS).sectionId).toBe("takeaways");
        expect(captureScrollAnchor(2410, SECTIONS)).toEqual({ sectionId: "answer", offset: 10, fallbackY: 2410 });
    });

    it("captureScrollAnchor：在第一个板块之前（负坐标/没有板块）用 fallbackY", () => {
        expect(captureScrollAnchor(0, [])).toEqual({ sectionId: null, offset: 0, fallbackY: 0 });
        expect(captureScrollAnchor(120, [{ id: "question", top: 300 }])).toEqual({ sectionId: null, offset: 0, fallbackY: 120 });
    });

    it("targetScrollTop：有板块用「板块顶部 + 偏移」（精确恢复）；跳板块顶端由调用方传 -8 留呼吸空间；找不到板块退回 fallbackY", () => {
        const anchor: ScrollAnchor = { sectionId: "attrs", offset: 50, fallbackY: 950 };
        expect(targetScrollTop(anchor, 910)).toBe(910 + 50);
        expect(targetScrollTop({ sectionId: "attrs", offset: -DETAIL_SECTION_SCROLL_MARGIN, fallbackY: 0 }, 910)).toBe(910 - DETAIL_SECTION_SCROLL_MARGIN);
        expect(targetScrollTop(anchor, null)).toBe(950);
        expect(targetScrollTop({ sectionId: null, offset: 0, fallbackY: 120 }, 999)).toBe(120);
        expect(targetScrollTop({ sectionId: "question", offset: -500, fallbackY: 0 }, 100)).toBe(0);
    });

    it("★ A 导航到 B、B 滚到 C：返回 A 并把 C 记为下次目标；再返回 C", () => {
        const A: ScrollAnchor = { sectionId: "question", offset: 30, fallbackY: 30 };
        const C: ScrollAnchor = { sectionId: "takeaways", offset: 120, fallbackY: 2120 };

        // 从 A 跳 B：记录 A
        let saved: ScrollAnchor | null = A;
        // 在 B 处滚到 C，点返回
        let swap = swapReturn(saved, C);
        expect(swap).toEqual({ target: A, nextSaved: C });
        saved = swap!.nextSaved;
        // 此时人在 A，再点返回：应回 C，并把 A 记为新的目标
        swap = swapReturn(saved, A);
        expect(swap).toEqual({ target: C, nextSaved: A });
        saved = swap!.nextSaved;
        // 再点返回：回 A
        expect(swapReturn(saved, C)?.target).toEqual(A);
    });

    it("没有记录时返回 null（界面把返回置灰）", () => {
        expect(swapReturn(null, { sectionId: "question", offset: 0, fallbackY: 0 })).toBeNull();
    });
});

describe("详情页板块折叠清单", () => {
    it("题目永不可折叠；其余 7 项可折叠", () => {
        expect(isCollapsibleSection("question")).toBe(false);
        expect(isCollapsibleSection("attrs")).toBe(true);
        expect(isCollapsibleSection("related")).toBe(true);
        expect(COLLAPSIBLE_SECTION_IDS).toEqual(["attrs", "takeaways", "answer", "analysis", "mistake", "animation", "related"]);
    });

    it("normalizeCollapsedSections：过滤题目/不认识的 id/重复项/坏数据", () => {
        expect(normalizeCollapsedSections(["analysis", "question", "analysis", "bogus", 3, null])).toEqual(["analysis"]);
        expect(normalizeCollapsedSections("analysis")).toEqual([]);
        expect(normalizeCollapsedSections(null)).toEqual([]);
    });

    it("全隐/全显判定", () => {
        const all = new Set<string>(COLLAPSIBLE_SECTION_IDS);
        expect(isAllSectionsCollapsed(all)).toBe(true);
        expect(isAllSectionsExpanded(all)).toBe(false);
        expect(isAllSectionsCollapsed(new Set(["analysis"]))).toBe(false);
        expect(isAllSectionsExpanded(new Set())).toBe(true);
    });
});

describe("导航球外观设置", () => {
    it("空/坏数据回退默认：显示、48px、2px 主题边框、70% 主题填充", () => {
        expect(normalizeNavBallSettings(null)).toEqual(DETAIL_NAV_BALL_DEFAULTS);
        expect(normalizeNavBallSettings({ enabled: "yes", size: "big", borderWidth: 99, fillOpacity: -5, borderColor: "red" })).toEqual({
            ...DETAIL_NAV_BALL_DEFAULTS,
            borderWidth: 4,
            fillOpacity: 0,
        });
    });

    it("合法自定义值原样保留并小写颜色", () => {
        expect(normalizeNavBallSettings({
            enabled: false, size: 60, borderColor: "#AABBCC", borderWidth: 3, fillColor: "#112233", fillOpacity: 40, iconColor: "#FFFFFF",
        })).toEqual({
            ...DETAIL_NAV_BALL_DEFAULTS,
            enabled: false, size: 60, borderColor: "#aabbcc", borderWidth: 3, fillColor: "#112233", fillOpacity: 40, iconColor: "#ffffff",
        });
    });

    it("位置设置：默认固定右下角；自由拖动坐标 0~100 夹紧；坏方位回退右下角", () => {
        expect(DETAIL_NAV_BALL_DEFAULTS.positionMode).toBe("preset");
        expect(DETAIL_NAV_BALL_DEFAULTS.presetPosition).toBe("bottom-right");
        expect(DETAIL_NAV_BALL_DEFAULTS.freeX).toBe(92);
        expect(DETAIL_NAV_BALL_DEFAULTS.freeY).toBe(90);
        expect(NAV_BALL_PRESETS.map((p) => p.id)).toEqual([
            "top-left", "top-center", "top-right", "middle-left", "middle-right", "bottom-left", "bottom-center", "bottom-right",
        ]);

        const bad = normalizeNavBallSettings({ positionMode: "weird", presetPosition: "center", freeX: 200, freeY: -10 });
        expect(bad.positionMode).toBe("preset");
        expect(bad.presetPosition).toBe("bottom-right");
        expect(bad.freeX).toBe(100);
        expect(bad.freeY).toBe(0);

        const free = normalizeNavBallSettings({ positionMode: "free", presetPosition: "top-left", freeX: 33.3, freeY: 66.6 });
        expect(free.positionMode).toBe("free");
        expect(free.presetPosition).toBe("top-left");
        expect(free.freeX).toBe(33.3);
        expect(free.freeY).toBe(66.6);
    });

    it("固定方位定位：左/右/上/下用外边距，居中方位用 50% + translate", () => {
        expect(navBallPresetPositionStyle("bottom-right")).toMatchObject({
            right: "max(12px, env(safe-area-inset-right))",
            bottom: "calc(env(safe-area-inset-bottom, 0px) + 16px)",
        });
        expect(navBallPresetPositionStyle("bottom-right").transform).toBeUndefined();
        expect(navBallPresetPositionStyle("top-left")).toMatchObject({
            left: "max(12px, env(safe-area-inset-left))",
            top: "max(12px, env(safe-area-inset-top))",
        });
        expect(navBallPresetPositionStyle("top-center")).toMatchObject({ left: "50%", transform: "translate(-50%, 0)" });
        expect(navBallPresetPositionStyle("middle-right")).toMatchObject({ right: "max(12px, env(safe-area-inset-right))", top: "50%", transform: "translate(0, -50%)" });
    });

    it("自由拖动定位用百分比中心点并 clamp 在屏内；固定方位换算百分比用来起步", () => {
        const s = { ...DETAIL_NAV_BALL_DEFAULTS, positionMode: "free" as const, freeX: 25, freeY: 75 };
        expect(navBallFreePositionStyle(s)).toEqual({
            left: "clamp(30px, 25%, calc(100vw - 30px))",
            top: "clamp(30px, 75%, calc(100vh - 30px))",
            transform: "translate(-50%, -50%)",
        });
        expect(presetToFreePercent("top-left")).toEqual({ x: 10, y: 10 });
        expect(presetToFreePercent("middle-right")).toEqual({ x: 90, y: 50 });
        expect(presetToFreePercent("bottom-center")).toEqual({ x: 50, y: 90 });
    });

    it("样式：默认跟随主题（CSS 变量），自定义走内联色，边框为 0 时无边框", () => {
        const def = navBallVisualStyle(DETAIL_NAV_BALL_DEFAULTS);
        expect(def.button).toMatchObject({ width: 48, height: 48, borderWidth: 2, borderStyle: "solid", borderColor: "var(--brand)" });
        expect(def.fill).toMatchObject({ backgroundColor: "var(--card)", opacity: 0.7 });
        expect(def.icon).toBeUndefined();
        expect(def.iconClassName).toBe("text-brand");

        const custom = navBallVisualStyle({
            enabled: true, size: 56, borderColor: "#123456", borderWidth: 0, fillColor: "#abcdef", fillOpacity: 0, iconColor: "#654321",
        });
        expect(custom.button).toMatchObject({ width: 56, borderWidth: 0, borderStyle: "none", borderColor: "#123456" });
        expect(custom.fill).toMatchObject({ backgroundColor: "#abcdef", opacity: 0 });
        expect(custom.icon).toEqual({ color: "#654321" });
        expect(custom.iconClassName).toBe("");
    });
});
