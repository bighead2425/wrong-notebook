/**
 * 题号（source）生成工具
 *
 * 题号格式：<学科2字简拼大写> + <8位录入日期 YYYYMMDD> + <3位当日流水>
 * 示例：SX20260912001 表示 数学 + 2026-09-12 + 当天第1题
 *
 * 设计说明（Q2 / 5.4 / 5.5）：
 * - 学科简拼统一**大写**（旧版小写 sx，已按 Q2 改）。
 * - 学科码**直接读 Notebook.subject**（subjectKey），不再从显示名反推——
 *   旧版 inferSubjectFromName 依赖名字里必须含学科词，太脆弱。
 * - 当日流水为该用户当天已录入错题数 + 1（跨学科统一计数）。
 * - 题号后续将作为文件名 / 二维码地址，用于扫描打开 NAS 上的错题页。
 */

// subjectKey（Notebook.subject）-> 2 字简拼（大写）
const SUBJECT_CODE_MAP: Record<string, string> = {
    math: "SX",      // 数学
    english: "YY",   // 英语
    chinese: "YW",   // 语文
    physics: "WL",   // 物理
    chemistry: "HX", // 化学
    biology: "SW",   // 生物
    politics: "ZZ",  // 政治
    history: "LS",   // 历史
    geography: "DL", // 地理
    other: "OT",     // 其他
};

const FALLBACK_CODE = "OT"; // 其他 / 未识别

/**
 * 全部合法的题号前缀（10 个学科简拼）。
 *
 * 【2026-10-04】扫码/回录要用它判定"扫到的这两字母到底是不是题号前缀" ——
 * `RE…`（复练卷）/ `BU…`（积累纸）不是题号，只认这 10 个，避免把卷号误当题号。
 * 与 `SUBJECT_CODE_MAP` 同源，改一处即可（见本文件头"拼法只允许一处实现"）。
 */
export const QUESTION_NO_PREFIXES: readonly string[] = Object.values(SUBJECT_CODE_MAP);

/**
 * 反查：2 字简拼 → subjectKey（`SX` → `math`）。
 * 【2026-09-30】复练卷页要按**学科**筛卷，而卷只存了题号 ⇒ 从题号前缀反推学科。
 * 认不出就返回 `other`（与生成时的兜底同一个值，**不猜**）。
 */
export function codeToSubjectKey(code: string | null | undefined): string {
    if (!code) return "other";
    const up = code.trim().toUpperCase();
    for (const [key, c] of Object.entries(SUBJECT_CODE_MAP)) {
        if (c === up) return key;
    }
    return "other";
}

/**
 * 将学科 key 转为 2 字简拼（大写）。无法识别时返回 "OT"。
 */
export function subjectKeyToCode(subjectKey: string | null | undefined): string {
    if (!subjectKey) return FALLBACK_CODE;
    // 兼容历史小写 key 与中文名：统一小写化后再查表
    return SUBJECT_CODE_MAP[subjectKey.toLowerCase().trim()] || FALLBACK_CODE;
}

/**
 * 将学科中文名（如“小五上数学”）转为 2 字简拼（大写）。
 * ⚠️ 仅作兜底：新代码应直接读 Notebook.subject，不要用这个函数猜名字（5.5）。
 */
export function subjectNameToCode(subjectName: string | null | undefined): string {
    if (!subjectName) return FALLBACK_CODE;
    const lower = subjectName.toLowerCase();
    if (lower.includes("math") || lower.includes("数学")) return "SX";
    if (lower.includes("english") || lower.includes("英语")) return "YY";
    if (lower.includes("chinese") || lower.includes("语文")) return "YW";
    if (lower.includes("physics") || lower.includes("物理")) return "WL";
    if (lower.includes("chemistry") || lower.includes("化学")) return "HX";
    if (lower.includes("biology") || lower.includes("生物")) return "SW";
    if (lower.includes("politics") || lower.includes("政治")) return "ZZ";
    if (lower.includes("history") || lower.includes("历史")) return "LS";
    if (lower.includes("geography") || lower.includes("地理")) return "DL";
    return FALLBACK_CODE;
}

/**
 * 生成 8 位日期串 YYYYMMDD。
 */
