/**
 * 纯文本 AI 对话（不依赖图片、不走结构化解析）
 *
 * 用途：本集 AI 分析（#15 / T9）——把一整本「未掌握题」的题号 + 错因打包成一坨文本，
 * 让 AI 输出自然语言的学习建议。既有 AIService 只有 analyzeImage / generateSimilarQuestion /
 * reanswerQuestion 三个**结构化**方法（返回固定标签），不适合这种开放式分析，
 * 所以单独做一个轻量通道。
 *
 * 支持三种 provider（与 lib/config.ts 的 aiProvider 一致）：
 *  - openai：OpenAI 兼容接口 POST {baseUrl}/chat/completions
 *  - azure ：POST {endpoint}/openai/deployments/{deployment}/chat/completions?api-version=
 *  - gemini：POST {baseUrl}/v1beta/models/{model}:generateContent?key={apiKey}
 */

import { getAppConfig, getActiveOpenAIConfig } from "@/lib/config";
import { createLogger } from "@/lib/logger";
import { buildThinkingParams } from "@/lib/ai/thinking-params";

const logger = createLogger('ai:text-chat');

export class TextChatError extends Error {
    constructor(message: string, public detail?: string) {
        super(message);
        this.name = 'TextChatError';
    }
}


/**
 * 【2026-12-15 审计 P0】**统一的输出预算 + length 重试**。
 *
 * 推理模型的思考也算在 max_tokens 里：回录（视觉）实测思考 1630 tokens /
 * 日积月累（文本）实测思考 3318 tokens —— 预算给到 2048/4096 就会"思考吃满、
 * 正文为空"。OpenAI 分支已各自修过，这里抽成公共函数给 Azure / Gemini 用，
 * 以后新增 provider 也直接复用（预算 8192；空且 finish=length 时以 16384 重试一次）。
 */
export interface ChatTextBudget {
    /** 首次请求的 max_tokens；缺省 8192（保持老行为） */
    initial?: number;
    /** finish=length 时的重试预算；缺省 max(16384, initial × 2) */
    retry?: number;
    /**
     * finish=length 时即使已有部分正文也重试一次（动画讲解这种长输出用：截断的 SVG 没法用，
     * 不如直接升预算重来）。缺省 false：只有"正文为空且被截断"才重试。
     */
    retryTruncated?: boolean;
}

async function runWithBudget(
    once: (maxTokens: number) => Promise<{ text: string; finish: string }>,
    budget: ChatTextBudget = {},
): Promise<string> {
    const initial = budget.initial ?? 8192;
    const retry = budget.retry ?? Math.max(16384, initial * 2);
    let out = await once(initial);
    if (out.finish === 'length' && (!out.text || budget.retryTruncated)) {
        out = await once(retry);
    }
    if (!out.text) throw new TextChatError('AI 返回内容为空（思考占满了输出预算）');
    return out.text;
}

