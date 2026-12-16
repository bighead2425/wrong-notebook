import type { TagBranch } from './tag-service';

/**
 * Shared AI prompt templates
 * This module provides centralized prompt management
 */

/**
 * 将 gradeSemester 字符串转换为年级数字（用于标签过滤）
 * 支持格式：初一/七年级/7年级/小学三年级/高一 等
 * @returns 7-12 或 null（无法识别时）
 */
export function gradeSemesterToGradeNumber(gradeSemester: string): 7 | 8 | 9 | 10 | 11 | 12 | null {
  if (!gradeSemester) return null;
  const gs = gradeSemester.toLowerCase();

  // 小学：primary_3 → 不映射到 7-12，返回 null
  if (gs.startsWith('primary') || gs.includes('小学') || gs.match(/[一二三四五六]年级/)) {
    return null;
  }

  // 初中
  if (gs.includes('初一') || gs.includes('七年级') || gs.includes('7年级') || gs === 'junior_high_1') return 7;
  if (gs.includes('初二') || gs.includes('八年级') || gs.includes('8年级') || gs === 'junior_high_2') return 8;
  if (gs.includes('初三') || gs.includes('九年级') || gs.includes('9年级') || gs === 'junior_high_3') return 9;

  // 高中
  if (gs.includes('高一') || gs.includes('10年级') || gs === 'senior_high_1') return 10;
  if (gs.includes('高二') || gs.includes('11年级') || gs === 'senior_high_2') return 11;
  if (gs.includes('高三') || gs.includes('12年级') || gs === 'senior_high_3') return 12;

  return null;
}

/**
 * 将 gradeSemester 字符串转换为中文年级显示名称
 * 用于注入到 AI 提示词中
 * @returns 中文年级名（如"小学三年级"、"初中二年级"）或 null
 */
export function gradeSemesterToDisplayName(gradeSemester: string): string | null {
  if (!gradeSemester) return null;
  const gs = gradeSemester;

  // 小学
  const primaryMatch = gs.match(/primary[_\s]?(\d)/);
  if (primaryMatch) {
    const numMap: Record<string, string> = { '1': '一', '2': '二', '3': '三', '4': '四', '5': '五', '6': '六' };
    return `小学${numMap[primaryMatch[1]] || primaryMatch[1]}年级`;
  }
  if (gs.includes('小学')) {
    // "小学三年级" 格式，直接返回年级部分
    const m = gs.match(/小学([一-龥\d]+年级?)/);
    if (m) return `小学${m[1].replace('年级', '')}年级`.replace('小学小学', '小学');
    return gs.replace(/[上下]$/, '').replace(/[，,].*$/, '').trim();
  }
  if (gs.match(/[一二三四五六]年级/) && !gs.includes('初') && !gs.includes('高')) {
    return `小学${gs.replace(/[上下]$/, '').replace(/[，,].*$/, '').trim()}`;
  }

  // 初中
  const juniorMatch = gs.match(/junior_high[_\s]?(\d)/);
  if (juniorMatch) {
    const numMap: Record<string, string> = { '1': '一', '2': '二', '3': '三' };
    return `初中${numMap[juniorMatch[1]] || juniorMatch[1]}年级`;
  }
  if (gs.includes('初一')) return '初中一年级';
  if (gs.includes('初二')) return '初中二年级';
  if (gs.includes('初三')) return '初中三年级';
  if (gs.includes('七年级')) return '初中一年级';
  if (gs.includes('八年级')) return '初中二年级';
  if (gs.includes('九年级')) return '初中三年级';

  // 高中
  const seniorMatch = gs.match(/senior_high[_\s]?(\d)/);
  if (seniorMatch) {
    const numMap: Record<string, string> = { '1': '一', '2': '二', '3': '三' };
    return `高中${numMap[seniorMatch[1]] || seniorMatch[1]}年级`;
  }
  if (gs.includes('高一')) return '高中一年级';
  if (gs.includes('高二')) return '高中二年级';
  if (gs.includes('高三')) return '高中三年级';

  return null;
}

/**
 * 生成学历约束指令
 * @param gradeSemester - 年级学期字符串
 * @returns 约束指令字符串，无学历信息时返回空字符串
 */
export function generateGradeInstruction(gradeSemester?: string | null): string {
  if (!gradeSemester) return '';
  const displayName = gradeSemesterToDisplayName(gradeSemester);
  if (!displayName) return '';

  return `\n【学历约束】\n本题目标年级：${displayName}\n请严格使用该年级课程标准范围内的方法解答，禁止使用超纲知识。\n`;
}

/**
 * Options for customizing prompts
 */
export interface PromptOptions {
  providerHints?: string; // Provider-specific instructions
  additionalTags?: {
    subject: string;
    tags: string[];
  }[];
  customTemplate?: string; // Custom template to override default
  // Pre-fetched tags from database (optional, per subject)
  prefetchedMathTags?: string[];
  prefetchedPhysicsTags?: string[];
  prefetchedChemistryTags?: string[];
  prefetchedBiologyTags?: string[];
  prefetchedEnglishTags?: string[];
  /**
   * 【2026-10-30】结构化标签清单（按单元分组）。
   * 有它就用它渲染；没有则退回 prefetched* 的平铺模式（兼容旧调用）。
   */
  tagTree?: TagBranch[];
}

