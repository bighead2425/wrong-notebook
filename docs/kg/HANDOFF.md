> ⚠️ **【2026-12-23 提示】本文件写于 2026-12-05，线上版本/数据规模/北师大映射等均已变化；最新交接请看 `docs/handoff-nas-workbuddy/`。本文只作历史参考。**

# 知识图谱模块 · 交接说明（2026-12-05）

> 用途：换模型/换人接手时，先读这一页，不要重新猜。
> 当前线上：**custom-v192**，commit `ea1902e`。

## 一、这套东西从哪来

数据来自开源项目 **cn-math-taxonomy**（`https://github.com/xiaoyang111222/cn-math-taxonomy`），
许可 **CC BY-NC 4.0**（署名·非商业）。本实例是家庭自用，**没有复制它的代码**——
它的站点源码已转私有仓库，诊断引擎是按公开文档描述的规则**自研实现**的。

数据本体（4068 点 / 6429 边 / 16419 题 / 972 课标 / 5 个版本映射）**不进 git、不进镜像**，
放在 NAS `/vol2/1000/dockerssd/data/kg`，容器里挂在 `/app/data/kg`。

## 二、已经做完的

| 阶段 | 内容 | 关键文件 |
|---|---|---|
| P0 数据 | 7 张 `Kg*` 表 + 导入器（先校验后写、幂等、记 checksum） | `scripts/import-kg.mjs`、`prisma/schema.prisma` |
| P1 图谱页 | `/kg`：学科/年级/版本三个下拉、章节列表、SVG 先修图（hard 实线 / soft 虚线）、节点详情 | `src/app/kg/page.tsx`、`src/components/kg/graph.tsx`、`quick-filters.tsx` |
| P1 教材版本 | 人教版（图谱自带章节）/ 北师大版（自家目录，已核对 31 条） | `KgEdition`、`KgEditionEntry`、`docs/kg/beishida-grade5-mapping.md` |
| P2 练习 | `/kg/practice?topic=...`：4 题按 basic→challenge，选项/数值判分 | `src/app/kg/practice/page.tsx`、`components/kg/quiz.tsx` |
| P2 诊断 | 自研引擎（纯函数）+ 6 条测试 + 会话落库 + 报告页 | `src/lib/kg/diagnose.ts`、`diagnose-service.ts`、`src/app/kg/diagnose/page.tsx` |

诊断规则：连对 3 题判掌握并推断 **hard 祖先**；答错先补 basic 确认题；确认仍错 → 薄弱并沿
**hard 先修**回溯找根因；确认对 → 不稳。实测「梯形面积」全答错可一路追到「2～6 的乘法口诀」。

## 三、没做完的（按优先级）

1. **练习不落库**：`kg/practice` 是纯前端判分，`KgAttempt` 里只有诊断流水（`source=diagnose`）。
   接法：加一个 `POST /api/kg/practice/attempt`，写 `KgAttempt(source='practice')`。
2. **掌握度没有聚合**：目前只有“单次诊断结论”，没有“这个知识点现在的掌握程度”。
   建议按 `KgAttempt` 最近 N 条 + 诊断状态算一个展示用的等级（**只展示，不回写题目状态机**）。
3. **未接任务台**：诊断出的根因不会进入“今天该练”。
4. **北师大映射还差 21 条**：见 `docs/kg/beishida-grade5-mapping.md` 的“待确认”表，
   需要对照课本目录确认单元归属；不确定的**不要写**。
5. **其他版本未放开**：沪教/苏教/译林/山东上游只有单元级对照，节点归属不全，选择器里先不放。
6. **报告页偏窄**：`/kg/diagnose` 用的是 `max-w-2xl`，两列信息偏挤，可放宽到 `3xl`。

## 四、改这个模块时必须知道的规则

- **判分在服务端**：题目视图不带 `answer`；客户端只提交所选/所写（`/api/kg/diagnose/answer`）。
- **引擎不碰 Prisma**：`lib/kg/diagnose.ts` 是纯函数，改规则先改测试
  （`src/__tests__/unit/kg-diagnose.test.ts`，6 条行为护栏）。
- **数据范围**：诊断只加载目标点的 hard 先修闭包（≤60 点），不要把全库读进内存。
- **教材映射宁缺勿滥**：自动按名字匹配只有 19/52 且有错配（分数的意义→百分数的意义），
  不要恢复“全自动匹配”。
- **图谱页跳转必须带 `edition`**：曾经漏参数导致点节点掉回人教版（`0a24c6d`）。
- **SVG 里不要用原生 `<a href>`**：会整页刷新、背景树影重挂（已改客户端 `router.push`）。
- 数据许可：新增任何导出/公开分发前，先看 `docs/KNOWLEDGE-GRAPH-NOTICE.md`。

## 五、部署方式（国内网络已解决）

- 构建：GitHub Actions → Manual Docker Build & Publish（tag 写 `custom-vNNN`）
- 镜像双推：GHCR + **阿里云 ACR**（`crpi-29lhg8v657xtw9n7.cn-beijing.personal.cr.aliyuncs.com/bighead2425/wrong-notebook`）
- NAS `docker-compose.yml` 已指向 ACR，watchtower 每 5 分钟自动更新（约 2 分钟生效）
- 数据导入（换数据版本时手动执行一次）：
  `docker exec -w /app -e KG_DATA_DIR=/app/data/kg wrong-notebook node scripts/import-kg.mjs`

## 六、验证入口

- 图谱：`/kg?subject=math&grade=5`（人教版）、`/kg?subject=math&grade=5&edition=beishida_math`（北师大）
- 练习：`/kg/practice?topic=<知识点 id>`
- 诊断：`/kg/diagnose?target=<知识点 id>`
- 数据核对：`KgMeta`（版本/校验和/条数）、`KgDiagSession`、`KgAttempt`
