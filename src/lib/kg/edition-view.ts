/**
 * 【2026-12-26】知识图谱「版本视图」的章节展示逻辑（纯函数）。
 *
 * 从 `src/app/kg/page.tsx` 抽出来：原先内联在服务端组件里，只有类型检查和人工验收，
 * 没有单测守着。这里只做「排序 / 展示拆分 / 分组 / 选项拼装」，行为与页面原实现逐条一致，
 * 不碰 Prisma、React 或任何全局状态，也不修改入参。
 *
 * 三条容易写错的规则：
 *   1. 人教版（`renjiao`）**不排序**：保持 `chapterKeys` 原序；
 *   2. `unitMeta` 的 key 必须与 `chapterKeyOf` 同规则（`termLabelOf(term)` + unit），
 *      否则排序会静默退到 9 / 99；
 *   3. `chapterSections` 只合并**连续相同** section 的项。
 */

/** 教材版本视图的映射条目（只需要 unit / term 两个字段） */
export interface EditionEntryLike {
    readonly unit?: string | null;
    readonly term?: string | null;
}

export interface UnitMeta {
    /** 册序：上=0、下=1、其它=2 */
    termRank: number;
    /** 单元号：认「第X单元」「第N单元」「一 …」；认不出=99 */
    num: number;
}

export interface ChapterDisplay {
    section: string;
    label: string;
}

export interface ChapterSection {
    title: string;
    keys: string[];
}

export interface ChapterOption {
    key: string;
    label: string;
    count: number;
}

export const RENJIAO_EDITION = "renjiao";
export const UNFILED_UNIT = "未归档";
export const UNKNOWN_UNIT_NUM = 99;

const CN_NUM: Readonly<Record<string, number>> = {
    一: 1,
    二: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
    十: 10,
};

/** 册别：映射条目的 term 是「上/下」（下册仍是旧版目录，单元用汉字序号） */
export function termLabelOf(term: string | null | undefined): string {
    return term === "上" ? "上册" : term === "下" ? "下册" : "";
}

export function isRenjiaoEdition(edition: string): boolean {
    return edition === RENJIAO_EDITION;
}

/**
 * 版本视图的分组 key：`上册 · 第五单元 …`；没有 term 就是 unit 本身；unit 空则「未归档」。
 * 页面里的 `groupKey` 与 `buildUnitMeta` 都必须走这一处，保证 key 一致。
 */
export function chapterKeyOf(term: string | null | undefined, unit: string | null | undefined): string {
    const u = unit || UNFILED_UNIT;
    const label = termLabelOf(term);
    return label ? `${label} · ${u}` : u;
}

/** 从单元名里解析单元号；认不出返回 99（与原实现一致，不猜） */
export function parseUnitNumber(unit: string): number {
    const m = /第([一二三四五六七八九十]+|\d+)单元/.exec(unit) || /^([一二三四五六七八九十]+)[\s、.．]/.exec(unit);
    if (!m) return UNKNOWN_UNIT_NUM;
    const cn = CN_NUM[m[1]];
    const dg = Number(m[1]);
    return cn ?? (Number.isFinite(dg) ? dg : UNKNOWN_UNIT_NUM);
}

/**
 * 由版本映射条目构造章节排序元信息。
 * 同一 key 只认第一条（与页面原实现 `if (!unitMeta.has(key))` 一致）。
 */
export function buildUnitMeta(entries: readonly EditionEntryLike[]): Map<string, UnitMeta> {
    const unitMeta = new Map<string, UnitMeta>();
    for (const e of entries) {
        const unit = e.unit || UNFILED_UNIT;
        const key = chapterKeyOf(e.term, unit);
        if (!unitMeta.has(key)) {
            unitMeta.set(key, {
                termRank: e.term === "上" ? 0 : e.term === "下" ? 1 : 2,
                num: parseUnitNumber(unit),
            });
        }
    }
    return unitMeta;
}

/**
 * 章节展示顺序：
 *   · 人教：原样返回（不排序）；
 *   · 版本视图：册（上册在前）→ 单元号 → 中文 localeCompare。
 * `unitMeta` 缺失的 key 回退 9 / 99（与原实现一致）。
 */
