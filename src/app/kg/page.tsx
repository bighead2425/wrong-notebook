import Link from "next/link";
import { Check, House } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { KG_SUBJECTS, gradeLabel, kgTypeLabel } from "@/lib/kg/labels";
import {
    buildChapterOptions,
    chapterKeyOf,
    resolveEditionView,
    termLabelOf,
} from "@/lib/kg/edition-view";
import { KgFilters } from "@/components/kg/quick-filters";
import { KgGraph } from "@/components/kg/graph";
import { ChapterSelect } from "@/components/kg/chapter-select";
import { formatIsoDate } from "@/lib/date-format";
import { PRACTICE_SUMMARY_N, summarizePracticeAttempts } from "@/lib/kg/practice-summary";

/**
 * 【2026-12-03】知识图谱浏览（P1 第一屏）
 *
 * 空空的需求：接上游的图谱与题库，**全学科**，并且能按教材版本看。
 * 这一屏先解决"看得见"：
 *   · 学科 / 年级切换（URL 参数，服务端渲染，不引入客户端状态）；
 *   · 按章节分组，画出**本章内**的先修关系（hard 实线 / soft 虚线）；
 *   · 点节点看详情：掌握标准、课标条目、先修"为什么"、题量。
 *
 * ⚠️ 教材版本（人教版/北师大/沪教…）在 P1 第二屏接；本屏先按图谱自带的
 *    人教版章节字段展示，避免在映射还没核对时给出错误归属。
 * ⚠️ 上游数据是 AI 初稿、未经教师审核（其 README 明说）⇒ 页面上必须带这句提示，
 *    不能让它看起来像权威结论。
 */

type TopicRow = {
    id: string;
    name: string;
    chapter: string | null;
    semester: string | null;
    type: string | null;
    masteryCriteria: string | null;
    standards: string | null;
    description: string | null;
};

function parseJson<T>(raw: string | null): T | null {
    if (!raw) return null;
    try {
        return JSON.parse(raw) as T;
    } catch {
        return null;
    }
}

export const dynamic = "force-dynamic";

