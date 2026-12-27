import { describe, expect, it } from "vitest";
import { estimateTextWidth, lintSvgAnimationLayout } from "@/lib/svg-animation-layout";

const OK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500">
<metadata id="narration">[{"begin":0,"text":"第一步"},{"begin":5,"text":"第二步"}]</metadata>
<defs><linearGradient id="g"><stop offset="0%" stop-color="#fff"/></linearGradient><clipPath id="c"><rect x="-50" y="-50" width="900" height="600"/></clipPath></defs>
<rect width="800" height="500" fill="#ffffff"/>
<text x="40" y="56" font-size="26">三角形的面积</text>
<polygon points="180,330 500,330 340,150" fill="none" stroke="#111" stroke-width="3"/>
<text x="310" y="362" font-size="20">底 6 厘米</text>
<line x1="340" y1="150" x2="340" y2="330" stroke="#1e88e5"/>
<rect x="560" y="140" width="200" height="90" fill="#f5f7fb" stroke="#1e88e5"/>
<text x="580" y="180" font-size="22">底 × 高 ÷ 2</text>
<rect x="0" y="420" width="800" height="80" fill="#111"/>
<text x="40" y="468" font-size="22" fill="#fff">三角形的面积 = 底 × 高 ÷ 2</text>
<animate attributeName="opacity" begin="0s" dur="6s" fill="freeze"/>
</svg>`;

describe("lintSvgAnimationLayout · 正常画面不误报", () => {
    it("安全区内的图形、标注与通栏字幕条 → 无问题", () => {
        expect(lintSvgAnimationLayout(OK_SVG)).toEqual([]);
    });

    it("字幕区内的长字幕文字不算超宽；defs 里的大坐标不算越界", () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500">
<defs><clipPath id="c"><rect x="-100" y="-100" width="2000" height="2000"/></clipPath></defs>
<rect width="800" height="500" fill="#fff"/>
<rect x="0" y="420" width="800" height="80" fill="#111"/>
<text x="20" y="470" font-size="22" fill="#fff">这是一条很长很长很长很长很长很长很长很长的字幕文字</text>
</svg>`;
        expect(lintSvgAnimationLayout(svg)).toEqual([]);
    });
});

describe("lintSvgAnimationLayout · 能抓到的版面问题", () => {
    it("线条/矩形画到画布外 → 报越界", () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500"><rect width="800" height="500" fill="#fff"/>
<line x1="100" y1="100" x2="860" y2="100" stroke="#000"/>
<rect x="700" y="200" width="180" height="60" fill="none" stroke="#000"/>
</svg>`;
        const issues = lintSvgAnimationLayout(svg);
        expect(issues.some((i) => i.includes("线条画到了画布外"))).toBe(true);
        expect(issues.some((i) => i.includes("矩形画到了画布外"))).toBe(true);
    });

    it("标注文字超出右边界 / 超过安全区 → 报文字超宽（估算宽度）", () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500"><rect width="800" height="500" fill="#fff"/>
<text x="600" y="100" font-size="24">这是一个特别长的标注肯定会超出右边界</text>
<text x="690" y="200" font-size="16">底乘高除以二</text>
</svg>`;
        const issues = lintSvgAnimationLayout(svg);
        expect(issues.some((i) => i.includes("超出右边界"))).toBe(true);
        expect(issues.some((i) => i.includes("超出安全区右界"))).toBe(true);
    });

    it("图形整块画进底部字幕区 → 报错；通栏字幕背景 rect 不算", () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500"><rect width="800" height="500" fill="#fff"/>
<circle cx="400" cy="460" r="20" fill="red"/>
<rect x="0" y="420" width="800" height="80" fill="#111"/>
</svg>`;
        const issues = lintSvgAnimationLayout(svg);
        expect(issues.some((i) => i.includes("画进了底部字幕区") && i.includes("circle"))).toBe(true);
        expect(issues.some((i) => i.includes("rect"))).toBe(false);
    });

    it("总时长超过 90 秒 / 步骤超过 10 段 → 报错", () => {
        const many = Array.from({ length: 11 }, (_, i) => ({ begin: i, text: `第${i}步` })).map((s) => JSON.stringify(s)).join(",");
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500">
<metadata id="narration">[${many}]</metadata>
<rect width="800" height="500" fill="#fff"/>
<animate attributeName="opacity" begin="0s" dur="100s" fill="freeze"/>
</svg>`;
        const issues = lintSvgAnimationLayout(svg);
        expect(issues.some((i) => i.includes("超过上限 90 秒"))).toBe(true);
        expect(issues.some((i) => i.includes("步骤太多"))).toBe(true);
    });

    it("问题清单最多 8 条（避免修复提示词无限膨胀）", () => {
        const bad = Array.from({ length: 12 }, (_, i) => `<line x1="10" y1="${10 + i * 10}" x2="900" y2="${10 + i * 10}" stroke="#000"/>`).join("");
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500"><rect width="800" height="500" fill="#fff"/>${bad}</svg>`;
        expect(lintSvgAnimationLayout(svg).length).toBeLessThanOrEqual(8);
    });
});

describe("estimateTextWidth", () => {
    it("汉字按 1×字号、ASCII 按 0.6×字号估算", () => {
        expect(estimateTextWidth("底乘高", 20)).toBe(60);
        expect(estimateTextWidth("6×4", 20)).toBeCloseTo(36);
        expect(estimateTextWidth("", 20)).toBe(0);
    });
});
