/**
 * 错题「动画讲解」：SVG 净化、讲解稿（内嵌 metadata）与播放所需的时间轴解析。
 * 前后端共用，不要引入服务端模块（不碰 Prisma / fs / Next）。
 *
 * 净化与时间轴解析的思路参考 margrop/wrong-notebook（MIT，见仓库根 ACKNOWLEDGMENTS.md），
 * 按我们「纸上零 AI 内容、只在网页端显示」的规矩做了裁剪：
 *  - 只保留基本图形 + SMIL 动画 + metadata；`<image>`/`<script>`/`<foreignObject>` 一律剥掉；
 *  - 外链（href 非 `#` 开头）、事件属性（on*）、`javascript:`、`@import` 一律去掉；
 *  - 讲解稿 `[{"begin": 秒, "text": "…"}]` 与题目哈希 `sourceHash` 嵌在 SVG 的 <metadata> 里，
 *    不占数据库列、整库快照备份自然带上。
 */

/** 单条动画讲解的最大长度（字符）。提示词要求 ≤ 20000，这里留足余量并防异常大响应。 */
export const MAX_SVG_ANIMATION_LENGTH = 200_000;
/** 讲解稿最多段数 */
export const MAX_NARRATION_SEGMENTS = 20;
/** 单段讲解稿最长字符 */
export const MAX_NARRATION_TEXT_LENGTH = 300;

const SVG_NS = 'http://www.w3.org/2000/svg';

/** 可执行或会嵌入外部内容的元素；<image> 也一并剥掉（动画一律用矢量图形绘制） */
const DANGEROUS_TAG_NAMES = new Set([
    'script', 'foreignobject', 'iframe', 'object', 'embed', 'audio', 'video', 'image',
]);
const ANY_TAG_TOKEN = /<(\/?)([a-zA-Z][\w:.-]*)(?:[\s/][^>]*)?>/g;

const MAX_SANITIZE_PASSES = 10;

