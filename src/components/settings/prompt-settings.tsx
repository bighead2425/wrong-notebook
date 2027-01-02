"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AppConfig } from "@/types/api";
import { DEFAULT_ANALYZE_TEMPLATE, DEFAULT_SIMILAR_TEMPLATE, DEFAULT_INSIGHTS_TEMPLATE } from "@/lib/ai/prompts";
import { DEFAULT_STAGE2_TEMPLATE } from "@/lib/ai/two-stage";
import { DEFAULT_SVG_ANIMATION_TEMPLATE } from "@/lib/ai/svg-animation-prompt";
import { RotateCcw, AlertTriangle, Info } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";

/**
 * 四份提示词。
 *
 * 【2026-11-01 两段式】多了一份 `stage2`：
 *   第一段（`analyze`）= 看图转录 + 给 3 个考点短语；
 *   第二段（`stage2`）= 拿着候选节，纯文字挑一个。
 * 两者任务不同、改坏了的后果也不同，所以必须分开配置。
 */
type PromptKind = 'analyze' | 'stage2' | 'similar' | 'insights' | 'svgAnimation';

const KINDS: readonly PromptKind[] = ['analyze', 'stage2', 'similar', 'insights', 'svgAnimation'] as const;

interface PromptSettingsProps {
    config: AppConfig;
    /**
     * 【2026-10-18】加了第三项 `insights`（日积月累整理）。
     * 为什么它必须可配置：这一项是**开放场景**（不是固定靶），提示词一定反复调；
     * 写死在代码里 ⇒ 每调一次就要发一次版，等于不能调。
     */
    onUpdate: (type: PromptKind, value: string) => void;
}

interface VariableInfoProps {
    name: string;
    description: string;
}

function VariableInfo({ name, description }: VariableInfoProps) {
    return (
        <div className="flex flex-col sm:flex-row sm:items-start gap-1 sm:gap-2 text-xs py-1">
            <code className="bg-muted px-1.5 py-0.5 rounded font-mono text-primary shrink-0 w-fit">{`{{${name}}}`}</code>
            <span className="text-muted-foreground">{description}</span>
        </div>
    );
}

/**
 * 修改提示词前的警告框。
 *
 * ⚠️ 定义在**模块级**，不能挪进 `PromptSettings` 里 —— 在组件内部定义组件，
 *    每次渲染都会造出一个新的组件类型，React 会当成"换了个组件"而把它内部
 *    的 state 全清掉（eslint 的 `react-hooks/static-components` 就是拦这个的）。
 */
function WarningBox({ caution, warning }: { caution: string; warning: string }) {
    return (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 flex items-start gap-3 text-amber-900 text-sm mb-4">
            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" />
            <div className="space-y-1">
                <p className="font-medium">{caution}</p>
                <p className="text-amber-900/90 text-xs">{warning}</p>
            </div>
        </div>
    );
}

