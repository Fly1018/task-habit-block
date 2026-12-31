import {
    appendLog,
    applyPatch,
    autoCompleteParent,
    backfillHabit,
    bumpHabitValue,
    isBackfillableHabitDate,
    isChecked,
    isHabitPaused,
    isSkippedOn,
    isTaskCancelled,
    isTaskFinished,
    isTaskOverdue,
    isTaskPending,
    logHabitValue,
    pauseHabit,
    postponeTask,
    resumeHabit,
    setTaskStatus,
    skipCurrent,
    subtaskProgress,
    taskStatus,
    toggleCheck,
    toggleSkipToday,
    type DataPatch,
    type PostponeChoice,
} from "./actions";
import {isValidISO, todayISO, type ISODate} from "./date";
import {removeDependencyReferences, validateTaskDependencies, type DependencyRejectReason} from "./dependencies";
import {isInboxTask} from "./inbox";
import {
    anchorOf,
    currentStreak,
} from "./stats";
import {
    createData,
    isQuantityHabit,
    isTaskStatus,
    normalizeData,
    normalizeRemindTime,
    normalizeTags,
    SUBTASK_NOTES_MAX,
    type ThData,
    type ThFreq,
    type ThKind,
    type ThPriority,
    type ThQuantity,
    type ThRepeat,
    type ThSubtask,
    type ThTaskStatus,
} from "./model";
import {isScheduledOn} from "./recurrence";

/**
 * 开放接口（v0.7）：同一套执行器同时服务
 * - 思源内置智能体 / 思源 MCP `/mcp` 的 Agent capability
 * - 内核插件 JSON-RPC `/api/plugin/rpc/task-habit-block`
 * - 私有 HTTP `/plugin/private/task-habit-block/api/*`
 */

export type OpenAction =
    | "overview"
    | "list"
    | "get"
    | "create"
    | "update"
    | "complete"
    | "uncomplete"
    | "checkin"
    | "uncheckin"
    | "set_status"
    | "postpone"
    | "skip"
    | "unskip"
    | "pause"
    | "resume"
    | "set_value"
    | "bump_value"
    | "backfill"
    | "delete";

export interface OpenActionMeta {
    name: OpenAction;
    group: "read" | "write" | "danger";
}

export const OPEN_ACTIONS: OpenActionMeta[] = [
    {name: "overview", group: "read"},
    {name: "list", group: "read"},
    {name: "get", group: "read"},
    {name: "create", group: "write"},
    {name: "update", group: "write"},
    {name: "complete", group: "write"},
    {name: "uncomplete", group: "write"},
    {name: "checkin", group: "write"},
    {name: "uncheckin", group: "write"},
    {name: "set_status", group: "write"},
    {name: "postpone", group: "write"},
    {name: "skip", group: "write"},
    {name: "unskip", group: "write"},
    {name: "pause", group: "write"},
    {name: "resume", group: "write"},
    {name: "set_value", group: "write"},
    {name: "bump_value", group: "write"},
    {name: "backfill", group: "write"},
    {name: "delete", group: "danger"},
];

export const OPEN_ACTION_NAMES: OpenAction[] = OPEN_ACTIONS.map((item) => item.name);

export const OPEN_ACTION_EFFECTS: Record<string, {localRead?: boolean; localWrite?: boolean}> = (() => {
    const effects: Record<string, {localRead?: boolean; localWrite?: boolean}> = {};
    for (const item of OPEN_ACTIONS) {
        effects[item.name] = item.group === "read" ? {localRead: true} : {localRead: true, localWrite: true};
    }
    return effects;
})();

export const OPEN_TOOL_DESCRIPTION =
    "操作思源「任务习惯块」插件里的任务与习惯（比思源内置任务列表更高级：截止日、优先级、标签、子任务、项目归属、重复规则、习惯打卡、数量目标、延期、跳过、暂停、连续天数）。" +
    "先按需用 overview / list / get 读取，再用 create / update / complete / uncomplete / checkin / uncheckin / backfill / set_status / postpone / skip / unskip / pause / resume / set_value / bump_value 写入，" +
    "delete 仅在用户明确要求删除时使用且必须传 confirm:true。" +
    "日期一律使用 YYYY-MM-DD，未传 date 时默认今天；默认把任务与习惯块写入思源自定义块，与总览面板完全同步；create 传 writeToDocument:false 时只保存在插件私有任务数据（tasks.json），不创建任何文档块。";

const repeatSchema = {
    type: ["object", "null"],
    description: "重复规则；null 表示不重复（任务）。freq=daily/weekly/monthly/yearly/workday 为固定日程，weeklyCount/monthlyCount 为每周期任意完成 N 次（仅习惯）。workday=中国内地法定工作日（含调休上班日，内置 2024–2027 年安排）；skipHolidays 让固定日程跳过法定节假日。monthly 的 day=31 表示每月最后一天；yearly 用 month + day 指定每年日期。",
    properties: {
        freq: {
            type: "string",
            enum: ["daily", "weekly", "monthly", "yearly", "weeklyCount", "monthlyCount", "workday"],
            description: "workday 每个工作日 / daily 每天 / weekly 每周几 / monthly 每月几号 / yearly 每年几月几号 / weeklyCount 每周 N 次 / monthlyCount 每月 N 次",
        },
        interval: {type: "integer", minimum: 1, description: "间隔，默认 1；workday 固定为 1；yearly 时表示每 N 年"},
        weekdays: {
            type: "array",
            items: {type: "integer", minimum: 1, maximum: 7},
            description: "freq=weekly 时生效：1=周一 … 7=周日",
        },
        month: {type: "integer", minimum: 1, maximum: 12, description: "freq=yearly 时生效：每年几月；默认取创建日期的月份"},
        day: {type: "integer", minimum: 1, maximum: 31, description: "freq=monthly / yearly 时生效：每月或每年几号；monthly 时 31 表示每月最后一天"},
        count: {type: "integer", minimum: 1, description: "freq=weeklyCount/monthlyCount 时生效：每周期完成次数"},
        skipHolidays: {type: "boolean", description: "是否跳过中国内地法定节假日（daily / weekly / monthly 生效；内置 2024–2027 年安排）"},
    },
    required: ["freq"],
};

