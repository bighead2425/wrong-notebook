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
    { id: "science", label: "科学" },
];

export function gradeLabel(g: number): string {
    if (g <= 6) return `${g} 年级`;
    if (g <= 9) return `初${g - 6}`;
    if (g <= 12) return `高${g - 9}`;
    return `第 ${g} 段`;
}

export const KG_GRADES = Array.from({ length: 12 }, (_, i) => i + 1);
