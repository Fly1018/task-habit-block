import {isValidISO, type ISODate} from "./date";
import {
    normalizeCloudBucket,
    normalizeCloudEndpoint,
    normalizeCloudPrefix,
    normalizeCloudPublicBase,
    normalizeCloudRegion,
    type CloudCredential,
    type IcsCloudProvider,
    type IcsStorageProvider,
} from "./cloud";
import {DEFAULT_BOT_SETTINGS, normalizeBotSettings, type BotSettings} from "./bot";
import {DEFAULT_FEISHU_SETTINGS, normalizeFeishuSettings, type FeishuSettings} from "./feishu";
import {normalizeDependencyIds, normalizeQuantity, normalizeRemindTime, normalizeSubtasks, type ThKind, type ThPriority, type ThQuantity, type ThRepeat, type ThSubtask} from "./model";
import {DEFAULT_POMODORO_SETTINGS, normalizePomodoroSettings, type PomodoroSettings} from "./pomodoro";
import {normalizeProjects, type ThProject} from "./projects";
import {
    DEFAULT_QUIET_HOURS_END,
    DEFAULT_QUIET_HOURS_START,
    normalizeReminderClock,
    normalizeReminderLeadDays,
    normalizeReminderTime,
} from "./reminder";
import {normalizeReportConfig, type ReportConfig} from "./report";
import {
    DEFAULT_TASK_DENSITY,
    DEFAULT_TASK_GROUP_MODE,
    defaultSortDir,
    isTaskSortCriterionKey,
    isTaskSortDir,
    normalizeEnabledTaskViews,
    normalizeTaskDensity,
    normalizeTaskGroupMode,
    normalizeTaskSorts,
    TASK_VIEW_MODES,
    type TaskDensity,
    type TaskGroupMode,
    type TaskSortCriterion,
    type TaskViewMode,
} from "./taskViews";

export type SavedFilterStatus = "open" | "all" | "done" | "cancelled";
export type SavedFilterDue = "all" | "today" | "overdue" | "week" | "custom";

export interface SavedFilter {
    id: string;
    name: string;
    status: SavedFilterStatus;
    due: SavedFilterDue;
    query: string;
    /** due = "custom" 时的自定义日期范围 */
    customFrom?: string;
    customTo?: string;
}

export interface AiSettings {
    url: string;
    apiKey: string;
    model: string;
}

export interface IcsSettings {
    /** 把待办任务（截止提醒）写入日历 */
    includeTasks: boolean;
    /** 把习惯（打卡提醒）写入日历 */
    includeHabits: boolean;
    /** 每天提醒时间 HH:MM */
    reminderTime: string;
    /** 提前提醒分钟数，0 表示准点 */
    leadMinutes: number;
    /** 习惯提醒向后生成多少天 */
    habitHorizonDays: number;
    /** 订阅文件名中的随机 token，留空由插件首次加载时生成 */
    token: string;
    /** 是否按固定间隔定时强制重传订阅（v0.28） */
    autoUploadEnabled: boolean;
    /** 定时自动上传间隔（分钟），默认 60，可选值见 ICS_AUTO_UPLOAD_INTERVAL_OPTIONS */
    autoUploadIntervalMinutes: number;
    /** 订阅文件托管方式：思源内置 S3（推荐）/ 自定义云存储 */
    cloud: IcsCloudSettings;
}

export interface IcsCloudSettings {
    /** 托管模式：builtin = 复用思源工作空间 S3 同步配置；custom = 自定义云存储 */
    provider: IcsStorageProvider;
    /** 自定义云存储所选服务：阿里云 OSS / 腾讯云 COS / S3 兼容协议 */
    customService: IcsCloudProvider;
    aliyun: CloudCredential;
    tencent: CloudCredential;
    /** S3 兼容自定义存储（含 Endpoint） */
    s3: CloudCredential;
    /** 对象键前缀（实际对象键为 <prefix>/task-habit-<token>.ics） */
    prefix: string;
    /** 自定义访问域名/CDN（映射到存储桶根目录）；留空使用对象存储默认域名 */
    publicBaseUrl: string;
    /** 上传时设置公共读（OSS / COS / S3 对应 ACL） */
    publicRead: boolean;
}

