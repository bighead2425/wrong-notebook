"use client";

/**
 * 【2026-12-05】题目配图。
 *
 * 上游的配图是**内联 SVG**（自绘、`fill="currentColor"`），不是图片文件：
 *   · 不占存储、可无限缩放，深浅色都能用；
 *   · 但如果直接注入 DOM，SVG 里的 <script> 就是注入面。
 * ⇒ 用 data URI 交给 <img>：脚本不会执行，还能享受浏览器缓存。
 *
 * 深色模式：内联 SVG 在独立文档里 currentColor 解析成黑色，暗底会看不见，
 * 所以暗色下整体反相（线条图反相后依然可读）。
 *
 * 【2026-12-22】留白与尺寸调大：题目卡成了视觉主角，图不该只有缩略图大小。
 */
export function QuestionFigure({ figure, className = "" }: { figure?: string | null; className?: string }) {
    if (!figure) return null;
    const raw = figure.trim();
    const src = raw.startsWith("<svg") ? `data:image/svg+xml;utf8,${encodeURIComponent(raw)}` : raw;

    return (
        <div className={`my-5 flex justify-center ${className}`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- 这是 data URI / 外部 SVG，不是可优化的位图 */}
            <img
                src={src}
                alt="题目配图"
                className="max-h-[300px] w-auto max-w-full rounded-lg dark:invert"
                loading="lazy"
            />
        </div>
    );
}
