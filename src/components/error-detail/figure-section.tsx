"use client";

import { useMemo, useState } from "react";
import { ImageIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { figurePrintEnabled } from "@/lib/crop-regions";
import {
    figureSourceBadge,
    isValidFigureImageDataUrl,
    resolveFigureKind,
    type FigureItemFields,
} from "@/lib/figure";
import { useFigureImages } from "@/components/print/use-print-images";
import { FigureDialog } from "@/components/error-detail/figure-dialog";

interface FigureSectionProps {
    item: FigureItemFields;
    language: string;
    onUpdated: (patch: Partial<Pick<FigureItemFields, "figureImage" | "figureImageSource" | "figureAlign" | "printFigure">>) => void;
}

/**
 * 【2027-01-02 题图整理】题目板块（识别文字下方）的「题图」入口行：
 * 左侧缩略图（整理图优先，否则橙框现裁）+ 来源徽标 + 打印状态 + 「查看 / 整理」按钮。
 * 没有整理图也没有橙框坐标时不显示（这道题本来就没有配图）。
 */
export function FigureSection({ item, language, onUpdated }: FigureSectionProps) {
    const zh = language === "zh";
    const L = (a: string, b: string) => (zh ? a : b);
    const [open, setOpen] = useState(false);

    const kind = resolveFigureKind(item);
    const hasField = isValidFigureImageDataUrl(item.figureImage);
    const previewItem = useMemo(
        () => ({
            originalImageUrl: item.originalImageUrl ?? "",
            cropRegions: item.cropRegions ?? null,
            figureImage: item.figureImage ?? null,
            printFigure: true,
        }),
        [item.originalImageUrl, item.cropRegions, item.figureImage],
    );
    // 预览不受 printFigure 影响（那只是打印开关）
    const images = useFigureImages(previewItem, { ignorePrintToggle: true });

    if (kind === "none" || (!hasField && !item.originalImageUrl)) return null;

    const badge = figureSourceBadge(item.figureImageSource, hasField, language);
    const printOn = figurePrintEnabled(item.printFigure);

    return (
        <div data-testid="figure-entry" className="flex flex-wrap items-center gap-3 rounded-xl border bg-muted/20 p-2.5">
            <div className="flex h-16 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-white">
                {images[0] ? (
                    /* eslint-disable-next-line @next/next/no-img-element -- dataURL 缩略预览用原生 img */
                    <img src={images[0]} alt={L("题图缩略图", "Figure thumbnail")} className="max-h-full max-w-full object-contain" />
                ) : (
                    <ImageIcon className="h-5 w-5 text-muted-foreground/60" aria-hidden="true" />
                )}
            </div>
            <div className="min-w-0 flex-1 space-y-0.5">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    {L("题图", "Figure")}
                    <span data-testid="figure-entry-badge" className="rounded-full border border-brand/50 bg-brand/10 px-2 py-0.5 text-[11px] font-normal text-brand">
                        {badge}
                    </span>
                    {images.length > 1 && !hasField && (
                        <span className="text-[11px] font-normal text-muted-foreground">{L(`${images.length} 张`, `${images.length} images`)}</span>
                    )}
                </p>
                <p className="text-xs text-muted-foreground">
                    {printOn
                        ? L("打印时会印上这道题的题图", "Printed on paper")
                        : L("已设为不打印题图（网页仍显示）", "Not printed on paper (still shown on web)")}
                </p>
            </div>
            <Button type="button" size="sm" variant="outline" className="h-8 shrink-0 gap-1.5 rounded-lg text-xs" onClick={() => setOpen(true)}>
                <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
                {L("查看 / 整理", "View / edit")}
            </Button>
            <FigureDialog item={item} open={open} language={language} onOpenChange={setOpen} onUpdated={onUpdated} />
        </div>
    );
}
