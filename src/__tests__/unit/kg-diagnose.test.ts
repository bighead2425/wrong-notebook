import { describe, expect, it } from "vitest";
import {
    applyAnswer,
    buildGraph,
    createSession,
    hardAncestors,
    nextItem,
    summarize,
    type DiagEdge,
    type DiagQuestion,
    type DiagTopic,
} from "@/lib/kg/diagnose";

/**
 * 【2026-12-05】诊断引擎的行为护栏。
 *
 * 引擎只做四件事，测试就盯这四件：
 *   1) 连对 3 题判掌握，并把 hard 祖先一起标掌握（soft 不标）；
 *   2) 第一次错 → 出 basic 确认题；确认对 → 不稳；
 *   3) 确认也错 → 薄弱，并把 hard 先修插到队首去追根因（soft 不追）；
 *   4) 有题量上限，到点就停。
 */

const topics: DiagTopic[] = [
    { id: "A", name: "先修一", grade: 3 },
    { id: "C", name: "先修二（软）", grade: 4 },
    { id: "B", name: "目标点", grade: 5 },
];

const edges: DiagEdge[] = [
    { topicId: "B", prerequisiteId: "A", strength: "hard" },
    { topicId: "B", prerequisiteId: "C", strength: "soft" },
];

function q(topicId: string, n: number, difficulty: string): DiagQuestion {
    return { id: `${topicId}_q${n}`, topicId, difficulty, prompt: `${topicId} 题 ${n}`, answer: "1" };
}

const questions: DiagQuestion[] = [
    q("B", 1, "basic"),
    q("B", 2, "standard"),
    q("B", 3, "challenge"),
    q("B", 4, "basic"),
    q("A", 1, "basic"),
    q("A", 2, "standard"),
    q("A", 3, "challenge"),
    q("C", 1, "basic"),
    q("C", 2, "standard"),
    q("C", 3, "challenge"),
];

const graph = buildGraph(topics, edges, questions);

describe("知识图谱 · 自适应诊断引擎", () => {
    it("连对 3 题判掌握，并把 hard 祖先一起标为掌握（soft 不标）", () => {
        let s = createSession(graph, "B");
        for (let i = 0; i < 3; i++) {
            const item = nextItem(graph, s)!;
            expect(item.topicId).toBe("B");
            s = applyAnswer(graph, s, "correct");
        }
        expect(s.status.B).toBe("mastered");
        expect(s.status.A).toBe("mastered"); // hard 先修
        expect(s.status.C).toBe("untested"); // soft 不推断
    });

    it("第一次答错 → 出 basic 确认题；确认答对 → 不稳（不回溯）", () => {
        let s = createSession(graph, "B");
        const first = nextItem(graph, s)!;
        expect(first.question.difficulty).toBe("standard");

        s = applyAnswer(graph, s, "wrong");
        const confirm = nextItem(graph, s)!;
        expect(confirm.topicId).toBe("B");
        expect(confirm.question.difficulty).toBe("basic");

        s = applyAnswer(graph, s, "correct");
        expect(s.status.B).toBe("shaky");
        expect(s.queue).not.toContain("A"); // 不稳不追先修
    });

    it("确认题也错 → 薄弱，并把 hard 先修插到队首（soft 不追）", () => {
        let s = createSession(graph, "B");
        nextItem(graph, s);
        s = applyAnswer(graph, s, "wrong");
        nextItem(graph, s);
        s = applyAnswer(graph, s, "wrong");

        expect(s.status.B).toBe("weak");
        expect(s.queue[0]).toBe("A"); // hard 先修排到最前
        expect(s.queue).not.toContain("C"); // soft 不追

        const next = nextItem(graph, s)!;
        expect(next.topicId).toBe("A");
    });

    it("追到根因：A 也确认错时，报告把 A 列为根因（它没有更深的 hard 先修）", () => {
        let s = createSession(graph, "B");
        nextItem(graph, s);
        s = applyAnswer(graph, s, "wrong");
        nextItem(graph, s);
        s = applyAnswer(graph, s, "wrong");

        nextItem(graph, s); // A 的第一题
        s = applyAnswer(graph, s, "wrong");
        nextItem(graph, s); // A 的确认题
        s = applyAnswer(graph, s, "wrong");

        const r = summarize(graph, s);
        expect(r.weak.map((t) => t.id).sort()).toEqual(["A", "B"]);
        expect(r.roots.map((t) => t.id)).toEqual(["A"]);
        expect(r.path.map((t) => t.id)).toEqual(["A", "B"]); // 年级从低到高
    });

    it("题量上限到了就停", () => {
        let s = createSession(graph, "B", 2);
        nextItem(graph, s); // 先取第一题
        s = applyAnswer(graph, s, "wrong");
        nextItem(graph, s);
        s = applyAnswer(graph, s, "correct");
        expect(s.askedTotal).toBe(2);
        expect(s.done).toBe(true);
        expect(nextItem(graph, s)).toBeNull();
    });

    it("祖先计算只沿 hard 边，且能处理多层", () => {
        const g2 = buildGraph(
            [...topics, { id: "D", name: "更底层", grade: 2 }],
            [...edges, { topicId: "A", prerequisiteId: "D", strength: "hard" }],
            questions,
        );
        expect(hardAncestors(g2, "B").sort()).toEqual(["A", "D"]);
    });
});