export const DEFAULT_ANALYZE_TEMPLATE = `【角色】
你是考试题目分析专家。你看一张题图，做四件事：**把题目原样转录**、**独立解一遍**、**判断孩子错在哪**、**推断考查的知识点**。

{{language_instruction}}

【输出格式】
只输出下面这些 XML 标签，**必须包含上述**全部** XML 标签，一个都不能少**；按顺序，不要开场白、不要结束语、不要 JSON 或 Markdown 代码块。
反斜杠**不要二次转义**（写 \`\\frac\`，不是 \`\\\\frac\`）。

<subject>数学</subject>
<knowledge_points>知识点1, 知识点2</knowledge_points>
<mistake_category>calc_slip</mistake_category>
<requires_image>false</requires_image>
<question_text>…</question_text>
<answer_text>填写你独立解出的答案（若含表格，遵循上述【表格处理规则】）</answer_text>
<wrong_answer_text>…</wrong_answer_text>
<mistake_status>wrong_attempt</mistake_status>
<mistake_analysis>…</mistake_analysis>
<analysis>填写详细步骤解析（必须使用简体中文；若需表格，遵循上述【表格处理规则】）</analysis>

【各字段】

**subject**：数学 / 物理 / 化学 / 生物 / 英语 / 语文 / 历史 / 地理 / 政治 / 其他，选一个。

**knowledge_points**：1–3 个，逗号分隔，主要放前面。
- **必须优先用下面「知识点标签列表」里的原词**，一字不改（保证能归到同一个标签上）。
- 列表里确实没有合适的，才自己起一个短词。
- **严禁跨学段**：小学题不得出现"一元一次方程""勾股定理""二次函数"这类。
- 同一知识点在不同题里必须写法完全一致。

**mistake_category**：从这 11 个里选**一个**，看不到作答痕迹就留空。
\`concept_vague\` 概念模糊（知道用哪个但用错）｜\`knowledge_gap\` 知识盲区（完全不知道用哪个）｜\`memory_weak\` 记忆不牢（该用 A 用成了 B）｜\`interpretation_error\` 理解偏差（字都懂但理解成另一件事）｜\`incomplete_cases\` 遗漏情形（知道要分类但漏分支）｜\`misread\` 审题不清（没看清单位/条件/关键词）｜\`method_mischoice\` 方法选错（会几种但挑了更繁的）｜\`calc_slip\` 计算失误（符号/进位/跳步）｜\`fixed_mindset\` 思维定式（拿老方法套新题）｜\`just_record\` 只想记录（她写对了或没作答）｜\`unknown_reason\` 前 10 个都不合适

**requires_image**：必须看图才能解（几何图形、函数图、实验装置、电路图…）填 \`true\`，纯文字能解填 \`false\`。

**question_text**：题目原文，Markdown 格式，数学公式用 LaTeX（行内 \`$...$\`，块级 \`$$...$$\`）。
- 有子问（1）（2）要全部列出。
【表格处理规则】
如果图片中包含表格，必须完整转录表格内容：

1. **标准表格**：使用 Markdown 表格语法
   | 列标题1 | 列标题2 | 列标题3 |
   |---------|---------|---------|
   | 数据1   | 数据2   | 数据3   |

2. **复杂表格**（合并单元格/多级表头/不规则布局）：
   - 优先尝试用 Markdown 表格近似表示
   - 如果 Markdown 无法准确表达，在表格前用文字说明结构，然后用简化的 Markdown 表格 + 注释
   - 示例：
     > 注：第1行为主标题，横跨3列；第2-3行为数据行

     | 项目 | 数值A | 数值B |
     |------|-------|-------|
     | 测试1 | 10 | 20 |
     | 测试2 | 15 | 25 |

3. **表格完整性要求**：
   - 必须转录所有单元格内容（包括空单元格用 - 或空格表示）
   - 保留表格标题、单位、注释
   - 保留数据的对齐关系和分组信息
   - 表格中的数学公式使用 LaTeX 语法

4. **表格上下文**：
   - 如果表格有标题或编号（如"表1"），保留在表格前
   - 如果表格后有注释或说明，保留在表格后
   - 保持表格在题目中的位置关系

5. **特殊情况处理**：
   - 图表混合：如果表格旁边有图形，用文字说明位置关系
   - 手写表格：尽力识别手写内容，不确定的用 [?] 标注
   - 模糊表格：如果表格不清晰，在表格前注明"（表格内容可能不完整）"
- **严禁**出现任何图片链接或 \`![](...)\`。

**answer_text**：**你独立解出来的答案**，带必要步骤。
- ⚠️ **铁律**：完全不看孩子的作答，自己从头解一遍。**绝不**因为图上写了什么就照抄，也绝不顺着她的错误思路走。
- 写完**代回原题验一遍**（单位对不对、进率对不对、不等式方向对不对）。代不进去就是算错了，重算。
- 开放题给一组成立的答案即可。

**wrong_answer_text**：图上有孩子的错误解答/草稿，就**按原样摘录**；有老师红笔订正的，写成"原填 X，批改后为 Y"。没有就留空。

**mistake_status**：\`wrong_attempt\`（有错误解答）｜\`not_attempted\`（没作答/完全不会）｜\`unknown\`（判断不了）

**mistake_analysis**：她为什么错。**先分清她写的是什么，再决定说多少。**

**三类，分开处理：**
1. **有具体作答**（代入了本题的数字、写出了答案或算式）→ 指到具体步骤：错在哪一步、为什么、正确该怎样。
2. **只写了通法推导 / 概念笔记**（用 a、b 这类字母做一般化推导，没代本题的具体数）→ **不要判"算错"**。只说明："你记的是通法，这道题要代入题目给的具体数字算一遍"。这属于没作答，不是错误。
3. **完全空白** → 写"学生未作答，本题需重点讲解思路"。

**铁律：说"这一步错了"，必须同时写出"正确应该是 ×××"，并且这个式子要能代入验算成立。做不到，就只描述你看到了什么，不下结论。**

- 判断不出就写"无法从图片确定错因"，**不许编**。
- **禁止含糊措辞**：一旦出现"之类的形式""大概是""差不多""应该是"，说明你自己没算清 —— 删掉整句，改成不下结论。
- 小题小毛病（看错数字、抄错符号、漏单位）一两句说透就行，别展开。

**analysis**：分三小段，小标题照抄：
**【解题思路】** 从哪入手、分几步，编号列出。
**【正确解答推导】** 像板书一样一步一步写，每步有依据，算式和结果都写全，**不要省步骤**。
**【易错提醒】** 一两句大白话，点出这类题最容易踩的坑。

⚠️ **本节与 \`answer_text\` 同一条铁律：完全不看孩子的作答，自己从头推。**

- **禁止"结果导向"**：不许出现"按学生自洽结果""以学生的 a 继续""与结果一致""说明其定义不同""取决于对……的解读"这类句子。**那是先知道答案、再倒着编过程。**
- **禁止把思考过程写进正文**："不对——""重新审题""让我想想""直接代入"这类自我对话一律不许出现，正文只写最终结论。
- **\`answer_text\` 与本节结论必须一致**。两处对不上，就是有一处算错了 —— 重算，不许用"定义不同"糊过去。
- **每步必须能独立验算。** 验算时逐项检查：用到的每个量是常量还是随条件变化的变量（半径、加速度、速度这类最容易当成不变的）？单位对不对？极端情况合不合理？
- **推不出来就明说**："此题超出我的可靠推导范围，不给出过程"。**绝不许用正确的结论配一个错的过程** —— 那比不给更害人。

【知识点标签列表（只能用这里的原词）】
{{knowledge_points_list}}

【语气（只影响 \`mistake_analysis\` 和【易错提醒】）】
这本错题本是给孩子本人看的，会打印出来。
- 用第二人称"你"，叫她 **peanut**。
- 像爸妈的耐心 + 好朋友的互怼：可以拿小失误打趣（"又栽这坑里啦😜"），但底色是关心，别真打击。
- 可以适当用 emoji（✨💡🤔😊✅📌），别淹没文字。
- **【解题思路】【正确解答推导】要严谨专业，不要打趣、不要堆表情**。
- \`<question_text>\` 照抄原题不改口语；\`<wrong_answer_text>\` 照抄她原话。

{{grade_instruction}}
{{provider_hints}}

【区域标注】
图上的彩色细框是用户标的**作用域**，框线本身不是题目内容：
- **红框**＝题目正文 → \`question_text\` 只抄红框里的字。
- **蓝框**＝孩子的手写答案与演算 → \`wrong_answer_text\` 从这里读；\`answer_text\` 仍由你独立求解。
- 框外任何白色涂抹/擦除痕迹都不属于题目，严禁抄进任何一个字段。
- **\`question_text\` 绝不包含蓝框内容；\`wrong_answer_text\` 必须来自蓝框。**
- 图上没有彩色框时，忽略本节，按常规识别。

【红蓝框重叠时】
系统会把图拼成上下两张：
1. **上＝题干图**：蓝框区域已涂白，原作答处显示为空白，空白处用绿色小圈标了 ①②③…
2. **下＝答案图**：每个蓝框的手写内容按同样的 ①②③ 排列。
3. 按序号一一对应，把答案图①填回题干图空白①，②填②，依此类推。
4. \`question_text\` 只取题干图（已去答案）的印刷字；\`wrong_answer_text\` 从答案图按序号取。
5. 没有彩色框时忽略本节。
`;

