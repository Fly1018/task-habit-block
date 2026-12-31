import {isChecked, isHabitPaused, isSkippedOn, isTaskPending} from "./actions";
import {hmacSha256Bytes, toBase64} from "./cloud";
import type {ISODate} from "./date";
import type {ThData} from "./model";

/** 飞书自定义机器人推送配置（v0.29）。 */
export interface BotSettings {
    /** 是否启用每日自动推送；Webhook 为空时不会发送 */
    enabled: boolean;
    /** 飞书自定义机器人 Webhook 完整地址（必填） */
    webhookUrl: string;
    /** 加签 Secret（可选）；填写后请求体附带 timestamp 与 sign */
    secret: string;
    /** 每天推送时间 HH:MM（planTime = reminderTime - leadMinutes） */
    reminderTime: string;
    /** 提前提醒分钟数，0 表示准点推送 */
    leadMinutes: number;
    /** 提醒任务截止（今天到期） */
    includeTasks: boolean;
    /** 提醒逾期任务 */
    includeOverdue: boolean;
    /** 提醒习惯打卡（今天尚未打卡） */
    includeHabits: boolean;
}

export const DEFAULT_BOT_SETTINGS: BotSettings = {
    enabled: true,
    webhookUrl: "",
    secret: "",
    reminderTime: "09:00",
    leadMinutes: 0,
    includeTasks: true,
    includeOverdue: true,
    includeHabits: true,
};

export const MAX_BOT_LEAD_MINUTES = 24 * 60;

const normalizeBotTime = (input: unknown): string => {
    if (typeof input === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(input.trim())) {
        return input.trim();
    }
    return DEFAULT_BOT_SETTINGS.reminderTime;
};

const normalizeBotLeadMinutes = (input: unknown): number => {
    const value = Number(input);
    if (!Number.isFinite(value)) {
        return DEFAULT_BOT_SETTINGS.leadMinutes;
    }
    return Math.max(0, Math.min(MAX_BOT_LEAD_MINUTES, Math.round(value)));
};

/** 归一化机器人配置；legacy 用于 v0.28 旧 ics 设置的一次性迁移。 */
export const normalizeBotSettings = (input: unknown, legacy?: unknown): BotSettings => {
    const raw = input && typeof input === "object" && !Array.isArray(input)
        ? input as Record<string, unknown>
        : undefined;
    const old = legacy && typeof legacy === "object" && !Array.isArray(legacy)
        ? legacy as Record<string, unknown>
        : undefined;
    const base = DEFAULT_BOT_SETTINGS;
    const timeSource = raw && raw.reminderTime !== undefined ? raw.reminderTime : old?.reminderTime;
    const leadSource = raw && raw.leadMinutes !== undefined ? raw.leadMinutes : old?.leadMinutes;
    const tasksSource = raw && raw.includeTasks !== undefined ? raw.includeTasks : old?.includeTasks;
    const habitsSource = raw && raw.includeHabits !== undefined ? raw.includeHabits : old?.includeHabits;
    return {
        enabled: raw ? raw.enabled !== false : base.enabled,
        webhookUrl: typeof raw?.webhookUrl === "string" ? raw.webhookUrl.trim().slice(0, 500) : "",
        secret: typeof raw?.secret === "string" ? raw.secret.trim().slice(0, 500) : "",
        reminderTime: normalizeBotTime(timeSource),
        leadMinutes: normalizeBotLeadMinutes(leadSource),
        includeTasks: tasksSource !== false,
        includeOverdue: raw ? raw.includeOverdue !== false : base.includeOverdue,
        includeHabits: habitsSource !== false,
    };
};

/** 只接受飞书自定义机器人 Webhook（官方域名或自建网关同路径），必须 HTTPS。 */
export const isFeishuWebhookUrl = (input: unknown): boolean => {
    if (typeof input !== "string") {
        return false;
    }
    const text = input.trim();
    if (!text) {
        return false;
    }
    try {
        const url = new URL(text);
        if (url.protocol !== "https:") {
            return false;
        }
        if (url.hostname !== "open.feishu.cn" && url.hostname !== "open.larksuite.com") {
            return false;
        }
        return /^\/open-apis\/bot\/v2\/hook\/[A-Za-z0-9_-]+\/?$/.test(url.pathname);
    } catch {
        return false;
    }
};