export interface BackupSettings {
    /** 每天首次打开思源时自动保存一份本地备份 */
    autoEnabled: boolean;
}

export const DEFAULT_BACKUP_SETTINGS: BackupSettings = {
    autoEnabled: true,
};

export interface PluginSettings {
    /** 设置结构版本（v0.24 起用于一次性迁移，例如把新增的周视图加入旧设置的启用视图）。 */
    schemaVersion?: number;
    reminderEnabled: boolean;
    /** 桌面提醒每天触发时间（HH:MM，v0.23） */
    reminderTime: string;
    /** 桌面提醒按截止日期提前几天（0–7，v0.23） */
    reminderLeadDays: number;
    /** 桌面提醒免打扰时段开关 */
    quietHoursEnabled: boolean;
    /** 免打扰开始时间（HH:mm，支持跨午夜） */
    quietHoursStart: string;
    /** 免打扰结束时间（HH:mm） */
    quietHoursEnd: string;
    /** 手动挑选的「今日重点」任务，只在 focusDate 当天有效 */
    focusDate?: ISODate;
    focusIds: string[];
    savedFilters: SavedFilter[];
    reports: ReportConfig[];
    /** 项目列表（v0.13 项目管理）；任务通过 projectId 关联 */
    projects: ThProject[];
    ai: AiSettings;
    /** v0.29：旧飞书自定义机器人 Webhook 配置（v0.30 起不再展示/定时发送，仅保留兼容） */
    bot: BotSettings;
    /** v0.30：飞书开放平台自建应用（任务写入飞书任务，习惯写入飞书日程） */
    feishu: FeishuSettings;
    /** 本地自动备份与导入导出 */
    backup: BackupSettings;
    /** v0.26–v0.28 的 ICS 手机日历订阅配置；v0.29 起不再展示与上传，仅保留旧数据兼容 */
    ics: IcsSettings;
    /** 番茄钟专注偏好设置（v0.8） */
    pomodoro: PomodoroSettings;
    /** 在总览面板与文档内任务视图块中启用的视图（v0.17，至少一个） */
    enabledTaskViews: TaskViewMode[];
    /** 所有任务视图共用的展示偏好（v0.19 分类 / v0.20 多选排序链） */
    taskGroupMode: TaskGroupMode;
    /** 有序排序链：空数组表示默认智能排序；每项按顺序比较并带独立升 / 降序 */
    taskSorts: TaskSortCriterion[];
    /** 任务列表 / 卡片显示密度（v0.21）：紧凑 / 标准 / 宽松，只影响展示 */
    taskDensity: TaskDensity;
    /** v0.31：快速新增的默认落点：自动收件箱 / 每日日记 / 指定文档 */
    quickAddDocMode: QuickAddDocMode;
    /** v0.33：快速新增是否写入文档；默认 false，仅保存到插件数据 */
    quickAddWriteToDocument: boolean;
    /** 指定文档模式下记住的文档 ID */
    quickAddDocId?: string;
}

export type QuickAddDocMode = "inbox" | "daily" | "doc";

export interface DocOption {
    id: string;
    title: string;
    hpath: string;
    box: string;
}

export interface AiMessage {
    role: "system" | "user" | "assistant";
    content: string;
}

export interface QuickAddInput {
    kind: ThKind;
    title: string;
    /** 为 false 时不写入任何文档，只保存到插件私有任务数据（v0.25） */
    writeToDocument?: boolean;
    /** 写入文档时的落点模式；不传时按 docId / 已保存设置推断 */
    targetMode?: QuickAddDocMode;
    /** 指定文档模式下的目标文档 ID */
    docId?: string;
    due?: string;
    /** 任务单独提醒时间（HH:mm）；未填时沿用飞书提醒里的每天提醒时间 */
    remindTime?: string;
    priority?: ThPriority;
    estimate?: number;
    tags?: string[];
    repeat?: ThRepeat | null;
    quantity?: ThQuantity;
    /** 仅在新建任务时生效：直接归入某个项目 */
    projectId?: string;
    /** 新建任务时同时创建的子任务 */
    subtasks?: ThSubtask[];
    /** 任务开始日期（甘特图排期） */
    start?: string;
    /** 新建任务时直接设置的前置任务 ID */
    dependsOn?: string[];
}

