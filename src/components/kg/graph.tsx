"use client";

import { useRouter } from "next/navigation";

/**
 * 【2026-12-04 空空】图谱节点改成前端路由跳转。
 *
 * 之前 SVG 里用的是原生 `<a href>`，点一下就是**整页刷新**：
 * 背景树影会重新挂载、动画从头开始，看起来就是"闪一下、重新算一遍"。
 * 换成 router.push 后，布局与背景都不重建，只换 page 的内容。
 *
 * 布局（行列坐标）仍在服务端算好传进来，这里只负责画和点。
 */

export type KgGraphNode = {
    id: string;
    name: string;
    type: string | null;
    q: number;
    x: number;
    y: number;
    active: boolean;
};

export type KgGraphEdge = {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    hard: boolean;
};

export function KgGraph({
    width,
    height,
    nodeW,
    nodes,
    edges,
    query,
}: {
    width: number;
    height: number;
    nodeW: number;
    nodes: KgGraphNode[];
    edges: KgGraphEdge[];
    /** 当前视图的查询串（subject/grade/edition/chapter），点节点时补上 topic */
    query: string;
}) {
    const router = useRouter();

    const go = (id: string) => {
        const q = new URLSearchParams(query);
        q.set("topic", id);
        router.push(`/kg?${q.toString()}`);
    };

    return (
        <svg width={width} height={height} className="min-w-full">
            {edges.map((e, i) => (
                <line
                    key={i}
                    x1={e.x1}
                    y1={e.y1}
                    x2={e.x2}
                    y2={e.y2}
                    className={
                        e.hard
                            ? "stroke-neutral-400 dark:stroke-neutral-600"
                            : "stroke-neutral-300 dark:stroke-neutral-700"
                    }
                    strokeWidth={1.5}
                    strokeOpacity={e.hard ? 0.85 : 0.45}
                    strokeDasharray={e.hard ? undefined : "4 4"}
                />
            ))}
            {nodes.map((n) => (
                <g
                    key={n.id}
                    role="button"
                    tabIndex={0}
                    aria-label={n.name}
                    onClick={() => go(n.id)}
                    onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            go(n.id);
                        }
                    }}
                    className="cursor-pointer outline-none focus-visible:opacity-80"
                >
                    <rect
                        x={n.x}
                        y={n.y}
                        width={nodeW}
                        height={44}
                        rx={8}
                        className={
                            n.active
                                ? "fill-neutral-100 stroke-neutral-500 dark:fill-neutral-800 dark:stroke-neutral-400"
                                : "fill-white stroke-neutral-300 dark:fill-neutral-900 dark:stroke-neutral-700"
                        }
                    />
                    <text
                        x={n.x + 8}
                        y={n.y + 18}
                        fontSize={12}
                        className="pointer-events-none fill-neutral-900 dark:fill-neutral-100"
                    >
                        {n.name.length > 13 ? `${n.name.slice(0, 13)}…` : n.name}
                    </text>
                    <text
                        x={n.x + 8}
                        y={n.y + 34}
                        fontSize={10}
                        className="pointer-events-none fill-neutral-500 dark:fill-neutral-400"
                    >
                        {n.q} 题 · {n.type || "—"}
                    </text>
                </g>
            ))}
        </svg>
    );
}
