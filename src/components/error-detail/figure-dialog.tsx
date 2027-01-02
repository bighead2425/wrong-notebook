"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Eraser, Loader2, Sparkles, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { apiClient, ApiError } from "@/lib/api-client";
import { figurePrintEnabled } from "@/lib/crop-regions";
import {
    figureSourceBadge,
    isValidFigureImageDataUrl,
    normalizeFigureAlign,
    type FigureAlign,
    type FigureImageSource,
    type FigureItemFields,
} from "@/lib/figure";
import { fileToFigureDataUrl, resolveFigureInputForAi, svgToFigureDataUrl } from "@/lib/figure-client";
import { useFigureImages } from "@/components/print/use-print-images";
import { FigureEraserDialog } from "@/components/error-detail/figure-eraser-dialog";
import { cn } from "@/lib/utils";

interface FigureDialogProps {
    item: FigureItemFields;
    open: boolean;
    language: string;
    onOpenChange: (open: boolean) => void;
    /** 对话框写库成功后同步父级 item（figureImage/figureImageSource/figureAlign/printFigure） */
    onUpdated: (patch: Partial<Pick<FigureItemFields, "figureImage" | "figureImageSource" | "figureAlign" | "printFigure">>) => void;
}

type CleanStatus =
    | { state: "idle" | "generating" }
    | { state: "done"; svg?: string }
    | { state: "error"; message?: string };

type Patch = Partial<Pick<FigureItemFields, "figureImage" | "figureImageSource" | "figureAlign" | "printFigure">>;

const POLL_INTERVAL_MS = 2500;
const POLL_TIMEOUT_MS = 15000;
const MAX_POLL_ERRORS = 8;
const MAX_IDLE_POLLS = 2;
const START_TIMEOUT_MS = 30000;

function formatElapsed(seconds: number): string {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
}

/** 只有打开时才挂载内容（每次打开重新读任务状态；关闭时清理内部状态） */
export function FigureDialog(props: FigureDialogProps) {
    if (!props.open) return null;
    return <FigureDialogInner {...props} />;
}