export const DEFAULT_AI_SETTINGS: AiSettings = {
    url: "https://api.openai.com/v1/chat/completions",
    apiKey: "",
    model: "gpt-4o-mini",
};

const EMPTY_CLOUD_CREDENTIAL: CloudCredential = {
    accessKeyId: "",
    secretKey: "",
    bucket: "",
    region: "",
};

/** 定时自动上传间隔预设（分钟）；设置允许 1–10080 的整数，界面对非预设值会追加自定义选项。 */
export const ICS_AUTO_UPLOAD_INTERVAL_OPTIONS = [15, 30, 60, 180, 360, 720, 1440];

export const DEFAULT_ICS_SETTINGS: IcsSettings = {
    includeTasks: true,
    includeHabits: true,
    reminderTime: "09:00",
    leadMinutes: 15,
    habitHorizonDays: 14,
    token: "",
    autoUploadEnabled: true,
    autoUploadIntervalMinutes: 60,
    cloud: {
        provider: "builtin",
        customService: "aliyun",
        aliyun: {...EMPTY_CLOUD_CREDENTIAL},
        tencent: {...EMPTY_CLOUD_CREDENTIAL},
        s3: {...EMPTY_CLOUD_CREDENTIAL, endpoint: ""},
        prefix: "ics",
        publicBaseUrl: "",
        publicRead: true,
    },
};

const normalizeCloudCredential = (provider: IcsCloudProvider, input: unknown): CloudCredential => {
    const raw = input && typeof input === "object" && !Array.isArray(input)
        ? input as Record<string, unknown>
        : {};
    const credential: CloudCredential = {
        accessKeyId: typeof raw.accessKeyId === "string" ? raw.accessKeyId.trim().slice(0, 200) : "",
        secretKey: typeof raw.secretKey === "string" ? raw.secretKey.trim().slice(0, 300) : "",
        bucket: typeof raw.bucket === "string" ? normalizeCloudBucket(provider, raw.bucket).slice(0, 100) : "",
        region: typeof raw.region === "string" ? normalizeCloudRegion(provider, raw.region).slice(0, 60) : "",
    };
    if (provider === "s3") {
        credential.endpoint = typeof raw.endpoint === "string" ? normalizeCloudEndpoint(raw.endpoint) : "";
    }
    return credential;
};

const normalizeCloudSettings = (input: unknown): IcsCloudSettings => {
    const raw = input && typeof input === "object" && !Array.isArray(input)
        ? input as Record<string, unknown>
        : {};
    const providerRaw = typeof raw.provider === "string" ? raw.provider.trim().toLowerCase() : "";
    // v0.27 迁移：旧值 aliyun / tencent 归入「自定义云存储」；旧本机路径迁移为思源内置 S3
    let provider: IcsStorageProvider = DEFAULT_ICS_SETTINGS.cloud.provider;
    let customService: IcsCloudProvider = DEFAULT_ICS_SETTINGS.cloud.customService;
    if (providerRaw === "builtin" || providerRaw === "local") {
        provider = "builtin";
    } else if (providerRaw === "custom") {
        provider = "custom";
    } else if (providerRaw === "aliyun" || providerRaw === "tencent") {
        provider = "custom";
        customService = providerRaw;
    }
    if (provider === "custom") {
        const serviceRaw = typeof raw.customService === "string" ? raw.customService.trim().toLowerCase() : "";
        if (serviceRaw === "aliyun" || serviceRaw === "tencent" || serviceRaw === "s3") {
            customService = serviceRaw;
        } else if (providerRaw === "aliyun" || providerRaw === "tencent") {
            customService = providerRaw;
        }
    }
    return {
        provider,
        customService,
        aliyun: normalizeCloudCredential("aliyun", raw.aliyun),
        tencent: normalizeCloudCredential("tencent", raw.tencent),
        s3: normalizeCloudCredential("s3", raw.s3),
        prefix: normalizeCloudPrefix(typeof raw.prefix === "string" ? raw.prefix : ""),
        publicBaseUrl: normalizeCloudPublicBase(typeof raw.publicBaseUrl === "string" ? raw.publicBaseUrl : ""),
        publicRead: raw.publicRead !== false,
    };
};

