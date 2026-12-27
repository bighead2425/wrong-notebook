import { describe, expect, it } from "vitest";
import {
    MAX_NARRATION_TEXT_LENGTH,
    buildSvgAnimationDocument,
    embedNarration,
    embedSourceHash,
    getEmbeddedNarration,
    getEmbeddedSourceHash,
    getSvgAnimationDuration,
    getSvgAspectRatio,
    parseClockValue,
    parseNarration,
    sanitizeSvgAnimation,
    sourceHashOf,
} from "@/lib/svg-animation";
import {
    buildSvgAnimationPrompt,
    buildSvgAnimationRepairPrompt,
    extractSvgAnimationTag,
} from "@/lib/ai/svg-animation-prompt";

const SAMPLE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500">
  <metadata id="narration">[{"begin":4,"text":"第二步：算面积"},{"begin":0,"text":"第一步：看底和高"}]</metadata>
  <rect width="800" height="500" fill="#ffffff"/>
  <text x="40" y="60" font-size="24">三角形的面积</text>
  <line x1="100" y1="300" x2="500" y2="300" stroke="#000" opacity="0"/>
  <animate attributeName="opacity" begin="1s" dur="1s" to="1" fill="freeze"/>
  <text x="40" y="460" font-size="20" opacity="0">底乘高除以2<set attributeName="opacity" begin="2s" to="1"/></text>
  <animateTransform attributeName="transform" type="translate" begin="4s" dur="2s" from="0 0" to="10 0" fill="freeze"/>
</svg>`;

describe("sanitizeSvgAnimation · 保留合法动画", () => {
    it("保留 SMIL 动画元素（animate / set / animateTransform），讲解稿按 begin 排序", () => {
        const out = sanitizeSvgAnimation(SAMPLE);
        expect(out).toBeTruthy();
        expect(out).toContain('<animate attributeName="opacity"');
        expect(out).toContain('<animateTransform');
        expect(out).toContain('<set attributeName="opacity"');
        expect(out).toMatch(/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
        const narration = getEmbeddedNarration(out!);
        expect(narration?.map((s) => s.begin)).toEqual([0, 4]);
        expect(narration?.[0].text).toBe("第一步：看底和高");
    });

    it("从带 <svg_animation> 包装与 Markdown 围栏的回复里取出 SVG", () => {
        const raw = "好的，下面是动画：\n<svg_animation>\n" + SAMPLE + "\n</svg_animation>\n";
        const tag = extractSvgAnimationTag(raw);
        expect(tag).toContain("<svg");
        expect(sanitizeSvgAnimation(tag)).toBeTruthy();
    });

    it("没有有效 SVG / 非字符串 / 空数组输入 → null", () => {
        expect(sanitizeSvgAnimation("这不是 SVG")).toBeNull();
        expect(sanitizeSvgAnimation(null)).toBeNull();
        expect(sanitizeSvgAnimation(123)).toBeNull();
        expect(sanitizeSvgAnimation("<svg></svg>")).toBeNull(); // 没有可见图形
    });

    it("无 <svg_animation> 标签时 extractSvgAnimationTag 原样返回", () => {
        expect(extractSvgAnimationTag("<svg></svg>")).toBe("<svg></svg>");
        expect(extractSvgAnimationTag("<svg_animation><svg></svg>")).toBe("<svg_animation><svg></svg>");
    });
});

describe("sanitizeSvgAnimation · 危险内容被剥离", () => {
    const evil = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500" onload="alert(1)">
  <script>alert('x')</script>
  <foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject>
  <image href="https://evil.example/a.png" width="10" height="10"/>
  <circle cx="10" cy="10" r="5" fill="red" onclick="alert(2)"/>
  <a href="javascript:alert(3)"><text x="20" y="20">链接</text></a>
  <animate attributeName="href" begin="1s" to="javascript:alert(4)"/>
  <rect width="800" height="500" fill="#fff"/>
  <style>@import url(https://evil.example/x.css); .a{background:url(https://evil.example/b.png)}</style>
  <metadata id="narration">[{"begin":0,"text":"第一步"}]</metadata>
</svg>`;

    it("script / foreignObject / image / 事件属性 / javascript: 外链 / 改 href 的动画全部去掉", () => {
        const out = sanitizeSvgAnimation(evil);
        expect(out).toBeTruthy();
        expect(out).not.toMatch(/<script/i);
        expect(out).not.toMatch(/foreignObject/i);
        expect(out).not.toMatch(/<image/i);
        expect(out).not.toMatch(/onload|onclick/i);
        expect(out).not.toMatch(/javascript:/i);
        expect(out).not.toMatch(/evil\.example/);
        expect(out).not.toMatch(/attributeName="href"/i);
        // 合法部分仍在
        expect(out).toContain("<circle");
        expect(out).toContain("<rect");
        expect(getEmbeddedNarration(out!)?.length).toBe(1);
    });

    it("重复属性修复：<line> 重复写 x2/y2 时改成 polyline（避免浏览器整张不显示）", () => {
        const dup = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500"><line x1="0" y1="0" x2="10" y2="10" x2="20" y2="20" stroke="#000"/></svg>';
        const out = sanitizeSvgAnimation(dup);
        expect(out).toBeTruthy();
        expect(out).toContain("<polyline");
        expect(out).toContain('points="0,0 10,10 20,20"');
        expect(out).not.toMatch(/<line\b[^>]*x2="10"[^>]*x2=/);
    });
});

