import {diffDays, type ISODate} from "../core/date";
import {repeatCount, repeatInterval} from "../core/recurrence";
import type {ThLogEntry, ThQuantity, ThRepeat, ThTaskStatus} from "../core/model";

export type TFunc = (key: string, fallback: string) => string;

export const fmt = (template: string, params: Record<string, string | number>): string =>
    template.replace(/\{(\w+)\}/g, (_, name: string) => (params[name] !== undefined ? String(params[name]) : `{${name}}`));

export const weekdayNames = (t: TFunc): string[] =>
    t("weekdaysShort", "一,二,三,四,五,六,日").split(",");

export const weekdayName = (isoWeekday: number, t: TFunc): string =>
    `${t("weekdayPrefix", "周")}${weekdayNames(t)[isoWeekday - 1] ?? ""}`;

export const shortDate = (iso: ISODate | undefined): string => (iso ? iso.slice(5) : "");

/** 预计耗时：30 分钟 / 1 小时 / 1 小时 30 分 */
export const minutesText = (minutes: number | undefined, t: TFunc): string => {
    const total = Math.max(0, Math.round(minutes ?? 0));
    if (total <= 0) {
        return "";
    }
    if (total < 60) {
        return fmt(t("minutesOnly", "{n} 分钟"), {n: total});
    }
    const hours = Math.floor(total / 60);
    const rest = total % 60;
    const hourPart = fmt(t("hoursOnly", "{n} 小时"), {n: hours});
    return rest === 0 ? hourPart : `${hourPart} ${fmt(t("minutesOnly", "{n} 分钟"), {n: rest})}`;
};

export const numberText = (value: number): string => {
    if (!Number.isFinite(value)) {
        return "0";
    }
    const rounded = Math.round(value * 100) / 100;
    return Number.isInteger(rounded) ? String(rounded) : String(rounded);
};

/** 数量型习惯目标 / 进度文案，例如「2000 ml」「1200 / 2000 ml」。 */
export const quantityText = (quantity: ThQuantity, value?: number): string => {
    const unit = quantity.unit ? ` ${quantity.unit}` : "";
    const target = `${numberText(quantity.target)}${unit}`;
    if (value === undefined) {
        return target;
    }
    return `${numberText(value)} / ${target}`;
};

export const percentText = (rate: number): string => `${Math.round(Math.max(0, Math.min(1, rate)) * 100)}%`;

export const repeatText = (rule: ThRepeat, t: TFunc): string => {
    if (rule.freq === "workday") {
        return t("repeatWorkday", "每个工作日");
    }
    if (rule.freq === "weeklyCount") {
        return fmt(t("repeatWeeklyCount", "每周 {n} 次"), {n: repeatCount(rule)});
    }
    if (rule.freq === "monthlyCount") {
        return fmt(t("repeatMonthlyCount", "每月 {n} 次"), {n: repeatCount(rule)});
    }
    const interval = repeatInterval(rule);
    const suffix = rule.skipHolidays ? ` · ${t("repeatSkipHolidaysSuffix", "跳过节假日")}` : "";
    if (rule.freq === "daily") {
        return (interval === 1
            ? t("repeatDaily", "每天")
            : fmt(t("repeatEveryDays", "每 {n} 天"), {n: interval})) + suffix;
    }
    if (rule.freq === "yearly") {
        const month = rule.month ?? 1;
        const day = rule.day ?? 1;
        return (interval === 1
            ? fmt(t("repeatYearlyDay", "每年 {m} 月 {d} 日"), {m: month, d: day})
            : fmt(t("repeatYearlyEvery", "每 {n} 年 · {m} 月 {d} 日"), {n: interval, m: month, d: day})) + suffix;
    }
    if (rule.freq === "weekly") {
        const weekdays = rule.weekdays && rule.weekdays.length > 0 ? rule.weekdays : [];
        const names = weekdays.map((value) => weekdayName(value, t)).join(t("weekdayJoin", "、"));
        return (interval === 1
            ? fmt(t("repeatWeeklyOn", "每周 {s}"), {s: names})
            : fmt(t("repeatWeeklyOnEvery", "每 {n} 周 · {s}"), {n: interval, s: names})) + suffix;
    }
    const day = rule.day ?? 1;
    if (day === 31) {
        return (interval === 1
            ? t("repeatMonthlyLast", "每月最后一天")
            : fmt(t("repeatMonthlyLastEvery", "每 {n} 个月 · 最后一天"), {n: interval})) + suffix;
    }
    return (interval === 1
        ? fmt(t("repeatMonthlyDay", "每月 {d} 日"), {d: day})
        : fmt(t("repeatMonthlyEvery", "每 {n} 个月 · {d} 日"), {n: interval, d: day})) + suffix;
};