/** 实际推送时刻（分钟，从 0 点起算）；提前量超过提醒时间时钳制到当天 00:00。 */
export const botPushMinuteOfDay = (settings: Pick<BotSettings, "reminderTime" | "leadMinutes">): number => {
    const time = normalizeBotTime(settings.reminderTime);
    const [hour, minute] = time.split(":").map(Number);
    const total = hour * 60 + minute - Math.max(0, Math.max(0, Math.min(MAX_BOT_LEAD_MINUTES, Math.round(Number(settings.leadMinutes) || 0))));
    return Math.max(0, total);
};

export const formatMinuteOfDay = (minutes: number): string => {
    const safe = Math.max(0, Math.min(24 * 60 - 1, Math.round(minutes)));
    const hour = Math.floor(safe / 60);
    const minute = safe % 60;
    return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
};

/** 飞书加签：stringToSign = timestamp + "\\n" + secret，HMAC-SHA256 密钥为 stringToSign，消息为空。 */
export const feishuSign = (timestamp: number | string, secret: string): string => {
    const key = `${timestamp}\n${secret}`;
    return toBase64(hmacSha256Bytes(new TextEncoder().encode(key), new Uint8Array(0)));
};

export interface BotDigestRow {
    id: string;
    storage?: "doc" | "standalone";
    hpath?: string;
    data: ThData;
}

export interface BotDigestItem {
    id: string;
    title: string;
    due?: string;
    overdueDays?: number;
    priority?: number;
    estimate?: number;
    tags?: string[];
    projectName?: string;
    /** 思源块链接；本地独立任务没有真实块 id，留空 */
    link?: string;
}

export interface BotDigest {
    date: ISODate;
    dueToday: BotDigestItem[];
    overdue: BotDigestItem[];
    habits: BotDigestItem[];
    total: number;
}

const projectTitleOf = (data: ThData, projects: {id: string; title: string}[]): string | undefined => {
    if (data.kind !== "task" || !data.projectId) {
        return undefined;
    }
    return projects.find((item) => item.id === data.projectId)?.title;
};

const daysBetween = (from: ISODate, to: ISODate): number => {
    const parse = (value: string) => {
        const [y, m, d] = value.split("-").map(Number);
        return Date.UTC(y, (m || 1) - 1, d || 1);
    };
    return Math.round((parse(to) - parse(from)) / 86_400_000);
};

const priorityOf = (data: ThData): number | undefined => {
    if (data.kind !== "task") {
        return undefined;
    }
    return typeof data.priority === "number" && data.priority > 0 ? data.priority : undefined;
};

const sortDigestItems = (items: BotDigestItem[]): BotDigestItem[] =>
    items.sort((a, b) => {
        const priority = (b.priority ?? 0) - (a.priority ?? 0);
        if (priority !== 0) {
            return priority;
        }
        const due = (a.due ?? "").localeCompare(b.due ?? "");
        if (due !== 0) {
            return due;
        }
        return a.title.localeCompare(b.title, "zh-Hans-CN");
    });