describe("讲解稿 parseNarration / embed / extract", () => {
    it("排序、同一 begin 合并、超长截断、段数上限、无效条目忽略", () => {
        const parsed = parseNarration(
            JSON.stringify([
                { begin: 2, text: "  第二步  " },
                { begin: 2, text: "同上" },
                { begin: 0, text: "第一步" },
                { begin: -1, text: "负数忽略" },
                { begin: "abc", text: "坏时间忽略" },
                { begin: 3, text: "" },
                "bad",
            ]),
        );
        expect(parsed).toEqual([
            { begin: 0, text: "第一步" },
            { begin: 2, text: "第二步 同上" },
        ]);
        const long = parseNarration([{ begin: 0, text: "字".repeat(MAX_NARRATION_TEXT_LENGTH + 50) }]);
        expect(long?.[0].text.length).toBe(MAX_NARRATION_TEXT_LENGTH);
        const many = parseNarration(Array.from({ length: 30 }, (_, i) => ({ begin: i, text: `第${i}步` })));
        expect(many?.length).toBe(20);
    });

    it("字符串里夹带说明文字也能解析；完全不是 JSON 返回 null", () => {
        expect(parseNarration('讲解稿如下：[{"begin":1,"text":"甲"}] 完毕')?.[0].text).toBe("甲");
        expect(parseNarration("nothing here")).toBeNull();
        expect(parseNarration([])).toBeNull();
    });

    it("embedNarration 替换旧稿 / null 删除 / 特殊字符转义后可读回", () => {
        const v1 = embedNarration(SAMPLE, [{ begin: 0, text: "新稿 A<B>&C" }]);
        expect(v1.match(/id="narration"/g)?.length).toBe(1);
        expect(getEmbeddedNarration(v1)).toEqual([{ begin: 0, text: "新稿 A<B>&C" }]);
        const stripped = embedNarration(v1, null);
        expect(stripped).not.toContain('id="narration"');
        expect(getEmbeddedNarration(stripped)).toBeNull();
    });
});

describe("来源哈希（题目改过能提示对不上）", () => {
    const base = { questionText: "求三角形面积", answerText: "12", analysis: "底×高÷2", mistakeAnalysis: "", wrongAnswerText: "" };
    it("字段不变哈希稳定；任一字段变化哈希变化；空白/换行差异不影响", () => {
        expect(sourceHashOf(base)).toMatch(/^[a-f0-9]{8}$/);
        expect(sourceHashOf(base)).toBe(sourceHashOf({ ...base, questionText: " 求三角形面积 \n" }));
        expect(sourceHashOf({ ...base, answerText: "13" })).not.toBe(sourceHashOf(base));
        expect(sourceHashOf({ ...base, mistakeAnalysis: "粗心" })).not.toBe(sourceHashOf(base));
        expect(sourceHashOf({ ...base, wrongAnswerText: "6" })).not.toBe(sourceHashOf(base));
        expect(sourceHashOf({ ...base, analysis: "底×高" })).not.toBe(sourceHashOf(base));
    });

    it("embedSourceHash / getEmbeddedSourceHash 往返与覆盖；旧动画没有时返回 null", () => {
        expect(getEmbeddedSourceHash(SAMPLE)).toBeNull();
        const once = embedSourceHash(SAMPLE, "a1b2c3d4");
        expect(getEmbeddedSourceHash(once)).toBe("a1b2c3d4");
        const twice = embedSourceHash(once, "deadbeef");
        expect(twice.match(/id="source-hash"/g)?.length).toBe(1);
        expect(getEmbeddedSourceHash(twice)).toBe("deadbeef");
        // 讲解稿不受影响
        expect(getEmbeddedNarration(twice)?.length).toBe(2);
    });
});

