import {isChecked, isHabitPaused, isSkippedOn, isTaskPending} from "./actions";
import {addDays, type ISODate} from "./date";
import {normalizeRemindTime, type ThData} from "./model";

export type DesktopPermission = "granted" | "denied" | "default" | "unsupported";

export const DEFAULT_REMINDER_TIME = "09:00";
export const DEFAULT_REMINDER_LEAD_DAYS = 0;
export const MAX_REMINDER_LEAD_DAYS = 7;
export const DEFAULT_QUIET_HOURS_START = "22:00";
export const DEFAULT_QUIET_HOURS_END = "08:00";
export const REMINDER_SNOOZE_OPTIONS = [10, 60] as const;

export interface ReminderCounts {
    /** 今天到期或已逾期的待办任务数 */
    tasks: number;
    /** 其中已逾期的数量 */
    overdue: number;
    /** 其中今天到期的数量 */
    dueToday: number;
    /** 未来 N 天内（不含今天）到期的待办任务数 */
    upcoming: number;
    /** 今天还没打卡的活跃习惯数 */
    habits: number;
}

export interface TaskReminderItem {
    /** 同一次提醒的稳定标识：task:<id>:<due>:<remindTime> */
    key: string;
    id: string;
    title: string;
    due: ISODate;
    remindTime: string;
}

/** 本地持久化的提醒投递状态：delivered 记录已发过，snoozes 记录稍后提醒到期时间。 */
export interface ReminderRuntimeState {
    delivered: Record<string, number>;
    snoozes: Record<string, number>;
}

const CLOCK_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export const normalizeReminderTime = (input: unknown): string => {
    if (typeof input === "string" && CLOCK_RE.test(input.trim())) {
        return input.trim();
    }
    return DEFAULT_REMINDER_TIME;
};

/** 规范化 HH:mm 时钟；无效时返回调用方给的兜底值。 */
export const normalizeReminderClock = (input: unknown, fallback: string): string => {
    if (typeof input === "string" && CLOCK_RE.test(input.trim())) {
        return input.trim();
    }
    return fallback;
};

export const normalizeReminderLeadDays = (input: unknown): number => {
    const value = Number(input);
    if (!Number.isFinite(value)) {
        return DEFAULT_REMINDER_LEAD_DAYS;
    }
    return Math.max(0, Math.min(MAX_REMINDER_LEAD_DAYS, Math.round(value)));
};

/** 当前时间是否处于免打扰时段；支持跨午夜，开始和结束相同视为不生效。 */
export const isQuietHours = (time: string, start: string, end: string): boolean => {
    if (!CLOCK_RE.test(time)) {
        return false;
    }
    const from = normalizeReminderClock(start, DEFAULT_QUIET_HOURS_START);
    const to = normalizeReminderClock(end, DEFAULT_QUIET_HOURS_END);
    if (from === to) {
        return false;
    }
    if (from < to) {
        return time >= from && time < to;
    }
    return time >= from || time < to;
};

export const emptyReminderRuntimeState = (): ReminderRuntimeState => ({delivered: {}, snoozes: {}});

const normalizeTimestampMap = (input: unknown): Record<string, number> => {
    const result: Record<string, number> = {};
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        return result;
    }
    for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
        const timestamp = Number(value);
        if (key && Number.isFinite(timestamp) && timestamp > 0) {
            result[key] = timestamp;
        }
    }
    return result;
};

export const normalizeReminderRuntimeState = (input: unknown): ReminderRuntimeState => {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        return emptyReminderRuntimeState();
    }
    const raw = input as Record<string, unknown>;
    return {
        delivered: normalizeTimestampMap(raw.delivered),
        snoozes: normalizeTimestampMap(raw.snoozes),
    };
};

/** 清掉太久以前的状态，避免本地存储无限增长。 */
export const pruneReminderRuntimeState = (
    state: ReminderRuntimeState,
    nowMs: number,
    retentionMs = 14 * 24 * 60 * 60 * 1000,
): ReminderRuntimeState => {
    const floor = nowMs - retentionMs;
    const keep = (map: Record<string, number>): Record<string, number> => {
        const result: Record<string, number> = {};
        for (const [key, timestamp] of Object.entries(map)) {
            if (timestamp >= floor) {
                result[key] = timestamp;
            }
        }
        return result;
    };
    return {delivered: keep(state.delivered), snoozes: keep(state.snoozes)};
};

