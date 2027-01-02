"use client";
import { withBack } from "@/lib/back";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { AlertTriangle, ArrowLeft, CheckCircle, XCircle, RefreshCw, Trash2, Edit, Save, X, Sparkles, Loader2, Printer, ChevronLeft, ChevronRight, Unlink, ArrowUp, RotateCcw, Link2, Link2Off, Home, Library } from "lucide-react";
import Link from "next/link";
import { useLanguage } from "@/contexts/LanguageContext";
import { MdEditor } from "@/components/md-editor";
import { TagInput } from "@/components/tag-input";
import { TagPickerDialog } from "@/components/tag-picker-dialog";
import { SvgAnimationExplainer } from "@/components/svg-animation-explainer";
import { sourceHashOf } from "@/lib/svg-animation";
import { hasFigureBox, parseCropRegions } from "@/lib/crop-regions";
import { Checkbox } from "@/components/ui/checkbox";
import { SectionHeading } from "@/components/error-detail/section-heading";
import { CollapseButton } from "@/components/error-detail/collapse-button";
import { DetailNavBall } from "@/components/error-detail/detail-nav-ball";
import { FIXED_DETAIL_SECTION_IDS, detailSectionLabel, type DetailSectionId } from "@/components/error-detail/detail-sections";
import { useDetailCollapse } from "@/lib/hooks/use-detail-collapse";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiClient } from "@/lib/api-client";
import {
    MISTAKE_CATEGORY_DESC_ZH,
    MISTAKE_GROUPS,
    getMistakeCategoryLabel,
    normalizeMistakeCategory,
} from "@/lib/mistake-category";
import {
    DEEP_NUDGE_BG,
    MANAGE_TYPES,
    MANAGE_TYPE_LABEL,
    MANAGE_TYPE_SCREEN_COLOR,
    MANAGE_TYPE_UNDECIDED,
    MANAGE_TYPE_UNDECIDED_COLOR,
    needsDeepPrintNudge,
} from "@/lib/manage-type";
import { AppConfig, UserProfile } from "@/types/api";
import { COUNTING_HINT_EN, COUNTING_HINT_ZH, isCountingQuestion } from "@/lib/question-trait";
import { NotebookSelector } from "@/components/notebook-selector";
import { CorrectionEditor, ParsedQuestionWithSubject } from "@/components/correction-editor";
import { ParsedQuestion } from "@/lib/ai";
import { PrintCounts } from "@/components/print-counts";
import { attentionFullName, attentionLevelOf } from "@/lib/attention-level";
// 【2026-10-15】判"预掌握"（等级1 + 倒数0）—— 判据的唯一出处
// 【2026-10-17】`nextMasteryLevel`：掌握开关点一下变成哪一档 —— **唯一实现**（别自己写 `> 0 ? 0 : 1`）
import { isPreMastered, nextMasteryLevel } from "@/lib/level-settle";
import { GRADE_SEMESTER_OPTIONS as GRADE_SEMESTER_OPTIONS_SHARED } from "@/lib/grade-semester-options";
// 【2026-10-16 如如】「复习结果」换成**表格**（流水 = 一条一次、带日期）——
// 出处：`docs\18` §4.2。旧的 `ReviewOutcomeEditor`（四行计划格 + 最近一次）已删：
// 计划第几格这件事**只在纸上有意义**（纸背面印着四个日期框），界面上按格子显示会跟流水错位。
import { ReviewOutcomeTable, type ReviewEventRowView } from "@/components/review-outcome-table";
import type { ReviewOutcome } from "@/lib/review-outcomes";
import {
    reviewEventDeleteDraft,
    reviewEventDraft,
    reviewEventUpdateDraft,
    type ReviewEventDraft,
    type ReviewEventPatchDraft,
} from "@/lib/review-event-draft";
import { dayKey } from "@/lib/calendar-grid";
import { ErrorItemCard } from "@/components/error-item-card";
// 【2026-10-10】题间从属关系：颜色/说法只在 lib/item-link.ts 定一处；视图类型也在那儿（纯类型，不会把服务端代码带进来）
import { linkRoleColor, linkRoleLabel, type LinkView } from "@/lib/item-link";
// 【2026-10-12 需求第 15 条】详情页题号后面那个二维码（载荷与纸上印的同一个 = 题号）
import { makeQrDataUrl } from "@/lib/qr";
// 【2026-10-19 空空第 2 条】「举一反三」= 一扇门（练习 / 扫码关联 / 拍照新增）
import { PracticeLinkDialog } from "@/components/practice-link-dialog";
// 【2026-10-13 他拍板的设计】"这道题现在该怎么处置"——由四个圆圈的事实现算，不落库
import { reviewStatusOf, reviewStatusSentence } from "@/lib/review-status";

interface KnowledgeTag {
    id: string;
    name: string;
    /**
     * 服务端算好的完整路径（册 › 章 › 节 › 知识点）。相邻重名已在服务端折叠。
     */
    path?: string;
}

interface ErrorItemDetail {
    id: string;
    questionText: string;
    answerText: string;
    analysis: string;
    wrongAnswerText?: string | null;
    mistakeAnalysis?: string | null;
    mistakeStatus?: string | null;
    /** 【2026-12-27 动画讲解】AI 生成的 SVG 动画讲解（可空）；只在网页端显示，不进纸 */
    svgAnimation?: string | null;
    /** 【2026-12-29 打印自带小图】打印时是否印橙框题图；null/true=印，false=不印 */
    printFigure?: boolean | null;
    /** 框坐标 JSON（含橙框=题图）；详情页据此判断有没有「自带小图」 */
    cropRegions?: string | null;
    knowledgePoints: string; // 保留兼容旧数据
    tags: KnowledgeTag[]; // 新的标签关联
    /**
     * 【2026-10-31】AI 选标签的解析结果（JSON）。用来在标签下面显示"这题挂在哪一章"。
     * 只是辅助信息，**不占标签位** —— 家长要看的是"错在哪"，不是"属于第几单元"。
     */
    tagResolution?: string | null;
    /** 偏离默认册时 AI 交的判据；非空就说明这题的册次是"改过的" */
    tagDeviation?: string | null;
    /**
     * 【2026-11-01 两段式】标签归位状态：
     *   null/undefined = 没走两段式；'pending' = 后台正在补；'done'；'failed'
     */
    tagStatus?: string | null;
    masteryLevel: number;
    originalImageUrl: string;
    userNotes: string | null;
    /** 录入时间（ISO）—— 复习结果那三行的日期 = 它 +1 / +7 / +21 天 */
    createdAt?: string;
    notebookId?: string | null;
    notebook?: {
        id: string;
        displayName: string;
        subject: string;
    } | null;
    gradeSemester?: string | null;
    paperLevel?: string | null;
    /** 【2026-09-28】错题等级：deep / review / null（未定） */
    manageType?: string | null;
    /** 等级来源：default / derived / ai / manual / upgrade */
    manageTypeSource?: string | null;
    /** 错因（受控枚举，见 lib/mistake-category.ts）——错题等级由它派生 */
    mistakeCategory?: string | null;
    source?: string | null;
    /** #10 / T4：打印次数，只显不改 */
    printCount?: number | null;
    /** 【2026-09-30】复练纸印刷次数（印一次复练卷，卷内每道题 +1） */
    reviewPrintCount?: number | null;
    /** G8 / T5：关注档（难度）1-5 */
    attention?: number | null;
    /**
     * 【2026-10-15】等级**倒数天数**（0~49）—— 判"预掌握"（等级1 + 倒数0）要用，
     * 顶栏第一行那个「🥐 3天」显示的就是它。规则见 `lib/level-settle.ts`。
     */
    levelCountdown?: number | null;
    /**
     * 【2026-09-30】复习结果四圆点的原材料（JSON 字符串）：
     * `{"planned":["right",null,null],"last":"wrong"}`
     * 规则全在 `lib/review-outcomes.ts`（计划内同步 last、计划外只动 last）。
     */
    reviewOutcomes?: string | null;
    /**
     * 【2026-10-10】这道题在**题间从属关系**里的样子（主题 / 附题 / 孤题 + 关联题清单）。
     * 由详情接口顺带返回（见 `lib/item-link-store.ts` 的 `loadLinkView`），**不用再发一次请求**。
     */
    link?: LinkView | null;
}

/**
 * 【2026-09-29】年级/学期的固定选项 —— 他定的：试题信息里直接下拉，不再自由输入。
 * 覆盖小学（一~六）× 上下学期 + 初中（七~九）+ 高中（高一~高三）× 上下学期。
 * ⚠️ 数据库里已有的旧值如果不在清单里（如"三年级"），会作为「原值」补在最后，不会丢。
 * 【2026-10-01】清单已抽到 `lib/grade-semester-options.ts`（日积月累页要用同一份，别抄第二份）。
 */
const GRADE_SEMESTER_OPTIONS: string[] = [
    ...GRADE_SEMESTER_OPTIONS_SHARED,
];

