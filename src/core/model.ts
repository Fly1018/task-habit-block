import {dayOf, isValidISO, monthOf, todayISO, weekdayISO, type ISODate} from "./date";

export const DATA_VERSION = 1;

export type ThKind = "task" | "habit";
/** 0 无，1 低，2 中，3 高 */
export type ThPriority = 0 | 1 | 2 | 3;
export type ThFreq = "daily" | "weekly" | "monthly" | "yearly" | "weeklyCount" | "monthlyCount" | "workday";

export interface ThRepeat {
    freq: ThFreq;
    /** 间隔：每 interval 天 / 周 / 月 / 年，>= 1（工作日与按次数重复时为 1） */
    interval: number;
    /** freq=weekly 时生效：1=周一 … 7=周日，升序去重 */
    weekdays?: number[];
    /** freq=yearly 时生效：每年几月，1..12 */
    month?: number;
    /** freq=monthly / yearly 时生效：每月或每年几号，1..31（遇到小月自动压到当月最后一天；monthly 时 31 即每月最后一天） */
    day?: number;
    /** freq=weeklyCount / monthlyCount 时生效：每周 / 每月任意完成 count 次 */
    count?: number;
    /** 固定日程（每天 / 每周 / 每月）跳过中国内地法定节假日；工作日规则本身已按法定工作日安排 */
    skipHolidays?: boolean;
}

/** 任务状态：待办 / 进行中 / 已完成 / 已取消（用于不重复的任务） */
export type ThTaskStatus = "todo" | "doing" | "done" | "cancelled";

export interface ThPause {
    /** 暂停开始日（含） */
    start: ISODate;
    /** 恢复日（不含）；缺省表示暂停至今 */
    end?: ISODate;
}

export type ThLogOp =
    | "create"
    | "complete"
    | "uncomplete"
    | "checkin"
    | "uncheckin"
    | "progress"
    | "postpone"
    | "skip"
    | "unskip"
    | "pause"
    | "resume"
    | "status"
    | "edit"
    | "focus"
    | "backfill";

/** 数量型习惯的目标：每次（每天）达到 target 即视为完成。 */
export interface ThQuantity {
    target: number;
    /** 单位，例如 页 / ml / 分钟 */
    unit?: string;
    /** 记录进度时「+ / −」按钮的步长 */
    step?: number;
}

/** 一条操作历史：d=发生日期，op=操作，from/to=涉及的值（状态、日期等）。 */
export interface ThLogEntry {
    d: ISODate;
    op: ThLogOp;
    from?: string;
    to?: string;
}

export const LOG_LIMIT = 500;

const TASK_STATUSES: ThTaskStatus[] = ["todo", "doing", "done", "cancelled"];
const LOG_OPS: ThLogOp[] = [
    "create", "complete", "uncomplete", "checkin", "uncheckin", "progress",
    "postpone", "skip", "unskip", "pause", "resume", "status", "edit", "focus", "backfill",
];

export const isTaskStatus = (value: unknown): value is ThTaskStatus =>
    typeof value === "string" && TASK_STATUSES.includes(value as ThTaskStatus);

/** 规范化单任务提醒时间（HH:mm，24 小时制）；无效值返回 undefined。 */
export const normalizeRemindTime = (value: unknown): string | undefined => {
    if (typeof value !== "string") {
        return undefined;
    }
    const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
    if (!match) {
        return undefined;
    }
    return `${match[1].padStart(2, "0")}:${match[2]}`;
};

export const isCountBasedRule = (rule: ThRepeat | null | undefined): boolean =>
    Boolean(rule && (rule.freq === "weeklyCount" || rule.freq === "monthlyCount"));

/** date 是否处于暂停区间 [start, end) 内。 */
export const isPausedOn = (pauses: ThPause[] | undefined, date: ISODate): boolean =>
    (pauses ?? []).some((pause) => date >= pause.start && (!pause.end || date < pause.end));

/** 当前是否有未恢复的暂停记录。 */
export const activePause = (pauses: ThPause[] | undefined): ThPause | undefined => {
    const list = pauses ?? [];
    for (let index = list.length - 1; index >= 0; index--) {
        if (!list[index].end) {
            return list[index];
        }
    }
    return undefined;
};

