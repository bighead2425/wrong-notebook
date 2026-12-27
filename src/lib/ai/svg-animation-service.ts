/**
 * 错题「动画讲解」生成服务：提示词 → chatText → 抽标签 → 净化 → 写来源哈希。
 *
 * 预算策略（空空 2026-12-27：不省 token，先把质量做出来）：
 *  - 首轮 max_tokens 32768（或实例 `capabilities.maxOutput` 指定的上限），finish=length 时自动升到 65536；
 *  - 净化失败（模型偶尔吐半截/格式不对）再生成一次；
 *  - 若接口嫌 max_tokens 太大（400），自动降到 16384/24576 重试一轮；
 *  - 超时默认 600 秒（config.timeouts.svgAnimation 可调）。
 */

import { getAppConfig, getActiveOpenAIConfig } from "@/lib/config";
import { chatText, TextChatError } from "@/lib/ai/text-chat";
import {
    buildSvgAnimationPrompt,
    extractSvgAnimationTag,
    type SvgAnimationPromptFields,
} from "@/lib/ai/svg-animation-prompt";
import { embedSourceHash, sanitizeSvgAnimation, sourceHashOf } from "@/lib/svg-animation";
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
export async function generateSvgAnimation(
    fields: SvgAnimationPromptFields,
    customTemplate?: string | null,
): Promise<GenerateSvgAnimationResult> {
    if (!(fields.questionText || '').trim()) return { ok: false, reason: 'empty-question' };

    const prompt = buildSvgAnimationPrompt(fields, customTemplate);
    const timeoutMs = getAppConfig().timeouts?.svgAnimation || DEFAULT_TIMEOUT_MS;
    const budget = initialBudget();
    const hash = sourceHashOf(fields);

    let invalidCount = 0;
    let lastAiError: unknown = null;
    let useFallbackBudget = false;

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
            return { ok: true, svgAnimation: embedSourceHash(svg, hash) };
        }
        invalidCount += 1;
        logger.warn(
            { ms: Date.now() - started, chars: raw.length, attempt, maxTokens, tail: raw.slice(-200) },
            'SVG animation output was not a valid SVG, will retry if attempts remain',
        );
    }

    if (invalidCount > 0) return { ok: false, reason: 'invalid' };
    if (lastAiError instanceof Error && /abort|timeout/i.test(lastAiError.name + ' ' + lastAiError.message)) {
        return { ok: false, reason: 'timeout', message: lastAiError.message };
    }
    const message = lastAiError instanceof Error ? lastAiError.message : String(lastAiError ?? '');
    return { ok: false, reason: 'ai-error', message };
}
