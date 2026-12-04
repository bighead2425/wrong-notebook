"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Moon, Sun } from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { apiClient } from "@/lib/api-client";
import { Switch } from "@/components/ui/switch";
import {
    GRAIN_OPACITIES,
    TREE_CASTS,
    MOON_COLORS,
    STAR_BRIGHTS,
    STAR_SCALES,
    STAR_SPEEDS,
    TREE_OPACITIES,
    TREE_SCALES,
    TREE_SPEEDS,
} from "@/components/background-scene";
import {
    APPEARANCE_SYNCED_EVENT,
    PAPER_THEMES,
    applyAppearance,
    readAppearanceCache,
    type Appearance,
    type PaperTheme,
    type ThemeMode,
} from "@/components/paper-theme";

/**
 * 【2026-11-16 空空】**主页右上角的明暗开关。**
 *
 * ## 交互（按他的原话实现）
 *
 * | 动作 | 结果 |
 * |---|---|
 * | **短按** | 浅色 ⇄ 深色 循环切换 |
 * | **长按 0.5 秒** | 弹出对话框：四种纸色 + 明暗选择 |
 * | 对话框里点任何一项 | **立即生效并保存**，没有"保存"按钮 |
 *
 * ## 三个容易踩的坑，这里都躲开
 *
 * ① **长按后不能再触发短按。** 手指抬起时会同时产生"长按成功"和"点击"两个信号，
 *    不做标记的话：长按弹窗 → 松手 → 顺手又切了明暗，等于白弹。
 *    解法：`longPressedRef`，在 `pointerdown` 时清零，只有它为 false 才执行短按。
 *
 * ② **移动端长按会弹系统菜单**（"拷贝/全选"那一套），盖住我们的对话框。
 *    解法三件套：`select-none` + `onContextMenu` 拦截 + `-webkit-touch-callout: none`。
 *
 * ③ **手指一滑就该取消长按。** 否则在列表上滑屏时蹭到这个按钮，就会莫名弹窗。
 *    解法：`pointermove` 超过 10px 就清掉计时器。
 *
 * ## 为什么不用 `next-themes`
 *
 * 我们的主题有两个维度（明暗 + 纸色），且要存服务端配置。引一个库还得改造它，
 * 不如 80 行写清楚 —— 出问题时一眼能看懂在干什么。
 */

/** 长按判定时长。500ms 是移动端的通行值，短了容易误触，长了觉得没反应。 */
const LONG_PRESS_MS = 500;
/** 手指/鼠标移动超过这个距离，就认为"他不是在长按，是在滑屏"。 */
const MOVE_TOLERANCE = 10;

