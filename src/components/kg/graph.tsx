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
 *
 * 【2026-12-22 视觉重做】
 *   · 节点里只留知识点名（大一号、加粗），去掉每个都一样的「N 题 · procedural」——
 *     题量放进悬停提示和右侧详情，不再让 6 个节点重复同一条灰字；
 *   · 节点底色用 `secondary`（暖米灰），描边用 `border`，长在白色画布上而不是"白卡片套白卡片"；
 *   · 选中节点：品牌橙描边 + 淡橙底（和左栏目录、右侧详情选中态同一套语言）。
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

const NODE_H = 44;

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

    /** 名字最多放几个字：扣掉左右各 12px 内边距，按 13.5px 字号估算 */
    const maxChars = Math.max(4, Math.floor((nodeW - 24) / 13.5));

    return (
        <svg
            viewBox={`0 0 ${width} ${height}`}
            width={width}
            height={height}
            preserveAspectRatio="xMinYMin meet"
            /* 【2026-12-22】随容器等比缩放：4 列 860px 在 1440 的中间栏只有 ~750px，
               原来写死 width 会把第 4 列裁掉；缩到容器宽仍保持可读（节点 13.5px → 约 12px） */
            style={{ width: "100%", height: "auto", maxWidth: width }}
            className="block"
            role="group"
            aria-label="知识点先修关系图"
        >
            {edges.map((e, i) => (
                <line
                    key={i}
                    x1={e.x1}
                    y1={e.y1}
                    x2={e.x2}
                    y2={e.y2}
                    strokeWidth={e.hard ? 1.5 : 1.25}
                    strokeLinecap="round"
                    strokeDasharray={e.hard ? undefined : "4 5"}
                    style={{
                        stroke: e.hard ? "var(--foreground)" : "var(--muted-foreground)",
                        strokeOpacity: e.hard ? 0.36 : 0.34,
                    }}
                />
            ))}
            {nodes.map((n) => {
                const label = n.name.length > maxChars ? `${n.name.slice(0, maxChars - 1)}…` : n.name;
                return (
                    <g
                        key={n.id}
                        role="button"
                        tabIndex={0}
                        aria-label={`${n.name}${n.active ? "（当前）" : ""}`}
                        aria-current={n.active ? "true" : undefined}
                        onClick={() => go(n.id)}
                        onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                go(n.id);
                            }
                        }}
                        className="cursor-pointer outline-none focus-visible:opacity-75"
                    >
                        {/* React 要求 <title> 只有一个文本子节点；多段拼接要写成模板字符串 */}
                        <title>{`${n.name} · ${n.q} 题`}</title>
                        <rect
                            x={n.x}
                            y={n.y}
                            width={nodeW}
                            height={NODE_H}
                            rx={11}
                            style={{
                                fill: n.active ? "var(--brand-soft)" : "var(--secondary)",
                                stroke: n.active ? "var(--brand)" : "var(--border)",
                                strokeWidth: n.active ? 1.75 : 1,
                                transition: "fill 150ms ease, stroke 150ms ease",
                            }}
                        />
                        <text
                            x={n.x + 12}
                            y={n.y + 27}
                            fontSize={13.5}
                            fontWeight={n.active ? 600 : 500}
                            style={{ fill: "var(--foreground)", pointerEvents: "none" }}
                        >
                            {label}
                        </text>
                    </g>
                );
            })}
        </svg>
    );
}