export function PromptSettings({ config, onUpdate }: PromptSettingsProps) {
    const { t } = useLanguage();

    /**
     * 【2026-10-24 空空】三个子页 ⇒ 一个下拉。
     *
     * 原来那三个横向标签在手机上会挤成一团、字压字（"题目分析提示词"七个字
     * 塞进三分之一屏宽）。改成下拉之后，屏幕上永远只出现"当前在编的那一份"，
     * 地方只占一块，也不用再横着划。
     */
    const [kind, setKind] = useState<PromptKind>('analyze');

    /**
     * 【2026-10-27 空空】**正在编辑的草稿**（null = 这一份还没动过）。
     *
     * 为什么需要它：现在框里要**始终显示真正生效的那份提示词**（默认模板也算全文），
     * 所以第一次打开时如果库里是空的，就把默认模板填进去给他看、给他改。
     *
     * 但不能直接用 `config || default`：那样他把字全删掉的**那一瞬间**，
     * 默认全文会立刻弹回来，根本没法清空重写。
     * 所以：动过之后以草稿为准（允许为空），没动过才回落到 `config || default`。
     */
    const [draft, setDraft] = useState<Record<PromptKind, string | null>>({
        analyze: null,
        stage2: null,
        similar: null,
        insights: null,
        svgAnimation: null,
    });

    const defaultValueOf = (type: PromptKind): string =>
        type === 'analyze'
            ? DEFAULT_ANALYZE_TEMPLATE
            : type === 'stage2'
              ? DEFAULT_STAGE2_TEMPLATE
              : type === 'similar'
                ? DEFAULT_SIMILAR_TEMPLATE
                : type === 'svgAnimation'
                  ? DEFAULT_SVG_ANIMATION_TEMPLATE
                  : DEFAULT_INSIGHTS_TEMPLATE;

    /**
     * 文本框里显示什么 —— **直接读 config，不留本地副本**。
     *
     * `onUpdate` 是即时回写 config 的，所以这里不用 state，也就不需要一个
     * effect 去"把 config 同步进 state"。那种写法每次输入都会先落盘再同步回来，
     * 既多一轮渲染，又会在清空时把默认值又填回去（见下）。
     *
     * 【2026-10-27 改】**空 = 显示默认全文**，不再是空框。
     * 理由（空空原话）："现在都不知道系统提示词是什么，那还怎么修改呢。"
     * 库里是空的（老配置 / 点过恢复默认）⇒ 这里把默认模板全文填进去，给人看、给人改。
     * 用户动过之后就按草稿走（见上面 `draft`），所以仍然能把框清空。
     */
    const templateOf = (type: PromptKind): string =>
        draft[type] ?? (config.prompts?.[type] || defaultValueOf(type));

    const titleOf = (type: PromptKind): string =>
        type === 'analyze'
            ? (t.settings?.prompts?.customAnalysis || "Custom Analysis Template")
            : type === 'stage2'
              ? "第二段（归位）提示词"
              : type === 'similar'
                ? (t.settings?.prompts?.customSimilar || "Custom Similar Question Template")
                : type === 'svgAnimation'
                  ? "动画讲解 · 生成提示词"
                  : (t.settings?.prompts?.customInsights || "日积月累 · 整理提示词");

    const labelOf = (type: PromptKind): string =>
        type === 'analyze'
            ? (t.settings?.prompts?.analysisTab || "Analysis Prompt")
            : type === 'stage2'
              ? "第二段 · 归位"
              : type === 'similar'
                ? (t.settings?.prompts?.similarTab || "Similar Question Prompt")
                : type === 'svgAnimation'
                  ? "动画讲解提示词"
                  : (t.settings?.prompts?.insightsTab || "日积月累提示词");

    /**
     * 【2026-10-27 改】「恢复默认」= **把默认全文抄回框里并存下来**。
     *
     * 原来是把这份存成空串（"空 = 用默认"）。现在改了，因为用户要能**看见**
     * 自己正在用的到底是什么 —— 只存一个"空"是看不见的。
     *
     * 代价（跟他说清楚）：点过恢复默认之后，这份就**钉死**在当前这一版默认模板上，
     * 以后软件升级改了默认模板，它不会跟着变（库里存的是全文，不是"跟随"）。
     */
    const handleReset = (type: PromptKind) => {
        if (!confirm(t.settings?.prompts?.resetConfirm || "Are you sure you want to reset to default?")) return;
        const def = defaultValueOf(type);
        setDraft((d) => ({ ...d, [type]: def }));
        onUpdate(type, def);
    };

    /** 每份提示词能用的变量不一样 —— 跟着选中的那份走 */
    const varsOf = (type: PromptKind) => {
        const v = t.settings?.prompts?.vars;
        if (type === 'analyze') {
            return [
                { name: 'language_instruction', description: v?.languageInstruction || "Injects instructions based on target language (e.g., keep English questions in English but analysis in Chinese)." },
                { name: 'knowledge_points_list', description: v?.knowledgePointsList || "Injects the standard list of knowledge point tags for the specific subject." },
                { name: 'provider_hints', description: v?.providerHints || "System-injected hints (e.g., enforcing JSON format)." },
            ];
        }
        if (type === 'stage2') {
            return [
                { name: 'subject', description: "学科（数学/英语/…）" },
                { name: 'case_text', description: "第一段转录出来的题干、答案、解析" },
                { name: 'candidates', description: "候选位置清单（带编号，第二段只能从这里选）" },
            ];
        }
        if (type === 'similar') {
            return [
                { name: 'difficulty_level', description: v?.difficultyLevel || "Target difficulty level." },
                { name: 'difficulty_instruction', description: v?.difficultyInstruction || "Specific writing instructions for the target difficulty." },
                { name: 'original_question', description: v?.originalQuestion || "The full text of the original question." },
                { name: 'knowledge_points', description: v?.knowledgePoints || "List of knowledge points to test." },
                { name: 'language_instruction', description: v?.languageInstructionShort || "Language formatting instructions." },
            ];
        }
        if (type === 'svgAnimation') {
            return [
                { name: 'question_text', description: "题目文字（题干）" },
                { name: 'answer_text', description: "答案（可空）" },
                { name: 'analysis', description: "解析（可空）" },
                { name: 'mistake_context', description: "她的错因分析与错误解答原文（没有时是占位文字）" },
                { name: 'figure_reference', description: "题目配图（由题图整理出的干净 SVG；没有配图或预处理失败时是占位文字）" },
                { name: 'feedback', description: "换一版时勾选/填写的不满意原因（没有时是占位文字）" },
            ];
        }
        return [
            { name: 'raw_content', description: "她写/记录的内容（原文，最多取 4000 字）" },
            { name: 'question_text', description: "关联的题干（没关联时是占位文字）" },
            { name: 'mistake_reason', description: "错因（8 种之一，没打错因时是占位文字）" },
            { name: 'mistake_analysis', description: "错因分析（可空）" },
            { name: 'subject', description: "学科（当前未传，恒为占位）" },
            { name: 'language_instruction', description: "按目标语言注入的指令" },
        ];
    };

    return (
        <div className="space-y-4 border rounded-lg p-4 bg-muted/30">
            {/* 下拉选哪一份，下面永远只显示一份 —— 手机上不会再把三个标签挤成一团 */}
            <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                    {t.settings?.prompts?.selectLabel || "选择要编辑的提示词"}
                </Label>
                <select
                    value={kind}
                    onChange={(e) => setKind(e.target.value as PromptKind)}
                    className="flex h-9 w-full rounded-lg border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                >
                    {KINDS.map((k) => (
                        <option key={k} value={k}>{labelOf(k)}</option>
                    ))}
                </select>
            </div>

            <div className="space-y-4">
                <div className="flex justify-between items-center gap-2">
                    <Label className="text-base font-semibold">{titleOf(kind)}</Label>
                    <Button variant="outline" size="sm" onClick={() => handleReset(kind)}>
                        <RotateCcw className="w-4 h-4 mr-2" />
                        {t.settings?.prompts?.reset || "Reset Default"}
                    </Button>
                </div>

                <WarningBox
                    caution={t.settings?.prompts?.caution || "Modify with Caution"}
                    warning={t.settings?.prompts?.warning || "Variables in {{brackets}} are used to inject dynamic content. Please preserve these variables, otherwise the AI providing may fail to get question context or return invalid formats."}
                />

                {/* 只有日积月累这份有"纸面格式"的硬要求 —— 它会真的印到纸上 */}
                {kind === 'insights' && (
                    <div className="rounded-lg border bg-background p-3 text-xs text-muted-foreground leading-relaxed">
                        输出必须符合纸面格式：第一行 #### + emoji + 不超过 12 个汉字的概括；正文不超过 120 字；
                        AI 的补充写成 &gt; *AI: …*（没有就不写）。
                        <br />
                        ⚠️ 结构由程序再兜一次（写错标题级别、写成 **AI:** 都会被自动纠正）；
                        但内容好不好只能靠这份提示词。
                    </div>
                )}

                <div className="space-y-2 border rounded-lg p-3 bg-background">
                    <h4 className="text-xs font-medium flex items-center gap-1.5 mb-2">
                        <Info className="h-3.5 w-3.5" />
                        {t.settings?.prompts?.variables || "Available Variables"}
                    </h4>
                    <div className="space-y-1.5">
                        {varsOf(kind).map((v) => (
                            <VariableInfo key={v.name} name={v.name} description={v.description} />
                        ))}
                    </div>
                </div>

                {/*
                  【2026-10-27】框里现在**始终显示真正生效的提示词**（默认模板也显示全文），
                  所以原来那句"框里空着=用默认"只在真的清空时才需要出现。
                */}
                {templateOf(kind) === '' && (
                    <p className="text-xs text-muted-foreground">
                        框里空着 ⇒ 用默认模板（会跟着软件升级走）。点「恢复默认」可把默认全文填回来。
                    </p>
                )}
                <Textarea
                    value={templateOf(kind)}
                    onChange={(e) => {
                        /* 同时记草稿（允许为空）和回写配置 —— 只写其中一个都会出问题：
                           只写配置 ⇒ 清空瞬间默认全文弹回来；只写草稿 ⇒ 保存不了。 */
                        setDraft((d) => ({ ...d, [kind]: e.target.value }));
                        onUpdate(kind, e.target.value);
                    }}
                    className="font-mono text-xs min-h-[400px]"
                    placeholder="留空 = 使用默认模板"
                />
            </div>
        </div>
    );
}
