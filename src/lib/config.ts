import fs from 'fs';
import path from 'path';
import { createLogger } from './logger';
import { DEFAULT_PAPER_CONFIG, type PaperConfig } from './paper';
import type { PrintSettings } from './print-route';
import type { TtsConfig } from './tts/constants';

const logger = createLogger('config');

const CONFIG_FILE_PATH = path.join(process.cwd(), 'config', 'app-config.json');

// OpenAI 实例配置
export interface OpenAIInstance {
    id: string;           // 唯一标识 (UUID)
    name: string;         // 用户自定义名称
    apiKey: string;
    baseUrl: string;
    model: string;
    /**
     * 【2026-11-09 空空】**这三项是 11-09 新加的，服务端必须认识它们。**
     *
     * 原来这里只有 5 个字段，而前端（`types/api.ts`）已经加了。
     * 类型不一致的后果不是编译报错，而是**服务端读配置时"看不见"这些值**——
     * 两段式那条路因此一直用 8192 兜着，设置页填 16384 等于白填。
     */
    maxTokens?: number;
    reasoningEffort?: 'off' | 'low' | 'high' | 'max';
    capabilities?: {
        image: boolean;
        reasoning: boolean;
        thinkingOff: boolean;
        effortLevels: string[];
        maxOutput?: number;
    };
}

/**
 * 【2026-11-16 空空】底色预设。
 *
 * 只换底色一个变量不行 —— 卡片、浅色块、边框都要跟着动，
 * 否则"背景变了、卡片和背景又糊成一片"。每套给三个值。
 */
export type PaperTheme = 'ivory' | 'white' | 'cool' | 'cream';