/** 汇总某天的推送内容：今日截止、逾期任务与今日未打卡习惯（纯函数）。 */
export const collectBotDigest = (
    rows: BotDigestRow[],
    today: ISODate,
    settings: Pick<BotSettings, "includeTasks" | "includeOverdue" | "includeHabits">,
    projects: {id: string; title: string}[] = [],
): BotDigest => {
    const dueToday: BotDigestItem[] = [];
    const overdue: BotDigestItem[] = [];
    const habits: BotDigestItem[] = [];
    for (const row of rows) {
        const data = row.data;
        if (!data || !data.title) {
            continue;
        }
        if (data.kind === "task") {
            if (!isTaskPending(data, today) || !data.due) {
                continue;
            }
            const item: BotDigestItem = {
                id: row.id,
                title: data.title,
                due: data.due,
                priority: priorityOf(data),
                estimate: typeof data.estimate === "number" && data.estimate > 0 ? data.estimate : undefined,
                tags: Array.isArray(data.tags) && data.tags.length > 0 ? data.tags.slice(0, 6) : undefined,
                projectName: projectTitleOf(data, projects),
                link: row.storage === "standalone" ? undefined : `siyuan://blocks/${row.id}`,
            };
            if (data.due < today) {
                if (settings.includeOverdue) {
                    overdue.push({...item, overdueDays: Math.max(1, daysBetween(data.due, today))});
                }
            } else if (data.due === today) {
                if (settings.includeTasks) {
                    dueToday.push(item);
                }
            }
        } else if (data.kind === "habit") {
            if (!settings.includeHabits) {
                continue;
            }
            if (isChecked(data, today) || isHabitPaused(data, today) || isSkippedOn(data, today)) {
                continue;
            }
            habits.push({
                id: row.id,
                title: data.title,
                tags: Array.isArray(data.tags) && data.tags.length > 0 ? data.tags.slice(0, 6) : undefined,
                link: row.storage === "standalone" ? undefined : `siyuan://blocks/${row.id}`,
            });
        }
    }
    sortDigestItems(dueToday);
    sortDigestItems(overdue);
    habits.sort((a, b) => a.title.localeCompare(b.title, "zh-Hans-CN"));
    return {
        date: today,
        dueToday,
        overdue,
        habits,
        total: dueToday.length + overdue.length + habits.length,
    };
};

const priorityLabel = (priority: number | undefined): string => {
    switch (priority) {
        case 3:
            return "高";
        case 2:
            return "中";
        case 1:
            return "低";
        default:
            return "无优先级";
    }
};

const describeTask = (item: BotDigestItem, index: number): string => {
    const parts = [`**${index + 1}. ${item.title}**`];
    const meta: string[] = [];
    if (item.due) {
        meta.push(`截止：${item.due}`);
    }
    if (item.overdueDays) {
        meta.push(`逾期：${item.overdueDays} 天`);
    }
    if (item.priority) {
        meta.push(`优先级：${priorityLabel(item.priority)}`);
    }
    if (item.estimate) {
        meta.push(`预计：${item.estimate} 分钟`);
    }
    if (item.projectName) {
        meta.push(`项目：${item.projectName}`);
    }
    if (item.tags && item.tags.length > 0) {
        meta.push(`标签：${item.tags.join(" / ")}`);
    }
    if (meta.length > 0) {
        parts.push(meta.join(" · "));
    }
    parts.push(item.link ? `🔗 思源块：${item.link}` : "📌 本地任务（仅保存在插件中）");
    return parts.join("\n");
};

const describeHabit = (item: BotDigestItem, index: number): string => {
    const title = `**${index + 1}. ${item.title}**`;
    const link = item.link ? `\n🔗 思源块：${item.link}` : "\n📌 本地习惯（仅保存在插件中）";
    return `${title}${link}`;
};

const cardHeader = (title: string, template: string) => ({
    template,
    title: {tag: "plain_text", content: title},
});

const cardConfig = {wide_screen_mode: true};

