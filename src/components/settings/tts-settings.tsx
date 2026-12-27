"use client";

import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useLanguage } from "@/contexts/LanguageContext";
import {
    GLM_TTS_PRESET,
    MIMO_DEFAULT_STYLE,
    TTS_PROVIDER_DEFAULTS,
    normalizeTtsProvider,
    type TtsConfig,
    type TtsProvider,
} from "@/lib/tts/constants";
import type { AppConfig } from "@/types/api";

/**
 * 设置 → AI 页里的「动画语音讲解（TTS）」块。
 * 语音模型与上面的通用 AI 模型完全分开：单独的 Key / 地址 / 模型 / 音色 / 语气。
 * 协议先支持两种，留出口子接别的 TTS：
 *  - 小米 MiMo TTS（chat/completions 协议，音频在 message.audio.data）
 *  - OpenAI 兼容 /audio/speech（OpenAI、智谱 GLM-TTS、其他兼容服务，换 Base URL/模型/音色即可）
 */

interface TtsSettingsProps {
    config: AppConfig;
    onUpdate: (patch: Partial<TtsConfig>) => void;
    onSave: () => void | Promise<void>;
    saving: boolean;
}

const INPUT_CLASS = "flex h-9 w-full rounded-lg border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

export function TtsSettings({ config, onUpdate, onSave, saving }: TtsSettingsProps) {
    const { language } = useLanguage();
    const L = (zh: string, en: string) => (language === "zh" ? zh : en);

    const tts = config.tts ?? {};
    const mode = tts.mode === "cloud" ? "cloud" : "browser";
    const provider: TtsProvider = normalizeTtsProvider(tts.provider);
    const defaults = TTS_PROVIDER_DEFAULTS[provider];
    const effectiveBase = tts.baseUrl?.trim() || defaults.baseUrl;
    const endpointPlaceholder = `${effectiveBase.replace(/\/+$/, "")}${defaults.path}`;

    return (
        <div className="space-y-3 rounded-lg border p-4 bg-muted/30" data-testid="tts-settings">
            <div className="space-y-1">
                <p className="text-sm font-semibold">🔊 {L("动画语音讲解（TTS）", "Voice narration (TTS)")}</p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                    {L(
                        "只用于错题「动画讲解」的朗读，和上面的通用 AI 模型完全分开：这里单独填语音的 Key / 地址 / 模型 / 音色，互不影响。",
                        "Used only for reading the animated explanation. Fully separate from your general AI models above: its own key / URL / model / voice."
                    )}
                </p>
            </div>

            <div className="space-y-1.5">
                <Label className="text-xs">{L("朗读方式", "Voice mode")}</Label>
                <select
                    className={INPUT_CLASS}
                    value={mode}
                    onChange={(e) => onUpdate({ mode: e.target.value === "cloud" ? "cloud" : "browser" })}
                    aria-label={L("朗读方式", "Voice mode")}
                >
                    <option value="browser">{L("浏览器本地语音（免费，音色随设备）", "Browser voice (free, device voices)")}</option>
                    <option value="cloud">{L("云端语音（用下面配置的 TTS 模型，失败自动退回浏览器语音）", "Cloud TTS (configured below; falls back to browser voice on failure)")}</option>
                </select>
            </div>

            {mode === "cloud" && (
                <>
                    <div className="space-y-1.5">
                        <Label className="text-xs">{L("语音协议 / 服务商", "TTS protocol / provider")}</Label>
                        <select
                            className={INPUT_CLASS}
                            value={provider}
                            onChange={(e) => onUpdate({ provider: normalizeTtsProvider(e.target.value) })}
                            aria-label={L("语音协议", "TTS protocol")}
                        >
                            <option value="mimo">{TTS_PROVIDER_DEFAULTS.mimo.label}</option>
                            <option value="openai">{TTS_PROVIDER_DEFAULTS.openai.label}</option>
                        </select>
                        <p className="text-[11px] leading-relaxed text-muted-foreground">
                            {provider === "mimo"
                                ? L("小米 MiMo TTS 的 v2.5 系列目前在官方平台限时免费（以官方为准）；填在 MiMo 开放平台申请的 API Key 即可。", "MiMo V2.5 TTS is free for a limited time on Xiaomi's platform (subject to their terms).")
                                : L("任何兼容 OpenAI /audio/speech 的 TTS 都能接：填它的 Base URL、模型、音色、Key 即可。", "Works with any OpenAI-compatible /audio/speech TTS: fill its base URL, model, voice and key.")}
                        </p>
                    </div>

                    {provider === "openai" && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed px-3 py-2 text-xs">
                            <span className="text-muted-foreground">
                                {L(`智谱 GLM-TTS 预设：${GLM_TTS_PRESET.baseUrl} ｜ ${GLM_TTS_PRESET.model} ｜ ${GLM_TTS_PRESET.voice}`, `GLM-TTS preset: ${GLM_TTS_PRESET.baseUrl} | ${GLM_TTS_PRESET.model} | ${GLM_TTS_PRESET.voice}`)}
                            </span>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 px-2 text-xs"
                                onClick={() => onUpdate({
                                    baseUrl: GLM_TTS_PRESET.baseUrl,
                                    endpoint: "",
                                    model: GLM_TTS_PRESET.model,
                                    voice: GLM_TTS_PRESET.voice,
                                })}
                            >
                                {L("填入 GLM-TTS 预设", "Fill GLM-TTS preset")}
                            </Button>
                        </div>
                    )}

                    <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1.5">
                            <Label className="text-xs">{L("服务地址 Base URL", "Base URL")}</Label>
                            <input
                                className={INPUT_CLASS}
                                value={tts.baseUrl ?? ""}
                                onChange={(e) => onUpdate({ baseUrl: e.target.value })}
                                placeholder={defaults.baseUrl}
                                autoComplete="off"
                            />
                        </div>
                        <div className="space-y-1.5">
                            <Label className="text-xs">{L("完整接口地址（高级，可留空）", "Full endpoint (optional)")}</Label>
                            <input
                                className={INPUT_CLASS}
                                value={tts.endpoint ?? ""}
                                onChange={(e) => onUpdate({ endpoint: e.target.value })}
                                placeholder={endpointPlaceholder}
                                autoComplete="off"
                            />
                        </div>
                    </div>

                    <div className="space-y-1.5">
                        <Label className="text-xs">{L("语音专用 API Key", "TTS API key")}</Label>
                        <input
                            type="password"
                            className={INPUT_CLASS}
                            value={tts.apiKey ?? ""}
                            onChange={(e) => onUpdate({ apiKey: e.target.value })}
                            placeholder={tts.apiKey === "********" ? L("已保存（不回显）", "Saved (hidden)") : L("与通用 AI 的 Key 分开保存", "Stored separately from your AI keys")}
                            autoComplete="new-password"
                        />
                        <p className="text-[11px] text-muted-foreground">
                            {L("填好后保存；保存后页面只显示掩码，不会回传明文。", "Saved and masked afterwards; the plain key is never sent back.")}
                        </p>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1.5">
                            <Label className="text-xs">{L("模型", "Model")}</Label>
                            <input
                                className={INPUT_CLASS}
                                value={tts.model ?? ""}
                                onChange={(e) => onUpdate({ model: e.target.value })}
                                placeholder={defaults.model}
                                autoComplete="off"
                            />
                            <p className="text-[11px] leading-relaxed text-muted-foreground">{defaults.modelHint}</p>
                        </div>
                        <div className="space-y-1.5">
                            <Label className="text-xs">{L("音色", "Voice")}</Label>
                            <input
                                className={INPUT_CLASS}
                                value={tts.voice ?? ""}
                                onChange={(e) => onUpdate({ voice: e.target.value })}
                                placeholder={defaults.voice}
                                autoComplete="off"
                            />
                            <p className="text-[11px] leading-relaxed text-muted-foreground">{defaults.voiceHint}</p>
                        </div>
                    </div>

                    <div className="space-y-1.5">
                        <Label className="text-xs">{L("语气 / 音色描述（可留空）", "Style / voice description (optional)")}</Label>
                        <textarea
                            className="w-full resize-none rounded-lg border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                            rows={2}
                            value={tts.style ?? ""}
                            onChange={(e) => onUpdate({ style: e.target.value })}
                            placeholder={MIMO_DEFAULT_STYLE}
                        />
                        <p className="text-[11px] leading-relaxed text-muted-foreground">
                            {L(
                                "MiMo：风格指令（选 voicedesign 模型时必填）；OpenAI 兼容：作为 instructions 发送（多数服务不支持，可留空）。",
                                "MiMo: style instruction (required for voicedesign models); OpenAI-compatible: sent as instructions (often unsupported, leave blank)."
                            )}
                        </p>
                    </div>
                </>
            )}

            <Button type="button" onClick={() => void onSave()} disabled={saving} className="w-full" variant="outline">
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {L("保存语音设置", "Save voice settings")}
            </Button>
        </div>
    );
}
