import {isHabitPaused, isTaskPending, setTaskStatus, toggleCheck} from "./actions";
import {isValidISO, type ISODate} from "./date";
import {normalizeData, normalizeRemindTime, type ThData} from "./model";

/** 飞书开放平台自建应用配置（v0.30）：任务写入飞书任务，习惯写入飞书日程。 */
export interface FeishuSettings {
    /** 是否启用自动同步；关闭后会清理本插件创建过的飞书任务/日程 */
    enabled: boolean;
    appId: string;
    appSecret: string;
    /** OAuth 授权回调地址，需要在飞书开放平台「安全设置 → 重定向 URL」中登记 */
    redirectUri: string;
    accessToken: string;
    refreshToken: string;
    /** 毫秒时间戳；0 表示未知/未授权 */
    accessTokenExpiresAt: number;
    refreshTokenExpiresAt: number;
    /** 每天提醒时间 HH:MM，用于日期型任务与习惯的截止/开始时刻 */
    reminderTime: string;
    /** 提前提醒分钟数，0 表示准点 */
    leadMinutes: number;
    /** 额外提醒节点（提前分钟数，可多选，例如 1440 / 60 / 15）；用于习惯的飞书日程，飞书任务接口每个任务仅支持 1 个提醒 */
    extraLeadMinutes: number[];
    /** 同步今天及未来到期的待办任务到飞书任务 */
    includeTasks: boolean;
    /** 同步已逾期未完成的任务到飞书任务 */
    includeOverdue: boolean;
    /** 同步活跃习惯到飞书日程（每日重复） */
    includeHabits: boolean;
    /** 任务双向同步：飞书里的完成状态、标题、截止时间同步回本地（飞书端完成优先；其余冲突本地优先） */
    twoWaySync: boolean;
    /** 接收提醒的飞书用户 open_id（应用身份调用通讯录接口后自动获取并缓存） */
    openId: string;
    authorizedAt?: number;
}

export const FEISHU_DEFAULT_REDIRECT_URI = "https://127.0.0.1";
/** 创建/更新/删除任务 + 创建/删除日程 + 读取主日历 + 离线刷新令牌 */
export const FEISHU_SCOPES = "task:task:write calendar:calendar calendar:calendar:readonly offline_access";

export const DEFAULT_FEISHU_SETTINGS: FeishuSettings = {
    enabled: true,
    appId: "",
    appSecret: "",
    redirectUri: FEISHU_DEFAULT_REDIRECT_URI,
    accessToken: "",
    refreshToken: "",
    accessTokenExpiresAt: 0,
    refreshTokenExpiresAt: 0,
    reminderTime: "09:00",
    leadMinutes: 15,
    extraLeadMinutes: [],
    includeTasks: true,
    includeOverdue: true,
    includeHabits: true,
    twoWaySync: true,
    openId: "",
};

const normalizeTime = (input: unknown): string => {
    if (typeof input === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(input.trim())) {
        return input.trim();
    }
    return DEFAULT_FEISHU_SETTINGS.reminderTime;
};

const normalizeLead = (input: unknown): number => {
    const value = Number(input);
    if (!Number.isFinite(value)) {
        return DEFAULT_FEISHU_SETTINGS.leadMinutes;
    }
    return Math.max(0, Math.min(24 * 60, Math.round(value)));
};

const normalizeExtraLead = (input: unknown): number[] => {
    if (!Array.isArray(input)) {
        return [];
    }
    const values: number[] = [];
    for (const item of input) {
        const value = Number(item);
        if (!Number.isFinite(value)) {
            continue;
        }
        const minutes = Math.round(value);
        if (minutes >= 1 && minutes <= 7 * 24 * 60 && !values.includes(minutes)) {
            values.push(minutes);
        }
    }
    return values.sort((a, b) => b - a).slice(0, 12);
};

const normalizeExpiry = (input: unknown): number => {
    const value = Number(input);
    return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
};

const normalizeRedirect = (input: unknown): string => {
    const text = typeof input === "string" ? input.trim() : "";
    if (!text) {
        return FEISHU_DEFAULT_REDIRECT_URI;
    }
    try {
        const url = new URL(text);
        return url.protocol === "https:" || url.protocol === "http:" ? url.toString().replace(/\/$/, "") : FEISHU_DEFAULT_REDIRECT_URI;
    } catch {
        return FEISHU_DEFAULT_REDIRECT_URI;
    }
};

