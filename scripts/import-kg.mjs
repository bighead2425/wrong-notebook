#!/usr/bin/env node
/**
 * 知识图谱导入器（P0）
 *
 * 数据来源：https://github.com/xiaoyang111222/cn-math-taxonomy
 * 许可：CC BY-NC 4.0（署名·非商业）。本家庭实例仅用于非商业用途。
 *
 * 用法：
 *   KG_DATA_DIR=/path/to/data node scripts/import-kg.mjs
 *   默认读取 ./data/kg（本地）或 /app/data/kg（容器）
 *
 * 设计：
 *   · **先校验、后写入**：重复 id、悬空边、环，任何一项不合格就整体中止；
 *   · **幂等**：每次导入先清空 Kg* 再重建（图谱是外部派生数据，不做增量合并）；
 *   · 导入后在 KgMeta 记录版本、校验和与条数 —— 出问题先看它。
 */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, basename } from "node:path";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const DIR = process.env.KG_DATA_DIR || (existsSync("./data/kg") ? "./data/kg" : "/app/data/kg");

function readJson(name) {
  return JSON.parse(readFileSync(join(DIR, name), "utf8"));
}

function sha256(text) {
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

function fail(msg) {
  console.error(`✗ 校验失败：${msg}`);
  process.exit(1);
}

function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

async function main() {
  console.log(`[kg] 数据目录：${DIR}`);

  const topics = readJson("topics.json");
  const deps = readJson("dependencies.json");
  const questions = readJson("questions.json");
  const standardsRaw = readJson("cn-curriculum-standards.json");

  /* ---------------- 1. 校验 ---------------- */
  const ids = new Set();
  for (const t of topics) {
    if (!t.id) fail(`知识点缺 id：${JSON.stringify(t).slice(0, 80)}`);
    if (ids.has(t.id)) fail(`知识点 id 重复：${t.id}`);
    ids.add(t.id);
  }

  const edgeSeen = new Set();
  for (const e of deps) {
    if (!ids.has(e.topicId) || !ids.has(e.prerequisiteId)) {
      fail(`先修边端点不存在：${e.topicId} ← ${e.prerequisiteId}`);
    }
    if (e.topicId === e.prerequisiteId) fail(`先修边自环：${e.topicId}`);
    const k = `${e.topicId}<${e.prerequisiteId}`;
    if (edgeSeen.has(k)) fail(`先修边重复：${k}`);
    edgeSeen.add(k);
  }

  /* 环检测：Kahn 拓扑排序 */
  {
    const indeg = new Map();
    const adj = new Map();
    for (const id of ids) {
      indeg.set(id, 0);
      adj.set(id, []);
    }
    for (const e of deps) {
      adj.get(e.prerequisiteId).push(e.topicId);
      indeg.set(e.topicId, (indeg.get(e.topicId) || 0) + 1);
    }
    const q = [...ids].filter((id) => indeg.get(id) === 0);
    let seen = 0;
    while (q.length) {
      const id = q.pop();
      seen++;
      for (const next of adj.get(id)) {
        indeg.set(next, indeg.get(next) - 1);
        if (indeg.get(next) === 0) q.push(next);
      }
    }
    if (seen !== ids.size) fail(`先修图存在环（可排序 ${seen}/${ids.size}）`);
  }

  const qIds = new Set();
  for (const q of questions) {
    if (!q.id) fail("题目缺 id");
    if (qIds.has(q.id)) fail(`题目 id 重复：${q.id}`);
    qIds.add(q.id);
    if (!ids.has(q.topicId)) fail(`题目指向不存在的知识点：${q.topicId}`);
  }

  console.log(
    `[kg] 校验通过：知识点 ${topics.length}，先修边 ${deps.length}，题目 ${questions.length}`,
  );

  /* ---------------- 2. 清空 ---------------- */
  await prisma.$transaction(async (tx) => {
    await tx.kgEditionEntry.deleteMany();
    await tx.kgEdition.deleteMany();
    await tx.kgStandard.deleteMany();
    await tx.kgQuestion.deleteMany();
    await tx.kgEdge.deleteMany();
    await tx.kgTopic.deleteMany();
  });

  /* ---------------- 3. 写入知识点 ---------------- */
  const topicRows = topics.map((t) => ({
    id: t.id,
    name: t.name || "(未命名)",
    subject: t.subject || "math",
    grade: Number(t.grade ?? 1),
    semester: t.semester ?? null,
    chapter: t.chapter ?? null,
    lesson: t.lesson ?? null,
    domain: t.domain ?? null,
    type: t.type ?? null,
    description: t.description ?? null,
    masteryCriteria: t.mastery_criteria ? JSON.stringify(t.mastery_criteria) : null,
    standards: t.standards ? JSON.stringify(t.standards) : null,
    diagnosticQuestion: t.diagnostic_question ? JSON.stringify(t.diagnostic_question) : null,
    external: Boolean(t.external),
    source: t.source || "upstream",
  }));
  for (const part of chunk(topicRows, 500)) await prisma.kgTopic.createMany({ data: part });
  console.log(`[kg] 知识点写入 ${topicRows.length}`);

  /* ---------------- 4. 写入先修边 ---------------- */
  const edgeRows = deps.map((e) => ({
    topicId: e.topicId,
    prerequisiteId: e.prerequisiteId,
    strength: e.strength === "soft" ? "soft" : "hard",
    reason: e.reason ?? null,
  }));
  for (const part of chunk(edgeRows, 500)) await prisma.kgEdge.createMany({ data: part });
  console.log(`[kg] 先修边写入 ${edgeRows.length}`);

  /* ---------------- 5. 写入题目 ---------------- */
  const questionRows = questions.map((q) => ({
    id: q.id,
    topicId: q.topicId,
    difficulty: q.difficulty || "standard",
    type: q.type || "choice",
    prompt: q.prompt || "",
    answer: String(q.answer ?? ""),
    explanation: q.explanation ?? null,
    verify: q.verify ?? null,
    choices: Array.isArray(q.choices) ? JSON.stringify(q.choices) : null,
    figure: q.figure ?? null,
    hideChoiceText: Boolean(q.hideChoiceText),
  }));
  for (const part of chunk(questionRows, 500)) await prisma.kgQuestion.createMany({ data: part });
  console.log(`[kg] 题目写入 ${questionRows.length}`);

  /* ---------------- 6. 写入课标 ---------------- */
  const stdItems = Array.isArray(standardsRaw) ? standardsRaw : standardsRaw.items || [];
  const stdRows = stdItems.map((s) => ({
    id: s.id,
    domain: s.domain ?? null,
    section: s.section ?? null,
    clause: s.clause ?? null,
    text: s.text ?? null,
    ref: s.page_or_ref ?? null,
    verbatim: Boolean(s.verbatim),
  }));
  for (const part of chunk(stdRows, 500)) await prisma.kgStandard.createMany({ data: part });
  console.log(`[kg] 课标条目写入 ${stdRows.length}`);

  /* ---------------- 7. 教材版本映射 ---------------- */
  let editionCount = 0;
  let entryCount = 0;
  const mapDir = join(DIR, "mappings");
  if (existsSync(mapDir)) {
    for (const f of readdirSync(mapDir)) {
      if (!f.endsWith(".json") || f.includes("example")) continue;
      const m = JSON.parse(readFileSync(join(mapDir, f), "utf8"));

      /**
       * 【2026-12-05】映射文件有两种格式，都要认：
       *   ① 旧：{ edition, label, status, source, entries: [ {topicId, grade, term:"上"|"下", unit, chapter} ] }
       *   ② 新（2026-11 起）：{ version, subject, stage, label, status, source, entries: { "<topicId>": {grade, term:1|2, unit, chapter} } }
       * 原来只认 ①，遇到 ② 会整份跳过 —— 上游新增的沪教/沪科技/中图映射全被丢掉。
       */
      const editionId = m.edition || f.replace(/\.json$/i, "");
      const rawEntries = Array.isArray(m.entries)
        ? m.entries
        : m.entries && typeof m.entries === "object"
          ? Object.entries(m.entries).map(([topicId, v]) => ({ topicId, ...(v || {}) }))
          : null;
      if (!rawEntries) continue;
      const termOf = (t) => (t === 1 || t === "上" ? "上" : t === 2 || t === "下" ? "下" : String(t ?? ""));
      // 从 entries 推断学科（文件名含 english 即英语，否则默认沿用 label 里的学科）
      /**
       * 【2026-12-05】学科从文件名推断。
       * 上游 2026-12 起新增了化学、地理、生物等映射；原来只认 english/physics，
       * 其余一律当数学 ⇒ 化学/地理映射会被整批写进数学，难查且污染数据。
       */
      const subject = /english|yilin/i.test(f)
        ? "english"
        : /physics|hukeji/i.test(f)
          ? "physics"
          : /chemistry/i.test(f)
            ? "chemistry"
            : /geography|zhongtu/i.test(f)
              ? "geography"
              : /biology/i.test(f)
                ? "biology"
                : /chinese/i.test(f)
                  ? "chinese"
                  : /history/i.test(f)
                    ? "history"
                    : /morality|politics/i.test(f)
                      ? "morality"
                      : "math";
      const subjectFromFile = typeof m.subject === "string" && m.subject ? m.subject : null;
      await prisma.kgEdition.upsert({
        where: { id: editionId },
        create: {
          id: editionId,
          label: m.label || editionId,
          subject: subjectFromFile || subject,
          status: m.status || "draft",
          source: m.source?.slice(0, 500) ?? null,
        },
        update: {
          label: m.label || editionId,
          subject: subjectFromFile || subject,
          status: m.status || "draft",
          source: m.source?.slice(0, 500) ?? null,
        },
      });
      editionCount++;
      const rows = rawEntries
        .filter((e) => ids.has(e.topicId))
        .map((e) => ({
          editionId,
          topicId: e.topicId,
          grade: Number(e.grade ?? 1),
          term: termOf(e.term),
          unit: e.unit ?? null,
          chapter: e.chapter ?? null,
        }));
      for (const part of chunk(rows, 500)) {
        await prisma.kgEditionEntry.createMany({ data: part }).catch(async () => {
          // 唯一约束冲突：逐条 upsert，保证重复导入不炸
          for (const r of part) {
            await prisma.kgEditionEntry.upsert({
              where: {
                editionId_topicId_grade_term: {
                  editionId: r.editionId,
                  topicId: r.topicId,
                  grade: r.grade,
                  term: r.term ?? "",
                },
              },
              create: r,
              update: { unit: r.unit, chapter: r.chapter },
            });
          }
        });
      }
      entryCount += rows.length;
      console.log(`[kg] 版本 ${m.edition}（${m.status || "draft"}）：${rows.length} 条`);
    }
  }

  /* ---------------- 8. 元信息 ---------------- */
  const checksum = sha256(
    [topics, deps, questions, standardsRaw].map((x) => JSON.stringify(x)).join(""),
  );
  const meta = {
    dataVersion: process.env.KG_VERSION || basename(DIR),
    checksum,
    counts: JSON.stringify({
      topics: topicRows.length,
      edges: edgeRows.length,
      questions: questionRows.length,
      standards: stdRows.length,
      editions: editionCount,
      entries: entryCount,
    }),
  };
  await prisma.kgMeta.upsert({
    where: { id: "kg" },
    create: { id: "kg", ...meta },
    update: meta,
  });

  console.log(`[kg] 完成：${JSON.stringify(meta)}`);
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error("[kg] 导入失败：", e.message);
  await prisma.$disconnect();
  process.exit(1);
});