const normalizeIcsSettings = (input: unknown): IcsSettings => {
    const raw = input && typeof input === "object" && !Array.isArray(input)
        ? input as Record<string, unknown>
        : {};
    const reminderTime = typeof raw.reminderTime === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.reminderTime.trim())
        ? raw.reminderTime.trim()
        : DEFAULT_ICS_SETTINGS.reminderTime;
    const lead = Number(raw.leadMinutes);
    const horizon = Number(raw.habitHorizonDays);
    const token = typeof raw.token === "string" && /^[a-z0-9]{6,32}$/.test(raw.token.trim())
        ? raw.token.trim()
        : "";
    const autoInterval = Number(raw.autoUploadIntervalMinutes);
    const autoUploadIntervalMinutes = Number.isFinite(autoInterval)
        ? Math.max(1, Math.min(10080, Math.round(autoInterval)))
        : DEFAULT_ICS_SETTINGS.autoUploadIntervalMinutes;
    return {
        includeTasks: raw.includeTasks !== false,
        includeHabits: raw.includeHabits !== false,
        reminderTime,
        leadMinutes: Number.isFinite(lead) ? Math.max(0, Math.min(24 * 60, Math.round(lead))) : DEFAULT_ICS_SETTINGS.leadMinutes,
        habitHorizonDays: Number.isFinite(horizon) ? Math.max(1, Math.min(60, Math.round(horizon))) : DEFAULT_ICS_SETTINGS.habitHorizonDays,
        token,
        autoUploadEnabled: raw.autoUploadEnabled !== false,
        autoUploadIntervalMinutes,
        cloud: normalizeCloudSettings(raw.cloud),
    };
};

const FILTER_STATUSES: SavedFilterStatus[] = ["open", "all", "done", "cancelled"];
const FILTER_DUES: SavedFilterDue[] = ["all", "today", "overdue", "week", "custom"];

export const SETTINGS_SCHEMA_VERSION = 27;

export const defaultSettings = (): PluginSettings => ({
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    reminderEnabled: true,
    reminderTime: "09:00",
    reminderLeadDays: 0,
    quietHoursEnabled: false,
    quietHoursStart: DEFAULT_QUIET_HOURS_START,
    quietHoursEnd: DEFAULT_QUIET_HOURS_END,
    focusIds: [],
    savedFilters: [],
    reports: [],
    projects: [],
    ai: {...DEFAULT_AI_SETTINGS},
    bot: {...DEFAULT_BOT_SETTINGS},
    feishu: {...DEFAULT_FEISHU_SETTINGS},
    backup: {...DEFAULT_BACKUP_SETTINGS},
    ics: {
        ...DEFAULT_ICS_SETTINGS,
        cloud: {
            ...DEFAULT_ICS_SETTINGS.cloud,
            aliyun: {...DEFAULT_ICS_SETTINGS.cloud.aliyun},
            tencent: {...DEFAULT_ICS_SETTINGS.cloud.tencent},
            s3: {...DEFAULT_ICS_SETTINGS.cloud.s3},
        },
    },
    pomodoro: {...DEFAULT_POMODORO_SETTINGS},
    enabledTaskViews: [...TASK_VIEW_MODES],
    taskGroupMode: DEFAULT_TASK_GROUP_MODE,
    taskSorts: [],
    taskDensity: DEFAULT_TASK_DENSITY,
    quickAddDocMode: "inbox",
    quickAddWriteToDocument: false,
});