function buildUrl(base: string, path: string): string {
    return `${base.replace(/\/+$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
}

export async function chatText(options: {
    system: string;
    user: string;
    timeoutMs?: number;
    /** 【2026-12-27 动画讲解】按任务指定输出预算（不传 = 沿用 8192 / 16384 的老行为） */
    maxTokens?: number;
    retryMaxTokens?: number;
    retryOnTruncated?: boolean;
}): Promise<string> {
    const { system, user, timeoutMs = 120000 } = options;
    const budget: ChatTextBudget = {
        initial: options.maxTokens,
        retry: options.retryMaxTokens,
        retryTruncated: options.retryOnTruncated,
    };
    const config = getAppConfig();
    const provider = config.aiProvider || 'openai';

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        if (provider === 'openai') {
            const inst = getActiveOpenAIConfig();
            if (!inst?.apiKey) {
                throw new TextChatError('未配置 OpenAI 实例（请在设置里填 Key / BaseURL / 模型）');
            }
            const url = buildUrl(inst.baseUrl || 'https://api.openai.com/v1', '/chat/completions');
            logger.info({ url, model: inst.model }, 'Text chat via OpenAI-compatible endpoint');

            /**
             * 【2026-12-15 又踩一次】**推理模型的思考会吃光 max_tokens。**
             *
             * 实测 glm-5.3-flash 跑日积月累的提示词：思考 3318 tokens、正文只 188 字，
             * 4096 的预算已经贴着天花板（一次跑了 62 秒）。入料再长一点——比如带上
             * 8 条旧积累——思考就超 4096 ⇒ finish=length、content 为空
             * ⇒ 前端只看到"AI 失败"。视觉那条路 12-07 已经修过，文本这条路当时没动。
             * ⇒ 预算 4096 → 8192；仍为空且是 length 截断时再以 16384 重试一次。
             */
            const readOnce = async (maxTokens: number) => {
                const r = await fetch(url, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${inst.apiKey}`,
                    },
                    body: JSON.stringify({
                        model: inst.model,
                        messages: [
                            { role: 'system', content: system },
                            { role: 'user', content: user },
                        ],
                        max_tokens: maxTokens,
                        temperature: 0.4,
                        /**
                         * 【2026-12-15 审计】**思考参数必须和 Provider 走同一套规则**。
                         * 这里原来一个都不带 ⇒ GLM-5 按默认最高档思考：文本整理实测
                         * 60 秒起步，加上 8192 预算直接拖过 120 秒超时（AbortError）。
                         * 接上 buildThinkingParams 后：能关就关，关不掉就 reasoning_effort:'low'。
                         */
                        ...buildThinkingParams(inst.capabilities, inst.reasoningEffort),
                    }),
                    signal: controller.signal,
                });
                if (!r.ok) {
                    const detail = await r.text().catch(() => '');
                    logger.error({ status: r.status, detail }, 'OpenAI text chat failed');
                    throw new TextChatError(`AI 接口返回 ${r.status}`, detail);
                }
                const j = (await r.json()) as {
                    choices?: { finish_reason?: string; message?: { content?: string; reasoning_content?: string } }[];
                    usage?: unknown;
                };
                const ch = j.choices?.[0];
                const text = ch?.message?.content || '';
                if (!text) {
                    logger.warn(
                        { finish: ch?.finish_reason, reasoningLen: (ch?.message?.reasoning_content || '').length, usage: j.usage, maxTokens },
                        'Text chat returned empty content',
                    );
                }
                return { text, finish: ch?.finish_reason || '' };
            };

            return runWithBudget(readOnce, budget);
        }

        if (provider === 'azure') {
            const az = config.azure;
            if (!az?.endpoint || !az?.deploymentName || !az?.apiKey) {
                throw new TextChatError('未完整配置 Azure OpenAI（endpoint / deployment / apiKey）');
            }
            const apiVersion = az.apiVersion || '2024-02-15-preview';
            const url = `${az.endpoint.replace(/\/+$/, "")}/openai/deployments/${az.deploymentName}/chat/completions?api-version=${apiVersion}`;
            logger.info({ url }, 'Text chat via Azure OpenAI');

            return runWithBudget(async (maxTokens) => {
                const res = await fetch(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'api-key': az.apiKey as string },
                    body: JSON.stringify({
                        messages: [
                            { role: 'system', content: system },
                            { role: 'user', content: user },
                        ],
                        max_tokens: maxTokens,
                        temperature: 0.4,
                    }),
                    signal: controller.signal,
                });
                if (!res.ok) {
                    const detail = await res.text().catch(() => '');
                    logger.error({ status: res.status, detail }, 'Azure text chat failed');
                    throw new TextChatError(`AI 接口返回 ${res.status}`, detail);
                }
                const j = (await res.json()) as {
                    choices?: { finish_reason?: string; message?: { content?: string } }[];
                };
                const ch = j.choices?.[0];
                return { text: ch?.message?.content || '', finish: ch?.finish_reason || '' };
            }, budget);
        }

        // gemini
        const gm = config.gemini;
        if (!gm?.apiKey) {
            throw new TextChatError('未配置 Gemini API Key');
        }
        const model = gm.model || 'gemini-2.0-flash';
        const base = gm.baseUrl || 'https://generativelanguage.googleapis.com';
        const url = `${base.replace(/\/+$/, "")}/v1beta/models/${model}:generateContent?key=${gm.apiKey}`;
        logger.info({ model }, 'Text chat via Gemini');

        return runWithBudget(async (maxTokens) => {
            const res = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    contents: [{ role: 'user', parts: [{ text: `${system}\n\n${user}` }] }],
                    generationConfig: { temperature: 0.4, maxOutputTokens: maxTokens },
                }),
                signal: controller.signal,
            });
            if (!res.ok) {
                const detail = await res.text().catch(() => '');
                logger.error({ status: res.status, detail }, 'Gemini text chat failed');
                throw new TextChatError(`AI 接口返回 ${res.status}`, detail);
            }
            const j = (await res.json()) as {
                candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[];
            };
            const c = j.candidates?.[0];
            const text = c?.content?.parts?.map((p) => p.text || '').join('') || '';
            return { text, finish: c?.finishReason === 'MAX_TOKENS' ? 'length' : (c?.finishReason || '') };
        }, budget);
    } finally {
        clearTimeout(timer);
    }
}

