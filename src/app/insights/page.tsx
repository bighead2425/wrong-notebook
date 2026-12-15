"use client";

/**
 * 【2026-10-01 新增，同日按他的设计答复改】**日积月累页**（`/insights`）。
 *
 * 他定的结构：左右两栏。左栏 = 条目清单（编号 `JLyyyymmddxxx`）+ **筛选**（年级/学期 + 学科多选 + 检索）；
 * 右栏 = 年级/学期 + 10 个学科按钮 + 大 md 编辑框 + 拍照 + **相关错题的错题卡**（他说"给卡比给二维码直接"）。
 *
 * ── 三个实现要点（都来自 2026-10-01 的设计答复）─────────────────────
 *  ① **图片不在列表里**：存储改正后图片在 `InsightPhoto` 表，选中某条时才单独取
 *     （列表查询完全不碰它 —— "字典不贴照片"）。
 *  ② **关联错题用题号**（`errorItemNo`）：题被删了条目还挂着题号；
 *     活题由接口按题号查回来（回收箱里的题会带 `inTrash` 标记）。
 *  ③ **错题卡不显示删除**（共享卡片不给 onTrash 就没有那个按钮）：
 *     在积累页点"删错题"人会发懵 —— 删除回错题本页做。
 *
 * 其余（编号由服务端发、data URL 存图、改动即存）见第一版的文件头。
 *
 * ── 【2026-10-02 他提的两件事】───────────────────────────────────────
 *  ① 「拍照」按钮 ⇒ 「图片」：接**主页那套**拍照/选图链路（DocScanner 拍摄/相册 →
 *     四角景深 + 原色/漂白/黑白 + 重拍/用原图 ⇒ ImageCropper 剪裁/橡皮擦/旋转/拉伸/
 *     平移/原图/取消/确认），成品只交给**当前这一条**（不送 AI、不送预处理）。
 *  ② 错题卡与**扫码页对齐**：`href={null}` 整卡不可点（防手机误触）、左上掌握度互换、
 *     右上等级循环、右下类型循环、左下打印深挖页（都即点即存）；卡下加「打开详情页」；
 *     卡上无删除按钮、卡下无复习结果栏（日积月累是积累，不是复习）。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { BackButton } from '@/components/ui/back-button';
import { MdEditor } from '@/components/md-editor';
import { apiClient } from '@/lib/api-client';
import { withBack } from "@/lib/back";
import { useLanguage } from '@/contexts/LanguageContext';
import { processImageFile } from '@/lib/image-utils';
import { GRADE_SEMESTER_OPTIONS } from '@/lib/grade-semester-options';
import { SUBJECT_OPTIONS, subjectLabel } from '@/lib/notebook-fields';
import { getSubjectHex } from '@/lib/subject-colors';
import { cleanMarkdown } from '@/lib/markdown-utils';
import { dayKey } from '@/lib/calendar-grid';
import { ErrorItemCard } from '@/components/error-item-card';
import { MarkdownRenderer } from '@/components/markdown-renderer';
import { QrScanDialog } from '@/components/qr-scan-dialog';
import { ScanVolumeView } from '@/components/scan-volume-view';
import { InsightScanView } from '@/components/insight-scan-view';
import { parsePageCode } from '@/lib/volume-code';
import { nextSubjectByAi } from '@/lib/insight-subject';
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { DocScanner, type DocScannerHandle } from '@/components/doc-scanner';
import { ImageCropper } from '@/components/image-cropper';
import { ImageZoomViewer } from '@/components/image-zoom-viewer';
import { cycleManageType } from '@/lib/manage-type';
// 【2026-10-19 如如】同词头 = 主附积累（左栏把同一个词的条目排在一起）
import { buildHeadwordList } from '@/lib/insight-headword';
// 【2026-10-15】掌握开关点一下变成什么（唯一实现在 level-settle.ts）
import { nextMasteryLevel } from '@/lib/level-settle';
// 【2026-10-12 需求第 2 条】手机端划一下就收 / 叫左栏（三个页面共用这一份）
import { usePanelSwipe } from '@/lib/use-panel-swipe';
import type { ErrorItem } from '@/types/api';
import {
    BookOpen,
    Check,
    ExternalLink,
    House,
    Image as ImageIcon,
    Layers,
    Link2,
    Loader2,
    PanelLeftClose,
    PanelLeftOpen,
    PenLine,
    Plus,
    Printer,
    QrCode,
    Save,
    Search,
    Sparkles,
    Trash2,
    X,
} from 'lucide-react';

interface InsightRow {
    id: string;
    code: string;
    dateKey: string;
    seq: number;
    gradeSemester: string | null;
    subject: string | null;
    content: string | null;
    errorItemNo: string | null;
    source: string | null;
    createdAt: string;
    /**
     * 【2026-10-13 他定的】`draft` = **暂存**（录入页按了暂存、等他整理或删除）/
     * `final` = 正式内容。这一页**要看得到草稿**并标出来，别处（打印 / 内阁）默认都不收。
     */
    status?: string | null;
    /**
     * 【2026-10-21】这条**有没有被印过**（是否被任何积累卷收录）。
     * 由 `/api/insights` 算好带回来 —— 判据与内阁"未打印的日积月累"同源。
     * 管理页在 `false` 的编号后面点一个红点。
     */
    printed?: boolean;
    /**
     * 【2026-10-19 如如】**词头** —— 正文第一行 `#### ` 的归一化值。
     * 有它 ⇒ 这条属于某个"词"（主附积累按词头成组）；
     * 空 ⇒ 摘抄 / 一段感受 / 一封信，**本来就没有"词"**，不参与分组。
     */
    headword?: string | null;
}

/** 选中的条目单独取详情时，接口额外给的（图片本体 + 活题） */
interface InsightDetail extends InsightRow {
    photo: string | null;
    /**
     * 【2026-10-13 第 6 条】**"入版"开关** —— 组成积累纸时这张图跟不跟着进去。
     *
     * 他原话："点中入版，则表示在组成积累纸的时候，这个图片是跟随进入的，
     *          如果这个按钮开关是关着的……在排版积累纸的时候，这个图片是不跟随进入的。"
     * ⇒ 关掉**不等于删图**（图还在库里、这里还看得见），只是**这一版纸不排它**。
     * ⚠️ 这一条**没有图**时后端给 `true`（与 schema 默认一致）⇒ 前端按 `!== false` 读。
     */
    photoIncludedInPrint?: boolean;
    /**
     * 【2026-10-19 第 4 条】扫码链出去的**别的积累**（"参见"）。
     * 一条可以链多条；只给编号 + 正文（右栏这块地方小）。
     */
    links?: { id: string; code: string; content?: string | null }[];
    question: ErrorItem | null;
}

/**
 * 【2026-10-09】列表接口的返回：多了 `nextCursor`。
 * 非 null ⇒ 还有更早的条目，拿它再要一页（滚到底自动加载，也可以点按钮）。
 */
interface InsightListResponse {
    insights: InsightRow[];
    questions: Record<string, ErrorItem>;
    nextCursor?: string | null;
    /**
     * 【2026-10-19 如如】**同词头共几条**（服务端 groupBy 算的，不是前端数当前页）。
     * 列表是游标翻页的，同词头的条目可能一半在这一页、一半在下一批 ——
     * 前端数出来的是"本页 2 条"，而她看到的是"这个词我记过 2 次"，两者不是一回事。
     * 键是 `headword`（归一化后的值），没有词头的条目不在里面。
     */
    headwordCounts?: Record<string, number>;
}

/**
 * 【2026-10-09】一次要多少条。
 *
 * 50 是"一屏多一点"的量。⚠️ 它是**单次**的批量，不是总量上限 ——
 * 往下翻多少页都行。这条接口原来**一次把全部条目拉回来**（还带着正文），
 * 条目越攒越多、打开就越慢；改成"一次一页"之后，**总量再多也不影响单次耗时**。
 */
const INSIGHT_PAGE_SIZE = 50;

/**
 * 拼列表查询串（**筛选一律在服务端**）。
 *
 * ⚠️ 抽成模块级函数而不是写在组件里：这样它没有闭包、不会随渲染换身份，
 *    用在哪个 `useCallback` 的依赖数组里都不会引起多余的重新请求。
 */
function insightListQuery(p: {
    grade: string;
    subjects: string[];
    q: string;
    cursor: string | null;
}): string {
    const qs = new URLSearchParams();
    qs.set('limit', String(INSIGHT_PAGE_SIZE));
    if (p.grade) qs.set('grade', p.grade);
    if (p.subjects.length) qs.set('subjects', p.subjects.join(','));
    if (p.q.trim()) qs.set('q', p.q.trim());
    if (p.cursor) qs.set('cursor', p.cursor);
    /**
     * 【2026-10-13】管理页**要看得到暂存条**（他："在日积月累·管理页中用标识标出
     * 等待后续整理（或删除）"）⇒ 这一页始终带 `drafts=1`；
     * 打印页/内阁不带 ⇒ 默认看不见草稿。
     */
    qs.set('drafts', '1');
    return qs.toString();
}

/**
 * 【2026-10-03 他要求】新建条目时**默认沿用上一次用的年级/学期**。
 * 原话："新建积累条目，年级/学期默认选为上次新建时的年级学期，这样就减少一次输入了。"
 *
 * ⚠️ 为什么用 `localStorage` 而不是"参考右栏当前值"：右栏的值会**跟着你看的那条走** ——
 *    你要是先翻了一条三年级的，再点新建，就会默认成三年级，那正是他要避免的。
 *    这里只记"**上次新建/保存时**用的那个"，与你在看哪条无关。
 * 取不到（隐私模式、清了缓存、第一次用）就当空，绝不报错。
 */
const LAST_GRADE_KEY = 'insight:lastGradeSemester';

function readLastGrade(): string {
    try {
        return window.localStorage.getItem(LAST_GRADE_KEY) || '';
    } catch {
        return '';
    }
}

function rememberGrade(value: string) {
    try {
        window.localStorage.setItem(LAST_GRADE_KEY, value);
    } catch {
        /* 隐私模式 / 禁用存储：忽略，不影响主流程 */
    }
}