export const OPEN_TOOL_INPUT_SCHEMA = {
    type: "object",
    properties: {
        action: {
            type: "string",
            enum: OPEN_ACTION_NAMES,
            description: "要执行的动作。overview/list/get 只读；其余为写入；delete 需 confirm:true。",
        },
        id: {type: "string", description: "块 ID，也接受至少 4 位且唯一的前缀（get/update/complete/... 需要）。"},
        kind: {type: "string", enum: ["task", "habit"], description: "create 时必填：task 任务 / habit 习惯；list 时可选过滤。"},
        title: {type: "string", description: "标题；create 时必填，update 时用于改标题。"},
        docId: {type: "string", description: "create 时可选：写入的文档 ID；不传则使用 quickAddDocId 或自动「任务与习惯收件箱」；writeToDocument=false 时不可传。"},
        writeToDocument: {type: "boolean", description: "create 时可选，默认 true：true 写入思源文档；false 不写入任何文档，只保存在插件私有数据 tasks.json，仍出现在 list / overview 和总览面板中。"},
        due: {type: "string", description: "截止日期 YYYY-MM-DD；update 时传空字符串可清除。"},
        start: {type: "string", description: "任务开始日期 YYYY-MM-DD（甘特图排期用）；update 时传空字符串可清除。"},
        dependsOn: {
            type: "array",
            items: {type: "string"},
            description: "前置任务 ID 列表（必须先完成这些任务）；整体替换，update 传 [] 可清空；不允许引用自己或形成循环依赖。",
        },
        priority: {type: "integer", enum: [0, 1, 2, 3], description: "优先级：0 无，1 低，2 中，3 高。"},
        estimate: {type: "number", description: "任务预计耗时（分钟）；update 传 0 或 null 可清除。"},
        pomodoroPlan: {type: "number", description: "任务预计番茄数（1..999）；update 传 0 或 null 可清除。"},
        pomodoroFocusMinutes: {type: "number", description: "任务单次专注时长（分钟，1..180）；update 传 0 或 null 可恢复跟随全局番茄钟设置。"},
        tags: {type: "array", items: {type: "string"}, description: "标签列表；update 传 [] 可清空。"},
        projectId: {type: "string", description: "任务所属项目 ID（项目在总览面板「项目」页创建）；create 时直接归入项目，update 传空字符串可移出项目，list 时可按 projectId 过滤。"},
        subtasks: {
            type: "array",
            description: "任务子任务列表；整体替换。每个子任务除 title/done 外，还可以有自己的 due（截止日期 YYYY-MM-DD）、priority（1 低 / 2 中 / 3 高）、estimate（预计耗时分钟）、tags（标签数组）、notes（备注），以及番茄钟设置 pomodoroPlan（预计番茄数 1..999）和 pomodoroFocusMinutes（单次专注分钟 1..180）；pomodoros / focusMinutes 为子任务累计统计，可原样回传避免丢失。父任务待执行时，全部子任务完成会自动完成父任务（重复任务完成今天这一期）。",
            items: {
                type: "object",
                properties: {
                    id: {type: "string", description: "稳定 ID；update 时保留原 ID 可延续已有子任务设置。不传则自动生成。"},
                    title: {type: "string"},
                    done: {type: "boolean"},
                    due: {type: "string", description: "子任务截止日期 YYYY-MM-DD。"},
                    priority: {type: "integer", enum: [0, 1, 2, 3], description: "子任务优先级：0 无，1 低，2 中，3 高。"},
                    estimate: {type: "number", description: "子任务预计耗时（分钟，1..1440）；0 表示不设置。"},
                    tags: {type: "array", items: {type: "string"}, description: "子任务标签列表。"},
                    notes: {type: "string", description: "子任务备注（最多 1000 字）。"},
                    pomodoroPlan: {type: "number", description: "子任务预计番茄数（1..999）；0 或 null 表示不设置。"},
                    pomodoroFocusMinutes: {type: "number", description: "子任务单次专注时长（分钟，1..180）；0 或 null 表示跟随父任务 / 全局设置。"},
                    pomodoros: {type: "number", description: "子任务累计完成番茄数（只读统计，更新子任务列表时请原样回传）。"},
                    focusMinutes: {type: "number", description: "子任务累计专注分钟数（只读统计，更新子任务列表时请原样回传）。"},
                },
                required: ["title"],
            },
        },
        repeat: repeatSchema,
        quantity: {
            type: ["object", "null"],
            description: "数量型习惯目标；null 或 0 可关闭（update）。",
            properties: {
                target: {type: "number", description: "每日目标数量，> 0"},
                unit: {type: "string", description: "单位，如 ml / 页 / 分钟"},
                step: {type: "number", description: "每次增减的步长，默认按目标推算"},
            },
            required: ["target"],
        },
        status: {
            type: "string",
            description: "list 时为状态筛选：open/all/done/cancelled/overdue/today/inbox（inbox=未完成、无截止日期、无标签、非重复的收件箱任务；默认 open）；set_status 时为任务状态：todo/doing/done/cancelled。",
        },
        state: {type: "string", description: "list 的状态筛选别名（open/all/done/cancelled/overdue/today/inbox）。"},
        query: {type: "string", description: "list 时按标题、标签、文档名模糊搜索。"},
        tag: {type: "string", description: "list 时按标签精确筛选（不含 #）。"},
        limit: {type: "integer", minimum: 1, maximum: 500, description: "list 返回上限，默认 100，最大 500。"},
        when: {type: "string", description: "postpone 用：day / week / month 或具体日期 YYYY-MM-DD，默认 day。"},
        date: {type: "string", description: "backfill 用：补卡日期 YYYY-MM-DD；必须是该习惯过去、有安排且未打卡、不在暂停期的日期。"},
        value: {type: "number", description: "set_value 用：数量习惯今日实际值。"},
        direction: {type: "integer", enum: [1, -1], description: "bump_value 用：1 增加一次步长，-1 减少一次步长，默认 1。"},
        confirm: {type: "boolean", description: "delete 必须显式传 true 才会删除。"},
    },
    required: ["action"],
};

export interface OpenApiRow {
    id: string;
    rootID: string;
    box: string;
    path: string;
    hpath: string;
    data: ThData;
    sourceName: string;
    updated: string;
    /** v0.25：doc=思源文档自定义块，standalone=插件私有 tasks.json */
    storage?: "doc" | "standalone";
}

export interface OpenApiAppendResult {
    id: string;
    docId: string;
    docTitle: string;
    storage?: "doc" | "standalone";
}

/** 前端「开放接口」页展示的内核接口状态（由 /plugin/private/task-habit-block/api/health 返回）。 */
export interface OpenApiHealth {
    running: boolean;
    version?: string;
    toolName?: string;
    reason?: string;
}

export interface OpenApiStore {
    list(): Promise<OpenApiRow[]>;
    append(kind: ThKind, data: ThData, docId?: string, standalone?: boolean): Promise<OpenApiAppendResult>;
    update(row: OpenApiRow, next: ThData): Promise<void>;
    remove(row: OpenApiRow): Promise<void>;
}

export class OpenApiError extends Error {
    readonly code: string;

    constructor(code: string, message: string) {
        super(message);
        this.name = "OpenApiError";
        this.code = code;
    }
}

const has = (input: Record<string, unknown>, key: string): boolean =>
    Object.prototype.hasOwnProperty.call(input, key) && input[key] !== undefined;

const asObject = (input: unknown): Record<string, unknown> =>
    input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : {};

