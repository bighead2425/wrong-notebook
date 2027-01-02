/**
 * 错题「动画讲解」生成服务：提示词 → chatText → 抽标签 → 净化 → 写来源哈希。
 *
 * 预算策略（空空 2026-12-27：不省 token，先把质量做出来）：
 *  - 首轮 max_tokens 32768（或实例 `capabilities.maxOutput` 指定的上限），finish=length 时自动升到 65536；
 *  - 净化失败（模型偶尔吐半截/格式不对）再生成一次；
 *  - 若接口嫌 max_tokens 太大（400），自动降到 16384/24576 重试一轮；
 *  - 超时默认 600 秒（config.timeouts.svgAnimation 可调）。
 *
 * 版面复查（2026-12-27 第二批，空空反馈"画出框/位置大小不正常"）：
 *  - 净化后的 SVG 先用确定性几何检查（`lintSvgAnimationLayout`）扫一遍：坐标越界、标注超宽、
 *    图形挤进底部字幕区、总时长 > 90 秒、步骤 > 10 段；
 *  - 发现问题时把"问题清单 + 初稿"交回模型做**一次**修复（保持步骤/文字/时间不变）；
 *  - 修复失败就保留初稿（不让孩子空手而归）。
 */

import { getAppConfig, getActiveOpenAIConfig } from "@/lib/config";
import { chatText, TextChatError } from "@/lib/ai/text-chat";
import {
    buildSvgAnimationPrompt,
    buildSvgAnimationRepairPrompt,
    buildSvgNarrationPrompt,
    extractNarrationTag,
    extractSvgAnimationTag,
    type SvgAnimationPromptFields,
} from "@/lib/ai/svg-animation-prompt";
import { embedNarration, embedSourceHash, parseNarration, sanitizeSvgAnimation, sourceHashOf } from "@/lib/svg-animation";
import { lintSvgAnimationLayout } from "@/lib/svg-animation-layout";
import { generateCleanFigure } from "@/lib/ai/figure-clean-service";
import { isValidFigureImageDataUrl } from "@/lib/figure";
import { createLogger } from "@/lib/logger";

const logger = createLogger('ai:svg-animation');

const DEFAULT_TIMEOUT_MS = 600_000;
const BIG_BUDGET = 32768;
const BIG_RETRY_BUDGET = 65536;
const FALLBACK_BUDGET = 16384;
const FALLBACK_RETRY_BUDGET = 24576;
/** 同一请求里最多让模型生成几次（第一次 + 无效时再来一次） */
const MAX_GENERATE_ATTEMPTS = 2;

export type SvgAnimationFailureReason = 'empty-question' | 'invalid' | 'ai-error' | 'timeout';

export type GenerateSvgAnimationResult =
    | { ok: true; svgAnimation: string }
    | { ok: false; reason: SvgAnimationFailureReason; message?: string };

export interface GenerateSvgAnimationOptions {
    /** 设置里的自定义提示词（空/不传 = 默认模板） */
    template?: string | null;
    /** 「换一版」时用户给的不满意原因（可空），填进 {{feedback}} */
    feedback?: string | null;
}

/** 首轮输出预算：优先实例自己声明的上限，否则 32768（thinking 也吃这份预算，宁大勿小） */
function initialBudget(): { initial: number; retry: number } {
    let cap: number | undefined;
    try {
        const inst = getActiveOpenAIConfig();
        const declared = inst?.capabilities?.maxOutput;
        if (typeof declared === 'number' && Number.isFinite(declared) && declared >= 8192) cap = declared;
        else if (typeof inst?.maxTokens === 'number' && inst.maxTokens >= 16384) cap = inst.maxTokens;
    } catch {
        /* 读配置失败就用默认预算 */
    }
    if (cap) {
        const initial = Math.min(Math.max(Math.round(cap), 8192), 131072);
        return { initial, retry: Math.min(initial * 2, 131072) };
    }
    return { initial: BIG_BUDGET, retry: BIG_RETRY_BUDGET };
}

function isBudgetRejected(error: unknown): boolean {
    if (!(error instanceof TextChatError)) return false;
    const text = `${error.message} ${error.detail ?? ''}`;
    return /max_tokens|max_tokens.*(?:exceed|too large|invalid)|maximum.*output/i.test(text);
}

/**
 * 生成一段错题动画讲解。绝不抛错：调用方按 `reason` 映射状态码。
 * 成功时已写入 `<metadata id="source-hash">`（题目改过能提示对不上）。
 */