export function sortEditionChapterKeys(
    chapterKeys: readonly string[],
    edition: string,
    unitMeta: ReadonlyMap<string, UnitMeta>,
): string[] {
    if (isRenjiaoEdition(edition)) return [...chapterKeys];
    return [...chapterKeys].sort((a, b) => {
        const A = unitMeta.get(a);
        const B = unitMeta.get(b);
        return (
            (A?.termRank ?? 9) - (B?.termRank ?? 9) ||
            (A?.num ?? UNKNOWN_UNIT_NUM) - (B?.num ?? UNKNOWN_UNIT_NUM) ||
            a.localeCompare(b, "zh")
        );
    });
}

/**
 * 单章展示拆分：「册」做分组、「单元」做条目。
 *   · 人教 chapter：「五年级上册 第6单元 多边形的面积」
 *   · 版本视图 key：「上册 · 第五单元 小数的再认识和加减法」
 * 不匹配 ⇒ `{ section: "", label: key }`。
 */
export function parseChapterDisplay(key: string, edition: string): ChapterDisplay {
    if (isRenjiaoEdition(edition)) {
        const m = /^(.*?[上下]册)\s+(.*)$/.exec(key);
        return m ? { section: m[1], label: m[2] } : { section: "", label: key };
    }
    const m = /^(上册|下册) · (.*)$/.exec(key);
    return m ? { section: m[1], label: m[2] } : { section: "", label: key };
}

/** 按展示顺序生成每个章节的展示拆分（Map 迭代顺序 = 入参顺序） */
export function buildChapterDisplay(
    displayChapterKeys: readonly string[],
    edition: string,
): Map<string, ChapterDisplay> {
    const chapterDisplay = new Map<string, ChapterDisplay>();
    for (const k of displayChapterKeys) {
        chapterDisplay.set(k, parseChapterDisplay(k, edition));
    }
    return chapterDisplay;
}

/** 按 section 分组；**只合并连续相同**的 section（空 section 也照常成组） */
export function groupChapterSections(
    displayChapterKeys: readonly string[],
    chapterDisplay: ReadonlyMap<string, ChapterDisplay>,
): ChapterSection[] {
    const chapterSections: ChapterSection[] = [];
    for (const k of displayChapterKeys) {
        const section = chapterDisplay.get(k)?.section || "";
        const last = chapterSections[chapterSections.length - 1];
        if (last && last.title === section) last.keys.push(k);
        else chapterSections.push({ title: section, keys: [k] });
    }
    return chapterSections;
}

/** 手机章节下拉选项：第一项「全部知识点」，其余带册别（`section · label`） */
export function buildChapterOptions(
    displayChapterKeys: readonly string[],
    chapterDisplay: ReadonlyMap<string, ChapterDisplay>,
    chapters: ReadonlyMap<string, readonly unknown[]>,
    allCount: number,
): ChapterOption[] {
    const ALL = "__all__";
    return [
        { key: ALL, label: "全部知识点", count: allCount },
        ...displayChapterKeys.map((c) => {
            const d = chapterDisplay.get(c);
            return {
                key: c,
                label: d?.section ? `${d.section} · ${d.label}` : d?.label || c,
                count: chapters.get(c)?.length || 0,
            };
        }),
    ];
}

export interface EditionViewInput {
    edition: string;
    chapterKeys: readonly string[];
    editionEntries: readonly EditionEntryLike[];
}

export interface EditionView {
    displayChapterKeys: string[];
    unitMeta: Map<string, UnitMeta>;
    chapterDisplay: Map<string, ChapterDisplay>;
    chapterSections: ChapterSection[];
}

/** 高层入口：一次算出排序后的 keys、unitMeta、展示拆分与分组 */
export function resolveEditionView(input: EditionViewInput): EditionView {
    const unitMeta = buildUnitMeta(input.editionEntries);
    const displayChapterKeys = sortEditionChapterKeys(input.chapterKeys, input.edition, unitMeta);
    const chapterDisplay = buildChapterDisplay(displayChapterKeys, input.edition);
    const chapterSections = groupChapterSections(displayChapterKeys, chapterDisplay);
    return { displayChapterKeys, unitMeta, chapterDisplay, chapterSections };
}
