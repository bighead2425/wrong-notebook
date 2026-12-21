/**
 * 知识图谱的学科/年级标签与选项。
 * 【2026-12-03】从页面里抽出来：服务端（校验参数）与客户端（下拉框）共用一份，
 * 避免两边各写一遍导致“下拉里有的、服务端不认”。
 */

export const KG_SUBJECTS: Array<{ id: string; label: string }> = [
    { id: "math", label: "数学" },
    { id: "chinese", label: "语文" },
    { id: "english", label: "英语" },
    { id: "physics", label: "物理" },
    { id: "chemistry", label: "化学" },
    { id: "biology", label: "生物" },
    { id: "history", label: "历史" },
    { id: "geography", label: "地理" },
    { id: "morality", label: "道德与法治" },
    /* 【2026-12-05】上游新增高中「思想政治」，单独一个学科 */
    { id: "politics", label: "思想政治" },
    { id: "science", label: "科学" },
    /* 【2026-12-21】上游新增第 12、13 学科（数据 2026.12.17 版）：编程闯关、人工智能素养 */
    { id: "coding", label: "编程" },
    { id: "ai_literacy", label: "人工智能素养" },
];

export function gradeLabel(g: number): string {
    if (g <= 6) return `${g} 年级`;
    if (g <= 9) return `初${g - 6}`;
    if (g <= 12) return `高${g - 9}`;
    return `第 ${g} 段`;
}

export const KG_GRADES = Array.from({ length: 12 }, (_, i) => i + 1);

/**
 * 【2026-12-22 视觉重做】上游的英文枚举别直接给用户看。
 * 题型（KgTopic.type）与难度（KgQuestion.difficulty）在页面上转成中文小标签；
 * 没收录的值返回空串（宁可不显示，也不漏出 procedural 这类字段值）。
 */
const KG_TYPE_LABELS: Record<string, string> = {
    conceptual: "概念理解",
    procedural: "程序操作",
    reasoning: "推理",
    application: "应用",
    modeling: "建模",
};

export function kgTypeLabel(type?: string | null): string {
    if (!type) return "";
    return KG_TYPE_LABELS[type] || "";
}

const KG_DIFFICULTY_LABELS: Record<string, string> = {
    basic: "基础",
    standard: "标准",
    challenge: "挑战",
    advanced: "进阶",
};

export function kgDifficultyLabel(difficulty?: string | null): string {
    if (!difficulty) return "";
    return KG_DIFFICULTY_LABELS[difficulty] || "";
}

/**
 * 教材版本。
 * 只放**能完整工作**的版本：
 *   · renjiao：图谱自带的章节就是人教版目录；
 *   · beishida_math：自家目录，已人工核对五年级 31 条（草稿）。
 * 沪教/苏教/译林/山东上游只有单元级对照，节点归属不全，先不放出来。
 */
export const KG_EDITIONS: Array<{ id: string; label: string }> = [
    { id: "renjiao", label: "人教版" },
    { id: "beishida_math", label: "北师大版（草稿）" },
];
