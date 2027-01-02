/**
 * 错题「动画讲解」提示词（SVG + SMIL + 内嵌讲解稿）。
 *
 * 结构参考 margrop/wrong-notebook（MIT，见 ACKNOWLEDGMENTS.md）的 DEFAULT_SVG_ANIMATION_TEMPLATE，
 * 按我们的场景做了三处加强：
 *  1. 多一个 {{mistake_context}}：把「错因分析 / 错误解答原文」喂进去，让动画专门讲她当时想岔的地方
 *     （点子 A；没有错因时是占位文字，退化成标准讲解）；
 *  2. 讲解稿除了朗读，还会在网页上列成「步骤文字稿」（电子墨水屏/静音场景也能读，点子 B）；
 *  3. 提示词可在「设置 → 提示词 → 动画讲解提示词」里改写（空 = 用这份默认）。
 *
 * 输出约定：<svg_animation> 标签内一段完整 <svg>；讲解稿写在 <metadata id="narration"> JSON 数组里。
 */

import { embedNarration, getSvgAnimationDuration } from '@/lib/svg-animation';

export const DEFAULT_SVG_ANIMATION_TEMPLATE = `【角色与核心任务 (ROLE AND CORE TASK)】
你是一位擅长用动画讲题的老师。请为下面这道题制作一段 SVG 动画讲解：按解题思路分步骤演示，让学生看完动画就能理解这道题怎么做。

【题目内容 (QUESTION)】
{{question_text}}

【答案内容 (ANSWER)】
{{answer_text}}

【解析内容 (ANALYSIS)】
{{analysis}}

【她的错因与当时的想法 (MISTAKE)】
{{mistake_context}}

【题目配图 (FIGURE)】
{{figure_reference}}

【动画要求】
- 先判断题目的难度，自选篇幅（三档）：简单题 2~4 步、每步 4~6 秒、总长不超过 30 秒；普通题 3~6 步、每步 4~7 秒、总长不超过 45 秒；复杂题（多问、多步推理、几何证明等）6~9 步、每步 4~8 秒、总长不超过 75 秒（任何情况都不超过 90 秒）。动画只播放一遍，全部元素使用 fill="freeze"，结束时停在完整的解题结论画面。
- 【版面硬约束】画布 800×500。所有图形与标注必须落在安全区：x 在 30~770 之间、y 在 30~405 之间；底部 y=420~500 整条只留给字幕（黑底或深色底通栏 rect + 白色/浅色文字），任何图形、算式、标注都不得画进这条区域。
- 推荐布局：左侧 x=30~520 画图/线段图/表格，右侧 x=540~770 写算式与结论；先想好每个元素的坐标再写，坐标取整数。
- 标注文字宽度按"字数 × 字号"估算（一个汉字约 1 个字号宽，数字/字母约 0.6 个字号宽）：放不下就减小字号、换行或缩短文字；文字不得超出安全区，也不要压在线条或图形上。
- 如果上面给了「她的错因与当时的想法」，至少用一步专门讲她当时想岔的地方（先说清正确做法，再点出容易错在哪，语气亲切、不挖苦、不写"你怎么这么笨"一类评价）；没有错因时按标准解法讲。
- 如果上面给了「题目配图」（由 AI 从原题配图整理出的干净 SVG），动画中的图形必须与配图一致：形状、标注、位置关系不得偏离，也不能漏画或添画元素；没有配图时按题目文字条件画图。
- 每一步在画面底部字幕区显示该步的讲解文字（简体中文，每行不超过 24 个字，最多两行），进入下一步时替换为新字幕；字幕 begin 时间与讲解稿一致。
- 动画中的全部文字（标题、标注、表头、字幕和结论）使用简体中文。
- 画面与讲解同步：逐步画出辅助线、标出已知条件、高亮正在讲解的部分、移动或变换图形、写出关键算式。几何题按题目条件画图；非几何题用线段图、数轴、表格、示意图或算式推导等合适的形式。
- 用 SMIL 动画（<animate>、<set>、<animateTransform>、<animateMotion>）实现，用 begin 属性按时间排列（如 begin="4s"）；需要先隐藏的元素设 opacity="0" 再用 <animate> 或 <set> 显示。
- 公式不要用 LaTeX，用普通文字和 Unicode 符号直接写进 <text>（如 x²、√2、π、×、÷、≤、≥、∠、△、⊥、∥）。
- 输出一个完整的 <svg> 元素，包含 xmlns="http://www.w3.org/2000/svg" 和 viewBox="0 0 800 500"，第一个元素是铺满画面的白色背景 rect；文字用 <text>（font-family="sans-serif"，正文 font-size 18~22），线条为黑色，高亮可用红色 #e53935、蓝色 #1e88e5、绿色 #43a047。
- 语音讲解稿：在 <svg> 开头放一个 <metadata id="narration">，内容为 JSON 数组，每个步骤一项 {"begin": 该步开始的秒数, "text": "朗读的讲解"}，begin 与该步字幕出现的时间一致；第一段 begin 为 0。讲解使用简体中文，口语化、比字幕更完整，按该步时长每秒约 4 个字（如 5 秒的步骤约 20 字）；符号写成读法（如"x 的平方""根号 2""角 ABC"），不要写 <、>、& 字符。
- 只使用基本图形元素：line、polyline、polygon、rect、circle、ellipse、path、text、tspan、g、defs、marker、metadata 以及上述动画元素。
- 代码保持精简：坐标取整数，相同样式放在 <g> 上统一设置，不要重复绘制相同的元素，整个 SVG 控制在 20000 个字符以内。
- 严禁使用 <image>、<script>、<foreignObject>、外部链接、外部字体或事件属性。
- 输出前自己检查一遍：所有坐标都在安全区内、没有图形压进底部字幕区、标注互不重叠、步骤时间与字幕/讲解稿一致。

【本次修改要求 (FEEDBACK)】
{{feedback}}

【输出格式】
只输出以下标签，不要用 Markdown 代码块包裹，不要输出其他内容：

<svg_animation>
完整的 SVG 动画
</svg_animation>`;