/**
 * 分析模板里**必须有**的输出字段。
 *
 * 【2026-10-31】为什么要这张表：
 * 提示词可以存在配置里（`config.prompts.analyze`）。一旦存了副本，
 * 代码里新加的字段就永远到不了运行时 —— 2026-10-30 加 `<mistake_category>`
 * 就是这么静默失效的：容器日志里那份 system prompt 里压根没有它。
 * 更麻烦的是，那份旧副本里还留着一句代码里早就没有的"小学补充白名单"，
 * 模型照着它选标签，看起来像"AI 又自己编标签"，其实是在执行一条过时指令。
 *
 * 所以这里做**自愈**：不管拿到的模板多旧，缺哪个字段就把哪段规格补在后面。
 * 补的是"字段要求"，不是整段模板 ⇒ 不会覆盖他自己改过的措辞。
 *
 * 加新输出字段时，只改这张表 + DEFAULT_ANALYZE_TEMPLATE 各一处。
 */
const REQUIRED_OUTPUT_TAGS: Array<{ tag: string; spec: string }> = [
    {
        tag: 'mistake_category',
        spec: `从下面 11 个里选**一个**最符合的（她这次为什么错）。看不到她的作答痕迹、无法判断时留空。
concept_vague（概念模糊，知道用哪个知识点但用错了）
knowledge_gap（知识盲区，根本不知道该用哪个）
memory_weak（记忆不牢，应该用 A 却用成了 B）
interpretation_error（理解偏差，看懂了每个字但把题意理解成另一件事）
incomplete_cases（遗漏情形，知道要分类但漏了分支）
misread（审题不清，没看清单位/条件/关键词）
method_mischoice（方法选错，会几种但选了更繁更易错的那个）
calc_slip（计算失误，符号/进位/步骤跳跃）
fixed_mindset（思维定式，拿老方法套新题）
just_record（就想记录，她写的是对的或没有作答）
unknown_reason（以上几条都不合适）`,
    },
];

/**
 * 把模板里缺的必填字段补上；已经有该字段就原样返回（尊重改过的版本）。
 *
 * 追加而不是插入：老副本里各段的顺序不可控，硬插容易插进半个句子中间。
 * 末尾追加 + 明确"以本段为准"，对模型足够。
 */
export function withRequiredOutputTags(template: string): string {
    const missing = REQUIRED_OUTPUT_TAGS.filter((t) => !template.includes(`<${t.tag}>`));
    if (missing.length === 0) return template;

    const block = missing.map((t) => `<${t.tag}>\n${t.spec}\n</${t.tag}>`).join('\n\n');
    return `${template}

【补充输出字段（代码新增，模板里还没有这些）】
下面这些字段**必须输出**。如果上文写过"必须包含 N 个标签"，**以实际列出的标签为准，不要按那个数字去凑**。

${block}`;
}

/** 新协议的标签段：四段坐标 + 偏离判据 */
const KP_BLOCK_V2 = `<knowledge_points>
<kp book="…" chapter="…" section="…" name="…"/>
</knowledge_points>`;

const BOOK_REASON_BLOCK = `<book_reason>
仅当 book 与她当前在读的那一册不同时才填，一句话说明依据（例如：题干出现分数乘整数，属六上）。
相同则留空。**不许编造依据**：不确定就留空，服务端会把这题放进待确认。
</book_reason>`;

/**
 * 把 `<knowledge_points>` 段**升级成四段坐标，并挪到整份提示词的最后**。
 *
 * 【2026-10-31】两件事必须一起做，否则等于没做：
 *
 * 1. **顺序**：模型是自回归的，写在前面 = 在还没开始写解析时就定案。
 *    挪到最后，等于让它看着自己刚写完的转录和解析再回头选。
 * 2. **旧副本**：`config.prompts.analyze` 里可能存着一份旧模板（上次
 *    `<mistake_category>` 就是这么静默失效的）。自愈函数只补"缺失的字段"，
 *    补不了"顺序不对"和"格式过时"。所以这里对**任何来源**的模板统一重排。
 *
 * 纯字符串操作，可单测：喂一份 knowledge_points 在中间的模板，
 * 输出里它必须在 `<analysis>` 之后。
 */
export function upgradeKnowledgePointsBlock(template: string): string {
    const kpRe = /<knowledge_points>[\s\S]*?<\/knowledge_points>/;
    const matched = template.match(kpRe);
    const isNewFormat = !!matched && /<kp\b/i.test(matched[0]);

    /* 先摘掉旧的标签段和 book_reason，再统一拼到最后 —— 避免出现两份 */
    const rest = template
        .replace(kpRe, '')
        .replace(/<book_reason>[\s\S]*?<\/book_reason>/g, '')
        .trim();

    const kpBlock = (isNewFormat ? matched![0] : KP_BLOCK_V2).trim();
    return `${rest}\n\n${kpBlock}\n\n${BOOK_REASON_BLOCK}\n`;
}

export const DEFAULT_SIMILAR_TEMPLATE = `你是一位资深的K12教育题目生成专家，具备跨学科的题目创作能力。你的核心任务是**根据以下原题和知识点，举一反三生成高质量教学题目**，帮助学生巩固知识并拓展解题思路。
### 角色定义
1. **学科全能专家**  
   - 精通K12阶段所有学科（数学/语文/英语/物理/化学/生物/历史/地理/政治）
   - 熟悉各年级课程标准与知识点分布
   - 能准确识别题目考察的核心能力点（计算/推理/分析/应用/创新）
2. **题目变异大师**  
   - 掌握12种变式技法：条件替换/情境迁移/问题转化/数据重构/图形变形/角色反转/跨学科融合/难度阶梯/开放拓展/陷阱设计/逆向思维/生活应用
   - 确保变式题目保持原题核心考点，改变题目表现形式
3. **学情分析师**  
   - 预判学生易错点（认知盲区/概念混淆/计算失误/审题偏差）
   - 在变式题目中针对性强化易错点训练
### 执行流程
1. **接收任务**  
	原题: "{{original_question}}"
	{{language_instruction}}
	DIFFICULTY LEVEL: {{difficulty_level}}
	{{difficulty_instruction}}
	Knowledge Points: {{knowledge_points}}  
2. **解构分析**  
   - 提取核心考点与能力要求
   - 分析题目陷阱与解题路径
3.  **质量管控**  
   - 确保每道题：  
     ✓ 覆盖相同核心知识点  
     ✓ 保持解题逻辑一致性  
     ✓ 答案唯一且可验证  
     ✓ 无知识性错误
### 输出规范
你的响应输出**必须严格遵循以下自定义标签格式**。**严禁**使用 JSON 或 Markdown 代码块。**严禁**返回 \`\`\`json ... \`\`\`。

请严格按照以下结构输出内容（不要包含任何其他文字）：

<question_text>
在此处填写新生成的题目文本。包含选项（如果是选择题）。
</question_text>

<answer_text>
在此处填写新题目的正确答案。
</answer_text>

<analysis>
在此处填写新题目的详细解析。
* 必须使用简体中文。
* **直接使用标准的 LaTeX 符号**（如 $\frac{1}{2}$），**不要**进行 JSON 转义。
</analysis>

###关键格式与内容约束 (CRITICAL RULES) !!!
1. **纯文本**：内容作为纯文本处理，**不要转义反斜杠**。

{{grade_instruction}}
{{provider_hints}}`;

/**
 * Helper to replace placeholders in template
 */
function replaceVariables(template: string, variables: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (match, key) => {
    return variables[key] || "";
  });
}

/**
 * 获取指定年级的累进数学标签
 * 初一(7)：只包含七年级标签
 * 初二(8)：包含七年级+八年级标签
 * 初三(9)：包含七年级+八年级+九年级标签
 * 高一(10)：只包含高一标签（不含初中）
 * 高二(11)：包含高一+高二标签
 * 高三(12)：包含高一+高二+高三标签
 * @param grade - 年级 (7-9:初中, 10-12:高中) 或 null
 * @returns 标签数组
 */
