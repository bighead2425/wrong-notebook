"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { Brush, Eraser, Loader2, Redo2, Square, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { canvasToFigureDataUrl } from "@/lib/figure-client";
import { cn } from "@/lib/utils";

interface FigureEraserDialogProps {
    open: boolean;
    /** 当前有效题图（单张） */
    imageSrc: string | null;
    language: string;
    busy?: boolean;
    onClose: () => void;
    /** 保存擦除后的 PNG data URL（父组件负责写库并关闭） */
    onSave: (dataUrl: string) => Promise<void> | void;
}

interface Point {
    x: number;
    y: number;
}

type Stroke =
    | { tool: "brush"; points: Point[] }
    | { tool: "rect"; x: number; y: number; w: number; h: number };

/**
 * 【2027-01-02 题图整理】轻量橡皮擦：白漆笔刷/矩形，撤销，清空，保存。
 * 复用既有裁剪器擦除的思路（白漆覆盖 + 笔画重放撤销），但只做擦图这一件事，不搬 2.7k 行的大组件。
 */
export function FigureEraserDialog(props: FigureEraserDialogProps) {
    if (!props.open || !props.imageSrc) return null;
    // 换图即重挂载：笔画、加载状态全部干净复位（不在 effect 里同步 setState）
    return <FigureEraserEditor key={props.imageSrc} {...props} />;
}