/**
 * 把送来的题图整理成动画可参考的配图文本（干净 SVG）。任何失败都返回 null 并记日志：
 * 宁可这一次动画不带配图参考，也不要因为配图预处理失败而整段讲不出来。
 */
async function buildFigureReferenceForAnimation(figureImage?: string | null): Promise<string | null> {
    if (!figureImage || !isValidFigureImageDataUrl(figureImage)) return null;
    try {
        const cleaned = await generateCleanFigure(figureImage);
        if (cleaned.ok) {
            return `题目配图如下（SVG，已去除手写痕迹；动画中的图形须与之一致）：\n${cleaned.svg}`;
        }
        logger.warn({ reason: cleaned.reason, message: cleaned.message }, 'Animation figure pre-clean failed, continue without figure');
    } catch (error) {
        logger.warn({ error: error instanceof Error ? error.message : String(error) }, 'Animation figure pre-clean threw, continue without figure');
    }
    return null;
}

export async function generateSvgAnimation(
    fields: SvgAnimationPromptFields,
    options: GenerateSvgAnimationOptions = {},
): Promise<GenerateSvgAnimationResult> {
    if (!(fields.questionText || '').trim()) return { ok: false, reason: 'empty-question' };

    // 【2027-01-02 动画看配图】有题图（前端按"整理图优先，否则橙框现裁"送来）时，先让视觉模型
    // 把图整理成干净 SVG（过滤手写），作为 {{figure_reference}} 注入动画提示词；失败不挡动画生成。
    const figureReference = await buildFigureReferenceForAnimation(fields.figureImage);
    const prompt = buildSvgAnimationPrompt(fields, options.template, options.feedback, figureReference);
    const timeoutMs = getAppConfig().timeouts?.svgAnimation || DEFAULT_TIMEOUT_MS;
    const budget = initialBudget();
    const hash = sourceHashOf(fields);

    let invalidCount = 0;
    let lastAiError: unknown = null;
    let useFallbackBudget = false;
    let accepted: string | null = null;
    let acceptedMaxTokens = budget.initial;

    for (let attempt = 0; attempt < MAX_GENERATE_ATTEMPTS; attempt++) {
        const maxTokens = useFallbackBudget ? FALLBACK_BUDGET : budget.initial;
        const retryMaxTokens = useFallbackBudget ? FALLBACK_RETRY_BUDGET : budget.retry;
        const started = Date.now();
        let raw: string;
        try {
            raw = await chatText({
                system: prompt.system,
                user: prompt.user,
                timeoutMs,
                maxTokens,
                retryMaxTokens,
                retryOnTruncated: true,
            });
        } catch (error) {
            if (isBudgetRejected(error) && !useFallbackBudget) {
                logger.warn({ maxTokens, error: error instanceof Error ? error.message : String(error) }, 'SVG animation budget rejected, retrying with smaller budget');
                useFallbackBudget = true;
                attempt -= 1; // 降预算这一轮不占"生成次数"
                continue;
            }
            lastAiError = error;
            logger.error(
                { error: error instanceof Error ? error.message : String(error), attempt },
                'SVG animation AI call failed',
            );
            break;
        }

        const svg = sanitizeSvgAnimation(extractSvgAnimationTag(raw));
        if (svg) {
            logger.info(
                { ms: Date.now() - started, chars: raw.length, svgChars: svg.length, attempt, maxTokens },
                'SVG animation generated',
            );
            accepted = svg;
            acceptedMaxTokens = maxTokens;
            break;
        }
        invalidCount += 1;
        logger.warn(
            { ms: Date.now() - started, chars: raw.length, attempt, maxTokens, tail: raw.slice(-200) },
            'SVG animation output was not a valid SVG, will retry if attempts remain',
        );
    }

    if (!accepted) {
        if (invalidCount > 0) return { ok: false, reason: 'invalid' };
        if (lastAiError instanceof Error && /abort|timeout/i.test(lastAiError.name + ' ' + lastAiError.message)) {
            return { ok: false, reason: 'timeout', message: lastAiError.message };
        }
        const message = lastAiError instanceof Error ? lastAiError.message : String(lastAiError ?? '');
        return { ok: false, reason: 'ai-error', message };
    }

    // ---- 自动版面复查：有问题就让模型修一次（保持步骤/文字/时间不变） ----
    let finalSvg = accepted;
    const issues = lintSvgAnimationLayout(accepted);
    if (issues.length > 0) {
        const repairMax = useFallbackBudget ? FALLBACK_BUDGET : acceptedMaxTokens;
        const repairRetryMax = useFallbackBudget
            ? FALLBACK_RETRY_BUDGET
            : Math.min(Math.max(acceptedMaxTokens * 2, budget.retry), 131072);
        const repair = buildSvgAnimationRepairPrompt(prompt.system, accepted, issues);
        const started = Date.now();
        try {
            const raw = await chatText({
                system: repair.system,
                user: repair.user,
                timeoutMs,
                maxTokens: repairMax,
                retryMaxTokens: repairRetryMax,
                retryOnTruncated: true,
            });
            const repaired = sanitizeSvgAnimation(extractSvgAnimationTag(raw));
            if (repaired) {
                const remaining = lintSvgAnimationLayout(repaired);
                logger.info(
                    { ms: Date.now() - started, issues: issues.length, remaining: remaining.length },
                    'SVG animation layout repair applied',
                );
                finalSvg = repaired;
            } else {
                logger.warn({ ms: Date.now() - started, issues }, 'SVG animation layout repair returned invalid SVG, keep original');
            }
        } catch (error) {
            // 修复失败不让孩子空手而归：保留初稿
            logger.warn(
                { error: error instanceof Error ? error.message : String(error), issues },
                'SVG animation layout repair failed, keep original',
            );
        }
    }

    return { ok: true, svgAnimation: embedSourceHash(finalSvg, hash) };
}

