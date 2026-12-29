/**
 * 框坐标 —— P7「存坐标、不烧像素」的解析、校验与几何。
 *
 * ── 为什么要有这个模块 ──────────────────────────────────────────────
 * 录入时在照片上画四种框（P5 / §九 #5）：
 *
 *   绿 scope       作用域，可叠，取合集 —— 见绿框即"这是一道题"
 *   红 question    题干
 *   蓝 handwriting 她的手写作答
 *   橙 figure      题图（不可 OCR 的图像）
 *
 * 旧做法是**把框线直接画进图片像素**（`image-cropper.tsx` 的 buildRegionCanvas），
 * 一旦烘死就不可逆：想"正面印不带框的原图"就得回头识别并擦掉框线。
 * 现在改成**只存坐标**，于是一张原图 + 一份坐标能派生出四种视图：
 *
 *   正面图 = 原图本身（天然无框）        ← 他思考原文第 14 行要的"原页面的样子"
 *   净版   = 原图 − 蓝框 − 橙框（涂白）   ← 反面印这个
 *   题图   = 橙框区域单独裁出            ← 放在题干右下角
 *   OCR 输入 = 净版
 *
 * ── 两条必须守住的规矩 ──────────────────────────────────────────────
 * ① 坐标**必须连基准图宽高 + 旋转一起存**。只存 x/y/w/h 的话，迟到一次旋转就是
 *    "不报错、只画错"（`rectSpaceStaleRef` 的教训：宁可这一道没有标记，
 *    也不能给一个位置错误的绿框）。
 * ② 涂白**不看优先级**。设计里说"重叠处归高优先级、低优先级原地留白"，听起来要一堆
 *    两两规则；但"涂白"这个动作里**蓝和橙都要涂**，所以直接取并集即天然满足优先
 *    —— 规则塌缩成一个循环，不必实现矩形切分这种容易出错的东西。
 *    （优先级真正会用到的地方是"逐像素打单一标签"，本轮没有这个需求。）
 *
 * 本模块是纯函数：不碰 DOM、不碰数据库、不碰 canvas。
 */

import { normalizeRotation, rotatedSize, rotateRect, type Rect } from './image-rotation';

/**
 * 四种框的语义（本模块与数据库里的**规范命名**）。
 *
 * ⚠️ 【M1 / 2026-09-26 澄清】组件 `image-cropper.tsx` 的 UI 用的是**另一套历史名字**：
 *      question ←→ question   （红，一致）
 *      answer   ←→ handwriting（蓝，"手写答案"早期叫 answer）
 *      region   ←→ scope      （绿，"一道题的范围"早期叫 region）
 *      figure   ←→ figure     （橙，M1 新增，两套同名）
 *    两套名字指的是同一件事，**转换只允许经 `toCropBoxKind` / `toLabelKind` 这一对函数**，
 *    不许在别处手写映射 —— 这类"名字像但不是同一个"的地方最容易静默错位。
 */
export type CropBoxKind = 'scope' | 'question' | 'handwriting' | 'figure';

/** 组件 UI 侧的框类型（历史命名）。只用于跨层转换，业务代码一律用 `CropBoxKind`。 */
export type LabelKind = 'question' | 'answer' | 'region' | 'figure';

/** UI 名 → 规范名。认不出的返回 null（调用方自己决定当"没框"还是报错）。 */
export function toCropBoxKind(kind: string): CropBoxKind | null {
    switch (kind) {
        case 'question':
            return 'question';
        case 'answer':
            return 'handwriting';
        case 'region':
            return 'scope';
        case 'figure':
            return 'figure';
        default:
            return null;
    }
}

/** 规范名 → UI 名。 */
export function toLabelKind(kind: CropBoxKind): LabelKind {
    switch (kind) {
        case 'question':
            return 'question';
        case 'handwriting':
            return 'answer';
        case 'scope':
            return 'region';
        case 'figure':
            return 'figure';
    }
}