/** 生成动画讲解时随提示词发送的用户消息 */
export const SVG_ANIMATION_REQUEST = '请为上述题目制作 SVG 动画讲解。';

export interface SvgAnimationPromptFields {
    questionText?: string | null;
    answerText?: string | null;
    analysis?: string | null;
    mistakeAnalysis?: string | null;
    wrongAnswerText?: string | null;
    /** 【2027-01-02】前端按（整理图优先，否则橙框现裁）送来的题图 data URL；只用于配图参考，不参与来源哈希 */
    figureImage?: string | null;
}

function replaceVariables(template: string, variables: Record<string, string>): string {
    return template.replace(/\{\{(\w+)\}\}/g, (match, key) => variables[key] ?? match);
}

/**
 * 「她的错因与当时的想法」拼装：错因分析 + 错误解答原文（都截断，避免把整个编辑框塞给模型）。
 * 两样都没有时返回占位说明，模板照常可用。
 */
export function buildMistakeContext(fields: SvgAnimationPromptFields): string {
    const wrong = (fields.wrongAnswerText || '').trim().slice(0, 600);
    const reason = (fields.mistakeAnalysis || '').trim().slice(0, 1200);
    const parts: string[] = [];
    if (wrong) parts.push(`错误解答原文：\n${wrong}`);
    if (reason) parts.push(`错因分析：\n${reason}`);
    return parts.length ? parts.join('\n\n') : '（没有记录错因，按标准解法讲解即可）';
}

/** 组装最终提示词；customTemplate 为空时用默认模板（设置里可改写） */
export function buildSvgAnimationPrompt(
    fields: SvgAnimationPromptFields,
    customTemplate?: string | null,
    feedback?: string | null,
    figureReference?: string | null,
): { system: string; user: string } {
    const template = (customTemplate || '').trim() ? customTemplate! : DEFAULT_SVG_ANIMATION_TEMPLATE;
    const system = replaceVariables(template, {
        question_text: (fields.questionText || '').trim() || '（无题目文字）',
        answer_text: (fields.answerText || '').trim() || '（无）',
        analysis: (fields.analysis || '').trim() || '（无）',
        mistake_context: buildMistakeContext(fields),
        figure_reference: (figureReference || '').trim() || '（本题没有配图，按题目文字条件画图）',
        feedback: (feedback || '').trim() || '（无特别要求）',
    }).trim();
    return { system, user: SVG_ANIMATION_REQUEST };
}

/** 从 AI 回复中取出 <svg_animation> 的内容；没有标签时按原文交给净化器 */
export function extractSvgAnimationTag(raw: string): string {
    const open = raw.search(/<svg_animation\b[^>]*>/i);
    if (open === -1) return raw;
    const afterOpen = raw.indexOf('>', open);
    if (afterOpen === -1) return raw;
    const close = raw.toLowerCase().lastIndexOf('</svg_animation>');
    if (close <= afterOpen) return raw;
    return raw.slice(afterOpen + 1, close);
}

/**
 * 【2026-12-29 重写演讲稿】为已有动画重写语音讲解稿（画面不变，只换朗读文字）。
 * 参考 margrop/wrong-notebook 的 DEFAULT_SVG_NARRATION_TEMPLATE（MIT）：把题目 + 现有动画交给模型，
 * 按步骤时间点输出 <narration> JSON 数组；发之前先去掉旧讲解稿，避免模型照抄。
 */
