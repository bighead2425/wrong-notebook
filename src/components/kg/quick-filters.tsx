"use client";

import { useRouter } from "next/navigation";
import { KG_GRADES, KG_SUBJECTS, gradeLabel } from "@/lib/kg/labels";

/**
 * 【2026-12-03 空空】学科与年级原来各占一行（10 个学科 + 12 个年级），
 * 横着铺满整屏，把下面的图挤矮了。改成两个下拉框：
 *   · 省下约 60px 高度，图和详情能多显示一行；
 *   · 切换即跳转（重置章节/节点，回到该学科年级的默认视图）。
 */
export function KgFilters({ subject, grade }: { subject: string; grade: number }) {
    const router = useRouter();
    const go = (nextSubject: string, nextGrade: number) => {
        router.push(`/kg?subject=${nextSubject}&grade=${nextGrade}`);
    };

    return (
        <div className="flex items-center gap-2">
            <select
                aria-label="选择学科"
                value={subject}
                onChange={(e) => go(e.target.value, grade)}
                className="rounded-lg border bg-card px-2.5 py-1.5 text-sm outline-none focus:ring-1 focus:ring-ring"
            >
                {KG_SUBJECTS.map((s) => (
                    <option key={s.id} value={s.id}>
                        {s.label}
                    </option>
                ))}
            </select>
            <select
                aria-label="选择年级"
                value={grade}
                onChange={(e) => go(subject, Number(e.target.value))}
                className="rounded-lg border bg-card px-2.5 py-1.5 text-sm outline-none focus:ring-1 focus:ring-ring"
            >
                {KG_GRADES.map((g) => (
                    <option key={g} value={g}>
                        {gradeLabel(g)}
                    </option>
                ))}
            </select>
        </div>
    );
}