const cleanTitle = (value: unknown, required: boolean): string | undefined => {
    if (value === undefined || value === null) {
        if (required) {
            throw new OpenApiError("VALIDATION", "title 不能为空。");
        }
        return undefined;
    }
    if (typeof value !== "string") {
        throw new OpenApiError("VALIDATION", "title 必须是字符串。");
    }
    const title = value.trim().slice(0, 200);
    if (!title && required) {
        throw new OpenApiError("VALIDATION", "title 不能为空。");
    }
    return title || undefined;
};

const requireISO = (value: unknown, field: string): ISODate => {
    if (typeof value !== "string" || !isValidISO(value.trim())) {
        throw new OpenApiError("VALIDATION", `${field} 必须是 YYYY-MM-DD 格式的有效日期。`);
    }
    return value.trim();
};

const parsePriority = (value: unknown): ThPriority => {
    const numeric = Number(value);
    if (!Number.isInteger(numeric) || numeric < 0 || numeric > 3) {
        throw new OpenApiError("VALIDATION", "priority 必须是 0 / 1 / 2 / 3。");
    }
    return numeric as ThPriority;
};

const parseEstimate = (value: unknown): number => {
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric < 0) {
        throw new OpenApiError("VALIDATION", "estimate 必须是非负数字（分钟）。");
    }
    return numeric;
};

const parsePomodoroSetting = (value: unknown, max: number, fieldName: string): number => {
    if (value === null || value === "") {
        return 0;
    }
    const numeric = Number(value);
    if (!Number.isInteger(numeric) || numeric < 0 || numeric > max) {
        throw new OpenApiError("VALIDATION", `${fieldName} 必须是 0..${max} 的整数。`);
    }
    return numeric;
};

const parseTags = (value: unknown): string[] => {
    if (value === null) {
        return [];
    }
    if (!Array.isArray(value)) {
        throw new OpenApiError("VALIDATION", "tags 必须是字符串数组。");
    }
    return normalizeTags(value);
};

const parseDependencyIds = (value: unknown): string[] => {
    if (value === null) {
        return [];
    }
    if (!Array.isArray(value)) {
        throw new OpenApiError("VALIDATION", "dependsOn 必须是任务 ID 数组。");
    }
    const ids: string[] = [];
    for (const item of value) {
        if (typeof item !== "string") {
            throw new OpenApiError("VALIDATION", "dependsOn 必须只包含字符串任务 ID。");
        }
        const id = item.trim();
        if (id && !ids.includes(id)) {
            ids.push(id);
        }
    }
    return ids;
};

const dependencyRejectText = (reason: DependencyRejectReason): string => {
    if (reason === "cycle") {
        return "会形成循环依赖";
    }
    if (reason === "self") {
        return "不能依赖自己";
    }
    if (reason === "limit") {
        return "前置任务数量超过上限 20";
    }
    if (reason === "notTask") {
        return "不是任务";
    }
    return "任务不存在";
};

const parseSubtasks = (value: unknown): ThSubtask[] => {
    if (value === null) {
        return [];
    }
    if (!Array.isArray(value)) {
        throw new OpenApiError("VALIDATION", "subtasks 必须是数组。");
    }
    const result: ThSubtask[] = [];
    for (const [index, item] of value.entries()) {
        if (typeof item === "string") {
            const title = item.trim();
            if (title) {
                result.push({id: "", title: title.slice(0, 200), done: false});
            }
            continue;
        }
        const raw = asObject(item);
        const prefix = `subtasks[${index}]`;
        const title = typeof raw.title === "string" ? raw.title.trim().slice(0, 200) : "";
        if (!title) {
            throw new OpenApiError("VALIDATION", "每个子任务都需要非空的 title。");
        }
        const subtask: ThSubtask = {
            id: typeof raw.id === "string" && raw.id ? raw.id : "",
            title,
            done: Boolean(raw.done),
        };
        if (raw.due !== undefined && raw.due !== null && raw.due !== "") {
            subtask.due = requireISO(raw.due, `${prefix}.due`);
        }
        if (raw.priority !== undefined && raw.priority !== null && raw.priority !== "") {
            const priority = parsePriority(raw.priority);
            if (priority > 0) {
                subtask.priority = priority;
            }
        }
        if (raw.estimate !== undefined && raw.estimate !== null && raw.estimate !== "") {
            const estimate = parseEstimate(raw.estimate);
            if (estimate > 0) {
                subtask.estimate = Math.min(1440, Math.max(1, Math.round(estimate)));
            }
        }
        if (raw.tags !== undefined && raw.tags !== null) {
            const tags = parseTags(raw.tags);
            if (tags.length > 0) {
                subtask.tags = tags;
            }
        }
        if (raw.notes !== undefined && raw.notes !== null) {
            if (typeof raw.notes !== "string") {
                throw new OpenApiError("VALIDATION", `${prefix}.notes 必须是字符串。`);
            }
            const notes = raw.notes.trim().slice(0, SUBTASK_NOTES_MAX);
            if (notes) {
                subtask.notes = notes;
            }
        }
        if (raw.pomodoros !== undefined && raw.pomodoros !== null && raw.pomodoros !== "") {
            const pomodoros = parsePomodoroSetting(raw.pomodoros, 100_000, `${prefix}.pomodoros`);
            if (pomodoros > 0) {
                subtask.pomodoros = pomodoros;
            }
        }
        if (raw.focusMinutes !== undefined && raw.focusMinutes !== null && raw.focusMinutes !== "") {
            const focusMinutes = parsePomodoroSetting(raw.focusMinutes, 10_000_000, `${prefix}.focusMinutes`);
            if (focusMinutes > 0) {
                subtask.focusMinutes = focusMinutes;
            }
        }
        if (raw.pomodoroPlan !== undefined && raw.pomodoroPlan !== null && raw.pomodoroPlan !== "") {
            const pomodoroPlan = parsePomodoroSetting(raw.pomodoroPlan, 999, `${prefix}.pomodoroPlan`);
            if (pomodoroPlan > 0) {
                subtask.pomodoroPlan = pomodoroPlan;
            }
        }
        if (raw.pomodoroFocusMinutes !== undefined && raw.pomodoroFocusMinutes !== null && raw.pomodoroFocusMinutes !== "") {
            const pomodoroFocusMinutes = parsePomodoroSetting(raw.pomodoroFocusMinutes, 180, `${prefix}.pomodoroFocusMinutes`);
            if (pomodoroFocusMinutes > 0) {
                subtask.pomodoroFocusMinutes = pomodoroFocusMinutes;
            }
        }
        result.push(subtask);
    }
    return result;
};

