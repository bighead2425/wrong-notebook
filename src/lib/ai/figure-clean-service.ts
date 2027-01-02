/**
 * 【2027-01-02 题图整理】AI 去手写服务：视觉模型看图 → 过滤手写重绘 SVG → 净化。
 * 只返回 SVG 文本（不写库）；由前端把 SVG 转成白底 PNG 再保存到 ErrorItem.figureImage，
 * 这样服务端不需要图像库，且用户能在对话框里先看到结果。
 */

import { getAppConfig } from '@/lib/config';
import { chatVision } from '@/lib/ai/text-chat';
import { buildFigureCleanPrompt, extractFigureSvgTag } from '@/lib/ai/figure-clean-prompt';
import { sanitizeSvgAnimation } from '@/lib/svg-animation';
import { createLogger } from '@/lib/logger';

const logger = createLogger('ai:figure-clean');

const DEFAULT_TIMEOUT_MS = 180_000;
const MAX_FIGURE_SVG_LENGTH = 120_000;
const MAX_ATTEMPTS = 2;

export type CleanFigureResult =
    | { ok: true; svg: string }
    | { ok: false; reason: 'invalid' | 'ai-error' | 'timeout'; message?: string };

export async function generateCleanFigure(imageDataUrl: string): Promise<CleanFigureResult> {
    const prompt = buildFigureCleanPrompt();
    const timeoutMs = getAppConfig().timeouts?.analyze || DEFAULT_TIMEOUT_MS;
    let invalidCount = 0;
    let lastError: unknown = null;

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const started = Date.now();
        let raw: string;
        try {
            raw = await chatVision({
                system: prompt.system,
                user: prompt.user,
                imageBase64: imageDataUrl,
                timeoutMs,
            });
        } catch (error) {
            lastError = error;
            logger.error(
                { error: error instanceof Error ? error.message : String(error), attempt },
                'Figure clean AI call failed',
            );
            break;
        }

        const svg = sanitizeSvgAnimation(extractFigureSvgTag(raw));
        if (svg && svg.length <= MAX_FIGURE_SVG_LENGTH) {
            logger.info({ ms: Date.now() - started, chars: svg.length, attempt }, 'Figure cleaned (AI redraw)');
            return { ok: true, svg };
        }
        invalidCount += 1;
        logger.warn(
            { ms: Date.now() - started, chars: raw.length, attempt, tail: raw.slice(-200) },
            'Figure clean output was not a valid SVG, will retry if attempts remain',
        );
    }

    if (invalidCount > 0) return { ok: false, reason: 'invalid' };
    const message = lastError instanceof Error ? lastError.message : String(lastError ?? '');
    if (lastError instanceof Error && /abort|timeout/i.test(`${lastError.name} ${lastError.message}`)) {
        return { ok: false, reason: 'timeout', message };
    }
    return { ok: false, reason: 'ai-error', message };
}
