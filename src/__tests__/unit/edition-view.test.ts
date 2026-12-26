import { describe, expect, it } from "vitest";
import {
    buildChapterDisplay,
    buildChapterOptions,
    buildUnitMeta,
    chapterKeyOf,
    groupChapterSections,
    parseChapterDisplay,
    parseUnitNumber,
    resolveEditionView,
    sortEditionChapterKeys,
    termLabelOf,
    type EditionEntryLike,
} from "@/lib/kg/edition-view";

/**
 * 知识图谱「版本视图」章节展示逻辑（从 app/kg/page.tsx 抽出）的行为护栏。
 * 只钉已经实现的行为，不发明新规则。
 */

describe("termLabelOf / chapterKeyOf", () => {
    it("上→上册、下→下册，其它→空串", () => {
        expect(termLabelOf("上")).toBe("上册");
        expect(termLabelOf("下")).toBe("下册");
        expect(termLabelOf(null)).toBe("");
        expect(termLabelOf(undefined)).toBe("");
        expect(termLabelOf("中")).toBe("");
    });

    it("分组 key：有 term 带『册 · 』，term 空或 null 时只有 unit，unit 空则未归档", () => {
        expect(chapterKeyOf("上", "第五单元 小数的再认识和加减法")).toBe("上册 · 第五单元 小数的再认识和加减法");
        expect(chapterKeyOf("下", "一 分数加减法")).toBe("下册 · 一 分数加减法");
        expect(chapterKeyOf(null, "数学好玩")).toBe("数学好玩");
        expect(chapterKeyOf(undefined, "数学好玩")).toBe("数学好玩");
        expect(chapterKeyOf("上", "")).toBe("上册 · 未归档");
        expect(chapterKeyOf("上", null)).toBe("上册 · 未归档");
        expect(chapterKeyOf(null, null)).toBe("未归档");
    });
});

describe("parseUnitNumber：单元号解析", () => {
    it("认『第X单元』（汉字与数字）", () => {
        expect(parseUnitNumber("第五单元 小数的再认识和加减法")).toBe(5);
        expect(parseUnitNumber("第6单元 多边形的面积")).toBe(6);
        expect(parseUnitNumber("第12单元 总复习")).toBe(12);
    });

    it("认『一 …』这种汉字序号（下册旧目录）", () => {
        expect(parseUnitNumber("一 分数加减法")).toBe(1);
        expect(parseUnitNumber("八 数据的表示和分析")).toBe(8);
        expect(parseUnitNumber("二、长方体和正方体")).toBe(2);
    });

    it("无序号或认不出 ⇒ 99（不猜）", () => {
        expect(parseUnitNumber("数学好玩 鸡兔同笼")).toBe(99);
        expect(parseUnitNumber("未归档")).toBe(99);
    });
});

describe("buildUnitMeta / sortEditionChapterKeys：版本视图排序", () => {
    const entries: EditionEntryLike[] = [
        { term: "下", unit: "一 分数加减法" },
        { term: "上", unit: "第五单元 小数的再认识和加减法" },
        { term: "上", unit: "第2单元 轴对称和平移" },
        { term: "上", unit: "第10单元 数学好玩 鸡兔同笼" },
        { term: "上", unit: "数学好玩 鸡兔同笼" },
        { term: "下", unit: "第3单元 分数乘法" },
    ];

    it("上册在前、下册在后；同册按单元号（汉字/数字都认）；无序号 num=99 排最后", () => {
        const keys = [
            "下册 · 一 分数加减法",
            "上册 · 第五单元 小数的再认识和加减法",
            "上册 · 第2单元 轴对称和平移",
            "下册 · 第3单元 分数乘法",
            "上册 · 第10单元 数学好玩 鸡兔同笼",
            "上册 · 数学好玩 鸡兔同笼",
        ];
        const unitMeta = buildUnitMeta(entries);
        const sorted = sortEditionChapterKeys(keys, "beishida-math", unitMeta);
        expect(sorted).toEqual([
            "上册 · 第2单元 轴对称和平移",
            "上册 · 第五单元 小数的再认识和加减法",
            "上册 · 第10单元 数学好玩 鸡兔同笼",
            "上册 · 数学好玩 鸡兔同笼",
            "下册 · 一 分数加减法",
            "下册 · 第3单元 分数乘法",
        ]);
    });

    it("term 为空/undefined 的条目 termRank=2，排在上下册之后", () => {
        const e: EditionEntryLike[] = [
            { term: null, unit: "无册条目" },
            { term: "下", unit: "一 分数加减法" },
            { term: "上", unit: "第1单元 甲" },
        ];
        const keys = ["无册条目", "下册 · 一 分数加减法", "上册 · 第1单元 甲"];
        expect(sortEditionChapterKeys(keys, "beishida-math", buildUnitMeta(e))).toEqual([
            "上册 · 第1单元 甲",
            "下册 · 一 分数加减法",
            "无册条目",
        ]);
    });

    it("`第数字单元` 按数字排（6 < 12，不是字符串序）", () => {
        const e: EditionEntryLike[] = [
            { term: "上", unit: "第12单元 总复习" },
            { term: "上", unit: "第6单元 多边形的面积" },
        ];
        const keys = ["上册 · 第12单元 总复习", "上册 · 第6单元 多边形的面积"];
        expect(sortEditionChapterKeys(keys, "beishida-math", buildUnitMeta(e))).toEqual([
            "上册 · 第6单元 多边形的面积",
            "上册 · 第12单元 总复习",
        ]);
    });

    it("人教版不排序：chapterKeys 原样返回（即使乱序）", () => {
        const keys = ["五年级下册 第1单元 观察物体", "五年级上册 第6单元 多边形的面积", "五年级上册 第1单元 小数乘法"];
        const unitMeta = buildUnitMeta([]);
        expect(sortEditionChapterKeys(keys, "renjiao", unitMeta)).toEqual(keys);
    });

    it("unitMeta 缺失的 key 也稳定（回退 termRank 9 / num 99，与原实现一致）", () => {
        const keys = ["上册 · 第1单元 已知", "来路不明", "上册 · 第2单元 也未知"];
        const unitMeta = buildUnitMeta([{ term: "上", unit: "第1单元 已知" }]);
        expect(sortEditionChapterKeys(keys, "beishida-math", unitMeta)).toEqual([
            "上册 · 第1单元 已知",
            "来路不明",
            "上册 · 第2单元 也未知",
        ]);
    });

    it("同一 key 重复条目只认第一条（与原实现一致）", () => {
        const unitMeta = buildUnitMeta([
            { term: "上", unit: "第9单元 先出现" },
            { term: "下", unit: "第9单元 后出现" },
        ]);
        expect(unitMeta.get("上册 · 第9单元 先出现")).toEqual({ termRank: 0, num: 9 });
        expect(unitMeta.get("下册 · 第9单元 后出现")).toEqual({ termRank: 1, num: 9 });
        expect(unitMeta.has("上册 · 第9单元 后出现")).toBe(false);
    });
});

