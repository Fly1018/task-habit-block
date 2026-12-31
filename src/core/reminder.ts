import {isChecked, isHabitPaused, isSkippedOn, isTaskPending} from "./actions";
import {addDays, type ISODate} from "./date";
import type {ThData} from "./model";

export type DesktopPermission = "granted" | "denied" | "default" | "unsupported";

export const DEFAULT_REMINDER_TIME = "09:00";
export const DEFAULT_REMINDER_LEAD_DAYS = 0;
export const MAX_REMINDER_LEAD_DAYS = 7;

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

export const normalizeReminderTime = (input: unknown): string => {
    if (typeof input === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(input.trim())) {
        return input.trim();
    }
    return DEFAULT_REMINDER_TIME;
};

export const normalizeReminderLeadDays = (input: unknown): number => {
    const value = Number(input);
    if (!Number.isFinite(value)) {
        return DEFAULT_REMINDER_LEAD_DAYS;
    }
    return Math.max(0, Math.min(MAX_REMINDER_LEAD_DAYS, Math.round(value)));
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
