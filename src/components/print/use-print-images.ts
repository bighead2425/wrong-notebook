'use client';

/**
 * 从**原图 + 框坐标**派生出纸面要用的图（P7「存坐标、不烧像素」的落地侧）。
 *
 * 派两种：
 *   ① **题图**（橙框 `figure` 圈出来的那块）—— 挂在 T1 反面题干**下方、靠左**
 *      （P5，2026-09-24 定：文字题干 + 题图 = 真题）；
 *   ② **净版**（原图 − 蓝框 − 橙框，涂白）—— 见下方"净版到底用在哪"。
 *
 * ── 净版到底用在哪（2026-09-26 核实设计后写清，免得后人以为漏接了）──────
 * T1 深挖纸的**反面并不印净版图**：P5 反面版面明写「文字题干（OCR）+ 题图」，
 * 且**"⛔ 不再放原图"**。所以别看到"净版没挂到 T1"就以为代码漏了 —— 那是设计如此。
 *
 * 净版真正的用处有两个，都不在 T1 纸面上：
 *   ① **OCR 的输入**（《看流程图…比对结论》§C）：先在整图上按坐标涂好白，
 *      再对净版做一次 OCR —— 手写不混进识别结果，比"先拼区域再识别"少一类 bug；
 *   ② 将来真需要"印一张没有手写的原图"的纸型（T0 等）时有现成的图可用。
 *
 * ⚠️ 为什么"要不要算"用 useMemo 在渲染期派生、effect 里只做异步：
 *    在 effect 体内同步 setState 会触发级联渲染（React 官方不建议），
 *    项目 lint 把它当 **error** 拦（见技能《陷阱 18》）。
 */

import { useEffect, useMemo, useState } from 'react';
import { ErrorItem } from '@/types/api';
import { parseCropRegions, planNetVersion, needsWipe, toPixelRects, figurePrintEnabled } from '@/lib/crop-regions';
import { beginImageWork } from '@/lib/print-image-readiness';

import { cropFigureDataUrls } from '@/lib/figure-client';
import { isValidFigureImageDataUrl } from '@/lib/figure';

export interface FigureImageItem {
    originalImageUrl?: string | null;
    cropRegions?: string | null;
    figureImage?: string | null;
    printFigure?: boolean | null;
}

type CropPrep = {
    raw: string | null;
    src: string;
};

/**
 * 【2027-01-02 题图整理】按优先级取题图：
 *  1) 字段 figureImage（合法的整理图）→ 直接用（单张）；
 *  2) 否则按橙框坐标从原图现裁（多张逐个返回，逻辑在 lib/figure-client.ts，与对话框共用）；
 *  3) 都没有 → []。
 * printFigure=false 只影响纸面（打印端默认 ignorePrintToggle=false）；详情页预览/对话框传 ignorePrintToggle:true。
 * 没有 cropRegions 或没有橙框 ⇒ 返回空数组（"大多数题本来就没有题图"的常态）。
 */
export function useFigureImages(
    item: FigureImageItem,
    options: { ignorePrintToggle?: boolean } = {},
): string[] {
    const raw = item.cropRegions ?? null;
    const src = item.originalImageUrl ?? '';
    const disabled = !options.ignorePrintToggle && !figurePrintEnabled(item.printFigure);
    const fieldImage = !disabled && isValidFigureImageDataUrl(item.figureImage) ? item.figureImage : null;

    const prep = useMemo<CropPrep | null>(() => {
        if (disabled || fieldImage) return null;
        const regions = parseCropRegions(raw);
        if (!regions) return null;
        const plan = planNetVersion(regions);
        if (plan.figures.length === 0) return null;
        return { raw, src };
    }, [raw, src, disabled, fieldImage]);

    const [drawn, setDrawn] = useState<{ prep: CropPrep; urls: string[] } | null>(null);

    useEffect(() => {
        if (!prep) return;
        let cancelled = false;
        /**
         * 报备"我在裁图"：让打印按钮等这张图出来再开打印对话框。
         * `done` 幂等，所以 then/finally 或清理时多调一次也不会多扣。
         */
        const done = beginImageWork();
        cropFigureDataUrls({ originalImageUrl: prep.src, cropRegions: prep.raw })
            .then((urls) => {
                if (!cancelled) setDrawn({ prep, urls });
            })
            .catch(() => {
                // 裁图失败按"没有题图"处理，不能卡住打印
            })
            .finally(done);
        return () => {
            cancelled = true;
            done();
        };
    }, [prep]);

    if (disabled) return [];
    if (fieldImage) return [fieldImage];
    if (!prep) return [];
    return drawn && drawn.prep === prep ? drawn.urls : [];
}

/**
 * 按框坐标，从原图派生**净版**：把蓝框（她的手写）与橙框（题图）涂白。
 *
 * 兜底口径（与 `planNetVersion` 一致）：
 *   · 没有 `cropRegions`、或一个框都没画 → 返回 **null**，
 *     表示"这道题没有净版"，调用方走自己的兜底（T1 是"翻回正面看题"那行小字）；
 *   · 有框但**没有蓝框也没有橙框**（她压根没作答、也没题图）→ 也返回 null：
 *     原图本身就是净版，再生成一张一模一样的图纯属浪费内存与一次 canvas 绘制。
 *
 * ⚠️ 涂白**不看优先级**：设计里写"重叠处归高优先级"，但"涂白"这个动作上
 *    蓝和橙**都要涂**，所以直接取并集即天然满足 —— 规则塌缩成一个循环
 *    （见 `lib/crop-regions.ts` 文件头 ②）。
 */
export function useNetVersionImage(item: ErrorItem): string | null {
    const raw = item.cropRegions ?? null;
    const src = item.originalImageUrl;

    const prep = useMemo(() => {
        const regions = parseCropRegions(raw);
        if (!regions) return null;
        const plan = planNetVersion(regions);
        // 不值得生成：没有可涂的地方
        if (!needsWipe(plan)) return null;
        return { regions, fills: plan.fills, src };
    }, [raw, src]);

    const [drawn, setDrawn] = useState<{ key: object; url: string } | null>(null);

    useEffect(() => {
        if (!prep) return;
        let cancelled = false;
        const img = new Image();
        // 原图是 dataURL（库里存的就是 base64），同源，不必设 crossOrigin
        img.onload = () => {
            if (cancelled) return;
            const natW = img.naturalWidth;
            const natH = img.naturalHeight;
            if (!natW || !natH) return;

            const canvas = document.createElement('canvas');
            canvas.width = natW;
            canvas.height = natH;
            const ctx = canvas.getContext('2d');
            if (!ctx) return;

            ctx.drawImage(img, 0, 0);

            // 框坐标是"基准图坐标系"的，按原图**自然像素**换算后填白
            const rects = toPixelRects(prep.fills, prep.regions.base, natW, natH);
            ctx.fillStyle = '#ffffff';
            for (const r of rects) {
                ctx.fillRect(
                    Math.max(0, Math.floor(r.x)),
                    Math.max(0, Math.floor(r.y)),
                    Math.ceil(r.w),
                    Math.ceil(r.h),
                );
            }

            if (!cancelled) setDrawn({ key: prep, url: canvas.toDataURL('image/jpeg', 0.92) });
        };
        img.src = prep.src;

        return () => {
            cancelled = true;
            img.onload = null;
        };
    }, [prep]);

    if (!prep) return null;
    return drawn && drawn.key === prep ? drawn.url : null;
}