/**
 * **作用域层**：只划范围、**不参与**「告诉 AI 这段是什么」的判定。
 *   scope 绿 = 一道题的范围（同时是裁剪边界）
 *
 * ⚠️ 2026-09-26 修：**橙框（figure）不属于这一层**。
 *    设计《看流程图的思考与补充_比对结论》§B 写的是两层：
 *      第一层 作用域 = 绿框（可叠、取合集）
 *      第二层 语义   = 蓝 > 橙 > 红（在同一张图上分三类像素）
 *    本函数原先把 `figure` 也算作分区，导致橙框被当成"跟绿框同类的范围标记"
 *    而从 `labelBoxes` 里排除 ⇒ 红蓝重叠分图时橙框坐标被连坐丢弃
 *    ⇒ 打印端裁不出题图（线上 bug：SX20260926002）。
 *
 *    判断依据不是"橙框像不像绿框"，而是**它跟谁是同层**：
 *    橙框和红蓝框一样要回答"这段像素是什么"，所以它在语义层，不在作用域层。
 */
export function isScopeKind(kind: CropBoxKind): boolean {
    return kind === 'scope';
}

export const CROP_BOX_KINDS: readonly CropBoxKind[] = [
    'scope',
    'question',
    'handwriting',
    'figure',
];

/** 人话标签（给孩子看的纸面、给家长看的后台都用这一份） */
export const CROP_KIND_LABEL: Record<CropBoxKind, string> = {
    scope: '绿框 · 作用域',
    question: '红框 · 题干',
    handwriting: '蓝框 · 手写',
    figure: '橙框 · 题图',
};

/**
 * 优先级：蓝 > 橙 > 红（绿是"作用域"层，不与语义框同层比较）。
 * ⚠️ 目前只用于**校验与展示**，涂白走并集（见文件头 ②）。
 */
export const CROP_KIND_PRIORITY: Record<CropBoxKind, number> = {
    handwriting: 3,
    figure: 2,
    question: 1,
    scope: 0,
};

export interface CropBox {
    kind: CropBoxKind;
    x: number;
    y: number;
    w: number;
    h: number;
}

/** 这套坐标是基于哪张图量的 —— 换旋转/换尺寸就会失效，所以必须一起存 */
export interface CropBase {
    w: number;
    h: number;
    /** 顺时针为正，0 / 90 / 180 / 270 */
    rotation: number;
}

export interface CropRegions {
    boxes: CropBox[];
    base: CropBase;
}

export function isCropBoxKind(value: unknown): value is CropBoxKind {
    return typeof value === 'string' && (CROP_BOX_KINDS as readonly string[]).includes(value);
}

