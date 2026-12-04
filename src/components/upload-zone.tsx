"use client";

import { useCallback, useState, useEffect, useRef } from "react";
import { useDropzone } from "react-dropzone";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { UploadCloud, Loader2, Monitor, Keyboard, Camera } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import { DocScanner, type DocScannerHandle } from "@/components/doc-scanner";

// 添加 CaptureController 类型声明
declare global {
    interface Window {
        CaptureController: {
            new(): {
                setFocusBehavior(behavior: 'no-focus-change' | 'focus-capturing-application'): void;
            };
        };
    }
}

interface UploadZoneProps {
    onImageSelect: (file: File) => void;  // 改为传递 File 对象
    isAnalyzing: boolean;
    /** H4：不拍照，直接进编辑页手填（有的题手动输入更快） */
    onManualInput?: () => void;
    /**
     * 【2026-10-19 空空第 4、6 条】**紧凑模式**：只留一个方块。
     *
     * 他要的是："拍摄习题按钮，作为下面『AI 智能解析拖拽框』和『拍照扫描』按钮的集合 ——
     *           电脑端可以拖一张照片进来，点击就进入拍照扫描。"
     * 同时"AI 智能解析 / 拍照扫描 / 屏幕截图 那个框可以删去了"。
     *
     * ⇒ 紧凑模式做三件事：
     *   ① **不渲染**底部那排按钮（拍照扫描 / 屏幕截图 / 手动输入）—— 功能已并入方块本身；
     *   ② **点击 = 开相机**（不是开文件选择）；`useDropzone` 要 `noClick`，
     *      否则两次都会触发（先弹相机再弹文件框）；
     *   ③ **拖拽照旧**（桌面端 drop 直接收图，走同一条 `onImageSelect`）。
     */
    compact?: boolean;
}

