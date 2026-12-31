import {
    addDays,
    dayOf,
    daysInMonth,
    diffDays,
    monthOf,
    startOfWeek,
    weekdayISO,
    yearOf,
    type ISODate,
} from "./date";
import {isCNHoliday, isCNWorkday} from "./holidays";
import {isCountBasedRule, type ThRepeat} from "./model";

const MAX_SCAN_DAYS = 366 * 10;

export const repeatInterval = (rule: ThRepeat): number =>
    Number.isFinite(rule.interval) && rule.interval >= 1 ? Math.floor(rule.interval) : 1;

/** 按次数重复（每周 N 次 / 每月 N 次）每个周期要完成的次数。 */
export const repeatCount = (rule: ThRepeat): number => {
    if (rule.freq === "weeklyCount") {
        const value = Number(rule.count);
        return Number.isFinite(value) ? Math.min(7, Math.max(1, Math.floor(value))) : 3;
    }
    if (rule.freq === "monthlyCount") {
        const value = Number(rule.count);
        return Number.isFinite(value) ? Math.min(31, Math.max(1, Math.floor(value))) : 10;
    }
    return 1;
};

/**
 * date 是否落在规则的日程上。anchor 是规则起点（首次创建/首次到期日），
 * 用于「每 N 天 / 每 N 周 / 每 N 个月」的相位。date 早于 anchor 一律不算。
 * 「每周 N 次 / 每月 N 次」没有固定日程日，这里一律返回 false（由 stats 按周期统计）。
 */
export const isScheduledOn = (rule: ThRepeat, date: ISODate, anchor: ISODate): boolean => {
    if (isCountBasedRule(rule)) {
        return false;
    }
    if (date < anchor) {
        return false;
    }
    if (rule.freq === "workday") {
        return isCNWorkday(date);
    }
    if (rule.skipHolidays && isCNHoliday(date)) {
        return false;
    }
    const interval = repeatInterval(rule);
    if (rule.freq === "daily") {
        return diffDays(date, anchor) % interval === 0;
    }
    if (rule.freq === "weekly") {
        const weekdays = rule.weekdays && rule.weekdays.length > 0 ? rule.weekdays : [weekdayISO(anchor)];
        if (!weekdays.includes(weekdayISO(date))) {
            return false;
        }
        const weeks = Math.floor(diffDays(startOfWeek(date), startOfWeek(anchor)) / 7);
        return weeks >= 0 && weeks % interval === 0;
    }
    if (rule.freq === "yearly") {
        const years = yearOf(date) - yearOf(anchor);
        if (years < 0 || years % interval !== 0) {
            return false;
        }
        const month = yearlyMonth(rule, anchor);
        if (monthOf(date) !== month) {
            return false;
        }
        return dayOf(date) === yearlyDay(rule, anchor, yearOf(date));
    }
    const targetDay = rule.freq === "monthly"
        ? (rule.day && rule.day >= 1 ? Math.min(rule.day, 31) : dayOf(anchor))
        : dayOf(anchor);
    const months = (yearOf(date) - yearOf(anchor)) * 12 + (monthOf(date) - monthOf(anchor));
    if (months < 0 || months % interval !== 0) {
        return false;
    }
    const expected = Math.min(targetDay, daysInMonth(yearOf(date), monthOf(date)));
    return dayOf(date) === expected;
};

const yearlyMonth = (rule: ThRepeat, anchor: ISODate): number => {
    const month = Number(rule.month);
    return Number.isInteger(month) && month >= 1 && month <= 12 ? month : monthOf(anchor);
};

const yearlyDay = (rule: ThRepeat, anchor: ISODate, year: number): number => {
    const month = yearlyMonth(rule, anchor);
    const raw = Number(rule.day);
    const day = Number.isInteger(raw) && raw >= 1 && raw <= 31 ? raw : dayOf(anchor);
    return Math.min(day, daysInMonth(year, month));
};

const yearlyOccurrenceInYear = (rule: ThRepeat, anchor: ISODate, year: number): ISODate => {
    const month = yearlyMonth(rule, anchor);
    const day = yearlyDay(rule, anchor, year);
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
};

const nextYearlyOccurrence = (rule: ThRepeat, after: ISODate, anchor: ISODate): ISODate => {
    const interval = repeatInterval(rule);
    const anchorYear = yearOf(anchor);
    let step = Math.max(0, Math.ceil((yearOf(after) - anchorYear) / interval));
    let year = anchorYear + step * interval;
    let candidate = yearlyOccurrenceInYear(rule, anchor, year);
    while (candidate <= after || candidate < anchor) {
        step += 1;
        year = anchorYear + step * interval;
        candidate = yearlyOccurrenceInYear(rule, anchor, year);
    }
    return candidate;
};

const prevYearlyOccurrence = (rule: ThRepeat, before: ISODate, anchor: ISODate): ISODate | null => {
    const interval = repeatInterval(rule);
    const anchorYear = yearOf(anchor);
    let step = Math.floor((yearOf(before) - anchorYear) / interval);
    while (step >= 0) {
        const year = anchorYear + step * interval;
        const candidate = yearlyOccurrenceInYear(rule, anchor, year);
        if (candidate < before) {
            return candidate >= anchor ? candidate : null;
        }
        step -= 1;
    }
    return null;
};

/** 严格晚于 after 的下一个日程日；十年内找不到时返回 after。 */
export const nextOccurrence = (rule: ThRepeat, after: ISODate, anchor: ISODate): ISODate => {
    if (isCountBasedRule(rule)) {
        return after;
    }
    if (rule.freq === "yearly") {
        return nextYearlyOccurrence(rule, after, anchor);
    }
    let cursor = addDays(after, 1);
    for (let i = 0; i < MAX_SCAN_DAYS; i++) {
        if (isScheduledOn(rule, cursor, anchor)) {
            return cursor;
        }
        cursor = addDays(cursor, 1);
    }
    return after;
};

/** 严格早于 before 的上一个日程日；早于 anchor 或十年内找不到时返回 null。 */
export const prevOccurrence = (rule: ThRepeat, before: ISODate, anchor: ISODate): ISODate | null => {
    if (isCountBasedRule(rule)) {
        return null;
    }
    if (rule.freq === "yearly") {
        return prevYearlyOccurrence(rule, before, anchor);
    }
    let cursor = addDays(before, -1);
    for (let i = 0; i < MAX_SCAN_DAYS; i++) {
        if (cursor < anchor) {
            return null;
        }
        if (isScheduledOn(rule, cursor, anchor)) {
            return cursor;
        }
        cursor = addDays(cursor, -1);
    }
    return null;
};

/** [from, to] 闭区间内的全部日程日（升序）。 */
export const occurrencesBetween = (rule: ThRepeat, anchor: ISODate, from: ISODate, to: ISODate): ISODate[] => {
    const result: ISODate[] = [];
    if (isCountBasedRule(rule)) {
        return result;
    }
    let cursor = from < anchor ? anchor : from;
    while (cursor <= to) {
        if (isScheduledOn(rule, cursor, anchor)) {
            result.push(cursor);
        }
        cursor = addDays(cursor, 1);
    }
    return result;
};