export const normalizeFeishuSettings = (input: unknown): FeishuSettings => {
    const raw = input && typeof input === "object" && !Array.isArray(input)
        ? input as Record<string, unknown>
        : undefined;
    const base = DEFAULT_FEISHU_SETTINGS;
    if (!raw) {
        return {...base};
    }
    return {
        enabled: raw.enabled !== false,
        appId: typeof raw.appId === "string" ? raw.appId.trim().slice(0, 120) : "",
        appSecret: typeof raw.appSecret === "string" ? raw.appSecret.trim().slice(0, 300) : "",
        redirectUri: normalizeRedirect(raw.redirectUri),
        accessToken: typeof raw.accessToken === "string" ? raw.accessToken.trim().slice(0, 4000) : "",
        refreshToken: typeof raw.refreshToken === "string" ? raw.refreshToken.trim().slice(0, 4000) : "",
        accessTokenExpiresAt: normalizeExpiry(raw.accessTokenExpiresAt),
        refreshTokenExpiresAt: normalizeExpiry(raw.refreshTokenExpiresAt),
        reminderTime: normalizeTime(raw.reminderTime),
        leadMinutes: normalizeLead(raw.leadMinutes),
        extraLeadMinutes: normalizeExtraLead(raw.extraLeadMinutes),
        includeTasks: raw.includeTasks !== false,
        includeOverdue: raw.includeOverdue !== false,
        includeHabits: raw.includeHabits !== false,
        twoWaySync: raw.twoWaySync !== false,
        openId: typeof raw.openId === "string" ? raw.openId.trim().slice(0, 120) : "",
        ...(Number.isFinite(Number(raw.authorizedAt)) && Number(raw.authorizedAt) > 0
            ? {authorizedAt: Math.round(Number(raw.authorizedAt))}
            : {}),
    };
};

/** 飞书开放平台拒绝访问（21001 / platform policy），此时远程清理与同步都无法继续。 */
export const isFeishuPlatformPolicyError = (error: unknown): boolean => {
    if (!error || typeof error !== "object") {
        return false;
    }
    const err = error as {code?: unknown; msg?: unknown; message?: unknown};
    const code = Number(err.code);
    const text = `${typeof err.msg === "string" ? err.msg : ""} ${typeof err.message === "string" ? err.message : ""}`;
    return code === 21001 || /platform policy|违反平台策略|平台策略/i.test(text);
};

/** 无法再调用飞书清理远程条目时，仍允许把本地同步记录清掉并关闭提醒，避免反复报错。 */
export const shouldClearFeishuLocally = (error: unknown): boolean => {
    if (!error || typeof error !== "object") {
        return false;
    }
    return (error as {authRequired?: unknown}).authRequired === true || isFeishuPlatformPolicyError(error);
};

export const isValidFeishuAppId = (value: unknown): boolean =>
    typeof value === "string" && /^cli_[A-Za-z0-9_-]{6,}$/.test(value.trim());

export const feishuAuthorizeUrl = (appId: string, redirectUri: string, state = "task-habit-block"): string => {
    const url = new URL("https://accounts.feishu.cn/open-apis/authen/v1/authorize");
    url.searchParams.set("client_id", appId.trim());
    url.searchParams.set("response_type", "code");
    url.searchParams.set("redirect_uri", normalizeRedirect(redirectUri));
    url.searchParams.set("scope", FEISHU_SCOPES);
    url.searchParams.set("state", state);
    url.searchParams.set("prompt", "consent");
    return url.toString();
};