export default function InsightsPage() {
    const { t, language } = useLanguage();
    const L = (zh: string, en: string) => (language === 'zh' ? zh : en);

    const [rows, setRows] = useState<InsightRow[]>([]);
    const [questions, setQuestions] = useState<Record<string, ErrorItem>>({});
    const [loading, setLoading] = useState(true);
    /** 【2026-10-09】还有更早的条目没拿（null = 已经到底了） */
    const [nextCursor, setNextCursor] = useState<string | null>(null);
    /**
     * 【2026-10-19 如如】同词头共几条（键 = 归一化词头）。
     * 只用来显示"同一个词 · N 条"这行小字；**不在前端数当前页**（跨页会数少）。
     */
    const [headwordCounts, setHeadwordCounts] = useState<Record<string, number>>({});
    /** 【2026-10-09】正在要下一页（防止滚到底时连发请求） */
    const [loadingMore, setLoadingMore] = useState(false);
    /** 列表滚动容器 + 底部哨兵（滚到哨兵露头就自动要下一页） */
    const listScrollRef = useRef<HTMLDivElement | null>(null);
    const listSentinelRef = useRef<HTMLDivElement | null>(null);

    // 筛选（他 2026-10-01 定的：年级学期 + 学科多选 + 检索；日期只排先后不筛）
    const [grade, setGrade] = useState('');
    const [subjectSet, setSubjectSet] = useState<Set<string>>(new Set());
    /**
     * 【2026-10-01 加】左栏（清单 + 筛选）**可隐藏**。
     * 他原话："对电脑端没有什么意义，但对手机这个功能是很有价值的 ——
     * 在手机里左右两栏会变成上下关系，左边内容多了以后……翻半天也翻不到后面。"
     * ⇒ 手机上是单列堆叠，隐藏左栏就直接落在编辑区；宽屏时右栏自动占满。
     */
    const [leftOpen, setLeftOpen] = useState(true);

    /**
     * 【2026-10-12 需求第 2 条】手机端：左栏上向左划 ⇒ 收起；右栏上向右划 ⇒ 叫回来。
     * 判据与"为什么用 touch 事件"见 `lib/use-panel-swipe.ts` 文件头。
     */
    const leftSwipe = usePanelSwipe({ onSwipeLeft: () => setLeftOpen(false) });
    const rightSwipe = usePanelSwipe({ onSwipeRight: () => setLeftOpen(true) });

    /**
     * 【2026-10-03 需求第 11 条】从**扫到的积累纸预览页**点圆圈跳过来时会带：
     *   · `?noleft=1`  ⇒ 一进来就**隐藏左栏**（他原话："显示该条目的右边栏、并隐藏左边栏"）；
     *   · `?back=<站内路径>` ⇒ 返回键**回到那张积累纸预览页**
     *     （他原话：点日积月累页左上角返回 ⇒ 回到这个带框和圆圈加号的预览页）。
     *
     * ⚠️ 与 `pick` 同一条路线：用 `window.location.search` **只在挂载后读一次**，
     *    不碰 `useSearchParams`（后者会把页面拖进 Suspense 边界，本项目正为此炸过构建，
     *    见 `next-build-conventions.test.ts`）。
     * ⚠️ `back` 来自地址栏，**必须校验是站内路径**（`/` 开头且不是 `//`）——
     *    否则它就是一个"想跳哪跳哪"的开放重定向口子（写法照抄 `error-items/[id]/page.tsx`）。
     */
    const [backTo, setBackTo] = useState<string | null>(null);
    useEffect(() => {
        const qs = new URLSearchParams(window.location.search);
        if (qs.get('noleft') === '1') setLeftOpen(false);
        const b = qs.get('back');
        if (b && b.startsWith('/') && !b.startsWith('//')) setBackTo(b);
    }, []);

    /**
     * 【2026-10-01 按他定的分工加】**勾选若干条 → 送入积累纸打印**。
     *
     * 他原话："让哪些日积月累组成积累纸就在**这个页面**决定；
     * 送到积累纸打印后，用那个页面管理生成过哪些积累纸。"
     * ⇒ 挑的活在这儿，"排成纸"的活在那边，两边不再互相越界。
     *
     * ⚠️ 这里**只发 id 过去**，不在这儿建卷 —— 建卷必须先量出每条的真实高度再分栏分页，
     *    而那套能力在打印页（要靠真正的 DOM 渲染）。详见打印页 `NewVolume` 的说明。
     */
    const [picked, setPicked] = useState<Set<string>>(new Set());
    const router = useRouter();

    const togglePick = (id: string) =>
        setPicked((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });

    /**
     * 【2026-10-19 空空】**组框前面那个勾** —— 一下把整组（框里所有条目）勾上或取消。
     *
     * 他原话："并在前面增加一个选择框，这个框如果点了选中（对号），选线框中所有的条目就全部选中。"
     *
     * 判据用"整组是否**已经全选**"：
     *   · 全选 ⇒ 点一下**全取消**（否则这个勾再也点不掉）；
     *   · 其他（一条没选 / 只选了一部分）⇒ **全选**。
     * ⇒ 只选了一部分时点一下是"补齐"，不是"清空"—— 那更符合"我想把这一组都拿去印"的意图。
     */
    const toggleGroupPick = (ids: string[]) =>
        setPicked((prev) => {
            const next = new Set(prev);
            const all = ids.every((id) => next.has(id));
            for (const id of ids) {
                if (all) next.delete(id);
                else next.add(id);
            }
            return next;
        });

    const sendToPrint = () => {
        if (picked.size === 0) return;
        // 按**左栏当前顺序**送过去（他挑的时候看到的就是这个顺序）
        const ordered = visible.map((r) => r.id).filter((id) => picked.has(id));
        router.push(`/insights/print?new=${ordered.join(',')}`);
    };
    const [query, setQuery] = useState('');

    const [currentId, setCurrentId] = useState<string | null>(null);
    /**
     * 【2026-10-09】把"选中的那条"本身也记一份。
     *
     * 列表改成"一次只加载一页"之后（见 `INSIGHT_PAGE_SIZE`），`rows` 里**可能没有**
     * 你正看着的那条：滚动加载过老条目、然后又改了筛选，新的一页只含最新的 50 条。
     * 只按 `rows.find` 算的话，右边编辑区会**突然变空**，而且
     * "有改动没保存"那个提醒也会失灵（没有 current ⇒ 判不出脏）——
     * 用户会以为这条丢了、甚至白白丢掉没保存的改动。
     * 所以留一份兜底：列表里找不到时，用记住的这份（保存后会同步刷新它，脏判断不会跑偏）。
     */
    const [selectedRow, setSelectedRow] = useState<InsightRow | null>(null);
    /** 选中那条的最新引用（给 `fetchList` 用：列表刷新时别把深链跳过来的那条冲掉） */
    const selectedRowRef = useRef<InsightRow | null>(null);
    selectedRowRef.current = selectedRow;
    const current = useMemo(
        () =>
            rows.find((r) => r.id === currentId) ??
            (selectedRow && selectedRow.id === currentId ? selectedRow : null),
        [rows, currentId, selectedRow],
    );

    // 编辑区状态
    const [gradeDraft, setGradeDraft] = useState('');
    const [subjectDraft, setSubjectDraft] = useState('');
    const [content, setContent] = useState('');
    const [photo, setPhoto] = useState<string | null>(null);
    /**
     * 【2026-10-19 空空第 3 条】**"参见"里点编号 ⇒ 弹对话框看那条的内容**。
     *
     * 他原话："每条关联的积累，可以点击积累号，跳出一个对话框，上面是那条积累的内容，
     *          但现在点击积累号后直接跳到目前右边栏的顶端，然后就没有了。"
     *
     * ── 为什么会"跳一下就没了"（真因）────────────────────────────────
     * 原来那个编号是 `<Link href="/insights?pick=JL…">`。**人已经在 `/insights` 上**，
     * 这是**同一个路由** ⇒ Next 走客户端跳转、**组件不重新挂载** ⇒
     * 读 `?pick=` 的那个 `useEffect(..., [])`（还带 `pickedRef` 一次性闸门）**根本不会重跑**
     * ⇒ 右栏什么都没换，只是 URL 多了个参数（浏览器还可能因为路由变化滚回顶部）。
     *
     * ⇒ 改成**就地弹框**：不跳路由、不打断她正在写的东西。
     *   想真去改那一条，框里给一个「在右栏打开」。
     */
    const [peekEntry, setPeekEntry] = useState<{ code: string; content: string | null } | null>(null);

    /* ── 【2026-10-19 空空第 2 条】右栏顶部的「扫码」与「整理」 ──────────────
     * 他要把管理页右栏和录入页"稍微一致起来"：左边年级/学科、右边两个动作。
     */
    /** AI 整理中（锁按钮，防重复提交） */
    const [aiBusy, setAiBusy] = useState(false);
    /** 整理前的原文 —— 整理是**覆盖式写入**，必须留一条退路（与录入页同一条规矩） */
    const [undoRaw, setUndoRaw] = useState<string | null>(null);
    /** 扫一扫弹层 */
    const [scanOpen, setScanOpen] = useState(false);
    /** 扫到卷 / 积累纸的页二维码 ⇒ 本页摊开那一张，等她点 */
    const [pickedVolume, setPickedVolume] = useState<{ code: string; kind: string } | null>(null);
    /** 关联成功/失败的一句轻提示（不弹 alert —— 扫码是连续动作，弹窗会打断） */
    const [relationNotice, setRelationNotice] = useState('');
    /**
     * 【2026-10-13 第 6 条】"入版"开关的当前值（默认开）。
     * ⚠️ 它**不参与"脏判断"**：开关是**点一下就立即存**的（与四圆点同一路数）——
     *    一个开关还要"按保存才生效"，他会以为开关坏了。
     */
    const [photoIncluded, setPhotoIncluded] = useState(true);
    /**
     * 【2026-10-19 第 4 条】这条积累**扫码链出去的**那几条（"参见"）。
     * 跟详情一起取（`GET /api/insights/[id]`），不在列表里 —— 列表不该背这些。
     */
    const [linkedEntries, setLinkedEntries] = useState<{ id: string; code: string; content?: string | null }[]>([]);
    /** 打开这条时**库里的**图片长什么样（脏判断的基准；改了图没保存 ⇒ photo !== loadedPhoto） */
    const [loadedPhoto, setLoadedPhoto] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    /**
     * 【2026-10-02 他要求】「拍照」⇒「图片」：接入**主页那套**拍照/选图链路。
     *
     * 原来这里是 `<input type="file" capture="environment">`，点到就拿原图 —— 没有四角景深、
     * 没有原色/漂白/黑白、没有剪裁。他要的是"我们有比较成熟的一套拍照、美化功能了，
     * 在这里可以直接调用功能，无非是加工完成后的图片送到哪里去的问题罢了"。
     * 于是**复用两个既有组件**串成一条链，不另写一套：
     *   ① DocScanner（`src/components/doc-scanner.tsx`，主页"拍照扫描"用的同一个）：
     *      拍摄 / 相册 → 四角景深、原色/漂白/黑白、重拍、用原图；
     *   ② ImageCropper（`src/components/image-cropper.tsx`，主页与错题本"添加"用的同一个）：
     *      剪裁 / 橡皮擦 / 旋转 / 拉伸 / 平移 / 原图 / 取消 / 确认；
     *   ③ 剪裁页点「确认」⇒ 成品图**只交给当前这一条日积月累**（`onPickPhoto`：
     *      压缩成 data URL 存草稿，保存时才进图片表）。
     *
     * ⚠️ 全程不送 AI、不进「预处理」栏 —— 这正是他说的"无非是加工完成后的图片送到哪里去"。
     */
    const scannerRef = useRef<DocScannerHandle | null>(null);
    /** DocScanner 交出的成品（object URL），交给 ImageCropper 继续加工 */
    const [croppingImage, setCroppingImage] = useState<string | null>(null);
    const [isCropperOpen, setIsCropperOpen] = useState(false);

    /**
     * 【2026-10-03 他要求】右栏那张配图**点开可放大阅览**（滚轮/双指缩放、拖动平移）。
     * 只是开一个覆盖全屏的浮层，**不动任何草稿状态** —— 他可能正改着这条，
     * 关掉浮层后编辑框里的内容、光标、未保存改动都还在原地。
     * 阅览组件复用"图片录入"那条链路上的看图手感，详见 `ImageZoomViewer` 的文件头。
     */
    const [isViewerOpen, setIsViewerOpen] = useState(false);

    const dirty =
        !!current &&
        (gradeDraft !== (current.gradeSemester ?? '') ||
            subjectDraft !== (current.subject ?? '') ||
            content !== (current.content ?? '') ||
            photo !== loadedPhoto);

    const fetchList = useCallback(
        async () => {
            setLoading(true);
            try {
                const res = await apiClient.get<InsightListResponse>(
                    `/api/insights?${insightListQuery({
                        grade,
                        subjects: [...subjectSet],
                        q: query,
                        cursor: null,
                    })}`,
                );
                setRows(() => {
                    const list = res.insights || [];
                    /**
                     * 【2026-10-09】深链跳过来的那条（`?pick=JL…`）可能**不在这一页里**。
                     * 列表整体替换时会把它冲掉 ⇒ "跳过来却看不见那一条"。
                     * 所以：不在就把它留在最前面。
                     * ⚠️ 用 ref 读它（不进依赖数组）：否则一选中就会触发一次重新拉取，来回抖。
                     */
                    const keep = selectedRowRef.current;
                    if (keep && !list.some((r) => r.id === keep.id)) return [keep, ...list];
                    return list;
                });
                setQuestions(res.questions || {});
                setNextCursor(res.nextCursor ?? null);
                setHeadwordCounts(res.headwordCounts || {});
                return res.insights || [];
            } catch (error) {
                console.error(error);
                return [];
            } finally {
                setLoading(false);
            }
        },
        [grade, subjectSet, query],
    );

    useEffect(() => {
        fetchList();
    }, [fetchList]);

    /**
     * 【2026-10-09】滚到底／点按钮 ⇒ 再要一页，**追加**在后面（不替换）。
     *
     * ⚠️ 追加前按 id 去重：翻页期间你自己可能刚新建了一条（它排在最新，
     *    会把上一页的最后一条挤到下一页 ⇒ 发回来两次）。
     */
    const loadMoreInsights = useCallback(async () => {
        if (!nextCursor || loadingMore) return;
        setLoadingMore(true);
        try {
            const res = await apiClient.get<InsightListResponse>(
                `/api/insights?${insightListQuery({
                    grade,
                    subjects: [...subjectSet],
                    q: query,
                    cursor: nextCursor,
                })}`,
            );
            setRows((prev) => {
                const seen = new Set(prev.map((r) => r.id));
                return [...prev, ...(res.insights || []).filter((r) => !seen.has(r.id))];
            });
            setQuestions((prev) => ({ ...prev, ...(res.questions || {}) }));
            setNextCursor(res.nextCursor ?? null);
            setHeadwordCounts((prev) => ({ ...prev, ...(res.headwordCounts || {}) }));
        } catch (error) {
            console.error(error);
        } finally {
            setLoadingMore(false);
        }
    }, [nextCursor, loadingMore, grade, subjectSet, query]);

    /**
     * 【2026-10-09】滚到底自动加载下一页（他说的"上拉显示更多"）。
     *
     * ⚠️ `root` 必须是**列表自己的滚动容器**（`max-h-[62vh] overflow-y-auto` 那个框；
     *    手机上是 `45vh`），
     *    用默认视口当 root 的话这个框永远"在视口里"，哨兵会被认为一直可见 ⇒ 一进页面全拉下来。
     * ⚠️ 不支持 `IntersectionObserver` 的老浏览器也不会出事：下面的按钮一直都在。
     */
    useEffect(() => {
        const root = listScrollRef.current;
        const target = listSentinelRef.current;
        if (!root || !target || !nextCursor) return;
        if (typeof IntersectionObserver === 'undefined') return;
        const io = new IntersectionObserver(
            (entries) => {
                if (entries.some((e) => e.isIntersecting)) void loadMoreInsights();
            },
            { root, rootMargin: '120px' },
        );
        io.observe(target);
        return () => io.disconnect();
    }, [nextCursor, loadMoreInsights]);

    /** 选中某条 ⇒ 单独取详情（**图片在这里才取**，列表不背） */
    useEffect(() => {
        if (!current) return;
        let alive = true;
        setLoadedPhoto(null);
        apiClient
            .get<InsightDetail>(`/api/insights/${current.id}`)
            .then((d) => {
                if (!alive) return;
                setGradeDraft(d.gradeSemester ?? '');
                setSubjectDraft(d.subject ?? '');
                setContent(d.content ?? '');
                setLoadedPhoto(d.photo ?? null);
                setPhoto(d.photo ?? null);
                /** 【2026-10-13 第 6 条】入版开关跟着这一条走（没图时后端给 true） */
                setPhotoIncluded(d.photoIncludedInPrint !== false);
                /** 【2026-10-19 第 4 条】扫码链出去的那几条 */
                setLinkedEntries(d.links ?? []);
                /**
                 * 【2026-10-19 第 2 条】换了一条 ⇒ 把上一条留下的两样东西清掉：
                 *  · `undoRaw`：那是**上一条**整理前的原文，留着会让"撤回原样"把这一条写成别的；
                 *  · `relationNotice`：那是上一条的关联结果，留在这一条上会误导。
                 */
                setUndoRaw(null);
                setRelationNotice('');
            })
            .catch((error) => console.error(error));
        return () => {
            alive = false;
        };
    }, [current?.id]); // eslint-disable-line react-hooks/exhaustive-deps

    /** 新建：编号由服务端发（日期段用**本地日期**） */
    const createOne = async () => {
        // 默认沿用上次用的年级/学期（见 LAST_GRADE_KEY 的说明）；没有就空着
        const inheritGrade = readLastGrade();
        try {
            const created = await apiClient.post<InsightRow>('/api/insights', {
                dateKey: dayKey(new Date()),
                gradeSemester: inheritGrade || null,
                subject: subjectDraft || null,
                content: '',
                source: 'page',
            });
            setRows((prev) => [created, ...prev]);
            // 右栏也切到继承值：否则界面上显示空、库里却有值，他一看就以为没生效
            setGradeDraft(inheritGrade);
            setSelectedRow(created);
            setCurrentId(created.id);
            /**
             * 【2026-10-13】新建的这条**没有图** ⇒ 开关回到默认「入版」。
             * ⚠️ 不重置的话它会**沿用上一条的值**（上一条关了入版，新的一条也显示关着），
             *    而库里新行其实是默认开 —— 界面与库不一致，他一看就以为没生效。
             */
            setPhotoIncluded(true);
        } catch (error) {
            console.error(error);
            alert(t.common?.messages?.saveFailed || 'Create failed');
        }
    };

    /** 切条目：有未保存改动先问一句（**不静默丢**） */
    const selectRow = (id: string) => {
        if (id === currentId) return;
        if (dirty && !confirm(L('这条有改动还没保存，要放弃吗？', 'Unsaved changes will be lost. Continue?'))) {
            return;
        }
        setCurrentId(id);
        /**
         * 【2026-10-19 空空拍板第 1 条】**手机上选中一条 ⇒ 自动收起选择区**。
         *
         * 他原话："我同意你的建议，先试试看选择区的收起功能如何，如果好用以后坚持，如果不好用再改。"
         * ⇒ 这是**试运行**，不是定论。要退回"选中后也不收起"，删掉下面这四行即可。
         *
         * 桌面端不收：那边左右并排，收起左栏等于把半屏空着（没有收益）。
         * ⚠️ 用 `matchMedia` 一次性判断当前窄不窄，**不用 state**：这不是要跟着窗口变化
         *    重渲染的东西，收不收只取决于"点下去那一刻是不是手机"。
         */
        if (typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches) {
            setLeftOpen(false);
        }
    };

    /**
     * 【2026-10-01 加】从**错题详情页**的「去日积月累页看全文 / 配图」跳过来时会带 `?pick=JL…`
     * ⇒ 到了这里要**直接选中那一条**（他原话："并没有显示出这道题关联的日积月累内容。
     * 这个关联还不紧密"）。清单加载完再比对编号，选中后也只选一次（`pickedRef`）。
     *
     * ⚠️ 用 `window.location.search` 而**不是** `useSearchParams`：后者会把页面拖进
     *    Suspense 边界（本项目 2026-10-01 正因漏包 Suspense 炸过构建，
     *    见 `next-build-conventions.test.ts`）。这里只需"挂载后读一次"，
     *    不需要响应 URL 变化 —— 正是 `window.location` 的适用场景（`/scan`、`/review-volumes` 同）。
     */
    /**
     * 【2026-10-19 真真】**按编号把一条取回来并选中** —— 抽出来给两处共用：
     *   ① 深链 `?pick=JL…`（错题详情页 / 回录流程跳过来）；
     *   ② 「参见」对话框里那个「在右栏打开」。
     *
     * ⚠️ 为什么不用"在 `rows` 里 find"：列表一次只加载 50 条，跳过来的**多半是老条目**
     *    ⇒ 找不到就静默失效（页面开了、什么都没选中，用户以为链接坏了）。
     *    取回来之后**插到列表最前面**，这样"跳过来看的那条"就在眼前。
     */
    const openByCode = useCallback(async (code: string) => {
        try {
            const res = await apiClient.get<InsightListResponse>(
                `/api/insights?limit=1&codes=${encodeURIComponent(code.toUpperCase())}`,
            );
            const hit = (res.insights || [])[0] ?? null;
            if (!hit) return;
            setRows((prev) => (prev.some((r) => r.id === hit.id) ? prev : [hit, ...prev]));
            setSelectedRow(hit);
            setCurrentId(hit.id);
        } catch (e) {
            console.error(e);
        }
    }, []);

    const pickedRef = useRef(false);
    useEffect(() => {
        if (pickedRef.current) return;
        const pick = new URLSearchParams(window.location.search).get('pick');
        pickedRef.current = true;
        if (!pick) return;
        void openByCode(pick);
        // 只在挂载时跑一次：这段读的是 URL，不随列表/筛选变化
    }, [openByCode]);

    /**
     * 【2026-11-19】错题详情页「同词头」小字跳过来带 `?word=<词头>` ⇒ 填进搜索框。
     *
     * 为什么用搜索框而不是新增"词头过滤"状态：管理页本来就把同词头排成一组
     * （`buildHeadwordList`），搜索命中整组后它们自动挨在一起 —— 现有的两样东西
     * （搜索框 + 分组渲染）拼起来就是"看这个词的全部积累"，不需要第三样。
     * API 那边 `q` 也匹配词头列（按归一化键），组员不会因显示写法带标点而漏掉。
     * 搜索框里看得见这个词，清空即回全量 —— 不加"清除词头"之类的专属 UI。
     *
     * ⚠️ 与 `pick` 无冲突：`openByCode` 按编号单独取回并插到最前，不受搜索过滤影响。
     * ⚠️ 和 `noleft`/`back` 同一条路线：`window.location.search` 只在挂载后读一次，
     *    不碰 `useSearchParams`（会把页面拖进 Suspense 边界，本项目正为此炸过构建）。
     */
    useEffect(() => {
        const w = new URLSearchParams(window.location.search).get('word');
        if (w) setQuery(w);
        // 只在挂载时跑一次：这段读的是地址栏这个外部状态，无 state/props 可推
        // （同上方 noleft/back 的写法；不碰 useSearchParams，见那边的说明）
    }, []);

    /**
     * 【2026-10-13】保存这一条 —— 抽出来是为了让「保存」与「定稿」走**同一条 PATCH**。
     *
     * ⚠️ 之所以必须抽：这两者的差别**只有一个 `status`**。要是各写一遍，
     *    迟早出现"保存时存了 A、定稿时漏了 B"这种两处不一致（这个项目踩过好几次）。
     *
     * @param extra 额外的字段（定稿时传 `{ status: 'final' }`）—— 普通保存不传
     */
    const persist = async (extra: Record<string, unknown> = {}) => {
        if (!current) return;
        setSaving(true);
        try {
            const updated = await apiClient.patch<InsightRow>(`/api/insights/${current.id}`, {
                gradeSemester: gradeDraft || null,
                subject: subjectDraft || null,
                content,
                photo,
                ...extra,
            });
            setRows((prev) => prev.map((r) => (r.id === updated.id ? { ...r, ...updated } : r)));
            // 兜底那份也要刷新 —— 它不在列表里时，脏判断靠的就是它（见 selectedRow 的说明）
            setSelectedRow((prev) => (prev && prev.id === updated.id ? { ...prev, ...updated } : prev));
            setLoadedPhoto(photo);
            // 记住这次用的年级/学期，供下一次"新建"默认（他要求的"减少一次输入"）
            rememberGrade(gradeDraft);
        } catch (error) {
            console.error(error);
            alert(t.common?.messages?.saveFailed || 'Save failed');
        } finally {
            setSaving(false);
        }
    };

    const save = () => persist();

    /**
     * 【2026-10-13】把**暂存条**（`status='draft'`）定稿 —— 顺带把这一屏的改动一起存。
     *
     * 为什么非有不可：这一页原来的「保存」**不传 status**，所以暂存条在这里改完再存
     * **仍然是草稿** ⇒ 它会永远卡在「待整理」，打印页和内阁也永远看不见它
     * —— 一个我自己挖出来的死结。他第 4 条的原话是
     * "在日积月累·管理页中用标识标出等待后续整理（或删除）" ⇒ **整理完要能定稿**。
     */
    const finalizeDraft = () => persist({ status: 'final' });

    /* ── 【2026-10-19 空空第 2 条】右栏那两个动作：扫码关联 / AI 整理 ───────── */

    /**
     * 只刷新**关系**（相关错题 + 参见），**不碰正文/年级/学科**。
     *
     * ⚠️ 为什么不能直接复用那个"选中某条就拉详情"的 effect：它会把 `content` 一起写回，
     *    而她可能正在编辑、还没保存 —— 关联一道题不该顺手把她写了一半的东西冲掉。
     */
    const refreshRelations = useCallback(async (id: string) => {
        try {
            const d = await apiClient.get<InsightDetail>(`/api/insights/${id}`);
            if (d.question) {
                const no = d.question.source;
                if (no) setQuestions((prev) => ({ ...prev, [no]: d.question as ErrorItem }));
            }
            setLinkedEntries(d.links ?? []);
        } catch (e) {
            console.error(e);
        }
    }, []);

    /**
     * 【2026-10-19 第 2 条】「整理」—— 与录入页同一套：把正文整理成卡片，**填进编辑框**。
     *
     * ⚠️ 整理完**不自动保存**：她还要看一眼、可能改，再按「保存」。
     *    （录入页那边也是这个规矩 —— AI 写的东西不能绕过她直接落库。）
     * ⚠️ 覆盖式写入 ⇒ 原文留一份，给「撤回原样」。
     */
    const runAi = async () => {
        if (!content.trim() || aiBusy || !current) return;
        setAiBusy(true);
        try {
            const res = await apiClient.post<{ note?: string; subject?: string | null }>('/api/insights/ai', {
                content,
                subject: subjectDraft || null,
                ...(current.errorItemNo ? { errorItemNo: current.errorItemNo } : {}),
            });
            const note = (res?.note ?? '').trim();
            if (!note) throw new Error('empty');
            setUndoRaw(content);
            setContent(note);
            /** 学科：与录入页同一条规则（AI 判出的可以覆盖已选的，但"其他"不覆盖） */
            const next = nextSubjectByAi(subjectDraft, res?.subject);
            if (next) setSubjectDraft(next);
        } catch (e) {
            console.error(e);
            alert(L('整理没成功，再试一次。', 'Could not tidy it. Try again.'));
        } finally {
            setAiBusy(false);
        }
    };

    /**
     * 把当前这条关联到一道题（扫深挖纸、或从卷页点了某题）。
     * ⚠️ 服务端对"一题一条"有唯一约束 ⇒ 那道题已经有积累了会回 400，
     *    这里把那句话**原样显示**（比"保存失败"有用得多）。
     */
    const linkQuestionNo = async (no: string) => {
        if (!current) return;
        try {
            await apiClient.patch(`/api/insights/${current.id}`, { errorItemNo: no });
            setRows((prev) => prev.map((r) => (r.id === current.id ? { ...r, errorItemNo: no } : r)));
            setSelectedRow((prev) => (prev && prev.id === current.id ? { ...prev, errorItemNo: no } : prev));
            await refreshRelations(current.id);
            setRelationNotice(L(`已关联到这道题：${no}`, `Linked to ${no}`));
        } catch (e) {
            console.error(e);
            const detail = (e as { data?: { error?: string; message?: string } })?.data;
            setRelationNotice(
                detail?.error ||
                    detail?.message ||
                    L('没关联上（这道题可能已经有积累了）', 'Could not link — the question may already have an entry'),
            );
        }
    };

    /** 扫到一个码：先试卷/积累纸的页号，不是就当题号查（与录入页同一条判断顺序） */
    const handleQrCode = async (code: string) => {
        setScanOpen(false);
        const page = parsePageCode(code);
        if (page) {
            setPickedVolume({ code: page.pageCode, kind: page.kind });
            return;
        }
        try {
            const res = await apiClient.get<{ found: boolean; item?: { source?: string | null } }>(
                `/api/scan?no=${encodeURIComponent(code)}`,
            );
            const no = res.item?.source;
            if (!res.found || !no) {
                setRelationNotice(L(`没找到这个码对应的题：${code}`, `No question found for ${code}`));
                return;
            }
            await linkQuestionNo(no);
        } catch (e) {
            console.error(e);
            setRelationNotice(L('查询失败，再扫一次试试。', 'Lookup failed. Try scanning again.'));
        }
    };

    /** 积累纸上点了某一条 ⇒ 给它和当前这条建一条「参见」链接（可以多条） */
    const linkInsightToCurrent = async (code: string) => {
        setPickedVolume(null);
        if (!current) return;
        try {
            await apiClient.post(`/api/insights/${current.id}/links`, { codes: [code] });
            await refreshRelations(current.id);
            setRelationNotice(L(`已链上：${code}`, `Linked: ${code}`));
        } catch (e) {
            console.error(e);
            setRelationNotice(L('没链上，再试一次。', 'Could not link. Try again.'));
        }
    };

    /** 取消一条「参见」（连错了要能撤） */
    const unlinkInsight = async (code: string) => {
        if (!current) return;
        try {
            await apiClient.post(`/api/insights/${current.id}/links`, { codes: [code], action: 'remove' });
            await refreshRelations(current.id);
        } catch (e) {
            console.error(e);
        }
    };

    /**
     * 【2026-10-13 第 6 条】点「入版」开关 —— **立即落库**（不经过"保存"）。
     *
     * 为什么不等"保存"：开关是**开关**，点一下就该变。要按保存才生效，
     * 他会以为开关坏了（与四圆点改一格即存、类型轮转点一下就存同一套手感）。
     * 失败照旧**还原 + 提示**（这个项目从不静默吞失败）。
     */
    const togglePhotoIncluded = async () => {
        if (!current) return;
        const next = !photoIncluded;
        setPhotoIncluded(next);
        try {
            await apiClient.patch(`/api/insights/${current.id}`, { photoIncludedInPrint: next });
        } catch (error) {
            console.error(error);
            setPhotoIncluded(!next);
            alert(t.common?.messages?.saveFailed || 'Save failed');
        }
    };

    const discard = () => {
        if (!current) return;
        setGradeDraft(current.gradeSemester ?? '');
        setSubjectDraft(current.subject ?? '');
        setContent(current.content ?? '');
        setPhoto(loadedPhoto);
    };

    const remove = async () => {
        if (!current) return;
        if (!confirm(L(`删除「${current.code}」？删了就没了。`, `Delete ${current.code}?`))) return;
        try {
            await apiClient.delete(`/api/insights/${current.id}`);
            setRows((prev) => prev.filter((r) => r.id !== current.id));
            setCurrentId(null);
        } catch (error) {
            console.error(error);
            alert(t.common?.messages?.deleteFailed || 'Delete failed');
        }
    };

    /**
     * 成品图落地：就地压缩成 data URL（本次会话先存草稿，保存时才进图片表）。
     * 返回是否成功 —— 剪裁页据此决定**关不关**（失败要留在原地让人重试，不静默丢编辑成果）。
     */
    const onPickPhoto = async (file: File | undefined): Promise<boolean> => {
        if (!file) return false;
        try {
            const dataUrl = await processImageFile(file);
            setPhoto(dataUrl);
            return true;
        } catch (error) {
            console.error(error);
            alert(L('这张图读不出来，换一张试试', 'Could not read that image'));
            return false;
        }
    };

    /** DocScanner 拍摄/选图完成 ⇒ 把成品交给剪裁页（而不是像主页那样送 AI） */
    const handleScanComplete = (blob: Blob) => {
        const url = URL.createObjectURL(blob);
        setCroppingImage(url);
        setIsCropperOpen(true);
    };

    /**
     * 剪裁页「确认」⇒ 成品进**当前这一条**。
     * 只有真正读进 `photo` 才关剪裁页 —— 失败时画布与编辑状态原地保留，可直接再点一次「确认」。
     */
    const handleCropComplete = async (blob: Blob) => {
        const file = new File([blob], 'insight.jpg', { type: 'image/jpeg' });
        const ok = await onPickPhoto(file);
        if (ok) setIsCropperOpen(false);
    };

    /** 学科多选：点一下选中（可组合），再点取消 */
    const toggleSubject = (key: string) => {
        setSubjectSet((prev) => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });
    };

    const visible = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return rows;
        return rows.filter(
            (r) => r.code.toLowerCase().includes(q) || (r.content || '').toLowerCase().includes(q),
        );
    }, [rows, query]);

    /**
     * 【2026-10-19 如如】左栏的排法：**同一个词头的条目挨在一起**。
     *
     * 这是"个人词典"那个比喻落到界面上的第一步 —— 词典里一个词只有一处，
     * 不同时期写的理解都排在它下面，不是散在整本里。
     *
     * ⚠️ 只在**当前已加载的条目**里分组。同词头的条目跨页时，这一页只显示这几条，
     *    但"同一个词 · N 条"里的 N 是**服务端算的全量**（`headwordCounts`），
     *    所以那个数字是准的 —— 不会出现"本页 2 条就说 2 次"的假话。
     */
    const listEntries = useMemo(() => buildHeadwordList(visible), [visible]);

    /**
     * 左栏里的一行 —— **散条和组内条目共用这一份**。
     *
     * 抽出来的理由：同词头分组只是"外面多一圈框"，条目本身一个字都不该变。
     * 两处各写一份的话，改一处的样式另一处就不跟了（这种"看起来一样、其实两份"的
     * 分叉在这个项目里已经踩过好几次）。
     */
    function renderRow(r: InsightRow) {
        const active = r.id === currentId;
        const preview = cleanMarkdown((r.content || '').split('\n')[0] || '');
        const checked = picked.has(r.id);
        return (
            <div
                key={r.id}
                className={`flex w-full items-start gap-2 rounded-lg border px-2.5 py-2 transition-colors ${
                    active ? 'border-primary bg-accent/60' : 'hover:bg-accent/30'
                }`}
            >
                {/* 【2026-10-01】勾选（送去排积累纸用）。
                    ⚠️ checkbox 放在 button **外面** —— "勾选"和"点开编辑"
                    是两个互不相干的动作，嵌套在一起会互相打架。 */}
                <input
                    type="checkbox"
                    className="mt-0.5 shrink-0"
                    checked={checked}
                    onChange={() => togglePick(r.id)}
                    title={L('勾上，之后可以送去排积累纸', 'Pick to print later')}
                />
                <button
                    type="button"
                    onClick={() => selectRow(r.id)}
                    className="min-w-0 flex-1 text-left"
                >
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold">{r.code}</span>
                        {/**
                         * 【2026-10-21 空空】**没印过的，编号后面点一个红点。**
                         * 他原话："就在没有打印的积累条目号后面显示一个红色的圆点。"
                         * 判据来自 `/api/insights` 的 `printed`（是否被任何积累卷收录），
                         * 与内阁任务卡同一个来源。
                         */}
                        {r.printed === false && (
                            <span
                                aria-label={L('还没印过', 'Not printed yet')}
                                title={L('还没印过', 'Not printed yet')}
                                className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-red-500"
                            />
                        )}
                        {/* 【2026-10-13】暂存条一眼认出来 ——
                            他："在管理页中用标识标出等待后续整理（或删除）" */}
                        {r.status === 'draft' && (
                            <Badge variant="secondary" className="px-1 py-0 text-xs">
                                {L('待整理', 'Draft')}
                            </Badge>
                        )}
                        {r.errorItemNo && (
                            <Badge variant="outline" className="px-1 py-0 text-xs">
                                {L('题', 'Q')} {r.errorItemNo}
                            </Badge>
                        )}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                        <span>{r.gradeSemester || L('未设年级', 'no grade')}</span>
                        <span>·</span>
                        <span>{subjectLabel(r.subject)}</span>
                    </div>
                    {preview && (
                        <div className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                            {preview}
                        </div>
                    )}
                </button>
            </div>
        );
    }

    /** 右栏要出的错题卡（关联题号 → 活题；回收箱里的题卡片会带提示） */
    const linkedQuestion: ErrorItem | null =
        current?.errorItemNo && questions[current.errorItemNo]
            ? (questions[current.errorItemNo] as ErrorItem)
            : null;

    /**
     * 错题卡上的"即点即存"：乐观更新 → 发请求 → 失败弹提示并**拉回真实数据**。
     * 与扫码页 `ScanItemPanel`（`src/components/scan-item-panel.tsx`）同一条规矩 ——
     * 失败绝不静默。
     *
     * ⚠️ 这里改的是**那道错题**（ErrorItem：掌握度 / 等级 / 类型），不是日积月累条目本身。
     *    他原话："点击错题卡左上角的待复习或已掌握，两者可以互换并保存到数据库"。
     *    条目自己的字段（年级 / 学科 / 正文 / 图）仍走上面的 `save()`。
     */
    const patchQuestion = async (
        body: Record<string, unknown>,
        optimistic: Partial<ErrorItem>,
    ) => {
        const no = current?.errorItemNo;
        const prev = no ? questions[no] : undefined;
        if (!no || !prev) return;
        setQuestions((q) => ({ ...q, [no]: { ...prev, ...optimistic } }));
        try {
            await apiClient.put(`/api/error-items/${prev.id}`, body);
        } catch (error) {
            console.error(error);
            alert(t.common?.messages?.updateFailed || 'Update failed');
            // 回滚：点之前那一份原样放回去，画面不留假象
            setQuestions((q) => ({ ...q, [no]: prev }));
        }
    };

    /** 进错题详情页时带上"从哪来" ⇒ 详情页返回键回到**这一条**（与原卡片那条链接等义） */
    const questionDetailHref =
        current && linkedQuestion
            ? `/error-items/${linkedQuestion.id}?back=${encodeURIComponent(
                  `/insights?pick=${current.code}`,
              )}`
            : null;

    /** 拍照链路的 object URL 用完即回收（换一张 / 卸载时）—— 与主页同一处理 */
    useEffect(() => {
        return () => {
            if (croppingImage) URL.revokeObjectURL(croppingImage);
        };
    }, [croppingImage]);

    return (
        <main className="min-h-screen">
            {/* 顶栏 */}
            <div className="border-b bg-background">
                <div className="mx-auto flex w-full max-w-[1400px] flex-wrap items-center gap-2 px-4 py-3 md:px-8">
                    {/* 【2026-10-03 需求第 11 条】返回键去哪看 `?back=`：
                        从积累纸预览页跳来的要**退回那张纸**，平时还是回主页。
                        （`backTo` 已在挂载时校验过是站内路径。） */}
                    <BackButton fallbackUrl={backTo || "/"} className="shrink-0" />
                    {/* 【2026-10-13】标题加上「· 管理」——
                        他自己就是这么叫这一页的（原话："原日积月累页，现在我叫其『日积月累·管理』页"）。
                        录入已经搬到 `/insights/write`（进门就写），这一页的职责只剩**管**，
                        标题不写清楚，他会以为"日积月累"有两页是同一个东西。 */}
                    <h1 className="min-w-0 truncate text-base font-semibold sm:text-lg">{L('日积月累 · 管理', 'Takeaways · Manage')}</h1>
                    {/* 【2026-10-01 加】隐藏 / 显示左栏（手机上价值最大 —— 见 leftOpen 的说明）。
                        【2026-10-12 需求第 3 条】从右上角挪到**标题后面**：它管的是左栏，
                        站在左栏这一侧才找得到（与打印预览页、复练卷页同一版式）。 */}
                    <Button
                        variant="outline"
                        size="icon"
                        title={
                            leftOpen
                                ? L('隐藏左栏（手机上看编辑区更省事）', 'Hide the list')
                                : L('显示左栏', 'Show the list')
                        }
                        onClick={() => setLeftOpen((v) => !v)}
                    >
                        {leftOpen ? (
                            <PanelLeftClose className="h-4 w-4" />
                        ) : (
                            <PanelLeftOpen className="h-4 w-4" />
                        )}
                    </Button>
                    {/* 【2026-10-13 他重新定位】日积月累**不绑定题**，是一本笔记：
                        教科书、教辅、课堂一句话、同学一句话、自己想到的都能进。
                        旧文案（"从错题里攒下来的一句话"）把入口写窄了，他 10-13 特意纠正过。 */}
                    <span className="hidden text-xs text-muted-foreground sm:inline">
                        {L(
                            '攒下来的都在这里：错题里的、书上划的、课上听到的、自己想到的',
                            'Everything you collected — from mistakes, books, class, or your own head',
                        )}
                    </span>
                    <span className="flex-1" />
                    {/**
                     * 【2026-10-19 空空第 5 条】手机上这排按钮**折到第二行**、靠右对齐。
                     *
                     * 他原话："在手机端，将右上角的新建到返回主页按钮，折行到下面，
                     *          现在手机端都挤在一起，实在是难看至极。"
                     *
                     * 做法：父容器 `flex-wrap` + 这一组在 `md` 以下 `w-full`（强制换行）、
                     * `justify-end`（贴右）、上面一条细分隔线（跟第一行的标题分开）。
                     * 桌面端（md 以上）仍然是原来的一行，一点没变。
                     *
                     * ⚠️ 之所以是"整组一起换行"而不是"逐个挤下去"：逐个换行会出现
                     *    "新建在上一行末尾、返回在下一行开头"这种更难看的断层。
                     */}
                    <div className="flex items-center gap-2 max-md:w-full max-md:justify-end max-md:border-t max-md:pt-2">
                    {/* 【2026-10-02 他要求】窄屏/手机上**只留图标**（文字藏起来）——
                        "当浏览器变窄，或者在手机端屏幕比较窄的时候，右上角的新建按钮，
                        文字隐藏，只留前面的加号既可"。打印按钮同样处理。 */}
                    <Button size="sm" onClick={createOne} title={L('新建', 'New')}>
                        <Plus className="h-4 w-4 sm:mr-1.5" />
                        <span className="hidden sm:inline">{L('新建', 'New')}</span>
                    </Button>
                    {/* 【2026-10-13】回**录入页**的入口 —— 他要的那条环："进门就录入，
                        从录入到管理和打印，管理返回录入" ⇒ 管理页必须能再回去写。
                        （页内的「新建」保留：那是"顺手记一条"，不动位置。） */}
                    {/* 【2026-11-04 审计 D3】带 back —— 否则从写页返回直接回主页 */}
                    <Link href={withBack("/insights/write")}>
                        <Button variant="outline" size="sm" title={L('去录入页（进门就写的那一页）', 'Go to the writing page')}>
                            <PenLine className="h-4 w-4 sm:mr-1.5" />
                            <span className="hidden sm:inline">{L('去写', 'Write')}</span>
                        </Button>
                    </Link>
                    {/* 【2026-10-19 如如】**读**的那一页 —— 单栏、没筛选器、没编辑框。
                        管理页是"查"的工具，`/insights/read` 才是"读"的书（两个视角，同一批数据）。 */}
                    <Link href="/insights/read">
                        <Button variant="outline" size="sm" title={L('像翻书一样往下读', 'Read through them like a book')}>
                            <BookOpen className="h-4 w-4 sm:mr-1.5" />
                            <span className="hidden sm:inline">{L('读', 'Read')}</span>
                        </Button>
                    </Link>
                    {/* 【2026-10-01 第三轮】**打印另开一屏**（他担心的对）：
                        编辑与打印是两种状态（未保存的改动、量高、分页、页码），
                        硬塞进同一个右栏久了必然互相打架。 */}
                    <Link href="/insights/print">
                        <Button variant="outline" size="sm" title={L('把挑出来的条目排成积累纸印出来', 'Print picked entries on takeaway sheets')}>
                            <Printer className="h-4 w-4 sm:mr-1.5" />
                            <span className="hidden sm:inline">{L('打印', 'Print')}</span>
                        </Button>
                    </Link>
                    <Link href="/">
                        <Button variant="ghost" size="icon" title={L('返回主页', 'Home')}>
                            <House className="h-5 w-5" />
                        </Button>
                    </Link>
                    </div>
                </div>
            </div>

            <div className="mx-auto w-full max-w-[1400px] px-4 py-4 md:px-8">
                {/* 藏起左栏时**不留空列**（`lg:grid-cols-[1fr]`）⇒ 右栏自然占满 */}
                <div className={`grid gap-4 ${leftOpen ? 'lg:grid-cols-[360px_1fr]' : 'lg:grid-cols-[1fr]'}`}>
                    {/* ===== 左栏：筛选 + 条目清单（**可隐藏**，见 leftOpen） ===== */}
                    {leftOpen && (
                    <aside className="space-y-2" {...leftSwipe}>
                        {/* 【2026-10-01 他定的】筛选：年级/学期 + 学科**多选**；日期只排先后不筛 */}
                        <Select value={grade || '__all__'} onValueChange={(v) => setGrade(v === '__all__' ? '' : v)}>
                            <SelectTrigger className="h-9 w-[150px] text-sm">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="__all__">{L('全部学期', 'All terms')}</SelectItem>
                                {GRADE_SEMESTER_OPTIONS.map((g) => (
                                    <SelectItem key={g} value={g}>
                                        {g}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        <div className="flex flex-wrap gap-1">
                            {SUBJECT_OPTIONS.map((s) => {
                                const on = subjectSet.has(s.key);
                                return (
                                    <Button
                                        key={s.key}
                                        type="button"
                                        size="sm"
                                        variant={on ? 'secondary' : 'outline'}
                                        className={`h-9 px-2 text-xs sm:h-7 sm:px-2 ${on ? 'bg-zinc-300 text-zinc-900 hover:bg-zinc-300/90' : ''}`}
                                        onClick={() => toggleSubject(s.key)}
                                    >
                                        {s.label}
                                    </Button>
                                );
                            })}
                        </div>
                        <div className="relative">
                            <Search className="absolute left-2 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                            <Input
                                className="h-9 pl-7 text-sm"
                                placeholder={L('搜编号或内容…', 'Search code or text…')}
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                            />
                        </div>

                        {/* 【2026-10-01】勾选工具条：**勾完了才出现**（平时不占地方）。
                            "哪几条印在一张纸上"在这儿决定；点【送入】就去打印页排纸。 */}
                        {picked.size > 0 && (
                            <div className="flex items-center gap-2 rounded-lg border border-primary/40 bg-accent/50 px-2 py-1.5 text-xs">
                                <span className="font-medium">
                                    {L(`已勾 ${picked.size} 条`, `${picked.size} picked`)}
                                </span>
                                <span className="flex-1" />
                                <button
                                    type="button"
                                    className="underline"
                                    onClick={() =>
                                        setPicked((prev) =>
                                            prev.size === visible.length
                                                ? new Set()
                                                : new Set(visible.map((r) => r.id)),
                                        )
                                    }
                                >
                                    {picked.size === visible.length
                                        ? L('全不选', 'None')
                                        : L('全选', 'All')}
                                </button>
                                <button
                                    type="button"
                                    className="underline"
                                    onClick={() => setPicked(new Set())}
                                >
                                    {L('清空', 'Clear')}
                                </button>
                                <Button size="sm" className="h-7" onClick={sendToPrint}>
                                    <Layers className="mr-1 h-3.5 w-3.5" />
                                    {L('送入积累纸打印', 'Send to print')}
                                </Button>
                            </div>
                        )}

                        <div
                            ref={listScrollRef}
                            className="max-h-[45vh] space-y-1.5 overflow-y-auto rounded-lg border p-2 md:max-h-[62vh]"
                        >
                            {loading && (
                                <p className="px-2 py-6 text-center text-sm text-muted-foreground">
                                    {t.common?.loading || 'Loading…'}
                                </p>
                            )}
                            {!loading && visible.length === 0 && (
                                <p className="px-2 py-6 text-center text-sm text-muted-foreground">
                                    {L('没有符合条件的条目。点右上角「新建」开始。', 'Nothing here — press New to start.')}
                                </p>
                            )}
                            {/**
                             * 【2026-10-19 如如】左栏改成按"同词头"排。
                             *
                             * 一个词一组：外面一圈**虚线框** + 一行小字"同一个词 · N 条"，
                             * 组内按时间**正序**（主积累＝第一次在最上面，附积累往下长）。
                             * 组的位置 = 组里**最新那条**的位置（这个词最近一次被记的时刻），
                             * 所以刚写的东西不会被一个老词拖到列表最底下。
                             *
                             * ⚠️ N 来自服务端 `headwordCounts`（全量、与当前筛选同口径），
                             *    不是数当前页 —— 翻页时数字不会变小。
                             */}
                            {listEntries.map((entry) => {
                                if (entry.kind === 'single') return renderRow(entry.row);

                                /**
                                 * 【2026-10-19 空空】**组框变黄 + 前面加一个"整组勾"**。
                                 *
                                 * 他的两条原话：
                                 *  · "把虚线框变为黄色"；
                                 *  · "并在前面增加一个选择框，这个框如果点了选中（对号），
                                 *    选线框中所有的条目就全部选中。"
                                 *
                                 * ⚠️ 那个勾与每条自己的勾是**同一个集合**（`picked`）——
                                 *    不是另建一套"组选中"状态。否则"组选了但条目没选"这种
                                 *    半截状态会一路传到打印页（`sendToPrint` 只认 `picked`）。
                                 * ⚠️ 部分选中时用 `indeterminate`（一条横杠），而不是假装没选 ——
                                 *    不然她勾了组里一条，组框那个勾看起来像"一个都没选"。
                                 */
                                const ids = entry.rows.map((r) => r.id);
                                const allPicked = ids.every((id) => picked.has(id));
                                const somePicked = ids.some((id) => picked.has(id));

                                return (
                                    <div
                                        key={`g:${entry.key}`}
                                        className="rounded-lg border border-dashed border-amber-400 bg-amber-50/70 p-1.5 dark:border-amber-500/60 dark:bg-amber-500/10"
                                    >
                                        {/**
                                         * 【2026-10-19 真真】**这里必须显示每组的实际词头**。
                                         *
                                         * 上一版把「同一个词」这四个字**写死在代码里**（当字面量），
                                         * 于是屏幕上每一个框都写着"同一个词 · N 条"。
                                         * 空空 2026-10-19 截图里两组明明是两个不同的词
                                         * （一组「同一个词」、一组「测试12345」），框上却都写"同一个词"，
                                         * 一眼看去像"系统把两件事混成一件"，反而比不分组更让人犯嘀咕。
                                         *
                                         * ⚠️ `entry.headline` 是**组里最早那条**的词头（她自己的写法）——
                                         *    不是当前这条、也不是归一化后的 key（key 去掉了标点，是拿来比较的）。
                                         * ⚠️ 有一条看门测试（`insight-group-label-guard`）钉着这一行，别改回去。
                                         */}
                                        <div className="flex items-center gap-1.5 px-1 pb-1 text-xs text-muted-foreground">
                                            <input
                                                type="checkbox"
                                                className="shrink-0"
                                                checked={allPicked}
                                                ref={(el) => {
                                                    if (el) el.indeterminate = somePicked && !allPicked;
                                                }}
                                                onChange={() => toggleGroupPick(ids)}
                                                title={L('选中这一组（框里所有条目）', 'Pick the whole group')}
                                            />
                                            <span className="min-w-0 truncate font-medium text-foreground">
                                                {entry.headline}
                                            </span>
                                            <span className="shrink-0">
                                                · {headwordCounts[entry.key] ?? entry.rows.length}
                                                {L(' 条', ' entries')}
                                            </span>
                                        </div>
                                        <div className="space-y-1.5">{entry.rows.map(renderRow)}</div>
                                    </div>
                                );
                            })}

                            {/* 【2026-10-09】上拉加载更多：滚到这附近自动要下一页；
                                不支持自动触发的浏览器（或就是想手动点）用这个按钮一样行。 */}
                            {nextCursor && (
                                <div ref={listSentinelRef} className="pt-1">
                                    <button
                                        type="button"
                                        onClick={() => void loadMoreInsights()}
                                        disabled={loadingMore}
                                        className="w-full rounded-lg border border-dashed px-2 py-2 text-xs text-muted-foreground transition-colors hover:border-primary/60 hover:text-foreground disabled:opacity-60"
                                    >
                                        {loadingMore
                                            ? L('加载中…', 'Loading…')
                                            : L('上拉显示更早的条目（点这里也行）', 'Scroll for older entries (or click)')}
                                    </button>
                                </div>
                            )}
                            {!nextCursor && rows.length > INSIGHT_PAGE_SIZE && (
                                <p className="py-1 text-center text-xs text-muted-foreground">
                                    {L('已经到底了', "That's all")}
                                </p>
                            )}
                        </div>
                    </aside>
                    )}

                    {/* ===== 右栏：编辑区 ===== */}
                    <section className="min-w-0" {...rightSwipe}>
                        {!current ? (
                            <div className="rounded-lg border border-dashed px-6 py-16 text-center text-sm text-muted-foreground">
                                {L('左边选一条，或者右上角新建。', 'Pick one on the left, or create a new entry.')}
                            </div>
                        ) : (
                            <div className="space-y-4">
                                {/* ① 年级/学期 + 学科（10 个按钮：9 科 + 其他） */}
                                <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
                                    {/**
                                     * 【2026-10-19 空空第 2 条】**左：年级学期 + 学科；右：扫码 + 整理**。
                                     * 他说"主要改日积月累点击一条积累的右边栏……与录入页的格式稍微一致起来"。
                                     * 录入页顶栏就是"标签在左、动作在右"，这里对齐它。
                                     */}
                                    <div className="flex flex-wrap items-center gap-2">
                                        <div className="flex items-center gap-2">
                                            <span className="text-sm text-muted-foreground">
                                                {L('年级/学期', 'Grade')}:
                                            </span>
                                            <Select
                                                value={gradeDraft || '__none__'}
                                                onValueChange={(v) => setGradeDraft(v === '__none__' ? '' : v)}
                                            >
                                                <SelectTrigger className="h-8 w-[150px]">
                                                    <SelectValue />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="__none__">
                                                        {t.common?.notSet || 'Not set'}
                                                    </SelectItem>
                                                    {GRADE_SEMESTER_OPTIONS.map((g) => (
                                                        <SelectItem key={g} value={g}>
                                                            {g}
                                                        </SelectItem>
                                                    ))}
                                                    {gradeDraft && !GRADE_SEMESTER_OPTIONS.includes(gradeDraft) && (
                                                        <SelectItem value={gradeDraft}>{gradeDraft}（原值）</SelectItem>
                                                    )}
                                                </SelectContent>
                                            </Select>
                                        </div>

                                        <div className="flex items-center gap-2">
                                            <span className="text-sm text-muted-foreground">
                                                {L('学科', 'Subject')}:
                                            </span>
                                            {/*
                                             * 【2026-10-01 他要求】10 个按钮 ⇒ **收进一个下拉菜单**：
                                             *   · 菜单里的科目**各自用本科目的颜色**（取自
                                             *     `lib/subject-colors.ts` —— 与深挖纸/复练纸左上角那个
                                             *     科目标识同一份，5.4/5.6 定稿"勿擅自调色"）；
                                             *   · **选中后菜单收起来，触发器上直接显示那个科目名**，同色；
                                             *   · 好处正是他说的："不同科目用不同科目的颜色标识出来"。
                                             */}
                                            <Select
                                                value={subjectDraft || '__none__'}
                                                onValueChange={(v) => setSubjectDraft(v === '__none__' ? '' : v)}
                                            >
                                                <SelectTrigger
                                                    className="h-8 w-[120px] font-medium"
                                                    style={
                                                        subjectDraft
                                                            ? { color: getSubjectHex(subjectDraft) }
                                                            : undefined
                                                    }
                                                >
                                                    <SelectValue />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="__none__">
                                                        {t.common?.notSet || 'Not set'}
                                                    </SelectItem>
                                                    {SUBJECT_OPTIONS.map((s) => (
                                                        <SelectItem key={s.key} value={s.key}>
                                                            <span style={{ color: getSubjectHex(s.key) }}>
                                                                {s.label}
                                                            </span>
                                                        </SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </div>
                                    </div>

                                    {/* ===== 右边：扫码关联 / AI 整理 ===== */}
                                    <div className="flex items-center gap-2">
                                        {/**
                                         * 【2026-10-19 空空第 2 条】「扫描二维码」——与录入页那一个同一个组件。
                                         * 扫深挖纸 ⇒ 直接关联这道题；扫复练/模仿卷、积累纸 ⇒
                                         * 本页摊开那一张，点哪条关联哪条。
                                         */}
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            disabled={!current || aiBusy}
                                            title={L(
                                                '扫码关联：扫深挖纸的题号，或复练/模仿卷、积累纸的页码',
                                                'Scan to link a question or another entry',
                                            )}
                                            onClick={() => setScanOpen(true)}
                                        >
                                            <QrCode className="h-4 w-4 sm:mr-1.5" />
                                            <span className="hidden sm:inline">{L('扫码', 'Scan')}</span>
                                        </Button>
                                        {/**
                                         * 【2026-10-19 空空第 2 条】「整理」—— 与录入页同一套：
                                         * 把当前正文整理成一张卡片，**直接填进编辑框**（不落库，
                                         * 她还要看一眼、可能改，再按保存）。原文留一份，给「撤回原样」。
                                         */}
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            disabled={!content.trim() || aiBusy}
                                            title={L('把这段原料整理成一张卡片，直接填进编辑框', 'Tidy into a card')}
                                            onClick={() => void runAi()}
                                        >
                                            {aiBusy ? (
                                                <Loader2 className="h-4 w-4 animate-spin sm:mr-1.5" />
                                            ) : (
                                                <Sparkles className="h-4 w-4 sm:mr-1.5" />
                                            )}
                                            <span className="hidden sm:inline">
                                                {aiBusy ? L('整理中', 'Tidying') : L('整理', 'Tidy')}
                                            </span>
                                        </Button>
                                    </div>
                                    {/* 【2026-12-15 审计】推理模型思考要 50~60 秒：不给提示时用户会以为卡死、反复点 */}
                                    {aiBusy && (
                                        <p className="mt-1.5 text-right text-[11px] text-muted-foreground">
                                            {L('AI 在思考，可能要 1 分钟 —— 别重复点', "AI is thinking — up to ~1 minute. Don't click again.")}
                                        </p>
                                    )}
                                </div>

                                {/* 【2026-10-13】暂存条（草稿）的**出口**。
                                    ⚠️ 它必须独立于下面那对"保存/取消"（那对只在 dirty 时才出现）——
                                       一条**没被改动**的草稿同样需要能定稿，否则他得先随便改一个字才能定稿。
                                    颜色沿用录入页"暂存"的琥珀色，一眼认得出是同一件事。 */}
                                {current.status === 'draft' && (
                                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2">
                                        <span className="text-xs">
                                            {L(
                                                '这是暂存条（待整理）：定稿后才会进「打印」和「内阁」。',
                                                'Draft: it reaches Printing and the Cabinet only after you finalize it.',
                                            )}
                                        </span>
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            className="h-7 shrink-0"
                                            onClick={() => void finalizeDraft()}
                                            disabled={saving}
                                        >
                                            <Check className="mr-1 h-4 w-4" />
                                            {L('定稿', 'Finalize')}
                                        </Button>
                                    </div>
                                )}

                                {/* ② 保存 / 取消 —— 【2026-10-01 上移】。
                                    他原话："这个保存和取消的按钮实在是太靠下面了，建议调整到上面去。"
                                    放在编辑框**上方**：改完内容一抬眼就在手边，不用滚到最底下。 */}
                                {dirty && (
                                    <div className="flex gap-2">
                                        <Button size="sm" onClick={save} disabled={saving}>
                                            <Save className="mr-1 h-4 w-4" />
                                            {t.common?.save || 'Save'}
                                        </Button>
                                        <Button size="sm" variant="outline" onClick={discard}>
                                            <X className="mr-1 h-4 w-4" />
                                            {t.common?.cancel || 'Cancel'}
                                        </Button>
                                    </div>
                                )}

                                {/* ③ md 编辑框 —— 【2026-10-01 改小】只留 **3 行**起步，写长了它自己变高。
                                    他原话："目前太宽了，预留三行就行了；如果内容多了起来，
                                    则结合行数调整框的宽度。日积月累每一条都不应该有太长的内容。" */}
                                <MdEditor
                                    value={content}
                                    onChange={setContent}
                                    placeholder={L('这条积累写在这里…', 'Write the takeaway here…')}
                                    minHeightPx={110}
                                    dirty={dirty}
                                />

                                {/**
                                 * 【2026-10-19 第 2 条】「整理」之后的两条提示：
                                 *  · 整理是**覆盖式写入** ⇒ 给「撤回原样」（与录入页同一条退路）；
                                 *  · 扫码关联的结果（成功/失败）也显示在这儿 —— 用一句轻提示，
                                 *    不弹 alert：扫码是连续动作，弹窗会打断。
                                 */}
                                {(undoRaw !== null || relationNotice) && (
                                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-sm">
                                        <span className="min-w-0 flex-1 text-muted-foreground">
                                            {relationNotice ||
                                                L(
                                                    '整理好了，已经填进编辑框 —— 改完记得按「保存」。',
                                                    'Tidied into the editor — remember to Save.',
                                                )}
                                        </span>
                                        {undoRaw !== null && (
                                            <button
                                                type="button"
                                                className="shrink-0 rounded border px-2 py-0.5 text-xs hover:bg-accent"
                                                onClick={() => {
                                                    setContent(undoRaw);
                                                    setUndoRaw(null);
                                                }}
                                            >
                                                {L('撤回原样', 'Restore')}
                                            </button>
                                        )}
                                    </div>
                                )}

                                {/* ④ 图片（左）+ 图片 / 删除（右）—— 【2026-10-01 重排】。
                                    他原话："拍照按钮往右放，靠近右边的删除，这样能空余出一部分空间，
                                    下面放图片，然后再接相关错题卡，如果没有图片的话就直接连错题卡，
                                    这样会比较紧凑。"
                                    ⇒ 图片占左边（原来是拍照按钮占着的位置），图片按钮与删除一起靠右；
                                      没图时这一行只有右边两个按钮，错题卡就紧跟着顶上来。

                                    【2026-10-02 他要求】原「拍照」按钮（直取原图）换成「图片」：
                                    点它调起**主页那套**拍照/扫描链路（见 scannerRef 的说明），
                                    加工完的成品仍回到这一条（不送 AI、不送预处理）。 */}
                                <div className="flex flex-wrap items-center gap-3">
                                    {photo && (
                                        <span className="flex items-center gap-2">
                                            {/* 【2026-10-03 他要求】点这张缩略图 ⇒ 打开放大阅览
                                                （滚轮/双指缩放、拖动平移；见 ImageZoomViewer）。
                                                缩略图本身 `cursor-zoom-in` 明示"能点开"。 */}
                                            <button
                                                type="button"
                                                onClick={() => setIsViewerOpen(true)}
                                                className="shrink-0 cursor-zoom-in"
                                                title={L('点开放大阅览', 'Click to enlarge')}
                                                aria-label={L('放大阅览这张图', 'Enlarge this photo')}
                                            >
                                                {/* eslint-disable-next-line @next/next/no-img-element -- 存的是 dataURL，next/image 用不上 */}
                                                <img
                                                    src={photo}
                                                    alt=""
                                                    className="h-20 w-20 rounded border object-cover"
                                                />
                                            </button>
                                            <button
                                                type="button"
                                                className="text-xs text-muted-foreground hover:text-destructive"
                                                onClick={() => setPhoto(null)}
                                            >
                                                {L('去掉这张图', 'Remove photo')}
                                            </button>
                                            {/*
                                              * 【2026-10-13 第 6 条】「入版」开关。
                                              * 他原话："点中入版，则表示在组成积累纸的时候，这个图片是跟随进入的；
                                              *          如果这个按钮开关是关着的，就代表虽然这个日积月累有图片，
                                              *          但在排版积累纸的时候，这个图片是不跟随进入的。"
                                              * ⇒ 「去掉这张图」是**不要了**（删库里的图）；
                                              *    「入版」是**这次不印**（图还在，随时能开回来）—— 两件事，别混。
                                              * 点一下立即生效（不走"保存"）。
                                              */}
                                            <button
                                                type="button"
                                                onClick={() => void togglePhotoIncluded()}
                                                title={
                                                    photoIncluded
                                                        ? L('入版中：组积累纸时会带上这张图（点一下改成不带）', 'In print — click to exclude it')
                                                        : L('未入版：组积累纸时不带这张图，图仍在库里（点一下恢复）', 'Not printed — the photo is still kept')
                                                }
                                                className={`text-xs hover:underline ${photoIncluded ? 'text-emerald-600' : 'text-muted-foreground'}`}
                                            >
                                                {photoIncluded ? L('入版 ✓', 'In print ✓') : L('不入版', 'Not printed')}
                                            </button>
                                        </span>
                                    )}

                                    <span className="flex-1" />

                                    <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={() => scannerRef.current?.openCamera()}
                                        title={L(
                                            '拍摄或从相册选图，可调四角、选原色/漂白/黑白，再进剪裁页',
                                            'Shoot or pick from album, adjust corners & enhance, then crop',
                                        )}
                                    >
                                        <ImageIcon className="mr-1.5 h-4 w-4" />
                                        {L('图片', 'Image')}
                                    </Button>
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        className="text-muted-foreground hover:text-destructive"
                                        onClick={remove}
                                    >
                                        <Trash2 className="mr-1.5 h-4 w-4" />
                                        {L('删除', 'Delete')}
                                    </Button>
                                </div>

                                {/* ③' 相关错题的**错题卡** —— 与错题本页同一份组件。
                                    ⚠️ 故意**不给 onTrash**（共享卡片因此不出垃圾桶）：
                                    在积累页点"删错题"人会发懵；轻操作照常，删除回错题本页做。 */}
                                <div>
                                    <div className="mb-2 text-sm font-medium">
                                        {L('相关错题', 'Linked question')}
                                        {current.errorItemNo && (
                                            <span className="ml-2 font-mono text-xs text-muted-foreground">
                                                {current.errorItemNo}
                                            </span>
                                        )}
                                    </div>
                                    {linkedQuestion ? (
                                        <div className="max-w-[520px]">
                                            {/*
                                             * 【2026-10-02 他要求】错题卡与**扫码页对齐**（照
                                             * `src/components/scan-item-panel.tsx` 的做法），四点：
                                             *  ① `href={null}` ⇒ **整卡不再当跳转热区**：他原话
                                             *     "点击错题卡不转到这道题详情页，为手机防止误操作提供空间"，
                                             *     进详情页改走下面那个按钮（一次意图一个动作）。
                                             *  ② 左上掌握度互换、右上等级循环、右下类型循环、左下打印深挖页，
                                             *     全部"即点即存"（`patchQuestion` 乐观更新 + 失败回滚）。
                                             *  ③ **不给 onTrash** —— 日积月累不删题（他原话"不同在于错题卡上
                                             *     没有删除按钮"），共享卡片因此不出垃圾桶。
                                             *  ④ **卡下不加复习结果栏** —— 日积月累是积累不是复习
                                             *     （他原话"错题卡下面没有复习结果栏"）。
                                             */}
                                            <ErrorItemCard
                                                item={linkedQuestion}
                                                href={null}
                                                onToggleMastery={() =>
                                                    patchQuestion(
                                                        {
                                                            masteryLevel:
                                                                nextMasteryLevel(linkedQuestion.masteryLevel),
                                                        },
                                                        {
                                                            masteryLevel:
                                                                nextMasteryLevel(linkedQuestion.masteryLevel),
                                                        },
                                                    )
                                                }
                                                onCycleManageType={() => {
                                                    const next = cycleManageType(
                                                        linkedQuestion.manageType,
                                                    );
                                                    patchQuestion(
                                                        { manageType: next },
                                                        { manageType: next },
                                                    );
                                                }}
                                                onDeepDivePrint={() => {
                                                    router.push(
                                                        `/print-preview?ids=${linkedQuestion.id}&mode=deep`,
                                                    );
                                                }}
                                            />
                                            {/* 整卡不可点了 ⇒ 进详情页只留这一个明确的按钮（与扫码页同款）。
                                                带上"从哪来" ⇒ 详情页返回键回到**这一条**
                                                （他原话："返回的是这个日积月累的页面…回来还得是这一条"）。 */}
                                            {questionDetailHref && (
                                                <div className="mt-2">
                                                    <Link href={questionDetailHref}>
                                                        <Button variant="outline" size="sm">
                                                            <ExternalLink className="mr-1.5 h-4 w-4" />
                                                            {L('打开详情页', 'Open details')}
                                                        </Button>
                                                    </Link>
                                                </div>
                                            )}
                                        </div>
                                    ) : (
                                        <div className="rounded-lg border border-dashed px-4 py-5 text-sm text-muted-foreground">
                                            {current.errorItemNo
                                                ? L(
                                                      `按题号 ${current.errorItemNo} 没找到活题（可能已彻底删除）`,
                                                      `Question ${current.errorItemNo} not found`,
                                                  )
                                                : L('这条积累还没有关联错题。', 'No linked question yet.')}
                                        </div>
                                    )}
                                </div>

                                {/**
                                 * ④ 【2026-10-19 第 4 条】**参见** —— 扫码时链上的那几条别的积累。
                                 *
                                 * 有才显示（没链过就不占版面）。点编号跳过去看那一条 ——
                                 * 只读展示、这里**不提供编辑**：要改去那条自己的页面上改
                                 * （与"相关错题"给一个明确的跳转按钮同一个道理）。
                                 */}
                                {linkedEntries.length > 0 && (
                                    <div>
                                        <div className="mb-2 flex items-center gap-1.5 text-sm font-medium">
                                            <Link2 className="h-4 w-4" />
                                            {L('参见', 'See also')}
                                            <span className="text-xs font-normal text-muted-foreground">
                                                {L('（扫码链上的）', '(linked by scanning)')}
                                            </span>
                                        </div>
                                        <ul className="space-y-1.5">
                                            {linkedEntries.map((e) => (
                                                <li key={e.id} className="rounded-lg border px-3 py-2 text-sm">
                                                    <div className="flex items-center gap-2">
                                                        {/**
                                                         * 【2026-10-19 空空第 3 条】点编号 ⇒ **就地弹框**看全文。
                                                         *
                                                         * 原来这里是 `<Link href="/insights?pick=…">` ——
                                                         * 人已经在 `/insights` 上，同一个路由 ⇒ 组件不重挂载
                                                         * ⇒ 读 `?pick=` 的 effect 不重跑 ⇒ **什么都没发生**
                                                         * （只有 URL 多了个参数、页面被滚回顶部）。
                                                         * 改成弹框：不跳路由、不打断她正在写的东西。
                                                         */}
                                                        <button
                                                            type="button"
                                                            onClick={() => setPeekEntry({ code: e.code, content: e.content ?? null })}
                                                            className="font-mono text-xs text-muted-foreground hover:underline"
                                                            title={L('点开看这一条的全文', 'Open this entry')}
                                                        >
                                                            {e.code}
                                                        </button>
                                                        <span className="flex-1" />
                                                        {/* 连错了要能撤 —— 否则"参见"只会越攒越多、没法收 */}
                                                        <button
                                                            type="button"
                                                            className="shrink-0 text-muted-foreground hover:text-destructive"
                                                            title={L('取消这条参见', 'Unlink')}
                                                            onClick={() => void unlinkInsight(e.code)}
                                                        >
                                                            <X className="h-3 w-3" />
                                                        </button>
                                                    </div>
                                                    <p className="mt-0.5 line-clamp-2 text-muted-foreground">
                                                        {(e.content || '').replace(/\s+/g, ' ').trim() || L('（空）', '(empty)')}
                                                    </p>
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                )}

                            </div>
                        )}
                    </section>
                </div>
            </div>

            {/*
             * 【2026-10-02 他要求】拍照/选图链路 —— **主页那套既有组件**，这里只是换个"图的下一站"：
             *   ① DocScanner：拍摄 / 相册 → 四角景深、原色/漂白/黑白、重拍、用原图；
             *   ② ImageCropper：剪裁 / 橡皮擦 / 旋转 / 拉伸 / 平移 / 原图 / 取消 / 确认。
             * 两个都是 fixed 全屏浮层（z 高、盖在最上层），挂在这儿即可，不占页面布局。
             * ⚠️ 与主页唯一的差别：成品**不送 AI**，`handleCropComplete` 直接交给当前这一条。
             */}
            <DocScanner
                ref={scannerRef}
                onScanComplete={handleScanComplete}
                onClose={() => {}}
            />
            {croppingImage && (
                <ImageCropper
                    imageSrc={croppingImage}
                    open={isCropperOpen}
                    onClose={() => setIsCropperOpen(false)}
                    onCropComplete={handleCropComplete}
                />
            )}

            {/*
             * 【2026-10-03 他要求】右栏配图的**放大阅览**层（`fixed inset-0` + portal 到 body，
             * 盖住整屏；`no-print` 保证纸面不出现）。只动"开/关"，草稿状态一概不受影响。
             */}
            <ImageZoomViewer
                open={isViewerOpen}
                src={photo}
                onClose={() => setIsViewerOpen(false)}
            />

            {/**
             * 【2026-10-19 空空第 3 条】「参见」点编号 ⇒ 弹框看全文。
             *
             * 内容直接用 `linkedEntries` 里带着的 `content`（详情接口已经给了全文），
             * **不再发一次请求** —— 点一下就该立刻出来。
             * 想真去改那一条，框里给「在右栏打开」（走 `openByCode`，与深链同一条路）。
             */}
            <Dialog
                open={!!peekEntry}
                onOpenChange={(o) => {
                    if (!o) setPeekEntry(null);
                }}
            >
                <DialogContent className="max-w-2xl">
                    <DialogHeader>
                        <DialogTitle className="font-mono text-sm">{peekEntry?.code}</DialogTitle>
                    </DialogHeader>
                    <div className="max-h-[60vh] overflow-y-auto pr-1">
                        {peekEntry?.content ? (
                            <MarkdownRenderer content={peekEntry.content} />
                        ) : (
                            <p className="text-sm text-muted-foreground">{L('（没有正文）', '(empty)')}</p>
                        )}
                    </div>
                    <div className="flex justify-end gap-2">
                        <Button variant="outline" size="sm" onClick={() => setPeekEntry(null)}>
                            {L('关上', 'Close')}
                        </Button>
                        <Button
                            size="sm"
                            onClick={() => {
                                const code = peekEntry?.code;
                                setPeekEntry(null);
                                if (code) void openByCode(code);
                            }}
                        >
                            {L('在右栏打开', 'Open in editor')}
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>

            {/* ===== 【2026-10-19 第 2 条】扫码关联（与录入页同一个组件） ===== */}
            <QrScanDialog open={scanOpen} onClose={() => setScanOpen(false)} onScanned={(code) => void handleQrCode(code)} />

            {/**
             * 扫到卷 / 积累纸的页二维码 ⇒ **在本页摊开那一张**（不跳走，右栏的编辑不丢）。
             * 摊开的是 `/scan` 页用的同一个组件，只把回调改成"关联并关掉"。
             */}
            {pickedVolume && (
                <div className="fixed inset-0 z-50 overflow-auto bg-background">
                    <div className="mx-auto w-full max-w-6xl p-4 md:p-6">
                        {pickedVolume.kind === 'build' ? (
                            <InsightScanView
                                code={pickedVolume.code}
                                onPickItem={(insightCode) => void linkInsightToCurrent(insightCode)}
                                onBack={() => setPickedVolume(null)}
                                backLabel={L('返回管理', 'Back')}
                            />
                        ) : (
                            <ScanVolumeView
                                code={pickedVolume.code}
                                onPickItem={(item) => {
                                    setPickedVolume(null);
                                    if (item.source) void linkQuestionNo(item.source);
                                }}
                                onBack={() => setPickedVolume(null)}
                                backLabel={L('返回管理', 'Back')}
                            />
                        )}
                    </div>
                </div>
            )}
        </main>
    );
}