const normalizeSavedFilters = (input: unknown): SavedFilter[] => {
    if (!Array.isArray(input)) {
        return [];
    }
    const result: SavedFilter[] = [];
    const seen = new Set<string>();
    for (const item of input) {
        if (!item || typeof item !== "object") {
            continue;
        }
        const raw = item as Record<string, unknown>;
        const name = typeof raw.name === "string" ? raw.name.trim().slice(0, 40) : "";
        if (!name) {
            continue;
        }
        const id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : `flt_${Date.now().toString(36)}${result.length}`;
        if (seen.has(id)) {
            continue;
        }
        seen.add(id);
        const due = FILTER_DUES.includes(raw.due as SavedFilterDue) ? raw.due as SavedFilterDue : "all";
        const filter: SavedFilter = {
            id,
            name,
            status: FILTER_STATUSES.includes(raw.status as SavedFilterStatus) ? raw.status as SavedFilterStatus : "open",
            due,
            query: typeof raw.query === "string" ? raw.query.slice(0, 80) : "",
        };
        if (due === "custom") {
            if (isValidISO(raw.customFrom)) {
                filter.customFrom = raw.customFrom;
            }
            if (isValidISO(raw.customTo)) {
                filter.customTo = raw.customTo;
            }
        }
        result.push(filter);
    }
    return result.slice(0, 20);
};

export const normalizeSettings = (input: unknown): PluginSettings => {
    const base = defaultSettings();
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        return base;
    }
    const raw = input as Record<string, unknown>;
    const aiRaw = raw.ai && typeof raw.ai === "object" && !Array.isArray(raw.ai)
        ? raw.ai as Record<string, unknown>
        : {};
    const reports: ReportConfig[] = [];
    if (Array.isArray(raw.reports)) {
        for (const item of raw.reports) {
            const report = normalizeReportConfig(item);
            if (report) {
                reports.push(report);
            }
        }
    }
    const focusIds = Array.isArray(raw.focusIds)
        ? Array.from(new Set(raw.focusIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0))).slice(0, 3)
        : [];
    // v0.19 旧设置迁移：没有 taskSorts 时把单个 taskSortKey / taskSortDir 转成单条件排序链
    const legacySorts = !Array.isArray(raw.taskSorts) && isTaskSortCriterionKey(raw.taskSortKey)
        ? [{
            key: raw.taskSortKey,
            dir: isTaskSortDir(raw.taskSortDir) ? raw.taskSortDir : defaultSortDir(raw.taskSortKey),
        }]
        : [];
    // v0.24 迁移：旧设置里未出现过的周视图一次性加入启用集合；迁移完成后再由用户通过「管理视图」自由开关
    let enabledViews = normalizeEnabledTaskViews(raw.enabledTaskViews);
    if (Array.isArray(raw.enabledTaskViews) && Number(raw.schemaVersion ?? 0) < 24 && !enabledViews.includes("week")) {
        enabledViews = normalizeEnabledTaskViews([...enabledViews, "week"]);
    }
    // v0.46 迁移：旧设置里未出现过的甘特图一次性加入启用集合；之后由「管理视图」自由开关
    if (Array.isArray(raw.enabledTaskViews) && Number(raw.schemaVersion ?? 0) < 27 && !enabledViews.includes("gantt")) {
        enabledViews = normalizeEnabledTaskViews([...enabledViews, "gantt"]);
    }
    const hasLegacyIcs = Boolean(raw.ics && typeof raw.ics === "object" && !Array.isArray(raw.ics));
    const legacyIcs = normalizeIcsSettings(raw.ics);
    return {
        schemaVersion: SETTINGS_SCHEMA_VERSION,
        reminderEnabled: raw.reminderEnabled !== false,
        reminderTime: normalizeReminderTime(raw.reminderTime),
        reminderLeadDays: normalizeReminderLeadDays(raw.reminderLeadDays),
        quietHoursEnabled: raw.quietHoursEnabled === true,
        quietHoursStart: normalizeReminderClock(raw.quietHoursStart, DEFAULT_QUIET_HOURS_START),
        quietHoursEnd: normalizeReminderClock(raw.quietHoursEnd, DEFAULT_QUIET_HOURS_END),
        ...(typeof raw.focusDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.focusDate) ? {focusDate: raw.focusDate} : {}),
        focusIds,
        savedFilters: normalizeSavedFilters(raw.savedFilters),
        reports: reports.slice(0, 30),
        projects: normalizeProjects(raw.projects),
        ai: {
            url: typeof aiRaw.url === "string" && aiRaw.url.trim() ? aiRaw.url.trim() : base.ai.url,
            apiKey: typeof aiRaw.apiKey === "string" ? aiRaw.apiKey.trim() : "",
            model: typeof aiRaw.model === "string" && aiRaw.model.trim() ? aiRaw.model.trim() : base.ai.model,
        },
        bot: raw.bot && typeof raw.bot === "object" && !Array.isArray(raw.bot)
            ? normalizeBotSettings(raw.bot)
            : normalizeBotSettings(undefined, hasLegacyIcs ? legacyIcs : undefined),
        feishu: normalizeFeishuSettings(raw.feishu),
        backup: raw.backup && typeof raw.backup === "object" && !Array.isArray(raw.backup)
            ? {autoEnabled: (raw.backup as {autoEnabled?: unknown}).autoEnabled !== false}
            : {...DEFAULT_BACKUP_SETTINGS},
        ics: legacyIcs,
        pomodoro: normalizePomodoroSettings(raw.pomodoro),
        enabledTaskViews: enabledViews,
        taskGroupMode: normalizeTaskGroupMode(raw.taskGroupMode),
        taskSorts: normalizeTaskSorts(Array.isArray(raw.taskSorts) ? raw.taskSorts : legacySorts),
        taskDensity: normalizeTaskDensity(raw.taskDensity),
        quickAddDocMode: raw.quickAddDocMode === "daily" || raw.quickAddDocMode === "doc" ? raw.quickAddDocMode : "inbox",
        quickAddWriteToDocument: raw.quickAddWriteToDocument === true,
        ...(typeof raw.quickAddDocId === "string" && raw.quickAddDocId.trim() ? {quickAddDocId: raw.quickAddDocId.trim()} : {}),
    };
};