export interface ThSubtask {
    id: string;
    title: string;
    done: boolean;
    /** 子任务自己的截止日期（YYYY-MM-DD） */
    due?: ISODate;
    /** 子任务优先级：1 低 / 2 中 / 3 高；未设置时省略 */
    priority?: ThPriority;
    /** 子任务预计耗时（分钟，1..1440） */
    estimate?: number;
    /** 子任务标签 */
    tags?: string[];
    /** 子任务备注 */
    notes?: string;
    /** 子任务累计完成的番茄钟个数（v0.12，单独用番茄钟专注这个子任务时累计） */
    pomodoros?: number;
    /** 子任务累计专注分钟数（v0.12） */
    focusMinutes?: number;
    /** 子任务预计番茄数（v0.12 子任务番茄钟设置） */
    pomodoroPlan?: number;
    /** 子任务单次专注时长（分钟，v0.12）；未设置时依次跟随父任务、全局设置 */
    pomodoroFocusMinutes?: number;
}

/**
 * 自定义块持久化的全部数据，以单行 JSON 存在块的 content 里。
 * 任务：done/doneAt/due/priority/subtasks 有效；带 repeat 的任务每次完成记录到 history 并把 due 推到下一次。
 * 习惯：repeat 必填（默认每天），history 是打卡日期集合。
 */
export interface ThData {
    v: 1;
    kind: ThKind;
    title: string;
    created?: ISODate;
    done?: boolean;
    /** 任务状态（不重复的任务会有；旧数据按 done 推导） */
    status?: ThTaskStatus;
    doneAt?: ISODate;
    prevDue?: ISODate;
    due?: ISODate;
    /** 任务单独提醒时间（HH:mm，24 小时制）；留空则沿用飞书提醒设置里的每天提醒时间 */
    remindTime?: string;
    priority?: ThPriority;
    /** 任务预计耗时（分钟），P1 */
    estimate?: number;
    tags?: string[];
    subtasks?: ThSubtask[];
    repeat?: ThRepeat | null;
    history?: ISODate[];
    /** 数量型习惯的目标（P1） */
    quantity?: ThQuantity;
    /** 数量型习惯每天记录的实际值，键为 ISO 日期 */
    values?: Record<ISODate, number>;
    /** 主动跳过的日期（重复任务为被跳过的到期日，习惯为跳过的当天） */
    skips?: ISODate[];
    /** 暂停区间（习惯）：暂停期间不算缺卡、不破坏连续 */
    pauses?: ThPause[];
    /** 操作日志（完成、取消、打卡、延期、跳过、暂停、状态、修改、番茄钟专注） */
    log?: ThLogEntry[];
    /** 任务累计完成的番茄钟个数（v0.8） */
    pomodoros?: number;
    /** 任务累计专注分钟数（v0.8） */
    focusMinutes?: number;
    /** 任务预计番茄数（v0.8.1 块内番茄钟设置） */
    pomodoroPlan?: number;
    /** 任务单次专注时长（分钟，v0.8.1 块内番茄钟设置）；未设置时跟随全局设置 */
    pomodoroFocusMinutes?: number;
    /** 任务所属项目 ID（v0.13 项目管理）；项目定义保存在插件设置中 */
    projectId?: string;
    /** 任务开始日期（甘特图排期）；未设置时按截止日期当天显示 */
    start?: ISODate;
    /** 前置任务 ID 列表（必须先完成这些任务才能开始当前任务） */
    dependsOn?: string[];
}

export const DEPENDENCY_LIMIT = 20;

/** 规整前置任务 ID 列表：去空、去重、限制数量。 */
export const normalizeDependencyIds = (input: unknown): string[] => {
    if (!Array.isArray(input)) {
        return [];
    }
    const seen = new Set<string>();
    const ids: string[] = [];
    for (const item of input) {
        if (typeof item !== "string") {
            continue;
        }
        const id = item.trim();
        if (!id || seen.has(id)) {
            continue;
        }
        seen.add(id);
        ids.push(id);
        if (ids.length >= DEPENDENCY_LIMIT) {
            break;
        }
    }
    return ids;
};

export const defaultRepeatFor = (kind: ThKind): ThRepeat | null =>
    kind === "habit" ? {freq: "daily", interval: 1} : null;