export default async function KgPage({
    searchParams,
}: {
    searchParams: Promise<{ subject?: string; grade?: string; chapter?: string; topic?: string; edition?: string }>;
}) {
    const sp = await searchParams;
    const subject = KG_SUBJECTS.some((s) => s.id === sp.subject) ? sp.subject! : "math";

    /**
     * 【2026-12-21】各学科实际有知识点的年级。
     * 新导入的编程只在 2~5 年级、人工智能素养只在 1 / 7 / 10 年级（学段起点）；
     * 旧规则固定落到 5 年级 —— 选「人工智能素养」会直接是空页，像坏了。
     * · 没显式给 grade：取离 5 年级最近的可用年级；
     * · 下拉框换学科：同样挑一个该学科有的年级（见 quick-filters 的 availableGrades）。
     */
    const gradeCounts = await prisma.kgTopic.groupBy({
        by: ["subject", "grade"],
        _count: { _all: true },
    });
    const availableGrades: Record<string, number[]> = {};
    for (const g of gradeCounts) {
        (availableGrades[g.subject] ||= []).push(g.grade);
    }
    const subjectGrades = availableGrades[subject] || [];
    const closestGrade = (target: number) =>
        subjectGrades.length
            ? subjectGrades.reduce(
                  (best, g) => (Math.abs(g - target) < Math.abs(best - target) ? g : best),
                  subjectGrades[0],
              )
            : target;
    const wantedGrade = Number(sp.grade);
    const grade = Math.min(12, Math.max(1, wantedGrade > 0 ? wantedGrade : closestGrade(5)));

    /* 【2026-12-05】版本号读库里真实值，不再写死（数据会随导入更新） */
    const meta = await prisma.kgMeta.findUnique({ where: { id: "kg" }, select: { dataVersion: true } });

    const topics = (await prisma.kgTopic.findMany({
        where: { subject, grade },
        orderBy: [{ semester: "asc" }, { chapter: "asc" }, { name: "asc" }],
        select: {
            id: true,
            name: true,
            chapter: true,
            semester: true,
            type: true,
            masteryCriteria: true,
            standards: true,
            description: true,
        },
    })) as TopicRow[];

    /**
     * 【2026-12-04】教材版本。
     *
     * · 人教版：直接用图谱自带的 chapter 字段（它就是人教版目录）；
     * · 北师大版：用 KgEditionEntry 把节点归到北师大的单元里（自家目录，草稿状态）；
     * · 其他版本（沪教/苏教/译林/山东）：上游只有单元映射、没有按节点的完整对照，
     *   先不放进选择器，避免给出半套错位的东西。
     */
    /**
     * 【2026-12-05】版本选项不再写死：按当前学科从 KgEdition 表读。
     * 上游 2026-12 新增了沪教/沪科技/牛津/中图等映射，数据一导就自动出现在下拉里。
     * 同 label 去重（沪教数学有新旧两份数据文件）。
     */
    const editionRows = await prisma.kgEdition.findMany({
        where: { subject },
        select: { id: true, label: true, status: true },
        orderBy: { id: "asc" },
    });
    const editionOptions: Array<{ id: string; label: string }> = [{ id: "renjiao", label: "人教版" }];
    const seenLabel = new Set<string>(["人教版"]);
    for (const e of editionRows) {
        /* 同 label 去重；沪教数学的新旧两份中，新的一份带「· 小学/初中」后缀，
           旧的一份没有 —— 去掉后缀再比，避免下拉里出现两个「沪教版数学」。 */
        const baseLabel = e.label.replace(/\s*·.*$/, '').trim();
        if (seenLabel.has(baseLabel)) continue;
        seenLabel.add(baseLabel);
        editionOptions.push({ id: e.id, label: e.status === "draft" ? `${e.label}（草稿）` : e.label });
    }
    const edition = editionOptions.some((o) => o.id === sp.edition) ? sp.edition! : "renjiao";
    const editionEntries =
        edition === "renjiao"
            ? []
            : await prisma.kgEditionEntry.findMany({
                  where: { editionId: edition, grade },
                  select: { topicId: true, unit: true, term: true },
              });
    /**
     * 【2026-12-22 修】**版本视图按映射选知识点，不能再按 KgTopic.grade 过滤。**
     *
     * 实测北师大新版五年级上册：小数的意义/比较大小/小数加减法/三角形三边与内角和/
     * 鸡兔同笼等在人教版是四年级内容、分数乘法是六年级内容 —— 共 10 个知识点。
     * 原来先按人教年级筛、再和映射取交集 ⇒ 北师大版五年级直接**整块缺了**
     * 第一单元、第二单元、数学好玩 和下册的分数乘法，看着不像课本。
     * 换了教材版本，年级归属就该以映射条目为准（KgEditionEntry.grade）。
     */
    const entryTopicIds = [...new Set(editionEntries.map((e) => e.topicId))];
    const editionTopics =
        edition === "renjiao"
            ? []
            : await prisma.kgTopic.findMany({
                  where: { id: { in: entryTopicIds } },
                  orderBy: [{ semester: "asc" }, { chapter: "asc" }, { name: "asc" }],
                  select: {
                      id: true,
                      name: true,
                      chapter: true,
                      semester: true,
                      type: true,
                      masteryCriteria: true,
                      standards: true,
                      description: true,
                  },
              });
    const entryByTopic = new Map(editionEntries.map((e) => [e.topicId, e]));
    const entryIdSet = new Set(entryTopicIds);
    /** 册别：映射条目的 term 是「上/下」（下册仍是旧版目录，单元用汉字序号）—— 见 lib/kg/edition-view.ts */
    const visibleTopics: TopicRow[] = edition === "renjiao" ? topics : editionTopics;
    /** 人教版同年级里没落到当前版本的知识点 */
    const unmappedCount = edition === "renjiao" ? 0 : topics.filter((t) => !entryIdSet.has(t.id)).length;
    const groupKey = (t: TopicRow) => {
        if (edition === "renjiao") return t.chapter || "未归档";
        const en = entryByTopic.get(t.id);
        return chapterKeyOf(en?.term, en?.unit);
    };

    const ids = visibleTopics.map((t) => t.id);
    const [edges, questionCounts] = await Promise.all([
        prisma.kgEdge.findMany({
            where: { topicId: { in: ids }, prerequisiteId: { in: ids } },
            select: { topicId: true, prerequisiteId: true, strength: true, reason: true },
        }),
        prisma.kgQuestion.groupBy({
            by: ["topicId"],
            where: { topicId: { in: ids } },
            _count: { _all: true },
        }),
    ]);
    const qCount = new Map(questionCounts.map((q) => [q.topicId, q._count._all]));

    /* 章节分组 */
    const chapters = new Map<string, TopicRow[]>();
    for (const t of visibleTopics) {
        const key = groupKey(t);
        if (!chapters.has(key)) chapters.set(key, []);
        chapters.get(key)!.push(t);
    }
    const chapterKeys = [...chapters.keys()];
    /* 【2026-12-22】版本视图按「册（上册在前）→ 单元号」排序；下册旧教材用「一 分数加减法」
       这种汉字序号，也要认（原来只认「第X单元」，下册整批排成乱序）。
       【2026-12-26】排序/展示/分组逻辑抽到 lib/kg/edition-view.ts（纯函数 + 单测），行为不变。 */
    const { displayChapterKeys, unitMeta, chapterDisplay, chapterSections } = resolveEditionView({
        edition,
        chapterKeys,
        editionEntries,
    });
    /** 按展示顺序铺平，供「全部知识点」视图使用（顺序与左侧目录一致） */
    const orderedTopics = displayChapterKeys.flatMap((k) => chapters.get(k) || []);
    /**
     * 【2026-12-03】默认落在**知识点最多的章节**，而不是第一章节。
     * 原因：第一章节常常只有 1 个知识点（如「观察简单组合体」），
     * 打开就是一张空图，第一印象像坏了。默认给内容最满的那章，才看得出这是一张图。
     */
    /* 优先在「上册」里挑最满的一章：孩子当前在读上学期，默认落到下册会显得错位。
       版本视图的册别看映射条目的 term（不能看 topic.semester：那是人教版的册别） */
    const shangKeys =
        edition === "renjiao"
            ? chapterKeys.filter((k) => (chapters.get(k) || []).some((t) => t.semester === "上"))
            : displayChapterKeys.filter((k) => unitMeta.get(k)?.termRank === 0);
    const candidateKeys = shangKeys.length ? shangKeys : displayChapterKeys;
    const busiest = candidateKeys.reduce(
        (best, k) => ((chapters.get(k)?.length || 0) > (chapters.get(best)?.length || 0) ? k : best),
        candidateKeys[0] || "",
    );
    const ALL = "__all__";
    const currentChapter =
        sp.chapter === ALL ? ALL : sp.chapter && chapters.has(sp.chapter) ? sp.chapter : busiest;
    const nodes = currentChapter === ALL ? orderedTopics : chapters.get(currentChapter) || [];

    /* 本章内的先修关系 + 分层（最长路径） */
    const nodeIds = new Set(nodes.map((n) => n.id));
    const allInnerEdges = edges.filter((e) => nodeIds.has(e.topicId) && nodeIds.has(e.prerequisiteId));
    /**
     * 「全部知识点」一屏 52 个点、47 条边，软先修会把图糊成一张网。
     * 全部视图只画硬先修（真正“不会就学不下去”的关系）；
     * 软先修在单章视图里仍然显示，那里点少、看得清。
     */
    const innerEdges = currentChapter === ALL ? allInnerEdges.filter((e) => e.strength === "hard") : allInnerEdges;
    const depth = new Map<string, number>();
    const prereqsOf = new Map<string, string[]>();
    for (const e of innerEdges) {
        if (!prereqsOf.has(e.topicId)) prereqsOf.set(e.topicId, []);
        prereqsOf.get(e.topicId)!.push(e.prerequisiteId);
    }
    const depthOf = (id: string, seen = new Set<string>()): number => {
        if (depth.has(id)) return depth.get(id)!;
        if (seen.has(id)) return 0;
        seen.add(id);
        const ps = prereqsOf.get(id) || [];
        const d = ps.length ? Math.max(...ps.map((p) => depthOf(p, seen) + 1)) : 0;
        depth.set(id, d);
        return d;
    };
    for (const n of nodes) depthOf(n.id);

    const columns = new Map<number, TopicRow[]>();
    for (const n of nodes) {
        const d = depth.get(n.id) || 0;
        if (!columns.has(d)) columns.set(d, []);
        columns.get(d)!.push(n);
    }
    const maxDepth = Math.max(0, ...[...columns.keys()]);
    const COL_W = 210;
    const ROW_H = 74;
    const NODE_W = 168;
    const svgW = (maxDepth + 1) * COL_W + 20;
    const svgH = Math.max(...[0, ...[...columns.values()].map((c) => c.length)]) * ROW_H + 30;

    const pos = new Map<string, { x: number; y: number }>();
    for (const [d, list] of columns) {
        list.forEach((n, i) => pos.set(n.id, { x: 10 + d * COL_W, y: 16 + i * ROW_H }));
    }

    /* 【2026-12-22】先修/后续的名字从「人教同年级 + 本版本可见」里找：
       版本视图里同章节点可能来自别的（人教）年级，只看 topics 会退化成显示 id */
    const nameOf = new Map<string, string>();
    for (const t of topics) nameOf.set(t.id, t.name);
    for (const t of visibleTopics) nameOf.set(t.id, t.name);

    /* 默认选中第一个节点：右侧详情一开始就是满的，不至于正文大片空白 */
    const selected = (sp.topic ? nodes.find((n) => n.id === sp.topic) : null) || nodes[0] || null;
    const selectedEntry = selected && edition !== "renjiao" ? entryByTopic.get(selected.id) : null;
    const selectedPrereqs = selected
        ? edges.filter((e) => e.topicId === selected.id).map((e) => ({
              ...e,
              name: nameOf.get(e.prerequisiteId) || e.prerequisiteId,
          }))
        : [];
    const selectedDependents = selected
        ? edges.filter((e) => e.prerequisiteId === selected.id).map((e) => ({
              ...e,
              name: nameOf.get(e.topicId) || e.topicId,
          }))
        : [];
    const standardIds = (parseJson<Array<{ id: string }>>(selected?.standards || null) || []).map((s) => s.id);
    /**
     * T3 · 最近练一练（只读聚合）：只对当前选中的 1 个知识点查最近 practice 流水，
     * 与课标查询并行；口径（只看 practice、按次、最近 10 条、30 天只标「较早」）
     * 全部在纯函数 `summarizePracticeAttempts` 里，页面只负责展示。
     */
    const [standards, recentPractice] = await Promise.all([
        standardIds.length ? prisma.kgStandard.findMany({ where: { id: { in: standardIds } } }) : Promise.resolve([]),
        selected
            ? prisma.kgAttempt.findMany({
                  where: { topicId: selected.id, source: "practice" },
                  orderBy: { createdAt: "desc" },
                  take: PRACTICE_SUMMARY_N,
                  select: { verdict: true, createdAt: true },
              })
            : Promise.resolve([]),
    ]);
    const practiceSummary = summarizePracticeAttempts(recentPractice);

    const link = (patch: Record<string, string | number>) => {
        /* 带 edition：否则从北师大视图点任意链接都会掉回人教版（2026-12-04 报的 bug） */
        const q = new URLSearchParams({ subject, grade: String(grade), edition, chapter: currentChapter });
        for (const [k, v] of Object.entries(patch)) q.set(k, String(v));
        return `/kg?${q.toString()}`;
    };

    const graphNameOf = new Map<string, string>(visibleTopics.map((t) => [t.id, t.name]));

    /* 【2026-12-05】手机端：章节下拉 + 纵向清单（横滑胶囊/横向图在手机上违背操作直觉） */
    const baseQuery = new URLSearchParams({ subject, grade: String(grade), edition }).toString();
    const hardPreOf = new Map<string, string[]>();
    for (const e of innerEdges) {
        if (e.strength !== "hard") continue;
        const name = graphNameOf.get(e.prerequisiteId);
        if (!name) continue;
        if (!hardPreOf.has(e.topicId)) hardPreOf.set(e.topicId, []);
        hardPreOf.get(e.topicId)!.push(name);
    }
    const mobileNodes = [...nodes].sort((a, b) => (depth.get(a.id) || 0) - (depth.get(b.id) || 0));

    /* 图数据：坐标在服务端算好，客户端只负责画与跳转（避免整页刷新导致树影重绘） */
    const graphNodes = nodes.map((n) => {
        const at = pos.get(n.id)!;
        return {
            id: n.id,
            name: n.name,
            type: n.type,
            q: qCount.get(n.id) || 0,
            x: at.x,
            y: at.y,
            active: selected?.id === n.id,
        };
    });
    const graphEdges = innerEdges
        .map((e) => {
            const a = pos.get(e.prerequisiteId);
            const b = pos.get(e.topicId);
            if (!a || !b) return null;
            return { x1: a.x + NODE_W, y1: a.y + 22, x2: b.x, y2: b.y + 22, hard: e.strength === "hard" };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
    const graphQuery = new URLSearchParams({
        subject,
        grade: String(grade),
        edition,
        chapter: currentChapter,
    }).toString();

    const subjectLabel = KG_SUBJECTS.find((s) => s.id === subject)?.label || subject;

    /**
     * 【2026-12-22 视觉重做】章节的展示拆分：「册」做分组、「单元」做条目。
     * 原来左栏每行都从「五年级上册 第X单元」或「上册 · 第X单元」开头，已选过年/册还重复十几遍。
     * · 人教 chapter：「五年级上册 第6单元 多边形的面积」
     * · 版本视图 key：「上册 · 第五单元 小数的再认识和加减法」
     * 【2026-12-26】chapterDisplay / chapterSections 改由 lib/kg/edition-view.ts 计算（见上方 resolveEditionView）。
     */
    const currentDisplay =
        currentChapter === ALL
            ? { section: "", label: "全部知识点" }
            : chapterDisplay.get(currentChapter) || { section: "", label: currentChapter };
    /** 手机章节下拉：带上册别，免得上下册混在一列分不清 */
    const chapterOptions = buildChapterOptions(displayChapterKeys, chapterDisplay, chapters, visibleTopics.length);
    const selectedTerm = selected
        ? edition === "renjiao"
            ? selected.semester === "上"
                ? "上册"
                : selected.semester === "下"
                  ? "下册"
                  : ""
            : termLabelOf(selectedEntry?.term)
        : "";
    const selectedType = selected ? kgTypeLabel(selected.type) : "";

    return (
        <div className="mx-auto max-w-[1360px] space-y-5 px-4 py-6 sm:py-9">
            <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
                <div className="flex items-start gap-3">
                    <Link
                        href="/"
                        title="回主页"
                        aria-label="回主页"
                        className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border/70 bg-card text-muted-foreground transition-colors hover:text-foreground"
                    >
                        <House className="h-4 w-4" />
                    </Link>
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                            <h1 className="text-[22px] font-semibold leading-tight tracking-tight sm:text-[26px]">知识图谱</h1>
                            <p className="flex flex-wrap items-center gap-x-1.5 text-[13px] text-muted-foreground">
                                <span>{subjectLabel}</span>
                                <span className="text-border">/</span>
                                <span>{gradeLabel(grade)}</span>
                                <span className="text-border">/</span>
                                <span>{visibleTopics.length} 个知识点</span>
                                <span className="text-border">/</span>
                                <span>{chapterKeys.length} 章</span>
                            </p>
                        </div>
                    </div>
                </div>
                <div className="w-full lg:w-auto">
                    <KgFilters
                        subject={subject}
                        grade={grade}
                        edition={edition}
                        editions={editionOptions}
                        availableGrades={availableGrades}
                    />
                </div>
            </header>

            {edition !== "renjiao" && unmappedCount > 0 && (
                <p className="-mt-2 text-xs leading-relaxed text-muted-foreground">
                    另有 {unmappedCount} 个人教版同年级知识点未落到本版本（可能在其他年级册次）。
                </p>
            )}

            <div className="lg:hidden">
                <ChapterSelect value={currentChapter} options={chapterOptions} baseQuery={baseQuery} />
            </div>

            {visibleTopics.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-12 text-center text-sm leading-relaxed text-muted-foreground">
                    {edition === "renjiao"
                        ? "这个学科 / 年级暂时没有图谱数据。"
                        : `这个版本的「${gradeLabel(grade)}」还没有录入映射（当前图谱有 ${topics.length} 个知识点）。`}
                </div>
            ) : (
                <div className="grid gap-4 lg:grid-cols-[212px_minmax(0,1fr)_312px] lg:items-start lg:gap-5">
                    {/* 左栏：章节目录按「册」分组，条目只写单元名；选中 = 品牌橙左竖条 + 淡橙底 */}
                    <nav
                        aria-label="章节目录"
                        className="hidden lg:sticky lg:top-4 lg:block lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto lg:pr-1"
                    >
                        <Link
                            href={link({ chapter: ALL })}
                            className={`relative flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-[13px] leading-snug transition-colors ${
                                currentChapter === ALL
                                    ? "bg-brand-soft font-semibold text-foreground before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-full before:bg-brand"
                                    : "text-muted-foreground hover:bg-card hover:text-foreground"
                            }`}
                        >
                            <span className="truncate">全部知识点</span>
                            <span className="shrink-0 text-[11px] font-normal tabular-nums text-muted-foreground">
                                {visibleTopics.length}
                            </span>
                        </Link>
                        {chapterSections.map((sec, si) => (
                            <div key={sec.title || `sec-${si}`} className={si === 0 ? "mt-2" : "mt-4"}>
                                {sec.title && (
                                    <div className="px-3 pb-1 text-[11px] font-medium tracking-wider text-muted-foreground">
                                        {sec.title}
                                    </div>
                                )}
                                <div className="space-y-0.5">
                                    {sec.keys.map((c) => {
                                        const active = c === currentChapter;
                                        const d = chapterDisplay.get(c);
                                        return (
                                            <Link
                                                key={c}
                                                href={link({ chapter: c })}
                                                className={`relative flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-[13px] leading-snug transition-colors ${
                                                    active
                                                        ? "bg-brand-soft font-semibold text-foreground before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-full before:bg-brand"
                                                        : "text-muted-foreground hover:bg-card hover:text-foreground"
                                                }`}
                                            >
                                                <span className="line-clamp-2">{d?.label || c}</span>
                                                <span className="shrink-0 text-[11px] font-normal tabular-nums text-muted-foreground">
                                                    {chapters.get(c)?.length || 0}
                                                </span>
                                            </Link>
                                        );
                                    })}
                                </div>
                            </div>
                        ))}
                    </nav>

                    {/* 中间：图谱（桌面）/ 纵向清单（手机） */}
                    <section className="min-w-0 rounded-2xl border border-border/70 bg-card p-4 sm:p-5">
                        <div className="mb-4 flex items-end justify-between gap-3">
                            <div className="min-w-0">
                                {currentDisplay.section && (
                                    <div className="mb-0.5 text-[11px] font-medium tracking-wider text-muted-foreground">
                                        {currentDisplay.section}
                                    </div>
                                )}
                                <h2 className="truncate text-[17px] font-semibold leading-snug tracking-tight sm:text-lg">
                                    {currentDisplay.label}
                                </h2>
                            </div>
                            <span className="shrink-0 rounded-full bg-secondary px-2.5 py-0.5 text-[11px] tabular-nums text-muted-foreground">
                                {nodes.length} 个知识点
                            </span>
                        </div>

                        {/* 手机：纵向清单（去掉逐行小卡片边框；选中用品牌橙） */}
                        <ol className="space-y-0.5 lg:hidden">
                            {mobileNodes.map((n) => {
                                const d = depth.get(n.id) || 0;
                                const pre = hardPreOf.get(n.id) || [];
                                const active = selected?.id === n.id;
                                return (
                                    <li key={n.id} style={{ marginLeft: Math.min(d, 3) * 14 }}>
                                        <Link
                                            href={`${link({ topic: n.id })}#kg-detail`}
                                            className={`flex items-start justify-between gap-3 rounded-xl px-3 py-2.5 transition-colors ${
                                                active ? "bg-brand-soft ring-1 ring-brand/25" : "hover:bg-accent/50"
                                            }`}
                                        >
                                            <div className="min-w-0">
                                                <div
                                                    className={`text-[15px] leading-6 ${
                                                        active
                                                            ? "font-semibold text-foreground"
                                                            : "font-medium text-foreground/90"
                                                    }`}
                                                >
                                                    {n.name}
                                                </div>
                                                {pre.length > 0 && (
                                                    <div className="mt-0.5 truncate text-xs text-muted-foreground">
                                                        先修 · {pre.join("、")}
                                                    </div>
                                                )}
                                            </div>
                                            <span className="shrink-0 pt-1 text-xs tabular-nums text-muted-foreground">
                                                {qCount.get(n.id) || 0} 题
                                            </span>
                                        </Link>
                                    </li>
                                );
                            })}
                        </ol>
                        <p className="mt-2 text-xs leading-relaxed text-muted-foreground lg:hidden">
                            缩进表示先修层级；点一行看详情。
                            {currentChapter === ALL ? "全部视图只画硬先修。" : "只显示本章内的关系。"}
                        </p>

                        {/* 桌面：关系图（高度随节点，不再留半屏空白） */}
                        <div className="hidden lg:block">
                            <div className="overflow-x-auto">
                                <KgGraph
                                    width={svgW}
                                    height={svgH}
                                    nodeW={NODE_W}
                                    nodes={graphNodes}
                                    edges={graphEdges}
                                    query={graphQuery}
                                />
                            </div>
                            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11px] text-muted-foreground">
                                <span className="inline-flex items-center gap-1.5">
                                    <svg width="22" height="6" aria-hidden="true">
                                        <line x1="0" y1="3" x2="22" y2="3" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.55" />
                                    </svg>
                                    硬先修（必须会）
                                </span>
                                <span className="inline-flex items-center gap-1.5">
                                    <svg width="22" height="6" aria-hidden="true">
                                        <line
                                            x1="0"
                                            y1="3"
                                            x2="22"
                                            y2="3"
                                            stroke="currentColor"
                                            strokeWidth="1.5"
                                            strokeOpacity="0.45"
                                            strokeDasharray="4 4"
                                        />
                                    </svg>
                                    软先修（会了更顺）
                                </span>
                                <span>左 → 右：先修在前</span>
                                <span className="ml-auto text-subtle-foreground">
                                    {currentChapter === ALL ? "全部视图只画硬先修" : "只显示本章内的关系"}
                                </span>
                            </div>
                        </div>
                    </section>

                    {/* 右栏：当前知识点（标题 → 主操作 → 说明 → 次要信息） */}
                    <aside
                        id="kg-detail"
                        className="scroll-mt-4 rounded-2xl border border-border/70 bg-card p-4 sm:p-5 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto"
                    >
                        {!selected ? (
                            <p className="text-sm text-muted-foreground">点中间任意一个知识点看详情。</p>
                        ) : (
                            <>
                                <div>
                                    <h2 className="text-xl font-semibold leading-snug tracking-tight">{selected.name}</h2>
                                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                                        <span className="rounded-full bg-secondary px-2 py-0.5">{gradeLabel(grade)}</span>
                                        {selectedTerm && (
                                            <span className="rounded-full bg-secondary px-2 py-0.5">{selectedTerm}</span>
                                        )}
                                        {selectedType && (
                                            <span className="rounded-full bg-secondary px-2 py-0.5">{selectedType}</span>
                                        )}
                                        <span className="px-1 tabular-nums">{qCount.get(selected.id) || 0} 道题</span>
                                    </div>
                                </div>

                                <div className="mt-4 grid grid-cols-2 gap-2">
                                    <Link
                                        href={`/kg/diagnose?target=${selected.id}`}
                                        className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-brand px-3 text-sm font-semibold text-brand-foreground transition-opacity hover:opacity-90"
                                    >
                                        诊断
                                        <span className="text-[11px] font-normal opacity-80">查根因</span>
                                    </Link>
                                    <Link
                                        href={`/kg/practice?topic=${selected.id}`}
                                        className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-border bg-background/50 px-3 text-sm font-medium text-foreground transition-colors hover:bg-accent"
                                    >
                                        练一练
                                        <span className="text-[11px] font-normal tabular-nums text-muted-foreground">
                                            {Math.min(4, qCount.get(selected.id) || 0)} 题
                                        </span>
                                    </Link>
                                </div>

                                {selected.description && (
                                    <p className="mt-4 text-sm leading-6 text-foreground/85">{selected.description}</p>
                                )}

                                {/* T3 · 最近练一练：只陈述事实（次数/对错/最近时间），样本少先提示，无数据不给 0/百分比 */}
                                <section className="mt-4 rounded-xl border border-border/60 bg-background/40 px-3.5 py-3">
                                    <div className="flex items-baseline justify-between gap-2">
                                        <h3 className="text-xs font-semibold tracking-wide text-muted-foreground">
                                            最近练一练
                                        </h3>
                                        {practiceSummary.lastAt && (
                                            <span className="text-[11px] text-muted-foreground">
                                                最近一次 {formatIsoDate(practiceSummary.lastAt)}
                                                {practiceSummary.stale ? "（较早）" : ""}
                                            </span>
                                        )}
                                    </div>
                                    {practiceSummary.total === 0 ? (
                                        <p className="mt-1.5 text-xs text-muted-foreground">还没练过这个知识点</p>
                                    ) : (
                                        <>
                                            <p className="mt-1.5 text-sm text-foreground/90">
                                                最近{" "}
                                                <span className="font-semibold tabular-nums">
                                                    {practiceSummary.total}
                                                </span>{" "}
                                                次：对{" "}
                                                <span className="font-semibold tabular-nums text-foreground">
                                                    {practiceSummary.correct}
                                                </span>{" "}
                                                次，错{" "}
                                                <span className="font-semibold tabular-nums text-foreground">
                                                    {practiceSummary.wrong}
                                                </span>{" "}
                                                次
                                            </p>
                                            {practiceSummary.smallSample && (
                                                <p className="mt-1 text-[11px] text-muted-foreground">
                                                    记录还少，先只看事实
                                                </p>
                                            )}
                                        </>
                                    )}
                                </section>

                                {(() => {
                                    const criteria = parseJson<string[]>(selected.masteryCriteria) || [];
                                    return criteria.length ? (
                                        <section className="mt-4 border-t border-border/60 pt-4">
                                            <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground">
                                                掌握标准
                                            </h3>
                                            <ul className="space-y-1.5">
                                                {criteria.map((c) => (
                                                    <li
                                                        key={c}
                                                        className="flex gap-2 text-[13px] leading-relaxed text-foreground/90"
                                                    >
                                                        <Check
                                                            className="mt-[3px] h-3.5 w-3.5 shrink-0 text-brand"
                                                            strokeWidth={2.5}
                                                        />
                                                        <span>{c}</span>
                                                    </li>
                                                ))}
                                            </ul>
                                        </section>
                                    ) : null;
                                })()}

                                {selectedPrereqs.length > 0 && (
                                    <section className="mt-4 border-t border-border/60 pt-4">
                                        <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground">
                                            先修 · 要先会
                                        </h3>
                                        <ul className="space-y-2.5">
                                            {selectedPrereqs.map((p) => (
                                                <li key={p.prerequisiteId} className="text-sm leading-snug">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <Link
                                                            href={link({ topic: p.prerequisiteId })}
                                                            className="font-medium text-foreground underline decoration-border underline-offset-[3px] transition-colors hover:decoration-brand"
                                                        >
                                                            {p.name}
                                                        </Link>
                                                        <span className="text-[10px] text-muted-foreground">
                                                            {p.strength === "hard" ? "硬先修" : "软先修"}
                                                        </span>
                                                    </div>
                                                    {p.reason && (
                                                        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                                                            {p.reason}
                                                        </p>
                                                    )}
                                                </li>
                                            ))}
                                        </ul>
                                    </section>
                                )}

                                {selectedDependents.length > 0 && (
                                    <section className="mt-4 border-t border-border/60 pt-4">
                                        <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground">
                                            它支撑的后续
                                        </h3>
                                        <div className="flex flex-wrap gap-1.5">
                                            {selectedDependents.map((p) => (
                                                <Link
                                                    key={p.topicId}
                                                    href={link({ topic: p.topicId })}
                                                    className="rounded-full bg-secondary px-2.5 py-1 text-[13px] text-foreground/85 transition-colors hover:bg-accent"
                                                >
                                                    {p.name}
                                                </Link>
                                            ))}
                                        </div>
                                    </section>
                                )}

                                {standards.length > 0 && (
                                    <details className="group mt-4 border-t border-border/60 pt-4">
                                        <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-semibold tracking-wide text-muted-foreground transition-colors hover:text-foreground [&::-webkit-details-marker]:hidden">
                                            <span>课标依据</span>
                                            <span className="flex items-center gap-1 text-[11px] font-normal">
                                                {standards.length} 条
                                                <span className="inline-block transition-transform group-open:rotate-90">
                                                    ›
                                                </span>
                                            </span>
                                        </summary>
                                        <ul className="mt-2 space-y-2.5 text-xs leading-relaxed">
                                            {standards.map((s) => (
                                                <li key={s.id}>
                                                    {s.text && <p className="text-foreground/80">{s.text}</p>}
                                                    <p className="mt-0.5 font-mono text-[10px] text-subtle-foreground">
                                                        {s.id}
                                                    </p>
                                                </li>
                                            ))}
                                        </ul>
                                    </details>
                                )}
                            </>
                        )}
                    </aside>
                </div>
            )}

            <footer className="border-t border-border/60 pt-4 text-[11px] leading-relaxed text-muted-foreground">
                数据版本 <span className="font-mono">{meta?.dataVersion || "未知"}</span>
                <span className="mx-1.5 text-border">|</span>
                上游数据为 AI 初稿、未经一线教师审核；先修关系与掌握标准只作线索，不作权威结论。
            </footer>
        </div>
    );
}