export const normalizeQuickAddInput = (input: QuickAddInput): QuickAddInput | undefined => {
    const title = input.title.trim().slice(0, 200);
    if (!title) {
        return undefined;
    }
    const result: QuickAddInput = {kind: input.kind === "habit" ? "habit" : "task", title};
    if (input.targetMode === "inbox" || input.targetMode === "daily" || input.targetMode === "doc") {
        result.targetMode = input.targetMode;
    }
    if (input.writeToDocument === false) {
        result.writeToDocument = false;
    } else if (input.docId) {
        result.docId = input.docId;
    }
    const tags = Array.isArray(input.tags) ? input.tags.filter((tag) => typeof tag === "string" && tag.trim()) : [];
    if (tags.length > 0) {
        result.tags = tags;
    }
    if (result.kind === "task") {
        if (input.due && isValidISO(input.due)) {
            result.due = input.due;
        }
        if (input.start && isValidISO(input.start)) {
            result.start = input.start;
        }
        const remindTime = normalizeRemindTime(input.remindTime);
        if (result.due && remindTime) {
            result.remindTime = remindTime;
        }
        if (typeof input.projectId === "string" && input.projectId.trim()) {
            result.projectId = input.projectId.trim().slice(0, 80);
        }
        const priority = Number(input.priority);
        if (priority >= 1 && priority <= 3) {
            result.priority = Math.round(priority) as ThPriority;
        }
        const estimate = Number(input.estimate);
        if (Number.isFinite(estimate) && estimate > 0) {
            result.estimate = Math.min(1440, Math.max(1, Math.round(estimate)));
        }
        if (input.repeat) {
            result.repeat = input.repeat;
        }
        const subtasks = normalizeSubtasks(input.subtasks);
        if (subtasks.length > 0) {
            result.subtasks = subtasks;
        }
        const dependsOn = normalizeDependencyIds(input.dependsOn);
        if (dependsOn.length > 0) {
            result.dependsOn = dependsOn;
        }
    } else {
        result.repeat = input.repeat ?? {freq: "daily", interval: 1};
        const quantity = normalizeQuantity(input.quantity);
        if (quantity) {
            result.quantity = quantity;
        }
    }
    return result;
};

export type {QuickAddInput as QuickAddPayload};
export type {ISODate};