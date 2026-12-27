import { describe, expect, it, beforeEach } from "vitest";
import {
    SVG_ANIMATION_JOB_TTL_MS,
    cancelSvgAnimationJob,
    finishSvgAnimationJobError,
    finishSvgAnimationJobSuccess,
    getSvgAnimationJob,
    resetSvgAnimationJobsForTest,
    startSvgAnimationJob,
    svgAnimationJobKey,
} from "@/lib/ai/svg-animation-jobs";

describe("svg-animation-jobs（进程内后台任务表）", () => {
    beforeEach(() => resetSvgAnimationJobsForTest());

    it("key 按 用户:题目 组合；同一道题生成中不能重复启动", () => {
        const key = svgAnimationJobKey("u1", "item1");
        expect(key).toBe("u1:item1");
        const job = startSvgAnimationJob(key)!;
        expect(job.state).toBe("generating");
        expect(startSvgAnimationJob(key)).toBeNull();
        // 另一道题不受影响
        expect(startSvgAnimationJob(svgAnimationJobKey("u1", "item2"))).not.toBeNull();
    });

    it("成功/失败后保留结果并带过期时间；之后可重新启动（换一版）", () => {
        const key = svgAnimationJobKey("u1", "item1");
        const job = startSvgAnimationJob(key)!;
        finishSvgAnimationJobSuccess(job, "<svg/>", [{ text: "第一步", id: "a".repeat(64), version: 1 }]);
        const done = getSvgAnimationJob(key)!;
        expect(done).toMatchObject({ state: "done", svgAnimation: "<svg/>", ttsItems: [{ text: "第一步", id: "a".repeat(64), version: 1 }] });
        expect(done.expiresAt! - done.finishedAt!).toBe(SVG_ANIMATION_JOB_TTL_MS);
        // done 不是生成中，可以再启动（换一版）
        const job2 = startSvgAnimationJob(key);
        expect(job2).not.toBeNull();
        finishSvgAnimationJobError(job2!, "出错了");
        expect(getSvgAnimationJob(key)).toMatchObject({ state: "error", message: "出错了" });
    });

    it("取消生成中的任务：立即移出表，后台跑完后 finish 也不会复活", () => {
        const key = svgAnimationJobKey("u1", "item1");
        const job = startSvgAnimationJob(key)!;
        cancelSvgAnimationJob(key);
        expect(getSvgAnimationJob(key)).toBeNull();
        finishSvgAnimationJobSuccess(job, "<svg/>", []);
        expect(getSvgAnimationJob(key)).toBeNull();
    });

    it("过期任务被清理", () => {
        const key = svgAnimationJobKey("u1", "item1");
        const job = startSvgAnimationJob(key)!;
        finishSvgAnimationJobSuccess(job, "<svg/>", []);
        job.expiresAt = Date.now() - 1;
        expect(getSvgAnimationJob(key)).toBeNull();
    });
});
