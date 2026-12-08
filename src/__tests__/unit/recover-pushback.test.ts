import { describe, it, expect } from "vitest";
import {
    AI_AGREE_MARK,
    AI_BLOCK_MARK,
    AI_NEXT_MARK,
    AI_PUSH_MARK,
    composeRecoveryContent,
    parseRecoveryReading,
    previousHersOf,
} from "@/lib/recover-analysis";

/**
 * 【2026-12-09 空空改设计】日积月累从"只整理"变成"**该顶就顶**"。
 *
 * 这几条钉住三件事：
 *  ① 她的话**一个字不动**（包含她的自嘲、口头禅）；
 *  ② AI 的话分成"顶一句 / 下次做一个动作"两段，且能被界面区分；
 *  ③ 老格式（`organized`）仍然能读 —— 历史数据里有它，不能因为换提示词就解析不了。
 */
describe("日积月累 · AI 顶一句（新格式）", () => {
    const RAW = `
<her_words>
这个没啥可说的，就少写了个单位。
</her_words>
<verdict>off</verdict>
<comment>
不是"没啥可说"——单位是答案的一部分，少写就是整题错。
</comment>
<next>
写完数，回头看一眼单位。
</next>
<unclear></unclear>`;

    it("解析出 verdict / comment / next", () => {
        const r = parseRecoveryReading(RAW);
        expect(r.verdict).toBe("off");
        expect(r.comment).toContain("单位是答案的一部分");
        expect(r.next).toContain("回头看一眼单位");
        expect(r.herWords).toContain("没啥可说的");
    });

    it("拼装：她的话原样在前，AI 用『不认同』与『下次』两段", () => {
        const md = composeRecoveryContent(parseRecoveryReading(RAW));
        expect(md.startsWith("这个没啥可说的，就少写了个单位。")).toBe(true);
        expect(md).toContain(`${AI_PUSH_MARK}不是"没啥可说"`);
        expect(md).toContain(`${AI_NEXT_MARK}写完数`);
        // AI 的话必须是斜体批注，不能和她的话混成一团
        expect(md).toContain(`*${AI_PUSH_MARK}`);
    });

    it("verdict=ok 时用『补一句』，不用『不认同』", () => {
        const md = composeRecoveryContent(
            parseRecoveryReading(`
<her_words>我发现了，是积不是加减。</her_words>
<verdict>ok</verdict>
<comment>对，"积"这个字就在题目里。</comment>
<next></next>`),
        );
        expect(md).toContain(`${AI_AGREE_MARK}对，`);
        expect(md).not.toContain(AI_PUSH_MARK);
    });

    it("老格式（只有 organized）仍然能解析与拼装", () => {
        const old = parseRecoveryReading(`
<her_words>我当时以为要通分。</her_words>
<organized>我当时以为要通分。</organized>
<unclear></unclear>`);
        const md = composeRecoveryContent(old);
        expect(md).toContain(AI_BLOCK_MARK);
    });

    it("以前的内容里出现新标记时，previousHersOf 也能正确截断", () => {
        const prev = `她以前的话\n\n*${AI_PUSH_MARK}旧的一次顶话*\n\n*${AI_NEXT_MARK}旧动作*`;
        expect(previousHersOf(prev)).toBe("她以前的话");
    });

    it("AI 什么都没说（无 comment/next/organized）⇒ 视为读失败", () => {
        expect(() =>
            parseRecoveryReading(`
<her_words>我没想法。</her_words>
<verdict>ok</verdict>
<comment></comment>
<next></next>`),
        ).toThrow();
    });
});