const parseRepeat = (value: unknown, kind: ThKind, anchor: ISODate): ThRepeat | null => {
    if (value === null || value === "") {
        return null;
    }
    const raw = asObject(value);
    const freq = raw.freq;
    const allowed: ThFreq[] = ["daily", "weekly", "monthly", "yearly", "weeklyCount", "monthlyCount", "workday"];
    if (typeof freq !== "string" || !allowed.includes(freq as ThFreq)) {
        throw new OpenApiError("VALIDATION", "repeat.freq 必须是 daily / weekly / monthly / yearly / workday / weeklyCount / monthlyCount。");
    }
    const thFreq = freq as ThFreq;
    if (kind === "task" && (thFreq === "weeklyCount" || thFreq === "monthlyCount")) {
        throw new OpenApiError("VALIDATION", "任务不支持按次数重复（weeklyCount / monthlyCount），请使用 weekdays 或 day 指定固定日程。");
    }
    const intervalRaw = raw.interval === undefined || raw.interval === null ? 1 : Number(raw.interval);
    if (!Number.isInteger(intervalRaw) || intervalRaw < 1) {
        throw new OpenApiError("VALIDATION", "repeat.interval 必须是大于等于 1 的整数。");
    }
    const rule: ThRepeat = {freq: thFreq, interval: thFreq === "workday" ? 1 : Math.min(999, intervalRaw)};
    if (raw.skipHolidays === true) {
        rule.skipHolidays = true;
    }
    if (thFreq === "weekly") {
        if (raw.weekdays !== undefined) {
            if (!Array.isArray(raw.weekdays) || raw.weekdays.length === 0) {
                throw new OpenApiError("VALIDATION", "repeat.weekdays 必须是 1..7 的非空数组。");
            }
            const days = raw.weekdays.map((day) => Number(day));
            if (days.some((day) => !Number.isInteger(day) || day < 1 || day > 7)) {
                throw new OpenApiError("VALIDATION", "repeat.weekdays 只能是 1..7 的整数（1=周一，7=周日）。");
            }
            rule.weekdays = Array.from(new Set(days)).sort((a, b) => a - b);
        }
    }
    if (thFreq === "monthly" && raw.day !== undefined) {
        const day = Number(raw.day);
        if (!Number.isInteger(day) || day < 1 || day > 31) {
            throw new OpenApiError("VALIDATION", "repeat.day 必须是 1..31 的整数。");
        }
        rule.day = day;
    }
    if (thFreq === "yearly") {
        if (raw.month !== undefined) {
            const month = Number(raw.month);
            if (!Number.isInteger(month) || month < 1 || month > 12) {
                throw new OpenApiError("VALIDATION", "repeat.month 必须是 1..12 的整数。");
            }
            rule.month = month;
        }
        if (raw.day !== undefined) {
            const day = Number(raw.day);
            if (!Number.isInteger(day) || day < 1 || day > 31) {
                throw new OpenApiError("VALIDATION", "repeat.day 必须是 1..31 的整数。");
            }
            rule.day = day;
        }
    }
    if (thFreq === "weeklyCount" || thFreq === "monthlyCount") {
        const count = raw.count === undefined ? 1 : Number(raw.count);
        if (!Number.isInteger(count) || count < 1 || count > 31) {
            throw new OpenApiError("VALIDATION", "repeat.count 必须是 1..31 的整数。");
        }
        rule.count = count;
    }
    return normalizeData({kind, title: "x", repeat: rule, created: anchor}, kind, anchor).repeat ?? rule;
};

const parseQuantity = (value: unknown): ThQuantity | null => {
    if (value === null || value === "") {
        return null;
    }
    const raw = asObject(value);
    const target = Number(raw.target);
    if (!Number.isFinite(target) || target <= 0) {
        throw new OpenApiError("VALIDATION", "quantity.target 必须是大于 0 的数字。");
    }
    const quantity: ThQuantity = {target: Math.min(1_000_000, Math.round(target * 100) / 100)};
    if (typeof raw.unit === "string" && raw.unit.trim()) {
        quantity.unit = raw.unit.trim().slice(0, 12);
    }
    if (raw.step !== undefined && raw.step !== null) {
        const step = Number(raw.step);
        if (!Number.isFinite(step) || step <= 0) {
            throw new OpenApiError("VALIDATION", "quantity.step 必须是大于 0 的数字。");
        }
        quantity.step = Math.min(1_000_000, Math.round(step * 100) / 100);
    }
    return quantity;
};

const parseStatus = (value: unknown): ThTaskStatus => {
    if (typeof value !== "string" || !isTaskStatus(value)) {
        throw new OpenApiError("VALIDATION", "status 必须是 todo / doing / done / cancelled。");
    }
    return value;
};

const resolveRow = (rows: OpenApiRow[], inputId: unknown): OpenApiRow => {
    const id = typeof inputId === "string" ? inputId.trim() : "";
    if (!id) {
        throw new OpenApiError("VALIDATION", "请提供任务或习惯的块 id。");
    }
    const exact = rows.find((row) => row.id === id);
    if (exact) {
        return exact;
    }
    if (id.length < 4) {
        throw new OpenApiError("VALIDATION", "id 前缀至少需要 4 位字符。");
    }
    const matches = rows.filter((row) => row.id.toLowerCase().startsWith(id.toLowerCase()));
    if (matches.length === 0) {
        throw new OpenApiError("NOT_FOUND", `找不到匹配 ${id} 的任务或习惯块，可先用 list 查询 id。`);
    }
    if (matches.length > 1) {
        throw new OpenApiError(
            "AMBIGUOUS_ID",
            `id 前缀 ${id} 匹配到多条记录：${matches.slice(0, 8).map((row) => `${row.id}（${row.data.title}）`).join("、")}，请提供更完整的 id。`,
        );
    }
    return matches[0];
};

const streakOf = (data: ThData, today: ISODate): number | undefined => {
    if (data.kind !== "habit" && !data.repeat) {
        return undefined;
    }
    const rule = data.repeat ?? {freq: "daily" as const, interval: 1};
    return currentStreak(rule, anchorOf(data, today), new Set(data.history ?? []), today, {
        skips: data.skips,
        pauses: data.pauses,
    });
};