/* ============================================================
 * 【2026-12-29 重写演讲稿】为已有动画重写语音讲解稿（画面不变）
 * ============================================================ */

export type GenerateSvgNarrationResult =
    | { ok: true; svgAnimation: string }
    | { ok: false; reason: 'invalid' | 'ai-error' | 'timeout'; message?: string };

const NARRATION_MAX_TOKENS = 8192;
const NARRATION_RETRY_TOKENS = 16384;
/** 讲解稿输出比整段动画短得多：最多让模型写两次 */
const MAX_NARRATION_ATTEMPTS = 2;

/**
 * 重写已有动画的语音讲解稿：题目/答案/解析/错因 + 现有 SVG（去掉旧讲解稿）→ AI 输出 <narration> JSON →
 * 解析校验后用 embedNarration 写回原 SVG（画面、来源哈希都不动）。绝不抛错，调用方按 reason 映射状态。
 */
export async function generateSvgNarration(
    fields: SvgAnimationPromptFields,
    svg: string,
): Promise<GenerateSvgNarrationResult> {
    const prompt = buildSvgNarrationPrompt(fields, svg);
    const timeoutMs = getAppConfig().timeouts?.svgAnimation || DEFAULT_TIMEOUT_MS;
    let invalidCount = 0;
    let lastAiError: unknown = null;

    for (let attempt = 0; attempt < MAX_NARRATION_ATTEMPTS; attempt++) {
        const started = Date.now();
        let raw: string;
        try {
            raw = await chatText({
                system: prompt.system,
                user: prompt.user,
                timeoutMs,
                maxTokens: NARRATION_MAX_TOKENS,
                retryMaxTokens: NARRATION_RETRY_TOKENS,
                retryOnTruncated: true,
            });
        } catch (error) {
            lastAiError = error;
            logger.error(
                { error: error instanceof Error ? error.message : String(error), attempt },
                'SVG narration AI call failed',
            );
            break;
        }

        const segments = parseNarration(extractNarrationTag(raw));
        if (segments?.length) {
            logger.info(
                { ms: Date.now() - started, segments: segments.length, chars: raw.length, attempt },
                'SVG narration generated',
            );
            return { ok: true, svgAnimation: embedNarration(svg, segments) };
        }
        invalidCount += 1;
        logger.warn(
            { ms: Date.now() - started, chars: raw.length, attempt, tail: raw.slice(-200) },
            'SVG narration output was not a valid narration, will retry if attempts remain',
        );
    }

    if (invalidCount > 0) return { ok: false, reason: 'invalid' };
    if (lastAiError instanceof Error && /abort|timeout/i.test(lastAiError.name + ' ' + lastAiError.message)) {
        return { ok: false, reason: 'timeout', message: lastAiError.message };
    }
    const message = lastAiError instanceof Error ? lastAiError.message : String(lastAiError ?? '');
    return { ok: false, reason: 'ai-error', message };
}