export const normalizeRepeat = (input: unknown, anchor: ISODate): ThRepeat | null => {
    if (!input || typeof input !== "object") {
        return null;
    }
    const raw = input as Record<string, unknown>;
    const intervalRaw = Number(raw.interval);
    const interval = Number.isFinite(intervalRaw) ? Math.min(999, Math.max(1, Math.floor(intervalRaw))) : 1;
    const skipHolidays = raw.skipHolidays === true;
    if (raw.freq === "workday") {
        return {freq: "workday", interval: 1};
    }
    if (raw.freq === "daily") {
        return {freq: "daily", interval, ...(skipHolidays ? {skipHolidays: true} : {})};
    }
    if (raw.freq === "weekly") {
        const source = Array.isArray(raw.weekdays) ? raw.weekdays : [];
        let weekdays = source
            .map(Number)
            .filter((value) => Number.isInteger(value) && value >= 1 && value <= 7);
        weekdays = Array.from(new Set(weekdays)).sort((a, b) => a - b);
        if (weekdays.length === 0) {
            weekdays = [weekdayISO(anchor)];
        }
        return {freq: "weekly", interval, weekdays, ...(skipHolidays ? {skipHolidays: true} : {})};
    }
    if (raw.freq === "monthly") {
        const dayRaw = Number(raw.day);
        const day = Number.isInteger(dayRaw) && dayRaw >= 1 && dayRaw <= 31
            ? dayRaw
            : Math.min(31, Math.max(1, Number(anchor.slice(8, 10))));
        return {freq: "monthly", interval, day, ...(skipHolidays ? {skipHolidays: true} : {})};
    }
    if (raw.freq === "yearly") {
        const monthRaw = Number(raw.month);
        const month = Number.isInteger(monthRaw) && monthRaw >= 1 && monthRaw <= 12
            ? monthRaw
            : Math.min(12, Math.max(1, monthOf(anchor)));
        const dayRaw = Number(raw.day);
        const day = Number.isInteger(dayRaw) && dayRaw >= 1 && dayRaw <= 31
            ? dayRaw
            : Math.min(31, Math.max(1, dayOf(anchor)));
        return {freq: "yearly", interval, month, day};
    }
    if (raw.freq === "weeklyCount") {
        const countRaw = Number(raw.count);
        const count = Number.isFinite(countRaw) ? Math.min(7, Math.max(1, Math.floor(countRaw))) : 3;
        return {freq: "weeklyCount", interval: 1, count};
    }
    if (raw.freq === "monthlyCount") {
        const countRaw = Number(raw.count);
        const count = Number.isFinite(countRaw) ? Math.min(31, Math.max(1, Math.floor(countRaw))) : 10;
        return {freq: "monthlyCount", interval: 1, count};
    }
    return null;
};

export const normalizeSkips = (input: unknown): ISODate[] => {
    if (!Array.isArray(input)) {
        return [];
    }
    const set = new Set<string>();
    for (const item of input) {
        if (isValidISO(item)) {
            set.add(item);
        }
    }
    return Array.from(set).sort();
};

export const normalizePauses = (input: unknown): ThPause[] => {
    if (!Array.isArray(input)) {
        return [];
    }
    const pauses: ThPause[] = [];
    for (const item of input) {
        if (!item || typeof item !== "object") {
            continue;
        }
        const raw = item as Record<string, unknown>;
        if (!isValidISO(raw.start)) {
            continue;
        }
        const pause: ThPause = {start: raw.start};
        if (isValidISO(raw.end) && raw.end >= raw.start) {
            pause.end = raw.end;
        }
        pauses.push(pause);
    }
    pauses.sort((a, b) => a.start.localeCompare(b.start));
    return pauses;
};

export const normalizeLog = (input: unknown): ThLogEntry[] => {
    if (!Array.isArray(input)) {
        return [];
    }
    const log: ThLogEntry[] = [];
    for (const item of input) {
        if (!item || typeof item !== "object") {
            continue;
        }
        const raw = item as Record<string, unknown>;
        if (!isValidISO(raw.d) || typeof raw.op !== "string" || !LOG_OPS.includes(raw.op as ThLogOp)) {
            continue;
        }
        const entry: ThLogEntry = {d: raw.d, op: raw.op as ThLogOp};
        if (typeof raw.from === "string" && raw.from) {
            entry.from = raw.from;
        }
        if (typeof raw.to === "string" && raw.to) {
            entry.to = raw.to;
        }
        log.push(entry);
    }
    return log.length > LOG_LIMIT ? log.slice(log.length - LOG_LIMIT) : log;
};