export function UploadZone({ onImageSelect, isAnalyzing, onManualInput, compact = false }: UploadZoneProps) {
    const { t, language } = useLanguage();
    const [isScreenshotting, setIsScreenshotting] = useState(false);
    const [isClient, setIsClient] = useState(false);
    const scannerRef = useRef<DocScannerHandle>(null);

    /**
     * 相机只在安全上下文（https / localhost）可用。
     * 家里 http://192.168.1.10:3000 会被浏览器直接禁用摄像头，
     * 所以非安全上下文干脆不显示这个按钮，避免用户点了才报错。
     */
    const isCameraAllowed = () => {
        return isClient &&
            typeof navigator !== 'undefined' &&
            'mediaDevices' in navigator &&
            typeof navigator.mediaDevices?.getUserMedia === 'function' &&
            (window.isSecureContext === true);
    };
    // 确保只在客户端渲染屏幕截图功能
    useEffect(() => {
        setIsClient(true);

        // 请求通知权限
        if ('Notification' in window && Notification.permission === 'default') {
            Notification.requestPermission();
        }
    }, []);

    const onDrop = useCallback(
        (acceptedFiles: File[]) => {
            const file = acceptedFiles[0];
            if (file) {
                // 直接传递 File 对象，让父组件处理压缩
                onImageSelect(file);
            }
        },
        [onImageSelect]
    );

    const { getRootProps, getInputProps, isDragActive } = useDropzone({
        onDrop,
        accept: {
            "image/*": [".jpeg", ".jpg", ".png"],
        },
        maxFiles: 1,
        disabled: isAnalyzing,
        /** 紧凑模式：点击由我们自己接管（开相机），别让它再弹一次文件选择 */
        noClick: compact,
    });
    // 检查是否支持屏幕截图
    const isScreenshotSupported = () => {
        return isClient &&
            typeof navigator !== 'undefined' &&
            'mediaDevices' in navigator &&
            'getDisplayMedia' in navigator.mediaDevices;
    };
    // 屏幕截图功能
    const handleScreenshot = async () => {
        if (!isScreenshotSupported()) {
            alert(t.upload.screenshotNotSupported);
            return;
        }

        setIsScreenshotting(true);

        try {
            // 创建 CaptureController 来控制焦点行为
            let controller;
            if ('CaptureController' in window) {
                controller = new window.CaptureController();
            }

            // 请求屏幕共享权限，优先当前标签页
            const displayMediaOptions: DisplayMediaStreamOptions & {
                preferCurrentTab?: boolean;
                controller?: any;
            } = {
                video: true,
                audio: false,
                preferCurrentTab: false,  // 优先显示"此标签页"选项
            };

            if (controller) {
                (displayMediaOptions as any).controller = controller;
            }

            const stream = await navigator.mediaDevices.getDisplayMedia(displayMediaOptions);

            // 获取视频轨道并检查捕获类型
            const [videoTrack] = stream.getVideoTracks();
            const settings = videoTrack.getSettings();
            const displaySurface = (settings as any).displaySurface;  // 'browser' 表示标签页

            // 如果是标签页或窗口，设置不切换焦点
            if (controller && (displaySurface === 'browser' || displaySurface === 'window')) {
                try {
                    controller.setFocusBehavior('no-focus-change');  // 关键：不切换焦点到选中标签页
                    console.log('✅ 已设置不切换焦点行为');
                } catch (e) {
                    console.warn('⚠️ 无法设置焦点行为:', e);
                }
            }

            // 创建视频元素
            const video = document.createElement('video');
            video.srcObject = stream;
            video.muted = true;
            video.autoplay = true;
            video.playsInline = true;

            // 等待视频准备并播放
            await new Promise<void>((resolve, reject) => {
                video.onloadedmetadata = () => {
                    video.play().then(() => {
                        resolve();
                    }).catch(reject);
                };
                video.onerror = reject;
            });

            // 等待一帧渲染（确保稳定）
            await new Promise(resolve => setTimeout(resolve, 500));

            // 检查视频尺寸
            if (video.videoWidth === 0 || video.videoHeight === 0) {
                throw new Error('视频没有有效尺寸');
            }

            // 创建canvas并捕获
            const canvas = document.createElement('canvas');
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;

            const ctx = canvas.getContext('2d');
            if (!ctx) {
                throw new Error('无法获取canvas上下文');
            }

            // 绘制视频帧
            ctx.drawImage(video, 0, 0);

            // 停止屏幕共享
            stream.getTracks().forEach(track => track.stop());

            // 转换为blob并创建文件
            canvas.toBlob((blob) => {
                if (blob) {
                    const file = new File([blob], `screenshot-${Date.now()}.png`, {
                        type: 'image/png'
                    });
                    onImageSelect(file);
                    console.log('✅ 截图完成，当前页面未跳转');
                } else {
                    alert('截图转换失败');
                }
            }, 'image/png', 1.0);

        } catch (error) {
            console.error('Screenshot failed:', error);
            if (error instanceof Error) {
                if (error.name === 'NotAllowedError') {
                    alert(t.upload.screenshotPermissionDenied);
                } else {
                    alert(`${t.upload.screenshotFailed}: ${error.message}`);
                }
            }
        } finally {
            setIsScreenshotting(false);
        }
    };
    /**
     * 【2026-10-19 空空第 4、6 条】**紧凑模式**：一个方块 = 拖拽区 + 拍照入口
     *
     * 他要的："拍摄习题按钮，作为下面『AI 智能解析拖拽框』和『拍照扫描』的集合 ——
     *          电脑端可以拖一张照片进来，点击就进入拍照扫描。"
     * 并且"AI 智能解析 / 拍照扫描 / 屏幕截图那个框可以删去了"。
     *
     * ⚠️ 高度 `h-full`：它要和右边上下叠着的两个按钮**等高**（父容器是 grid，左边跨两行）。
     */
    if (compact) {
        return (
            <>
            <div
                {...getRootProps({ onClick: (e) => { e.stopPropagation(); scannerRef.current?.openCamera(); } })}
                className={`group relative flex h-full min-h-[104px] cursor-pointer flex-col items-center justify-center gap-1.5 overflow-hidden rounded-lg border border-brand/25 bg-brand-soft px-3 py-6 text-center transition-colors hover:brightness-95 ${
                    isDragActive ? "border-brand bg-brand-soft brightness-95" : ""
                }`}
            >
                {/* 【2026-10-20 第 2 条】与上面四个快捷同一套语言：
                    顶部主色细条 + 右下角放大的相机水印（原来是"从下往上渐隐"的色块，他说不灵动）。 */}
                <span aria-hidden className="pointer-events-none absolute inset-x-4 top-0 h-[2px] bg-primary/60" />
                <Camera
                    aria-hidden
                    className="pointer-events-none absolute -bottom-5 -right-4 h-24 w-24 rotate-12 text-primary/10 transition-transform duration-300 group-hover:scale-110 lg:h-28 lg:w-28"
                />
                <input {...getInputProps()} />
                {isAnalyzing ? (
                    <Loader2 className="h-7 w-7 animate-spin text-primary" />
                ) : (
                    <Camera className="h-7 w-7 text-primary" />
                )}
                <span className="text-base font-medium">
                    {isAnalyzing ? t.app.analyzing : language === "zh" ? "拍摄习题" : "Photograph"}
                </span>
                <span className="text-xs text-muted-foreground">
                    {language === "zh" ? "点击拍照 · 电脑上可以拖一张进来" : "Tap to shoot · or drop a photo"}
                </span>
            </div>
            {/**
             * 【2026-10-20 真真】**相机浮层必须在这个方块「外面」**（空空报的那个大 bug）。
             *
             * 原来它写在上面的 `<div>` 里面，而那个 div 整体有
             * `onClick={() => scannerRef.current?.openCamera()}`。`DocScanner` 是全屏 `fixed` 浮层，
             * 但**它仍然是那个 div 的 DOM 子节点** ⇒ 点浮层里任何按钮，事件都会**冒泡**到 div 上
             * ⇒ 又调一次 `openCamera()`。表现就是空空看到的：
             *   · 点右上角「关闭」⇒ 变成重拍（关了又被打开）
             *   · 点「原色 / 黑白 / 用原图」⇒ 全部变成重拍
             *   · 连续多次 `openCamera()` 抢摄像头流 ⇒ **预览黑屏**
             *   · 图是黑的 ⇒ 四角识别自然"非常差"
             * 批量上传页没有这个外层 onClick，所以那边一直正常 —— 这正是他观察到的对比。
             *
             * ⚠️ 两道保险都留着：**移出容器**（结构上不冒泡）+ 外面再包一层
             *    `stopPropagation`（万一以后又被人挪回去）。
             */}
            <div onClick={(e) => e.stopPropagation()}>
                <DocScanner
                    ref={scannerRef}
                    onScanComplete={(blob: Blob) => {
                        const file = new File([blob], `scan-${Date.now()}.jpg`, {
                            type: 'image/jpeg'
                        });
                        onImageSelect(file);
                    }}
                    onClose={() => { }}
                />
            </div>
            </>
        );
    }

    return (
        <div className="space-y-4">
            <Card
                {...getRootProps()}
                className={`border-2 border-dashed cursor-pointer transition-colors hover:border-primary/50 ${isDragActive ? "border-primary bg-primary/5" : "border-muted-foreground/25"
                    }`}
            >
                <CardContent className="flex flex-col items-center justify-center py-12 space-y-4 text-center min-h-[300px]">
                    <input {...getInputProps()} />
                    <div className="p-4 bg-muted rounded-full">
                        {isAnalyzing ? (
                            <Loader2 className="h-10 w-10 text-primary animate-spin" />
                        ) : (
                            <UploadCloud className="h-10 w-10 text-muted-foreground" />
                        )}
                    </div>
                    <div className="space-y-1">
                        <h3 className="font-semibold text-lg">
                            {isAnalyzing ? t.app.analyzing : t.upload.analyze}
                        </h3>
                        <p className="text-sm text-muted-foreground">
                            {isAnalyzing ? t.app.analyzing : t.app.dragDrop}
                        </p>
                        <p className="text-xs text-muted-foreground mt-2">
                            {t.upload.support}
                        </p>
                    </div>
                </CardContent>
            </Card>
            {/*
              拍照扫描 + 屏幕截图 —— 【custom-v24】并成一行。
              ① 原来是两个 flex-col 竖排的块，各占一整行；现在合成一个 flex-row，
                 两个按钮各 flex-1 等宽，文字短、窄屏也放得下，不会掉行。
              ② 按钮下方的说明文字按用户要求撤掉 —— 点进去自然就明白，不必先读一段说明；
                 说明改挂到 title 上，鼠标悬停仍能看到。
              ③ 相机按钮只在安全上下文（https / localhost）可用，条件渲染必须留在
                 **按钮自己**身上而不是外层容器：只剩一个按钮时它会自动独占整行。
            */}
            {(isCameraAllowed() || isScreenshotSupported()) && (
                <div className="flex gap-3">
                    {/* 拍照扫描 —— 蓝图 #2 路线B：软件内自研拍摄（自动找纸边拉正 + 漂白/黑白增强） */}
                    {isCameraAllowed() && (
                        <Button
                            variant="outline"
                            onClick={() => scannerRef.current?.openCamera()}
                            disabled={isAnalyzing}
                            className="flex-1 flex items-center justify-center gap-2"
                            title="自动识别纸张边缘并拉正，可选漂白 / 黑白，比直接拍照更清晰省墨"
                        >
                            <Camera className="h-4 w-4" />
                            拍照扫描
                        </Button>
                    )}
                    {/* 屏幕截图按钮 - 只在客户端渲染 */}
                    {isScreenshotSupported() && (
                        <Button
                            variant="outline"
                            onClick={handleScreenshot}
                            disabled={isAnalyzing || isScreenshotting}
                            className="flex-1 flex items-center justify-center gap-2"
                            title={t.upload.screenshotDesc}
                        >
                            {isScreenshotting ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                                <Monitor className="h-4 w-4" />
                            )}
                            {isScreenshotting ? t.common.pleaseWait : t.upload.screenshot}
                        </Button>
                    )}
                </div>
            )}
            {/* H4：手动输入 —— 有的题手动敲比拍照识别更快，仍可接 AI 生成答案 */}
            {onManualInput && (
                <div className="flex flex-col items-center gap-2">
                    <Button
                        variant="outline"
                        onClick={onManualInput}
                        disabled={isAnalyzing}
                        className="flex items-center gap-2"
                    >
                        <Keyboard className="h-4 w-4" />
                        {t.upload.manual}
                    </Button>
                    <p className="text-xs text-muted-foreground text-center">
                        {t.upload.manualDesc}
                    </p>
                </div>
            )}
            {/**
             * 拍照扫描浮层：OpenCV 按需加载，不影响首屏。
             * ⚠️【2026-10-20 真真】包一层 `stopPropagation` —— 理由同 `compact` 分支那段长注释：
             *    全屏浮层里的按钮一旦冒泡到任何带 onClick 的祖先，就会变成"又开一次相机"。
             *    这一支现在没有这种祖先，但它是**共用组件**，将来被谁套进可点区域都说不准。
             */}
            <div onClick={(e) => e.stopPropagation()}>
                <DocScanner
                    ref={scannerRef}
                    onScanComplete={(blob: Blob) => {
                        const file = new File([blob], `scan-${Date.now()}.jpg`, {
                            type: 'image/jpeg'
                        });
                        onImageSelect(file);
                    }}
                    onClose={() => { }}
                />
            </div>
        </div>
    );
}