function FigureDialogInner({ item, open, language, onOpenChange, onUpdated }: FigureDialogProps) {
    const zh = language === "zh";
    const L = (a: string, b: string) => (zh ? a : b);
    const cleanUrl = `/api/error-items/${item.id}/figure/clean`;
    const itemUrl = `/api/error-items/${item.id}`;

    const fieldImage = isValidFigureImageDataUrl(item.figureImage) ? item.figureImage : null;
    const hasField = Boolean(fieldImage);
    const printOn = figurePrintEnabled(item.printFigure);
    const align = normalizeFigureAlign(item.figureAlign);

    // 当前有效题图：字段整理图优先；否则按橙框现裁（可多张）
    const cropItem = useMemo(
        () => ({
            originalImageUrl: item.originalImageUrl ?? "",
            cropRegions: item.cropRegions ?? null,
            figureImage: null,
            printFigure: true,
        }),
        [item.originalImageUrl, item.cropRegions],
    );
    const crops = useFigureImages(cropItem, { ignorePrintToggle: true });
    const effectiveImages = fieldImage ? [fieldImage] : crops;
    const badge = figureSourceBadge(item.figureImageSource, hasField, language);

    const [notice, setNotice] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [cleanError, setCleanError] = useState<string | null>(null);
    const [cleaning, setCleaning] = useState(false);
    const [elapsed, setElapsed] = useState(0);
    const [busyKey, setBusyKey] = useState<string | null>(null);
    const [eraserSrc, setEraserSrc] = useState<string | null>(null);
    const fileInputRef = useRef<HTMLInputElement | null>(null);

    const pollErrorsRef = useRef(0);
    const idlePollsRef = useRef(0);
    const onUpdatedRef = useRef(onUpdated);
    useEffect(() => {
        onUpdatedRef.current = onUpdated;
    });

    const messageOf = (err: unknown, fallback: string): string => {
        if (err instanceof ApiError) {
            const data = err.data as { message?: unknown } | null;
            if (err.status === 408) return L("请求超时了，请稍后重试", "Request timed out, please try again");
            if (typeof data?.message === "string" && data.message) return data.message;
        }
        return fallback;
    };

    const patchItem = async (patch: Patch, key: string): Promise<boolean> => {
        setBusyKey(key);
        setActionError(null);
        try {
            await apiClient.put(itemUrl, patch);
            onUpdatedRef.current(patch);
            return true;
        } catch (err) {
            setActionError(messageOf(err, L("保存失败，请重试", "Failed to save, please try again")));
            return false;
        } finally {
            setBusyKey(null);
        }
    };

    /** AI 去手写完成：SVG → 白底 PNG → 存库 → 清掉任务记录（避免重开对话框又套用旧结果） */
    const applyCleanSvg = useRef<(svg: string) => Promise<void>>(async () => undefined);
    applyCleanSvg.current = async (svg: string) => {
        setCleaning(false);
        try {
            const png = await svgToFigureDataUrl(svg);
            if (!png) throw new Error("SVG_RENDER_FAILED");
            await apiClient.put(itemUrl, { figureImage: png, figureImageSource: "ai" satisfies FigureImageSource });
            onUpdatedRef.current({ figureImage: png, figureImageSource: "ai" });
            await apiClient.delete(cleanUrl).catch(() => undefined);
            setCleanError(null);
            setNotice(L("AI 去手写完成，已保存。如不满意可点「橡皮擦」微调、重新去手写或删除整理图。", "AI cleaning finished and saved. Use Eraser to refine, run it again, or delete the edited figure."));
        } catch (err) {
            // 渲染/保存失败：清掉任务，避免每次打开都重复应用坏结果
            await apiClient.delete(cleanUrl).catch(() => undefined);
            setCleanError(messageOf(err, L("AI 返回的配图无法保存，请重试", "Could not save the AI figure, please try again")));
        }
    };

    // 打开对话框时先问一次服务端：有进行中的任务就接上进度；已完成就直接应用
    useEffect(() => {
        const say = (a: string, b: string) => (zh ? a : b);
        let active = true;
        apiClient.get<CleanStatus>(cleanUrl, { timeout: POLL_TIMEOUT_MS })
            .then((res) => {
                if (!active) return;
                if (res.state === "generating") {
                    pollErrorsRef.current = 0;
                    idlePollsRef.current = 0;
                    setCleaning(true);
                } else if (res.state === "done" && res.svg) {
                    void applyCleanSvg.current(res.svg);
                } else if (res.state === "error") {
                    setCleanError(res.message || say("AI 去手写失败", "AI cleaning failed"));
                }
            })
            .catch(() => undefined);
        return () => {
            active = false;
        };
    }, [cleanUrl, zh]);

    // 轮询去手写任务（短请求；切后台回来立即查一次）
    useEffect(() => {
        const say = (a: string, b: string) => (zh ? a : b);
        if (!cleaning) return;
        let cancelled = false;
        const poll = async () => {
            try {
                const res = await apiClient.get<CleanStatus>(cleanUrl, { timeout: POLL_TIMEOUT_MS });
                if (cancelled) return;
                if (res.state === "done") {
                    if (res.svg) {
                        pollErrorsRef.current = 0;
                        await applyCleanSvg.current(res.svg);
                    } else {
                        setCleaning(false);
                        setCleanError(say("AI 没有返回有效的配图，请重试", "AI did not return a valid figure, please try again"));
                    }
                    return;
                }
                if (res.state === "error") {
                    setCleaning(false);
                    setCleanError(res.message || say("AI 去手写失败", "AI cleaning failed"));
                    return;
                }
                if (res.state === "idle") {
                    idlePollsRef.current += 1;
                    if (idlePollsRef.current >= MAX_IDLE_POLLS) {
                        setCleaning(false);
                        setCleanError(say("任务中断了（服务可能刚重启），可以重新点「AI 去手写」。", "The task was interrupted (server may have restarted). Please try again."));
                    }
                    return;
                }
                idlePollsRef.current = 0;
                pollErrorsRef.current = 0;
            } catch (err) {
                if (cancelled) return;
                if (err instanceof ApiError && (err.status === 401 || err.status === 403 || err.status === 404)) {
                    setCleaning(false);
                    setCleanError(err.status === 404 ? say("题目不存在或已被删除", "Item not found") : say("登录状态失效，请重新登录", "Session expired, please sign in again"));
                    return;
                }
                pollErrorsRef.current += 1;
                if (pollErrorsRef.current >= MAX_POLL_ERRORS) {
                    setCleaning(false);
                    setCleanError(say("网络不稳定，暂时查不到处理进度；稍后重新打开对话框可继续查看。", "Network unstable — reopen this dialog later to check the result."));
                }
            }
        };
        void poll();
        const timer = setInterval(() => { void poll(); }, POLL_INTERVAL_MS);
        const onVisible = () => {
            if (document.visibilityState === "visible") void poll();
        };
        document.addEventListener("visibilitychange", onVisible);
        return () => {
            cancelled = true;
            clearInterval(timer);
            document.removeEventListener("visibilitychange", onVisible);
        };
    }, [cleaning, cleanUrl, zh]);

    // 去手写计时
    useEffect(() => {
        if (!cleaning) return;
        const timer = setInterval(() => setElapsed((s) => s + 1), 1000);
        return () => clearInterval(timer);
    }, [cleaning]);

    const handleClean = async () => {
        if (cleaning || busyKey) return;
        setCleanError(null);
        setNotice(null);
        setActionError(null);
        setBusyKey("clean");
        try {
            const input = await resolveFigureInputForAi({
                originalImageUrl: item.originalImageUrl,
                cropRegions: item.cropRegions,
                figureImage: fieldImage,
            });
            if (!input) throw new Error(L("没有可用的题图", "No figure available"));
            try {
                await apiClient.post(cleanUrl, { imageDataUrl: input }, { timeout: START_TIMEOUT_MS });
                pollErrorsRef.current = 0;
                idlePollsRef.current = 0;
                setElapsed(0);
                setCleaning(true);
            } catch (err) {
                if (err instanceof ApiError && err.status === 409) {
                    pollErrorsRef.current = 0;
                    idlePollsRef.current = 0;
                    setCleaning(true);
                    return;
                }
                throw err;
            }
        } catch (err) {
            setCleanError(messageOf(err, L("启动 AI 去手写失败，请稍后重试", "Failed to start AI cleaning, please try again later")));
        } finally {
            setBusyKey(null);
        }
    };

    const handleEraserOpen = async () => {
        if (cleaning || busyKey) return;
        setActionError(null);
        setBusyKey("eraser-prepare");
        try {
            const input = await resolveFigureInputForAi({
                originalImageUrl: item.originalImageUrl,
                cropRegions: item.cropRegions,
                figureImage: fieldImage,
            });
            if (!input) throw new Error(L("没有可用的题图", "No figure available"));
            setEraserSrc(input);
        } catch (err) {
            setActionError(messageOf(err, L("打开橡皮擦失败，请重试", "Could not open the eraser, please try again")));
        } finally {
            setBusyKey(null);
        }
    };

    const handleEraserSave = async (dataUrl: string) => {
        const patch: Patch = { figureImage: dataUrl, figureImageSource: "erase" };
        try {
            await apiClient.put(itemUrl, patch);
            onUpdatedRef.current(patch);
            setEraserSrc(null);
            setCleanError(null);
            setNotice(L("已保存擦除后的题图。", "Erased figure saved."));
        } catch (err) {
            throw new Error(messageOf(err, L("保存擦除结果失败，请重试", "Failed to save erasure, please try again")));
        }
    };

    const handleUploadFile = async (file: File | null | undefined) => {
        if (!file || busyKey || cleaning) return;
        if (!file.type.startsWith("image/")) {
            setActionError(L("请选择图片文件（PNG/JPEG/WebP）", "Please choose an image (PNG/JPEG/WebP)"));
            return;
        }
        setNotice(null);
        setCleanError(null);
        setActionError(null);
        setBusyKey("upload");
        try {
            const dataUrl = await fileToFigureDataUrl(file);
            const ok = await patchItem({ figureImage: dataUrl, figureImageSource: "upload" }, "upload");
            if (ok) setNotice(L("已保存上传的题图。", "Uploaded figure saved."));
        } catch (err) {
            setActionError(messageOf(err, L("图片处理失败，请换一张试试", "Could not process this image, try another one")));
        } finally {
            setBusyKey(null);
        }
    };

    const handleDeleteField = async () => {
        if (cleaning || busyKey) return;
        if (!window.confirm(L("删除整理后的图？删除后会回到按橙框坐标现裁（原图与坐标不受影响）。", "Delete the edited figure? It will fall back to the orange-box crop (original photo and boxes untouched)."))) {
            return;
        }
        setNotice(null);
        setCleanError(null);
        const ok = await patchItem({ figureImage: null, figureImageSource: null }, "delete");
        if (ok) setNotice(L("已删除整理图，当前显示橙框坐标裁图。", "Edited figure deleted; showing the orange-box crop again."));
    };

    const alignLabels: { key: FigureAlign; zh: string; en: string }[] = [
        { key: "left", zh: "居左", en: "Left" },
        { key: "center", zh: "居中", en: "Center" },
        { key: "right", zh: "居右", en: "Right" },
    ];

    const busy = Boolean(busyKey) || cleaning;
    const workingText = busyKey === "upload"
        ? L("上传中…", "Uploading…")
        : busyKey === "eraser-prepare"
          ? L("准备中…", "Preparing…")
          : null;

    return (
        <>
            <Dialog open={open} onOpenChange={(next) => { if (!next && busyKey === "eraser-prepare") return; onOpenChange(next); }}>
                <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl" data-testid="figure-dialog">
                    <DialogHeader>
                        <DialogTitle className="flex flex-wrap items-center gap-2">
                            {L("题图", "Question figure")}
                            <span
                                data-testid="figure-source-badge"
                                className="rounded-full border border-brand/50 bg-brand/10 px-2 py-0.5 text-xs font-normal text-brand"
                            >
                                {badge}
                            </span>
                        </DialogTitle>
                        <DialogDescription>
                            {L(
                                "当前题图的预览。可以 AI 去手写、用橡皮擦修、上传替换、删除整理图回退到坐标裁图，并决定是否打印与对齐。",
                                "Preview of the current figure. Clean handwriting with AI, erase, upload, delete to fall back to the photo crop, and control printing/alignment.",
                            )}
                        </DialogDescription>
                    </DialogHeader>

                    <div className="relative flex min-h-48 w-full items-center justify-center rounded-xl border bg-white p-3">
                        {effectiveImages.length === 0 ? (
                            <span className="py-10 text-sm text-muted-foreground">{L("正在裁出题图…", "Cropping figure…")}</span>
                        ) : effectiveImages.length === 1 ? (
                            /* eslint-disable-next-line @next/next/no-img-element -- dataURL 预览必须用原生 img */
                            <img src={effectiveImages[0]} alt={L("题图预览", "Figure preview")} className="max-h-[42vh] w-auto max-w-full object-contain" />
                        ) : (
                            <div className="flex max-h-[42vh] w-full flex-wrap items-center justify-center gap-3 overflow-auto">
                                {effectiveImages.map((url, i) => (
                                    /* eslint-disable-next-line @next/next/no-img-element -- dataURL 预览必须用原生 img */
                                    <img key={i} src={url} alt={L("题图预览", "Figure preview")} className="max-h-40 w-auto max-w-full rounded border bg-white object-contain" />
                                ))}
                            </div>
                        )}
                        {cleaning && (
                            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-xl bg-background/80 p-4 text-center backdrop-blur-[1px]">
                                <Loader2 className="h-6 w-6 animate-spin text-brand" />
                                <p className="text-sm font-medium">{L("正在 AI 去手写…", "Cleaning handwriting with AI…")}</p>
                                <p className="text-xs tabular-nums text-muted-foreground">
                                    {L(`已用 ${formatElapsed(elapsed)} · 画面稍后自动更新`, `${formatElapsed(elapsed)} elapsed · the preview updates automatically`)}
                                </p>
                                <p className="text-[11px] text-muted-foreground">
                                    {L("可以关闭对话框，处理在服务端继续；稍后重新打开即可看到结果。", "You can close this dialog; processing continues on the server — reopen to see the result.")}
                                </p>
                            </div>
                        )}
                    </div>

                    {notice && !cleaning && (
                        <p role="status" className="rounded-lg bg-brand/10 px-3 py-2 text-xs text-foreground">{notice}</p>
                    )}
                    {cleanError && !cleaning && (
                        <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">{cleanError}</p>
                    )}
                    {actionError && (
                        <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">{actionError}</p>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                        <Button
                            type="button"
                            size="sm"
                            className="h-9 gap-1.5 rounded-lg bg-brand text-brand-foreground hover:bg-brand/90"
                            onClick={() => { void handleClean(); }}
                            disabled={busy || effectiveImages.length === 0}
                            title={L("让 AI 看清题图后重绘成无手写痕迹的干净配图（会消耗 AI 额度）", "Let AI redraw a clean figure without handwriting (uses AI quota)")}
                        >
                            {cleaning || busyKey === "clean" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                            {hasField ? L("重新去手写", "Clean again") : L("AI 去手写", "AI clean")}
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-9 gap-1.5 rounded-lg"
                            onClick={() => { void handleEraserOpen(); }}
                            disabled={busy || effectiveImages.length === 0}
                            title={L("用白色笔刷/矩形擦掉多余痕迹", "Paint white over unwanted marks")}
                        >
                            {busyKey === "eraser-prepare" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eraser className="h-3.5 w-3.5" />}
                            {L("橡皮擦", "Eraser")}
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-9 gap-1.5 rounded-lg"
                            onClick={() => fileInputRef.current?.click()}
                            disabled={busy}
                            title={L("从相册/文件上传一张图替换当前题图", "Upload an image to replace the current figure")}
                        >
                            {busyKey === "upload" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                            {L("上传 / 替换", "Upload / replace")}
                        </Button>
                        {hasField && (
                            <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-9 gap-1.5 rounded-lg text-destructive hover:text-destructive"
                                onClick={() => { void handleDeleteField(); }}
                                disabled={busy}
                                title={L("删除整理图，回到橙框坐标裁图", "Delete the edited figure and fall back to the crop")}
                            >
                                <Trash2 className="h-3.5 w-3.5" />
                                {L("删除整理图", "Delete edited figure")}
                            </Button>
                        )}
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/*"
                            className="hidden"
                            data-testid="figure-upload-input"
                            onChange={(event) => {
                                const file = event.target.files?.[0];
                                event.target.value = "";
                                void handleUploadFile(file);
                            }}
                        />
                        {workingText && <span className="text-xs text-muted-foreground">{workingText}</span>}
                    </div>

                    <div className="space-y-3 rounded-xl border bg-muted/20 p-3">
                        <label className="flex cursor-pointer items-center gap-2 text-sm">
                            <input
                                type="checkbox"
                                checked={printOn}
                                disabled={Boolean(busyKey)}
                                onChange={(event) => { void patchItem({ printFigure: event.target.checked }, "print"); }}
                                className="h-4 w-4 accent-brand"
                            />
                            {L("打印自带小图", "Print the original figure")}
                            <span className="text-xs text-muted-foreground">
                                {L("（复练纸/积累纸/深挖纸/模仿纸；网页显示不受影响）", "(on review / build / deep-dive / imitate sheets; web view is unchanged)")}
                            </span>
                        </label>
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm text-muted-foreground">{L("打印对齐", "Print alignment")}</span>
                            <div className="inline-flex rounded-lg border bg-background p-0.5" role="group" aria-label={L("打印对齐", "Print alignment")}>
                                {alignLabels.map((option) => (
                                    <button
                                        key={option.key}
                                        type="button"
                                        aria-pressed={align === option.key}
                                        disabled={Boolean(busyKey)}
                                        onClick={() => {
                                            if (align === option.key) return;
                                            void patchItem({ figureAlign: option.key }, `align-${option.key}`);
                                        }}
                                        className={cn(
                                            "rounded-md px-3 py-1 text-xs disabled:cursor-not-allowed",
                                            align === option.key ? "bg-brand text-brand-foreground" : "text-muted-foreground hover:bg-accent",
                                        )}
                                    >
                                        {L(option.zh, option.en)}
                                    </button>
                                ))}
                            </div>
                            <span className="text-[11px] text-muted-foreground">
                                {L("（用于深挖纸与模仿纸；复练/积累纸保持题图居左）", "(deep-dive & imitate sheets; review/build sheets keep it left)")}
                            </span>
                        </div>
                    </div>
                </DialogContent>
            </Dialog>

            <FigureEraserDialog
                open={Boolean(eraserSrc)}
                imageSrc={eraserSrc}
                language={language}
                busy={busyKey === "eraser-prepare"}
                onClose={() => setEraserSrc(null)}
                onSave={handleEraserSave}
            />
        </>
    );
}