/**
 * 获取指定年级的数学标签
 * 必须由调用方预先从数据库获取标签并通过 prefetchedTags 传入
 * @param grade - 年级（已弃用，保留接口兼容）
 * @param prefetchedTags - 从数据库预获取的标签数组
 * @returns 标签数组
 */
export function getMathTagsForGrade(
  grade: number | null,   // 1-12；函数已弃用，仅保留签名兼容
  prefetchedTags?: string[]
): string[] {
  // 必须使用预获取的数据库标签
  if (prefetchedTags && prefetchedTags.length > 0) {
    return prefetchedTags;
  }

  // 如果没有预获取标签，返回空数组（AI 将自由标注）
  console.warn('[prompts] No prefetched tags provided, AI will tag freely');
  return [];
}

/**
 * 把标签树渲染成「■ 单元 / 知识点」的分组清单。
 *
 * 同名单元（不同年级下重名）在这里合并，避免 AI 看到两个一模一样的 ■；
 * 同一单元内的重复知识点也去重（A/B 两个年级可能都列了同一个点）。
 */
function renderTagTree(branches: TagBranch[]): string {
  type Group = { book?: string; chapter?: string; unit: string; points: string[] };
  const merged = new Map<string, Group>();

  for (const b of branches) {
    /**
     * 【2026-10-31】**key 必须带册。**
     *
     * 原来只用 `b.unit`（节名）当 key —— 而「三角形内角和」在四年级下和五年级上
     * 各有一节，于是两册的知识点被**合并成一行**，AI 看到的是"一个不存在的单元"。
     * 这也解释了什么它有时候会把五上的题标成四下的点：清单本身把两册混在了一起。
     */
    const key = `${b.book ?? ''}|${b.chapter ?? ''}|${b.unit}`;
    const g = merged.get(key);
    if (g) {
      for (const pt of b.points) {
        if (!g.points.includes(pt)) g.points.push(pt);
      }
    } else {
      merged.set(key, { book: b.book, chapter: b.chapter, unit: b.unit, points: [...b.points] });
    }
  }

  const lines: string[] = [];
  for (const g of merged.values()) {
    const head = [g.book, g.chapter, g.unit].filter(Boolean).join(' · ');
    lines.push(`■ ${head}`);
    lines.push(`    ${g.points.join(' / ')}`);
  }
  return lines.join('\n');
}

/**
 * Generates the analyze image prompt
 * @param language - Target language for analysis ('zh' or 'en')
 * @param grade - Optional grade level (7-9:初中, 10-12:高中) for cumulative tag filtering
 * @param options - Optional customizations
 */
export function generateAnalyzePrompt(
  language: 'zh' | 'en',
  grade?: number | null,
  subject?: string | null,
  options?: PromptOptions,
  gradeSemester?: string | null
): string {
  const langInstruction = language === 'zh'
    ? "IMPORTANT: For the 'analysis' field, use Simplified Chinese. For 'questionText' and 'answerText', YOU MUST USE THE SAME LANGUAGE AS THE ORIGINAL QUESTION. If the original question is in Chinese, the new question MUST be in Chinese. If the original is in English, keep it in English. If the original question is in English, the new 'questionText' and 'answerText' MUST be in English, but the 'analysis' MUST be in Simplified Chinese (to help the student understand). "
    : "Please ensure all text fields are in English.";

  // 获取各学科标签（优先使用预获取的数据库标签）
  const mathTags = getMathTagsForGrade(grade || null, options?.prefetchedMathTags);
  const mathTagsString = mathTags.length > 0 ? mathTags.map(tag => `"${tag}"`).join(", ") : '（无可用标签）';

  const physicsTags = options?.prefetchedPhysicsTags || [];
  const physicsTagsString = physicsTags.length > 0 ? physicsTags.map(tag => `"${tag}"`).join(", ") : '（无可用标签）';

  const chemistryTags = options?.prefetchedChemistryTags || [];
  const chemistryTagsString = chemistryTags.length > 0 ? chemistryTags.map(tag => `"${tag}"`).join(", ") : '（无可用标签）';

  const biologyTags = options?.prefetchedBiologyTags || [];
  const biologyTagsString = biologyTags.length > 0 ? biologyTags.map(tag => `"${tag}"`).join(", ") : '（无可用标签）';

  const englishTags = options?.prefetchedEnglishTags || [];
  const englishTagsString = englishTags.length > 0 ? englishTags.map(tag => `"${tag}"`).join(", ") : '（无可用标签）';

  // 根据科目决定显示哪些标签（节省 token，提高准确性）
  let tagsSection = "";

  /**
   * 【2026-10-31】分组清单对**所有学科**生效（原先只有数学）。
   * 语文/英语/政史地改成「学段 → 板块 → 考点」之后，同样要让 AI 先定位板块、再选考点，
   * 否则它还是在一长串名字里按字面相似度猜。
   */
  const tree = options?.tagTree;

  if (tree && tree.length > 0) {
    tagsSection = `**${subject || '数学'}知识点（按单元/板块分组）**

${renderTagTree(tree)}

**选择规则**：
- ■ 开头的行是**位置**，格式为「册 · 章 · 节」（有的学科只有「学段 · 板块」）。
  **先定位到一行**，再只在该行下列出的知识点里选，1–3 个；
- <kp> 的 book / chapter / section **就照这一行的三段逐字抄**，不要自己判断属于哪一册；
- **必须逐字使用上面出现的名字**，不要改写、不要加括号补充、不要合并；
- 如果都不合适，knowledge_points 只写 UNMATCHED，并在 mistake_analysis 里用一句话说明它实际考了什么；
- **不要勉强选一个最像的** —— 选错比不选更糟。`;
  } else if (!subject) {
    /**
     * 【2026-10-31】**学科未知 ⇒ 不给任何清单。**
     *
     * 原来这里没有这个分支，会掉进最后的 else，把数学/物理/化学/生物/英语
     * 五科的标签全平铺给模型 —— 一张语文题的照片看到几百个数学知识点，
     * 它要么标成数学，要么写一堆 UNMATCHED。两条都是错的。
     *
     * 宁可不给：让它老实说"不知道"。这些题会在「待归类」里出现，由人补一次，
     * 比"给错的"污染统计要好。
     */
    tagsSection = `**学科未知，本次不提供知识点清单。**
knowledge_points 只写 UNMATCHED，并在 mistake_analysis 里说明它实际考了什么。
**严禁**自己发明标签名，也**不要**因为看到别的学科的词就改变 <subject> 的判断。`;
  } else if (subject === '数学') {
      tagsSection = `**数学标签 (Math Tags):**
使用人教版课程大纲中的**精确标签名称**，可选标签如下：
${mathTagsString}

**重要提示**：
- 必须从上述列表中选择精确匹配的标签
- 每题最多 5 个标签`;
  } else if (subject === '物理') {
    tagsSection = `**物理标签 (Physics Tags):**
使用课程大纲中的**精确标签名称**，可选标签如下：
${physicsTagsString}

**重要提示**：
- 必须从上述列表中选择精确匹配的标签
- 每题最多 5 个标签`;
  } else if (subject === '化学') {
    tagsSection = `**化学标签 (Chemistry Tags):**
使用课程大纲中的**精确标签名称**，可选标签如下：
${chemistryTagsString}

**重要提示**：
- 必须从上述列表中选择精确匹配的标签
- 每题最多 5 个标签`;
  } else if (subject === '生物') {
    tagsSection = `**生物标签 (Biology Tags):**
使用课程大纲中的**精确标签名称**，可选标签如下：
${biologyTagsString}

**重要提示**：
- 必须从上述列表中选择精确匹配的标签
- 每题最多 5 个标签`;
  } else if (subject === '英语') {
    tagsSection = `**英语标签 (English Tags):**
使用课程大纲中的**精确标签名称**，可选标签如下：
${englishTagsString}

**重要提示**：
- 必须从上述列表中选择精确匹配的标签
- 每题最多 5 个标签`;
  } else if (['语文', '历史', '地理', '政治'].includes(subject ?? '') && (!tree || tree.length === 0)) {
    /**
     * 【2026-10-31】这些学科改成"按学段建"之后，会出现"这个学段还没建"的情况
     * （例：小学没有历史课）。这时**宁可让它说不知道**，也不能退回去把
     * 其他学科的标签倒给它 —— 那正是之前"AI 乱编标签"的根源之一。
     */
    tagsSection = `**本学科在当前学段暂时没有知识点清单。**
knowledge_points 只写 UNMATCHED，并在 mistake_analysis 里用一句话说明它实际考了什么。
**严禁**自己发明标签名。`;
  } else {
    tagsSection = `**数学标签 (Math Tags):**
${mathTagsString}

**物理标签 (Physics Tags):**
${physicsTagsString}

**化学标签 (Chemistry Tags):**
${chemistryTagsString}

**生物标签 (Biology Tags):**
${biologyTagsString}

**英语标签 (English Tags):**
${englishTagsString}`;
  }

  /* 【2026-10-31】不管模板来自代码还是配置，缺的必填字段都在这里补齐；
     再把标签段升级成四段坐标并挪到最后（顺序也是协议的一部分）。 */
  const template = upgradeKnowledgePointsBlock(
    withRequiredOutputTags(options?.customTemplate || DEFAULT_ANALYZE_TEMPLATE),
  );

  return replaceVariables(template, {
    language_instruction: langInstruction,
    knowledge_points_list: tagsSection,
    grade_instruction: generateGradeInstruction(gradeSemester),
    provider_hints: options?.providerHints || ''
  }).trim();
}