function toPositiveNumber(value: unknown): number | null {
    const n = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * 解析存库的 JSON 字符串。
 *
 * 形状不对一律返回 `null`（= 当成"没有框"），**绝不半信半疑地拼一个框出来** ——
 * 框错位的后果是"净版里手写没擦干净"，孩子一眼看到自己的答案，比没有净版更糟。
 * 调用方拿到 null 就走兜底：原图 + 一行小字「翻回正面看题」，并提示她补画框。
 */
export function parseCropRegions(raw: unknown): CropRegions | null {
    let data: unknown = raw;
    if (typeof raw === 'string') {
        const s = raw.trim();
        if (!s) return null;
        try {
            data = JSON.parse(s);
        } catch {
            return null;
        }
    }
    if (!data || typeof data !== 'object') return null;

    const obj = data as Record<string, unknown>;
    const baseRaw = obj.base as Record<string, unknown> | undefined;
    if (!baseRaw || typeof baseRaw !== 'object') return null;

    const baseW = toPositiveNumber(baseRaw.w);
    const baseH = toPositiveNumber(baseRaw.h);
    if (baseW === null || baseH === null || baseW <= 0 || baseH <= 0) return null;

    const boxesRaw = obj.boxes;
    if (!Array.isArray(boxesRaw)) return null;

    const boxes: CropBox[] = [];
    for (const item of boxesRaw) {
        if (!item || typeof item !== 'object') return null;
        const b = item as Record<string, unknown>;
        if (!isCropBoxKind(b.kind)) return null;
        const x = toPositiveNumber(b.x);
        const y = toPositiveNumber(b.y);
        const w = toPositiveNumber(b.w);
        const h = toPositiveNumber(b.h);
        // 零面积框没有意义，直接丢掉而不是留着污染并集
        if (x === null || y === null || w === null || h === null || w <= 0 || h <= 0) continue;
        boxes.push({ kind: b.kind, x, y, w, h });
    }

    return {
        boxes,
        base: { w: baseW, h: baseH, rotation: normalizeRotation(baseRaw.rotation) },
    };
}

/** 序列化回 JSON 字符串（写入 `ErrorItem.cropRegions`）。只留整数，省库也省得读时对不平。 */
export function serializeCropRegions(regions: CropRegions): string {
    return JSON.stringify({
        boxes: regions.boxes.map((b) => ({
            kind: b.kind,
            x: Math.round(b.x),
            y: Math.round(b.y),
            w: Math.round(b.w),
            h: Math.round(b.h),
        })),
        base: {
            w: Math.round(regions.base.w),
            h: Math.round(regions.base.h),
            rotation: normalizeRotation(regions.base.rotation),
        },
    });
}

/**
 * 校验，返回**人话**的问题清单（空数组 = 没问题）。
 * 只报不改：调用方（录入保存前）拿它决定是拦下来还是放行。
 */
export function validateCropRegions(regions: CropRegions): string[] {
    const errors: string[] = [];
    const { base, boxes } = regions;

    if (!(base.w > 0) || !(base.h > 0)) {
        errors.push('基准图尺寸缺失：没有基准宽高，框的位置无从换算');
    }

    const outOfBase = boxes.filter(
        (b) => b.x + b.w > base.w + 1 || b.y + b.h > base.h + 1,
    );
    if (outOfBase.length > 0) {
        errors.push(`有 ${outOfBase.length} 个框超出了基准图范围（坐标与基准图对不上）`);
    }

    if (!boxes.some((b) => b.kind === 'question') && boxes.length > 0) {
        errors.push('没有红框：题干范围只能退回整图（特殊情况 2 允许，但需留意）');
    }

    return errors;
}

/* ============================ 几何 ============================ */

export function toRect(box: CropBox): Rect {
    return { x: box.x, y: box.y, w: box.w, h: box.h };
}

function intersects(a: Rect, b: Rect): boolean {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/* ============================ 坐标系换算 ============================ */

/**
 * 把一份坐标包从"原坐标系"换算到"裁剪后的那张图"的坐标系。
 *
 * ── 为什么需要它（2026-09-26 二修，这是 M1 最容易埋雷的一步）──────────
 * 编辑器在照片上量框，量出来的是**工作画布**坐标；但存进 `originalImageUrl` 的是
 * **按导出区裁过的**那张图。两者原点不同，若把工作画布坐标直接存下去，
 * 读取端（`useFigureImages` → `toPixelRects`，它拿 `originalImageUrl` 的自然尺寸
 * 去比 `base`）就会照着错的原点去裁 —— 表现为**不报错、只裁歪**，
 * 纸上净版一块白、题图位置不对。
 *
 * 换算就是三步，顺序不能乱：
 *   ① 平移：`(x - offsetX, y - offsetY)` —— 减去导出区左上角，把原点挪到新图左上角；
 *   ② 缩放：`× scale` —— 新图比截取区小（压缩）时按比例缩；
 *   ③ 新 base 换成新图尺寸。
 *
 * ⚠️ 当前调用方传的 `scale` 是 1（`toBlob` 不改尺寸，压缩发生在更后面的
 * `processImageFile`，而读取端拿的是**实际存下来的图**的自然尺寸，两边同比例）。
 * 参数留着是因为"缩放"这一步一旦将来需要，漏掉就是上面说的静默裁歪；
 * 把公式集中在这里并配单测，好过散在组件里靠肉眼。
 */
export function rebaseCropRegions(
    regions: CropRegions,
    frame: { offsetX: number; offsetY: number; scaleX?: number; scaleY?: number; baseW: number; baseH: number },
): CropRegions {
    const sx = frame.scaleX ?? 1;
    const sy = frame.scaleY ?? 1;
    return {
        boxes: regions.boxes.map((b) => ({
            kind: b.kind,
            x: (b.x - frame.offsetX) * sx,
            y: (b.y - frame.offsetY) * sy,
            w: b.w * sx,
            h: b.h * sy,
        })),
        base: { w: frame.baseW, h: frame.baseH, rotation: regions.base.rotation },
    };
}

/**
 * 只留与给定矩形**有交集**的框（裁剪路专用）。
 *
 * 判据是"有交集"而不是"被完全包含"：一道题的绿框可能只画了一半盖在图边上，
 * 完全包含的判据会把这道题的框整个丢掉 —— 宁可多留一个，也别让净版少擦一块。
 */
export function clipCropBoxes(regions: CropRegions, clip: Rect): CropBox[] {
    return regions.boxes.filter(
        (b) => b.x + b.w > clip.x && b.y + b.h > clip.y && b.x < clip.x + clip.w && b.y < clip.y + clip.h,
    );
}

/**
 * 把**橙框**的坐标换算到「分图产物」的坐标系上（题干在上 + gap + 答案堆叠）。
 *
 * ── 为什么需要它（2026-09-26 三修）──────────────────────────────────
 * "省🔡"打开且红蓝框重叠时，这一页（或这一块绿框）会被重排成一张拼图：
 *
 *     ┌──────────────┐
 *     │  题干区 stem  │ ← 原图 (tx,ty,tw,th) 那块**原样贴在 (0,0)**
 *     ├──────────────┤ gap
 *     │  答案 1       │ ← 蓝框原图，重新堆叠
 *     │  答案 2       │
 *     └──────────────┘
 *
 * 红/蓝/绿框都被搬了位置 ⇒ 旧坐标作废（本该丢弃）。
 * **但橙框没被搬**：它如果落在题干区里，位置关系原封不动，
 * 新坐标 = 旧坐标 − (tx,ty)。丢了它就等于"题图永远裁不出来"
 * —— 线上 bug SX20260926002 就是这么来的（当时是一刀切丢全部）。
 *
 * 落在这块题干区**之外**的橙框：位置已经变了，**宁可丢也不给错坐标**
 * （错坐标会把别处的像素当题图裁上纸，比没有题图更糟）。
 *
 * ⚠️ 只保留 `figure`。红/蓝/绿的坐标在这张拼图上没有意义，
 *    留下去会让读取端照着旧位置涂白 —— 那才是真会擦坏东西的错误。
 *
 * @param boxes 已换算到**绿框/裁剪区坐标系**的框（见 `clipCropBoxes`）
 * @param stem  题干区在**同一坐标系**里的位置
 * @param base  分图产物的尺寸（`canvas.width/height`）—— 必须与真正存下来的那张图一致
 */
export function figuresForSplit(
    boxes: readonly CropBox[],
    stem: Rect,
    base: { w: number; h: number },
): CropBox[] {
    if (!(base.w > 0) || !(base.h > 0)) return [];

    const out: CropBox[] = [];
    for (const b of boxes) {
        if (b.kind !== 'figure') continue;
        if (!intersects(b, stem)) continue;

        // 平移到题干区原点
        const nx = b.x - stem.x;
        const ny = b.y - stem.y;

        // 再夹进产物范围（正常情况下橙框在题干区内，这一步只是防御；
        // 夹取用"求交集"而不是只改宽高，否则越界的框会把多出来的部分算进去）
        const x0 = Math.max(0, nx);
        const y0 = Math.max(0, ny);
        const x1 = Math.min(base.w, nx + b.w);
        const y1 = Math.min(base.h, ny + b.h);
        const w = x1 - x0;
        const h = y1 - y0;
        if (!(w > 0) || !(h > 0)) continue;

        out.push({ kind: 'figure', x: x0, y: y0, w, h });
    }
    return out;
}

/** 多个矩形的并集包围盒；空数组返回 null */
export function unionRect(rects: readonly Rect[]): Rect | null {    if (rects.length === 0) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const r of rects) {
        minX = Math.min(minX, r.x);
        minY = Math.min(minY, r.y);
        maxX = Math.max(maxX, r.x + r.w);
        maxY = Math.max(maxY, r.y + r.h);
    }
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/**
 * 合并**相互连通**的矩形（连通分量 + 并集包围盒）。
 *
 * 为什么不是"两两能叠就并"：A∩B、B∩C 但 A∩C=∅ 时，三个框其实是一道题的三段，
 * 必须并成一个；两两规则会在这种"链式相邻"下漏掉。（同 `image-cropper.tsx`
 * 的 `mergeRegions`。）
 *
 * 并出来的包围盒是**保守**的（可能多吃一点空白），这对"涂白"是安全方向：
 * 多吃的是题目周围的留白，少吃的才是没擦干净的手写。
 */
export function mergeConnectedRects(rects: readonly Rect[]): Rect[] {
    const pool = rects.map((r) => ({ ...r }));
    const out: Rect[] = [];

    while (pool.length > 0) {
        const group = [pool.shift() as Rect];
        let grew = true;
        while (grew) {
            grew = false;
            for (let i = pool.length - 1; i >= 0; i--) {
                if (group.some((g) => intersects(g, pool[i]))) {
                    group.push(pool.splice(i, 1)[0]);
                    grew = true;
                }
            }
        }
        out.push(unionRect(group) as Rect);
    }
    return out;
}

/**
 * 换一套坐标系：把**基于 `base` 量的**矩形，映射到 `target`（可能转过、可能缩放过）的坐标系里。
 *
 * 分两步，且**顺序不能反**：
 *   ① 先转（用 `base` 自己的宽高做参照系，与 image-cropper 的 rotateRect 完全同一套数学）；
 *   ② 再缩（按"转完之后 base 的显示尺寸"到 target 的比例）。
 *
 * ⚠️ 第 ② 步的分母必须是**转过之后**的 base 尺寸（`rotatedSize`），
 *    用转之前的宽高会在 90/270 时把 x/y 的比例搞反 —— 又是"不报错、只画错"。
 */
export function mapRect(rect: Rect, base: CropBase, target: CropBase): Rect {
    const step = normalizeRotation(target.rotation - base.rotation);
    const rotated = rotateRect(rect, base.w, base.h, step);
    const baseShown = rotatedSize(base.w, base.h, step);
    const sx = target.w / baseShown.w;
    const sy = target.h / baseShown.h;
    return {
        x: rotated.x * sx,
        y: rotated.y * sy,
        w: rotated.w * sx,
        h: rotated.h * sy,
    };
}

/* ====================== 净版计划（M2 主路） ====================== */

export interface NetVersionPlan {
    /**
     * 题干范围。红框并集的包围盒；没有红框退回绿框；两者都没有 = null（= 整图）。
     * 这就是"特殊情况 1/2"的落点：没有任何框 → 不涂白、整图当题干。
     */
    questionArea: Rect | null;
    /**
     * 要涂白的矩形（**蓝 ∪ 橙**，重叠已合并）。
     * 直接渲染成白块即可得净版；不需要 AI、不需要 inpainting。
     */
    fills: Rect[];
    /** 题图区（橙框逐个保留），裁出来放到题干右下角 */
    figures: Rect[];
    /** 四类框各有多少，用于判断走主路还是兜底 */
    counts: Record<CropBoxKind, number>;
    /**
     * 走不了"按框涂白"主路的情形 —— 由调用方决定走哪条兜底：
     *   'no-boxes'  一个框都没有 → 原图直接用，别涂
     *   'no-handwriting' 没有蓝框 → 可能是"完全不会"（特殊情况 3），不涂就是净版
     */
    fallback: null | 'no-boxes';
}

/**
 * 由框坐标算出"怎么从原图得到净版"。
 *
 * 纯几何、无副作用 ⇒ **可以写单测钉住**，这正是 M2 从"技术风险最高"降级为
 * "确定性操作"的依据：手写在哪是框出来的、坐标已知，涂白就是净版。
 */
export function planNetVersion(regions: CropRegions | null): NetVersionPlan {
    const boxes = regions?.boxes ?? [];
    const counts: Record<CropBoxKind, number> = {
        scope: 0,
        question: 0,
        handwriting: 0,
        figure: 0,
    };
    for (const b of boxes) counts[b.kind] += 1;

    if (boxes.length === 0) {
        return {
            questionArea: null,
            fills: [],
            figures: [],
            counts,
            fallback: 'no-boxes',
        };
    }

    const of = (kind: CropBoxKind) => boxes.filter((b) => b.kind === kind).map(toRect);

    const questionRects = of('question');
    const scopeRects = of('scope');
    const questionArea =
        unionRect(questionRects) ?? unionRect(scopeRects) ?? null;

    // 蓝（她的手写）+ 橙（题图）涂白 —— 两个都要涂，所以并集即满足"蓝 > 橙 > 红"的优先级
    const fills = mergeConnectedRects([...of('handwriting'), ...of('figure')]);

    return {
        questionArea,
        fills,
        figures: of('figure'),
        counts,
        fallback: null,
    };
}

/** 这道题有没有橙框（题图）：没有橙框就没有「自带小图」，打印端与详情页共用这一判断 */
export function hasFigureBox(regions: CropRegions | null): boolean {
    return planNetVersion(regions).figures.length > 0;
}

/**
 * 【2026-12-29 打印自带小图】该题打印时要不要印橙框题图：
 * 只有明确保存过 false 才不印；null / undefined（老数据、没勾选过）= 印，保持原行为。
 */
export function figurePrintEnabled(printFigure: boolean | null | undefined): boolean {
    return printFigure !== false;
}

/**
 * 净版需要涂白吗？
 * 没有蓝框（她压根没作答，特殊情况 3）或没有框时，原图本身就是净版 —— 别多此一举。
 */
export function needsWipe(plan: NetVersionPlan): boolean {
    return plan.fills.length > 0;
}

/**
 * 把框换算到**某张具体图片的自然像素**坐标系，好让 canvas 直接 fillRect。
 *
 * ⚠️ 一条必须写死的前提：**`ErrorItem.originalImageUrl` 指的就是 `base` 那张图**
 *    （存库时若做过旋转，旋转已经烘进那张图，`base.rotation` 记录的就是它）。
 *    所以这里 target.rotation 取 `base.rotation` —— 相对旋转量为 0，只做等比缩放。
 *    若哪天改成"存未旋转的原图 + 另存旋转角"，这里必须跟着改，
 *    否则就是"框还在原地、图已经转了"的**不报错只画错**。
 */
export function toPixelRects(
    rects: readonly Rect[],
    base: CropBase,
    imageWidth: number,
    imageHeight: number,
): Rect[] {
    if (!(imageWidth > 0) || !(imageHeight > 0)) return [];
    const target: CropBase = { w: imageWidth, h: imageHeight, rotation: base.rotation };
    return rects.map((r) => mapRect(r, base, target));
}

/* ===================== 题图"形状可疑"（组卷体检用） ===================== */

/**
 * 这块题图的形状**可疑**吗 —— 疑似框歪了、框漏了，或者只框到原图的一条边。
 *
 * ── 为什么值得单独判一次 ──────────────────────────────────────────
 * 他 2026-09-28 看样张时发现"有的图不能正常显示"：其中一道题的题图印出来
 * 只有 **30mm × 6mm** 的一条碎片 —— 排版再怎么改也救不了，
 * 因为**裁出来的那块本来就只有那么点**。
 * 与其让他逐题点开去看，不如组卷时算一遍、把可疑的题号列出来。
 *
 * ── 判据（都在**基准图坐标系**里算，所以与像素无关）──────────────
 *   ① 相对长宽比过于极端：`(w/base.w) ÷ (h/base.h)` > 5 或 < 0.2。
 *      举例：30mm×6mm 在 152×227 的版面上 = 7.5 ⇒ 可疑。
 *   ② 面积小到不可能是题图：占版面不到 **0.5%**。
 *
 * ⚠️ **只提示、不拦截**：宁可多提醒一句让人去核，
 *    也不要静默印出一张碎片 —— 但也不能因为它把一道真题挡在纸外。
 * ⚠️ 宽高比是**归一到版面**算的：直接比像素/毫米会漏判 ——
 *    同样 5:1 的框，在竖长的版面上比在方版面上更可疑。
 */
export function isFigureShapeSuspicious(
    rect: { w: number; h: number },
    base: { w: number; h: number },
): boolean {
    if (!(rect.w > 0) || !(rect.h > 0)) return true;
    if (!(base.w > 0) || !(base.h > 0)) return false;
    const relAspect = (rect.w / base.w) / (rect.h / base.h);
    const areaRatio = (rect.w * rect.h) / (base.w * base.h);
    return relAspect > 5 || relAspect < 0.2 || areaRatio < 0.005;
}

/** 这道题的题图里，有几块形状可疑（组卷时列出题号用） */
export function suspiciousFigureRects(regions: CropRegions | null): { w: number; h: number }[] {
    if (!regions) return [];
    const plan = planNetVersion(regions);
    return plan.figures.filter((f) => isFigureShapeSuspicious(f, regions.base));
}