export function ThemeToggle({ className = "" }: { className?: string }) {
    const [open, setOpen] = useState(false);
    const [mode, setMode] = useState<ThemeMode>("light");
    const [paper, setPaper] = useState<PaperTheme>("ivory");
    /** 背景效果（树影 / 纸纹 / 星点 / 弯月）。默认关 —— 见 `paper-theme.tsx` 的说明。 */
    const [effects, setEffects] = useState(false);
    /**
     * 八根滑条的档位索引（每根 0..4），按模式分成两套：
     *   浅色 → treeScale / treeOpacity / treeSpeed / grain
     *   深色 → starScale / starBright / starSpeed / moon
     * 两套都存着，切回另一种模式时还是原来的值。
     */
    const [fx, setFx] = useState({
        treeScale: 2,
        treeOpacity: 2,
        treeSpeed: 2,
        grain: 2,
        treeCast: 1,
        starScale: 0,
        starBright: 2,
        starSpeed: 4,
        moon: 0,
    });
    /** 滑块是连续拖动的，保存要防抖，否则一次拖动会发十几个请求 */
    const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [mounted, setMounted] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const longPressedRef = useRef(false);
    const startRef = useRef({ x: 0, y: 0 });

    /**
     * 初始状态从 DOM 读 —— 因为首屏内联脚本已经把 class / data-paper 贴上了，
     * 从 DOM 读才能和"用户眼前实际看到的"一致。
     *
     * 用 `mounted` 挡一次：服务端不知道用户选了什么，直接渲染会 hydration 不匹配。
     *
     * ## 为什么这里要压掉 `set-state-in-effect`
     *
     * 那条规则针对的是"能用 props/state 算出来却放进 effect 再 setState"。
     * 这里**没有别的来源**：主题存在 `<html class="dark">` 和 `data-paper` 上，
     * 而且首屏是由 HTML 里的内联脚本贴的，React 完全不知道。
     *
     * 换成 `useState` 惰性初始化会更好看，但服务端渲染只能给 `light`，
     * 客户端拿到真实值 ⇒ 图标 hydration 不匹配。这是 `next-themes` 等库
     * 同样绕不开的点，它们也走 mounted + effect 这条路。
     */
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 读的是插件写在 <html> 上的外部状态（首屏内联脚本贴的），无 state/props 可推
        setMode(document.documentElement.classList.contains("dark") ? "dark" : "light");
        setPaper((document.documentElement.dataset.paper as PaperTheme) || "ivory");
        setEffects(document.documentElement.dataset.bg === "on");

        /**
         * 【2026-11-19 修复】滑条初值改从 **localStorage 缓存**读，不再读 CSS 变量。
         *
         * 为什么：内联首屏脚本只贴 paper/mode/data-bg，效果类变量（树影/星星/月亮）
         * 要等 `PaperThemeApplier` 的 effect 才写，而 React **子先父后** ——
         * 本组件挂载时变量还没写，读到的全是 :root 默认值；`moon` 更是写死 0 档。
         * 后果：刷新后随便动一下（哪怕只是切一次深浅色），面板就把这套默认值
         * 当成"当前设置"组装提交 —— **保存过的月亮色被掰回皎白、调过的档位被打回默认**
         * （空空 2026-11-19 报的"月亮偶尔变皎白 / 保存没实效 / 跨终端不同"就是它）。
         *
         * 缓存是同步可读的、且由 `applyAppearance` 在每次应用时刷新 —— 里面就是
         * 上一次会话保存的真值。CSS 变量读数只作缓存缺失时的兜底。
         */
        const cached = readAppearanceCache();
        const clampMoon = (v: unknown) =>
            typeof v === "number" && v >= 0 && v <= MOON_COLORS.length - 1 ? Math.round(v) : 0;
        setFx({
            treeScale: nearest(TREE_SCALES, cached?.treeScale ?? 1),
            treeOpacity: nearest(TREE_OPACITIES, cached?.treeOpacity ?? 0.55),
            treeSpeed: nearest(TREE_SPEEDS, cached?.treeSpeed ?? 8),
            grain: nearest(GRAIN_OPACITIES, cached?.grainOpacity ?? 0.06),
            treeCast: nearest(TREE_CASTS, cached?.treeCast ?? 0.05),
            starScale: nearest(STAR_SCALES, cached?.starScale ?? 1),
            starBright: nearest(STAR_BRIGHTS, cached?.starBright ?? 1),
            starSpeed: nearest(STAR_SPEEDS, cached?.starSpeed ?? 20),
            moon: clampMoon(cached?.moonTint),
        });

        /**
         * 服务端同步完（可能带着另一台终端改过的值）⇒ 滑条跟进真值。
         * 不对齐的话：面板停在本地缓存的旧值，下次一动滑条就把旧值写回服务端
         * —— 跨终端"互相覆盖"的来源。
         */
        const onSynced = (e: Event) => {
            const a = (e as CustomEvent<Appearance>).detail;
            if (!a) return;
            setFx((prev) => ({
                treeScale: typeof a.treeScale === "number" ? nearest(TREE_SCALES, a.treeScale) : prev.treeScale,
                treeOpacity: typeof a.treeOpacity === "number" ? nearest(TREE_OPACITIES, a.treeOpacity) : prev.treeOpacity,
                treeSpeed: typeof a.treeSpeed === "number" ? nearest(TREE_SPEEDS, a.treeSpeed) : prev.treeSpeed,
                grain: typeof a.grainOpacity === "number" ? nearest(GRAIN_OPACITIES, a.grainOpacity) : prev.grain,
                treeCast: typeof a.treeCast === "number" ? nearest(TREE_CASTS, a.treeCast) : prev.treeCast,
                starScale: typeof a.starScale === "number" ? nearest(STAR_SCALES, a.starScale) : prev.starScale,
                starBright: typeof a.starBright === "number" ? nearest(STAR_BRIGHTS, a.starBright) : prev.starBright,
                starSpeed: typeof a.starSpeed === "number" ? nearest(STAR_SPEEDS, a.starSpeed) : prev.starSpeed,
                moon: typeof a.moonTint === "number" ? clampMoon(a.moonTint) : prev.moon,
            }));
        };
        window.addEventListener(APPEARANCE_SYNCED_EVENT, onSynced);
        setMounted(true);
        /* 挂载时读一次外部状态、挂一次监听 —— 不随列表/筛选变化 */
        return () => window.removeEventListener(APPEARANCE_SYNCED_EVENT, onSynced);
    }, []);

    /** 立即应用 + 存服务端。**先应用再存**：界面不等网络，失败也只是没存上。 */
    const applyAndSave = useCallback(
        (next: Appearance, debounce = false) => {
            const merged: Appearance = {
                paper: next.paper ?? paper,
                mode: next.mode ?? mode,
                /* 注意用 `??` 而不是 `||`：`false` 是合法值（关掉效果），不能被当成空 */
                effects: next.effects ?? effects,
                treeScale: next.treeScale ?? TREE_SCALES[fx.treeScale],
                treeOpacity: next.treeOpacity ?? TREE_OPACITIES[fx.treeOpacity],
                treeSpeed: next.treeSpeed ?? TREE_SPEEDS[fx.treeSpeed],
                grainOpacity: next.grainOpacity ?? GRAIN_OPACITIES[fx.grain],
                treeCast: next.treeCast ?? TREE_CASTS[fx.treeCast],
                starScale: next.starScale ?? STAR_SCALES[fx.starScale],
                starBright: next.starBright ?? STAR_BRIGHTS[fx.starBright],
                starSpeed: next.starSpeed ?? STAR_SPEEDS[fx.starSpeed],
                moonTint: next.moonTint ?? fx.moon,
            };
            setPaper(merged.paper as PaperTheme);
            setMode(merged.mode as ThemeMode);
            setEffects(!!merged.effects);
            /* **先应用**：拖动滑块时界面要跟手，不能等网络 */
            applyAppearance(merged);

            const send = () => {
                setSaving(true);
                setError(null);
                /**
                 * 【2026-11-19 修复】POST **merged**（完整外观），不再只发 `next`（改动的那一项）。
                 * 为什么：服务端虽是浅合并、部分字段不会冲掉别的，但"只发改动项"意味着
                 * 服务端永远不知道面板眼里**其余项的当前值** —— 一旦本地状态与服务端有出入
                 * （另一台终端改过、或历史版本写坏过），出入就永远留在那里，
                 * 两台终端各存各的 ⇒ 跨终端"背景效果不一样"。发完整值，保存即对齐。
                 */
                apiClient
                    .post("/api/settings", { appearance: merged })
                    .catch(() => {
                        /**
                         * 失败只说一句，不回滚界面 —— 回滚会让"点下去又弹回来"，更让人困惑。
                         * 下次刷新会回到服务端存的旧值，那时候才发现没存上。
                         */
                        setError("保存失败，换个网络再选一次");
                    })
                    .finally(() => setSaving(false));
            };

            if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
            /* 滑块连续拖动：停下 450ms 再存，否则一次拖动会打十几次接口 */
            if (debounce) saveTimerRef.current = setTimeout(send, 450);
            else send();
        },
        [paper, mode, effects, fx]
    );

    /**
     * 卸载时清掉待发的计时器。
     *
     * 不补发：正常情况下关掉弹窗**不会卸载**这个组件（Dialog 只是隐藏），
     * 450ms 后照常发出。真正卸载 = 离开页面，那时补发也多半会被浏览器中断，
     * 而视觉上已经应用过了，下次打开会以服务端值为准 —— 不会造成"看着变了其实没变"的困惑。
     */
    useEffect(() => {
        return () => {
            if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        };
    }, []);

    /** 短按：浅色 ⇄ 深色 */
    const toggleMode = useCallback(() => {
        applyAndSave({ mode: mode === "dark" ? "light" : "dark" });
    }, [mode, applyAndSave]);

    /**
     * 选纸色。
     *
     * **深色模式下点纸色 ⇒ 顺手切回浅色。**
     * 他说"深色下这四种颜色选中了也无效"——机制上确实无效（CSS 被 `.dark` 压住）。
     * 但"点了没反应"会被当成坏了，所以这里让它既选色、也回到浅色去看效果。
     */
    const pickPaper = useCallback(
        (p: PaperTheme) => {
            applyAndSave({ paper: p, mode: "light" });
        },
        [applyAndSave]
    );

    const clearTimer = () => {
        if (timerRef.current) {
            clearTimeout(timerRef.current);
            timerRef.current = null;
        }
    };

    const onPointerDown = (e: React.PointerEvent) => {
        longPressedRef.current = false;
        startRef.current = { x: e.clientX, y: e.clientY };
        clearTimer();
        timerRef.current = setTimeout(() => {
            longPressedRef.current = true;
            setOpen(true);
            /* 部分安卓机会在长按末尾补一个震动，这里主动给一点反馈，让人知道"成了" */
            if (typeof navigator !== "undefined" && "vibrate" in navigator) {
                try {
                    navigator.vibrate(12);
                } catch {
                    /* 不支持就算了 */
                }
            }
        }, LONG_PRESS_MS);
    };

    const onPointerUp = () => {
        clearTimer();
        if (!longPressedRef.current) toggleMode();
    };

    const onPointerMove = (e: React.PointerEvent) => {
        const dx = e.clientX - startRef.current.x;
        const dy = e.clientY - startRef.current.y;
        if (Math.abs(dx) > MOVE_TOLERANCE || Math.abs(dy) > MOVE_TOLERANCE) clearTimer();
    };

    useEffect(() => clearTimer, []);

    const isDark = mode === "dark";

    return (
        <>
            <button
                type="button"
                aria-label={isDark ? "当前深色，点击切换浅色；长按选择颜色" : "当前浅色，点击切换深色；长按选择颜色"}
                title={isDark ? "点击切浅色 · 长按选颜色" : "点击切深色 · 长按选颜色"}
                onPointerDown={onPointerDown}
                onPointerUp={onPointerUp}
                onPointerLeave={clearTimer}
                onPointerCancel={clearTimer}
                onPointerMove={onPointerMove}
                /* 移动端长按会弹系统菜单，盖住我们的对话框 */
                onContextMenu={(e) => e.preventDefault()}
                className={
                    "flex h-9 w-9 shrink-0 select-none items-center justify-center rounded-full border bg-card " +
                    "transition-colors hover:bg-accent active:scale-95 " +
                    className
                }
                style={{ WebkitTouchCallout: "none", touchAction: "manipulation" }}
            >
                {/* 未挂载时先画太阳（默认浅色），避免 hydration 前后图标打架 */}
                {mounted && isDark ? (
                    /* "银色月亮"：不带黄，偏冷白，在深底上像金属反光 */
                    <Moon className="h-4 w-4" style={{ color: "oklch(0.84 0.012 250)" }} />
                ) : (
                    <Sun className="h-4 w-4 text-amber-500" />
                )}
            </button>

            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent className="max-h-[85vh] max-w-sm overflow-y-auto" aria-describedby={undefined}>
                    <DialogHeader>
                        <DialogTitle>界面主题</DialogTitle>
                    </DialogHeader>

                    {/* —— 纸色（四种）—— */}
                    <div className="space-y-3">
                        <div className="flex items-baseline justify-between">
                            <span className="text-sm font-medium">浅色纸面</span>
                            {isDark && (
                                <span className="text-xs text-muted-foreground">深色下不生效</span>
                            )}
                        </div>

                        <div className="grid grid-cols-4 gap-2">
                            {PAPER_THEMES.map((t) => {
                                const selected = !isDark && paper === t.id;
                                return (
                                    <button
                                        key={t.id}
                                        type="button"
                                        onClick={() => pickPaper(t.id)}
                                        className="group flex flex-col items-center gap-1.5"
                                        aria-pressed={selected}
                                    >
                                        <span
                                            className={
                                                "relative flex h-11 w-11 items-center justify-center rounded-full border-2 transition-all " +
                                                (selected
                                                    ? "border-primary ring-2 ring-primary/25"
                                                    : "border-border group-hover:border-muted-foreground/50")
                                            }
                                            style={{ background: t.swatch }}
                                        >
                                            {selected && (
                                                /* 浅底色上白勾看不见，所以用深色勾 + 白描边 */
                                                <Check
                                                    className="h-4 w-4"
                                                    strokeWidth={3}
                                                    style={{ color: "oklch(0.35 0.02 85)" }}
                                                />
                                            )}
                                        </span>
                                        <span
                                            className={
                                                "text-xs " +
                                                (selected ? "font-medium text-foreground" : "text-muted-foreground")
                                            }
                                        >
                                            {t.zh}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* —— 明暗 —— */}
                    <div className="space-y-2 border-t pt-3">
                        <span className="text-sm font-medium">明暗</span>
                        <div className="grid grid-cols-2 gap-2">
                            <button
                                type="button"
                                onClick={() => applyAndSave({ mode: "light" })}
                                className={
                                    "flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors " +
                                    (!isDark ? "border-primary bg-accent font-medium" : "hover:bg-accent/50")
                                }
                                aria-pressed={!isDark}
                            >
                                <Sun className="h-4 w-4 text-amber-500" />
                                浅色
                            </button>
                            <button
                                type="button"
                                onClick={() => applyAndSave({ mode: "dark" })}
                                className={
                                    "flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors " +
                                    (isDark ? "border-primary bg-accent font-medium" : "hover:bg-accent/50")
                                }
                                aria-pressed={isDark}
                            >
                                <Moon className="h-4 w-4" style={{ color: "oklch(0.72 0.012 250)" }} />
                                深色
                            </button>
                        </div>
                    </div>

                    {/* —— 背景效果 —— */}
                    <div className="flex items-start justify-between gap-3 border-t pt-3">
                        <div className="space-y-0.5">
                            <span className="text-sm font-medium">背景效果</span>
                            <p className="text-xs leading-relaxed text-muted-foreground">
                                浅色是树影与纸纹，深色是极淡的星点。都很慢，几乎看不出在动。
                            </p>
                        </div>
                        <Switch
                            checked={effects}
                            onCheckedChange={(v) => applyAndSave({ effects: v })}
                            aria-label="背景效果开关"
                            className="mt-0.5 shrink-0"
                        />
                    </div>

                    {/*
                     * 四根滑条，**只显示当前模式那一套**：
                     * 浅色下星星无效、深色下树影无效，八根一起摆只会让面板又长又分不清。
                     * 两套参数都存着，切回来还在。
                     */}
                    {effects && (
                        <div className="space-y-3 rounded-lg bg-muted/50 px-3 py-2.5">
                            {!isDark ? (
                                <>
                                    <SliderRow
                                        label="树影大小"
                                        valueText={`${TREE_SCALES[fx.treeScale]}×`}
                                        value={fx.treeScale}
                                        max={TREE_SCALES.length - 1}
                                        left="小"
                                        right="大"
                                        onChange={(i) => {
                                            setFx((p) => ({ ...p, treeScale: i }));
                                            applyAndSave({ treeScale: TREE_SCALES[i] }, true);
                                        }}
                                    />
                                    <SliderRow
                                        label="树影浓淡"
                                        valueText={`${Math.round(TREE_OPACITIES[fx.treeOpacity] * 100)}%`}
                                        value={fx.treeOpacity}
                                        max={TREE_OPACITIES.length - 1}
                                        left="淡"
                                        right="浓"
                                        onChange={(i) => {
                                            setFx((p) => ({ ...p, treeOpacity: i }));
                                            applyAndSave({ treeOpacity: TREE_OPACITIES[i] }, true);
                                        }}
                                    />
                                    <SliderRow
                                        label="树影压卡片"
                                        valueText={`${Math.round(TREE_CASTS[fx.treeCast] * 100)}%`}
                                        value={fx.treeCast}
                                        max={TREE_CASTS.length - 1}
                                        left="不压"
                                        right="浓"
                                        onChange={(i) => {
                                            setFx((p) => ({ ...p, treeCast: i }));
                                            applyAndSave({ treeCast: TREE_CASTS[i] }, true);
                                        }}
                                    />
                                    <SliderRow
                                        label="摆动快慢"
                                        valueText={`${TREE_SPEEDS[fx.treeSpeed]} 秒`}
                                        value={fx.treeSpeed}
                                        max={TREE_SPEEDS.length - 1}
                                        left="快"
                                        right="慢"
                                        onChange={(i) => {
                                            setFx((p) => ({ ...p, treeSpeed: i }));
                                            applyAndSave({ treeSpeed: TREE_SPEEDS[i] }, true);
                                        }}
                                    />
                                    <SliderRow
                                        label="纸纹深浅"
                                        valueText={`${Math.round(GRAIN_OPACITIES[fx.grain] * 100)}%`}
                                        value={fx.grain}
                                        max={GRAIN_OPACITIES.length - 1}
                                        left="浅"
                                        right="深"
                                        onChange={(i) => {
                                            setFx((p) => ({ ...p, grain: i }));
                                            applyAndSave({ grainOpacity: GRAIN_OPACITIES[i] }, true);
                                        }}
                                    />
                                </>
                            ) : (
                                <>
                                    <SliderRow
                                        label="星星大小"
                                        valueText={`${STAR_SCALES[fx.starScale]}×`}
                                        value={fx.starScale}
                                        max={STAR_SCALES.length - 1}
                                        left="小"
                                        right="大"
                                        onChange={(i) => {
                                            setFx((p) => ({ ...p, starScale: i }));
                                            applyAndSave({ starScale: STAR_SCALES[i] }, true);
                                        }}
                                    />
                                    <SliderRow
                                        label="星光亮度"
                                        valueText={`${STAR_BRIGHTS[fx.starBright]}×`}
                                        value={fx.starBright}
                                        max={STAR_BRIGHTS.length - 1}
                                        left="暗"
                                        right="亮"
                                        onChange={(i) => {
                                            setFx((p) => ({ ...p, starBright: i }));
                                            applyAndSave({ starBright: STAR_BRIGHTS[i] }, true);
                                        }}
                                    />
                                    <SliderRow
                                        label="呼吸快慢"
                                        valueText={`${STAR_SPEEDS[fx.starSpeed]} 秒`}
                                        value={fx.starSpeed}
                                        max={STAR_SPEEDS.length - 1}
                                        left="快"
                                        right="慢"
                                        onChange={(i) => {
                                            setFx((p) => ({ ...p, starSpeed: i }));
                                            applyAndSave({ starSpeed: STAR_SPEEDS[i] }, true);
                                        }}
                                    />
                                    <SliderRow
                                        label="月亮颜色"
                                        valueText={MOON_COLORS[fx.moon].zh}
                                        value={fx.moon}
                                        max={MOON_COLORS.length - 1}
                                        left="白"
                                        right="红"
                                        onChange={(i) => {
                                            setFx((p) => ({ ...p, moon: i }));
                                            applyAndSave({ moonTint: i }, true);
                                        }}
                                    />
                                </>
                            )}
                        </div>
                    )}

                    {/* 保存失败才出现，平时不占位 */}
                    {(saving || error) && (
                        <p className={"text-xs " + (error ? "text-red-600 dark:text-red-400" : "text-muted-foreground")}>
                            {error || "保存中…"}
                        </p>
                    )}
                </DialogContent>
            </Dialog>
        </>
    );
}

/** 找最接近的档位索引（CSS 变量是连续值，要落回五档之一） */
function nearest(values: readonly number[], v: number) {
    let best = 0;
    let diff = Infinity;
    values.forEach((x, i) => {
        const d = Math.abs(x - v);
        if (d < diff) {
            diff = d;
            best = i;
        }
    });
    return best;
}

/**
 * 一行滑条。
 *
 * 「快/慢」「小/大」这些字**放在滑条两端**，不另起一行 ——
 * 单独一行占地方，而且和滑条离得远，看不出谁修饰谁。
 */
function SliderRow({
    label,
    valueText,
    value,
    max,
    left,
    right,
    onChange,
}: {
    label: string;
    valueText: string;
    value: number;
    max: number;
    left: string;
    right: string;
    onChange: (i: number) => void;
}) {
    return (
        <div className="space-y-1">
            <div className="flex items-center justify-between">
                <span className="text-xs font-medium">{label}</span>
                <span className="text-xs tabular-nums text-muted-foreground">{valueText}</span>
            </div>
            <div className="flex items-center gap-2">
                <span className="shrink-0 text-xs text-subtle-foreground">{left}</span>
                <input
                    type="range"
                    min={0}
                    max={max}
                    step={1}
                    value={value}
                    onChange={(e) => onChange(Number(e.target.value))}
                    className="h-1 flex-1 cursor-pointer"
                    style={{ accentColor: "var(--primary)" }}
                    aria-label={label}
                />
                <span className="shrink-0 text-xs text-subtle-foreground">{right}</span>
            </div>
        </div>
    );
}