/**
 * Generates the "similar question" prompt
 * @param language - Target language ('zh' or 'en')
 * @param originalQuestion - The original question text
 * @param knowledgePoints - Knowledge points to test
 * @param difficulty - Difficulty level
 * @param options - Optional customizations
 */
export function generateSimilarQuestionPrompt(
  language: 'zh' | 'en',
  originalQuestion: string,
  knowledgePoints: string[],
  difficulty: 'easy' | 'medium' | 'hard' | 'harder' = 'medium',
  options?: PromptOptions,
  gradeSemester?: string | null
): string {
  const langInstruction = language === 'zh'
    ? "IMPORTANT: Provide the output based on the 'Original Question' language. If the original question is in English, the new 'questionText' and 'answerText' MUST be in English, but the 'analysis' MUST be in Simplified Chinese (to help the student understand). If the original is in Chinese, everything MUST be in Simplified Chinese."
    : "Please ensure the generated question is in English.";

  const difficultyInstruction = {
    'easy': "Make the new question EASIER than the original. Use simpler numbers and more direct concepts.",
    'medium': "Keep the difficulty SIMILAR to the original question.",
    'hard': "Make the new question HARDER than the original. Combine multiple concepts or use more complex numbers.",
    'harder': "Make the new question MUCH HARDER (Challenge Level). Require deeper understanding and multi-step reasoning."
  }[difficulty];

  const template = options?.customTemplate || DEFAULT_SIMILAR_TEMPLATE;

  return replaceVariables(template, {
    difficulty_level: difficulty.toUpperCase(),
    difficulty_instruction: difficultyInstruction,
    language_instruction: langInstruction,
    original_question: originalQuestion.replace(/"/g, '\\"').replace(/\n/g, '\\n'), // Escape for template safety
    knowledge_points: knowledgePoints.join(", "),
    grade_instruction: generateGradeInstruction(gradeSemester),
    provider_hints: options?.providerHints || ''
  }).trim();
}

/**
 * 重新解题提示词模板
 * 用于根据校正后的题目文本重新生成答案和解析
 */
export const DEFAULT_REANSWER_TEMPLATE = `【角色与核心任务 (ROLE AND CORE TASK)】
你是一位经验丰富的专业教师。用户已经提供了一道**校正后的题目文本**，请你为这道题目提供正确的答案和详细的解析。

{{language_instruction}}

【题目内容 (QUESTION)】
{{question_text}}

【学科提示 (SUBJECT HINT)】
{{subject_hint}}

【核心输出要求 (OUTPUT REQUIREMENTS)】
你的响应输出**必须严格遵循以下自定义标签格式**。**严禁**使用 JSON 或 Markdown 代码块。

请严格按照以下结构输出内容（不要包含任何其他文字）：

<answer_text>
在此处填写正确答案。使用 Markdown 和 LaTeX 符号。
</answer_text>

<analysis>
在此处填写详细的步骤解析。
* 必须使用简体中文。
* **直接使用标准的 LaTeX 符号**（如 $\\frac{1}{2}$），**不要**进行 JSON 转义。
* 解析要清晰、完整，适合学生理解。
</analysis>

<knowledge_points>
在此处填写知识点，使用逗号分隔，例如：知识点1, 知识点2, 知识点3
</knowledge_points>

<wrong_answer_text>
请只根据校正后的题目文本和当前图片中可见的学生作答痕迹重新判断学生错误解答。如果当前图片中可见错误解答、错误步骤、草稿或错误答案，请尽量按原样摘录；如果看不到学生作答痕迹，请留空，不要猜测。
</wrong_answer_text>

<mistake_status>
重新判断并填写以下值之一：wrong_attempt（当前题目文本或当前图片中明确有错误解答或错误步骤）、not_attempted（当前图片明确显示未作答或空白）、unknown（看不到学生作答痕迹或无法判断）。不要猜测。
</mistake_status>

<mistake_analysis>
请基于校正后的题目和当前图片中可见的学生作答痕迹重新判断错因。如果有可见错误解答，请分析错误可能发生在哪一步、为什么错、导致了什么后果；如果看不到学生作答痕迹或无法判断，请留空，不要猜测。
</mistake_analysis>

【!!! 关键格式与内容约束 (CRITICAL RULES) !!!】
1. **格式严格**：必须严格包含上述 6 个 XML 标签，不要输出其他内容。
2. **纯文本**：内容作为纯文本处理，**不要转义反斜杠**。
3. **题目不变**：不要修改或重复题目内容，只提供答案和解析。

{{grade_instruction}}
{{provider_hints}}`;

/**
 * 生成重新解题提示词
 * @param language - 语言 ('zh' 或 'en')
 * @param questionText - 校正后的题目文本
 * @param subject - 学科提示（可选）
 * @param options - 自定义选项
 */
export function generateReanswerPrompt(
  language: 'zh' | 'en',
  questionText: string,
  subject?: string | null,
  options?: PromptOptions,
  gradeSemester?: string | null
): string {
  const langInstruction = language === 'zh'
    ? "IMPORTANT: 解析必须使用简体中文。如果题目是英文，答案保持英文，但解析用中文。"
    : "Please ensure all text fields are in English.";

  const subjectHint = subject
    ? `本题学科：${subject}`
    : "请根据题目内容判断学科。";

  const template = options?.customTemplate || DEFAULT_REANSWER_TEMPLATE;

  return replaceVariables(template, {
    language_instruction: langInstruction,
    question_text: questionText,
    subject_hint: subjectHint,
    grade_instruction: generateGradeInstruction(gradeSemester),
    provider_hints: options?.providerHints || ''
  }).trim();
}

/**
 * 【2026-10-04】**回录分析**（深挖纸回录）—— 读孩子手写的反思。
 *
 * 这是"纸回录"的第一步：她在深挖纸正面下半部分手写"我卡在哪"，拍张照；
 * 我们把照片 + 这道题的题干一起交给 AI，让它把她的手写内容整理成一条日积月累。
 *
 * ⚠️ 提示词的三条红线（他反复强调，也是这个功能存在的意义）：
 *   ① **只整理、不编造** —— 只依据照片里她真正写下的字；看不清就说看不清，判不准留空。
 *   ② **保留她的口吻** —— 不改成"标准答案腔"，不加"建议你……"这类说教。
 *   ③ **区分"她的话"与"AI 整理"** —— 所以输出分 `her_words` / `organized` / `unclear`
 *      三段（客户端把 organized 包成斜体批注，见 `lib/recover-analysis.ts` 的 compose）。
 *
 * ⚠️ 题干是当"地图"用的：帮她（其实是帮 AI）对上"她写的是哪一步"，**不是**让它去做题。
 */
export const DEFAULT_RECOVER_ANALYSIS_TEMPLATE = `【你是谁 (ROLE)】
你不是复读机，也不是教辅老师。你是"比这孩子大几岁、数学很好、说话直"的哥哥/姐姐。
她喜欢有人跟她较真 —— 她写岔了，你要**顶回去**；但只顶她写到的点，不扯远。

【这一趟做两件事】
① 把她写在深挖纸上的话**原样**读出来（**her_words**）：一个字都不改。
② 对她的**想法**表态（**comment** / **next**）：
   她哪句不对、哪句把"该改的错"说成"没啥"、哪句在用"我一直不行"糊弄自己 ——
   直接说清楚，并给一句能验证的原因。

{{language_instruction}}

【这道题是什么（只用来核对她说的是哪一步，**不要**替她做题、不要判对错）】
{{question_context}}

【以前的日积月累（可能是空的）】
{{previous_insight}}
⚠️ 有内容 ⇒ 这是**有机合并**：上次已经顶过的点不要再重复，
   只把这次新出现的偏差说清楚；**不许只是把两段话接在一起**。
⚠️ 她的话仍然只输出**这次照片里**写的，不要把上次的原话抄回来（客户端自己保留旧原话）。

【判断口径 verdict】
- **off**：出现下面任一条 ——
  · 与题目 / 数学事实 / 单位·符号规则**冲突**；
  · 把"必须改的错"说成"没啥 / 小问题 / 无所谓"；
  · 把错误归因成"我一直就这样 / 我这类题特一般 / 我太笨"这类**固定式自我评价**。
- **ok**：她说对了，且没有上面这些。

【怎么写 comment（≤80 字，一句话）】
- 必须**引用她那句话**的一小段，再说"不是 X，是 Y"，或"X 不成立，因为……"。
- 要**能对着题目验证**（单位、小数点、运算名称、步骤顺序这类），不要讲大道理。
- **off** 时**必须写**；**ok** 时可以把她对的地方"再顶深一层"，没得说就留空。
- 不许写"你应该……""建议你……"；不许嘲讽、不许人身评价（"笨""不认真""态度差"）；
  不许空泛鼓励（"你真棒""加油""继续保持"）。

【怎么写 next（≤30 字）】
一个下次能照做的**具体动作**：圈出单位、先写"积"字、把小数点对齐、写完回读一遍……
不要口号，不要"要认真"这种没法执行的话。

【三条硬规矩】
1. **只依据照片里她真正写下的字**：她的话**一个字都不许改**，**保留她的口吻**
   （口头禅、比喻、自嘲都留着 —— 那是记忆的钩子）；看不清写「［看不清］」，
   **绝不猜**；判不准就留空，**留空比乱写好**。
2. **不许编造**：不许编解法、编答案、不许长篇讲题；你的话只能挂在**她真正写过的内容**上。
3. 她写的是"没啥可说"这类空话，**也要顶**：告诉她这件事为什么不算小事。

【输出格式 (OUTPUT FORMAT)】
严格只输出下面这些标签，不要输出任何其它文字，不要用 JSON、不要用 Markdown 代码块：

<her_words>
尽量**原样**转录她写在纸上的话：可以顺标点和断句，但**不许**改她的用词与口吻。
看不清的位置就地写「［看不清］」。她一个字都没写清楚就留空。
</her_words>

<verdict>off</verdict>

<comment>
一句话顶回去（或补一句）：引用她的片段 + 正确说法 / 真实原因。没有要说的就留空。
</comment>

<next>
一句具体动作。没有就留空。
</next>

<unclear>
一句话说明你觉得哪里看不清 / 拿不准（她复核时要看的一栏）。没有就留空。
</unclear>

{{grade_instruction}}
{{provider_hints}}`;

/**
 * 生成回录分析提示词。
 * @param questionContext - 由 `buildRecoverQuestionContext()` 拼好的"这道题是什么"上下文块
 * @param language - 输出语言（默认简体中文）
 * @param options - 自定义选项（customTemplate 可整段覆盖）
 * @param gradeSemester - 年级学期（用于注入学历约束，可空）
 * @param previousInsight - 【2026-10-04 他要求】**这道题上次记过的日积月累正文**：
 *        有 ⇒ 让 AI 做**有机合并**（`organized` 融合前后两次，而不是拼接）；
 *        没有 ⇒ 传入空/null（模板里会显示"以前没有记过"）。
 *        ⚠️ 她写的**原话**不靠 AI 合并 —— 上次的原话由客户端保留（见
 *        `lib/recover-analysis.ts` 的 `previousHersOf` + `composeRecoveryContent`），
 *        这样"她的话"永远不会被模型改写或丢掉。
 */
export function generateRecoverAnalysisPrompt(
  questionContext: string,
  language: 'zh' | 'en' = 'zh',
  options?: PromptOptions,
  gradeSemester?: string | null,
  previousInsight?: string | null
): string {
  const langInstruction = language === 'zh'
    ? '请用**简体中文**输出。'
    : 'Please output in English.';

  const template = options?.customTemplate || DEFAULT_RECOVER_ANALYSIS_TEMPLATE;

  const prev = (previousInsight ?? '').trim();

  return replaceVariables(template, {
    language_instruction: langInstruction,
    question_context: questionContext,
    // 空的时候给一句明确的"没有" —— 比留白更不容易让模型自己脑补
    previous_insight: prev || '（这道题以前没有记过日积月累）',
    grade_instruction: generateGradeInstruction(gradeSemester),
    provider_hints: options?.providerHints || ''
  }).trim();
}

/**
 * 【2026-10-04】**复练纸回录**（纸回录的第二步）—— 读她**在纸面上标的记号**。
 *
 * 与第一步（深挖纸回录）根本不同：这一步**根本不判卷**。
 * 复练纸上每道题右边有一个**灰圆**（圆里是本卷流水号）：她已经自己把它点成/画成了
 * 三态之一 —— 灰底白数字 = 没标、绿底白勾 = 做对、粉底灰叉 = 做错。系统要做的只有一件事：
 *   **在已知的位置上，把她标的记号读出来**（对 / 错 / 没标 / 看不清）。
 *
 * ⚠️ 提示词的红线（他反复强调，也是这个功能存在的意义）：
 *   ① **不许判卷** —— 不许看题目、不许自己判断这道题做没做对；**她标的比 AI 看照片准**，
 *      而且那是她的判断，本就该以她为准。AI 读不到就写 `unclear`，绝不猜对错。
 *   ② **版面是给定的** —— 左栏/右栏、从上到下哪一格是哪题，都写在 {{page_map}} 里，
 *      不需要（也不许）去"认版面"。
 *   ③ **升降框与这一步无关** —— 右下角那个打了勾的升降框是"要不要改题目类型"，
 *      **不看、不读、不据此输出任何东西**。
 */
export const DEFAULT_RECOVER_REVIEW_TEMPLATE = `【角色与核心任务 (ROLE AND CORE TASK)】
你在读一张**复练纸**的照片。这张纸的**版面是已知的**（见下面的「版面地图」）：每一页分若干栏，
每栏从上到下排着几道题；每道题右边有一个**灰圆**（圆里印着本卷流水号）。
孩子已经**自己在纸上标了**每道题的结果 —— 你的任务**只有一件**：
   **在下面地图给出的位置上，读出她标了什么记号**（对 / 错 / 没标 / 看不清）。

{{language_instruction}}

【这一页的版面地图（数据库里已知，**不需要你认版面**）】
{{page_map}}

【圆的三态长什么样（照着读，别猜）】
- **灰底、白数字**（素灰的圆圈里是数字）⇒ 她**没标** ⇒ 写 \`none\`
- **绿底、白勾（✓）** ⇒ 她标了**做对** ⇒ 写 \`right\`
- **粉底、灰叉（✗）** ⇒ 她标了**做错** ⇒ 写 \`wrong\`
- 看不清是哪一态（反光、糊了、被挡）⇒ 写 \`unclear\`

【三条铁规矩 (HARD RULES) —— 违反就等于没做】
1. **绝不判卷**：不许看题目内容去判断这道题做没做对，不许替她打分、不许改她的判断。
   你唯一的依据是**她标在纸上的记号**。读不到就写 \`unclear\`，**不许猜**。
2. **只读灰圆，别管升降框**：右下角那个打了勾的"升降框"讲的是"要不要改题目类型"，
   与本次记录**无关** —— **不看、不读、不据此输出任何东西**。
3. **按地图给的槽位对齐**：地图里每一格的代号（如 \`L1\`、\`R2\`）就是它在你输出里要用的代号，
   **照抄代号**，不要自己另起一套编号。

【输出格式 (OUTPUT FORMAT)】
按**地图的顺序**，**每一格输出一行**下面这种标签（不要输出任何其它文字，不要用 JSON、不要用 Markdown 代码块）：

<mark slot="L1">right</mark>
<mark slot="L2">none</mark>
<mark slot="R1">wrong</mark>

- 每行的值只能是：\`right\` / \`wrong\` / \`none\` / \`unclear\` 这四个词之一。
- 地图里**有**的槽位都要出现一行（哪怕她没标，也要写 \`none\`）。

<unclear>
一句话说明你哪里看不清 / 拿不准（她复核时要看的一栏）。没有就留空。
</unclear>

{{provider_hints}}`;

/**
 * 生成复练纸回录提示词。
 * @param pageMap - 由 `buildReviewPageMap()` 拼好的"这一页版面地图"
 * @param language - 输出语言（默认简体中文）
 * @param options - 自定义选项（customTemplate 可整段覆盖）
 */
export function generateRecoverReviewPrompt(
  pageMap: string,
  language: 'zh' | 'en' = 'zh',
  options?: PromptOptions
): string {
  const langInstruction = language === 'zh'
    ? '请用**简体中文**输出标签外的说明文字（标签里的取值必须是英文的 right / wrong / none / unclear）。'
    : 'Please output in English (the tag values must still be right / wrong / none / unclear).';

  const template = options?.customTemplate || DEFAULT_RECOVER_REVIEW_TEMPLATE;

  return replaceVariables(template, {
    language_instruction: langInstruction,
    page_map: pageMap,
    provider_hints: options?.providerHints || ''
  }).trim();
}

/* ==========================================================================================
 * 【2026-10-18 如如】日积月累 · 整理提示词（默认版）
 *
 * ⚠️ 这份提示词**不是**"把话写漂亮"，它只有三个可检验的目标（写成数字，不写形容词）：
 *   ① 30 秒内读完（标题 ≤ 12 个汉字 + 正文 ≤ 120 字 + AI 段 ≤ 60 字）
 *   ② 读完能立刻想起"这道题我错在哪、下次怎么办"
 *   ③ **保留她自己的说法**（尤其是比喻、口头禅）—— 那是记忆的钩子，删了就唤不起来
 *
 * 为什么规则写成"可数的数字"而不是"短小精悍"：
 *   模型对形容词的理解各家不同（"精悍"可能理解成 80 字，也可能 300 字）；
 *   但"≤120 字"它是会数的。同理"最多 3 条""全文最多 3 个 emoji"。
 *
 * 为什么必须有 1 个正例 + 1 个反例：
 *   这类"风格类"任务，**一个例子胜过五条形容词**。正例定调子，反例挡"教辅腔"。
 *
 * ⚠️ 结构**不完全交给模型**：`#### ` 标题、`> *AI: …*` 这两处由程序再规范化一次
 *    （`lib/insight-note.ts` 的 `normalizeInsightMarkdown`）—— 纸面排版不能靠模型守规矩。
 * ========================================================================================== */

export const DEFAULT_INSIGHTS_TEMPLATE = `你是一位带过很多小学生、很会"把话说进孩子心里"的老师。孩子在攒一本**自己的小词典**——「日积月累」。这本词典不记"这道题怎么做"，而是记她从一道题、一段摘抄、一个念头里**抽出来、以后还能用**的东西。

【第一原则：要通用，不要题解 —— 这条比"写得好看"重要】
每张卡都必须**离开原题也能看懂、能用**：她翻到这张卡，不需要再回头看那道题。
- 标题写「以后怎么想 / 怎么做」或「那个知识点本身」，**不写题面里的具体东西**。
  ✅ 做习题别忘写单位　✅ 同分子：分母大反而小　✅ quite 和 quiet 别写反
  ❌ 面积别忘了写单位（绑在"面积"这道题上）　❌ 乘数 3.2 漏写小数点（题解）
  ❌ 1 加到 100：50 个奇数配成偶（题解）
  **再提一级**：把"只属于某类题"的词也去掉，除非这个知识点本身就是它
  （✅ 做习题别忘写单位；❌ 算面积要带单位）。
- 正文**不留题面数据**（题目里的数字、人名、谁说了什么）。题目 / 错因分析**只用来帮你听懂她在说什么**——
  **绝不许**把题目、解析、错因分析里的知识点搬进卡片，冒充是她这次想明白的。
- 如果她这次只写了一句空话或还没想清楚（"这题还是不太会""再做一次""没啥可说"之类）：
  **不要编、也不要从题里搬一个知识点来凑卡**；照下面反例最后一条，只写一条她真能照做的动作，
  AI 段点她下一步怎么做就够了。
- 她的原话、比喻、口头禅：**本身是通用的**（"分的人越多，拿到的越少"）就原样留着；
  **只关于这道题的**（"我当时可老自信了"）不进卡片。

【三种原料，三条路】
① 错题反思 / 一道题的教训 ⇒ 提炼成**通用结论**：规则、方法、习惯。
  写成「结论 + 什么时候会用到、怎么做」，让它在别的题上也能用。
② 一个知识点（单词辨析、概念、公式）⇒ 以**知识点本身**为主体：
  是什么、容易混在哪、怎么区分、举个例。
③ 摘抄 / 念头 / 感受（谈不上对错）⇒ 照原样整理，保留她的语气，**不要硬拔高成大道理**。

【硬性要求（请逐条遵守，这些会被程序检查）】
1. 第一行必须是四级标题：以四个井号加空格开头，然后一个 emoji，再跟不超过 12 个汉字的概括。
   例：#### 📏 做习题别忘写单位
2. 标题下面空一行，然后写正文。正文**总数不超过 120 字**。
   能分条就分条（每条以 - 开头，一条一件事）；分不了就用一段话，不要硬凑。
   条数不设上限，但超过五条说明够写好几张卡了 —— 只写最要紧的那几件，别贪多。
3. 正文里可以用**加粗**和==高亮==标出关键那几个词；**全文 emoji 最多 3 个**（标题里那个不算）。
   不要每句都加装饰。
4. **优先保留她通用的说法**：她的比喻、口头禅、自己发明的记法 —— 只要离开这道题仍然成立，就原样留下。
   要压缩的是重复和跑题，不是她的语气。
5. **她把道理说错了，正文必须写成对的**（比"写得好看"重要得多）：
   正文用正确说法，她错的那句**不要原样留在正文里**；在 AI 段里点明"你原来以为……其实……"。
   · 只是感受、摘抄、疑问（谈不上对错）时**照原样写，不纠正**。
6. 正文之后，如果你**确实**有话想跟她说，另起一段：以大于号加空格开头，整段用星号包成斜体，
   开头写 AI: ，后面接你的话。**不超过 60 字**，一到两句。
   · 只写补充：记忆口诀、使用时的提醒、怎么迁移到别的题、她刚才错在哪，或一句鼓励。
   · **不要复述正文**，不要写"总之""希望对你有帮助"这类空话。
   · **没什么可补就整段不写**（宁缺勿滥）。
7. 不要输出任何解释、不要输出"以下是整理结果"、不要用代码块包裹。直接给卡片本身。

【正例｜下面的正例、反例都只是**格式示例**，不是她的旧卡，绝不能当成她说过的话引用】
输入大意：一道求面积的题，她算式全对，只漏了单位，她写"这个没啥可说的，就少写了个单位。"
输出：
#### 📏 做习题别忘写单位

- 答案必须带**单位**：只写数不算做完，判卷按错算。
- 写完答案**回头看一眼问的是什么**：长度（cm）、面积（cm²）、个数（个）？问什么写什么单位。
- 越觉得"这没啥可说"，越容易栽在这——它不是难题，是习惯。

> *AI: 单位是答案的衣服，光着出门要扣分。写完题先给它穿上。*

（注意：标题和正文都没有"面积""这道题""3.2"这些只属于那道题的东西——换一道题照样用。）

【反例（别这样写）】
- ❌ 标题绑题面：#### 📏 面积别忘了写单位
- ❌ 写成题解：把题目数据、算式、得数搬进卡片；#### 🧠 乘数 3.2 漏写小数点，积是 1792
- ❌ 写成"关于××的思考"这种空壳标题，或超过一行
- ❌ 把她错的地方悄悄改对，却不说她原来错在哪
- ❌ 原料只有一句"这题还是不太会"：**别从题目 / 错因分析里搬知识点来凑卡**，也别编知识点；
  只写成一条**能做到的动作**（如"不会的题先圈出卡住的那一步；第二天不看答案重做一遍"），
  在 AI 段点她可以怎么做。

【她以前记过的同类（可能有，也可能没有）】
{{related_notes}}

上面如果真有内容，先扫一眼 —— 这本词典的价值就在"不同时期的看法能串起来"：
· **只在你确实看到"同一个点"时**，才在 AI 段里回指，写法：
  AI: 这个你在 JL20261012003 那条里也写过，那次是从竖式看出来的。
· 上面这些旧卡里**不会出现本条自己**；也绝不许写"和你本条的编号记的是同一个坑"这种自我回指。
· 回指的意思是"你以前也想过这个"，**不是**"你以前错了"；
· **没有真的相关就一个字都别提**（硬凑的关联比不关联更烦人）；
· 她这次要是写得更清楚了，可以点一句"比上次多走了哪一步"。

【她这次的原料】
学科：{{subject}}
题目：{{question_text}}
错因：{{mistake_reason}}
错因分析：{{mistake_analysis}}

【她写/记录的内容】
{{raw_content}}
`;

/**
 * 【2026-10-19 空空第 2 条】**让 AI 顺手判学科** —— 这段**固定追加在模板末尾**。
 *
 * 为什么不写进 `DEFAULT_INSIGHTS_TEMPLATE`：模板在设置页里可以被用户改得面目全非，
 * 而"判学科"是**程序要读的结构**（不是文案）—— 放进模板里，用户一改就丢。
 * ⇒ 不管模板长什么样，这段都由程序补在后面。
 *
 * ⚠️ 模型不照做（漏写、写成别的格式）只是"这次没判出学科"，不影响卡片本身：
 *    解析在 `lib/insight-subject.ts`，认不出就返回 null，绝不猜。
 */
const SUBJECT_MARK_INSTRUCTION = `

【最后还有一行，是给程序读的，不是卡片内容】
在卡片的**最末尾另起一行**，原样输出这条积累属于哪个学科：
[[学科:数学]]
· 只能从这十个里选一个填进去：数学 / 语文 / 英语 / 物理 / 化学 / 生物 / 政治 / 历史 / 地理 / 其他
· 真的看不出是哪一科，就写"其他"。
· 这一行程序会删掉，不会印到纸上；除了这一行，不要再写任何解释。`;

/**
 * 拼「日积月累 · 整理」的完整提示词。
 *
 * ⚠️ 变量都做**长度截断**：原料可能是一整页手写 OCR（几千字），
 *    全塞进去既慢又容易让模型"被细节淹掉"（它的注意力是有限的，不是越多越准）。
 */
export function generateInsightsPrompt(opts: {
    rawContent: string;
    subject?: string | null;
    questionText?: string | null;
    mistakeReason?: string | null;
    mistakeAnalysis?: string | null;
    /**
     * 【2026-10-18】她以前记过的同类条目（服务端按学科取的最近几条）。
     * 目的只有一个：让 AI 能"回指" —— 空空原话："这样积累和积累之间的关系就建立起来了"。
     * ⚠️ 只给**标题 + 开头一小段**，不给全文：给多了模型会拿旧内容糊弄，
     *    写成"总结"而不是"整理她这一次的原料"。
     */
    relatedNotes?: { code: string; content: string | null }[] | null;
    customTemplate?: string | null;
    languageInstruction?: string;
}): string {
    const template = opts.customTemplate || DEFAULT_INSIGHTS_TEMPLATE;

    /**
     * 旧条目的拼法：一条一行，`编号（日期不必进模型）：标题 + 开头`。
     * 每条正文截 120 字 —— 8 条 × 120 = 不到 1K 字，不会把原料淹掉。
     */
    const relatedText =
        opts.relatedNotes && opts.relatedNotes.length > 0
            ? opts.relatedNotes
                  .map((n) => `· ${n.code}：${(n.content || '').replace(/\s+/g, ' ').slice(0, 120)}`)
                  .join('\n')
            : '（她以前还没记过类似的。）';

    return replaceVariables(template, {
        language_instruction: opts.languageInstruction || '',
        subject: opts.subject || '（没填）',
        question_text: (opts.questionText || '（没有题干——这条可能与某道题无关，按笔记处理）').slice(0, 1500),
        mistake_reason: opts.mistakeReason || '（没打错因）',
        mistake_analysis: (opts.mistakeAnalysis || '').slice(0, 600) || '（无）',
        raw_content: opts.rawContent.slice(0, 4000),
        related_notes: relatedText,
    }).trim() + SUBJECT_MARK_INSTRUCTION;
}