export const normalizeTags = (input: unknown): string[] => {
    if (!Array.isArray(input)) {
        return [];
    }
    const seen = new Set<string>();
    const tags: string[] = [];
    for (const item of input) {
        if (typeof item !== "string") {
            continue;
        }
        const tag = item.trim().replace(/^#+/, "").trim();
        if (!tag || seen.has(tag)) {
            continue;
        }
        seen.add(tag);
        tags.push(tag);
    }
    return tags;
};

/** 预计耗时：分钟，1..1440；0 / 空 / 非法返回 undefined。 */
const normalizeFocusStat = (input: unknown, max: number): number | undefined => {
    const value = Number(input);
    if (!Number.isFinite(value) || value <= 0) {
        return undefined;
    }
    return Math.min(max, Math.max(1, Math.round(value)));
};

export const normalizeEstimate = (input: unknown): number | undefined => {
    if (input === null || input === undefined || input === "") {
        return undefined;
    }
    const value = Number(input);
    if (!Number.isFinite(value) || value <= 0) {
        return undefined;
    }
    return Math.min(1440, Math.max(1, Math.round(value)));
};

const roundValue = (value: number): number => Math.round(value * 100) / 100;

export const normalizeQuantity = (input: unknown): ThQuantity | undefined => {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        return undefined;
    }
    const raw = input as Record<string, unknown>;
    const targetRaw = Number(raw.target);
    if (!Number.isFinite(targetRaw) || targetRaw <= 0) {
        return undefined;
    }
    const target = Math.min(1_000_000, Math.max(0.01, roundValue(targetRaw)));
    const quantity: ThQuantity = {target};
    if (typeof raw.unit === "string") {
        const unit = raw.unit.trim().slice(0, 12);
        if (unit) {
            quantity.unit = unit;
        }
    }
    const stepRaw = Number(raw.step);
    if (Number.isFinite(stepRaw) && stepRaw > 0) {
        quantity.step = Math.min(target, Math.max(0.01, roundValue(stepRaw)));
    }
    return quantity;
};

export const normalizeValues = (input: unknown): Record<ISODate, number> | undefined => {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        return undefined;
    }
    const raw = input as Record<string, unknown>;
    const values: Record<ISODate, number> = {};
    for (const [key, item] of Object.entries(raw)) {
        if (!isValidISO(key)) {
            continue;
        }
        const value = Number(item);
        if (!Number.isFinite(value) || value <= 0) {
            continue;
        }
        values[key] = Math.min(1_000_000, roundValue(value));
    }
    return Object.keys(values).length > 0 ? values : undefined;
};

/** 数量型习惯未设置 step 时的默认步长：大目标取 10%，小目标取 1。 */
export const defaultQuantityStep = (quantity: ThQuantity | undefined): number => {
    if (!quantity) {
        return 1;
    }
    if (quantity.step && quantity.step > 0) {
        return quantity.step;
    }
    if (quantity.target >= 100) {
        return Math.max(1, Math.round(quantity.target / 10));
    }
    if (quantity.target >= 10) {
        return Math.max(1, Math.round(quantity.target / 10));
    }
    return 1;
};

export const isQuantityHabit = (data: ThData): boolean =>
    data.kind === "habit" && Boolean(data.quantity && data.quantity.target > 0);

let fallbackSubtaskSeq = 0;
const fallbackSubtaskId = (): string => `s${Date.now().toString(36)}${(fallbackSubtaskSeq++).toString(36)}`;
/** 子任务备注长度上限，避免单行块内容被超长备注撑爆。 */
export const SUBTASK_NOTES_MAX = 1000;
const normalizeSubtaskPriority = (input: unknown): ThPriority | undefined => {
    const value = Number(input);
    return Number.isInteger(value) && value >= 1 && value <= 3 ? value as ThPriority : undefined;
};
const normalizeSubtaskNotes = (input: unknown): string | undefined => {
    if (typeof input !== "string") {
        return undefined;
    }
    const text = input.trim().slice(0, SUBTASK_NOTES_MAX);
    return text || undefined;
};

