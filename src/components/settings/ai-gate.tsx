"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { ApiError, apiClient } from "@/lib/api-client";
import { useLanguage } from "@/contexts/LanguageContext";
import { KeyRound, Loader2, Lock } from "lucide-react";

/**
 * 【2026-11-22 空空】**AI 供应商子页的二级密码门**。
 *
 * 设计（他原话提炼）：
 *   · 打开「设置 → AI 供应商」要输密码；不输看不见里面任何东西；
 *   · 一般密码可改；**通用密码永不变**（忘了密码时兜底）；
 *   · 页面里有「使用密码访问」开关：孩子还不会用 API 时关着（他进去方便），
 *     孩子会用 API 时打开 —— 把开关放在页面内正是为了这个节奏。
 *
 * ⚠️ 这是"挡孩子"的软锁，不是密码学边界：解锁状态在本标签页的 sessionStorage 里。
 *    真正的密钥保护要靠服务器不返回明文（空空 2026-11-22 拍板"暂不做"）。
 * ⚠️ 密码明文不在源码里（仓库是公开的），这里只跟服务端打交道。
 */

const UNLOCK_KEY = "wn:ai-gate-unlocked";

type GateState = { enabled: boolean; hasPassword: boolean; hasMaster: boolean };

function messageOf(e: unknown, fallback: string): string {
    if (e instanceof ApiError) {
        const d = e.data as { error?: string; message?: string } | undefined;
        return d?.error || d?.message || fallback;
    }
    return fallback;
}

/** 门：未解锁时挡住整个 AI 子页；解锁后放出内容，并在底部附"访问保护"设置区 */
export function AiGateGuard({ children }: { children: React.ReactNode }) {
    const { language } = useLanguage();
    const L = (zh: string, en: string) => (language === "zh" ? zh : en);

    const [state, setState] = useState<GateState | null>(null);
    const [unlocked, setUnlocked] = useState(false);
    const [password, setPassword] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const load = useCallback(async () => {
        try {
            const s = await apiClient.get<GateState>("/api/settings/ai-gate");
            setState(s);
            if (s.enabled && typeof window !== "undefined") {
                setUnlocked(window.sessionStorage.getItem(UNLOCK_KEY) === "1");
            }
        } catch {
            /* 读不到状态就别把门焊死：按"未启用"处理，避免设置页整页不可用 */
            setState({ enabled: false, hasPassword: false, hasMaster: false });
        }
    }, []);

    useEffect(() => {
        void load();
    }, [load]);

    const unlock = async () => {
        if (!password) return;
        setBusy(true);
        setError(null);
        try {
            await apiClient.post("/api/settings/ai-gate", { action: "unlock", password });
            window.sessionStorage.setItem(UNLOCK_KEY, "1");
            setUnlocked(true);
            setPassword("");
        } catch (e) {
            setError(messageOf(e, L("密码不正确", "Wrong password")));
        } finally {
            setBusy(false);
        }
    };

    /** 状态还没回来：先不渲染内容（避免密钥一闪而过） */
    if (!state) return null;

    if (state.enabled && !unlocked) {
        return (
            <Card className="mx-auto max-w-md">
                <CardHeader className="items-center text-center">
                    <Lock className="mb-2 h-8 w-8 text-muted-foreground" />
                    <CardTitle className="text-base">{L("此页面受密码保护", "This page is locked")}</CardTitle>
                    <CardDescription>
                        {L("输入访问密码后才能查看 AI 配置。", "Enter the access password to view AI settings.")}
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                    <Input
                        type="password"
                        autoFocus
                        value={password}
                        placeholder={L("访问密码", "Access password")}
                        onChange={(e) => setPassword(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === "Enter") void unlock();
                        }}
                    />
                    {error && <p className="text-sm text-destructive">{error}</p>}
                    <Button className="w-full" onClick={unlock} disabled={busy || !password}>
                        {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <KeyRound className="mr-1.5 h-4 w-4" />}
                        {L("进入", "Unlock")}
                    </Button>
                    <p className="text-xs text-muted-foreground">
                        {L(
                            "忘记密码时，用通用密码进入并重设一般密码。",
                            "If you forget it, use the master password and reset the regular one.",
                        )}
                    </p>
                </CardContent>
            </Card>
        );
    }

    return (
        <>
            {children}
            <AiGateSettings state={state} onChanged={load} />
        </>
    );
}