export interface AppConfig {
    aiProvider: 'gemini' | 'openai' | 'azure';
    allowRegistration?: boolean;
    /** 界面底色预设，缺省 ivory（暖象牙） */
    appearance?: {
        paper?: PaperTheme;
        mode?: 'light' | 'dark';
        effects?: boolean;
        /* 浅色：树影 3 项 + 纸纹 1 项 */
        treeScale?: number;
        treeOpacity?: number;
        treeSpeed?: number;
        grainOpacity?: number;
        /* 深色：星点 3 项 + 月亮 1 项（月亮存档位，不存色值） */
        starScale?: number;
        starBright?: number;
        starSpeed?: number;
        moonTint?: number;
    };
    openai?: {
        instances?: OpenAIInstance[];
        activeInstanceId?: string;
    };
    gemini?: {
        apiKey?: string;
        baseUrl?: string;
        model?: string;
    };
    azure?: {
        apiKey?: string;
        endpoint?: string;       // Azure 资源端点 (https://xxx.openai.azure.com)
        deploymentName?: string; // 部署名称
        apiVersion?: string;     // API 版本
        model?: string;          // 显示用模型名
    };
    prompts?: {
        analyze?: string;
        similar?: string;
        /**
         * 【2026-10-18】日积月累"整理"的提示词。
         * 空 = 用 `lib/ai/prompts.ts` 的 `DEFAULT_INSIGHTS_TEMPLATE`。
         * 这个场景是**开放的**（不是固定靶），提示词一定会反复调 ⇒ 必须可配置、不能写死。
         */
        insights?: string;
        /**
         * 【2026-11-01 两段式】第二段（"在候选里挑"）的提示词。
         *
         * 第一段仍是 `analyze`（看图转录），第二段是纯文字定位，两者任务完全不同，
         * 所以要分开配置。空 = 用 `lib/ai/two-stage.ts` 的 `DEFAULT_STAGE2_TEMPLATE`。
         *
         * 占位符只有三个：{{subject}} {{case_text}} {{candidates}}
         */
        stage2?: string;
        /**
         * 【2026-12-27 动画讲解】错题详情页「动画讲解」的提示词。
         * 空 = 用 `lib/ai/svg-animation-prompt.ts` 的 `DEFAULT_SVG_ANIMATION_TEMPLATE`。
         * 占位符：{{question_text}} {{answer_text}} {{analysis}} {{mistake_context}}
         */
        svgAnimation?: string;
    };
    /**
     * 【2026-12-27 动画语音讲解】TTS 配置，**与上面的通用 AI 模型完全分开**
     * （自己的 Key / 地址 / 模型 / 音色 / 语气；见 lib/tts/constants.ts）。
     */
    tts?: TtsConfig;
    timeouts?: {
        analyze?: number; // 毫秒
        /** 【2026-12-27】动画讲解生成超时（毫秒，默认 600000）；长输出 + 思考可能跑几分钟 */
        svgAnimation?: number;
    };
    /**
     * 【2026-11-01 两段式】总开关。
     *
     * **默认关闭** —— 关着的时候，analyze 走原来的单段逻辑，行为和现在完全一样。
     * 打开后：第一段只转录+给考点短语，保存后台跑第二段归位。
     *
     * 为什么必须有个开关：两段式是一次大改，出问题时能一键退回，
     * 不用为了回滚再发一次版。
     */
    twoStage?: {
        enabled?: boolean;
        /** 第二段失败自动重试次数（默认 2；仍失败就标成"未归位"，等人点重试） */
        maxRetries?: number;
    };
    /**
     * 【2026-11-01】软件内更新：触发 watchtower 立即重建的令牌。
     *
     * watchtower 要在 NAS 上开启 HTTP API（`--http-api-update --http-api-token <令牌>`），
     * 令牌两边要一致。没有这一项 ⇒ 「更新」按钮会明确提示怎么配，而不是静默失败。
     */
    updater?: {
        watchtowerToken?: string;
        /** 默认 http://watchtower:8080（同一个 compose 网络里，容器名就是主机名） */
        watchtowerUrl?: string;
    };
    /**
     * 【custom-v30】扫描收件箱
     *
     * 只存**根目录下的相对子路径**（如 "scan2wrong"），绝对路径不在这里 ——
     * 容器能看到哪个根目录由 docker-compose 的 volumes 决定，改不了；
     * 但这个子路径随时可改，改完立即生效、不用重建容器（"开一次门，门后随便挑"）。
     */
    /**
     * 【2026-10-24 空空】三个收件箱**槽位**。
     *
     * 收件箱从"一个目录"变成"三种用途各一个目录"：
     *   wrong   = 录错题（默认那个，老配置里的 subPath 归它）
     *   recover = 回录分析（扫回来的纸，认领并记账）
     *   pdf     = PDF 中转（举一反三从收件箱拉 PDF）
     *
     * 只存**根目录下的相对子路径**，绝对路径不在这里 —— 容器能看到哪个根目录
     * 由 docker-compose 的 volumes 决定，改不了；但子路径随时可改、立即生效。
     */
    scanInbox?: {
        /** 老字段，只归"录错题"这一槽；新配置请写 wrong。读取时兼容，不必迁移 */
        subPath?: string;
        /** 录错题 */
        wrong?: string;
        /** 回录分析 */
        recover?: string;
        /** PDF 中转 */
        pdf?: string;
    };
    /**
     * 【2026-10-24 幅面】四种纸各用多大。
     *
     * ⚠️ **缺省（或任何一项缺失）= B5** —— 与加这个字段之前完全一致。
     * 读的时候一律走 `paperFor(kind, config.paper)`，它对 undefined 退回 B5，
     * 所以这里**不需要**深合并，老配置文件原样能用。
     *
     * 与"卷"无关：幅面是**渲染规则**，同一份卷切到 A4 就用 A4 渲染（页内题数照旧）。
     */
    /**
     * 【2026-10-28 打印出口】电脑 / 手机分别走哪个出口。
     *
     * 三个值：`local`（本机浏览器打印）/ `shared`（送 NAS 上的 EasyPrinter）/
     * `ask`（每次点打印都问一遍）。
     * 缺项一律走 `lib/print-route.ts` 的默认值（电脑本地、手机共享），
     * 所以老配置原样能用，**不需要迁移**。
     */
    print?: PrintSettings;
    paper?: PaperConfig;
    /**
     * 【2026-11-22 空空】AI 供应商子页的**二级密码门**。
     *
     * 只存 bcrypt 指纹，**源码与仓库里没有任何明文密码**——这个仓库是公开的
     * （2026-11-22 核实 visibility=public），明文写进来等于当众发钥匙。
     * 指纹存在 NAS 的 config/app-config.json（不在仓库里），初始值由部署脚本写入。
     *
     * `masterHash` = 通用密码：**永不修改**，忘了密码时兜底（他原话）。
     */
    aiGate?: {
        enabled?: boolean;
        /** 一般密码（可改） */
        passwordHash?: string;
        /** 通用密码（永不改） */
        masterHash?: string;
    };
    /**
     * 【2026-11-22】数据主人（可选邮箱）。
     *
     * 单实例=一个孩子：**所有账号共享同一份数据**（见 `lib/data-owner.ts`）。
     * 不填 ⇒ 自动取"最早创建的账号"（建档账号，历史数据都在它名下）。
     * 填了 ⇒ 以它为准（换主人/迁移时用）。
     */
    dataOwnerEmail?: string;
}