export function formatDateStamp(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}${m}${d}`;
}

/* ===================== 校验位（2026-12-08） =====================
 *
 * 题号从 13 位变 14 位：`SX20261206001` → `SX20261206001Y`。
 * 算法：ISO 7064 MOD 37-2（IBAN 同一族），字符集 `0-9A-Z`。
 *   p = 36；逐字符 p = ((p + 值) * 2) mod 37；校验值 = (19 - p) mod 37。
 *
 * 为什么值得：AI/OCR 与手输都可能错一位。没有校验位时，"错一位但恰好是另一道
 * 存在的题"会把分析写到别人头上——比读不出来严重得多。
 * 检出能力（全量枚举）：单字符错误 100%，相邻换位 12/13。
 *
 * 兼容：13 位旧号继续有效（不做校验）；14 位必须校验通过。
 * ⚠️ 14 位校验失败时**不许截断成 13 位再查库**。
 */
const CHECK_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

function charValue(ch: string): number {
    const i = CHECK_ALPHABET.indexOf(ch.toUpperCase());
    if (i < 0) throw new Error(`题号里有非法字符：${ch}`);
    return i;
}

/** 13 位基础号的校验字符（0-9A-Z） */
export function questionNoCheckChar(base13: string): string {
    let p = 36;
    for (const ch of base13) p = ((p + charValue(ch)) * 2) % 37;
    /* JS 的 % 可能返回负数（19-p 最小是 -17）⇒ 必须再 +37 取正，否则查到 undefined */
    const idx = (((19 - p) % 37) + 37) % 37;
    return CHECK_ALPHABET[idx];
}

/** 14 位题号的校验是否通过；13 位（旧号）一律视为"无需校验" */
export function verifyQuestionNo(no: string): boolean {
    const s = no.trim().toUpperCase();
    if (s.length === 13) return true;
    if (s.length !== 14) return false;
    return questionNoCheckChar(s.slice(0, 13)) === s[13];
}

/**
 * 组合完整题号（含校验位）。serial 为当日流水（从 1 开始），自动补零到 3 位。
 *
 * serial 上限 999：再大就会和校验位在长度上冲突（无法区分第 14 位是流水还是校验）。
 * 对家庭使用足够；真到了 1000 题/天，应该换更长的编号方案，而不是悄悄截断。
 */
export function formatQuestionNo(code: string, dateStamp: string, serial: number): string {
    if (serial > 999) throw new Error("当日流水超过 999，题号方案需要升级（见 question-no.ts 注释）");
    const base = `${code}${dateStamp}${String(serial).padStart(3, "0")}`;
    return base + questionNoCheckChar(base);
}

/**
 * 【2026-12-26 修】从**已存在的题号**里算出当天下一笔流水（而不是用「今天建了几条 + 1」）。
 *
 * 为什么要改：条数法在硬删/清空后会倒退并复用旧号（今天建 001~005，硬删 004 后
 * 下一题又生成 005；清空后再建 001），旧纸上印的同一题号会扫到新题。
 * 这里改为扫描当天同前缀的已有号（13 位旧号、14 位新号都认，命中 legacySource 也算），
 * 取最大流水 + 1。调用方负责把「已有 source / legacySource」都传进来。
 */
export function nextDailySerialFromExisting(
    existingNumbers: readonly (string | null | undefined)[],
    code: string,
    dateStamp: string,
): number {
    const prefix = `${code.toUpperCase()}${dateStamp}`;
    let maxSerial = 0;
    for (const raw of existingNumbers) {
        const s = (raw ?? "").trim().toUpperCase();
        if (!s.startsWith(prefix)) continue;
        const rest = s.slice(prefix.length);
        // 流水固定 3 位；13 位旧号到这里就是末尾，14 位新号后面还跟着 1 位校验字符
        if (!/^\d{3}/.test(rest)) continue;
        const serial = Number(rest.slice(0, 3));
        if (Number.isFinite(serial) && serial > maxSerial) maxSerial = serial;
    }
    return maxSerial + 1;
}

/** 由已有题号算出下一个完整题号（14 位） */
export function nextQuestionNoFromExisting(
    existingNumbers: readonly (string | null | undefined)[],
    code: string,
    dateStamp: string,
): string {
    return formatQuestionNo(code.toUpperCase(), dateStamp, nextDailySerialFromExisting(existingNumbers, code, dateStamp));
}

/**
 * 计算某用户“今天 00:00”的 Date 对象（用于按天统计流水）。
 */
export function startOfToday(now: Date = new Date()): Date {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    return d;
}