/** 构建飞书交互卡片消息；预览/测试可传 test=true。 */
export const buildFeishuCardPayload = (
    digest: BotDigest,
    options: {secret?: string; now?: Date; test?: boolean} = {},
): Record<string, unknown> => {
    const now = options.now ?? new Date();
    const stamp = Math.floor(now.getTime() / 1000);
    const date = digest.date;
    const totalTasks = digest.dueToday.length + digest.overdue.length;
    const title = options.test
        ? "🤖 任务与习惯 · 机器人连接测试"
        : `📋 任务与习惯提醒 · ${date}`;
    const template = digest.overdue.length > 0 ? "orange" : (digest.total > 0 ? "blue" : "grey");
    const elements: Record<string, unknown>[] = [];
    if (options.test) {
        elements.push({
            tag: "markdown",
            content: `飞书机器人连接成功，之后会按设置每天定时推送任务与习惯汇总。\n今日摘要：**${totalTasks} 项任务** · **${digest.habits.length} 个习惯待打卡**`,
        });
    }
    if (digest.total === 0) {
        elements.push({
            tag: "markdown",
            content: options.test ? "当前今天没有待办或未打卡习惯。" : "今天没有需要提醒的任务或习惯，安心享受当下。",
        });
    }
    if (digest.overdue.length > 0) {
        elements.push({
            tag: "markdown",
            content: `**⏰ 已逾期（${digest.overdue.length}）**\n${digest.overdue.map(describeTask).join("\n\n")}`,
        });
    }
    if (digest.dueToday.length > 0) {
        elements.push({
            tag: "markdown",
            content: `**📅 今日截止（${digest.dueToday.length}）**\n${digest.dueToday.map(describeTask).join("\n\n")}`,
        });
    }
    if (digest.habits.length > 0) {
        elements.push({
            tag: "markdown",
            content: `**🔥 今日习惯待打卡（${digest.habits.length}）**\n${digest.habits.map(describeHabit).join("\n\n")}`,
        });
    }
    elements.push({
        tag: "note",
        elements: [{tag: "plain_text", content: "由「任务与习惯」插件定时推送 · 数据来自思源笔记"}],
    });
    const payload: Record<string, unknown> = {
        msg_type: "interactive",
        card: {
            config: cardConfig,
            header: cardHeader(title, template),
            elements,
        },
    };
    if (options.test) {
        payload.card = {
            ...(payload.card as Record<string, unknown>),
            header: cardHeader(title, "turquoise"),
        };
    }
    const secret = (options.secret ?? "").trim();
    if (secret) {
        payload.timestamp = String(stamp);
        payload.sign = feishuSign(stamp, secret);
    }
    return payload;
};

export interface BotHttpResult {
    status: number;
    body: string;
}

export type BotTransport = (url: string, body: string) => Promise<BotHttpResult>;

/** 解析飞书返回体并转换为可展示错误；成功时返回 undefined。 */
export const feishuResponseError = (result: BotHttpResult): string | undefined => {
    let parsed: Record<string, unknown> | undefined;
    try {
        parsed = result.body ? JSON.parse(result.body) as Record<string, unknown> : undefined;
    } catch {
        parsed = undefined;
    }
    const codeRaw = parsed?.code ?? parsed?.StatusCode;
    const code = codeRaw === undefined || codeRaw === null ? undefined : Number(codeRaw);
    const message = String(parsed?.msg ?? parsed?.StatusMessage ?? "").trim();
    if (result.status < 200 || result.status >= 300) {
        return `HTTP ${result.status || "?"}${message ? `：${message}` : ""}`;
    }
    if (code !== undefined && code !== 0) {
        return `飞书返回错误（${code}）${message ? `：${message}` : ""}`;
    }
    return undefined;
};

/** 发送飞书机器人消息；transport 由宿主注入（浏览器走思源 forwardProxy 避免跨域）。 */
export const sendFeishuPayload = async (
    webhookUrl: string,
    payload: Record<string, unknown>,
    transport: BotTransport,
): Promise<void> => {
    const url = (webhookUrl ?? "").trim();
    if (!isFeishuWebhookUrl(url)) {
        throw {msg: "请填写有效的飞书自定义机器人 Webhook（https://open.feishu.cn/open-apis/bot/v2/hook/…）"};
    }
    const result = await transport(url, JSON.stringify(payload));
    const error = feishuResponseError(result);
    if (error) {
        throw {msg: `飞书推送失败：${error}`};
    }
};

/** 发送测试消息（使用当前表单输入，不影响每日去重状态）。 */
export const sendFeishuTest = async (
    webhookUrl: string,
    secret: string,
    transport: BotTransport,
    digest?: BotDigest,
    now?: Date,
): Promise<void> => {
    const date = digest?.date ?? new Date((now ?? new Date()).getTime() - (now ?? new Date()).getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
    const sample: BotDigest = digest ?? {date, dueToday: [], overdue: [], habits: [], total: 0};
    const payload = buildFeishuCardPayload(sample, {secret, now, test: true});
    await sendFeishuPayload(webhookUrl, payload, transport);
};