function FigureEraserEditor({ imageSrc, language, busy = false, onClose, onSave }: FigureEraserDialogProps) {
    const zh = language === "zh";
    const L = (a: string, b: string) => (zh ? a : b);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const baseImageRef = useRef<HTMLImageElement | null>(null);
    const strokesRef = useRef<Stroke[]>([]);
    const pendingRef = useRef<Stroke | null>(null);
    const dragStartRef = useRef<Point | null>(null);
    const [tool, setTool] = useState<"brush" | "rect">("brush");
    const [loaded, setLoaded] = useState(false);
    const [strokeCount, setStrokeCount] = useState(0);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const redraw = useCallback((pending: Stroke | null = null) => {
        const canvas = canvasRef.current;
        const base = baseImageRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        if (base) ctx.drawImage(base, 0, 0, canvas.width, canvas.height);

        const brushWidth = Math.max(8, Math.round(canvas.width * 0.012));
        const drawStroke = (stroke: Stroke) => {
            ctx.fillStyle = "#ffffff";
            ctx.strokeStyle = "#ffffff";
            if (stroke.tool === "brush") {
                if (stroke.points.length === 0) return;
                ctx.lineWidth = brushWidth;
                ctx.lineCap = "round";
                ctx.lineJoin = "round";
                ctx.beginPath();
                const first = stroke.points[0];
                ctx.moveTo(first.x, first.y);
                if (stroke.points.length === 1) {
                    ctx.lineTo(first.x + 0.01, first.y + 0.01);
                } else {
                    for (let i = 1; i < stroke.points.length; i++) ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
                }
                ctx.stroke();
            } else {
                ctx.fillRect(stroke.x, stroke.y, stroke.w, stroke.h);
            }
        };
        for (const stroke of strokesRef.current) drawStroke(stroke);
        if (pending) {
            if (pending.tool === "rect") {
                ctx.fillStyle = "rgba(255,255,255,0.65)";
                ctx.fillRect(pending.x, pending.y, pending.w, pending.h);
                ctx.save();
                ctx.strokeStyle = "#64748b";
                ctx.lineWidth = 1.5;
                ctx.setLineDash([6, 4]);
                ctx.strokeRect(pending.x, pending.y, pending.w, pending.h);
                ctx.restore();
            } else {
                drawStroke(pending);
            }
        }
    }, []);

    useEffect(() => {
        if (!imageSrc) return;
        let cancelled = false;
        const img = new Image();
        img.onload = () => {
            if (cancelled) return;
            baseImageRef.current = img;
            const canvas = canvasRef.current;
            if (canvas) {
                canvas.width = Math.max(1, img.naturalWidth || 1);
                canvas.height = Math.max(1, img.naturalHeight || 1);
                redraw();
            }
            setLoaded(true);
        };
        img.onerror = () => {
            if (!cancelled) setError(zh ? "图片加载失败" : "Failed to load image");
        };
        img.src = imageSrc;
        return () => {
            cancelled = true;
            img.onload = null;
            img.onerror = null;
        };
    }, [imageSrc, redraw, zh]);

    const getPoint = (event: ReactPointerEvent<HTMLCanvasElement>): Point | null => {
        const canvas = canvasRef.current;
        if (!canvas) return null;
        const rect = canvas.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;
        const x = ((event.clientX - rect.left) / rect.width) * canvas.width;
        const y = ((event.clientY - rect.top) / rect.height) * canvas.height;
        return { x: Math.min(canvas.width, Math.max(0, x)), y: Math.min(canvas.height, Math.max(0, y)) };
    };

    const handlePointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
        if (!loaded || saving || busy) return;
        const pt = getPoint(event);
        if (!pt) return;
        event.preventDefault();
        try {
            event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
            // ignore
        }
        if (tool === "brush") {
            pendingRef.current = { tool: "brush", points: [pt] };
        } else {
            dragStartRef.current = pt;
            pendingRef.current = { tool: "rect", x: pt.x, y: pt.y, w: 0, h: 0 };
        }
        redraw(pendingRef.current);
    };

    const handlePointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
        const pending = pendingRef.current;
        if (!pending) return;
        const pt = getPoint(event);
        if (!pt) return;
        event.preventDefault();
        if (pending.tool === "brush") {
            pending.points.push(pt);
        } else {
            const start = dragStartRef.current;
            if (start) {
                pending.x = Math.min(start.x, pt.x);
                pending.y = Math.min(start.y, pt.y);
                pending.w = Math.abs(pt.x - start.x);
                pending.h = Math.abs(pt.y - start.y);
            }
        }
        redraw(pending);
    };

    const finishStroke = (event: ReactPointerEvent<HTMLCanvasElement>) => {
        const pending = pendingRef.current;
        pendingRef.current = null;
        dragStartRef.current = null;
        try {
            event.currentTarget.releasePointerCapture(event.pointerId);
        } catch {
            // ignore
        }
        if (!pending) return;
        // 矩形太小当误触忽略
        if (pending.tool === "rect" && (pending.w < 2 || pending.h < 2)) {
            redraw();
            return;
        }
        strokesRef.current = [...strokesRef.current, pending];
        setStrokeCount(strokesRef.current.length);
        redraw();
    };

    const undo = () => {
        if (strokesRef.current.length === 0 || saving) return;
        strokesRef.current = strokesRef.current.slice(0, -1);
        setStrokeCount(strokesRef.current.length);
        redraw();
    };

    const clearAll = () => {
        if (strokesRef.current.length === 0 || saving) return;
        strokesRef.current = [];
        setStrokeCount(0);
        redraw();
    };

    const handleSave = async () => {
        const canvas = canvasRef.current;
        if (!canvas || saving || busy) return;
        setSaving(true);
        setError(null);
        try {
            // 导出前把未提交的笔画清掉（正常松手就提交了；防御性）
            pendingRef.current = null;
            redraw();
            const url = canvasToFigureDataUrl(canvas);
            await onSave(url);
        } catch (err) {
            setError(err instanceof Error ? err.message : L("保存失败，请重试", "Save failed, please try again"));
        } finally {
            setSaving(false);
        }
    };

    const active = saving || busy;

    return (
        <Dialog
            open
            onOpenChange={(next) => {
                if (!next && !active) onClose();
            }}
        >
            <DialogContent
                data-testid="figure-eraser-dialog"
                className="max-h-[94vh] w-full space-y-3 overflow-y-auto sm:max-w-3xl"
                onEscapeKeyDown={(event) => {
                    if (active) event.preventDefault();
                }}
                onPointerDownOutside={(event) => {
                    if (active) event.preventDefault();
                }}
            >
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2 text-base font-semibold">
                        <Eraser className="h-4 w-4 text-brand" aria-hidden="true" />
                        {L("橡皮擦 · 擦掉手写/杂线", "Eraser · wipe handwriting")}
                    </DialogTitle>
                </DialogHeader>
                <p className="text-xs text-muted-foreground">
                    {L(
                        "在图上涂抹白色覆盖多余痕迹；保存后替换当前题图（来源记为「手动擦除整理」），原图与橙框坐标不动。",
                        "Paint white over unwanted marks; saving replaces the current figure (source: manually erased). The original photo and crop boxes stay untouched.",
                    )}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                    <Button
                        type="button"
                        size="sm"
                        variant={tool === "brush" ? "default" : "outline"}
                        className="h-8 gap-1 text-xs"
                        onClick={() => setTool("brush")}
                        disabled={active}
                    >
                        <Brush className="h-3.5 w-3.5" />
                        {L("笔刷", "Brush")}
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        variant={tool === "rect" ? "default" : "outline"}
                        className="h-8 gap-1 text-xs"
                        onClick={() => setTool("rect")}
                        disabled={active}
                    >
                        <Square className="h-3.5 w-3.5" />
                        {L("矩形", "Rectangle")}
                    </Button>
                    <Button type="button" size="sm" variant="outline" className="h-8 gap-1 text-xs" onClick={undo} disabled={active || strokeCount === 0}>
                        <Redo2 className="h-3.5 w-3.5 -scale-x-100" />
                        {L("撤销", "Undo")}
                    </Button>
                    <Button type="button" size="sm" variant="outline" className="h-8 gap-1 text-xs" onClick={clearAll} disabled={active || strokeCount === 0}>
                        <Trash2 className="h-3.5 w-3.5" />
                        {L("清空", "Clear")}
                    </Button>
                </div>
                <div className="flex min-h-0 flex-1 items-center justify-center rounded-xl border bg-white p-2">
                    <canvas
                        ref={canvasRef}
                        data-testid="figure-eraser-canvas"
                        onPointerDown={handlePointerDown}
                        onPointerMove={handlePointerMove}
                        onPointerUp={finishStroke}
                        onPointerCancel={finishStroke}
                        className={cn("max-h-[58vh] max-w-full rounded", loaded ? "cursor-crosshair" : "opacity-0")}
                        style={{ touchAction: "none", objectFit: "contain" }}
                    />
                </div>
                {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
                <div className="flex flex-wrap items-center justify-end gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={active}>
                        {L("取消", "Cancel")}
                    </Button>
                    <Button type="button" size="sm" onClick={() => { void handleSave(); }} disabled={active || !loaded}>
                        {saving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                        {L("保存擦除结果", "Save erasure")}
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}