describe("parseChapterDisplay / buildChapterDisplay：展示拆分", () => {
    it("人教：『五年级上册 第6单元 多边形的面积』→ 册 + 单元", () => {
        expect(parseChapterDisplay("五年级上册 第6单元 多边形的面积", "renjiao")).toEqual({
            section: "五年级上册",
            label: "第6单元 多边形的面积",
        });
    });

    it("人教：不匹配时 section 空、label 保留原文", () => {
        expect(parseChapterDisplay("未归档", "renjiao")).toEqual({ section: "", label: "未归档" });
    });

    it("版本视图：『上册 · 第五单元 …』/『下册 · 一 分数加减法』", () => {
        expect(parseChapterDisplay("上册 · 第五单元 小数的再认识和加减法", "beishida-math")).toEqual({
            section: "上册",
            label: "第五单元 小数的再认识和加减法",
        });
        expect(parseChapterDisplay("下册 · 一 分数加减法", "beishida-math")).toEqual({
            section: "下册",
            label: "一 分数加减法",
        });
    });

    it("版本视图：没有『上册/下册 · 』前缀的 key ⇒ section 空、label 保留", () => {
        expect(parseChapterDisplay("数学好玩 鸡兔同笼", "beishida-math")).toEqual({
            section: "",
            label: "数学好玩 鸡兔同笼",
        });
    });

    it("buildChapterDisplay 保持入参顺序", () => {
        const keys = ["上册 · 第五单元 A", "下册 · 一 B"];
        const display = buildChapterDisplay(keys, "beishida-math");
        expect([...display.keys()]).toEqual(keys);
        expect(display.get(keys[1])).toEqual({ section: "下册", label: "一 B" });
    });
});

describe("groupChapterSections：分组", () => {
    it("版本视图按册分组（连续同 section 合并）", () => {
        const keys = ["上册 · 第一单元 A", "上册 · 第二单元 B", "下册 · 一 C", "下册 · 第2单元 D"];
        const display = buildChapterDisplay(keys, "beishida-math");
        expect(groupChapterSections(keys, display)).toEqual([
            { title: "上册", keys: ["上册 · 第一单元 A", "上册 · 第二单元 B"] },
            { title: "下册", keys: ["下册 · 一 C", "下册 · 第2单元 D"] },
        ]);
    });

    it("只合并**连续**相同 section：中间夹了别的册会另起一组", () => {
        const keys = ["上册 · 第一单元 A", "下册 · 一 C", "上册 · 第二单元 B"];
        const display = buildChapterDisplay(keys, "beishida-math");
        expect(groupChapterSections(keys, display)).toEqual([
            { title: "上册", keys: ["上册 · 第一单元 A"] },
            { title: "下册", keys: ["下册 · 一 C"] },
            { title: "上册", keys: ["上册 · 第二单元 B"] },
        ]);
    });

    it("空 section 的项归到 title 为空的组（与原实现一致）", () => {
        const keys = ["数学好玩 鸡兔同笼", "上册 · 第五单元 A", "别的"];
        const display = buildChapterDisplay(keys, "beishida-math");
        expect(groupChapterSections(keys, display)).toEqual([
            { title: "", keys: ["数学好玩 鸡兔同笼"] },
            { title: "上册", keys: ["上册 · 第五单元 A"] },
            { title: "", keys: ["别的"] },
        ]);
    });

    it("连续两个空 section 的项会合并进同一组", () => {
        const keys = ["数学好玩 A", "数学好玩 B", "上册 · 第五单元 C"];
        const display = buildChapterDisplay(keys, "beishida-math");
        expect(groupChapterSections(keys, display)).toEqual([
            { title: "", keys: ["数学好玩 A", "数学好玩 B"] },
            { title: "上册", keys: ["上册 · 第五单元 C"] },
        ]);
    });
});