/** 用户可能粘贴完整回调地址，也可能只粘贴授权码。 */
export const extractFeishuOAuthCode = (input: unknown): string => {
    const text = typeof input === "string" ? input.trim() : "";
    if (!text) {
        return "";
    }
    if (/^https?:\/\//i.test(text)) {
        try {
            const url = new URL(text);
            return (url.searchParams.get("code") ?? "").trim();
        } catch {
            return "";
        }
    }
    if (/(?:^|[?&])code=/i.test(text)) {
        const match = /(?:^|[?&])code=([^&#\s]+)/i.exec(text);
        return match ? decodeURIComponent(match[1]) : "";
    }
    return text.replace(/^["'<]+|["'>]+$/g, "").trim();
};

export interface FeishuTokenSet {
    accessToken: string;
    refreshToken: string;
    accessTokenExpiresAt: number;
    refreshTokenExpiresAt: number;
}

export interface FeishuHttpResult {
    status: number;
    body: string;
}

export type FeishuTransport = (
    method: string,
    url: string,
    headers: Record<string, string>,
    body?: string,
) => Promise<FeishuHttpResult>;

export interface FeishuApiError {
    code?: number;
    msg: string;
    authRequired?: boolean;
}

const parseJson = (body: string): Record<string, unknown> | undefined => {
    try {
        const parsed = JSON.parse(body) as unknown;
        return parsed && typeof parsed === "object" && !Array.isArray(parsed)
            ? parsed as Record<string, unknown>
            : undefined;
    } catch {
        return undefined;
    }
};

const AUTH_ERROR_CODES = new Set([99991663, 99991668, 20005, 20014, 20026, 20037, 20064, 20073, 20074]);

/** 解析飞书返回体；同时兼容 v2 token 接口的顶层字段与 data 包裹。 */
export const feishuResponseError = (result: FeishuHttpResult): FeishuApiError | undefined => {
    const json = parseJson(result.body);
    const codeRaw = json?.code;
    const code = codeRaw === undefined || codeRaw === null ? undefined : Number(codeRaw);
    const message = String(json?.msg ?? json?.error_description ?? json?.error ?? "").trim();
    if (result.status < 200 || result.status >= 300) {
        return {
            ...(code !== undefined ? {code} : {}),
            msg: `HTTP ${result.status || "?"}${code !== undefined ? `（${code}）` : ""}${message ? `：${message}` : ""}`,
            ...(code !== undefined && AUTH_ERROR_CODES.has(code) ? {authRequired: true} : {}),
        };
    }
    if (code !== undefined && code !== 0) {
        return {
            code,
            msg: `飞书返回错误（${code}）${message ? `：${message}` : ""}`,
            ...(AUTH_ERROR_CODES.has(code) ? {authRequired: true} : {}),
        };
    }
    if (!json && result.body.trim()) {
        return {msg: "飞书返回了无法解析的内容"};
    }
    return undefined;
};

export const feishuJsonData = (result: FeishuHttpResult): Record<string, unknown> => {
    const json = parseJson(result.body);
    if (!json) {
        return {};
    }
    const data = json.data;
    return data && typeof data === "object" && !Array.isArray(data)
        ? data as Record<string, unknown>
        : json;
};

/** 解析授权码换取 token 或 refresh_token 刷新的响应。 */
export const parseFeishuTokenResponse = (result: FeishuHttpResult, now = Date.now()): FeishuTokenSet => {
    const error = feishuResponseError(result);
    if (error) {
        throw {msg: error.msg, ...(error.code !== undefined ? {code: error.code} : {}), ...(error.authRequired ? {authRequired: true} : {})};
    }
    const data = feishuJsonData(result);
    const accessToken = typeof data.access_token === "string" ? data.access_token.trim() : "";
    const refreshToken = typeof data.refresh_token === "string" ? data.refresh_token.trim() : "";
    const expiresIn = Number(data.expires_in);
    const refreshExpiresIn = Number(data.refresh_token_expires_in);
    if (!accessToken) {
        throw {msg: "飞书未返回 access_token，请检查应用权限与授权范围"};
    }
    return {
        accessToken,
        refreshToken,
        accessTokenExpiresAt: Number.isFinite(expiresIn) && expiresIn > 0 ? now + expiresIn * 1000 : 0,
        refreshTokenExpiresAt: Number.isFinite(refreshExpiresIn) && refreshExpiresIn > 0 ? now + refreshExpiresIn * 1000 : 0,
    };
};

export const feishuTokenRequest = (
    settings: Pick<FeishuSettings, "appId" | "appSecret" | "redirectUri">,
    code: string,
): {url: string; body: string} => ({
    url: "https://open.feishu.cn/open-apis/authen/v2/oauth/token",
    body: JSON.stringify({
        grant_type: "authorization_code",
        client_id: settings.appId,
        client_secret: settings.appSecret,
        code,
        redirect_uri: settings.redirectUri,
    }),
});

/** 应用身份获取 tenant_access_token：不依赖用户 OAuth，适合个人版 / 豆包账号。 */
export const feishuTenantTokenRequest = (settings: Pick<FeishuSettings, "appId" | "appSecret">): {url: string; body: string} => ({
    url: "https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal",
    body: JSON.stringify({
        app_id: settings.appId.trim(),
        app_secret: settings.appSecret.trim(),
    }),
});

export interface FeishuTenantToken {
    token: string;
    expiresAt: number;
}

export const parseFeishuTenantTokenResponse = (result: FeishuHttpResult, now = Date.now()): FeishuTenantToken => {
    const error = feishuResponseError(result);
    if (error) {
        throw {msg: error.msg, ...(error.code !== undefined ? {code: error.code} : {})};
    }
    const data = feishuJsonData(result);
    const token = typeof data.tenant_access_token === "string" ? data.tenant_access_token.trim() : "";
    const expire = Number(data.expire);
    if (!token) {
        throw {msg: "飞书未返回应用访问令牌，请检查 App ID / App Secret"};
    }
    return {
        token,
        // 提前 5 分钟过期，避免边界失效
        expiresAt: now + Math.max(0, (Number.isFinite(expire) && expire > 0 ? expire : 7200) - 300) * 1000,
    };
};

export const isValidFeishuOpenId = (value: unknown): boolean =>
    typeof value === "string" && /^ou_[A-Za-z0-9_-]{6,}$/.test(value.trim());

export const feishuRefreshRequest = (
    settings: Pick<FeishuSettings, "appId" | "appSecret" | "refreshToken">,
): {url: string; body: string} => ({
    url: "https://open.feishu.cn/open-apis/authen/v2/oauth/token",
    body: JSON.stringify({
        grant_type: "refresh_token",
        client_id: settings.appId,
        client_secret: settings.appSecret,
        refresh_token: settings.refreshToken,
    }),
});

/* ------------------------------------------------------------------ */
/* 同步计划（纯函数，方便测试与界面摘要）                                 */
/* ------------------------------------------------------------------ */

export interface FeishuPlanRow {
    id: string;
    storage?: "doc" | "standalone";
    hpath?: string;
    data: ThData;
}

export interface FeishuTaskPlan {
    key: string;
    summary: string;
    description: string;
    /** 毫秒时间戳 */
    dueMs: number;
    /** 提前提醒分钟数；undefined 表示不再设置提醒（例如已过期） */
    reminderMinutes?: number;
    signature: string;
}

export interface FeishuHabitEventPlan {
    key: string;
    summary: string;
    description: string;
    /** 毫秒时间戳 */
    startMs: number;
    endMs: number;
    timezone: string;
    recurrence: string;
    reminderMinutes: number;
    extraReminderMinutes?: number[];
    signature: string;
}

export interface FeishuSyncPlan {
    tasks: FeishuTaskPlan[];
    events: FeishuHabitEventPlan[];
}

export const feishuTimezone = (): string => {
    try {
        const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        return zone || "Asia/Shanghai";
    } catch {
        return "Asia/Shanghai";
    }
};

export const dateAtLocalTimeMs = (iso: ISODate, hhmm: string): number => {
    const [y, m, d] = iso.split("-").map(Number);
    const [hour, minute] = (normalizeTime(hhmm)).split(":").map(Number);
    return new Date(y, (m || 1) - 1, d || 1, hour, minute, 0, 0).getTime();
};

const priorityLabel = (priority: unknown): string => {
    switch (Number(priority)) {
        case 3:
            return "高";
        case 2:
            return "中";
        case 1:
            return "低";
        default:
            return "";
    }
};

const projectTitleOf = (data: ThData, projects: {id: string; title: string}[]): string => {
    if (!data.projectId) {
        return "";
    }
    return projects.find((item) => item.id === data.projectId)?.title ?? "";
};

const linkOf = (row: FeishuPlanRow): string =>
    row.storage === "standalone" ? "思源本地任务（仅保存在插件中）" : `siyuan://blocks/${row.id}`;

const taskDescription = (row: FeishuPlanRow, projects: {id: string; title: string}[]): string => {
    const data = row.data;
    const lines: string[] = [];
    if (data.due) {
        const remindTime = normalizeRemindTime(data.remindTime);
        lines.push(remindTime ? `截止：${data.due} ${remindTime}` : `截止日期：${data.due}`);
    }
    const priority = priorityLabel(data.priority);
    if (priority) {
        lines.push(`优先级：${priority}`);
    }
    const project = projectTitleOf(data, projects);
    if (project) {
        lines.push(`项目：${project}`);
    }
    if (Array.isArray(data.tags) && data.tags.length > 0) {
        lines.push(`标签：${data.tags.join(" / ")}`);
    }
    if (typeof data.estimate === "number" && data.estimate > 0) {
        lines.push(`预计：${data.estimate} 分钟`);
    }
    lines.push(`来源：思源「任务与习惯」`);
    lines.push(linkOf(row));
    return lines.join("\n");
};

const habitDescription = (row: FeishuPlanRow): string => {
    const data = row.data;
    const lines: string[] = [];
    if (typeof data.title === "string" && data.title.trim()) {
        lines.push(`习惯：${data.title.trim()}`);
    }
    if (Array.isArray(data.tags) && data.tags.length > 0) {
        lines.push(`标签：${data.tags.join(" / ")}`);
    }
    lines.push(`来源：思源「任务与习惯」`);
    lines.push(linkOf(row));
    return lines.join("\n");
};

/**
 * 由当前任务/习惯数据生成期望写入飞书的内容：
 * - 待办任务 → 飞书任务（带截止时间与提前提醒）
 * - 活跃习惯 → 飞书日程（每日重复，带提前提醒）
 */
export const buildFeishuSyncPlan = (
    rows: FeishuPlanRow[],
    settings: Pick<FeishuSettings, "includeTasks" | "includeOverdue" | "includeHabits" | "reminderTime" | "leadMinutes"> & {extraLeadMinutes?: number[]},
    today: ISODate,
    projects: {id: string; title: string}[] = [],
    now = Date.now(),
): FeishuSyncPlan => {
    const tasks: FeishuTaskPlan[] = [];
    const events: FeishuHabitEventPlan[] = [];
    const timezone = feishuTimezone();
    const lead = Math.max(0, Math.round(Number(settings.leadMinutes) || 0));
    const extraLeads = normalizeExtraLead(settings.extraLeadMinutes);
    const reminderTime = normalizeTime(settings.reminderTime);
    for (const row of rows) {
        const data = row.data;
        if (!data || !data.title || data.title.trim() === "") {
            continue;
        }
        if (data.kind === "task") {
            if (!data.due || !isTaskPending(data, today)) {
                continue;
            }
            const overdue = data.due < today;
            if (overdue && !settings.includeOverdue) {
                continue;
            }
            if (!overdue && !settings.includeTasks) {
                continue;
            }
            const taskRemindTime = normalizeRemindTime(data.remindTime) ?? reminderTime;
            const dueMs = dateAtLocalTimeMs(data.due, taskRemindTime);
            // 飞书任务 v2 每个任务最多只能设置 1 个提醒，任务只使用主提醒 leadMinutes；多级节点用于习惯日程
            const reminderAt = dueMs - lead * 60_000;
            const reminderMinutes = reminderAt > now + 15_000 ? lead : undefined;
            const description = taskDescription(row, projects);
            const summary = data.title.trim();
            const signature = JSON.stringify({
                summary,
                description,
                dueMs,
                reminderMinutes: reminderMinutes ?? null,
            });
            tasks.push({
                key: `task:${row.id}`,
                summary,
                description,
                dueMs,
                ...(reminderMinutes !== undefined ? {reminderMinutes} : {}),
                signature,
            });
            continue;
        }
        if (data.kind === "habit") {
            if (!settings.includeHabits || isHabitPaused(data, today)) {
                continue;
            }
            // 习惯用固定起始日 + 每日 RRULE，避免每次同步都因为“今天”变化而重建日程
            const anchor = data.created && /^\d{4}-\d{2}-\d{2}$/.test(data.created) ? data.created : today;
            let startMs = dateAtLocalTimeMs(anchor, reminderTime);
            if (startMs > now + 365 * 86_400_000) {
                startMs = dateAtLocalTimeMs(today, reminderTime);
            }
            const endMs = startMs + 15 * 60_000;
            const summary = `习惯：${data.title.trim()}`;
            const description = habitDescription(row);
            const extraReminderMinutes = extraLeads.filter((minutes) => minutes !== lead);
            const signature = JSON.stringify({
                summary,
                description,
                startMs,
                endMs,
                timezone,
                reminderMinutes: lead,
                ...(extraReminderMinutes.length > 0 ? {extraReminderMinutes} : {}),
                recurrence: "FREQ=DAILY;INTERVAL=1",
            });
            events.push({
                key: `habit:${row.id}`,
                summary,
                description,
                startMs,
                endMs,
                timezone,
                recurrence: "FREQ=DAILY;INTERVAL=1",
                reminderMinutes: lead,
                ...(extraReminderMinutes.length > 0 ? {extraReminderMinutes} : {}),
                signature,
            });
        }
    }
    tasks.sort((a, b) => a.dueMs - b.dueMs || a.summary.localeCompare(b.summary, "zh-Hans-CN"));
    events.sort((a, b) => a.summary.localeCompare(b.summary, "zh-Hans-CN"));
    return {tasks, events};
};

/** 构造飞书任务创建请求体；传入 openId 时把任务负责人设为该用户。 */
export const feishuTaskCreateBody = (plan: FeishuTaskPlan, clientToken: string, openId = ""): Record<string, unknown> => {
    const body: Record<string, unknown> = {
        summary: plan.summary,
        description: plan.description,
        due: {
            timestamp: String(Math.round(plan.dueMs)),
            is_all_day: false,
        },
        client_token: clientToken,
    };
    if (isValidFeishuOpenId(openId)) {
        body.members = [{type: "user", id: openId.trim(), role: "assignee"}];
    }
    if (plan.reminderMinutes !== undefined) {
        body.reminders = [{relative_fire_minute: plan.reminderMinutes}];
    }
    return body;
};

/** 构造添加日程参与人请求体：把接收用户加入日程，让飞书云端按日程提醒推送。 */
export const feishuEventAttendeesBody = (openId: string): Record<string, unknown> => ({
    attendees: [{type: "user", user_id: openId.trim()}],
    need_notification: true,
});

/** 构造飞书日程创建请求体（开始/结束时间为秒级时间戳）。 */
export const feishuEventCreateBody = (plan: FeishuHabitEventPlan): Record<string, unknown> => {
    const reminders = Array.from(new Set([plan.reminderMinutes, ...(plan.extraReminderMinutes ?? [])]))
        .sort((a, b) => b - a)
        .map((minutes) => ({minutes}));
    return {
        summary: plan.summary,
        description: plan.description,
        need_notification: true,
        start_time: {
            timestamp: String(Math.floor(plan.startMs / 1000)),
            timezone: plan.timezone,
        },
        end_time: {
            timestamp: String(Math.floor(plan.endMs / 1000)),
            timezone: plan.timezone,
        },
        reminders,
        recurrence: plan.recurrence,
        visibility: "default",
    };
};

export interface FeishuRemoteTaskSnapshot {
    summary: string;
    /** 毫秒时间戳；0 表示飞书端未设置截止时间 */
    dueMs: number;
    isAllDay: boolean;
    /** 毫秒时间戳；0 表示未完成 */
    completedAt: number;
}

export interface FeishuTaskSyncEntry {
    guid: string;
    signature: string;
    /** 最近一次已知的飞书端任务状态，用于三方对比判断哪一端发生了变化 */
    remote?: FeishuRemoteTaskSnapshot;
}

export interface FeishuSyncState {
    calendarId?: string;
    tasks: Record<string, FeishuTaskSyncEntry>;
    events: Record<string, {eventId: string; calendarId: string; signature: string}>;
    lastSyncAt?: number;
    lastError?: string;
}

export const emptyFeishuSyncState = (): FeishuSyncState => ({tasks: {}, events: {}});

const normalizeRemoteTaskSnapshot = (input: unknown): FeishuRemoteTaskSnapshot | undefined => {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        return undefined;
    }
    const raw = input as Record<string, unknown>;
    const summary = typeof raw.summary === "string" ? raw.summary.slice(0, 500) : "";
    const dueMs = Number(raw.dueMs);
    const completedAt = Number(raw.completedAt);
    return {
        summary,
        dueMs: Number.isFinite(dueMs) && dueMs > 0 ? Math.round(dueMs) : 0,
        isAllDay: raw.isAllDay === true,
        completedAt: Number.isFinite(completedAt) && completedAt > 0 ? Math.round(completedAt) : 0,
    };
};

export const normalizeFeishuSyncState = (input: unknown): FeishuSyncState => {
    const raw = input && typeof input === "object" && !Array.isArray(input)
        ? input as Record<string, unknown>
        : {};
    const tasks: FeishuSyncState["tasks"] = {};
    if (raw.tasks && typeof raw.tasks === "object" && !Array.isArray(raw.tasks)) {
        for (const [key, value] of Object.entries(raw.tasks as Record<string, unknown>)) {
            if (!value || typeof value !== "object") {
                continue;
            }
            const item = value as Record<string, unknown>;
            if (typeof item.guid === "string" && item.guid) {
                const remote = normalizeRemoteTaskSnapshot(item.remote);
                tasks[key] = {
                    guid: item.guid,
                    signature: typeof item.signature === "string" ? item.signature : "",
                    ...(remote ? {remote} : {}),
                };
            }
        }
    }
    const events: FeishuSyncState["events"] = {};
    if (raw.events && typeof raw.events === "object" && !Array.isArray(raw.events)) {
        for (const [key, value] of Object.entries(raw.events as Record<string, unknown>)) {
            if (!value || typeof value !== "object") {
                continue;
            }
            const item = value as Record<string, unknown>;
            if (typeof item.eventId === "string" && item.eventId && typeof item.calendarId === "string" && item.calendarId) {
                events[key] = {
                    eventId: item.eventId,
                    calendarId: item.calendarId,
                    signature: typeof item.signature === "string" ? item.signature : "",
                };
            }
        }
    }
    return {
        ...(typeof raw.calendarId === "string" && raw.calendarId ? {calendarId: raw.calendarId} : {}),
        tasks,
        events,
        ...(Number.isFinite(Number(raw.lastSyncAt)) && Number(raw.lastSyncAt) > 0 ? {lastSyncAt: Math.round(Number(raw.lastSyncAt))} : {}),
        ...(typeof raw.lastError === "string" && raw.lastError ? {lastError: raw.lastError.slice(0, 500)} : {}),
    };
};

const pad2 = (value: number): string => String(value).padStart(2, "0");

export const localDateFromMs = (ms: number): ISODate => {
    const date = new Date(ms);
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
};

/** 解析飞书任务 v2 详情中的任务对象 */
export const parseFeishuRemoteTask = (input: unknown): FeishuRemoteTaskSnapshot => {
    const raw = input && typeof input === "object" && !Array.isArray(input)
        ? input as Record<string, unknown>
        : {};
    const summary = typeof raw.summary === "string" ? raw.summary.trim() : "";
    const due = raw.due && typeof raw.due === "object" && !Array.isArray(raw.due)
        ? raw.due as Record<string, unknown>
        : {};
    const dueTimestamp = Number(due.timestamp);
    const completed = Number(raw.completed_at);
    return {
        summary,
        dueMs: Number.isFinite(dueTimestamp) && dueTimestamp > 0 ? Math.round(dueTimestamp) : 0,
        isAllDay: due.is_all_day === true,
        completedAt: Number.isFinite(completed) && completed > 0 ? Math.round(completed) : 0,
    };
};

/** 判断飞书端任务自上次同步后是否有变化（完成状态 / 标题 / 截止时间） */
export const feishuRemoteTasksDiffer = (previous: FeishuRemoteTaskSnapshot, next: FeishuRemoteTaskSnapshot): boolean =>
    previous.summary !== next.summary
    || previous.completedAt > 0 !== next.completedAt > 0
    || previous.isAllDay !== next.isAllDay
    || Math.abs(previous.dueMs - next.dueMs) > 60_000;

/** 把飞书任务的截止时间转换成本地日期 / 提醒时间 */
export const feishuDueToLocal = (
    remote: Pick<FeishuRemoteTaskSnapshot, "dueMs" | "isAllDay">,
): {due?: ISODate; remindTime?: string} => {
    if (!Number.isFinite(remote.dueMs) || remote.dueMs <= 0) {
        return {};
    }
    const date = new Date(remote.dueMs);
    if (Number.isNaN(date.getTime())) {
        return {};
    }
    const due = remote.isAllDay
        ? `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`
        : localDateFromMs(remote.dueMs);
    if (!isValidISO(due)) {
        return {};
    }
    if (remote.isAllDay) {
        return {due};
    }
    return {due, remindTime: normalizeRemindTime(`${pad2(date.getHours())}:${pad2(date.getMinutes())}`)};
};

/** 把飞书端未完成任务的标题 / 截止时间 / 提醒时间应用到本地任务（不处理完成状态） */
export const applyFeishuRemoteTaskToLocal = (
    data: ThData,
    remote: FeishuRemoteTaskSnapshot,
    today: ISODate,
): {data: ThData; changed: boolean} => {
    if (data.kind !== "task") {
        return {data, changed: false};
    }
    const next: ThData = {...data};
    let changed = false;
    const summary = remote.summary.trim();
    if (summary && summary !== data.title) {
        next.title = summary;
        changed = true;
    }
    const {due, remindTime} = feishuDueToLocal(remote);
    if (due) {
        if (next.due !== due) {
            next.due = due;
            changed = true;
        }
        const normalizedRemind = remindTime ? normalizeRemindTime(remindTime) : undefined;
        if (normalizedRemind && next.remindTime !== normalizedRemind) {
            next.remindTime = normalizedRemind;
            changed = true;
        }
    } else if (next.due || next.remindTime) {
        delete next.due;
        delete next.remindTime;
        changed = true;
    }
    if (!changed) {
        return {data, changed: false};
    }
    return {data: normalizeData(next, "task", today), changed: true};
};

/** 把飞书端已完成状态应用到本地任务（一次性任务完成；重复任务记入完成日并推进下一次） */
export const applyFeishuRemoteCompletion = (
    data: ThData,
    today: ISODate,
    completedAtMs: number,
): ThData => {
    if (data.kind !== "task") {
        return data;
    }
    const completedDay = Number.isFinite(completedAtMs) && completedAtMs > 0
        ? localDateFromMs(completedAtMs)
        : today;
    if (data.repeat) {
        if ((data.history ?? []).includes(completedDay)) {
            return data;
        }
        return toggleCheck(data, completedDay);
    }
    if (data.status === "done" || data.status === "cancelled") {
        return data;
    }
    return setTaskStatus(data, "done", completedDay);
};

/** 飞书任务内容更新请求体（保留任务 GUID 和已有提醒） */
export const feishuTaskUpdateBody = (item: Pick<FeishuTaskPlan, "summary" | "description" | "dueMs">) => ({
    task: {
        summary: item.summary,
        description: item.description,
        due: {timestamp: String(Math.round(item.dueMs)), is_all_day: false},
    },
    update_fields: ["summary", "description", "due"],
});

/** 飞书任务完成 / 恢复未完成请求体 */
export const feishuTaskCompleteBody = (completedAtMs: number, completed: boolean) => ({
    task: {completed_at: completed ? String(Math.max(1, Math.round(completedAtMs))) : "0"},
    update_fields: ["completed_at"],
});

/** 从已推送签名中读取提醒分钟数（兼容旧状态） */
export const feishuSignatureReminder = (signature: string): number | null => {
    try {
        const parsed = JSON.parse(signature) as Record<string, unknown>;
        const value = Number(parsed?.reminderMinutes);
        return Number.isFinite(value) && value > 0 ? value : null;
    } catch {
        return null;
    }
};

/** 本地一次性任务完成时用于写回飞书完成时间的毫秒时间戳 */
export const feishuLocalDoneTimestamp = (doneAt: string | undefined, nowMs: number): number => {
    if (doneAt && isValidISO(doneAt)) {
        const [y, m, d] = doneAt.split("-").map(Number);
        return new Date(y, m - 1, d, 12, 0, 0).getTime();
    }
    return nowMs;
};