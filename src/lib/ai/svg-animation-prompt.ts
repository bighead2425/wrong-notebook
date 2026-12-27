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

【动画要求】
- 分 3~6 个步骤，每步 4~6 秒，总时长不超过 40 秒；动画只播放一遍，全部元素使用 fill="freeze"，结束时停在完整的解题结论画面。
- 如果上面给了「她的错因与当时的想法」，至少用一步专门讲她当时想岔的地方（先说清正确做法，再点出容易错在哪，语气亲切、不挖苦、不写"你怎么这么笨"一类评价）；没有错因时按标准解法讲。
- 每一步在画面底部的字幕区显示该步的讲解文字（简体中文，每行不超过 24 个字，最多两行），进入下一步时替换为新字幕。
- 动画中的全部文字（标题、标注、表头、字幕和结论）使用简体中文。
- 画面与讲解同步：逐步画出辅助线、标出已知条件、高亮正在讲解的部分、移动或变换图形、写出关键算式。几何题按题目条件画图；非几何题用线段图、数轴、表格、示意图或算式推导等合适的形式。
- 用 SMIL 动画（<animate>、<set>、<animateTransform>、<animateMotion>）实现，用 begin 属性按时间排列（如 begin="4s"）；需要先隐藏的元素设 opacity="0" 再用 <animate> 或 <set> 显示。
- 公式不要用 LaTeX，用普通文字和 Unicode 符号（如 x²、√2、π、×、÷、≤、≥、∠、△、⊥、∥）。
- 输出一个完整的 <svg> 元素，包含 xmlns="http://www.w3.org/2000/svg" 和 viewBox="0 0 800 500"，第一个元素是铺满画面的白色背景 rect；文字用 <text>（font-family="sans-serif"，正文 font-size 18~22），线条为黑色，高亮可用红色 #e53935、蓝色 #1e88e5、绿色 #43a047。
- 语音讲解稿：在 <svg> 开头放一个 <metadata id="narration">，内容为 JSON 数组，每个步骤一项 {"begin": 该步开始的秒数, "text": "朗读的讲解"}，begin 与该步字幕出现的时间一致；第一段 begin 为 0。讲解使用简体中文，口语化、比字幕更完整，按该步时长每秒约 4 个字（如 5 秒的步骤约 20 字）；符号写成读法（如"x 的平方""根号 2""角 ABC"），不要写 <、>、& 字符。
- 只使用基本图形元素：line、polyline、polygon、rect、circle、ellipse、path、text、tspan、g、defs、marker、metadata 以及上述动画元素。
- 代码保持精简：坐标取整数，相同样式放在 <g> 上统一设置，不要重复绘制相同的元素，整个 SVG 控制在 20000 个字符以内。
- 严禁使用 <image>、<script>、<foreignObject>、外部链接、外部字体或事件属性。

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
): { system: string; user: string } {
    const template = (customTemplate || '').trim() ? customTemplate! : DEFAULT_SVG_ANIMATION_TEMPLATE;
    const system = replaceVariables(template, {
        question_text: (fields.questionText || '').trim() || '（无题目文字）',
        answer_text: (fields.answerText || '').trim() || '（无）',
        analysis: (fields.analysis || '').trim() || '（无）',
        mistake_context: buildMistakeContext(fields),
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