describe("时间轴解析", () => {
    it("parseClockValue：s / ms / 纯数字 / 分:秒 / 时:分:秒 / min；非法返回 null", () => {
        expect(parseClockValue("2s")).toBe(2);
        expect(parseClockValue("500ms")).toBe(0.5);
        expect(parseClockValue("1.5")).toBe(1.5);
        expect(parseClockValue("0:05")).toBe(5);
        expect(parseClockValue("1:02:03")).toBe(3723);
        expect(parseClockValue("2min")).toBe(120);
        expect(parseClockValue("a.end")).toBeNull();
        expect(parseClockValue(null)).toBeNull();
    });

    it("getSvgAnimationDuration：取 begin + dur × repeatCount 的最大值，忽略无限循环与引用型 begin", () => {
        expect(getSvgAnimationDuration(SAMPLE)).toBe(6);
        const more = `<svg><animate begin="2s" dur="1s" repeatCount="3"/><animate begin="0s" dur="5s" repeatCount="indefinite"/><animate begin="a.end" dur="9s"/><set begin="1s"/></svg>`;
        expect(getSvgAnimationDuration(more)).toBe(5);
        expect(getSvgAnimationDuration("<svg></svg>")).toBe(0);
    });

    it("getSvgAspectRatio：viewBox → 宽高比；缺省 8:5", () => {
        expect(getSvgAspectRatio(SAMPLE)).toBeCloseTo(800 / 500);
        expect(getSvgAspectRatio('<svg viewBox="0 0 400 300"></svg>')).toBeCloseTo(4 / 3);
        expect(getSvgAspectRatio('<svg width="640" height="320"></svg>')).toBe(2);
        expect(getSvgAspectRatio("<svg></svg>")).toBeCloseTo(8 / 5);
    });

    it("buildSvgAnimationDocument：带 CSP（禁外部资源与脚本）并内嵌 SVG", () => {
        const doc = buildSvgAnimationDocument(SAMPLE);
        expect(doc).toContain("Content-Security-Policy");
        expect(doc).toContain("default-src 'none'");
        expect(doc).toContain("style-src 'unsafe-inline'");
        expect(doc).toContain("img-src data:");
        expect(doc).toContain(SAMPLE);
    });
});

describe("buildSvgAnimationPrompt", () => {
    it("替换四个变量；有错因时把错因与错误解答喂进去", () => {
        const { system, user } = buildSvgAnimationPrompt({
            questionText: "求底 6 高 4 的三角形面积",
            answerText: "12",
            analysis: "6×4÷2=12",
            mistakeAnalysis: "忘记除以 2",
            wrongAnswerText: "24",
        });
        expect(system).toContain("求底 6 高 4 的三角形面积");
        expect(system).toContain("6×4÷2=12");
        expect(system).toContain("忘记除以 2");
        expect(system).toContain("24");
        expect(system).toContain("<svg_animation>");
        expect(system).toContain('<metadata id="narration">');
        expect(system).not.toMatch(/\{\{(question_text|answer_text|analysis|mistake_context|feedback)\}\}/);
        expect(user).toBeTruthy();
    });

    it("提示词含三档步骤/时长与版面安全区硬约束（提升画图稳定性）", () => {
        const { system } = buildSvgAnimationPrompt({ questionText: "题" });
        expect(system).toContain("简单题 2~4 步");
        expect(system).toContain("复杂题（多问、多步推理、几何证明等）6~9 步");
        expect(system).toContain("90 秒");
        expect(system).toContain("x 在 30~770 之间、y 在 30~405 之间");
        expect(system).toContain("y=420~500 整条只留给字幕");
    });

    it("没有错因时是占位文字；空字段有兜底；自定义模板优先；feedback 进提示词", () => {
        const { system } = buildSvgAnimationPrompt({ questionText: "题", answerText: null, analysis: "" });
        expect(system).toContain("（没有记录错因，按标准解法讲解即可）");
        expect(system).toContain("（无）");
        expect(system).toContain("（无特别要求）");
        const custom = buildSvgAnimationPrompt({ questionText: "自定义题目" }, "自定义模板：{{question_text}} / {{mistake_context}} / {{feedback}}", "画出界了；太挤");
        expect(custom.system).toContain("自定义模板：自定义题目");
        expect(custom.system).toContain("没有记录错因");
        expect(custom.system).toContain("画出界了；太挤");
    });

    it("复查修复提示词：带上问题清单与初稿，要求保持步骤/时间不变", () => {
        const repair = buildSvgAnimationRepairPrompt("基础提示词", SAMPLE, ["有线条画到了画布外：line(1,2→860,2)", "标注文字超出右边界"]);
        expect(repair.system).toContain("基础提示词");
        expect(repair.system).toContain("自动复查修复");
        expect(repair.system).toContain("1. 有线条画到了画布外");
        expect(repair.system).toContain("2. 标注文字超出右边界");
        expect(repair.system).toContain(SAMPLE);
        expect(repair.user).toContain("<svg_animation>");
    });
});