export const summarizeOpenRow = (row: OpenApiRow, today: ISODate): Record<string, unknown> => {
    const data = row.data;
    const checkedToday = isChecked(data, today);
    const status: string = data.kind === "habit"
        ? (checkedToday ? "done" : (isHabitPaused(data, today) ? "paused" : "todo"))
        : (data.repeat ? (checkedToday ? "done" : "todo") : taskStatus(data));
    const isStandalone = row.storage === "standalone";
    const item: Record<string, unknown> = {
        id: row.id,
        kind: data.kind,
        title: data.title,
        status,
        checkedToday,
        skippedToday: isSkippedOn(data, today),
        paused: isHabitPaused(data, today),
        tags: data.tags ?? [],
        storage: isStandalone ? "standalone" : "doc",
        writtenToDocument: !isStandalone,
        docId: isStandalone ? "" : row.rootID,
        hpath: row.hpath,
        sourceName: row.sourceName,
    };
    if (data.kind === "task") {
        item.priority = data.priority ?? 0;
        item.repeat = data.repeat ?? null;
        item.subtasks = (data.subtasks ?? []).map((task) => ({...task}));
        item.subtaskProgress = subtaskProgress(data);
        if (data.estimate) {
            item.estimate = data.estimate;
        }
        if (data.pomodoroPlan) {
            item.pomodoroPlan = data.pomodoroPlan;
        }
        if (data.pomodoroFocusMinutes) {
            item.pomodoroFocusMinutes = data.pomodoroFocusMinutes;
        }
        item.pomodoros = data.pomodoros ?? 0;
        item.focusMinutes = data.focusMinutes ?? 0;
        if (data.projectId) {
            item.projectId = data.projectId;
        }
        if (data.repeat) {
            item.doneToday = checkedToday;
        }
        if (data.start) {
            item.start = data.start;
        }
        if (data.dependsOn?.length) {
            item.dependsOn = [...data.dependsOn];
        }
    } else {
        item.repeat = data.repeat ?? {freq: "daily", interval: 1};
        if (isQuantityHabit(data)) {
            item.quantity = data.quantity;
            item.todayValue = data.values?.[today] ?? 0;
            item.todayProgress = Math.min(1, Math.round(((data.values?.[today] ?? 0) / (data.quantity as ThQuantity).target) * 1000) / 1000);
        }
    }
    if (data.due) {
        item.due = data.due;
    }
    const streak = streakOf(data, today);
    if (streak !== undefined) {
        item.streak = streak;
    }
    item.historyCount = (data.history ?? []).length;
    if (data.created) {
        item.created = data.created;
    }
    if (row.updated) {
        item.updated = row.updated;
    }
    return item;
};

const itemFromData = (row: OpenApiRow, data: ThData, today: ISODate): Record<string, unknown> =>
    summarizeOpenRow({...row, data}, today);

