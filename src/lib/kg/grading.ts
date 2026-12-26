/**
 * 知识图谱判分（纯函数，不依赖 Prisma / React）。
 *
 * 【2026-12-26】从 `src/components/kg/quiz.tsx` 的 `normalize` / `isCorrect` 原样迁出，
 * 供练一练服务端判分（`POST /api/kg/practice/answer`）使用；口径保持不变：
 *   · 去首尾空白、去所有空白；
 *   · 全角数字 ０-９ → 半角；
 *   · 中文标点 ，。；： → ,.;:；
 *   · 转小写；选择题再两边转大写后比较 key。
 */

export type AnswerVerdict = "correct" | "wrong";

export function normalizeAnswer(s: string): string {
    return s
        .trim()
        .replace(/\s+/g, "")
        .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
        .replace(/[，。；：]/g, (c) => ({ "，": ",", "。": ".", "；": ";", "：": ":" })[c] || c)
        .toLowerCase();
}

/**
 * 判一道题的对错。
 * @param hasChoices 是否选择题（由题目的 choices 解析结果决定）
 * @param expected   题库里的正确答案
 * @param submitted  孩子提交的作答
 */
export function judgeAnswer(input: { hasChoices: boolean; expected: string; submitted: string }): AnswerVerdict {
    if (input.hasChoices) {
        return normalizeAnswer(input.submitted).toUpperCase() === normalizeAnswer(input.expected).toUpperCase()
            ? "correct"
            : "wrong";
    }
    return normalizeAnswer(input.submitted) === normalizeAnswer(input.expected) ? "correct" : "wrong";
}