export const normalizeSubtasks = (input: unknown, makeId: () => string = fallbackSubtaskId): ThSubtask[] => {
    if (!Array.isArray(input)) {
        return [];
    }
    const seen = new Set<string>();
    const subtasks: ThSubtask[] = [];
    for (const item of input) {
        if (!item || typeof item !== "object") {
            continue;
        }
        const raw = item as Record<string, unknown>;
        const title = typeof raw.title === "string" ? raw.title.trim() : "";
        if (!title) {
            continue;
        }
        let id = typeof raw.id === "string" && raw.id ? raw.id : makeId();
        if (seen.has(id)) {
            id = makeId();
        }
        seen.add(id);
        const subtask: ThSubtask = {id, title, done: Boolean(raw.done)};
        if (isValidISO(raw.due)) {
            subtask.due = raw.due;
        }
        const priority = normalizeSubtaskPriority(raw.priority);
        if (priority) {
            subtask.priority = priority;
        }
        const estimate = normalizeEstimate(raw.estimate);
        if (estimate) {
            subtask.estimate = estimate;
        }
        const tags = normalizeTags(raw.tags);
        if (tags.length > 0) {
            subtask.tags = tags;
        }
        const notes = normalizeSubtaskNotes(raw.notes);
        if (notes) {
            subtask.notes = notes;
        }
        const pomodoros = normalizeFocusStat(raw.pomodoros, 100_000);
        if (pomodoros) {
            subtask.pomodoros = pomodoros;
        }
        const focusMinutes = normalizeFocusStat(raw.focusMinutes, 10_000_000);
        if (focusMinutes) {
            subtask.focusMinutes = focusMinutes;
        }
        const pomodoroPlan = normalizeFocusStat(raw.pomodoroPlan, 999);
        if (pomodoroPlan) {
            subtask.pomodoroPlan = pomodoroPlan;
        }
        const pomodoroFocusMinutes = normalizeFocusStat(raw.pomodoroFocusMinutes, 180);
        if (pomodoroFocusMinutes) {
            subtask.pomodoroFocusMinutes = pomodoroFocusMinutes;
        }
        subtasks.push(subtask);
    }
    return subtasks;
};

/** 把任意输入规整为合法数据；总是返回新对象。 */
export const normalizeData = (
    input: unknown,
    fallbackKind: ThKind,
    today: ISODate = todayISO(),
    makeId: () => string = fallbackSubtaskId,
): ThData => {
    const raw = input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : {};
    const kind: ThKind = raw.kind === "habit" || raw.kind === "task" ? raw.kind : fallbackKind;
    const created = isValidISO(raw.created) ? raw.created : undefined;
    const anchor = created || today;

    const historySet = new Set<string>();
    if (Array.isArray(raw.history)) {
        for (const item of raw.history) {
            if (isValidISO(item)) {
                historySet.add(item);
            }
        }
    }
    const tags = normalizeTags(raw.tags);
    const subtasks = normalizeSubtasks(raw.subtasks, makeId);
    const estimate = kind === "task" ? normalizeEstimate(raw.estimate) : undefined;
    const quantity = kind === "habit" ? normalizeQuantity(raw.quantity) : undefined;
    const values = quantity ? normalizeValues(raw.values) : undefined;
    if (quantity && values) {
        // 数量型习惯：有实际值的日期以实际值是否达标为准，保持 history 与 values 一致
        for (const [day, value] of Object.entries(values)) {
            if (value >= quantity.target) {
                historySet.add(day);
            } else {
                historySet.delete(day);
            }
        }
    }
    const normalizedHistory = Array.from(historySet).sort();
    const skips = normalizeSkips(raw.skips);
    const pauses = normalizePauses(raw.pauses);
    const log = normalizeLog(raw.log);
    let repeat = normalizeRepeat(raw.repeat, anchor);
    if (kind === "habit" && !repeat) {
        repeat = {freq: "daily", interval: 1};
    }
    // 任务不支持「每周/每月 N 次」这种只适合习惯的柔性周期，回退成固定日程
    if (kind === "task" && repeat && isCountBasedRule(repeat)) {
        repeat = repeat.freq === "weeklyCount"
            ? {freq: "weekly", interval: 1, weekdays: [weekdayISO(anchor)]}
            : {freq: "monthly", interval: 1, day: dayOf(anchor)};
    }

    const data: ThData = {
        v: DATA_VERSION,
        kind,
        title: typeof raw.title === "string" ? raw.title.trim() : "",
    };
    if (created) {
        data.created = created;
    }
    if (kind === "task") {
        if (repeat) {
            data.done = false;
            if (isValidISO(raw.prevDue)) {
                data.prevDue = raw.prevDue;
            }
            const due = isValidISO(raw.due) ? raw.due : undefined;
            if (due) {
                data.due = due;
            }
            if (isValidISO(raw.doneAt)) {
                data.doneAt = raw.doneAt;
            }
        } else {
            const status: ThTaskStatus = isTaskStatus(raw.status)
                ? raw.status
                : (raw.done ? "done" : "todo");
            data.status = status;
            data.done = status === "done";
            if (data.done && isValidISO(raw.doneAt)) {
                data.doneAt = raw.doneAt;
            }
            if (isValidISO(raw.due)) {
                data.due = raw.due;
            }
        }
        const remindTime = normalizeRemindTime(raw.remindTime);
        if (data.due && remindTime) {
            data.remindTime = remindTime;
        }
        const priorityRaw = Number(raw.priority);
        data.priority = Number.isInteger(priorityRaw) && priorityRaw >= 0 && priorityRaw <= 3
            ? priorityRaw as ThPriority
            : 0;
        if (estimate) {
            data.estimate = estimate;
        }
        const pomodoros = normalizeFocusStat(raw.pomodoros, 100_000);
        if (pomodoros) {
            data.pomodoros = pomodoros;
        }
        const focusMinutes = normalizeFocusStat(raw.focusMinutes, 10_000_000);
        if (focusMinutes) {
            data.focusMinutes = focusMinutes;
        }
        const pomodoroPlan = normalizeFocusStat(raw.pomodoroPlan, 999);
        if (pomodoroPlan) {
            data.pomodoroPlan = pomodoroPlan;
        }
        const pomodoroFocusMinutes = normalizeFocusStat(raw.pomodoroFocusMinutes, 180);
        if (pomodoroFocusMinutes) {
            data.pomodoroFocusMinutes = pomodoroFocusMinutes;
        }
        const projectId = typeof raw.projectId === "string" ? raw.projectId.trim().slice(0, 80) : "";
        if (projectId) {
            data.projectId = projectId;
        }
        if (isValidISO(raw.start)) {
            data.start = raw.start;
        }
        const dependsOn = normalizeDependencyIds(raw.dependsOn);
        if (dependsOn.length > 0) {
            data.dependsOn = dependsOn;
        }
    }
    if (quantity) {
        data.quantity = quantity;
        if (values) {
            data.values = values;
        }
    }
    if (tags.length > 0) {
        data.tags = tags;
    }
    if (subtasks.length > 0) {
        data.subtasks = subtasks;
    }
    data.repeat = repeat;
    if (normalizedHistory.length > 0) {
        data.history = normalizedHistory;
    }
    if (skips.length > 0) {
        data.skips = skips;
    }
    if (pauses.length > 0) {
        data.pauses = pauses;
    }
    if (log.length > 0) {
        data.log = log;
    }
    return data;
};

