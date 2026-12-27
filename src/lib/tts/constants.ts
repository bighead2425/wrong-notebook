/**
 * 动画语音讲解的 TTS 配置（与通用 AI 模型完全分开：自己的 Key / 地址 / 模型 / 音色）。
 * 本文件不依赖 Node 模块，前端设置界面也会引用。
 *
 * 支持两种协议：
 *  - mimo  ：小米 MiMo TTS 系列（chat/completions 协议，音频在 choices[0].message.audio.data 里，base64）
 *            默认模型 mimo-v2.5-tts（预置音色：mimo_default / 冰糖 / 茉莉 / 苏打 / 白桦 …）
 *  - openai：OpenAI 兼容的 /audio/speech（一次性返回音频二进制）
 *            可接 OpenAI（gpt-4o-mini-tts 等）、智谱 GLM-TTS（模型 glm-tts、音色 xiaochen）、
 *            以及其他兼容 /audio/speech 的便宜 TTS 服务（填自己的 Base URL 即可）。
 */

export const TTS_MODES = ['browser', 'cloud'] as const;
export type TtsMode = typeof TTS_MODES[number];

export const TTS_PROVIDERS = ['mimo', 'openai'] as const;
export type TtsProvider = typeof TTS_PROVIDERS[number];

export interface TtsConfig {
    /** 朗读方式：browser = 浏览器本地语音（免费）；cloud = 用下面配置的云端 TTS */
    mode?: TtsMode;
    /** 云端 TTS 协议：mimo | openai */
    provider?: TtsProvider;
    /** 服务地址（不含 /chat/completions 或 /audio/speech），留空用默认值 */
    baseUrl?: string;
    /** 完整接口地址（高级项，留空自动按 baseUrl + 协议拼接） */
    endpoint?: string;
    /** 语音专用的 API Key（与通用 AI 的 Key 分开存） */
    apiKey?: string;
    /** 模型 ID，留空用默认值 */
    model?: string;
    /** 音色 ID，留空用默认值 */
    voice?: string;
    /** 语气 / 音色描述（MiMo：风格指令，voicedesign 模型必填；OpenAI 兼容：作为 instructions，可空） */
    style?: string;
}

export interface TtsProviderDefaults {
    label: string;
    baseUrl: string;
    /** 接口路径（按协议不同） */
    path: string;
    model: string;
    voice: string;
    modelHint: string;
    voiceHint: string;
    docsUrl: string;
}

export const TTS_PROVIDER_DEFAULTS: Record<TtsProvider, TtsProviderDefaults> = {
    mimo: {
        label: '小米 MiMo TTS（chat/completions 协议）',
        baseUrl: 'https://api.xiaomimimo.com/v1',
        path: '/chat/completions',
        model: 'mimo-v2.5-tts',
        voice: 'mimo_default',
        modelHint: 'mimo-v2.5-tts（普通）｜mimo-v2.5-tts-voicedesign（文字设计音色）｜mimo-v2.5-tts-voiceclone（克隆音色）',
        voiceHint: 'mimo_default / 冰糖 / 茉莉 / 苏打 / 白桦 / Mia / Chloe / Milo / Dean',
        docsUrl: 'https://platform.xiaomimimo.com/docs/zh-CN/api/audio/tts-post',
    },
    openai: {
        label: 'OpenAI 兼容 /audio/speech（GLM-TTS、OpenAI 等）',
        baseUrl: 'https://api.openai.com/v1',
        path: '/audio/speech',
        model: 'gpt-4o-mini-tts',
        voice: 'alloy',
        modelHint: 'OpenAI：gpt-4o-mini-tts｜智谱：glm-tts｜其他兼容服务按服务商文档填',
        voiceHint: 'OpenAI：alloy / cedar …｜智谱 GLM-TTS：xiaochen …｜其他按服务商文档填',
        docsUrl: 'https://platform.openai.com/docs/guides/text-to-speech',
    },
};

/** 智谱 GLM-TTS 在 openai 协议下的常见配置（界面提示用，不自动写入 Key） */
export const GLM_TTS_PRESET = {
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-tts',
    voice: 'xiaochen',
    docsUrl: 'https://docs.bigmodel.cn/api-reference/%E6%A8%A1%E5%9E%8B-api/%E6%96%87%E6%9C%AC%E8%BD%AC%E8%AF%AD%E9%9F%B3',
} as const;

/** MiMo 预置音色（下拉/提示用） */
export const MIMO_VOICES = ['mimo_default', '冰糖', '茉莉', '苏打', '白桦', 'Mia', 'Chloe', 'Milo', 'Dean'] as const;

/** MiMo 未填语气描述时的默认讲题语气（voicedesign 模型必须自带风格描述） */
export const MIMO_DEFAULT_STYLE = '用年轻老师给小学生讲题的口吻：自然、清晰、亲切，语速适中，不要播音腔，不要模仿角色或夸张表演。';

export function isTtsMode(value: unknown): value is TtsMode {
    return typeof value === 'string' && (TTS_MODES as readonly string[]).includes(value);
}

export function isTtsProvider(value: unknown): value is TtsProvider {
    return typeof value === 'string' && (TTS_PROVIDERS as readonly string[]).includes(value);
}

export function normalizeTtsProvider(value: unknown): TtsProvider {
    return isTtsProvider(value) ? value : 'mimo';
}