export const DEFAULT_SVG_NARRATION_TEMPLATE = `【角色与核心任务 (ROLE AND CORE TASK)】
你是一位擅长讲题的老师。下面是一道题和已经做好的 SVG 动画讲解（SMIL 动画{{duration_hint}}）。请为这段动画重写语音讲解稿：画面和字幕都不改，只重写每一步要朗读的讲解，让学生边看动画边听讲时更容易听懂。

【题目内容 (QUESTION)】
{{question_text}}

【答案内容 (ANSWER)】
{{answer_text}}

【解析内容 (ANALYSIS)】
{{analysis}}

【她的错因与当时的想法 (MISTAKE)】
{{mistake_context}}

【SVG 动画 (ANIMATION)】
{{svg_animation}}

【讲解稿要求】
- 根据动画中各元素的 begin 时间找出每一步的开始时间（通常是该步字幕出现的时间），每一步写一段，begin 与之一致，第一段 begin 为 0。
- 必须与动画中的画面和字幕内容一致，不能讲画面里没有的步骤；口语化、比字幕更完整，按该步时长每秒约 4 个字（如 5 秒的步骤约 20 字）。
- 如果上面给了「她的错因与当时的想法」，可以顺带点出容易错在哪，语气亲切、不挖苦；没有就按标准解法讲。
- 符号写成读法（如"x 的平方""根号 2""角 ABC"），不要使用 LaTeX，不要写 <、>、& 字符。

【输出格式】
只输出以下标签，标签内是 JSON 数组，不要用 Markdown 代码块包裹，不要输出其他内容：

<narration>
[{"begin": 0, "text": "第一步的讲解"}, {"begin": 5, "text": "第二步的讲解"}]
</narration>`;

/** 重写演讲稿时随提示词发送的用户消息 */
export const SVG_NARRATION_REQUEST = '请为上述动画重写语音讲解稿。';

/** 组装重写演讲稿的提示词；已有讲解稿先去掉，避免模型照抄；时长按现有 SMIL 动画算 */
export function buildSvgNarrationPrompt(fields: SvgAnimationPromptFields, svg: string): { system: string; user: string } {
    const duration = Math.round(getSvgAnimationDuration(svg));
    const system = replaceVariables(DEFAULT_SVG_NARRATION_TEMPLATE, {
        duration_hint: duration > 0 ? `，总时长约 ${duration} 秒` : '',
        question_text: (fields.questionText || '').trim() || '（无题目文字）',
        answer_text: (fields.answerText || '').trim() || '（无）',
        analysis: (fields.analysis || '').trim() || '（无）',
        mistake_context: buildMistakeContext(fields),
        svg_animation: embedNarration(svg, null),
    }).trim();
    return { system, user: SVG_NARRATION_REQUEST };
}

/** 从 AI 回复中取出 <narration> 的内容；没有标签时按原文交给解析器（它会找第一个 JSON 数组） */
export function extractNarrationTag(raw: string): string {
    const open = raw.search(/<narration\b[^>]*>/i);
    if (open === -1) return raw;
    const afterOpen = raw.indexOf('>', open);
    if (afterOpen === -1) return raw;
    const close = raw.toLowerCase().lastIndexOf('</narration>');
    if (close <= afterOpen) return raw;
    return raw.slice(afterOpen + 1, close);
}


/**
 * 自动复查修复（2026-12-27 第二批改进）：版面检查发现越界/挤进字幕区/文字超宽时，
 * 把问题清单和初稿交回模型只做修正（保持步骤、文字、时间不变）。最多调用一次。
 */
export function buildSvgAnimationRepairPrompt(
    baseSystem: string,
    svg: string,
    issues: readonly string[],
): { system: string; user: string } {
    const list = issues.map((issue, i) => `${i + 1}. ${issue}`).join('\n');
    const system = `${baseSystem}

【自动复查修复 (LAYOUT FIX)】
上面要求你制作的动画初稿已经生成，但自动版面检查发现了以下问题：
${list}
请只修正这些问题并重新输出完整的 <svg_animation>…</svg_animation>：解题步骤、文字内容与动画时间保持不变；把越界、重叠或过宽的元素移回安全区（x 30~770、y 30~405），底部 y=420~500 只留给字幕条，标注不要压线。不要解释，不要用 Markdown 代码块。

【需要修复的初稿】
${svg}`;
    return { system, user: '请按上面的复查意见修复 SVG 动画，输出完整的 <svg_animation>。' };
}
