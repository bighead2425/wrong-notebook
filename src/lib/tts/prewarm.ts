/**
 * 动画生成后立刻预热语音：把讲解稿逐段交给云端 TTS（已缓存则直接命中），
 * 这样前端点喇叭/播放时直接用本地缓存，不再等合成。
 * 只在设置选择了「云端语音」且填了语音 Key 时执行；失败不阻塞动画（前端仍可退回浏览器语音/稍后重试）。
 */

import { getEmbeddedNarration } from "@/lib/svg-animation";
import { createLogger } from "@/lib/logger";
import { getSpeechInfo, synthesizeSpeech } from "./speech-cache";

const logger = createLogger('tts:prewarm');

export interface SpeechSeedItem {
    text: string;
    id: string;
    version: number;
}

export interface PrewarmSpeechResult {
    attempted: number;
    /** 已就绪（本次合成成功或命中缓存）的段数 */
    ready: number;
    failed: number;
    /** 按讲解稿顺序；前端拿去预热内存 URL 表，点喇叭时不必再请求 /api/tts/batch */
    items: SpeechSeedItem[];
    skipped?: 'no-cloud' | 'no-narration';
}

/** 从动画 SVG 里取讲解稿并逐段合成/命中缓存；任何失败都吞掉只记日志 */
export async function prewarmSpeechForSvg(svg: string): Promise<PrewarmSpeechResult> {
    const segments = getEmbeddedNarration(svg) ?? [];
    // 保留原始文字作为前端 map 的 key；同一段文字只合成一次
    const texts: string[] = [];
    const seen = new Set<string>();
    for (const seg of segments) {
        const text = seg.text;
        if (!text || seen.has(text)) continue;
        seen.add(text);
        texts.push(text);
    }
    if (texts.length === 0) {
        return { attempted: 0, ready: 0, failed: 0, items: [], skipped: 'no-narration' };
    }
    if (getSpeechInfo().mode !== 'cloud') {
        return { attempted: 0, ready: 0, failed: 0, items: [], skipped: 'no-cloud' };
    }

    const items: SpeechSeedItem[] = [];
    let failed = 0;
    for (const text of texts) {
        try {
            const result = await synthesizeSpeech(text);
            if (result) items.push({ text, id: result.id, version: result.version });
            else failed += 1;
        } catch (error) {
            failed += 1;
            logger.warn({ error: error instanceof Error ? error.message : String(error) }, 'prewarm speech failed, continue');
        }
    }
    logger.info({ attempted: texts.length, ready: items.length, failed }, 'prewarm speech for animation finished');
    return { attempted: texts.length, ready: items.length, failed, items };
}
