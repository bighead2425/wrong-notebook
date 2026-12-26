/**
 * 【2026-12-26】题号分配（服务端，碰数据库）。
 *
 * 把「查今天已有的题号 → 取最大流水 + 1」收在一处，`GET next-question-no`（预览）
 * 与 `POST /api/error-items`（真正创建）共用，避免两边算法再分叉。
 */

import { prisma } from "@/lib/prisma";
import { formatQuestionNo, nextDailySerialFromExisting } from "@/lib/question-no";

export async function allocateNextQuestionNo(
    userId: string,
    code: string,
    dateStamp: string,
): Promise<{ questionNo: string; serial: number }> {
    const upperCode = code.toUpperCase();
    const prefix = `${upperCode}${dateStamp}`;
    const rows = (await prisma.errorItem.findMany({
        where: {
            userId,
            OR: [{ source: { startsWith: prefix } }, { legacySource: { startsWith: prefix } }],
        },
        select: { source: true, legacySource: true },
    })) ?? [];

    const serial = nextDailySerialFromExisting(
        rows.flatMap((r) => [r.source, r.legacySource]),
        upperCode,
        dateStamp,
    );
    return { questionNo: formatQuestionNo(upperCode, dateStamp, serial), serial };
}
