"use client";

import { useRouter } from "next/navigation";
import { KG_GRADES, KG_SUBJECTS, gradeLabel } from "@/lib/kg/labels";

/**
 * 【2026-12-03 空空】学科与年级原来各占一行（10 个学科 + 12 个年级），
 * 横着铺满整屏，把下面的图挤矮了。改成两个下拉框：
 *   · 省下约 60px 高度，图和详情能多显示一行；
 *   · 切换即跳转（重置章节/节点，回到该学科年级的默认视图）。
 *
 * 【2026-12-22 视觉重做】给每个下拉补了「学科 / 年级 / 版本」小标签（原来三个裸值排一排，
 * 第三个是谁看不出来）；控件从"卡片里的卡片"改成贴页头右侧的轻量圆角胶囊，不再单独占一张卡。
 */
export function KgFilters({
    subject,
    grade,
    edition,
    editions,
    availableGrades,
}: {
    subject: string;
    grade: number;
    edition: string;
    editions: Array<{ id: string; label: string }>;
    /** 【2026-12-21】各学科实际有知识点的年级；换学科时自动落到离当前年级最近的可用年级 */
    availableGrades: Record<string, number[]>;
}) {
    const router = useRouter();
    const go = (nextSubject: string, nextGrade: number, nextEdition: string) => {
        /* 换学科/年级/版本都回到该组合的默认视图（清掉 chapter/topic） */
        router.push(`/kg?subject=${nextSubject}&grade=${nextGrade}&edition=${nextEdition}`);
    };
    const switchSubject = (nextSubject: string) => {
        const grades = availableGrades[nextSubject] || [];
        const nextGrade =
            grades.length === 0 || grades.includes(grade)
                ? grade
                : grades.reduce(
                      (best, g) => (Math.abs(g - grade) < Math.abs(best - grade) ? g : best),
                      grades[0],
                  );
        /* 换学科时版本回到人教版（别学科选了别的版本，新学科没有那份映射） */
        go(nextSubject, nextGrade, "renjiao");
    };

    const field = "flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-1.5";
    const labelCls = "shrink-0 text-[11px] text-muted-foreground";
    const selectCls =
        "w-full min-w-0 rounded-xl border border-border/80 bg-card px-2.5 py-2 text-[13px] font-medium text-foreground outline-none transition-colors hover:border-border focus:ring-2 focus:ring-brand/30 sm:w-auto";

    return (
        <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-3">
            <label className={field}>
                <span className={labelCls}>学科</span>
                <select aria-label="选择学科" value={subject} onChange={(e) => switchSubject(e.target.value)} className={selectCls}>
                    {KG_SUBJECTS.map((s) => (
                        <option key={s.id} value={s.id}>
                            {s.label}
                        </option>
                    ))}
                </select>
            </label>
            <label className={field}>
                <span className={labelCls}>年级</span>
                <select
                    aria-label="选择年级"
                    value={grade}
                    onChange={(e) => go(subject, Number(e.target.value), edition)}
                    className={selectCls}
                >
                    {KG_GRADES.map((g) => (
                        <option key={g} value={g}>
                            {gradeLabel(g)}
                        </option>
                    ))}
                </select>
            </label>
            <label className={field}>
                <span className={labelCls}>版本</span>
                <select
                    aria-label="选择教材版本"
                    value={edition}
                    onChange={(e) => go(subject, grade, e.target.value)}
                    className={`${selectCls} max-w-full`}
                >
                    {editions.map((e) => (
                        <option key={e.id} value={e.id}>
                            {e.label}
                        </option>
                    ))}
                </select>
            </label>
        </div>
    );
}
