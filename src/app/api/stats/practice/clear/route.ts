import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authOptions } from "@/lib/auth";
import { getServerSession } from "next-auth";
import { unauthorized, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";

import { resolveDataUser } from "@/lib/data-owner";
const logger = createLogger('api:stats:practice:clear');

export async function DELETE(req: Request) {
    const session = await getServerSession(authOptions);

    if (!session || !session.user) {
        return unauthorized();
    }

    /**
     * 【2026-11-22】共享数据：统计/记录一律落在"数据主人"名下，
     * 不再按"登录的人"分（单实例=一个孩子，见 lib/data-owner.ts）。
     */
    const owner = await resolveDataUser(session);
    if (!owner) return unauthorized("Authentication required");
    const userId = owner.id;

    try {
        const result = await prisma.practiceRecord.deleteMany({
            where: { userId },
        });

        return NextResponse.json({
            message: "Practice history cleared successfully",
            count: result.count
        });
    } catch (error) {
        logger.error({ error }, 'Error clearing practice stats');
        return internalError("Failed to clear stats");
    }
}
