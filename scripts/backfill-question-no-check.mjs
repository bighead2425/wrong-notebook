/**
 * 【2026-12-08】把已经存在的 13 位题号补上校验位（→ 14 位）。
 *
 * 为什么要迁移：新录入的题自带校验位，但已有 7 道题还是 13 位。
 * 不统一的话，同一批纸上"有的能校验、有的不能"，很别扭。
 *
 * 关键约束：**旧纸已经印出去了**，上面的二维码是旧号。
 * 所以改名时同时把旧号写进 `legacySource`，查题接口会用它兜底 —— 旧纸照样能回录。
 *
 * 幂等：已经是 14 位的跳过；重复跑不会重复加校验位。
 *
 * 校验算法必须与 `src/lib/question-no.ts` 完全一致（ISO 7064 MOD 37-2）。
 * 那边改算法，这里要同步改（脚本无法 import TS）。
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** 13 位旧号：2 字母 + 8 日期 + 3 流水 */
const CODE13 = /^[A-Z]{2}\d{11}$/;

function checkChar(base13) {
    let p = 36;
    for (const ch of base13) {
        const v = ALPHABET.indexOf(ch.toUpperCase());
        if (v < 0) throw new Error(`非法字符：${ch}`);
        p = ((p + v) * 2) % 37;
    }
    const idx = (((19 - p) % 37) + 37) % 37;
    return ALPHABET[idx];
}

/**
 * 用**原生 SQL** 跑，不依赖 Prisma 客户端是否认识新字段。
 *
 * 为什么：迁移只改了库结构，而运行中的镜像里 Prisma 客户端是**打包时生成的**，
 * 它还认为 ErrorItem 没有 legacySource —— 用客户端 API 会直接报 Unknown field。
 * 用 raw SQL 就能在旧镜像里完成改名，不用等新镜像。
 */
async function main() {
    const rows = await prisma.$queryRawUnsafe(
        'SELECT id, source FROM ErrorItem WHERE source IS NOT NULL'
    );
    let changed = 0;
    for (const it of rows) {
        const old = String(it.source || "").trim().toUpperCase();
        if (!CODE13.test(old)) continue; // 非题号（如"期末试卷"）不动

        const next = old + checkChar(old);
        await prisma.$executeRawUnsafe(
            'UPDATE ErrorItem SET source = ?, legacySource = ? WHERE id = ?',
            next, old, it.id
        );
        await prisma.$executeRawUnsafe('UPDATE PrintJob SET questionNo = ? WHERE questionNo = ?', next, old);
        await prisma.$executeRawUnsafe('UPDATE ReviewVolumeItem SET itemNo = ? WHERE itemNo = ?', next, old);
        await prisma.$executeRawUnsafe('UPDATE Insight SET errorItemNo = ? WHERE errorItemNo = ?', next, old);
        console.log(`  ${old} → ${next}（旧号留作 legacySource）`);
        changed++;
    }
    console.log(`完成：${changed} 道题已加校验位；其余 ${rows.length - changed} 道不是 13 位题号，未动`);
}

main()
    .catch((e) => {
        console.error(e);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