export const dailyReminderKey = (today: ISODate): string => `daily:${today}`;

export const taskReminderKey = (id: string, due: ISODate, remindTime: string): string =>
    `task:${id}:${due}:${remindTime}`;

/** 某条提醒当前是否应该触发：未在稍后提醒冷却中，也没有发送过。 */
export const isReminderReady = (state: ReminderRuntimeState, key: string, nowMs: number): boolean => {
    const snoozeUntil = state.snoozes[key];
    if (typeof snoozeUntil === "number" && nowMs < snoozeUntil) {
        return false;
    }
    return typeof state.delivered[key] !== "number";
};

export const markReminderDelivered = (
    state: ReminderRuntimeState,
    key: string,
    nowMs: number,
): ReminderRuntimeState => {
    const snoozes = {...state.snoozes};
    delete snoozes[key];
    return {
        delivered: {...state.delivered, [key]: nowMs},
        snoozes,
    };
};

export const snoozeReminderState = (
    state: ReminderRuntimeState,
    key: string,
    minutes: number,
    nowMs: number,
): ReminderRuntimeState => {
    const safeMinutes = Math.max(1, Math.min(1440, Math.round(Number(minutes) || REMINDER_SNOOZE_OPTIONS[0])));
    const delivered = {...state.delivered};
    delete delivered[key];
    return {
        delivered,
        snoozes: {...state.snoozes, [key]: nowMs + safeMinutes * 60_000},
    };
};

/**
 * 收集今天需要单独到点提醒的待办任务。
 * 只有设置了 remindTime 且当天到期的任务才会进入单独提醒；未设置时仍由每日摘要覆盖。
 */
export const collectTaskReminders = (
    rows: {id?: string; data: ThData}[],
    today: ISODate,
    nowTime?: string,
): TaskReminderItem[] => {
    const result: TaskReminderItem[] = [];
    const seen = new Set<string>();
    for (const row of rows) {
        const data = row.data;
        if (data.kind !== "task" || !isTaskPending(data, today)) {
            continue;
        }
        if (!data.due || data.due !== today) {
            continue;
        }
        const remindTime = normalizeRemindTime(data.remindTime);
        if (!remindTime || (nowTime && remindTime > nowTime)) {
            continue;
        }
        const id = row.id || data.title || "";
        if (!id) {
            continue;
        }
        const key = taskReminderKey(id, data.due, remindTime);
        if (seen.has(key)) {
            continue;
        }
        seen.add(key);
        result.push({key, id, title: data.title || "", due: data.due, remindTime});
    }
    return result.sort((a, b) => a.remindTime.localeCompare(b.remindTime) || a.title.localeCompare(b.title));
};

/** 汇总当前需要桌面提醒的任务与习惯数量（纯函数，供定时提醒与测试使用）。 */
export const collectReminderCounts = (
    rows: {data: ThData}[],
    today: ISODate,
    leadDays = DEFAULT_REMINDER_LEAD_DAYS,
): ReminderCounts => {
    const counts: ReminderCounts = {tasks: 0, overdue: 0, dueToday: 0, upcoming: 0, habits: 0};
    const lead = normalizeReminderLeadDays(leadDays);
    const horizon = addDays(today, lead);
    for (const row of rows) {
        const data = row.data;
        if (data.kind === "task") {
            if (!isTaskPending(data, today)) {
                continue;
            }
            const due = data.due;
            if (!due) {
                continue;
            }
            if (due < today) {
                counts.overdue++;
            } else if (due === today) {
                counts.dueToday++;
            } else if (lead > 0 && due <= horizon) {
                counts.upcoming++;
            }
        } else if (!isChecked(data, today) && !isHabitPaused(data, today) && !isSkippedOn(data, today)) {
            counts.habits++;
        }
    }
    counts.tasks = counts.overdue + counts.dueToday;
    return counts;
};

export const hasReminderContent = (counts: ReminderCounts): boolean =>
    counts.tasks + counts.upcoming + counts.habits > 0;