export const createData = (
    kind: ThKind,
    title: string,
    today: ISODate = todayISO(),
    init: Partial<ThData> = {},
): ThData => normalizeData({
    v: DATA_VERSION,
    kind,
    title,
    created: today,
    ...init,
}, kind, today);

/** 解析自定义块原始 content；raw 为空是合法的（视为刚插入的空块）。 */
export const parseBlockContent = (
    raw: string,
    blockType: string,
    today: ISODate = todayISO(),
): {data: ThData; valid: boolean} => {
    const fallbackKind: ThKind = blockType === "habit" ? "habit" : "task";
    const text = String(raw ?? "").trim();
    if (!text) {
        return {data: normalizeData({kind: fallbackKind}, fallbackKind, today), valid: true};
    }
    try {
        const parsed: unknown = JSON.parse(text);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            throw new Error("not an object");
        }
        const record = parsed as Record<string, unknown>;
        if (record.kind !== "task" && record.kind !== "habit") {
            throw new Error("missing kind");
        }
        return {data: normalizeData(record, fallbackKind, today), valid: true};
    } catch {
        return {
            data: normalizeData({
                kind: fallbackKind,
                title: text.length > 60 ? `${text.slice(0, 60)}…` : text,
            }, fallbackKind, today),
            valid: false,
        };
    }
};

/** 从 SQL 查询到的自定义块 content 中识别出本插件的数据；不是本插件的数据返回 null。 */
export const extractPluginData = (content: string, today: ISODate = todayISO()): ThData | null => {
    const text = String(content ?? "").trim();
    if (!text.startsWith("{")) {
        return null;
    }
    try {
        const parsed: unknown = JSON.parse(text);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            return null;
        }
        const record = parsed as Record<string, unknown>;
        if (record.kind !== "task" && record.kind !== "habit") {
            return null;
        }
        return normalizeData(record, record.kind, today);
    } catch {
        return null;
    }
};

export const serializeData = (data: ThData, today: ISODate = todayISO()): string =>
    JSON.stringify(normalizeData(data, data.kind, today));