// 旧版 OpenAI 配置格式（用于迁移检测）
interface LegacyOpenAIConfig {
    apiKey?: string;
    baseUrl?: string;
    model?: string;
}

// 检测是否为旧版配置格式
function isLegacyOpenAIConfig(config: unknown): config is LegacyOpenAIConfig {
    if (!config || typeof config !== 'object') return false;
    // 旧版配置包含 apiKey 直接字段，而新版包含 instances 数组
    return 'apiKey' in config && !('instances' in config);
}

// 生成唯一 ID
function generateId(): string {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = Math.random() * 16 | 0;
        const v = c === 'x' ? r : (r & 0x3 | 0x8);
        return v.toString(16);
    });
}

// 迁移旧版 OpenAI 配置到新版多实例格式
function migrateOpenAIConfig(legacy: LegacyOpenAIConfig): AppConfig['openai'] {
    if (!legacy.apiKey) {
        // 没有有效配置，返回空实例数组
        return { instances: [], activeInstanceId: undefined };
    }

    const defaultInstance: OpenAIInstance = {
        id: generateId(),
        name: 'Default',
        apiKey: legacy.apiKey,
        baseUrl: legacy.baseUrl || 'https://api.openai.com/v1',
        model: legacy.model || 'gpt-4o',
    };

    return {
        instances: [defaultInstance],
        activeInstanceId: defaultInstance.id,
    };
}

const DEFAULT_CONFIG: AppConfig = {
    aiProvider: (process.env.AI_PROVIDER as 'gemini' | 'openai' | 'azure') || 'gemini',
    allowRegistration: true,
    openai: {
        instances: process.env.OPENAI_API_KEY ? [{
            id: 'env-default',
            name: 'Default (ENV)',
            apiKey: process.env.OPENAI_API_KEY,
            baseUrl: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
            model: process.env.OPENAI_MODEL || 'gpt-4o',
        }] : [],
        activeInstanceId: process.env.OPENAI_API_KEY ? 'env-default' : undefined,
    },
    gemini: {
        apiKey: process.env.GOOGLE_API_KEY,
        baseUrl: process.env.GEMINI_BASE_URL,
        model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
    },
    azure: {
        apiKey: process.env.AZURE_OPENAI_API_KEY,
        endpoint: process.env.AZURE_OPENAI_ENDPOINT,
        deploymentName: process.env.AZURE_OPENAI_DEPLOYMENT,
        apiVersion: process.env.AZURE_OPENAI_API_VERSION || '2024-02-15-preview',
        model: process.env.AZURE_OPENAI_MODEL || 'gpt-4o',
    },
    prompts: {
        analyze: '',
        similar: '',
        insights: '',
        stage2: '',
        svgAnimation: '',
    },
    tts: {
        mode: 'browser',
        provider: 'mimo',
    },
    timeouts: {
        analyze: 180000,
        svgAnimation: 600000,
    },
    /**
     * 两段式：**默认打开**（2026-11-01 用户定）。
     *
     * 关着走原来的单段（一次调用同时转录+选标签）。打开后：
     *   拍照只做转录和"考点短语"，标签在保存后由后台串行补。
     *
     * 为什么默认开：实测单段在 6 道真题里 4 道一个标签都没落上
     * （模型没按格式吐知识点），两段式 6 道全中。
     * 要退回：设置 → 提示词 → 两段式分析 → 关闭。
     */
    twoStage: {
        enabled: true,
        maxRetries: 2,
    },
    scanInbox: {
        // 沿用既有约定：老用户升级后不用做任何设置就是这个名字
        subPath: 'scan2wrong',
    },
    // 【2026-10-24】四种纸默认全是 B5 —— 新部署/老配置都走这一套
    paper: { ...DEFAULT_PAPER_CONFIG },
};