/** 改写链接属性的动画（<animate attributeName="href" …>、<set attributeName="xlink:href" …>） */
const HREF_ANIMATIONS = /<(animate|set)\b[^>]*attributeName\s*=\s*["']?(?:xlink:)?href["']?[^>]*?(\/>|>[\s\S]*?<\/\1\s*>)/gi;

/** href 属性（含 xlink:href）；值可能是实体编码或含控制字符 */
const HREF_ATTRIBUTE = /([\s/])(?:xlink:)?href\s*=\s*("[^"]*"|'[^']*'|[^\s>"']+)/gi;
const XML_ENTITY = /&(?:#x([0-9a-f]+)|#(\d+)|(lt|gt|amp|quot|apos));/gi;
const XML_ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

/** 解码 XML 实体（讲解稿文字里的 &lt; &amp; 等） */
export function decodeXmlText(text: string): string {
    return text.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (entity, name: string) => {
        if (name[0] !== '#') return XML_ENTITIES[name.toLowerCase()] ?? entity;
        const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    });
}

/** 解码 href 值中的常见实体并去掉空白/控制字符，避免 jav&#x09;ascript: 一类绕过 */
function normalizedHref(raw: string): string {
    return raw
        .replace(/^["']|["']$/g, '')
        .replace(XML_ENTITY, (_entity, hex: string | undefined, decimal: string | undefined, name: string | undefined) => {
            if (hex) return String.fromCodePoint(parseInt(hex, 16));
            if (decimal) return String.fromCodePoint(Number(decimal));
            return XML_ENTITIES[name?.toLowerCase() ?? ''] ?? '';
        })
        .replace(/[\u0000-\u0020]/g, '')
        .trim();
}

const START_TAG = /<([a-zA-Z][\w:.-]*)((?:\s+[^\s=>/"']+\s*=\s*(?:"[^"]*"|'[^']*'))+)\s*(\/?)>/g;
const ATTRIBUTE = /([^\s=>/"']+)\s*=\s*("[^"]*"|'[^']*')/g;

const TAG_WITH_ATTRS = /<([a-zA-Z][\w:.-]*)((?:\s|\/(?!>))[^>]*)>/g;
const TAG_ATTR_TOKEN = /(\s*\/?\s*)([^\s=>/"']+)\s*=\s*("[^"]*"|'[^']*'|[^\s/>]+)/g;

/** 逐标签扫描并移除危险元素及其子树，避免全局多字符替换产生残留或嵌套绕过 */
function stripDangerousElements(svg: string): string {
    const lower = svg.toLowerCase();
    let out = '';
    let lastIndex = 0;
    const skipStack: string[] = [];

    for (const match of svg.matchAll(ANY_TAG_TOKEN)) {
        const index = match.index ?? 0;
        const full = match[0];
        const isClosing = match[1] === '/';
        const name = match[2].toLowerCase();
        const isSelfClosing = !isClosing && full.endsWith('/>');

        if (skipStack.length === 0) {
            out += svg.slice(lastIndex, index);
        }

        if (DANGEROUS_TAG_NAMES.has(name)) {
            if (isClosing) {
                const top = skipStack.lastIndexOf(name);
                if (top !== -1) skipStack.length = top;
            } else if (!isSelfClosing && lower.includes(`</${name}`, index + full.length)) {
                skipStack.push(name);
            }
        } else if (skipStack.length === 0) {
            out += full;
        }

        lastIndex = index + full.length;
    }

    if (skipStack.length === 0) {
        out += svg.slice(lastIndex);
    }
    return out;
}

function hasDangerousElement(svg: string): boolean {
    for (const match of svg.matchAll(ANY_TAG_TOKEN)) {
        if (DANGEROUS_TAG_NAMES.has(match[2].toLowerCase())) return true;
    }
    return false;
}

/** 逐标签剥离事件处理器属性（onload、onclick 等） */
function stripEventHandlerAttributes(svg: string): string {
    return svg.replace(TAG_WITH_ATTRS, (_tag, name: string, attrPart: string) => {
        const selfClosing = attrPart.endsWith('/');
        const body = selfClosing ? attrPart.slice(0, -1) : attrPart;
        const cleaned = body.replace(TAG_ATTR_TOKEN, (match, _sep: string, attrName: string) => (
            /^on[a-z]/i.test(attrName) ? '' : match
        ));
        return `<${name}${cleaned}${selfClosing ? '/' : ''}>`;
    });
}

function hasEventHandlerAttribute(svg: string): boolean {
    for (const [, , attrPart] of svg.matchAll(TAG_WITH_ATTRS)) {
        const body = attrPart.endsWith('/') ? attrPart.slice(0, -1) : attrPart;
        for (const [, , attrName] of body.matchAll(TAG_ATTR_TOKEN)) {
            if (/^on[a-z]/i.test(attrName)) return true;
        }
    }
    return false;
}

/**
 * 修复同一元素中重复出现的属性（XML 不允许重复属性，浏览器解析含重复属性的 SVG 会整张失败）。
 * 模型画折线时常把 <line> 写成 x1 y1 x2 y2 x2 y2…：按原意改成 <polyline>；其他重复属性只保留第一个。
 */
function repairDuplicateSvgAttributes(svg: string): string {
    return svg.replace(START_TAG, (tag: string, name: string, attrText: string, selfClosing: string) => {
        const attributes = [...attrText.matchAll(ATTRIBUTE)].map(([, key, value]) => ({ key, value }));
        const counts = new Map<string, number>();
        for (const { key } of attributes) counts.set(key, (counts.get(key) ?? 0) + 1);
        if (![...counts.values()].some((count) => count > 1)) return tag;

        const close = selfClosing ? '/>' : '>';
        const kept = new Map<string, string>();
        for (const { key, value } of attributes) {
            if (!kept.has(key)) kept.set(key, value);
        }
        const unquote = (value: string) => value.slice(1, -1).trim();
        const xs = attributes.filter((attr) => attr.key === 'x2').map((attr) => unquote(attr.value));
        const ys = attributes.filter((attr) => attr.key === 'y2').map((attr) => unquote(attr.value));
        if (name.toLowerCase() === 'line' && xs.length > 1 && xs.length === ys.length && kept.has('x1') && kept.has('y1')) {
            const points = [`${unquote(kept.get('x1')!)},${unquote(kept.get('y1')!)}`, ...xs.map((x, i) => `${x},${ys[i]}`)];
            const rest = [...kept].filter(([key]) => !['x1', 'y1', 'x2', 'y2', 'fill'].includes(key));
            const attrs = [`points="${points.join(' ')}"`, 'fill="none"', ...rest.map(([key, value]) => `${key}=${value}`)];
            return `<polyline ${attrs.join(' ')}${close}`;
        }
        return `<${name} ${[...kept].map(([key, value]) => `${key}=${value}`).join(' ')}${close}`;
    });
}

/**
 * 从 AI 回复中取出 <svg>…</svg> 并净化；没有有效 SVG、超长或净化后为空时返回 null。
 * 保留 SMIL 动画元素；讲解稿会重新规范化（无效时删除）。
 */
export function sanitizeSvgAnimation(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const start = raw.search(/<svg[\s/>]/i);
    const end = raw.toLowerCase().lastIndexOf('</svg>');
    if (start === -1 || end === -1 || end < start) return null;

    let svg = raw.slice(start, end + '</svg>'.length);
    if (svg.length > MAX_SVG_ANIMATION_LENGTH) return null;

    // 删除一处可能拼出新的危险片段（如 <scr<script>ipt>），反复净化直到结果不再变化
    let previous: string;
    let pass = 0;
    do {
        if (pass++ > MAX_SANITIZE_PASSES) return null;
        previous = svg;
        svg = svg.replace(/<!--[\s\S]*?-->/g, '');
        svg = svg.replace(/<!DOCTYPE[^>]*>/gi, '');
        svg = svg.replace(/<\?[\s\S]*?\?>/g, '');
        svg = stripDangerousElements(svg);
        svg = stripEventHandlerAttributes(svg);
        // 只允许指向本文档内部的链接（#id）；外链与 javascript: 去掉
        svg = svg.replace(HREF_ATTRIBUTE, (attribute, separator, rawValue: string) => {
            const value = normalizedHref(rawValue);
            return value.startsWith('#') ? attribute : separator;
        });
        // 会改写 href 的动画去掉，避免单独打开 SVG 时被改写
        svg = svg.replace(HREF_ANIMATIONS, '');
        // 样式中的外部资源与脚本
        svg = svg.replace(/@import[^;]*;?/gi, '');
        svg = svg.replace(/url\(\s*(['"]?)(?!#)[^)]*\)/gi, 'none');
        svg = svg.replace(/(?:javascript|vbscript)\s*:/gi, '');
        svg = svg.replace(/\bdata\s*:(?!image\/)/gi, '');
    } while (svg !== previous);

    if (hasDangerousElement(svg) || hasEventHandlerAttribute(svg)) return null;
    svg = repairDuplicateSvgAttributes(svg);
    if (!/<svg[^>]*\sxmlns\s*=/i.test(svg)) {
        svg = svg.replace(/<svg/i, `<svg xmlns="${SVG_NS}"`);
    }
    if (!/<svg[\s>]/i.test(svg)) return null;
    if (!/<(line|polyline|polygon|rect|circle|ellipse|path|text|tspan)\b/i.test(svg)) return null;
    return embedNarration(svg, getEmbeddedNarration(svg));
}

/** 语音讲解稿的一段：动画播放到 begin 秒时对应文字 */
export interface NarrationSegment {
    begin: number;
    text: string;
}

/**
 * 讲解稿保存在 SVG 内的 <metadata id="narration"> 中，内容为 JSON 数组 [{"begin":0,"text":"…"}]；
 * 浏览器不显示 metadata，不需要单独的数据库字段，备份随动画一起保存。
 */
const NARRATION_METADATA = /<metadata\b[^>]*\bid\s*=\s*["']narration["'][^>]*>([\s\S]*?)<\/metadata\s*>/gi;

/**
 * 校验讲解稿：JSON 字符串或数组，每段需有非负的 begin（秒）和非空 text；
 * 按 begin 排序，同一时间的多段合并，过长的文字截断。没有有效段落时返回 null。
 */
export function parseNarration(raw: unknown): NarrationSegment[] | null {
    let value = raw;
    if (typeof value === 'string') {
        const start = value.indexOf('[');
        const end = value.lastIndexOf(']');
        if (start === -1 || end < start) return null;
        try {
            value = JSON.parse(value.slice(start, end + 1));
        } catch {
            return null;
        }
    }
    if (!Array.isArray(value)) return null;

    const segments: NarrationSegment[] = [];
    for (const entry of value) {
        if (!entry || typeof entry !== 'object') continue;
        const { begin, text } = entry as { begin?: unknown; text?: unknown };
        const time = typeof begin === 'number' ? begin : typeof begin === 'string' ? parseClockValue(begin) : null;
        if (time === null || !Number.isFinite(time) || time < 0 || typeof text !== 'string') continue;
        const content = text.replace(/\s+/g, ' ').trim();
        if (content) segments.push({ begin: Math.round(time * 100) / 100, text: content });
    }
    segments.sort((a, b) => a.begin - b.begin);

    const merged: NarrationSegment[] = [];
    for (const segment of segments) {
        const last = merged[merged.length - 1];
        if (last && last.begin === segment.begin) last.text = `${last.text} ${segment.text}`;
        else merged.push({ ...segment });
    }
    const result = merged.slice(0, MAX_NARRATION_SEGMENTS)
        .map((segment) => ({ ...segment, text: segment.text.slice(0, MAX_NARRATION_TEXT_LENGTH) }));
    return result.length > 0 ? result : null;
}

/** 读取 SVG 中保存的讲解稿；没有或无效时返回 null */
export function getEmbeddedNarration(svg: string): NarrationSegment[] | null {
    for (const match of svg.matchAll(NARRATION_METADATA)) {
        const narration = parseNarration(decodeXmlText(match[1]));
        if (narration) return narration;
    }
    return null;
}

/**
 * 把讲解稿写入 SVG（替换已有的讲解稿，放在根元素开头）；narration 为 null 时只删除已有的讲解稿
 */
export function embedNarration(svg: string, narration: NarrationSegment[] | null): string {
    const stripped = svg.replace(NARRATION_METADATA, '');
    if (!narration?.length) return stripped;
    // 文字中的 < & 需转义，否则 HTML 解析器会把它当作标签
    const json = JSON.stringify(narration).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return stripped.replace(/<svg\b[^>]*>/i, (open) => `${open}<metadata id="narration">${json}</metadata>`);
}

/* ============================================================
 * 题目来源哈希（点子 C：题目/答案/解析/错因改过之后提示"讲解可能对不上"）
 * 用 FNV-1a 32 位纯 JS 计算：前后端同步、无需 crypto.subtle、无依赖。
 * ============================================================ */

export interface AnimationSourceFields {
    questionText?: string | null;
    answerText?: string | null;
    analysis?: string | null;
    mistakeAnalysis?: string | null;
    wrongAnswerText?: string | null;
}

const SOURCE_HASH_METADATA = /<metadata\b[^>]*\bid\s*=\s*["']source-hash["'][^>]*>([\s\S]*?)<\/metadata\s*>/gi;

/** 参与讲解生成的字段拼起来算一个短哈希；字段顺序固定，前后端同口径 */
export function sourceHashOf(fields: AnimationSourceFields): string {
    const text = [
        fields.questionText,
        fields.answerText,
        fields.analysis,
        fields.mistakeAnalysis,
        fields.wrongAnswerText,
    ]
        .map((s) => (s ?? '').replace(/\r\n/g, '\n').trim())
        .join('\u0001');
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
}

/** 读取 SVG 里记录的来源哈希；旧动画（没有该 metadata）返回 null */
export function getEmbeddedSourceHash(svg: string): string | null {
    for (const match of svg.matchAll(SOURCE_HASH_METADATA)) {
        const value = decodeXmlText(match[1]).trim();
        if (/^[a-f0-9]{8}$/i.test(value)) return value.toLowerCase();
    }
    return null;
}

/** 把来源哈希写入 SVG（替换旧的），放在根元素开头 narration 之后也无妨（解析不依赖顺序） */
export function embedSourceHash(svg: string, hash: string): string {
    const stripped = svg.replace(SOURCE_HASH_METADATA, '');
    return stripped.replace(/<svg\b[^>]*>/i, (open) => `${open}<metadata id="source-hash">${hash}</metadata>`);
}

/* ============================================================
 * SMIL 时间轴解析（播放器用）
 * ============================================================ */

const ANIMATION_TAG = /<(?:animate|animateTransform|animateMotion|set)\b[^>]*>/gi;

function readAttribute(tag: string, name: string): string | null {
    const match = tag.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i'));
    return match ? (match[2] ?? match[3] ?? '').trim() : null;
}

/** 解析 SMIL 时钟值（如 2s、500ms、1.5、0:05、1min），无法解析时返回 null */
export function parseClockValue(value: string | null): number | null {
    if (!value) return null;
    const v = value.trim();
    const clock = v.match(/^(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/);
    if (clock) return Number(clock[1] ?? 0) * 3600 + Number(clock[2]) * 60 + Number(clock[3]);
    const timed = v.match(/^(\d+(?:\.\d+)?)(h|min|s|ms)?$/);
    if (!timed) return null;
    const unit = { h: 3600, min: 60, s: 1, ms: 0.001 }[timed[2] ?? 's'] ?? 1;
    return Number(timed[1]) * unit;
}

/**
 * 动画总时长（秒）：各 SMIL 动画元素 begin + dur × repeatCount 的最大值；
 * begin 取列表中第一个时钟值，引用其他元素（如 a.end）或无限循环的动画不计入。
 */
export function getSvgAnimationDuration(svg: string): number {
    let total = 0;
    for (const tag of svg.match(ANIMATION_TAG) || []) {
        const beginRaw = readAttribute(tag, 'begin');
        const begin = beginRaw === null ? 0 : parseClockValue(beginRaw.split(';')[0]);
        if (begin === null) continue;
        const repeat = readAttribute(tag, 'repeatCount');
        if (repeat === 'indefinite' || readAttribute(tag, 'repeatDur') === 'indefinite') continue;
        const dur = parseClockValue(readAttribute(tag, 'dur')) ?? 0;
        const count = repeat && Number.isFinite(Number(repeat)) ? Number(repeat) : 1;
        total = Math.max(total, begin + dur * count);
    }
    return total;
}

/** 字幕区：画面下方这一比例以下的文字视为字幕（旧动画没有讲解稿时，从字幕提取步骤文字） */
const SUBTITLE_AREA_TOP = 0.78;

const VISIBILITY_ATTRIBUTES = new Set(['opacity', 'visibility', 'display', 'fill-opacity']);

function isHiddenValue(attribute: string, value: string | null): boolean {
    if (value === null) return false;
    const v = value.trim();
    if (attribute === 'visibility') return v === 'hidden';
    if (attribute === 'display') return v === 'none';
    return Number(v) === 0;
}

/**
 * 元素开始显示的时间：从自身向上找控制可见性的 <set>/<animate>，取显示动画的 begin；
 * 一直可见时为 0，无法确定（如 begin 引用其他元素）时返回 null
 */
function getAppearTime(element: Element, root: Element): number | null {
    for (let node: Element | null = element; node && node !== root; node = node.parentElement) {
        for (const child of Array.from(node.children)) {
            const tag = child.localName;
            if (tag !== 'set' && tag !== 'animate') continue;
            const attribute = child.getAttribute('attributeName') ?? '';
            if (!VISIBILITY_ATTRIBUTES.has(attribute)) continue;
            const target = child.getAttribute('to') ?? child.getAttribute('values')?.split(';').pop() ?? null;
            if (isHiddenValue(attribute, target)) continue;
            return parseClockValue((child.getAttribute('begin') ?? '0').split(';')[0]);
        }
    }
    return 0;
}

/**
 * 没有讲解稿的旧动画：从画面底部字幕区的 <text> 提取文字，按出现时间分段。
 * 参数为已渲染的 SVG 根元素（只在浏览器中调用）。
 */
export function extractSubtitleNarration(root: Element): NarrationSegment[] | null {
    const viewBox = root.getAttribute('viewBox')?.split(/[\s,]+/).map(Number);
    const height = viewBox?.length === 4 && viewBox[3] > 0 ? viewBox[1] + viewBox[3] : parseFloat(root.getAttribute('height') ?? '');
    if (!(height > 0)) return null;
    const top = viewBox?.length === 4 ? viewBox[1] + viewBox[3] * SUBTITLE_AREA_TOP : height * SUBTITLE_AREA_TOP;

    const lines: { begin: number; y: number; text: string }[] = [];
    for (const text of Array.from(root.querySelectorAll('text'))) {
        if (text.closest('defs, metadata')) continue;
        const y = parseFloat(text.getAttribute('y') ?? text.querySelector('tspan[y]')?.getAttribute('y') ?? '');
        if (!(y >= top)) continue;
        const tspans = Array.from(text.querySelectorAll('tspan'));
        const content = (tspans.length > 0 ? tspans.map((tspan) => tspan.textContent ?? '').join(' ') : text.textContent ?? '')
            .replace(/\s+/g, ' ').trim();
        const begin = getAppearTime(text, root);
        if (content && begin !== null) lines.push({ begin, y, text: content });
    }
    lines.sort((a, b) => a.begin - b.begin || a.y - b.y);
    return parseNarration(lines.map(({ begin, text }) => ({ begin, text })));
}

/** 由 viewBox（或 width/height）得出宽高比，缺省为 8:5 */
export function getSvgAspectRatio(svg: string): number {
    const root = svg.match(/<svg\b[^>]*>/i)?.[0] ?? '';
    const viewBox = readAttribute(root, 'viewBox')?.split(/[\s,]+/).map(Number);
    if (viewBox?.length === 4 && viewBox[2] > 0 && viewBox[3] > 0) return viewBox[2] / viewBox[3];
    const width = parseFloat(readAttribute(root, 'width') ?? '');
    const height = parseFloat(readAttribute(root, 'height') ?? '');
    return width > 0 && height > 0 ? width / height : 8 / 5;
}

/**
 * 放进 sandbox iframe 的文档：CSP 禁止加载任何外部资源与执行脚本，SVG 铺满画面。
 * （即便净化漏了东西，这里也是第二道保险。）
 */
export function buildSvgAnimationDocument(svg: string): string {
    return '<!doctype html><html><head><meta charset="utf-8">'
        + '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:">'
        + '<style>html,body{margin:0;height:100%;background:#fff;overflow:hidden}svg{display:block;width:100%;height:100%}</style>'
        + `</head><body>${svg}</body></html>`;
}
