/**
 * 知识点自适应诊断（自研实现）
 *
 * 【2026-12-05】设计来源与边界：
 *   · 规则取自 cn-math-taxonomy 的**公开文档说明**（连对判掌握、推断祖先、答错降难度确认、
 *     确认仍错则沿 hard 先修回溯），**没有复制它的代码**——它的站点源码已转私有仓库，
 *     代码没有明确授权；算法思想不受版权保护，实现必须自己写。
 *   · 纯函数、无 DOM、无 Prisma：输入是图谱与题库快照，输出是新 session，便于测试与回放。
 *
 * 状态机（每个知识点）：
 *   untested → 连对 CONFIRM 题 → mastered（并把**所有祖先**标为 mastered）
 *   中途答错 → 再出一道更基础的确认题：
 *       确认对 → shaky（不稳，不回溯）
 *       确认错 → weak（薄弱），并把它的 **hard 先修**加入队列（soft 不追）
 *
 * 选题顺序：第一题 standard；连对两题后升 challenge；答错后先来 basic。
 * 队列：目标点 → 回溯出的先修点（深一层优先），同一个点不重复追问。
 */

export type DiagState = "untested" | "mastered" | "shaky" | "weak";

export type DiagTopic = {
    id: string;
    name: string;
    grade: number;
    semester?: string | null;
};

export type DiagEdge = {
    topicId: string;
    prerequisiteId: string;
    strength: "hard" | "soft";
};

export type DiagQuestion = {
    id: string;
    topicId: string;
    difficulty: "basic" | "standard" | "challenge" | "advanced" | string;
    prompt: string;
    answer: string;
};

export type DiagGraph = {
    topics: Map<string, DiagTopic>;
    /** topicId → 先修（hard 在前） */
    prereqs: Map<string, Array<{ id: string; strength: "hard" | "soft" }>>;
    /** topicId → 题目（按难度 basic→advanced 排好） */
    bank: Map<string, DiagQuestion[]>;
};

export type DiagRecord = {
    topicId: string;
    questionId: string;
    difficulty: string;
    verdict: "correct" | "wrong";
};

export type DiagSession = {
    targetId: string;
    /** 待考察的知识点（先进先出；回溯时插到队首） */
    queue: string[];
    /** 已考察过的知识点（避免重复） */
    visited: string[];
    current: { topicId: string; questionId: string; attempt: number; difficulty: string } | null;
    /** 每个点的连续答对次数、已问题目、是否处于“确认题”阶段 */
    progress: Record<string, { streak: number; asked: string[]; confirming: boolean; wrongOnce: boolean }>;
    status: Record<string, DiagState>;
    records: DiagRecord[];
    limit: number;
    askedTotal: number;
    done: boolean;
};

const CONFIRM = 3;
const DIFF_ORDER: Record<string, number> = { basic: 0, standard: 1, challenge: 2, advanced: 3 };

/* ------------------------------------------------------------------ 建图 */

export function buildGraph(topics: DiagTopic[], edges: DiagEdge[], questions: DiagQuestion[]): DiagGraph {
    const map = new Map(topics.map((t) => [t.id, t]));
    const prereqs = new Map<string, Array<{ id: string; strength: "hard" | "soft" }>>();
    for (const t of topics) prereqs.set(t.id, []);
    for (const e of edges) {
        if (!map.has(e.topicId) || !map.has(e.prerequisiteId)) continue;
        prereqs.get(e.topicId)!.push({ id: e.prerequisiteId, strength: e.strength });
    }
    // hard 优先，同级按 id 稳定排序（保证同一份数据每次出题顺序一致）
    for (const list of prereqs.values()) {
        list.sort((a, b) => (a.strength === b.strength ? a.id.localeCompare(b.id) : a.strength === "hard" ? -1 : 1));
    }
    const bank = new Map<string, DiagQuestion[]>();
    for (const q of questions) {
        if (!bank.has(q.topicId)) bank.set(q.topicId, []);
        bank.get(q.topicId)!.push(q);
    }
    for (const list of bank.values()) {
        list.sort((a, b) => (DIFF_ORDER[a.difficulty] ?? 9) - (DIFF_ORDER[b.difficulty] ?? 9));
    }
    return { topics: map, prereqs, bank };
}

/** 严格祖先（只沿 hard 边），用于“掌握了就把地基也标为掌握” */
export function hardAncestors(graph: DiagGraph, id: string, seen = new Set<string>()): string[] {
    const out: string[] = [];
    for (const p of graph.prereqs.get(id) || []) {
        if (p.strength !== "hard" || seen.has(p.id)) continue;
        seen.add(p.id);
        out.push(p.id, ...hardAncestors(graph, p.id, seen));
    }
    return out;
}

/* ------------------------------------------------------------------ 会话 */

export function createSession(graph: DiagGraph, targetId: string, limit = 15, confirm = CONFIRM): DiagSession {
    if (!graph.topics.has(targetId)) throw new Error(`知识点不存在：${targetId}`);
    const status: Record<string, DiagState> = {};
    const progress: DiagSession["progress"] = {};
    for (const id of graph.topics.keys()) status[id] = "untested";
    return {
        targetId,
        queue: [targetId],
        visited: [],
        current: null,
        progress,
        status,
        records: [],
        limit,
        askedTotal: 0,
        done: false,
    };
}

