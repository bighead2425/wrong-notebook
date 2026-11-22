import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import bcrypt from "bcryptjs";
import { authOptions } from "@/lib/auth";
import { getAppConfig, updateAppConfig } from "@/lib/config";
import { badRequest, internalError, unauthorized } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";

const logger = createLogger("api:settings:ai-gate");

/**
 * 【2026-11-22 空空】**AI 供应商子页的二级密码门**。
 *
 * 他想解决的问题：设置里的 AI 子页能看到 API 密钥、能改模型 —— 孩子迟早会点进去。
 * 他不要"按角色分级"（那是过渡期的负担），要一道**看得见的门**：
 *   · 一般密码：初始值他定，可改；
 *   · 通用密码：**永不修改**，忘了密码时兜底（他原话"以防忘了密码"）；
 *   · 页面内的开关：孩子不会用 API 时关着（方便他自己进），孩子会用 API 时打开。
 *
 * ⚠️⚠️ **两个密码都不能写进源码**：这个仓库是公开的（2026-11-22 核实
 *   `bighead2425/wrong-notebook` visibility=public）。所以：
 *   · 源码里**没有任何明文密码**，只有 bcrypt 校验逻辑；
 *   · 两个密码只以 bcrypt 指纹的形式存在 NAS 上的 `config/app-config.json`
 *     （该文件不在仓库里）；
 *   · 初始指纹由部署时的一次性脚本写入（见交付说明）。
 *
 * ⚠️ 这是"挡孩子"的软锁，不是密码学边界：解锁状态存在浏览器的会话里，
 *   懂开发者工具的人可以绕过前端。真正的密钥保护要靠服务器不返回明文
 *   （那是另一件事，空空 2026-11-22 拍板"暂不做"）。
 */

/** 同一用户的失败次数（内存级，重启清零）。只防手滑和暴力试，不做持久化。 */
const attempts = new Map<string, { count: number; until: number }>();
const MAX_ATTEMPTS = 5;
const LOCK_MS = 60_000;

function tooMany(userId: string): boolean {
    const a = attempts.get(userId);
    if (!a) return false;
    if (a.until > Date.now()) return true;
    if (a.count >= MAX_ATTEMPTS) {
        attempts.delete(userId);
        return false;
    }
    return false;
}

function recordFail(userId: string) {
    const a = attempts.get(userId) ?? { count: 0, until: 0 };
    a.count += 1;
    if (a.count >= MAX_ATTEMPTS) a.until = Date.now() + LOCK_MS;
    attempts.set(userId, a);
}

function clearFails(userId: string) {
    attempts.delete(userId);
}

type GateConfig = { enabled?: boolean; passwordHash?: string; masterHash?: string };

function gate(): GateConfig {
    return (getAppConfig().aiGate ?? {}) as GateConfig;
}

/** 与任一密码匹配（一般密码 / 通用密码） */
async function matchesAny(password: string): Promise<{ ok: boolean; isMaster: boolean }> {
    const g = gate();
    if (g.passwordHash && (await bcrypt.compare(password, g.passwordHash))) {
        return { ok: true, isMaster: false };
    }
    if (g.masterHash && (await bcrypt.compare(password, g.masterHash))) {
        return { ok: true, isMaster: true };
    }
    return { ok: false, isMaster: false };
}

async function requireUser() {
    const session = await getServerSession(authOptions);
    const id = (session?.user as { id?: string } | undefined)?.id;
    const email = session?.user?.email;
    return { id: id ?? email ?? null, signedIn: Boolean(session?.user) };
}

/** 只报告状态，绝不返回指纹 */
export async function GET() {
    const { signedIn } = await requireUser();
    if (!signedIn) return unauthorized("Authentication required");
    const g = gate();
    return NextResponse.json({
        enabled: Boolean(g.enabled),
        hasPassword: Boolean(g.passwordHash),
        hasMaster: Boolean(g.masterHash),
    });
}

export async function POST(req: Request) {
    const { id: userId, signedIn } = await requireUser();
    if (!signedIn || !userId) return unauthorized("Authentication required");

    if (tooMany(userId)) {
        return NextResponse.json(
            { ok: false, error: "尝试次数过多，请一分钟后再试" },
            { status: 429 },
        );
    }

    try {
        const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
        const action = String(body.action ?? "");
        const g = gate();

        // —— 解锁：验一般密码或通用密码 ——
        if (action === "unlock") {
            const password = String(body.password ?? "");
            if (!password) return badRequest("请输入密码");
            const r = await matchesAny(password);
            if (!r.ok) {
                recordFail(userId);
                return NextResponse.json({ ok: false, error: "密码不正确" }, { status: 401 });
            }
            clearFails(userId);
            return NextResponse.json({ ok: true, isMaster: r.isMaster });
        }

        // —— 修改"一般密码"：原件可以是两个密码中的任意一个 ——
        if (action === "change") {
            const oldPassword = String(body.oldPassword ?? "");
            const newPassword = String(body.newPassword ?? "");
            if (!oldPassword) return badRequest("请输入原密码");
            if (newPassword.length < 6) return badRequest("新密码至少 6 位");

            const r = await matchesAny(oldPassword);
            if (!r.ok) {
                recordFail(userId);
                return NextResponse.json({ ok: false, error: "原密码不正确" }, { status: 401 });
            }
            clearFails(userId);
            const passwordHash = await bcrypt.hash(newPassword, 10);
            updateAppConfig({ aiGate: { ...g, passwordHash } });
            logger.info({ userId }, "ai-gate password changed");
            return NextResponse.json({ ok: true });
        }

        // —— 开关 ——
        if (action === "enable" || action === "disable") {
            const password = String(body.password ?? "");
            const newPassword = String(body.newPassword ?? "");

            /**
             * 打开保护时**必须出示通用密码**（或已设置的一般密码）。
             * 为什么：开关在页面里 ⇒ 若不带校验，孩子可以自己设个密码把家长锁在外面。
             * 通用密码永不变 ⇒ 家长永远能开门。这是一个刻意的偏离，写在这里备查。
             */
            if (!password) {
                return badRequest(
                    action === "enable" ? "启用保护需要输入通用密码" : "关闭保护需要输入密码",
                );
            }
            const r = await matchesAny(password);
            if (!r.ok) {
                recordFail(userId);
                return NextResponse.json({ ok: false, error: "密码不正确" }, { status: 401 });
            }
            clearFails(userId);

            if (action === "enable") {
                const next: GateConfig = { ...g, enabled: true };
                if (newPassword) {
                    if (newPassword.length < 6) return badRequest("密码至少 6 位");
                    next.passwordHash = await bcrypt.hash(newPassword, 10);
                }
                if (!next.passwordHash) return badRequest("请先设置一般密码");
                updateAppConfig({ aiGate: next });
            } else {
                updateAppConfig({ aiGate: { ...g, enabled: false } });
            }
            logger.info({ userId, action }, "ai-gate toggled");
            return NextResponse.json({ ok: true });
        }

        return badRequest("Unknown action");
    } catch (error) {
        logger.error({ error }, "ai-gate failed");
        return internalError("Failed to update AI gate");
    }
}