const filterRows = (
    rows: OpenApiRow[],
    input: Record<string, unknown>,
    today: ISODate,
): OpenApiRow[] => {
    const kindRaw = typeof input.kind === "string" ? input.kind.trim() : "";
    if (kindRaw && kindRaw !== "task" && kindRaw !== "habit") {
        throw new OpenApiError("VALIDATION", "kind 只能是 task 或 habit。");
    }
    const kind = kindRaw as "" | ThKind;
    const statusRaw = typeof input.status === "string"
        ? input.status.trim()
        : (typeof input.state === "string" ? input.state.trim() : "open");
    const status = statusRaw || "open";
    const allowedStatuses = ["open", "all", "done", "cancelled", "overdue", "today", "inbox"];
    if (!allowedStatuses.includes(status)) {
        throw new OpenApiError("VALIDATION", `list 的 status 只能是 ${allowedStatuses.join(" / ")}。`);
    }
    const query = typeof input.query === "string" ? input.query.trim().toLowerCase() : "";
    const tag = typeof input.tag === "string" ? input.tag.trim().replace(/^#+/, "").toLowerCase() : "";
    const projectId = typeof input.projectId === "string" ? input.projectId.trim() : "";

    return rows.filter((row) => {
        const data = row.data;
        if (projectId && (data.kind !== "task" || data.projectId !== projectId)) {
            return false;
        }
        if (kind && data.kind !== kind) {
            return false;
        }
        if (status === "open") {
            if (data.kind === "task" && !isTaskPending(data, today)) {
                return false;
            }
            if (data.kind === "habit" && (isHabitPaused(data, today) || isSkippedOn(data, today))) {
                return false;
            }
        } else if (status === "done") {
            const done = data.kind === "task" ? isTaskFinished(data, today) : isChecked(data, today);
            if (!done) {
                return false;
            }
        } else if (status === "cancelled") {
            if (!isTaskCancelled(data)) {
                return false;
            }
        } else if (status === "inbox") {
            if (!isInboxTask(data, today)) {
                return false;
            }
        } else if (status === "overdue") {
            if (!isTaskOverdue(data, today)) {
                return false;
            }
        } else if (status === "today") {
            if (data.kind === "task") {
                if (!isTaskPending(data, today) || !data.due || data.due > today) {
                    return false;
                }
            } else {
                if (isHabitPaused(data, today) || isSkippedOn(data, today) || isChecked(data, today)) {
                    return false;
                }
                const rule = data.repeat ?? {freq: "daily" as const, interval: 1};
                if (!isScheduledOn(rule, today, anchorOf(data, today))) {
                    return false;
                }
            }
        }
        if (tag) {
            const tags = (data.tags ?? []).map((item) => item.toLowerCase());
            if (!tags.includes(tag)) {
                return false;
            }
        }
        if (query) {
            const haystack = [data.title, ...(data.tags ?? []), row.sourceName, row.hpath].join(" ").toLowerCase();
            if (!haystack.includes(query)) {
                return false;
            }
        }
        return true;
    });
};

const sortRows = (rows: OpenApiRow[], today: ISODate): OpenApiRow[] => rows.slice().sort((a, b) => {
    const pendingRank = (row: OpenApiRow): number => {
        if (row.data.kind === "task") {
            return isTaskPending(row.data, today) ? 0 : 1;
        }
        return !isHabitPaused(row.data, today) && !isChecked(row.data, today) ? 0 : 1;
    };
    const overdueRank = (row: OpenApiRow): number => (isTaskOverdue(row.data, today) ? 0 : 1);
    return pendingRank(a) - pendingRank(b)
        || overdueRank(a) - overdueRank(b)
        || (a.data.due || "9999-12-31").localeCompare(b.data.due || "9999-12-31")
        || (b.data.priority ?? 0) - (a.data.priority ?? 0)
        || a.data.title.localeCompare(b.data.title);
});

const overviewOf = (rows: OpenApiRow[], today: ISODate): Record<string, unknown> => {
    const tasks = rows.filter((row) => row.data.kind === "task");
    const habits = rows.filter((row) => row.data.kind === "habit");
    const pendingTasks = tasks.filter((row) => isTaskPending(row.data, today));
    const overdueTasks = pendingTasks.filter((row) => isTaskOverdue(row.data, today));
    const dueTodayTasks = pendingTasks.filter((row) => row.data.due === today);
    const inboxTasks = tasks.filter((row) => isInboxTask(row.data, today));
    const activeHabits = habits.filter((row) => !isHabitPaused(row.data, today) && !isSkippedOn(row.data, today));
    const scheduledHabits = activeHabits.filter((row) => {
        const rule = row.data.repeat ?? {freq: "daily" as const, interval: 1};
        return isScheduledOn(rule, today, anchorOf(row.data, today));
    });
    const checkedHabits = habits.filter((row) => isChecked(row.data, today));
    const remainingHabits = scheduledHabits.filter((row) => !isChecked(row.data, today));
    return {
        tasks: {
            total: tasks.length,
            pending: pendingTasks.length,
            overdue: overdueTasks.length,
            dueToday: dueTodayTasks.length,
            inbox: inboxTasks.length,
            done: tasks.filter((row) => isTaskFinished(row.data, today)).length,
            cancelled: tasks.filter((row) => isTaskCancelled(row.data)).length,
            repeating: tasks.filter((row) => Boolean(row.data.repeat)).length,
            inboxIds: inboxTasks.slice(0, 20).map((row) => row.id),
            overdueIds: overdueTasks.slice(0, 20).map((row) => row.id),
            dueTodayIds: dueTodayTasks.slice(0, 20).map((row) => row.id),
        },
        habits: {
            total: habits.length,
            active: activeHabits.length,
            paused: habits.filter((row) => isHabitPaused(row.data, today)).length,
            dueToday: scheduledHabits.length,
            checkedToday: checkedHabits.length,
            remainingToday: remainingHabits.length,
            remainingTodayIds: remainingHabits.slice(0, 20).map((row) => row.id),
        },
    };
};

const sameData = (a: ThData, b: ThData): boolean => JSON.stringify(a) === JSON.stringify(b);

const persist = async (
    store: OpenApiStore,
    row: OpenApiRow,
    next: ThData,
    today: ISODate,
): Promise<{changed: boolean; item: Record<string, unknown>}> => {
    if (sameData(row.data, next)) {
        return {changed: false, item: itemFromData(row, row.data, today)};
    }
    await store.update(row, next);
    const fresh: OpenApiRow = {...row, data: next};
    return {changed: true, item: summarizeOpenRow(fresh, today)};
};

const executeUnskip = async (
    store: OpenApiStore,
    row: OpenApiRow,
    today: ISODate,
): Promise<{changed: boolean; item: Record<string, unknown>}> => {
    const data = row.data;
    if (data.kind === "habit") {
        if (!isSkippedOn(data, today)) {
            return {changed: false, item: itemFromData(row, data, today)};
        }
        return persist(store, row, toggleSkipToday(data, today), today);
    }
    if (!data.repeat) {
        throw new OpenApiError("UNSUPPORTED", "一次性任务没有跳过状态；请用 update 修改 due。");
    }
    const skips = data.skips ?? [];
    const lastSkip = [...(data.log ?? [])].reverse().find((entry) =>
        entry.op === "skip" && entry.to === data.due && Boolean(entry.from) && skips.includes(entry.from as string));
    if (!lastSkip || !lastSkip.from) {
        throw new OpenApiError("NOT_SKIPPED", "没有可撤销的跳过记录；可用 update 修改截止日。");
    }
    const restore = lastSkip.from;
    const next: ThData = {
        ...data,
        due: restore,
        skips: skips.filter((day) => day !== restore),
    };
    next.log = appendLog(data, {d: today, op: "unskip", from: data.due || "", to: restore});
    return persist(store, row, normalizeData(next, "task", today), today);
};

export const executeOpenAction = async (
    store: OpenApiStore,
    rawInput: unknown,
    options: {today?: ISODate} = {},
): Promise<Record<string, unknown>> => {
    const input = asObject(rawInput);
    const actionRaw = typeof input.action === "string" ? input.action.trim() : "";
    if (!actionRaw) {
        throw new OpenApiError("VALIDATION", `缺少 action；可用动作：${OPEN_ACTION_NAMES.join(", ")}。`);
    }
    if (!OPEN_ACTION_NAMES.includes(actionRaw as OpenAction)) {
        throw new OpenApiError("VALIDATION", `未知 action：${actionRaw}；可用动作：${OPEN_ACTION_NAMES.join(", ")}。`);
    }
    const action = actionRaw as OpenAction;
    const today = options.today && isValidISO(options.today) ? options.today : todayISO();
    const rows = action === "create" ? [] : await store.list();

    if (action === "overview") {
        return {ok: true, action, today, overview: overviewOf(rows, today)};
    }

    if (action === "list") {
        const filtered = sortRows(filterRows(rows, input, today), today);
        const limitRaw = Number(input.limit ?? 100);
        const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, Math.round(limitRaw))) : 100;
        const items = filtered.slice(0, limit).map((row) => summarizeOpenRow(row, today));
        return {
            ok: true,
            action,
            today,
            total: filtered.length,
            count: items.length,
            truncated: filtered.length > items.length,
            items,
        };
    }

    if (action === "get") {
        const row = resolveRow(rows, input.id);
        return {ok: true, action, today, item: summarizeOpenRow(row, today)};
    }

    if (action === "create") {
        const kindRaw = typeof input.kind === "string" ? input.kind.trim() : "";
        if (kindRaw !== "task" && kindRaw !== "habit") {
            throw new OpenApiError("VALIDATION", "create 需要 kind=task 或 kind=habit。");
        }
        const kind = kindRaw as ThKind;
        const title = cleanTitle(input.title, true) as string;
        const init: Partial<ThData> = {};
        if (input.tags !== undefined) {
            init.tags = parseTags(input.tags);
        }
        if (kind === "task") {
            if (input.due !== undefined && input.due !== null && input.due !== "") {
                init.due = requireISO(input.due, "due");
            }
            if (input.start !== undefined && input.start !== null && input.start !== "") {
                init.start = requireISO(input.start, "start");
            }
            if (input.dependsOn !== undefined && input.dependsOn !== null) {
                const desired = parseDependencyIds(input.dependsOn);
                if (desired.length > 0) {
                    const existingRows = await store.list();
                    const result = validateTaskDependencies(existingRows, "", desired);
                    if (result.rejected.length > 0) {
                        const first = result.rejected[0];
                        throw new OpenApiError("VALIDATION", `dependsOn 中的 ${first.id} ${dependencyRejectText(first.reason)}。`);
                    }
                    if (result.ids.length > 0) {
                        init.dependsOn = result.ids;
                    }
                }
            }
            if (input.priority !== undefined && input.priority !== null) {
                init.priority = parsePriority(input.priority);
            }
            if (input.estimate !== undefined && input.estimate !== null) {
                const estimate = parseEstimate(input.estimate);
                if (estimate > 0) {
                    init.estimate = estimate;
                }
            }
            if (input.pomodoroPlan !== undefined && input.pomodoroPlan !== null && input.pomodoroPlan !== "") {
                const plan = parsePomodoroSetting(input.pomodoroPlan, 999, "pomodoroPlan");
                if (plan > 0) {
                    init.pomodoroPlan = plan;
                }
            }
            if (input.pomodoroFocusMinutes !== undefined && input.pomodoroFocusMinutes !== null && input.pomodoroFocusMinutes !== "") {
                const minutes = parsePomodoroSetting(input.pomodoroFocusMinutes, 180, "pomodoroFocusMinutes");
                if (minutes > 0) {
                    init.pomodoroFocusMinutes = minutes;
                }
            }
            if (typeof input.projectId === "string" && input.projectId.trim()) {
                init.projectId = input.projectId.trim().slice(0, 80);
            }
            init.repeat = input.repeat !== undefined ? parseRepeat(input.repeat, kind, today) : null;
            if (init.repeat && !init.due) {
                init.due = today;
            }
            const remindTime = normalizeRemindTime(input.remindTime);
            if (init.due && remindTime) {
                init.remindTime = remindTime;
            }
            if (input.subtasks !== undefined) {
                init.subtasks = parseSubtasks(input.subtasks);
            }
        } else {
            init.repeat = input.repeat !== undefined && input.repeat !== null
                ? parseRepeat(input.repeat, kind, today) ?? {freq: "daily", interval: 1}
                : {freq: "daily", interval: 1};
            if (input.quantity !== undefined && input.quantity !== null && input.quantity !== "") {
                const quantity = parseQuantity(input.quantity);
                if (quantity) {
                    init.quantity = quantity;
                }
            }
        }
        const data = autoCompleteParent(createData(kind, title, today, init), today);
        const writeToDocument = input.writeToDocument !== false && input.writeToDocument !== "false";
        const rawDocId = typeof input.docId === "string" && input.docId.trim() ? input.docId.trim() : undefined;
        if (!writeToDocument && rawDocId) {
            throw new OpenApiError("VALIDATION", "writeToDocument=false 时不能同时传 docId。");
        }
        const docId = writeToDocument ? rawDocId : undefined;
        const appended = await store.append(kind, data, docId, !writeToDocument);
        const isStandalone = appended.storage === "standalone";
        const pseudoRow: OpenApiRow = {
            id: appended.id,
            rootID: isStandalone ? "" : appended.docId,
            box: "",
            path: "",
            hpath: isStandalone ? "" : `/${appended.docTitle}`,
            data,
            sourceName: appended.docTitle,
            updated: "",
            ...(isStandalone ? {storage: "standalone" as const} : {}),
        };
        return {
            ok: true,
            action,
            today,
            storage: isStandalone ? "standalone" : "doc",
            writtenToDocument: !isStandalone,
            blockId: appended.id,
            docId: isStandalone ? "" : appended.docId,
            docTitle: appended.docTitle,
            item: summarizeOpenRow(pseudoRow, today),
        };
    }

    const row = resolveRow(rows, input.id);

    if (action === "update") {
        const data = row.data;
        const patch: DataPatch = {};
        let touched = false;
        if (has(input, "title")) {
            const title = cleanTitle(input.title, false);
            if (!title) {
                throw new OpenApiError("VALIDATION", "title 不能为空。");
            }
            patch.title = title;
            touched = true;
        }
        if (has(input, "due")) {
            patch.due = input.due === null || input.due === "" ? null : requireISO(input.due, "due");
            touched = true;
        }
        if (has(input, "start")) {
            if (data.kind !== "task") {
                throw new OpenApiError("UNSUPPORTED", "只有任务可以设置 start 开始日期。");
            }
            patch.start = input.start === null || input.start === "" ? null : requireISO(input.start, "start");
            touched = true;
        }
        if (has(input, "dependsOn")) {
            if (data.kind !== "task") {
                throw new OpenApiError("UNSUPPORTED", "只有任务可以设置 dependsOn 前置任务。");
            }
            const desired = parseDependencyIds(input.dependsOn);
            const result = validateTaskDependencies(rows, row.id, desired);
            if (result.rejected.length > 0) {
                const first = result.rejected[0];
                throw new OpenApiError("VALIDATION", `dependsOn 中的 ${first.id} ${dependencyRejectText(first.reason)}。`);
            }
            patch.dependsOn = result.ids;
            touched = true;
        }
        if (has(input, "remindTime")) {
            if (data.kind !== "task") {
                throw new OpenApiError("UNSUPPORTED", "只有任务可以设置提醒时间。");
            }
            patch.remindTime = input.remindTime === null || input.remindTime === ""
                ? null
                : String(input.remindTime);
            touched = true;
        }
        if (has(input, "priority")) {
            if (data.kind !== "task") {
                throw new OpenApiError("UNSUPPORTED", "只有任务有 priority。");
            }
            patch.priority = parsePriority(input.priority);
            touched = true;
        }
        if (has(input, "estimate")) {
            if (data.kind !== "task") {
                throw new OpenApiError("UNSUPPORTED", "只有任务有 estimate。");
            }
            const estimate = input.estimate === null ? 0 : parseEstimate(input.estimate);
            patch.estimate = estimate > 0 ? estimate : null;
            touched = true;
        }
        if (has(input, "pomodoroPlan")) {
            if (data.kind !== "task") {
                throw new OpenApiError("UNSUPPORTED", "只有任务有 pomodoroPlan。");
            }
            const plan = parsePomodoroSetting(input.pomodoroPlan, 999, "pomodoroPlan");
            patch.pomodoroPlan = plan > 0 ? plan : null;
            touched = true;
        }
        if (has(input, "pomodoroFocusMinutes")) {
            if (data.kind !== "task") {
                throw new OpenApiError("UNSUPPORTED", "只有任务有 pomodoroFocusMinutes。");
            }
            const minutes = parsePomodoroSetting(input.pomodoroFocusMinutes, 180, "pomodoroFocusMinutes");
            patch.pomodoroFocusMinutes = minutes > 0 ? minutes : null;
            touched = true;
        }
        if (has(input, "tags")) {
            patch.tags = parseTags(input.tags);
            touched = true;
        }
        if (has(input, "projectId")) {
            if (data.kind !== "task") {
                throw new OpenApiError("UNSUPPORTED", "只有任务可以关联项目。");
            }
            const projectId = typeof input.projectId === "string" ? input.projectId.trim().slice(0, 80) : "";
            patch.projectId = projectId || null;
            touched = true;
        }
        if (has(input, "subtasks")) {
            if (data.kind !== "task") {
                throw new OpenApiError("UNSUPPORTED", "只有任务有 subtasks。");
            }
            patch.subtasks = parseSubtasks(input.subtasks).map((task, index) => ({
                ...task,
                id: task.id || `${row.id}-s${index + 1}-${Date.now().toString(36)}`,
            }));
            touched = true;
        }
        if (has(input, "repeat")) {
            patch.repeat = parseRepeat(input.repeat, data.kind, today);
            touched = true;
        }
        if (has(input, "quantity")) {
            if (data.kind !== "habit") {
                throw new OpenApiError("UNSUPPORTED", "只有习惯有 quantity 数量目标。");
            }
            patch.quantity = parseQuantity(input.quantity);
            touched = true;
        }
        if (has(input, "status")) {
            if (data.kind !== "task" || data.repeat) {
                throw new OpenApiError("UNSUPPORTED", "只有一次性任务可以通过 status 修改状态；重复任务/习惯请用 complete / uncomplete。");
            }
            patch.status = parseStatus(input.status);
            touched = true;
        }
        if (!touched) {
            throw new OpenApiError("VALIDATION", "update 至少需要提供一个可修改字段：title/due/start/dependsOn/priority/estimate/tags/projectId/subtasks/repeat/quantity/status。");
        }
        let next = applyPatch(data, patch, today);
        if (next.title.trim() === "") {
            throw new OpenApiError("VALIDATION", "标题不能为空。");
        }
        next = normalizeData(next, data.kind, today);
        const result = await persist(store, row, next, today);
        return {ok: true, action, today, ...result};
    }

    if (action === "complete" || action === "uncomplete") {
        const wantDone = action === "complete";
        const checked = isChecked(row.data, today);
        if (checked === wantDone) {
            return {ok: true, action, today, changed: false, item: summarizeOpenRow(row, today)};
        }
        if (wantDone && row.data.kind === "habit" && isHabitPaused(row.data, today)) {
            throw new OpenApiError("PAUSED", "该习惯当前处于暂停状态，请先 resume 后再打卡。");
        }
        const next = toggleCheck(row.data, today);
        const result = await persist(store, row, next, today);
        return {ok: true, action, today, ...result};
    }

    if (action === "checkin" || action === "uncheckin") {
        if (row.data.kind !== "habit") {
            throw new OpenApiError("UNSUPPORTED", "checkin / uncheckin 只适用于习惯；任务请用 complete / uncomplete。");
        }
        const wantDone = action === "checkin";
        if (isChecked(row.data, today) === wantDone) {
            return {ok: true, action, today, changed: false, item: summarizeOpenRow(row, today)};
        }
        if (wantDone && isHabitPaused(row.data, today)) {
            throw new OpenApiError("PAUSED", "该习惯当前处于暂停状态，请先 resume 后再打卡。");
        }
        const next = toggleCheck(row.data, today);
        const result = await persist(store, row, next, today);
        return {ok: true, action, today, ...result};
    }

    if (action === "backfill") {
        if (row.data.kind !== "habit") {
            throw new OpenApiError("UNSUPPORTED", "backfill 只适用于习惯。");
        }
        const rawDate = typeof input.date === "string" ? input.date.trim() : "";
        if (!isValidISO(rawDate)) {
            throw new OpenApiError("VALIDATION", "backfill 需要 date，且必须是 YYYY-MM-DD。");
        }
        if (!isBackfillableHabitDate(row.data, rawDate, today)) {
            throw new OpenApiError("VALIDATION", "只能补过去、有日程安排、未打卡且不在暂停期的日期。");
        }
        const next = backfillHabit(row.data, rawDate, today);
        const result = await persist(store, row, next, today);
        return {ok: true, action, today, ...result};
    }

    if (action === "set_status") {
        if (row.data.kind !== "task" || row.data.repeat) {
            throw new OpenApiError("UNSUPPORTED", "set_status 只适用于一次性任务；重复任务与习惯请用 complete / uncomplete。");
        }
        const status = parseStatus(input.status);
        const next = setTaskStatus(row.data, status, today);
        const result = await persist(store, row, next, today);
        return {ok: true, action, today, ...result};
    }

    if (action === "postpone") {
        if (row.data.kind !== "task") {
            throw new OpenApiError("UNSUPPORTED", "只有任务可以延期。");
        }
        const rawWhen = typeof input.when === "string" && input.when.trim() ? input.when.trim() : "day";
        if (!["day", "week", "month"].includes(rawWhen) && !isValidISO(rawWhen)) {
            throw new OpenApiError("VALIDATION", "when 只能是 day / week / month 或 YYYY-MM-DD。");
        }
        const next = postponeTask(row.data, rawWhen as PostponeChoice | ISODate, today);
        const result = await persist(store, row, next, today);
        return {ok: true, action, today, ...result};
    }

    if (action === "skip") {
        if (row.data.kind === "task" && !row.data.repeat) {
            throw new OpenApiError("UNSUPPORTED", "一次性任务不支持跳过；可用 postpone 延期。");
        }
        const next = skipCurrent(row.data, today);
        const result = await persist(store, row, next, today);
        return {ok: true, action, today, ...result};
    }

    if (action === "unskip") {
        const result = await executeUnskip(store, row, today);
        return {ok: true, action, today, ...result};
    }

    if (action === "pause" || action === "resume") {
        if (row.data.kind !== "habit") {
            throw new OpenApiError("UNSUPPORTED", "pause / resume 只适用于习惯。");
        }
        const next = action === "pause" ? pauseHabit(row.data, today) : resumeHabit(row.data, today);
        const result = await persist(store, row, next, today);
        return {ok: true, action, today, ...result};
    }

    if (action === "set_value" || action === "bump_value") {
        if (row.data.kind !== "habit" || !isQuantityHabit(row.data)) {
            throw new OpenApiError("UNSUPPORTED", "set_value / bump_value 只适用于设置了数量目标的习惯。");
        }
        if (action === "set_value") {
            if (input.value === undefined || input.value === null || !Number.isFinite(Number(input.value))) {
                throw new OpenApiError("VALIDATION", "set_value 需要数字 value。");
            }
            const next = logHabitValue(row.data, Number(input.value), today);
            const result = await persist(store, row, next, today);
            return {ok: true, action, today, ...result};
        }
        let direction: 1 | -1 = 1;
        if (input.direction !== undefined && input.direction !== null) {
            const numeric = Number(input.direction);
            if (numeric !== 1 && numeric !== -1) {
                throw new OpenApiError("VALIDATION", "direction 只能是 1 或 -1。");
            }
            direction = numeric as 1 | -1;
        }
        const next = bumpHabitValue(row.data, direction, today);
        const result = await persist(store, row, next, today);
        return {ok: true, action, today, ...result};
    }

    if (action === "delete") {
        if (input.confirm !== true) {
            throw new OpenApiError("CONFIRM_REQUIRED", "delete 是破坏性操作：请显式传入 confirm:true 后再删除。");
        }
        await store.remove(row);
        const removed = new Set([row.id]);
        const updates = removeDependencyReferences(
            rows.map((item) => ({id: item.id, data: item.data})),
            removed,
        );
        for (const update of updates) {
            const dependent = rows.find((item) => item.id === update.id);
            if (!dependent || dependent.data.kind !== "task") {
                continue;
            }
            await store.update(dependent, applyPatch(dependent.data, {dependsOn: update.dependsOn}, today));
        }
        return {
            ok: true,
            action,
            today,
            deleted: true,
            item: {id: row.id, kind: row.data.kind, title: row.data.title},
        };
    }

    throw new OpenApiError("VALIDATION", `不支持的动作：${action}`);
};