function pickQuestion(graph: DiagGraph, topicId: string, session: DiagSession): DiagQuestion | null {
    const bank = graph.bank.get(topicId) || [];
    const p = session.progress[topicId];
    const asked = new Set(p?.asked || []);
    const left = bank.filter((q) => !asked.has(q.id));
    if (!left.length) return null;

    const streak = p?.streak ?? 0;
    const want: string = p?.confirming
        ? "basic"
        : p?.wrongOnce
          ? "basic"
          : streak >= 2
            ? "challenge"
            : "standard";

    const exact = left.find((q) => q.difficulty === want);
    if (exact) return exact;
    // 没有目标难度：取最接近的（先往下补，再往上）
    return left
        .slice()
        .sort(
            (a, b) =>
                Math.abs((DIFF_ORDER[a.difficulty] ?? 9) - (DIFF_ORDER[want] ?? 1)) -
                Math.abs((DIFF_ORDER[b.difficulty] ?? 9) - (DIFF_ORDER[want] ?? 1)),
        )[0];
}

/** 取下一题；没有可问的题时返回 null（调用方应调用 advance） */
export function nextItem(graph: DiagGraph, session: DiagSession): { topicId: string; question: DiagQuestion } | null {
    if (session.done) return null;
    if (session.askedTotal >= session.limit) return null;

    while (session.queue.length) {
        const topicId = session.queue[0];
        if (session.status[topicId] !== "untested") {
            session.queue.shift();
            continue;
        }
        if (!session.progress[topicId]) {
            session.progress[topicId] = { streak: 0, asked: [], confirming: false, wrongOnce: false };
        }
        const q = pickQuestion(graph, topicId, session);
        if (!q) {
            // 这个点没有题：标记为未测并跳过，避免死循环
            session.status[topicId] = "untested";
            session.queue.shift();
            if (!session.visited.includes(topicId)) session.visited.push(topicId);
            continue;
        }
        session.current = {
            topicId,
            questionId: q.id,
            attempt: (session.progress[topicId]?.asked.length || 0) + 1,
            difficulty: q.difficulty,
        };
        return { topicId, question: q };
    }

    session.done = true;
    return null;
}

/**
 * 记录一次作答，返回新的 session（不修改入参）。
 *
 * 规则：
 *   · 连对 CONFIRM 题 → mastered，并把 hard 祖先全部标 mastered；
 *   · 第一次答错 → 打 wrongOnce，下一题会是 basic 确认；
 *   · 确认题仍错 → weak，把 hard 先修插到队首（回溯根因）；
 *   · 确认题答对 → shaky。
 */
export function applyAnswer(
    graph: DiagGraph,
    session: DiagSession,
    verdict: "correct" | "wrong",
    confirm = CONFIRM,
): DiagSession {
    if (!session.current) return session;
    const next: DiagSession = {
        ...session,
        queue: [...session.queue],
        visited: [...session.visited],
        progress: Object.fromEntries(Object.entries(session.progress).map(([k, v]) => [k, { ...v, asked: [...v.asked] }])),
        status: { ...session.status },
        records: [
            ...session.records,
            {
                topicId: session.current.topicId,
                questionId: session.current.questionId,
                difficulty: session.current.difficulty,
                verdict,
            },
        ],
    };

    const { topicId, questionId } = session.current;
    const p = next.progress[topicId];
    p.asked.push(questionId);
    next.askedTotal += 1;
    next.current = null;

    const isConfirmQuestion = p.confirming;

    if (verdict === "correct") {
        p.streak += 1;
        if (isConfirmQuestion) {
            next.status[topicId] = "shaky";
            p.confirming = false;
        } else if (p.streak >= confirm) {
            next.status[topicId] = "mastered";
            for (const anc of hardAncestors(graph, topicId)) {
                if (next.status[anc] === "untested") next.status[anc] = "mastered";
            }
            if (next.queue[0] === topicId) next.queue.shift();
        }
    } else {
        if (!isConfirmQuestion && !p.wrongOnce) {
            // 第一次错：不判死，先出一道更基础的确认题
            p.wrongOnce = true;
            p.confirming = true;
            p.streak = 0;
        } else {
            // 确认题也错 ⇒ 薄弱，回溯 hard 先修
            next.status[topicId] = "weak";
            p.confirming = false;
            p.streak = 0;
            const prereqs = (graph.prereqs.get(topicId) || []).filter((x) => x.strength === "hard");
            const add = prereqs.map((x) => x.id).filter((id) => next.status[id] === "untested" && !next.queue.includes(id));
            const rest = next.queue.filter((id) => id !== topicId);
            next.queue = [...add, ...rest];
            if (!next.visited.includes(topicId)) next.visited.push(topicId);
        }
    }

    if (next.askedTotal >= next.limit) next.done = true;
    return next;
}

/* ------------------------------------------------------------------ 报告 */

export type DiagReport = {
    mastered: DiagTopic[];
    shaky: DiagTopic[];
    weak: DiagTopic[];
    /** 根因：weak 且它自己的 hard 先修里没有 weak（再往下的坑已经到底） */
    roots: DiagTopic[];
    /** 按年级从低到高排的补学路径 */
    path: DiagTopic[];
    answered: number;
};

export function summarize(graph: DiagGraph, session: DiagSession): DiagReport {
    const pick = (s: DiagState) =>
        Object.entries(session.status)
            .filter(([, v]) => v === s)
            .map(([id]) => graph.topics.get(id)!)
            .filter(Boolean);

    const weak = pick("weak");
    const weakIds = new Set(weak.map((t) => t.id));
    const roots = weak.filter(
        (t) => !(graph.prereqs.get(t.id) || []).some((p) => p.strength === "hard" && weakIds.has(p.id)),
    );
    const path = [...weak].sort((a, b) => a.grade - b.grade || a.name.localeCompare(b.name));

    return {
        mastered: pick("mastered"),
        shaky: pick("shaky"),
        weak,
        roots,
        path,
        answered: session.records.length,
    };
}