describe("buildChapterOptions：手机下拉", () => {
    it("首项是全部知识点，其余带上册别（section · label），计数缺省 0", () => {
        const keys = ["上册 · 第五单元 A", "下册 · 一 B", "无册条目"];
        const display = buildChapterDisplay(keys, "beishida-math");
        const chapters = new Map<string, readonly unknown[]>([
            [keys[0], [1, 2, 3]],
            [keys[1], [1]],
        ]);
        expect(buildChapterOptions(keys, display, chapters, 7)).toEqual([
            { key: "__all__", label: "全部知识点", count: 7 },
            { key: "上册 · 第五单元 A", label: "上册 · 第五单元 A", count: 3 },
            { key: "下册 · 一 B", label: "下册 · 一 B", count: 1 },
            { key: "无册条目", label: "无册条目", count: 0 },
        ]);
    });

    it("人教选项 label 是『册 · 单元』", () => {
        const keys = ["五年级上册 第6单元 多边形的面积"];
        const display = buildChapterDisplay(keys, "renjiao");
        expect(buildChapterOptions(keys, display, new Map([[keys[0], [1, 2]]]), 2)).toEqual([
            { key: "__all__", label: "全部知识点", count: 2 },
            { key: keys[0], label: "五年级上册 · 第6单元 多边形的面积", count: 2 },
        ]);
    });
});

describe("resolveEditionView：高层入口（把页面原逻辑串起来）", () => {
    it("版本视图：排序 + unitMeta + 展示 + 分组 一次到位", () => {
        const res = resolveEditionView({
            edition: "beishida-math",
            chapterKeys: ["下册 · 一 分数加减法", "上册 · 数学好玩 鸡兔同笼", "上册 · 第五单元 小数的再认识和加减法"],
            editionEntries: [
                { term: "下", unit: "一 分数加减法" },
                { term: "上", unit: "数学好玩 鸡兔同笼" },
                { term: "上", unit: "第五单元 小数的再认识和加减法" },
            ],
        });
        expect(res.displayChapterKeys).toEqual([
            "上册 · 第五单元 小数的再认识和加减法",
            "上册 · 数学好玩 鸡兔同笼",
            "下册 · 一 分数加减法",
        ]);
        expect(res.chapterSections).toEqual([
            {
                title: "上册",
                keys: ["上册 · 第五单元 小数的再认识和加减法", "上册 · 数学好玩 鸡兔同笼"],
            },
            { title: "下册", keys: ["下册 · 一 分数加减法"] },
        ]);
        expect(res.unitMeta.get("下册 · 一 分数加减法")).toEqual({ termRank: 1, num: 1 });
    });

    it("人教：顺序不变，按上下册分组", () => {
        const chapterKeys = [
            "五年级上册 第1单元 小数乘法",
            "五年级上册 第6单元 多边形的面积",
            "五年级下册 第1单元 观察物体",
            "五年级下册 第4单元 分数的意义和性质",
        ];
        const res = resolveEditionView({ edition: "renjiao", chapterKeys, editionEntries: [] });
        expect(res.displayChapterKeys).toEqual(chapterKeys);
        expect(res.unitMeta.size).toBe(0);
        expect(res.chapterSections).toEqual([
            { title: "五年级上册", keys: chapterKeys.slice(0, 2) },
            { title: "五年级下册", keys: chapterKeys.slice(2) },
        ]);
        expect(res.chapterDisplay.get(chapterKeys[0])).toEqual({
            section: "五年级上册",
            label: "第1单元 小数乘法",
        });
    });

    it("不修改入参（chapterKeys / editionEntries 原样）", () => {
        const chapterKeys = ["下册 · 一 B", "上册 · 第五单元 A"];
        const editionEntries: EditionEntryLike[] = [
            { term: "下", unit: "一 B" },
            { term: "上", unit: "第五单元 A" },
        ];
        const keysCopy = [...chapterKeys];
        const entriesCopy = editionEntries.map((e) => ({ ...e }));
        resolveEditionView({ edition: "beishida-math", chapterKeys, editionEntries });
        expect(chapterKeys).toEqual(keysCopy);
        expect(editionEntries).toEqual(entriesCopy);
    });
});
