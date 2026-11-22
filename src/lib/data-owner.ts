import { prisma } from "@/lib/prisma";
import { getAppConfig } from "@/lib/config";
import { createLogger } from "@/lib/logger";

const logger = createLogger("data-owner");

/**
 * 【2026-11-22 空空的新模型】**一个软件 = 一个孩子；题属于软件，不属于某个账号。**
 *
 * 他原话的意思：
 *   "不同孩子用不同软件；同一个软件里所有账号权限一样、看到的题也一样。
 *    用 victor@2010 标记每道题是哪个用户，事实上是无意义的。"
 *
 * ── 为什么需要这个模块 ─────────────────────────────────────────────
 *
 * 全项目 60 多处接口都是这个开头：
 *
 *     let user;
 *     if (session?.user?.email) {
 *         user = await prisma.user.findUnique({ where: { email: session.user.email } });
 *     }
 *
 * 它是"按登录人取数据"的总闸。要让所有人看到同一份数据，**改这一个闸就够了**：
 * 让它返回"这个实例的数据主人"，而不是"登录的人"。所有下游的 `userId` 过滤
 * 一个字都不用动 —— 大家过滤到的是同一个人。
 *
 * ── 谁是"数据主人" ─────────────────────────────────────────────────
 *
 * **由配置里的 `dataOwnerEmail` 显式指定**（部署时写入 `config/app-config.json`）。
 * 不填 ⇒ 退回"按登录人取"（等价于改造前的行为，分人）。
 *
 * 为什么不用"猜最早创建的账号"：那个推断在"删号/换号/迁移"时会悄悄改变指向，
 * 而这是全站数据的归属 —— 宁可让人在部署时写一行，也不要它自己猜。
 *
 * ⚠️ 这是**服务端专用**模块（`lib/config` 碰 fs），别在客户端组件里 import。
 * ⚠️ 每个实例（每个孩子一个 Docker）都要在配置里点名自己的主人。
 */

export interface DataUser {
    id: string;
    email: string;
    name: string | null;
    role: string;
    educationStage: string | null;
    enrollmentYear: number | null;
    gradeTerm: string | null;
}

type SessionLike = { user?: { email?: string | null } } | null | undefined;

/** 解析用户时要带的字段：够 analyze（年级）等场景用，别少 */
const SELECT = {
    id: true,
    email: true,
    name: true,
    role: true,
    educationStage: true,
    enrollmentYear: true,
    gradeTerm: true,
} as const;

/**
 * 解析"这次请求该用哪个账号的数据"。
 *
 * @param session `getServerSession(authOptions)` 的结果
 * @returns 数据主人；未配置主人时退回登录人；都没登录返回 null
 */
export async function resolveDataUser(session: SessionLike): Promise<DataUser | null> {
    const ownerEmail = (getAppConfig().dataOwnerEmail || "").trim();
    const email = ownerEmail || session?.user?.email;
    const sid = (session?.user as { id?: string; role?: string } | undefined)?.id;

    if (!email) return sid ? { id: sid, email: "", name: null, role: "user", educationStage: null, enrollmentYear: null, gradeTerm: null } : null;

    try {
        const user = await prisma.user.findUnique({
            where: { email },
            select: SELECT,
        });
        if (user) return user;
    } catch (error) {
        /**
         * 取不到档案（数据库抖动、或测试里没有这张表的替身）⇒ **退回会话身份**，
         * 不让整站 500。宁可这一次按登录人取数据，也不要整页打不开。
         */
        logger.warn({ error, email }, "resolveDataUser lookup failed, falling back to session identity");
    }

    if (!sid) return null;
    return {
        id: sid,
        email,
        name: null,
        role: "user",
        educationStage: null,
        enrollmentYear: null,
        gradeTerm: null,
    };
}