export default function ErrorDetailPage() {
    const params = useParams();
    const router = useRouter();
    const { t, language } = useLanguage();
    /** 本页新文案的双语助手（与列表页/复练卷页同一写法） */
    const L = (zh: string, en: string) => (language === "zh" ? zh : en);
    /**
     * 【2026-10-01】`?back=` —— 从扫码那边点进来的"上一步"（见返回键那段注释）。
     * ⚠️ 只认**站内路径**（`/` 开头且不是 `//`）：`back` 是从地址栏读来的，
     *    不校验的话它就变成一个"想跳哪就跳哪"的开放重定向口子。
     * 在 effect 里读 `window.location`：服务端渲染时没有 window。
     */
    const [backTo, setBackTo] = useState<string | null>(null);
    useEffect(() => {
        const b = new URLSearchParams(window.location.search).get("back");
        if (b && b.startsWith("/") && !b.startsWith("//")) setBackTo(b);
    }, []);
    const [item, setItem] = useState<ErrorItemDetail | null>(null);

    /**
     * 【2026-10-03 他要求】在详情页直接跳**上一题 / 下一题**，不用退回列表再点一次。
     * 顺序取"这道题所在错题本的**默认列表顺序**"（走列表接口的 `mode=ids`，口径与列表页一致）。
     * ⚠️ 没关联错题本、或列表拿不到 ⇒ 整组按钮不显示（导航是锦上添花，不能挡路）。
     * ⚠️ 这段**必须放在 `item` 声明之后** —— 渲染期要用 `item?.notebookId`，提前会踩 TDZ。
     */
    const [siblingItemIds, setSiblingItemIds] = useState<string[]>([]);
    const notebookIdForNav = item?.notebookId ?? null;
    useEffect(() => {
        if (!notebookIdForNav) {
            setSiblingItemIds([]);
            return;
        }
        let alive = true;
        (async () => {
            try {
                const res = await apiClient.get<{ ids: string[] }>(
                    `/api/error-items/list?notebookId=${notebookIdForNav}&mode=ids`,
                );
                if (alive) setSiblingItemIds(res.ids || []);
            } catch {
                if (alive) setSiblingItemIds([]);
            }
        })();
        return () => {
            alive = false;
        };
    }, [notebookIdForNav]);

    const myIdx = siblingItemIds.indexOf(String(params.id));
    const prevItemId = myIdx > 0 ? siblingItemIds[myIdx - 1] : null;
    const nextItemId =
        myIdx >= 0 && myIdx < siblingItemIds.length - 1 ? siblingItemIds[myIdx + 1] : null;
    /**
     * 【2026-10-12 需求第 15 条】题号那个二维码的 data URL。
     * 码的内容 = **题号本身**（`item.source`）—— 与印在纸上的那个码同一个载荷，
     * 所以扫它由 `/api/scan` 走同一条反查路，落到这一屏，不会多出第二套地址。
     * ⚠️ 没有题号的老题（`source` 为空）⇒ 不画码（画一个"空码"等于骗人去扫）。
     */
    const [itemQr, setItemQr] = useState<string | null>(null);
    const itemSourceForQr = item?.source ?? null;
    useEffect(() => {
        let alive = true;
        if (!itemSourceForQr) {
            setItemQr(null);
            return;
        }
        void makeQrDataUrl(itemSourceForQr, { width: 180, margin: 1 })
            .then((url) => {
                if (alive) setItemQr(url);
            })
            .catch((error) => {
                // 生成失败就当没有（少一个码，不影响这一页任何别的功能）
                console.error("Failed to render item QR:", error);
                if (alive) setItemQr(null);
            });
        return () => {
            alive = false;
        };
    }, [itemSourceForQr]);

    /**
     * 【2026-10-13 他拍板的设计】这道题的**状态**（新 / 要练 / 复练中 / 退休）——
     * 由 `reviewOutcomes`（那四个圆圈里的事实）**现算**，不落库。
     * ⚠️ 跟着 `item.reviewOutcomes` 走：他在卡片上改圆圈，上面那句话立刻跟着变。
     */
    const reviewStatus = useMemo(() => reviewStatusOf(item?.reviewOutcomes), [item?.reviewOutcomes]);

    /**
     * 【2026-10-15 新】顶栏那两行要用的派生值（`docs\14` §7.4）。
     *
     * 布局（与空空逐字核对无误的"混合版"）：
     * ```
     * 题号                              🥐 3天
     * 深挖 2 ｜ 复练 1   [二维码]        B该练
     * ```
     * · 题号在上、"深挖 2 ｜ 复练 1"在题号**正下方**（左对齐）
     * · 二维码**紧贴**这坨文字的右边，**上沿齐题号、下沿齐深挖那一行**
     * · 🥐3天 / B该练 两行贴**整行最右**、右对齐
     *
     * ⚠️ 判据一律用 lib 里的纯函数（`isPreMastered`），别在页面里重写定义。
     */
    const attentionLevel = attentionLevelOf(item?.attention);
    /** 倒数天数（真实值；null/NaN 时不显示天数，只显示图标） */
    const countdownDays =
        item?.levelCountdown === null || item?.levelCountdown === undefined
            ? null
            : Math.max(0, Number(item.levelCountdown));
    const isPreMasteredNow = isPreMastered(item?.attention, item?.levelCountdown);
    const isMasteredNow = Number(item?.masteryLevel) >= 2;
    /** 冻结 = 已掌握 或 预掌握（不再参与等级变化；图标显示黑白） */
    const isFrozenNow = isMasteredNow || isPreMasteredNow;

    const [loading, setLoading] = useState(true);
    /** 【2026-12-30】板块折叠/展开（localStorage 阅读偏好；题目永不隐藏） */
    const { collapsed, toggle: toggleSection, expand: expandSection, hideAll: hideAllSections, showAll: showAllSections } = useDetailCollapse();
    /** 老题遗留的「你的笔记/答案」并进日积月累中 */
    const [migratingNote, setMigratingNote] = useState(false);
    const [isImageViewerOpen, setIsImageViewerOpen] = useState(false);
    const [printFigureBusy, setPrintFigureBusy] = useState(false);
    const [isEditingTags, setIsEditingTags] = useState(false);
    const [tagsInput, setTagsInput] = useState<string[]>([]);
    /**
     * 【2026-11-02 真真】**标签名 → 库里的节点 id**。
     *
     * 为什么需要它：`tagsInput` 只有名字，而保存时后端只能"按名字猜"。
     * 词表里「小数减法」在四年级下、五年级上各有一个 ⇒ 唯一同名不成立 ⇒ 放弃
     * ⇒ 人明明点选了，保存完标签没变（空空 11-02 报的那个 bug）。
     *
     * 人手点选时**本来就有 id**（`item.tags[].id` / 树形对话框回的 `{id,name}`），
     * 之前只把名字抄进 `tagsInput`、id 扔了 —— 这是信息丢失，不是能力不足。
     * 现在存下来，保存时一起送，后端认 id 不再猜。
     *
     * 手打的词没有 id ⇒ 仍走名字解析（解析不上会回 `unmatchedTags` 提示）。
     */
    const [tagIdsByName, setTagIdsByName] = useState<Record<string, string>>({});
    const [exportState, setExportState] = useState<"idle" | "doing" | "ok" | "err">("idle");
    /** 【2026-11-01 两段式】手动重新归位：failed 之后的第二次机会 */
    const [relocating, setRelocating] = useState(false);
    /** 【2026-10-19 空空第 2 条】右上角「举一反三」现在是一扇门（练习 / 扫码关联 / 拍照新增） */
    const [practiceOpen, setPracticeOpen] = useState(false);
    /**
     * 【2026-11-01 真真】「从标准标签库选」对话框。
     * 空空："这些知识点都是散装的，没有逻辑性……我需要像标准标签库一样的呈现，
     *        能够找对科目、年级、学期、单元，最终找准那个标签。"
     * ⇒ 编辑态在「保存 / 取消」右边加一个按钮，点开树形选择。
     */
    const [tagPickerOpen, setTagPickerOpen] = useState(false);

    /**
     * 【2026-10-20 第 3 条】**从主页「举一反三」扫码进来的**：
     * `/scan?practice=1` 扫到裸题号会跳到这里并带 `?practice=1` ⇒ 自动弹出对话框。
     * ⚠️ 只在挂载时读一次 `window.location`（不用 `useSearchParams`，避免把页面拖进
     *    Suspense 边界 —— 本项目 2026-10-01 正因漏包炸过构建）。
     * ⚠️ `react-hooks/set-state-in-effect` 是 error：这里必须 setState 一次，显式豁免。
     */
    useEffect(() => {
        const qs = new URLSearchParams(window.location.search);
        if (qs.get("practice") === "1") setPracticeOpen(true);
    }, []);

    /**
     * 【2026-11-05 空空】**这一屏是从哪来的 —— 切"上一题/下一题"时要原样带过去。**
     *
     * 原来切题只 push `/error-items/<新id>`，把 `?back=` 丢了。
     * 后果：从 `/by-tag/x` 点进来、连看五道，一按返回落到错题本（默认兜底），
     * 而不是回那个标签页 —— 他昨天刚为这个"来回跳"提过需求。
     *
     * 用 ref 不用 state：它只给点击那一刻用，不该触发重渲染；
     * 也用不着 setState-in-effect 那条豁免。
     */
    const backTargetRef = useRef<string | null>(null);
    useEffect(() => {
        backTargetRef.current = new URLSearchParams(window.location.search).get("back");
    }, []);

    /** 切到另一道题时，把当前这一层的 `back` 带过去（没有就不带，兜底目标不变） */
    const siblingHref = (id: string) => {
        const b = backTargetRef.current;
        return b ? `/error-items/${id}?back=${encodeURIComponent(b)}` : `/error-items/${id}`;
    };
    // 需求六：「AI 重新分析」——用原图重跑 AI，进审核页，确认保存才覆盖
    const [reanalyzeData, setReanalyzeData] = useState<ParsedQuestion | null>(null);
    const [isReanalyzing, setIsReanalyzing] = useState(false);

    /**
     * 【2026-10-16 如如】「复习结果」那张表格要读的**流水**（最多 4 条，正序）。
     * ⚠️ 单独一个接口、**不塞进主 GET** —— 详情页本来就慢（`docs\17`），
     *    而这块只在"打开页面"和"改完一条"时需要（见 `fetchReviewEvents`）。
     */
    const [reviewEvents, setReviewEvents] = useState<ReviewEventRowView[]>([]);
    const [reviewBusy, setReviewBusy] = useState(false);

    /**
     * 【2026-10-10】题间从属关系（主题 / 附题）：
     *   · `linkNote` —— 服务端在做完"取关/升变/恢复"后回的那句话（显示在关联区里，**不弹窗**）
     *   · `linkBusy` —— 哪个动作正在跑（防止连点两次）
     * ⚠️ 这两个 state **必须声明在顶部这一批里**：组件中间有 `if (loading) return …`
     *    那种早退，写在后面会让"从加载中变成加载完"时 hook 数量变化 ⇒ React 直接报错
     *    （2026-10-09 踩过一模一样的坑）。
     */
    const [linkNote, setLinkNote] = useState("");
    const [linkBusy, setLinkBusy] = useState<null | "unlink" | "promote" | "restore" | "dissolve">(null);

    const [educationStage, setEducationStage] = useState<string | undefined>(undefined);

    useEffect(() => {
        // Fetch user info for education stage
        apiClient.get<UserProfile>("/api/user")
            .then(user => {
                if (user && user.educationStage) {
                    setEducationStage(user.educationStage);
                }
            })
            .catch(err => console.error("Failed to fetch user info:", err));

        if (params.id) {
            /** 换了一道题 ⇒ 上一条"关联操作"的提示就不该再挂着了 */
            setLinkNote("");
            fetchItem(params.id as string);
        }
    }, [params.id]);

    /**
     * 【2026-09-29】这些 md 字段改成**一直可编辑**（不再点"编辑"）⇒ 输入状态必须在
     * 题目载入时初始化一次。
     * ⚠️ 依赖只写 `item?.id`：改试题信息（错题本/年级/等级/错因）会重新拉整条 item，
     *    但**不能**顺手把正在编辑的正文覆盖掉（那会把没保存的改动洗没）。
     */
    useEffect(() => {
        if (!item) return;
        setQuestionInput(item.questionText ?? "");
        setAnswerInput(item.answerText ?? "");
        setAnalysisInput(item.analysis ?? "");
        setMistakeAnalysisInput(item.mistakeAnalysis ?? "");
        // eslint-disable-next-line react-hooks/exhaustive-deps -- 只在换题时初始化，见上
    }, [item?.id]);

    /**
     * 【2026-11-04 审计 B5】**详情页也要防"旧响应覆盖新题"。**
     *
     * 现象：快速点"下一题"，A 的响应比 B 的晚到 ⇒ 地址栏是 B、内容是 A，
     * 而且这时候保存，改的是 **A**（不是他以为的 B）。数据被改在不该改的题上。
     * 每次取数领一个号，回来对不上号就整份丢掉。
     */
    const fetchSeqRef = useRef(0);

    const fetchItem = async (id: string) => {
        const seq = ++fetchSeqRef.current;
        try {
            const data = await apiClient.get<ErrorItemDetail>(`/api/error-items/${id}`);
            if (seq !== fetchSeqRef.current) return;
            setItem(data);
        } catch (error) {
            if (seq !== fetchSeqRef.current) return;
            console.error(error);
            alert(t.common?.messages?.loadFailed || 'Failed to load item');
            router.push("/notebooks");
        } finally {
            if (seq === fetchSeqRef.current) setLoading(false);
        }
    };

    /**
     * 【2026-11-01 两段式】手动把这道题重新送进归位队列。
     *
     * 只在 failed 时显示这个按钮。为什么不让它自动无限重试：
     * 用户明确说过"安稳最重要，怕一直打接口"。手动点一次，是人的判断。
     */
    const handleRelocate = async () => {
        if (!item || relocating) return;
        setRelocating(true);
        try {
            await apiClient.post(`/api/error-items/${item.id}/relocate`, {});
            /* 立刻切成 pending，让轮询接管后续刷新（不用手动刷新页面） */
            setItem((prev) => (prev ? { ...prev, tagStatus: 'pending' } : prev));
        } catch (e) {
            console.error(e);
            alert('重新归位没能启动，稍后再试');
        } finally {
            setRelocating(false);
        }
    };

    /**
     * 【2026-11-01 两段式】标签在保存后由后台补，这期间每 3 秒看一次。
     *
     * 只轮询 20 次（约 1 分钟）就停 —— 后台那边自己也只重试 2 次，
     * 一分钟还没好，多半是失败了（tagStatus 会变成 'failed'，提示里会说）。
     * 不做无限轮询：那会一直打接口，白天开着一堆标签页时很浪费。
     */
    useEffect(() => {
        if (item?.tagStatus !== 'pending') return;
        let tries = 0;
        const itemId = item.id;
        const timer = setInterval(async () => {
            tries += 1;
            try {
                const data = await apiClient.get<ErrorItemDetail>(`/api/error-items/${itemId}`);
                setItem(data);
            } catch {
                /* 这一次失败不处理，下一次再试 */
            }
            if (tries >= 20) clearInterval(timer);
        }, 3000);
        return () => clearInterval(timer);
    }, [item?.tagStatus, item?.id]);

    /**
     * 【2026-10-16 如如】拉这道题的**复习流水**（表格用；最多 4 条、正序）。
     *
     * ⚠️ 失败**不弹窗**：它只是卡片里的一小块，够不上打断他（与"失败一律提示"那条的边界是
     *    **"这次操作有没有意义"** —— 拉一块只读数据失败，弹窗只会让他莫名紧张）。
     */
    /**
     * 【2026-10-29 审计修复】**这一条是竞态**：快速点"上一题/下一题"时，
     * 上一道题的流水可能在切过去之后才回来，直接盖到新题的表格上（4 个圈显错）。
     * 用"当前题 id"做闸：回来时不是当前题，就丢掉。
     */
    const currentItemIdRef = useRef<string | null>(null);
    const fetchReviewEvents = useCallback(async (id: string) => {
        try {
            const res = await apiClient.get<{ events: ReviewEventRowView[] }>(
                `/api/error-items/${id}/review-events`,
            );
            const now = currentItemIdRef.current;
            if (now && now !== id) return;
            setReviewEvents(res?.events ?? []);
        } catch (error) {
            console.error(error);
        }
    }, []);

    /* 当前题 id 记在 ref 里：异步回来时用它判断"还是不是同一道题" */
    useEffect(() => {
        currentItemIdRef.current = item?.id ?? null;
    }, [item?.id]);

    useEffect(() => {
        if (item?.id) void fetchReviewEvents(item.id);
    }, [item?.id, fetchReviewEvents]);

    /* ================= 【2026-10-10】题间从属关系：取关 / 升变 / 恢复 ================= */
    /**
     * 三个动作打的是**同一个接口**（`POST /api/error-items/link`）——
     * 规则、写库、留痕全在服务端那一处（见 `lib/item-link.ts`），界面只负责"点了哪个"。
     *
     * ⚠️ 成功后**不弹窗**：只把服务端回的那句话显示在关联区里。
     *    因为界面本身会立刻变（标题颜色、关联清单、按钮都跟着换），
     *    再弹一个"操作成功"纯属多一次点击（他的偏好：界面反馈代替成功提示，失败才弹）。
     */
    const actOnLink = async (action: "unlink" | "promote" | "restore" | "dissolve") => {
        if (!item) return;
        // 这几件事"牵一发动全身"（会连带改别的题），先问一句 —— 恢复关联不改变任何题，不用问
        if (action === "dissolve") {
            const count = item.link?.role === "root" ? item.link.children.length : 1;
            const ok = window.confirm(
                L(
                    `解散后：这一组题的主附关系会**全部解除**（主题「${linkRootLabel}」与名下 ${count} 道附题），都变回互不相干的独立题目。错题本身一道都不会少。要继续吗？`,
                    `Dissolve this group? The main question and its ${count} attached question(s) all become standalone. No question is deleted. Continue?`,
                ),
            );
            if (!ok) return;
        }
        if (action === "unlink") {
            const ok = window.confirm(
                L(
                    '取关后这道题变成独立题目，主题那边的清单也会少一条。要继续吗？',
                    'Detach this question? It becomes standalone and leaves the main question’s list.',
                ),
            );
            if (!ok) return;
        }
        if (action === "promote") {
            const ok = window.confirm(
                L(
                    '升变后：这道题成为主题，原主题降为附题，原主题名下的其他附题一并转过来。要继续吗？',
                    'This question becomes the main one; the previous main and its other attached questions come along. Continue?',
                ),
            );
            if (!ok) return;
        }
        setLinkBusy(action);
        try {
            const res = await apiClient.post<{ ok: boolean; message?: string }>("/api/error-items/link", {
                action,
                id: item.id,
            });
            if (!res?.ok) {
                alert(res?.message || L("操作没有完成，请重试", "The action could not be completed."));
                return;
            }
            setLinkNote(res.message || "");
            /** 重新拉一次：角色、关联清单、标题颜色都跟着服务端的最新状态走 */
            await fetchItem(item.id);
        } catch (error) {
            console.error(error);
            alert(L("操作没有完成，请重试", "The action could not be completed."));
        } finally {
            setLinkBusy(null);
        }
    };

    const toggleMastery = async () => {
        if (!item) return;

        /**
         * ⚠️⚠️【2026-10-17 修 bug】这里原来自己写了一个"下一档"：`masteryLevel > 0 ? 0 : 1`。
         *
         * 后果：**点"标记为已掌握"写进去的是 1（复习中），永远到不了 2** ⇒
         *   ① 详情页看起来"开关打开了"（本地 state 改成 1）；
         *   ② 可退出再进错题本，错题卡读的是 `masteryLevel >= 2` ⇒ 仍然显示"**待复习**"；
         *   ③ 而"已掌握 ⇒ 未掌握"那个方向是对的（2 → 0），所以他只看到"一进一出不对劲"。
         *
         * ⇒ 下一档**只许用 `nextMasteryLevel()`**（唯一实现在 `lib/level-settle.ts`）。
         *   掌握开关在本项目有**三个入口**（错题卡 / 扫码单题卡 / 详情页），
         *   各写一套必然分叉 —— 这条已加看门测试（`mastery-toggle-guard.test.ts`）。
         */
        const newLevel = nextMasteryLevel(item.masteryLevel);

        try {
            const res = await apiClient.patch<{ linkNote?: string }>(`/api/error-items/${item.id}/mastery`, { masteryLevel: newLevel });
            setItem((prev) => (prev ? { ...prev, masteryLevel: newLevel } : prev));
            /**
             * 【2026-10-10】标"已掌握"现在可能**顺带动了关联**（人工标附题 ⇒ 断开；
             * 标主题 ⇒ 附题跟着标）。服务端会把这件事用一句话回在 `linkNote` 里 ——
             * 显示出来，并**重新拉一次这道题**，否则页面上的角标/关联区还是旧的
             * （那就会变成"我点了一下，它自己动了，但界面没跟上"）。
             */
            if (res?.linkNote) {
                setLinkNote(res.linkNote);
                await fetchItem(item.id);
            }
            /**
             * 【2026-10-18 空空要求】**成功不弹窗**。
             *
             * 他的原话：*"我点击左上角的'标记为已掌握'，总要跳出一个要我确定的对话框，
             *   这个是没有必要的，反正只有一个确定键，而且能够调整掌握情况的地方又不止这一处。"*
             *
             * 这本来就是个 `alert('Marked as mastered')` 成功提示（只有一个确定键，与确认框长得一样）。
             * ⇒ 直接删掉：**界面本身已经变了**（按钮文字与角标跟着换），再点一次"确定"纯属多余。
             * ⚠️ 失败提示**保留**（`catch` 里那条 `alert(updateFailed)`）—— "静默失败"才是最坏的。
             * 📌 这与项目既定的"界面反馈代替成功提示、失败才弹"一致（见 `actOnLink` 那段注释）。
             */
        } catch (error) {
            console.error(error);
            alert(t.common?.messages?.updateFailed || 'Update failed');
        }
    };

    /**
     * 【custom-v24】删除 = 移入回收箱，不再是真删。
     *
     * 原实现打的是 `/api/error-items/[id]/delete`，那条路由里写的是 `prisma.errorItem.delete()`，
     * 是**物理删除**：记录直接从库里消失，回收箱 (`deletedAt != null`) 自然也查不到，
     * 与「所有删除都先进回收箱」的既定口径正好相反（用户反馈的正是这条）。
     *
     * 现改打 `/api/error-items/[id]` 的 DELETE：该路由默认**软删**（写 deletedAt），
     * 只有显式带 `?hard=1` 才彻底删除，而 `hard=1` 只由回收箱页的「彻底删除」使用。
     * 这样：详情页删 → 进回收箱 → 可还原；回收箱里再删 → 才真删。
     */
    const deleteItem = async () => {
        if (!item) return;

        const confirmMessage = t.common?.messages?.confirmMoveToTrash
            || 'Move this question to the trash? You can restore it from the trash later.';
        if (!confirm(confirmMessage)) return;

        try {
            await apiClient.delete(`/api/error-items/${item.id}`);
            alert(t.common?.messages?.moveToTrashSuccess || 'Moved to trash');
            if (item.notebookId) {
                router.push(`/notebooks/${item.notebookId}`);
            } else {
                router.push('/notebooks');
            }
        } catch (error) {
            console.error(error);
            alert(t.common?.messages?.deleteFailed || 'Delete failed');
        }
    };

    const exportToObsidian = async () => {
        if (!item) return;
        if (!item.source) {
            setExportState("err");
            setTimeout(() => setExportState("idle"), 4000);
            return;
        }
        setExportState("doing");
        try {
            await apiClient.post(`/api/error-items/${item.id}/export-obsidian`, {});
            setExportState("ok");
            setTimeout(() => setExportState("idle"), 3000);
        } catch (error) {
            console.error(error);
            setExportState("err");
            setTimeout(() => setExportState("idle"), 4000);
        }
    };

    /**
     * 需求六：用原始图片重新跑一次 AI 分析（换 API / 换模型后想重跑也走这里）。
     * 只更新「知识点 / 题目 / 参考答案 / 解析 / 错因」，保存时不传
     * 错题本、年级学期、题号、打印次数，因此这些字段保持不变。
     */
    const handleReanalyze = async () => {
        if (!item) return;
        if (!item.originalImageUrl) {
            alert(t.detail?.aiReanalyzeNoImage || "这道题没有原始图片，无法用 AI 分析。");
            return;
        }
        setIsReanalyzing(true);
        try {
            /**
             * 【2026-11-09 空空】**这里原来没传 timeout —— 用的是 apiClient 默认的 60 秒。**
             *
             * 批量上传那条路传的是设置页的值（180/300 秒），所以同样的图、同样的接口、
             * 同一个提示词，**批量能过，这里必挂** —— 差别只在这一行参数上。
             *
             * 推理模型分析一道高中题经常要 100 秒以上，60 秒连"想完"都等不到，
             * 前端先 abort，界面上就只有"AI 分析失败"。
             *
             * 现场取一次设置（局域网几十毫秒）：改了设置立即生效，不用重开页面。
             */
            const cfg = await apiClient.get<AppConfig>("/api/settings").catch(() => null);
            const aiTimeout = cfg?.timeouts?.analyze || 180000;
            const data = await apiClient.post<ParsedQuestion>(
                "/api/analyze",
                {
                    imageBase64: item.originalImageUrl,
                    language,
                    notebookId: item.notebookId || undefined,
                },
                { timeout: aiTimeout },
            );
            setReanalyzeData(data);
        } catch (error) {
            console.error(error);
            alert(t.detail?.aiReanalyzeFailed || "AI 分析失败，请重试。");
        } finally {
            setIsReanalyzing(false);
        }
    };

    /** 审核页点「保存」：只覆盖分析类字段，题号/打印次数/所属本不动 */
    const handleReanalyzeSave = async (data: ParsedQuestionWithSubject) => {
        if (!item) return;
        try {
            await apiClient.put(`/api/error-items/${item.id}`, {
                questionText: data.questionText,
                answerText: data.answerText,
                analysis: data.analysis,
                knowledgePoints: data.knowledgePoints,
                /* 【2026-10-31】重新分析给的是坐标，一起送过去，否则又要靠名字猜册 */
                ...(data.knowledgeRefs ? { knowledgeRefs: data.knowledgeRefs } : {}),
                ...(data.bookReason ? { bookReason: data.bookReason } : {}),
                wrongAnswerText: data.wrongAnswerText,
                mistakeAnalysis: data.mistakeAnalysis,
                mistakeStatus: data.mistakeStatus,
            });
            /**
             * 【2027-01-02 修】把详情页各编辑框的本地状态同步成刚保存的 AI 结果。
             * 原来只 fetchItem(item.id) 更新 item；而初始化 effect 依赖 [item?.id]，同题 id 不变不重跑
             * ⇒ 题干/答案/解析/错因的编辑器还显示保存前的旧内容（新题常是空的，看起来像"保存后解析没了"，
             * 其实库里已有，刷新才出来）。这里显式用保存的 data 覆盖本地输入态，再把服务端权威值拉回来。
             */
            setQuestionInput(data.questionText ?? "");
            setAnswerInput(data.answerText ?? "");
            setAnalysisInput(data.analysis ?? "");
            setMistakeAnalysisInput(data.mistakeAnalysis ?? "");
            setReanalyzeData(null);
            await fetchItem(item.id);
        } catch (error) {
            console.error(error);
            // 交给 CorrectionEditor 的保存按钮统一提示并保持审核页打开（不要静默吞掉）
            throw error;
        }
        // 【2026-09-29】成功不再弹窗（同上）：审核页会关闭、列表会刷新，本身就是反馈
    };

    const startEditingTags = () => {
        if (item) {
            /**
             * 【2026-11-02 真真】进编辑态时**顺手记下 name → id**。
             *
             * 这里是最值钱的一处：`item.tags` 本身就带 id，只是以前只抄了名字。
             * 有了这张表，哪怕她只删一个标签就保存，其余的也不会因为"同名多个"而丢掉。
             */
            const ids: Record<string, string> = {};

            // 优先使用新的 tags 关联
            if (item.tags && item.tags.length > 0) {
                for (const t of item.tags) ids[t.name] = t.id;
                setTagsInput(item.tags.map(t => t.name));
            } else if (item.knowledgePoints) {
                // 回退到旧的 knowledgePoints 字段（只有名字，没有 id）
                try {
                    const tags = JSON.parse(item.knowledgePoints);
                    setTagsInput(tags);
                } catch (e) {
                    setTagsInput([]);
                }
            } else {
                setTagsInput([]);
            }
            setTagIdsByName(ids);
            setIsEditingTags(true);
        }
    };

    const saveTagsHandler = async () => {
        try {
            /**
             * 【2026-11-02 真真】**保存时带上 id，别让后端按名字猜。**
             *
             * 原来只送 `knowledgePoints`（名字数组），后端走 `legacy` 分支，
             * 规则是"全库唯一同名才认" —— 像「小数减法」这种跨册重名的词
             * 一条都认不出来，于是 `tags` 一个都不更新，人看到的还是旧标签。
             *
             * 现在：有 id 的送 id（`matchedBy: 'human'`，直接认）；
             * 手打的没有 id，照旧送名字让后端尽力解析。
             */
            const refs = tagsInput.map((name) =>
                tagIdsByName[name]
                    ? { name, tagId: tagIdsByName[name] }
                    : { name, legacy: true as const },
            );

            const res = await apiClient.put<{ unmatchedTags?: string[] }>(`/api/error-items/${item?.id}`, {
                knowledgePoints: tagsInput,
                knowledgeRefs: refs,
                /**
                 * 清空所有标签是一个**明确的意图**，得让后端知道。
                 * 否则它会把"空数组"和"解析全失败"当成一回事，两种都保留原标签 ——
                 * 那就变成"标签删不掉了"。
                 */
                ...(tagsInput.length === 0 ? { clearTags: true } : {}),
            });

            setIsEditingTags(false);
            await fetchItem(params.id as string);

            /**
             * 【2026-11-02】**没归类的词必须说出来。**
             * 之前这个响应体里的 `unmatchedTags` 前端根本没读 ——
             * 表现就是"点了保存、看起来成功了、标签却没变"，人只能自己发现。
             */
            const missed = res?.unmatchedTags ?? [];
            if (missed.length > 0) {
                alert(
                    L(
                        `有 ${missed.length} 个标签在标准标签库里找不到，没存上：\n${missed.join('、')}\n\n请改用「从标签库选」，或确认这个说法在库里存在。`,
                        `${missed.length} tag(s) could not be matched and were not saved://n${missed.join(', ')}`,
                    ),
                );
            }
            // 【2026-09-29】成功不再弹窗（同上）：编辑态关闭、标签即刷新，本身就是反馈
        } catch (error) {
            console.error("[Frontend] Error updating:", error);
            alert(t.common?.messages?.updateFailed || 'Update failed');
        }
    };

    const cancelEditingTags = () => {
        setIsEditingTags(false);
        setTagsInput([]);
    };

    /**
     * 【2026-09-29】试题信息的可改项（错题本/年级学期/错题等级/错因）**直接摆成下拉**，
     * 改即存 —— 他定的："不用点击编辑再修改"。
     *
     * 每次只送改的那一个字段（服务端 PUT 本来就是逐字段校验、逐字段留痕）。
     * ⚠️ 成功后**必须整条刷新**：改「错因」可能让服务端自动派生「错题等级」，
     *    本地 setItem 对不齐 —— 这正是"派生+落定快照"的规矩，要以服务端为准。
     */
    /**
     * 【2026-12-29 打印自带小图】详情页原图旁勾选框：关掉后复练/积累/深挖/模仿纸都不再印橙框题图
     * （题目文字里已经有 AI 转成表格/文字的内容时，不必再印原图）。没有橙框的题不显示勾选框。
     */
    const togglePrintFigure = async (checked: boolean) => {
        if (!item || printFigureBusy) return;
        setPrintFigureBusy(true);
        try {
            await apiClient.put(`/api/error-items/${item.id}`, { printFigure: checked });
            setItem((prev) => (prev ? { ...prev, printFigure: checked } : prev));
        } catch (error) {
            console.error(error);
            alert(L("保存失败，请重试", "Failed to save, please try again"));
        } finally {
            setPrintFigureBusy(false);
        }
    };

    const patchMetadata = async (patch: Record<string, unknown>) => {
        if (!item) return;
        try {
            await apiClient.put(`/api/error-items/${item.id}`, patch);
            fetchItem(params.id as string);
        } catch (error) {
            console.error(error);
            alert(t.common?.messages?.updateFailed || 'Update failed');
        }
    };

    /**
     * 【2026-10-16 如如】复习结果的**三次写入** —— 全部发 `reviewEvent`（唯一写入口）。
     *
     * 出处：`docs\18` §4.2（表格里点一下改/删）+ §六（**逐条即时**，
     * 不再有"离开页面时统一落定"那回事）。
     *
     * ⚠️ 写完**只重拉这一小块流水**，不重拉整条题：这里正是连点的地方，重拉会让整页闪。
     *    但服务端**顺带改掉的**那三个字段（缓存 / 等级 / 倒数）要就地补上，
     *    否则顶栏的"还剩几天"和下面那句状态会显示成旧值。
     * ⚠️ 失败时拉真实数据回正（**失败提示一律保留** —— 这条项目里一直有效）。
     */
    const putReviewEvent = async (body: ReviewEventDraft | ReviewEventPatchDraft) => {
        if (!item) return;
        setReviewBusy(true);
        try {
            const updated = await apiClient.put<Partial<ErrorItemDetail> & { reviewEventFailed?: boolean }>(
                `/api/error-items/${item.id}`,
                { reviewEvent: body },
            );
            /**
             * 【2026-11-05 审计 R2-6】**结果没进流水要说出来。**
             *
             * 服务端现在会在流水写失败时回这个标志（而不是静默 200）。
             * 不说的话，界面上的圈跳过去了、其实没记上，家长以为孩子这次结果已入账。
             * 不阻塞"改题"那条路（备注/标签照常存），只提示重试这一次。
             */
            if (updated.reviewEventFailed) {
                alert(
                    L(
                        "这次结果没记上（库忙或连接中断）。请再点一次。",
                        "This result was not saved. Please tap it again.",
                    ),
                );
                void fetchItem(item.id);
                return;
            }
            setItem((prev) =>
                prev
                    ? {
                          ...prev,
                          reviewOutcomes: updated.reviewOutcomes ?? prev.reviewOutcomes,
                          attention: updated.attention ?? prev.attention,
                          levelCountdown: updated.levelCountdown ?? prev.levelCountdown,
                          masteryLevel: updated.masteryLevel ?? prev.masteryLevel,
                      }
                    : prev,
            );
            await fetchReviewEvents(item.id);
        } catch (error) {
            console.error(error);
            alert(t.common?.messages?.updateFailed || 'Update failed');
            fetchItem(item.id);
        } finally {
            setReviewBusy(false);
        }
    };

    /** 记一条（**时间 = 现在**、来源 = 本页录入） */
    const recordReviewEvent = (outcome: ReviewOutcome) =>
        putReviewEvent(reviewEventDraft({ outcome, plannedIndex: null, source: 'detail_page' }));

    /** 改某一条的结果（日期、来源、卷号都不动） */
    const changeReviewEvent = (eventId: string, outcome: ReviewOutcome) =>
        putReviewEvent(reviewEventUpdateDraft(eventId, outcome));

    /** 删某一条 */
    const removeReviewEvent = (eventId: string) => putReviewEvent(reviewEventDeleteDraft(eventId));

    // ================= 日积月累（2026-10-01 接上，路径 1：从错题来） =================

    /** 库里那一栏对应的条目（按**题号**关联、一题一条；null = 还没送过库） */
    const [insight, setInsight] = useState<{ id: string; code: string; content: string | null } | null>(null);
    /**
     * 【2026-11-19】同词头信息（服务端按归一化键精确 count，只加不改回执）。
     * null = 这条没有词头、或词典里没有同词头的其他条 ⇒ 不显示那行小字。
     */
    const [headwordInfo, setHeadwordInfo] = useState<{ word: string; others: number } | null>(null);
    const [insightInput, setInsightInput] = useState("");
    const [insightBusy, setInsightBusy] = useState<"ai" | "direct" | null>(null);
    const dirtyInsight = insightInput !== (insight?.content ?? "");

    useEffect(() => {
        const no = item?.source;
        if (!no) {
            setInsight(null);
            setHeadwordInfo(null);
            setInsightInput("");
            return;
        }
        let alive = true;
        apiClient
            .get<{
                insights: Array<{ id: string; code: string; content: string | null }>;
                headwordInfo?: { word: string; others: number } | null;
            }>(
                `/api/insights?errorItemNo=${encodeURIComponent(no)}`,
            )
            .then((res) => {
                if (!alive) return;
                const row = res.insights?.[0] ?? null;
                setInsight(row ? { id: row.id, code: row.code, content: row.content } : null);
                setInsightInput(row?.content ?? "");
                setHeadwordInfo(res.headwordInfo ?? null);
            })
            .catch((error) => console.error(error));
        return () => {
            alive = false;
        };
    }, [item?.id, item?.source]);

    /**
     * 送进日积月累库（【直送】与【AI 送】共用的最后一步）。
     * ⚠️ 服务端按**题号**当钥匙：已有就覆盖（编号不变），没有才新建 —— 客户端不需要记编号。
     */
    const upsertInsight = async (content: string) => {
        if (!item?.source) return null;
        const created = await apiClient.post<{ id: string; code: string; content: string | null }>(
            "/api/insights",
            {
                dateKey: dayKey(new Date()),
                gradeSemester: item.gradeSemester || null,
                subject: item.notebook?.subject || null,
                content,
                errorItemNo: item.source,
                source: "question",
            },
        );
        setInsight({ id: created.id, code: created.code, content: created.content });
        setInsightInput(created.content ?? "");
        return created;
    };

    /** 【直送】：不做 AI 分析，把栏里的内容原样送进库 */
    const directSendInsight = async () => {
        if (!item || !insightInput.trim()) return;
        setInsightBusy("direct");
        try {
            await upsertInsight(insightInput);
        } catch (error) {
            console.error(error);
            alert(t.common?.messages?.saveFailed || "Save failed");
        } finally {
            setInsightBusy(null);
        }
    };

    /**
     * 【AI 送】：把 **题干 + 错因 + 她写的话** 送给 AI（他拍板的第 2 项），
     * AI 把"她对这道题的理解与看法"理顺成一段话，**用斜体批注追加在原文后面**
     * （他拍板的第 1 项：保留她的原话，AI 写的用斜体），然后自动送进库。
     */
    const aiSendInsight = async () => {
        if (!item || !insightInput.trim()) return;
        setInsightBusy("ai");
        try {
            const res = await apiClient.post<{ note: string }>("/api/insights/ai", {
                errorItemNo: item.source,
                content: insightInput,
            });
            // AI 被要求只输出一段正文；这里再把换行收掉，保证斜体不被断开
            const note = (res.note || "").replace(/\s*\n+\s*/g, " ").trim();
            const next = `${insightInput.trim()}\n\n*—— AI 批注：${note}*`;
            setInsightInput(next);
            await upsertInsight(next);
        } catch (error) {
            console.error(error);
            alert(t.detail?.aiReanalyzeFailed || "AI 分析失败，请重试。");
        } finally {
            setInsightBusy(null);
        }
    };

    const [questionInput, setQuestionInput] = useState("");

    const [answerInput, setAnswerInput] = useState("");

    const [analysisInput, setAnalysisInput] = useState("");

    const [mistakeAnalysisInput, setMistakeAnalysisInput] = useState("");

    /**
     * 【2026-09-29】"有未保存改动"的统一判定 —— **一处算、两处用**：
     *   ① 决定框下面那份「保存 / 取消」出不出来；
     *   ② 决定框的边框要不要变橙黄（作为 `dirty` 传给 MdEditor）。
     * 两处共用一个判断，才不会出现"按钮冒出来了、框却没变色"这种不一致。
     * 保存成功（item 被更新 / 重新拉取）或取消（输入归位）后，这里自然变回 false ⇒ 颜色复原。
     */
    const dirtyQuestion = questionInput !== (item?.questionText ?? "");
    const dirtyAnswer = answerInput !== (item?.answerText ?? "");
    const dirtyAnalysis = analysisInput !== (item?.analysis ?? "");
    const dirtyMistakeAnalysis = mistakeAnalysisInput !== (item?.mistakeAnalysis ?? "");

    // --- Question Handlers ---
    const saveQuestionHandler = async () => {
        try {
            await apiClient.put(`/api/error-items/${item?.id}`, { questionText: questionInput });
            if (item) setItem({ ...item, questionText: questionInput });
            // 【2026-09-29】成功不再弹窗（他实测："每次保存都跳确认，太啰嗦"）：
            // 反馈改由界面承担 —— 框的橙黄边框复位、「保存 / 取消」按钮消失。
            // ⚠️ **失败提示一律保留**：静默失败比啰嗦更糟。
        } catch (error) {
            console.error(error);
            alert(t.common?.messages?.saveFailed || 'Save failed');
        }
    };

    const saveAnswerHandler = async () => {
        try {
            await apiClient.put(`/api/error-items/${item?.id}`, { answerText: answerInput });
            if (item) setItem({ ...item, answerText: answerInput });
            // 【2026-09-29】成功不再弹窗（他实测："每次保存都跳确认，太啰嗦"）：
            // 反馈改由界面承担 —— 框的橙黄边框复位、「保存 / 取消」按钮消失。
            // ⚠️ **失败提示一律保留**：静默失败比啰嗦更糟。
        } catch (error) {
            console.error(error);
            alert(t.common?.messages?.saveFailed || 'Save failed');
        }
    };

    const saveAnalysisHandler = async () => {
        try {
            await apiClient.put(`/api/error-items/${item?.id}`, { analysis: analysisInput });
            if (item) setItem({ ...item, analysis: analysisInput });
            // 【2026-09-29】成功不再弹窗（他实测："每次保存都跳确认，太啰嗦"）：
            // 反馈改由界面承担 —— 框的橙黄边框复位、「保存 / 取消」按钮消失。
            // ⚠️ **失败提示一律保留**：静默失败比啰嗦更糟。
        } catch (error) {
            console.error(error);
            alert(t.common?.messages?.saveFailed || 'Save failed');
        }
    };

    const saveMistakeHandler = async () => {
        if (!item) return;
        try {
            // 错误解答原文已弃用（看原图），只保存错因分析；状态沿用库里已有的值
            await apiClient.put(`/api/error-items/${item.id}`, {
                mistakeAnalysis: mistakeAnalysisInput,
                mistakeStatus: item.mistakeStatus || "unknown",
            });
            setItem({ ...item, mistakeAnalysis: mistakeAnalysisInput });
        } catch (error) {
            console.error(error);
            alert(t.common?.messages?.saveFailed || 'Save failed');
        }
    };

    /**
     * 【2026-12-30】老题里之前写在「你的笔记 / 答案」（userNotes）的内容：
     * 并进日积月累（按题号一题一条），然后清空旧字段，避免旧笔记一直藏在无人读的列里。
     */
    const migrateLegacyNote = async () => {
        if (!item || !item.userNotes?.trim() || migratingNote) return;
        const legacy = item.userNotes.trim();
        if (!item.source) return;
        setMigratingNote(true);
        try {
            const combined = insightInput.trim() ? `${insightInput.trim()}\n\n${legacy}` : legacy;
            const created = await upsertInsight(combined);
            if (!created) throw new Error("无法写入日积月累");
            await apiClient.patch(`/api/error-items/${item.id}/notes`, { userNotes: "" });
            setItem((prev) => (prev ? { ...prev, userNotes: "" } : prev));
        } catch (error) {
            console.error(error);
            alert(L("旧笔记转入日积月累失败，请重试", "Failed to move the old note into Takeaways, please try again"));
        } finally {
            setMigratingNote(false);
        }
    };

    if (loading) return <div className="p-8 text-center">{t.common.loading}</div>;
    if (!item) return <div className="p-8 text-center">{t.detail.notFound || "Item not found"}</div>;

    /** 【2026-10-01】"深挖了还没印"要不要提醒（题号右边那个计数要不要黄底）—— 判定只有一处 */
    const deepNudge = needsDeepPrintNudge(item);

    /**
     * 【2026-10-10】关联区要显示"对面那张卡"：
     *   附题 ⇒ 它的**主题**；被"已掌握"断开过的孤题 ⇒ 它**曾经的主题**（好给一个"恢复"）。
     */
    const linkPeerCard =
        item.link?.role === "child" ? item.link.parent : (item.link?.detachedFrom ?? null);
    /** 从关联区跳走时带上"从这道题来的"，这样对方的返回键会回到这里（而不是回错题本） */
    const linkBackQuery = `?back=${encodeURIComponent(`/error-items/${item.id}`)}`;
    /** 关联题目板块是否有内容（决定页面是否显示、导航里是否出现「关联」） */
    const showRelated = Boolean(item.link && (item.link.role !== "lone" || linkPeerCard));
    const detailNavSections: DetailSectionId[] = [...FIXED_DETAIL_SECTION_IDS, ...(showRelated ? (["related"] as DetailSectionId[]) : [])];

    /**
     * 这一组的**主题**叫什么 —— 「解散」的确认框要点名说清"解散的是哪一组"，
     * 不能只说"这一组"（他可能同时开着好几道题的页面）。
     */
    const linkRootLabel =
        item.link?.role === "root"
            ? item.source || item.id
            : item.link?.parent
              ? item.link.parent.source || item.link.parent.id
              : item.source || item.id;

    // 需求六：AI 重新分析 → 先过审核页，点保存才写回
    if (reanalyzeData) {
        return (
            <main className="min-h-screen">
                <div className="container mx-auto p-4 space-y-6 pb-20">
                    <CorrectionEditor
                        initialData={reanalyzeData}
                        onSave={handleReanalyzeSave}
                        onCancel={() => setReanalyzeData(null)}
                        imagePreview={item.originalImageUrl || null}
                        initialSubjectId={item.notebookId || undefined}
                    />
                </div>
            </main>
        );
    }

    // 优先从 tags 关联获取，回退到 knowledgePoints
    let tags: string[] = [];
    if (item.tags && item.tags.length > 0) {
        tags = item.tags.map(t => t.name);
    } else if (item.knowledgePoints) {
        try {
            const parsed = JSON.parse(item.knowledgePoints);
            tags = Array.isArray(parsed) ? parsed : [];
        } catch (e) {
            tags = [];
        }
    }

    /**
     * 【2026-10-31】标签的"位置"：册 › 章 › 节。
     *
     * 【2026-11-01 修】原来取的是 `tagResolution.section`，可那个字段在两段式写库时
     * 存的是**章名**（`section: e.chapter`）⇒ 几道题都显示成
     * 「五年级上 › 第一单元 小数的再认识和加减法」，看起来像全挂在同一个地方。
     * 现在改成用服务端按节点祖先链算好的 `sectionPath`（到节为止，
     * 因为标签名本身已经把"点"写在那儿了）。
     *
     * 用普通变量而不是 useMemo —— 这个组件在 return 之前有多处早退，
     * hook 放早了报错、放晚了违反规则（这条坑踩过）。
     */
    const tagPathLine = (() => {
        /* 首选：服务端按真实层级算的路径 */
        const fromTags = (item.tags ?? [])
            .map((t) => t.path)
            .filter((p): p is string => !!p);
        if (fromTags.length > 0) return [...new Set(fromTags)].join('　');

        /* 兜底（老接口没给 path）：退回坐标 —— 只有册和章，比不上面的准确 */
        if (!item.tagResolution) return '';
        try {
            const arr = JSON.parse(item.tagResolution) as Array<{ book?: string; section?: string }>;
            if (!Array.isArray(arr)) return '';
            const seen = new Set<string>();
            for (const r of arr) {
                if (!r.book) continue;
                seen.add(r.section ? `${r.book} › ${r.section}` : r.book);
            }
            return [...seen].join('　');
        } catch {
            return '';
        }
    })();

    return (
        <main className="min-h-screen">
            <div className="container mx-auto p-4 space-y-6 pb-20">
                <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                    <div className="flex items-center gap-4">
                        {/* 【2026-10-01】返回键去哪，看 `?back=`：
                            从扫码那边点进来的（`/scan?vol=..&item=..`）要**退回那一屏**，
                            这样"详情页 → 错题卡 → 卷浏览"的层层后退才成立；
                            平时（从错题本点进来）还是回那个错题本。 */}
                        <Link href={backTo || (item.notebookId ? `/notebooks/${item.notebookId}` : "/notebooks")}>
                            <Button variant="ghost" size="icon">
                                <ArrowLeft className="w-4 h-4" />
                            </Button>
                        </Link>
                        <h1
                            /* 【2026-10-19 手机版面第 1 批】标题分档：手机上 `text-lg`。
                               24px 的"错题详情"在手机上一行就吃掉小半屏高度（`docs\27` 病根 3）。 */
                            className="text-lg font-bold sm:text-2xl"
                            /* 【2026-10-10】"错题详情"四个字按从属角色着色：主题深红 / 附题绿
                               （颜色只在 lib/item-link.ts 定；孤题不着色 = 保持原样） */
                            style={{ color: (item.link && linkRoleColor(item.link.role)) || undefined }}
                            title={item.link ? linkRoleLabel(item.link.role, language === "zh") : undefined}
                        >
                            {t.detail.title}
                        </h1>
                        {/* 【2026-10-03 他要求】"错题详情"后面两颗三角：跳上一题 / 下一题 */}
                        {siblingItemIds.length > 1 && (
                            <div className="flex items-center gap-1">
                                <Button
                                    variant="outline"
                                    size="icon-sm"
                                    disabled={!prevItemId}
                                    title={L('上一题', 'Previous question')}
                                    onClick={() => prevItemId && router.push(siblingHref(prevItemId))}
                                >
                                    <ChevronLeft className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                    variant="outline"
                                    size="icon-sm"
                                    disabled={!nextItemId}
                                    title={L('下一题', 'Next question')}
                                    onClick={() => nextItemId && router.push(siblingHref(nextItemId))}
                                >
                                    <ChevronRight className="h-3.5 w-3.5" />
                                </Button>
                            </div>
                        )}
                    </div>

                    <div className="flex flex-wrap gap-2 justify-end">
                        {/* 【2026-10-28 空空】主页按钮放**右上角**。
                            `order-last` 让它在这一排里排到最右 —— 不用去数这排有几个按钮，
                            以后往这儿加按钮也不会把它挤到中间。 */}
                        <Link href="/" className="order-last">
                            <Button variant="ghost" size="icon" title="返回主页">
                                <Home className="w-4 h-4" />
                            </Button>
                        </Link>
                        {/* 需求六：用原图重新跑 AI，只更新分析类字段 */}
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={handleReanalyze}
                            disabled={isReanalyzing}
                            title={t.detail?.aiReanalyzeHint || ""}
                        >
                            {isReanalyzing ? (
                                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            ) : (
                                <Sparkles className="mr-2 h-4 w-4" />
                            )}
                            {isReanalyzing
                                ? (t.detail?.aiReanalyzing || "AI 分析中…")
                                : (t.detail?.aiReanalyze || "AI 重新分析")}
                        </Button>
                        {/* 【2026-10-19 空空第 2 条】原来是**直接跳**去生成练习题；
                            现在它是一扇门：练习 / 扫码关联 / 拍照新增，三选一。
                            入口名字保留「举一反三」（他说的是"合并"，没说改名）。
                            【2026-10-28 顺序】按他给的从左到右：AI分析 → 举一反三 → 深挖纸 → Ob
                            → 点击掌握 → 删除 → 主页。 */}
                        <Button variant="outline" size="sm" onClick={() => setPracticeOpen(true)}>
                            <RefreshCw className="mr-2 h-4 w-4" />
                            {t.detail.practice}
                        </Button>
                        {/* 【custom-v26】单题直通打印：只带这一道的 id 进打印预览（默认错题卡排版）。
                            ⚠️ 必须走 ?ids= 而不是 ?notebookId=：列表接口对 ids 分支不强制 deletedAt，
                            所以回收箱里的题也能单独打出来（扫码跳单题打印走的是同一条路）。 */}
                        <Link href={withBack(`/print-preview?ids=${item.id}`)}>
                            <Button variant="outline" size="sm" title="只打印这一道题">
                                <Printer className="mr-2 h-4 w-4" />
                                深挖纸
                            </Button>
                        </Link>
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={exportToObsidian}
                            disabled={exportState === "doing"}
                            title="导出到 Obsidian 仓库"
                        >
                            {exportState === "doing" ? "导出中…" : "Ob"}
                        </Button>
                        {exportState === "ok" && (
                            <span className="self-center text-emerald-600 text-sm">已导出</span>
                        )}
                        {exportState === "err" && (
                            <span className="self-center text-red-600 text-sm">导出失败</span>
                        )}
                        <Button
                            size="sm"
                            variant={item.masteryLevel > 0 ? "default" : "default"}
                            className={item.masteryLevel > 0 ? "bg-emerald-600 hover:bg-emerald-700 text-white" : ""}
                            onClick={toggleMastery}
                        >
                            {item.masteryLevel > 0 ? (
                                <>
                                    <CheckCircle className="mr-2 h-4 w-4" />
                                    {t.detail.mastered}
                                </>
                            ) : (
                                <>
                                    <XCircle className="mr-2 h-4 w-4" />
                                    {t.detail.markMastered}
                                </>
                            )}
                        </Button>
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={deleteItem}
                            className="text-red-600 hover:text-red-600 hover:bg-red-50"
                        >
                            <Trash2 className="mr-2 h-4 w-4" />
                            {t.detail.delete || "Delete"}
                        </Button>
                    </div>
                </div>

                <div className="mx-auto grid max-w-4xl grid-cols-1 gap-6">
                    {/* Left Column: Question & Image */}
                    <div className="space-y-6 min-w-0">
                        <Card id="section-question" data-section="question" className="scroll-mt-4">
                            <CardHeader>
                                <div className="mb-1">
                                    <SectionHeading id="question" language={language} title={L("题目", "Question")} />
                                </div>
                                {/* 【2026-09-30 他要求】原来写「题目」，现在直接写**这道题的题号**
                                    （"反正也知道这是题目，还不如把题号放到上面去 —— 既有科目分类又有录入时间"）。
                                    题号是二维码的锚点，只读。右侧放两个打印次数（只读计数，放这儿正好）。 */}
                                {/* ⚠️⚠️【2026-10-15 **改成"混合版"布局**】（`docs\14` §7.4，与空空逐字核对无误）
                                    ```
                                    题号                              🥐 3天
                                    深挖 2 ｜ 复练 1   [二维码]        B该练
                                    ```
                                    · 题号在上、"深挖 2 ｜ 复练 1"在题号**正下方**（左对齐）
                                    · 二维码**紧贴**这坨文字的右边，**上沿齐题号、下沿齐深挖那一行**
                                    · 🥐3天 / B该练 两行贴**整行最右**、右对齐

                                    ⚠️ 怎么做到"上沿齐、下沿齐"：左边那坨给固定高 `h-14`（= 二维码边长 56px），
                                       内部 `justify-between` 把两行推到上下两端；二维码 `self-stretch`
                                       自动撑成同高 ⇒ 三条边自然齐平。改高度只需改这一处。 */}
                                <div className="flex items-stretch justify-between gap-3">
                                    <div className="flex flex-col justify-between gap-1 h-14 min-w-0">
                                        <CardTitle className="truncate font-mono text-base leading-none" title={item.source || undefined}>
                                            {item.source || t.detail.question}
                                        </CardTitle>
                                        {/* 【2026-10-01 他要求】「深挖 X | 复练 Y」——
                                            当"类型=深挖 且 深挖打印次数=0"时**底色转黄**（提醒该去印深挖纸了）；
                                            **双击它**表示『这次我知道了』，提醒解除（写 deepNudgeDismissed）。
                                            判定与列表卡片上那个上色的打印机图标**共用同一个函数**。 */}
                                        <span
                                            className={`self-start text-sm font-medium whitespace-nowrap rounded px-1.5 py-0.5 ${deepNudge ? "cursor-pointer" : ""}`}
                                            style={deepNudge ? { background: DEEP_NUDGE_BG } : undefined}
                                            title={deepNudge
                                                ? L(
                                                      "这是深挖题、还没印过深挖纸。去打印一次，或双击这里表示『这次我知道了』。",
                                                      "Deep-dive item not printed yet. Print it, or double-click here to dismiss.",
                                                  )
                                                : undefined}
                                            onDoubleClick={() => {
                                                if (!deepNudge) return;
                                                patchMetadata({ deepNudgeDismissed: true });
                                            }}
                                        >
                                            <PrintCounts
                                                deep={item.printCount}
                                                review={item.reviewPrintCount}
                                                compact
                                            />
                                        </span>
                                    </div>
                                    {/* 【2026-10-12 需求第 15 条】题号后面放**这道题的二维码**。
                                        ⚠️ 码的内容就是**题号本身**（与印在纸上的那个码同一个载荷，
                                           见 `lib/qr.ts`）⇒ 手机扫它 = 直接进这一屏，不是另一套地址。
                                        ⚠️ 宽度 56px（≈14.8mm，与深挖纸 14/16mm、错题卡 18mm 同一档）。 */}
                                    {itemQr && (
                                        /* 【2026-10-17 空空第 5 条】**点这个二维码** ⇒ 看"相关卷"
                                           （他先要"下面加一个按钮"，随即改成"点二维码本身"——
                                             少一个控件、少占一行，功能一样）。
                                           · 点 ⇒ 组卷页，并把**含这道题**的卷筛出来
                                             （判据在服务端：`VolumeItem.errorItemId` 存在即可，
                                               模仿卷里**主题与附题都算**）
                                           · 这个码**本身仍然能扫**（载荷 = 题号，与纸上那个同一个）
                                             ⇒ 手机上"扫它"和"点它"是两条不同的路，都在提示里写明
                                           ⚠️ 尺寸仍是 56px（= 左边两行 `h-14`）⇒ 上沿齐题号、下沿齐深挖那行。 */
                                        <button
                                            type="button"
                                            onClick={() =>
                                                /**
                                                 * 【2026-11-05 空空】**带 back**。
                                                 *
                                                 * 原来只 push 目标地址 → 组卷页没有 `?back=`，
                                                 * 它的返回键只能落到兜底的 `/`（主页）。
                                                 * 而他实际是"在详情页看到这道题出现在哪些卷里，
                                                 * 看一眼就回来"，回主页等于把他扔出去了。
                                                 *
                                                 * `withBack` 会把**当前这一屏**（含它自己的 back）
                                                 * 编码进去 ⇒ 从卷页返回能一层层退回来。
                                                 */
                                                router.push(
                                                    withBack(
                                                        `/review-volumes?hasItem=${encodeURIComponent(item.id)}`,
                                                    ),
                                                )
                                            }
                                            title={L(
                                                "点一下：看这道题出现在哪些复练卷 / 模仿卷里（这个码本身也能扫，扫它 = 打开这道题）",
                                                "Click: which volumes contain this question (or scan the code)",
                                            )}
                                            className="w-14 shrink-0 self-stretch rounded border bg-white p-0.5 transition hover:border-primary"
                                        >
                                            <img
                                                src={itemQr}
                                                alt={item.source || "QR"}
                                                className="h-full w-full object-contain"
                                            />
                                        </button>
                                    )}
                                    {/* 【2026-10-15 新】右上角两行：第一行「图标 + 还剩几天」，
                                        第二行「字母 + 名称」（预掌握时显示"预掌握"）。
                                        ⚠️ 等级由系统算、用户改不了（人工入口已全部收回）。
                                        ⚠️ **冻结态（已掌握 / 预掌握）显示黑白** —— 一眼看出"这题不再动了"。 */}
                                    <div className="ml-auto self-center text-right whitespace-nowrap">
                                        <div
                                            className={`text-sm font-medium ${isFrozenNow ? "grayscale opacity-60" : ""}`}
                                            title={
                                                isFrozenNow
                                                    ? L("已冻结，不再参与等级变化", "Frozen — no longer changes")
                                                    : L("等级由系统按复习情况自动算", "Managed automatically by the system")
                                            }
                                        >
                                            {attentionLevel.medal}
                                            {countdownDays !== null && ` ${countdownDays}天`}
                                        </div>
                                        <div className="text-sm font-medium">
                                            {isPreMasteredNow
                                                ? L("预掌握", "Pre-mastered")
                                                : attentionFullName(item.attention, language === "zh")}
                                        </div>
                                    </div>
                                </div>
                            </CardHeader>
                            <CardContent className="space-y-4">
                                {item.originalImageUrl && (
                                    <div
                                        className="cursor-pointer hover:opacity-90 transition-opacity"
                                        onClick={() => setIsImageViewerOpen(true)}
                                        title={t.detail?.clickToView || 'Click to view full image'}
                                    >
                                        <p className="text-sm font-medium mb-2 text-muted-foreground">
                                            {t.detail.originalProblem || "Original Problem"}
                                        </p>
                                        <img
                                            src={item.originalImageUrl}
                                            alt={t.detail.originalProblem || "Original Problem"}
                                            className="w-full rounded-lg border hover:border-primary/50 transition-colors"
                                        />
                                        <div className="mt-1 flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
                                            <p className="text-xs text-muted-foreground">
                                                💡 {t.detail?.clickToEnlarge || 'Click to enlarge'}
                                            </p>
                                            {hasFigureBox(parseCropRegions(item.cropRegions ?? null)) && (
                                                <label
                                                    className="flex cursor-pointer select-none items-center gap-1.5 text-xs text-muted-foreground"
                                                    onClick={(e) => e.stopPropagation()}
                                                    title={L(
                                                        "勾选后，打印复练纸/积累纸/深挖纸/模仿纸时会印上橙框圈出的题图；取消勾选则不印（网页上的原图不受影响）。",
                                                        "When checked, the figure framed in orange is printed on paper; uncheck to omit it (the web image is unchanged).",
                                                    )}
                                                >
                                                    <Checkbox
                                                        checked={item.printFigure !== false}
                                                        disabled={printFigureBusy}
                                                        onCheckedChange={(value) => { void togglePrintFigure(value === true); }}
                                                        aria-label={L("打印自带小图", "Print the original figure")}
                                                    />
                                                    {L("打印自带小图", "Print the original figure")}
                                                </label>
                                            )}
                                        </div>
                                    </div>
                                )}

                                {/* 【2026-09-29 二次修正】**一直可编辑**（他明确要求不再点"编辑"）：
                                    打开就是渲染好的样子，直接改；**改动后才出现保存/取消**。 */}
                                <MdEditor
                                    value={questionInput}
                                    onChange={setQuestionInput}
                                    placeholder="Enter question text..."
                                    minHeightPx={180}
                                    dirty={dirtyQuestion}
                                />
                                {dirtyQuestion && (
                                    <div className="flex gap-2">
                                        <Button size="sm" onClick={saveQuestionHandler}>
                                            <Save className="h-4 w-4 mr-1" />
                                            {t.common?.save || 'Save'}
                                        </Button>
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            onClick={() => setQuestionInput(item?.questionText ?? "")}
                                        >
                                            <X className="h-4 w-4 mr-1" />
                                            {t.common?.cancel || 'Cancel'}
                                        </Button>
                                    </div>
                                )}
                            </CardContent>
                        </Card>

                        {/* 【2026-12-30】属性板块：知识点 + 试题信息 + 复习结果 */}
                        <Card id="section-attrs" data-section="attrs" className={collapsed.has("attrs") ? "scroll-mt-4 !py-1.5" : "scroll-mt-4"}>
                            <CardHeader className={collapsed.has("attrs") ? "!gap-0" : undefined}>
                                <div className="flex items-center justify-between gap-2">
                                    <SectionHeading
                                        id="attrs"
                                        language={language}
                                        onToggleCollapse={() => toggleSection("attrs")}
                                    />
                                    <CollapseButton
                                        collapsed={collapsed.has("attrs")}
                                        onToggle={() => toggleSection("attrs")}
                                        label={detailSectionLabel("attrs", language)}
                                    />
                                </div>
                            </CardHeader>
                            <CardContent className="space-y-4" hidden={collapsed.has("attrs")}>
                                {/* 知识点标签 */}
                                <div className="space-y-2">
                                    <div className="flex justify-between items-center">
                                        <h4 className="text-sm font-semibold">{t.editor?.tags || 'Knowledge Tags'}</h4>
                                        {!isEditingTags && (
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                onClick={startEditingTags}
                                            >
                                                <Edit className="h-4 w-4 mr-1" />
                                                {t.common?.edit || 'Edit'}
                                            </Button>
                                        )}
                                    </div>

                                    {/*
                                      * 【2026-11-01 两段式】三种情况都给一个"自动归位"入口：
                                      *   · failed  —— 试过但失败了
                                      *   · pending —— 正在排队（只显示状态，不给按钮）
                                      *   · 没有状态且有题但没标签 —— **上线前录的老题**，
                                      *     或者录的时候开关还没打开。它们不会自动进队列，
                                      *     不给入口就永远补不上。
                                      */}
                                    {item.tagStatus === 'pending' && (
                                        <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                                            <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-amber-500" />
                                            正在归位标签…（排队中，几秒后自动刷新）
                                        </p>
                                    )}
                                    {item.tagStatus === 'failed' && (
                                        <div className="flex flex-wrap items-center gap-2">
                                            <p className="text-xs text-amber-600">
                                                标签没能自动归位。可以直接在上面手动选，或者再试一次。
                                            </p>
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                onClick={handleRelocate}
                                                disabled={relocating}
                                                className="h-7 text-xs"
                                            >
                                                {relocating ? '正在排队…' : '重新归位'}
                                            </Button>
                                        </div>
                                    )}
                                    {!item.tagStatus && (item.tags?.length ?? 0) === 0 && (
                                        <div className="flex flex-wrap items-center gap-2">
                                            <p className="text-xs text-muted-foreground">
                                                这道题还没有标签。
                                            </p>
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                onClick={handleRelocate}
                                                disabled={relocating}
                                                className="h-7 text-xs"
                                            >
                                                {relocating ? '正在排队…' : '让 AI 归位'}
                                            </Button>
                                        </div>
                                    )}

                                    {isEditingTags ? (
                                        <div className="space-y-3">
                                            {/**
                                             * 【2026-11-01 真真】`autoFocus` 是修空空那条"没有可选择的途径"。
                                             * 标准标签库那 300 条是靠 `onFocus` 才去拉的；
                                             * 而点「编辑」只是把只读换成输入框，**输入框不会自己获得焦点**
                                             * ⇒ 她看到提示却看不到下拉，还得"再点一下输入框"（没人告诉她）。
                                             * 自动聚焦 ⇒ onFocus 立刻触发 ⇒ 标签库直接铺开。
                                             */}
                                            <TagInput
                                                value={tagsInput}
                                                onChange={setTagsInput}
                                                placeholder={t.editor?.tagsPlaceholder || 'Enter or select knowledge tags...'}
                                                subject={item.notebook?.subject || undefined}
                                                gradeStage={educationStage}
                                                autoFocus
                                                /**
                                                 * 【2026-11-04 审计 A1】把下拉里选中的**id**记下来。
                                                 *
                                                 * 保存时 `tagIdsByName[name]` 命中就带 `tagId` 走 ——
                                                 * 这是"跨册重名也能精确落点"的唯一办法。
                                                 * 以前下拉只回名字，这条路一直是"按名字猜"，
                                                 * 「小数减法」这种一猜就废（真真 11-02 只修了「从标签库选」那条）。
                                                 */
                                                onPick={(picked) =>
                                                    setTagIdsByName((prev) => ({ ...prev, [picked.name]: picked.id }))
                                                }
                                            />
                                            <p className="text-xs text-muted-foreground">
                                                {t.editor?.tagsHint || '💡 Select from standard or custom tags'}
                                            </p>
                                            <div className="flex gap-2">
                                                <Button size="sm" onClick={saveTagsHandler}>
                                                    <Save className="h-4 w-4 mr-1" />
                                                    {t.common?.save || 'Save'}
                                                </Button>
                                                <Button size="sm" variant="outline" onClick={cancelEditingTags}>
                                                    <X className="h-4 w-4 mr-1" />
                                                    {t.common?.cancel || 'Cancel'}
                                                </Button>
                                                {/* 【2026-11-01】从标准标签库逐级挑 —— 补上下拉"散装 300 条"找不到路的缺口 */}
                                                <Button size="sm" variant="outline" onClick={() => setTagPickerOpen(true)}>
                                                    <Library className="h-4 w-4 mr-1" />
                                                    {L("从标签库选", "Pick from library")}
                                                </Button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="flex flex-wrap gap-2">
                                            {/*
                                              * 【2026-11-01】标签现在**可点** —— 点进去看"这个知识点她错了哪些题"。
                                              * 用 `item.tags`（带 id）而不是 `tags`（只有名字）：
                                              * 同名标签在不同学科/不同册下都可能存在，按名字跳会串。
                                              * 老数据只有名字（关系还没建）时，退回不可点的纯展示。
                                              */}
                                            {(item.tags?.length ?? 0) > 0
                                                ? item.tags.map((t) => (
                                                    <Link key={t.id} href={`/by-tag/${t.id}?back=${encodeURIComponent(`/error-items/${item.id}`)}`}>
                                                        <Badge
                                                            variant="secondary"
                                                            className="cursor-pointer hover:bg-secondary/70"
                                                            title="看这个知识点的所有题"
                                                        >
                                                            {t.name}
                                                        </Badge>
                                                    </Link>
                                                ))
                                                : tags.map((tag) => (
                                                    <Badge key={tag} variant="secondary">
                                                        {tag}
                                                    </Badge>
                                                ))}
                                        </div>
                                    )}
                                    {/*
                                      * 【2026-10-31】标签挂在教材的哪个位置 —— 一行灰字，不占标签位。
                                      * AI 换过册的（有判据）前面点一个黄点，鼠标悬停能看到它凭什么换。
                                      */}
                                    {(tagPathLine || item.tagDeviation) && (
                                        <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                                            {item.tagDeviation && (
                                                <span
                                                    className="inline-block h-1.5 w-1.5 rounded-full bg-amber-500"
                                                    title={item.tagDeviation}
                                                />
                                            )}
                                            {tagPathLine && <span>{tagPathLine}</span>}
                                        </p>
                                    )}
                                </div>

                                {/* 试题信息 —— 【2026-09-29】四个可改项（错题本/年级学期/错题等级/错因）
                                    **直接摆成下拉，改即保存**（他定的："不用点击编辑再修改"）。
                                    题号 / 打印次数 / 关注档**只读不改**（题号是二维码的锚，
                                    打印次数由打印动作 +1，关注档暂不开放手改）。
                                    知识点在上一节，仍走"点编辑再改"（他要求不动）。 */}
                                <div className="space-y-2 pt-4 border-t">
                                    <h4 className="text-sm font-semibold">
                                        {t.detail?.questionInfo || 'Question Info'}
                                    </h4>

                                    <div className="space-y-2.5 text-sm">
                                        {/* 我的错题本：改即存（挪本） */}
                                        <div className="flex flex-wrap justify-between items-center gap-3">
                                            <span className="text-muted-foreground whitespace-nowrap">
                                                {t.notebooks?.title || 'Notebook'}:
                                            </span>
                                            <div className="w-[200px] max-w-full shrink-0">
                                                <NotebookSelector
                                                    value={item.notebookId || undefined}
                                                    onChange={(val) => patchMetadata({ notebookId: val || null })}
                                                />
                                            </div>
                                        </div>

                                        {/* 年级/学期：固定清单下拉；旧数据里清单外的值会作为「原值」补在最后 */}
                                        <div className="flex flex-wrap justify-between items-center gap-3">
                                            <span className="text-muted-foreground whitespace-nowrap">
                                                {t.filter.grade}:
                                            </span>
                                            <Select
                                                value={item.gradeSemester || "__none__"}
                                                onValueChange={(v) =>
                                                    patchMetadata({ gradeSemester: v === "__none__" ? null : v })
                                                }
                                            >
                                                <SelectTrigger className="w-[160px] h-8 max-w-full">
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
                                                    {item.gradeSemester && !GRADE_SEMESTER_OPTIONS.includes(item.gradeSemester) && (
                                                        <SelectItem value={item.gradeSemester}>
                                                            {item.gradeSemester}（原值）
                                                        </SelectItem>
                                                    )}
                                                </SelectContent>
                                            </Select>
                                        </div>

                                        {/* 【2026-09-30 换新】错因：**三组八项**（不掌握 / 没做对 / 其他）。
                                            一题只留一个 —— 多个原因同时存在时按优先级取（顺序见 lib/mistake-category）。
                                            改即存；类型还没落定时服务端会按"组 → 类型"派生一次（留痕）。
                                            ⚠️ **删掉了"没打"这一项**（他 2026-09-30 要求："这个'没打'不再作为一个错因了"）
                                              ⇒ 没打错因时下拉显示的是占位文案（灰字），不是一个可选项。
                                            ⚠️ 三个**组标题**改成黑体、**顶格**（他说的是"改黑体字顶格"）：
                                              SelectLabel 默认有缩进（pl-8），这里 pl-0 顶到最左。 */}
                                        <div className="flex flex-wrap justify-between items-center gap-3">
                                            <span className="text-muted-foreground whitespace-nowrap">错因:</span>
                                            <Select
                                                value={normalizeMistakeCategory(item.mistakeCategory) ?? ""}
                                                onValueChange={(v) => patchMetadata({ mistakeCategory: v })}
                                            >
                                                <SelectTrigger className="w-[160px] h-8 max-w-full">
                                                    <SelectValue placeholder="未打错因" />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {MISTAKE_GROUPS.map((g) => (
                                                        <SelectGroup key={g.key}>
                                                            <SelectLabel className="pl-0 text-xs font-semibold text-foreground">
                                                                {g.zh}
                                                                {/* 组名后面直接写出它派生出的类型 —— 他定的规则，
                                                                    摆在这儿就不用另开文档解释 */}
                                                                {g.key === "not_mastered"
                                                                    ? " → 深挖"
                                                                    : g.key === "not_right"
                                                                      ? " → 复练"
                                                                      : " → 先不定"}
                                                            </SelectLabel>
                                                            {g.items.map((c) => (
                                                                <SelectItem
                                                                    key={c}
                                                                    value={c}
                                                                    title={MISTAKE_CATEGORY_DESC_ZH[c]}
                                                                >
                                                                    {getMistakeCategoryLabel(c)}
                                                                </SelectItem>
                                                            ))}
                                                        </SelectGroup>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </div>

                                        {/* 【2026-09-30 他要求】「复习类型」→「**类型**」：
                                            "在找到错因的基础上才定类型" ⇒ 所以它排在**错因后面**。
                                            选项顺序 = 深挖 → 复练 → 未定（未定挪到最后），
                                            并且**深挖暗红、复练深绿**（色值取自 MANAGE_TYPE_SCREEN_COLOR，
                                            与列表卡片右下角那个小标签同一处取色）。改即落定（manual），服务端留痕。 */}
                                        <div className="flex flex-wrap justify-between items-center gap-3">
                                            <span className="text-muted-foreground whitespace-nowrap">类型:</span>
                                            <Select
                                                value={item.manageType || "__undecided__"}
                                                onValueChange={(v) =>
                                                    patchMetadata({ manageType: v === "__undecided__" ? null : v })
                                                }
                                            >
                                                <SelectTrigger className="w-[160px] h-8 max-w-full">
                                                    <SelectValue />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {MANAGE_TYPES.map((tp) => (
                                                        <SelectItem
                                                            key={tp}
                                                            value={tp}
                                                            style={{ color: MANAGE_TYPE_SCREEN_COLOR[tp] }}
                                                            className="font-medium"
                                                        >
                                                            {MANAGE_TYPE_LABEL[tp]}
                                                        </SelectItem>
                                                    ))}
                                                    <SelectItem
                                                        value="__undecided__"
                                                        style={{ color: MANAGE_TYPE_UNDECIDED_COLOR }}
                                                    >
                                                        {MANAGE_TYPE_UNDECIDED}
                                                    </SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </div>

                                        {/* ⚠️⚠️【2026-10-15 **整栏删掉**】原来这里是「等级：🍜 稳了」一行只读显示。
                                            空空 2026-10-15 定："将试题信息中的等级一栏去掉" ——
                                            等级已经挪到**顶栏右上角**（图标 + 还剩几天 + 字母名称），
                                            这里再留一份就是重复。 */}

                                        {/* 【2026-10-16 如如】「复习结果」= **一张表**
                                            （时间 / 来源 / 结果，最多 4 行）——
                                            出处：`docs\18` §4.2。旧的"四行计划格 + 最近一次"已删：
                                            计划第几格**只在纸上有意义**（纸背面印着四个日期框），
                                            界面上按格子显示会跟流水错位（表里 7 条、只有 4 个格子）。
                                            已掌握的题**录不了**（冻结语义）⇒ 整个表格禁用。 */}
                                        <div className="pt-2 border-t space-y-2">
                                            <ReviewOutcomeTable
                                                events={reviewEvents}
                                                source="detail_page"
                                                language={language === "zh" ? "zh" : "en"}
                                                busy={reviewBusy}
                                                disabled={isMasteredNow}
                                                onRecord={recordReviewEvent}
                                                onChange={changeReviewEvent}
                                                onDelete={removeReviewEvent}
                                                L={L}
                                            />
                                            {/* 【2026-10-13 他拍板的设计】**这道题现在该怎么处置** ——
                                                由上面那四个圆圈里的事实**算出来**（`lib/review-status.ts`），
                                                不落库。他原来纠结的"连对几次该降档/该算已掌握"
                                                现在不由人判：对就加分、错就清零。
                                                ⚠️ 句子里**必须带上"已有几次结果"** ——
                                                   一次两次的判断不值得当真，别让它显得很准。 */}
                                            <p className="text-xs text-muted-foreground">
                                                {L("状态：", "Status: ")}
                                                {reviewStatusSentence(reviewStatus, language === "zh")}
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            </CardContent>
                        </Card>

                        {/* 【2026-10-01 接上】**「日积月累」栏** —— 从占位变成真功能（他设计答复的路径 1）。
                            这里的内容就是**日积月累库里那一条**（按题号关联、一题一条）：
                              · 手动改 ⇒ 点【直送】就送进库（改的是同一条，编号不变）；
                              · 【AI 送】⇒ 把**题干 + 错因 + 她写的话**送给 AI，AI 把"她对这道题的理解与看法"
                                理顺成一段话，**用斜体批注追加在原文后面**（她的原话一个字不动 —— 他拍板的），
                                然后自动送进库。
                            没送过库时显示"还没送进库"；送过就显示 JL 编号。 */}
                        <Card id="section-takeaways" data-section="takeaways" className={collapsed.has("takeaways") ? "scroll-mt-4 !py-1.5" : "scroll-mt-4"}>
                            <CardHeader className={collapsed.has("takeaways") ? "!gap-0" : undefined}>
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <SectionHeading
                                        id="takeaways"
                                        language={language}
                                        onToggleCollapse={() => toggleSection("takeaways")}
                                        title={language === "zh" ? "日积月累" : "Takeaways"}
                                    />
                                    <div className="ml-auto flex items-center gap-2">
                                        {!collapsed.has("takeaways") && (
                                        <div className="flex flex-wrap items-center gap-2">
                                        {insight && (
                                            <span
                                                className="font-mono text-xs text-muted-foreground"
                                                title={L("这条在日积月累库里的编号（一题一条，覆盖不变号）", "Its code in the takeaways library")}
                                            >
                                                {insight.code}
                                            </span>
                                        )}
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            disabled={insightBusy !== null || !insightInput.trim()}
                                            onClick={aiSendInsight}
                                            title={L(
                                                "把题干、错因和她写的话一起送给 AI，AI 把她的理解理顺成一段批注（斜体，追加在原文后）",
                                                "Let AI polish her takeaway into an italic note",
                                            )}
                                        >
                                            {insightBusy === "ai" ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Sparkles className="mr-1 h-4 w-4" />}
                                            AI 送
                                        </Button>
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            disabled={insightBusy !== null || !insightInput.trim()}
                                            onClick={directSendInsight}
                                            title={L("不做 AI 分析，把栏里的内容原样送进日积月累库", "Send as-is to the takeaways library")}
                                        >
                                            {insightBusy === "direct" ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Save className="mr-1 h-4 w-4" />}
                                            直送
                                        </Button>
                                        </div>
                                        )}
                                        <CollapseButton
                                            collapsed={collapsed.has("takeaways")}
                                            onToggle={() => toggleSection("takeaways")}
                                            label={detailSectionLabel("takeaways", language)}
                                        />
                                    </div>
                                </div>
                            </CardHeader>
                            <CardContent className="space-y-2" hidden={collapsed.has("takeaways")}>
                                {item.userNotes?.trim() && (
                                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-200">
                                        <span className="min-w-0 break-words">
                                            {L("这道题有一份旧笔记（原「你的笔记/答案」）：", "This question has an old note: ")}
                                            {item.userNotes.trim().slice(0, 80)}
                                            {item.userNotes.trim().length > 80 ? "…" : ""}
                                        </span>
                                        {item.source ? (
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                className="h-7 shrink-0 px-2 text-xs"
                                                disabled={migratingNote}
                                                onClick={() => { void migrateLegacyNote(); }}
                                            >
                                                {migratingNote ? L("转入中…", "Moving…") : L("并进日积月累", "Move into Takeaways")}
                                            </Button>
                                        ) : (
                                            <span className="shrink-0">{L("本题没有题号，无法转入", "No question number, cannot move")}</span>
                                        )}
                                    </div>
                                )}
                                <MdEditor
                                    value={insightInput}
                                    onChange={setInsightInput}
                                    placeholder={L(
                                        "她从这道题里攒下的收获写在这里…（写完点【直送】进库；或点【AI 送】让 AI 帮她理顺）",
                                        "Write what she learned from this question…",
                                    )}
                                    minHeightPx={140}
                                    dirty={dirtyInsight}
                                />
                                <p className="text-xs leading-tight text-muted-foreground">
                                    {insight
                                        ? L(
                                              "已送进日积月累库。改完点【直送】覆盖那一条（编号不变）；AI 写的部分是斜体批注，她的原话在前面。",
                                              "Saved in the library. AI part is the italic note; her own words stay untouched.",
                                          )
                                        : L(
                                              "还没送进日积月累库 —— 点【直送】或【AI 送】就会建一条（一题一条）。",
                                              "Not in the library yet — press 直送 or AI 送 to create it.",
                                          )}
                                </p>
                                {/* 【2026-10-01 他反馈后改】带上**这条积累的编号**（`?pick=JL…`）：
                                    他原话"点击后去的是日积月累页，并没有显示出这道题关联的
                                    日积月累内容。这个关联还不紧密" ⇒ 到了那边要**直接选中那一条**，
                                    而不是丢在一长串清单里让人自己找。 */}
                                {/* 【2026-11-19】词典里有同词头的其他条时，链接同时带上 `?word=<词头>`：
                                    那边会把词头填进搜索框、整组一起显示出来（组员按归一化键搜索，
                                    不会漏）；`back=` 让返回键回到这道题 —— 看完回来，不迷路。 */}
                                <Link
                                    href={
                                        insight
                                            ? `/insights?pick=${encodeURIComponent(insight.code)}${
                                                  headwordInfo
                                                      ? `&word=${encodeURIComponent(headwordInfo.word)}&back=/error-items/${params.id}`
                                                      : ""
                                              }`
                                            : "/insights"
                                    }
                                    className="inline-block text-xs text-primary hover:underline"
                                >
                                    {insight && headwordInfo
                                        ? L(
                                              `去词典看「${headwordInfo.word}」的全部 ${headwordInfo.others + 1} 条积累 →`,
                                              `See all ${headwordInfo.others + 1} entries for this word →`,
                                          )
                                        : L("去日积月累页看全文 / 配图 →", "Open the takeaways page →")}
                                </Link>
                            </CardContent>
                        </Card>
                    </div>

                    {/* Right Column: Analysis & Answer */}
                    <div className="space-y-6 min-w-0">
                        <Card id="section-answer" data-section="answer" className={collapsed.has("answer") ? "scroll-mt-4 border-primary/20 !py-1.5" : "scroll-mt-4 border-primary/20"}>
                            <CardHeader className={collapsed.has("answer") ? "!gap-0" : undefined}>
                                <div className="flex items-center justify-between gap-2">
                                    <SectionHeading
                                        id="answer"
                                        language={language}
                                        onToggleCollapse={() => toggleSection("answer")}
                                        title={t.detail.correctAnswer}
                                        className="text-primary"
                                    />
                                    <CollapseButton
                                        collapsed={collapsed.has("answer")}
                                        onToggle={() => toggleSection("answer")}
                                        label={detailSectionLabel("answer", language)}
                                    />
                                </div>
                            </CardHeader>
                            <CardContent className="space-y-3" hidden={collapsed.has("answer")}>
                                {/**
                                 * 【2026-11-16 空空】**计数类题目标黄。**
                                 *
                                 * 实测：方格纸数格子的题，三个模型都给 52 cm²，
                                 * 像素级统计的真实值约 100 cm² —— 差近一倍，而且它们不知道。
                                 * 这里不试图修正数字，只提醒"这个数别直接信"。
                                 */}
                                {isCountingQuestion(item.questionText) && (
                                    <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                        <span>{L(COUNTING_HINT_ZH, COUNTING_HINT_EN)}</span>
                                    </div>
                                )}
                                <MdEditor
                                    value={answerInput}
                                    onChange={setAnswerInput}
                                    placeholder="Enter answer..."
                                    minHeightPx={120}
                                    dirty={dirtyAnswer}
                                />
                                {dirtyAnswer && (
                                    <div className="flex gap-2">
                                        <Button size="sm" onClick={saveAnswerHandler}>
                                            <Save className="h-4 w-4 mr-1" />
                                            {t.common?.save || 'Save'}
                                        </Button>
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            onClick={() => setAnswerInput(item?.answerText ?? "")}
                                        >
                                            <X className="h-4 w-4 mr-1" />
                                            {t.common?.cancel || 'Cancel'}
                                        </Button>
                                    </div>
                                )}
                            </CardContent>
                        </Card>

                        <Card id="section-analysis" data-section="analysis" className={collapsed.has("analysis") ? "scroll-mt-4 !py-1.5" : "scroll-mt-4"}>
                            <CardHeader className={collapsed.has("analysis") ? "!gap-0" : undefined}>
                                <div className="flex items-center justify-between gap-2">
                                    <SectionHeading
                                        id="analysis"
                                        language={language}
                                        onToggleCollapse={() => toggleSection("analysis")}
                                        title={t.detail.analysis}
                                    />
                                    <CollapseButton
                                        collapsed={collapsed.has("analysis")}
                                        onToggle={() => toggleSection("analysis")}
                                        label={detailSectionLabel("analysis", language)}
                                    />
                                </div>
                            </CardHeader>
                            <CardContent className="space-y-3" hidden={collapsed.has("analysis")}>
                                <MdEditor
                                    value={analysisInput}
                                    onChange={setAnalysisInput}
                                    placeholder="Enter analysis..."
                                    minHeightPx={260}
                                    dirty={dirtyAnalysis}
                                />
                                {dirtyAnalysis && (
                                    <div className="flex gap-2">
                                        <Button size="sm" onClick={saveAnalysisHandler}>
                                            <Save className="h-4 w-4 mr-1" />
                                            {t.common?.save || 'Save'}
                                        </Button>
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            onClick={() => setAnalysisInput(item?.analysis ?? "")}
                                        >
                                            <X className="h-4 w-4 mr-1" />
                                            {t.common?.cancel || 'Cancel'}
                                        </Button>
                                    </div>
                                )}
                            </CardContent>
                        </Card>

                        <Card id="section-mistake" data-section="mistake" className={collapsed.has("mistake") ? "scroll-mt-4 !py-1.5" : "scroll-mt-4"}>
                            <CardHeader className={collapsed.has("mistake") ? "!gap-0" : undefined}>
                                <div className="flex items-center justify-between gap-2">
                                    <SectionHeading
                                        id="mistake"
                                        language={language}
                                        onToggleCollapse={() => toggleSection("mistake")}
                                        title={L("错因分析", "Mistake analysis")}
                                    />
                                    <CollapseButton
                                        collapsed={collapsed.has("mistake")}
                                        onToggle={() => toggleSection("mistake")}
                                        label={detailSectionLabel("mistake", language)}
                                    />
                                </div>
                            </CardHeader>
                            <CardContent className="space-y-4" hidden={collapsed.has("mistake")}>
                                <MdEditor
                                    value={mistakeAnalysisInput}
                                    onChange={setMistakeAnalysisInput}
                                    minHeightPx={170}
                                    dirty={dirtyMistakeAnalysis}
                                />
                                {dirtyMistakeAnalysis && (
                                    <div className="flex gap-2">
                                        <Button size="sm" onClick={saveMistakeHandler}>
                                            <Save className="h-4 w-4 mr-1" />
                                            {t.common?.save || 'Save'}
                                        </Button>
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            onClick={() => setMistakeAnalysisInput(item?.mistakeAnalysis ?? "")}
                                        >
                                            <X className="h-4 w-4 mr-1" />
                                            {t.common?.cancel || 'Cancel'}
                                        </Button>
                                    </div>
                                )}
                            </CardContent>
                        </Card>

                        {/* ===== 【2026-12-27 动画讲解】SVG 分步动画 + 字幕（只在网页端，绝不进纸）===== */}
                        {item && (
                            <SvgAnimationExplainer
                                errorItemId={item.id}
                                svgAnimation={item.svgAnimation}
                                sourceHash={sourceHashOf(item)}
                                hasQuestionText={Boolean(item.questionText?.trim())}
                                onChange={(svg) => setItem((prev) => (prev ? { ...prev, svgAnimation: svg } : prev))}
                                collapsed={collapsed.has("animation")}
                                onToggleCollapse={() => toggleSection("animation")}
                            />
                        )}

                        {/* ===== 【2026-10-10】关联题目（主题 / 附题）=====
                            他那天定的规矩：
                              · **主题** ⇒ 这里列它名下**所有附题**的错题卡；
                              · **附题** ⇒ 这里显示它的**主题**卡，旁边给「取关」「升变」两个按钮；
                              · **孤题**  ⇒ 不显示（保持现状）。
                            例外：曾被"人工标已掌握"断开过的 ⇒ 显示原主题 + 「恢复关联」
                                  （他 2026-10-10 拍板：只有人工标记才断、而且能一键恢复）。 */}
                        {item.link && (item.link.role !== "lone" || linkPeerCard) && (
                            <Card id="section-related" data-section="related" className={collapsed.has("related") ? "mt-6 scroll-mt-4 !py-1.5" : "mt-6 scroll-mt-4"}>
                                <CardHeader className={collapsed.has("related") ? "!gap-0 !pb-0" : "pb-3"}>
                                    <CardTitle className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-lg">
                                        <span
                                            className="flex select-none items-center gap-1.5"
                                            onDoubleClick={(event) => { event.preventDefault(); toggleSection("related"); }}
                                            title={L("双击关联标题可收起/展开", "Double-click to collapse/expand")}
                                        >
                                            <Link2 className="h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
                                            <span
                                                className="inline-block h-3 w-3 rounded-sm"
                                                style={{
                                                    backgroundColor:
                                                        linkRoleColor(item.link.role) || undefined,
                                                }}
                                            />
                                            {L("关联题目", "Related questions")}
                                        </span>
                                        {!collapsed.has("related") && (<>
                                        {/* 【2026-10-12 他要的】「解散」= 这一组的主附关系**一次全断**。
                                            只在"这一组真的有关联"时出现（孤题、以及"被断开过"的那种都没有可解散的）。 */}
                                        {(item.link.role === "root" || item.link.role === "child") && (
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                className="h-6 px-2 text-xs text-destructive hover:text-destructive"
                                                disabled={linkBusy !== null}
                                                title={L(
                                                    "把这一组题的主附关系全部解除（错题本身一道都不会少）",
                                                    "Dissolve this whole group — no question is deleted",
                                                )}
                                                onClick={() => actOnLink("dissolve")}
                                            >
                                                {linkBusy === "dissolve" ? (
                                                    <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                                                ) : (
                                                    <Link2Off className="mr-1 h-3 w-3" />
                                                )}
                                                {L("解散", "Dissolve")}
                                            </Button>
                                        )}
                                        <span className="text-sm font-normal text-muted-foreground">
                                            {item.link.role === "root"
                                                ? L(
                                                      `这道题是主题，名下挂着 ${item.link.children.length} 道附题`,
                                                      `This is the main question — ${item.link.children.length} attached`,
                                                  )
                                                : item.link.role === "child"
                                                  ? L(
                                                        "这道题是附题，从属于下面这道主题",
                                                        "This question is attached to the main question below",
                                                    )
                                                  : L(
                                                        "它曾经关联到下面这道题",
                                                        "It used to be attached to the question below",
                                                    )}
                                        </span>
                                        </>) }
                                        <CollapseButton
                                            collapsed={collapsed.has("related")}
                                            onToggle={() => toggleSection("related")}
                                            label={detailSectionLabel("related", language)}
                                            className="ml-auto"
                                        />
                                    </CardTitle>
                                </CardHeader>
                                <CardContent className="space-y-4" hidden={collapsed.has("related")}>
                                    {/* 操作结果就显示在这儿 —— 不弹窗（界面本身已经变了，弹窗纯属多一步） */}
                                    {linkNote && (
                                        <p className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
                                            {linkNote}
                                        </p>
                                    )}

                                    {/* 主题：列出名下所有附题 */}
                                    {item.link.role === "root" && (
                                        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                                            {item.link.children.map((kid) => (
                                                <ErrorItemCard
                                                    key={kid.id}
                                                    item={kid}
                                                    /** 名下的当然是附题 ⇒ 角标橙 */
                                                    linkRole="child"
                                                    href={`/error-items/${kid.id}${linkBackQuery}`}
                                                />
                                            ))}
                                        </div>
                                    )}

                                    {/* 附题 / 曾断开的孤题：显示对面那张卡 + 按钮 */}
                                    {linkPeerCard && (
                                        <>
                                            <div className="max-w-xl">
                                                <ErrorItemCard
                                                    item={linkPeerCard}
                                                    linkRole="root"
                                                    href={`/error-items/${linkPeerCard.id}${linkBackQuery}`}
                                                />
                                            </div>
                                            <div className="flex flex-wrap gap-2">
                                                {item.link.role === "child" ? (
                                                    <>
                                                        <Button
                                                            size="sm"
                                                            variant="outline"
                                                            className="text-destructive hover:text-destructive"
                                                            disabled={linkBusy !== null}
                                                            onClick={() => actOnLink("unlink")}
                                                        >
                                                            {linkBusy === "unlink" ? (
                                                                <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                                                            ) : (
                                                                <Unlink className="mr-1 h-3.5 w-3.5" />
                                                            )}
                                                            {L("取关", "Detach")}
                                                        </Button>
                                                        <Button
                                                            size="sm"
                                                            disabled={linkBusy !== null}
                                                            onClick={() => actOnLink("promote")}
                                                        >
                                                            {linkBusy === "promote" ? (
                                                                <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                                                            ) : (
                                                                <ArrowUp className="mr-1 h-3.5 w-3.5" />
                                                            )}
                                                            {L("升变", "Promote")}
                                                        </Button>
                                                    </>
                                                ) : (
                                                    <Button
                                                        size="sm"
                                                        variant="outline"
                                                        disabled={linkBusy !== null}
                                                        onClick={() => actOnLink("restore")}
                                                    >
                                                        {linkBusy === "restore" ? (
                                                            <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                                                        ) : (
                                                            <RotateCcw className="mr-1 h-3.5 w-3.5" />
                                                        )}
                                                        {L("恢复关联", "Restore link")}
                                                    </Button>
                                                )}
                                            </div>
                                        </>
                                    )}
                                </CardContent>
                            </Card>
                        )}
                        {/* 操作按钮 */}

                    </div>
                </div>
            </div>

            {/* Image Viewer Modal */}
            {
                isImageViewerOpen && item?.originalImageUrl && (
                    <div
                        className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
                        onClick={() => setIsImageViewerOpen(false)}
                    >
                        <div className="relative max-w-7xl max-h-full">
                            <button
                                className="absolute -top-12 right-0 text-white hover:text-gray-300 text-lg font-semibold bg-black/50 px-4 py-2 rounded"
                                onClick={() => setIsImageViewerOpen(false)}
                            >
                                {t.detail?.close || '✕ Close'}
                            </button>
                            <img
                                src={item.originalImageUrl}
                                alt="Full size"
                                className="max-w-full max-h-[90vh] object-contain rounded-lg"
                                onClick={(e) => e.stopPropagation()}
                            />
                            <p className="text-center text-white/70 text-sm mt-4">
                                {t.detail?.clickOutside || 'Click outside to close'}
                            </p>
                        </div>
                    </div>
                )
            }
            {/* 【2026-10-19 空空第 2 条】「举一反三」那扇门 */}
            <PracticeLinkDialog
                open={practiceOpen}
                onOpenChange={setPracticeOpen}
                itemId={item.id}
                itemNo={item.source || item.id}
                notebookId={item.notebookId}
            />

            {/**
             * 【2026-11-01 真真】「从标准标签库选知识点」—— 树形逐级挑。
             * 与 `/tags` 页「标准标签」同一套数据（`/api/tags?subject=`），
             * 只是搬进对话框，选中的叶子直接回填到「新增标签」里。
             */}
            <TagPickerDialog
                open={tagPickerOpen}
                onOpenChange={setTagPickerOpen}
                defaultSubject={item.notebook?.subject || undefined}
                onPick={(picked) => {
                    /**
                     * 【2026-11-02 改】`onPick` 现在回 `{id, name}[]`（多选版）。
                     * 详情页是**单选**用法（没传 `multiple`），所以这里通常只有 1 个；
                     * 但写成数组处理，将来这页想改成多选也不用再动。
                     * 已存在的不重复加（`TagInput` 内部也是这个规矩）。
                     */
                    /** 【2026-11-02】把 id 一起记下来 —— 保存时靠它，不靠名字猜 */
                    setTagIdsByName((prev) => {
                        const next = { ...prev };
                        for (const p of picked) next[p.name] = p.id;
                        return next;
                    });
                    setTagsInput((prev) => {
                        const add = picked.map((p) => p.name).filter((n) => !prev.includes(n));
                        return add.length > 0 ? [...prev, ...add] : prev;
                    });
                }}
            />
            {/* 【2026-12-30】详情页悬浮导航球（右下角固定；单击菜单，无双击；外观/开关在设置 → 通用） */}
            {item && (
                <DetailNavBall
                    key={item.id}
                    language={language}
                    sections={detailNavSections}
                    collapsed={collapsed}
                    onToggleSection={toggleSection}
                    onExpandSection={expandSection}
                    onHideAll={hideAllSections}
                    onShowAll={showAllSections}
                    hasPrev={Boolean(prevItemId)}
                    hasNext={Boolean(nextItemId)}
                    onPrev={() => { if (prevItemId) router.push(siblingHref(prevItemId)); }}
                    onNext={() => { if (nextItemId) router.push(siblingHref(nextItemId)); }}
                />
            )}
        </main >
    );
}