export const statusText = (status: ThTaskStatus, t: TFunc): string => {
    switch (status) {
        case "doing":
            return t("statusDoing", "进行中");
        case "done":
            return t("statusDone", "已完成");
        case "cancelled":
            return t("statusCancelled", "已取消");
        default:
            return t("statusTodo", "待办");
    }
};

/** 连续/最佳的单位：按次数的习惯按「周 / 月」计，其余按「天」。 */
export const streakUnit = (rule: ThRepeat, t: TFunc): string => {
    if (rule.freq === "weeklyCount") {
        return t("unitWeeksShort", "周");
    }
    if (rule.freq === "monthlyCount") {
        return t("unitMonthsShort", "月");
    }
    if (rule.freq === "yearly") {
        return t("unitYearsShort", "年");
    }
    return t("unitDaysShort", "天");
};

export const streakText = (rule: ThRepeat, n: number, t: TFunc): string =>
    fmt(t("habitStreakUnit", "连续 {n} {unit}"), {n, unit: streakUnit(rule, t)});

export const bestStreakText = (rule: ThRepeat, n: number, t: TFunc): string =>
    fmt(t("habitBestUnit", "最佳 {n} {unit}"), {n, unit: streakUnit(rule, t)});

export const logText = (entry: ThLogEntry, t: TFunc): string => {
    const from = entry.from || "";
    const to = entry.to || "";
    switch (entry.op) {
        case "complete":
            return to
                ? fmt(t("logCompleteNext", "完成任务 · 下次 {date}"), {date: shortDate(to)})
                : t("logComplete", "完成任务");
        case "uncomplete":
            return t("logUncomplete", "取消完成");
        case "checkin":
            return to
                ? fmt(t("logCheckinValue", "完成打卡：{value}"), {value: to})
                : t("logCheckin", "打卡");
        case "uncheckin":
            return t("logUncheckin", "取消打卡");
        case "progress": {
            const fromText = from || "0";
            const toText = to || "0";
            return fmt(t("logProgress", "记录进度：{from} → {to}"), {from: fromText, to: toText});
        }
        case "postpone":
            return fmt(t("logPostpone", "延期：{from} → {to}"), {from: shortDate(from) || "—", to: shortDate(to)});
        case "skip":
            return to
                ? fmt(t("logSkipNext", "跳过本次：{from} → {to}"), {from: shortDate(from), to: shortDate(to)})
                : fmt(t("logSkipDate", "跳过 {date}"), {date: shortDate(from)});
        case "unskip":
            return t("logUnskip", "取消跳过");
        case "pause":
            return fmt(t("logPause", "暂停（自 {date}）"), {date: shortDate(from)});
        case "resume":
            return fmt(t("logResume", "恢复暂停（自 {date}）"), {date: shortDate(from)});
        case "status": {
            const fromText = from ? statusText(from as ThTaskStatus, t) : "";
            const toText = to ? statusText(to as ThTaskStatus, t) : "";
            return fmt(t("logStatus", "状态：{from} → {to}"), {from: fromText, to: toText});
        }
        case "edit":
            return t("logEdit", "修改内容");
        case "focus":
            return to
                ? fmt(t("logFocus", "番茄钟专注 {n} 分钟"), {n: to})
                : t("logFocusShort", "完成一个番茄钟");
        case "backfill":
            return to
                ? fmt(t("logBackfillValue", "补卡 {date}：{value}"), {date: shortDate(from) || "—", value: to})
                : fmt(t("logBackfill", "补卡 {date}"), {date: shortDate(from) || "—"});
        case "create":
            return t("logCreate", "创建");
        default:
            return entry.op;
    }
};

export const dueText = (due: ISODate, today: ISODate, t: TFunc): string => {
    const delta = diffDays(due, today);
    if (delta === 0) {
        return t("today", "今天");
    }
    if (delta === 1) {
        return t("tomorrow", "明天");
    }
    if (delta === -1) {
        return t("yesterday", "昨天");
    }
    if (delta < 0) {
        return fmt(t("overdueDays", "逾期 {n} 天"), {n: -delta});
    }
    return due.slice(0, 4) === today.slice(0, 4) ? due.slice(5) : due;
};

export const priorityText = (priority: number, t: TFunc): string => {
    switch (priority) {
        case 3:
            return t("priorityHigh", "高");
        case 2:
            return t("priorityMedium", "中");
        case 1:
            return t("priorityLow", "低");
        default:
            return t("priorityNone", "无优先级");
    }
};