/**
 * 【2026-10-04】带图片的纯文本对话（回录分析用）—— `chatText` 的**多模态版**。
 *
 * 用途：深挖纸回录。把"她手写反思的照片" + 一段自定义输出格式的 system 提示词
 * 交给模型，要它退回**自由文本**（我们用 XML 标签约定的那种），而不是 AIService
 * 那套固定标签的结构化结果（`analyzeImage` 还会顺带做题、抽知识点，那是错题录入的活，
 * 这里只要"读她的手写"）。
 *
 * 与 `chatText` 一样支持三种 provider（openai / azure / gemini），并额外照顾
 * LongCat 那套 `input_image` 多模态格式（与 `openai-provider.ts` 的 analyzeImage 同口径）。
 */
export async function chatVision(options: {
    /** system 提示词（含输出格式要求） */
    system: string;
    /** 用户这一轮的补充说明（通常就是"请按上面格式读这张照片"） */
    user: string;
    /** 图片：原始 base64，或完整 data URL —— 两种都吃 */
    imageBase64: string;
    /** 图片 MIME，默认 image/jpeg（传 data URL 时以 data URL 里的为准） */
    mimeType?: string;
    timeoutMs?: number;
}): Promise<string> {
    const { system, user, imageBase64, timeoutMs = 120000 } = options;
    const { data: imageData, mimeType } = splitDataUrl(imageBase64, options.mimeType || 'image/jpeg');
    const dataUrl = `data:${mimeType};base64,${imageData}`;

    const config = getAppConfig();
    const provider = config.aiProvider || 'openai';

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        if (provider === 'openai') {
            const inst = getActiveOpenAIConfig();
            if (!inst?.apiKey) {
                throw new TextChatError('未配置 OpenAI 实例（请在设置里填 Key / BaseURL / 模型）');
            }
            const base = inst.baseUrl || 'https://api.openai.com/v1';
            const url = buildUrl(base, '/chat/completions');
            const isLongCat = base.includes('longcat.chat');
            logger.info({ url, model: inst.model, isLongCat }, 'Vision chat via OpenAI-compatible endpoint');

            // LongCat 用 input_image 那套格式（与 openai-provider.ts 一致）
            const userContent = isLongCat
                ? [
                      { type: 'text', text: user },
                      { type: 'input_image', input_image: { data: [dataUrl], type: 'url' } },
                  ]
                : [
                      { type: 'text', text: user },
                      { type: 'image_url', image_url: { url: dataUrl } },
                  ];

            /**
             * 【2026-12-07 修】**"AI 返回内容为空"的真因是 token 预算被思考吃光。**
             *
             * 实测 glm-5.3-flash 读同一张回录照片：正文 287 字，reasoning 却用了 1630 tokens。
             * vision 原来 max_tokens=2048 —— 回录的长提示词会让思考把它吃满，
             * finish_reason=length、content 为空，前端只看到"AI 没读出来"。
             * ⇒ 预算提到 8192；仍为空且是 length 截断时，再以 16384 重试一次。
             */
            const readOnce = async (maxTokens: number) => {
                const r = await fetch(url, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${inst.apiKey}`,
                    },
                    body: JSON.stringify({
                        model: inst.model,
                        messages: [
                            { role: 'system', content: system },
                            { role: 'user', content: userContent },
                        ],
                        max_tokens: maxTokens,
                        temperature: 0.2,
                        /* 同 chatText：回录分析也接上思考参数（原来也不带） */
                        ...buildThinkingParams(inst.capabilities, inst.reasoningEffort),
                    }),
                    signal: controller.signal,
                });
                if (!r.ok) {
                    const detail = await r.text().catch(() => '');
                    logger.error({ status: r.status, detail }, 'OpenAI vision chat failed');
                    throw new TextChatError(`AI 接口返回 ${r.status}`, detail);
                }
                const j = (await r.json()) as {
                    choices?: { finish_reason?: string; message?: { content?: string; reasoning_content?: string } }[];
                    usage?: unknown;
                };
                const ch = j.choices?.[0];
                const text = ch?.message?.content || '';
                if (!text) {
                    logger.warn(
                        { finish: ch?.finish_reason, reasoningLen: (ch?.message?.reasoning_content || '').length, usage: j.usage, maxTokens },
                        'Vision chat returned empty content',
                    );
                }
                return { text, finish: ch?.finish_reason || '' };
            };

            let out = await readOnce(8192);
            if (!out.text && out.finish === 'length') out = await readOnce(16384);
            if (!out.text) throw new TextChatError('AI 返回内容为空（思考占满了输出预算）');
            return out.text;
        }

        if (provider === 'azure') {
            const az = config.azure;
            if (!az?.endpoint || !az?.deploymentName || !az?.apiKey) {
                throw new TextChatError('未完整配置 Azure OpenAI（endpoint / deployment / apiKey）');
            }
            const apiVersion = az.apiVersion || '2024-02-15-preview';
            const url = `${az.endpoint.replace(/\/+$/, "")}/openai/deployments/${az.deploymentName}/chat/completions?api-version=${apiVersion}`;
            logger.info({ url }, 'Vision chat via Azure OpenAI');

            return runWithBudget(async (maxTokens) => {
                const res = await fetch(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'api-key': az.apiKey as string },
                    body: JSON.stringify({
                        messages: [
                            { role: 'system', content: system },
                            {
                                role: 'user',
                                content: [
                                    { type: 'text', text: user },
                                    { type: 'image_url', image_url: { url: dataUrl } },
                                ],
                            },
                        ],
                        max_tokens: maxTokens,
                        temperature: 0.2,
                    }),
                    signal: controller.signal,
                });
                if (!res.ok) {
                    const detail = await res.text().catch(() => '');
                    logger.error({ status: res.status, detail }, 'Azure vision chat failed');
                    throw new TextChatError(`AI 接口返回 ${res.status}`, detail);
                }
                const j = (await res.json()) as {
                    choices?: { finish_reason?: string; message?: { content?: string } }[];
                };
                const ch = j.choices?.[0];
                return { text: ch?.message?.content || '', finish: ch?.finish_reason || '' };
            });
        }

        // gemini
        const gm = config.gemini;
        if (!gm?.apiKey) {
            throw new TextChatError('未配置 Gemini API Key');
        }
        const model = gm.model || 'gemini-2.0-flash';
        const base = gm.baseUrl || 'https://generativelanguage.googleapis.com';
        const url = `${base.replace(/\/+$/, "")}/v1beta/models/${model}:generateContent?key=${gm.apiKey}`;
        logger.info({ model }, 'Vision chat via Gemini');

        return runWithBudget(async (maxTokens) => {
            const res = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    contents: [
                        {
                            role: 'user',
                            parts: [
                                { text: `${system}\n\n${user}` },
                                { inline_data: { mime_type: mimeType, data: imageData } },
                            ],
                        },
                    ],
                    generationConfig: { temperature: 0.2, maxOutputTokens: maxTokens },
                }),
                signal: controller.signal,
            });
            if (!res.ok) {
                const detail = await res.text().catch(() => '');
                logger.error({ status: res.status, detail }, 'Gemini vision chat failed');
                throw new TextChatError(`AI 接口返回 ${res.status}`, detail);
            }
            const j = (await res.json()) as {
                candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[];
            };
            const c = j.candidates?.[0];
            const text = c?.content?.parts?.map((p) => p.text || '').join('') || '';
            return { text, finish: c?.finishReason === 'MAX_TOKENS' ? 'length' : (c?.finishReason || '') };
        });
    } finally {
        clearTimeout(timer);
    }
}

/** 把 data URL 拆成 `{ data, mimeType }`；不是 data URL 就按原样当 base64 用 */
function splitDataUrl(imageBase64: string, fallbackMime: string): { data: string; mimeType: string } {
    const m = /^data:([^;]+);base64,([\s\S]+)$/.exec(imageBase64);
    if (m) return { data: m[2], mimeType: m[1] };
    return { data: imageBase64, mimeType: fallbackMime };
}