export function getAppConfig(): AppConfig {
    if (fs.existsSync(CONFIG_FILE_PATH)) {
        try {
            const fileContent = fs.readFileSync(CONFIG_FILE_PATH, 'utf-8');
            const userConfig = JSON.parse(fileContent);

            // 检测并迁移旧版 OpenAI 配置
            let openaiConfig = userConfig.openai;
            if (isLegacyOpenAIConfig(userConfig.openai)) {
                logger.info('Detected legacy OpenAI config, migrating to multi-instance format...');
                openaiConfig = migrateOpenAIConfig(userConfig.openai);
                // 持久化迁移结果
                const migratedConfig = {
                    ...userConfig,
                    openai: openaiConfig,
                };
                fs.writeFileSync(CONFIG_FILE_PATH, JSON.stringify(migratedConfig, null, 2));
                logger.info('Legacy OpenAI config migrated successfully');
            }

            // Merge with default to ensure all fields exist
            return {
                ...DEFAULT_CONFIG,
                ...userConfig,
                openai: {
                    instances: openaiConfig?.instances || DEFAULT_CONFIG.openai?.instances || [],
                    activeInstanceId: openaiConfig?.activeInstanceId || DEFAULT_CONFIG.openai?.activeInstanceId,
                },
                gemini: { ...DEFAULT_CONFIG.gemini, ...userConfig.gemini },
                azure: { ...DEFAULT_CONFIG.azure, ...userConfig.azure },
                prompts: { ...DEFAULT_CONFIG.prompts, ...userConfig.prompts },
                tts: { ...DEFAULT_CONFIG.tts, ...userConfig.tts },
                timeouts: { ...DEFAULT_CONFIG.timeouts, ...userConfig.timeouts },
                scanInbox: { ...DEFAULT_CONFIG.scanInbox, ...userConfig.scanInbox },
                twoStage: { ...DEFAULT_CONFIG.twoStage, ...userConfig.twoStage },
            };
        } catch (error) {
            logger.error({ error }, 'Failed to read config file');
            return DEFAULT_CONFIG;
        }
    }
    return DEFAULT_CONFIG;
}

export function updateAppConfig(newConfig: Partial<AppConfig>) {
    const currentConfig = getAppConfig();
    const updatedConfig = {
        ...currentConfig,
        ...newConfig,
        openai: {
            instances: newConfig.openai?.instances ?? currentConfig.openai?.instances ?? [],
            activeInstanceId: newConfig.openai?.activeInstanceId ?? currentConfig.openai?.activeInstanceId,
        },
        gemini: { ...currentConfig.gemini, ...newConfig.gemini },
        azure: { ...currentConfig.azure, ...newConfig.azure },
        prompts: { ...currentConfig.prompts, ...newConfig.prompts },
        tts: { ...currentConfig.tts, ...newConfig.tts },
        timeouts: { ...currentConfig.timeouts, ...newConfig.timeouts },
        twoStage: { ...currentConfig.twoStage, ...newConfig.twoStage },
        scanInbox: { ...currentConfig.scanInbox, ...newConfig.scanInbox },
        /* 【2026-10-28】必须深合并：普通用户保存设置时只会回传 desktop/mobile，
           浅合并会把管理员填的 serverUrl 一起冲掉。 */
        print: { ...currentConfig.print, ...newConfig.print },
        /**
         * 【2026-11-16 空空】**必须深合并。**
         *
         * 主题有两个字段（`paper` 底色 / `mode` 明暗），而界面是**分开保存**的：
         * 点颜色只发 `{paper}`、点月亮只发 `{mode}`。
         *
         * 浅合并会把整个对象换掉 —— 换深色时配的纸色没了，换纸色时深色没了。
         * 和 `print` 是同一个坑（那里注释也写了）。
         */
        appearance: { ...currentConfig.appearance, ...newConfig.appearance },
    };

    try {
        fs.writeFileSync(CONFIG_FILE_PATH, JSON.stringify(updatedConfig, null, 2));
        return updatedConfig;
    } catch (error) {
        logger.error({ error }, 'Failed to write config file');
        throw error;
    }
}

// 获取当前激活的 OpenAI 实例配置
export function getActiveOpenAIConfig(): OpenAIInstance | undefined {
    const config = getAppConfig();
    const instances = config.openai?.instances || [];
    const activeId = config.openai?.activeInstanceId;

    if (!activeId || instances.length === 0) {
        return undefined;
    }

    return instances.find(i => i.id === activeId);
}

// 最大实例数限制
export const MAX_OPENAI_INSTANCES = 10;