/** 页面内的"访问保护"设置区：开关 + 改密码 */
function AiGateSettings({ state, onChanged }: { state: GateState; onChanged: () => Promise<void> }) {
    const { language } = useLanguage();
    const L = (zh: string, en: string) => (language === "zh" ? zh : en);

    const [mode, setMode] = useState<"enable" | "disable" | "change" | null>(null);
    const [pwd, setPwd] = useState("");
    const [newPwd, setNewPwd] = useState("");
    const [confirmPwd, setConfirmPwd] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const open = (m: "enable" | "disable" | "change") => {
        setMode(m);
        setPwd("");
        setNewPwd("");
        setConfirmPwd("");
        setError(null);
    };

    const submit = async () => {
        if (!mode) return;
        if (mode !== "disable" && newPwd && newPwd !== confirmPwd) {
            setError(L("两次输入的密码不一致", "The passwords do not match"));
            return;
        }
        if (mode === "change" && newPwd.length < 6) {
            setError(L("新密码至少 6 位", "At least 6 characters"));
            return;
        }
        setBusy(true);
        setError(null);
        try {
            if (mode === "change") {
                await apiClient.post("/api/settings/ai-gate", {
                    action: "change",
                    oldPassword: pwd,
                    newPassword: newPwd,
                });
            } else {
                await apiClient.post("/api/settings/ai-gate", {
                    action: mode,
                    password: pwd,
                    newPassword: newPwd || undefined,
                });
            }
            await onChanged();
            setMode(null);
        } catch (e) {
            setError(messageOf(e, L("操作失败，请重试", "Failed, please retry")));
        } finally {
            setBusy(false);
        }
    };

    const title =
        mode === "enable"
            ? L("启用密码访问", "Enable password protection")
            : mode === "disable"
              ? L("关闭密码访问", "Disable password protection")
              : L("修改访问密码", "Change access password");

    return (
        <Card className="border-dashed">
            <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-sm">
                    <Lock className="h-4 w-4 text-muted-foreground" />
                    {L("访问保护", "Access protection")}
                </CardTitle>
                <CardDescription className="text-xs">
                    {L(
                        "启用后，进入本页需要密码。通用密码永远有效，用来找回一般密码。",
                        "When enabled, this page requires a password. The master password always works.",
                    )}
                </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                        checked={state.enabled}
                        onCheckedChange={(v) => open(v === true ? "enable" : "disable")}
                    />
                    {L("使用密码访问", "Require password")}
                </label>
                <Button variant="outline" size="sm" onClick={() => open("change")}>
                    {L("修改密码", "Change password")}
                </Button>
                <span className="text-xs text-muted-foreground">
                    {L(
                        `当前：${state.enabled ? "已启用" : "未启用"} · ${state.hasPassword ? "一般密码已设置" : "尚未设置一般密码"}`,
                        `Now: ${state.enabled ? "enabled" : "disabled"} · ${state.hasPassword ? "password set" : "no password yet"}`,
                    )}
                </span>
            </CardContent>

            <Dialog open={mode !== null} onOpenChange={(o) => !o && setMode(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{title}</DialogTitle>
                        <DialogDescription>
                            {mode === "enable" &&
                                L(
                                    "请输入通用密码确认身份；如尚未设置一般密码，请在这里一并设置。",
                                    "Enter the master password; set a regular password if none exists.",
                                )}
                            {mode === "disable" && L("请输入当前密码确认关闭。", "Enter the current password to disable.")}
                            {mode === "change" && L("原密码可以是任意一个密码；修改后通用密码不变。", "Either password works as the old one; the master stays.")}
                        </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-3 py-2">
                        <Input
                            type="password"
                            autoFocus
                            value={pwd}
                            placeholder={mode === "change" ? L("原密码", "Current password") : L("密码", "Password")}
                            onChange={(e) => setPwd(e.target.value)}
                        />
                        {mode !== "disable" && (
                            <>
                                <Input
                                    type="password"
                                    value={newPwd}
                                    placeholder={
                                        mode === "enable" && state.hasPassword
                                            ? L("新密码（留空则保持原密码）", "New password (empty = keep)")
                                            : mode === "enable"
                                              ? L("设置一般密码（至少 6 位）", "Set a password (6+ chars)")
                                              : L("新密码（至少 6 位）", "New password (6+ chars)")
                                    }
                                    onChange={(e) => setNewPwd(e.target.value)}
                                />
                                <Input
                                    type="password"
                                    value={confirmPwd}
                                    placeholder={L("重复新密码", "Repeat the password")}
                                    onChange={(e) => setConfirmPwd(e.target.value)}
                                />
                            </>
                        )}
                        {error && <p className="text-sm text-destructive">{error}</p>}
                    </div>

                    <DialogFooter>
                        <Button variant="ghost" onClick={() => setMode(null)} disabled={busy}>
                            {L("取消", "Cancel")}
                        </Button>
                        <Button onClick={submit} disabled={busy || !pwd}>
                            {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                            {L("确定", "Confirm")}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </Card>
    );
}
