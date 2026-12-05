"use client";

import { useRouter } from "next/navigation";

/**
 * 【2026-12-05】手机端的章节选择。
 *
 * 原来手机上把 11 个章节排成一排横向胶囊 —— 要横着拉一大段才看得到后面的，
 * 和手机"上下滑"的直觉是反的。改成一个原生 `<select>`：
 * 一次展开就能看到全部章节，点一下就跳，零横向操作。
 * 桌面端仍用左栏列表（那里横排有空间，扫读更快）。
 */
export function ChapterSelect({
    value,
    options,
    baseQuery,
}: {
    value: string;
    options: Array<{ key: string; label: string; count: number }>;
    /** 不含 chapter 的查询串（subject/grade/edition） */
    baseQuery: string;
}) {
    const router = useRouter();

    const go = (key: string) => {
        const q = new URLSearchParams(baseQuery);
        q.set("chapter", key);
        router.push(`/kg?${q.toString()}`);
    };

    return (
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="shrink-0">章节</span>
            <select
                aria-label="选择章节"
                value={value}
                onChange={(e) => go(e.target.value)}
                className="min-w-0 flex-1 rounded-lg border bg-card px-2 py-2 text-sm text-foreground outline-none focus:ring-1 focus:ring-ring"
            >
                {options.map((o) => (
                    <option key={o.key} value={o.key}>
                        {o.label}（{o.count}）
                    </option>
                ))}
            </select>
        </label>
    );
}
