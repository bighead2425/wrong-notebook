/**
 * 【2026-12-08】二维码读不出时的兜底：读**左上角的题号**。
 *
 * 空空的原话：纸的左上角本来就印着 `SX20261206001`（红「数学」章 + 编号 + 年级），
 * 二维码在拍照/扫描时很容易缺角，但这一行字几乎总是完整的。
 * ⇒ 二维码失败时，按**比例**裁左上角一小块（不按像素：不同手机/扫描仪分辨率差太多），
 *   只把这一小块交给 AI 读编号，拿到题号后走原来的回录流程。
 *
 * 为什么只裁一块而不是整页：整页的视觉 token 是这一块的几十倍，而且编号只需要识别
 * 一行印刷体。
 */

import { parseQuestionNo } from "@/lib/recover-analysis";

/**
 * 左上角裁剪比例。
 * 实测扫描件：编号位于顶部约 7%、左侧 10%~48% 之间（含红章）。
 * 留足余量 ⇒ 宽 66%、高 18%。即使照片有点歪、纸边有留白，也能把这一行圈进来。
 */
export const CODE_CROP = { widthRatio: 0.66, heightRatio: 0.18 } as const;

/**
 * 从 AI 的回复里抠出题号。
 *
 * AI 可能回："SX20261206001"、"编号：SX20261206001"、"SX 2026 1206 001"、"NONE"。
 * 先去掉所有空白与非字母数字，再用 `[A-Z]{2}\d{11}` 找候选，
 * 最后交给 `parseQuestionNo` 校验**学科前缀**（避免 RE/BU 这类卷号被当成题号）。
 *
 * 认不出就返回 null —— **不猜**，让上层明确回到"手输题号"。
 */
export function extractQuestionNoFromOcr(raw: string | null | undefined): string | null {
    const text = (raw ?? "").toUpperCase();
    if (!text.trim()) return null;

    const compact = text.replace(/[^A-Z0-9]/g, "");
    const candidates = compact.match(/[A-Z]{2}\d{11}/g) ?? [];
    for (const c of candidates) {
        const no = parseQuestionNo(c);
        if (no) return no;
    }

    // 二次机会：AI 可能在编号中间插了别的字符，按"两字母 + 11 位数字"再扫一遍原文
    const loose = text.match(/([A-Z]{2})[^A-Z0-9]{0,3}(\d[\s\d]{10,13})/);
    if (loose) {
        const digits = loose[2].replace(/\s/g, "");
        const no = parseQuestionNo(loose[1] + digits.slice(0, 11));
        if (no) return no;
    }
    return null;
}
