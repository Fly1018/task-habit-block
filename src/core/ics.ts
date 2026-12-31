import {
    isChecked,
    isHabitPaused,
    isSkippedOn,
    isTaskPending,
} from "./actions";
import {addDays, diffDays, isValidISO, type ISODate} from "./date";
import {
    isCountBasedRule,
    isQuantityHabit,
    type ThData,
    type ThPriority,
    type ThRepeat,
} from "./model";
import {isScheduledOn} from "./recurrence";
import {anchorOf, periodEndOf, periodStartOf, rangeStats} from "./stats";

/** 可以被导出为日历事件的最小行结构，DashboardRow 天然满足。 */
export interface IcsSourceRow {
    id: string;
    data: ThData;
    sourceName?: string;
    /** standalone 任务没有思源块链接（v0.25） */
    storage?: "doc" | "standalone";
}

export interface IcsBuildOptions {
    /** 用于 DTSTAMP，测试可注入固定时间 */
    now?: Date;
    calendarName?: string;
    timezone?: string;
    /** 每天几点提醒，HH:MM，默认 09:00 */
    reminderTime?: string;
    /** 提前多少分钟提醒，0 表示准点，默认 15 */
    leadMinutes?: number;
    /** 习惯提醒向后生成多少天，默认 14 */
    horizonDays?: number;
    includeTasks?: boolean;
    includeHabits?: boolean;
    taskDurationMinutes?: number;
    habitDurationMinutes?: number;
}

export interface IcsBuildResult {
    ics: string;
    eventCount: number;
    taskCount: number;
    habitCount: number;
    firstDate?: ISODate;
    lastDate?: ISODate;
}

/** 思源内置 S3 的脱敏只读摘要（不含 Secret）。 */
export interface BuiltinS3Summary {
    /** 是否已完成读取（可能尚未读取思源配置） */
    loaded: boolean;
    /** Endpoint / Bucket / Region / AccessKey / SecretKey 是否齐全 */
    configured: boolean;
    bucket: string;
    endpoint: string;
    region: string;
    pathStyle: boolean;
    /** AccessKey ID 的掩码提示，仅用于界面展示 */
    accessKeyHint: string;
    secretConfigured: boolean;
}

/** 插件与 Dashboard 共享的订阅状态。 */
export interface IcsFeedStatus {
    /** 手机日历订阅链接（http/https）；云存储未配置完整时为空 */
    link: string;
    /** 供 iOS 一键订阅的 webcal:// 链接 */
    webcalLink: string;
    /** 当前托管方式 */
    storage: "builtin" | "custom";
    /** 托管配置是否完整 */
    cloudConfigured: boolean;
    /** 思源内置 S3 配置摘要（任意托管模式下都会返回，供设置弹窗动态展示） */
    builtinS3?: BuiltinS3Summary;
    /** 最近一次生成时间（毫秒时间戳） */
    updatedAt?: number;
    /** 下一次定时自动上传时间（毫秒时间戳）；关闭定时自动上传时为空（v0.28） */
    nextAutoUploadAt?: number;
    eventCount: number;
    taskCount: number;
    habitCount: number;
    error?: string;
}

interface EventDraft {
    start: Date;
    uid: string;
    summary: string;
    description: string[];
    date: ISODate;
    rowId: string;
    sourceName?: string;
    priority?: ThPriority;
    categories?: string[];
    transparent: boolean;
    durationMinutes?: number;
}

const ICS_UID_DOMAIN = "siyuan-task-habit-block";
const DEFAULT_REMINDER_TIME = "09:00";
const DEFAULT_HORIZON_DAYS = 14;
const DEFAULT_LEAD_MINUTES = 15;
const DEFAULT_TASK_DURATION = 30;
const DEFAULT_HABIT_DURATION = 20;
const MAX_TASK_DURATION = 480;
const MAX_HABIT_DURATION = 180;

/** 把多行文本按 RFC 5545 规则转义为 ICS TEXT 值。 */
export const escapeIcsText = (value: string): string =>
    String(value ?? "")
        .replace(/\\/g, "\\\\")
        .replace(/\r\n|\r|\n/g, "\\n")
        .replace(/;/g, "\\;")
        .replace(/,/g, "\\,");

/** 将 HH:MM 解析为当天分钟数；非法值回退 09:00。 */
export const parseIcsTime = (value: string | undefined): number => {
    const match = /^(\d{1,2}):(\d{2})$/.exec(String(value ?? "").trim());
    if (!match) {
        return 9 * 60;
    }
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
        return 9 * 60;
    }
    return hour * 60 + minute;
};

export const formatIcsTime = (minutes: number): string => {
    const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(minutes)));
    return `${String(Math.floor(clamped / 60)).padStart(2, "0")}:${String(clamped % 60).padStart(2, "0")}`;
};

const pad2 = (value: number): string => String(value).padStart(2, "0");

/** 本地墙上时间 -> ICS UTC 时间（YYYYMMDDTHHMMSSZ）。 */
export const icsUtcStamp = (date: Date): string =>
    `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`;

/** 按 RFC 5545 的 75 字节折行；不会拆开多字节字符，续行以一个空格开头。 */
export const foldIcsLine = (line: string, maxBytes = 75): string => {
    const encoder = new TextEncoder();
    const parts: string[] = [];
    let current = "";
    let bytes = 0;
    let limit = maxBytes;
    for (const char of line) {
        const size = encoder.encode(char).length;
        if (bytes + size > limit && current) {
            parts.push(current);
            current = char;
            bytes = size;
            // 续行开头的空格也占 1 字节
            limit = Math.max(1, maxBytes - 1);
        } else {
            current += char;
            bytes += size;
        }
    }
    parts.push(current);
    return parts.join("\r\n ");
};

const localDateTime = (date: ISODate, minutes: number): Date => {
    const year = Number(date.slice(0, 4));
    const month = Number(date.slice(5, 7)) - 1;
    const day = Number(date.slice(8, 10));
    const hour = Math.floor(minutes / 60);
    const minute = minutes % 60;
    return new Date(year, month, day, hour, minute, 0, 0);
};

const clampDuration = (value: number | undefined, fallback: number, max: number): number => {
    const minutes = Number(value);
    if (!Number.isFinite(minutes) || minutes <= 0) {
        return fallback;
    }
    return Math.max(5, Math.min(max, Math.round(minutes)));
};

const sanitizeUidPart = (value: string): string =>
    String(value ?? "").replace(/[^A-Za-z0-9_-]/g, "") || "item";

const dueTextZh = (priority: ThPriority | undefined): string => {
    if (priority === 3) {
        return "高";
    }
    if (priority === 2) {
        return "中";
    }
    if (priority === 1) {
        return "低";
    }
    return "";
};

const repeatLabelZh = (rule: ThRepeat | null | undefined): string => {
    if (!rule) {
        return "";
    }
    if (rule.freq === "workday") {
        return "每个工作日";
    }
    const suffix = rule.skipHolidays ? "（跳过节假日）" : "";
    if (rule.freq === "daily") {
        return (rule.interval > 1 ? `每 ${rule.interval} 天` : "每天") + suffix;
    }
    if (rule.freq === "weekly") {
        const weekdays = (rule.weekdays ?? []).join("、");
        return `${rule.interval > 1 ? `每 ${rule.interval} 周` : "每周"}${weekdays ? ` 周${weekdays}` : ""}${suffix}`;
    }
    if (rule.freq === "monthly") {
        const day = rule.day === 31 ? "最后一天" : `${rule.day ?? 1} 日`;
        return `${rule.interval > 1 ? `每 ${rule.interval} 月` : "每月"} ${day}${suffix}`;
    }
    if (rule.freq === "yearly") {
        return `${rule.interval > 1 ? `每 ${rule.interval} 年` : "每年"} ${rule.month ?? 1} 月 ${rule.day ?? 1} 日`;
    }
    if (rule.freq === "weeklyCount") {
        return `每周完成 ${rule.count ?? 1} 次`;
    }
    return `每月完成 ${rule.count ?? 1} 次`;
};

const buildAlarm = (leadMinutes: number, summary: string, calendarName: string, fold: (line: string) => string): string[] => {
    const lead = Math.max(0, Math.min(24 * 60, Math.round(leadMinutes)));
    const trigger = lead > 0 ? `-PT${lead}M` : "PT0S";
    return [
        fold("BEGIN:VALARM"),
        fold("ACTION:DISPLAY"),
        fold(`DESCRIPTION:${escapeIcsText(`${calendarName}：${summary}`)}`),
        fold(`TRIGGER:${trigger}`),
        fold("END:VALARM"),
    ];
};

const buildVEvent = (
    draft: EventDraft,
    options: {
        now: Date;
        fallbackDurationMinutes: number;
        leadMinutes: number;
        calendarName: string;
    },
    fold: (line: string) => string,
): string[] => {
    const duration = draft.durationMinutes ?? options.fallbackDurationMinutes;
    const end = new Date(draft.start.getTime() + duration * 60_000);
    const lines: string[] = [];
    lines.push(fold("BEGIN:VEVENT"));
    lines.push(fold(`UID:${draft.uid}`));
    lines.push(fold(`DTSTAMP:${icsUtcStamp(options.now)}`));
    lines.push(fold(`DTSTART:${icsUtcStamp(draft.start)}`));
    lines.push(fold(`DTEND:${icsUtcStamp(end)}`));
    lines.push(fold(`SUMMARY:${escapeIcsText(draft.summary)}`));
    lines.push(fold(`DESCRIPTION:${escapeIcsText(draft.description.join("\n"))}`));
    if (draft.sourceName) {
        lines.push(fold(`LOCATION:${escapeIcsText(draft.sourceName)}`));
    }
    if (draft.priority) {
        lines.push(fold(`PRIORITY:${draft.priority}`));
    }
    if (draft.categories && draft.categories.length > 0) {
        lines.push(fold(`CATEGORIES:${draft.categories.map((tag) => escapeIcsText(tag)).join(",")}`));
    }
    lines.push(fold(draft.transparent ? "TRANSP:TRANSPARENT" : "TRANSP:OPAQUE"));
    lines.push(fold(`URL:siyuan://blocks/${draft.rowId}`));
    lines.push(...buildAlarm(options.leadMinutes, draft.summary, options.calendarName, fold));
    lines.push(fold("END:VEVENT"));
    return lines;
};

/**
 * 把任务与习惯数据生成为一份标准 ICS 日历。
 * - 待办任务：截止日当天提醒（已逾期则今天提醒），带闹钟；
 * - 习惯：未来 horizonDays 天内的应打卡日提醒，跳过暂停/跳过/已完成日；
 * - 按周期计数的习惯（每周 N 次 / 每月 N 次）：本周期达标后不再生成该周期事件。
 */
export const buildIcsCalendar = (
    rows: IcsSourceRow[],
    today: ISODate,
    options: IcsBuildOptions = {},
): IcsBuildResult => {
    const now = options.now ?? new Date();
    const calendarName = options.calendarName || "任务与习惯 · 思源";
    const timezone = options.timezone || "Asia/Shanghai";
    const reminderMinutes = parseIcsTime(options.reminderTime || DEFAULT_REMINDER_TIME);
    const reminderTime = formatIcsTime(reminderMinutes);
    const leadMinutes = Number.isFinite(Number(options.leadMinutes))
        ? Math.max(0, Math.min(24 * 60, Math.round(Number(options.leadMinutes))))
        : DEFAULT_LEAD_MINUTES;
    const horizonDays = Number.isFinite(Number(options.horizonDays))
        ? Math.max(1, Math.min(60, Math.round(Number(options.horizonDays))))
        : DEFAULT_HORIZON_DAYS;
    const includeTasks = options.includeTasks !== false;
    const includeHabits = options.includeHabits !== false;
    const taskDuration = clampDuration(options.taskDurationMinutes, DEFAULT_TASK_DURATION, MAX_TASK_DURATION);
    const habitDuration = clampDuration(options.habitDurationMinutes, DEFAULT_HABIT_DURATION, MAX_HABIT_DURATION);

    const drafts: EventDraft[] = [];
    let taskCount = 0;
    let habitCount = 0;

    if (includeTasks) {
        for (const row of rows) {
            const data = row.data;
            if (!data || data.kind !== "task" || !data.due || !isValidISO(data.due)) {
                continue;
            }
            if (!isTaskPending(data, today)) {
                continue;
            }
            const overdue = data.due < today;
            const date: ISODate = overdue ? today : data.due;
            if (!isValidISO(date)) {
                continue;
            }
            const title = String(data.title ?? "").trim() || "未命名任务";
            const overdueDays = overdue ? Math.abs(diffDays(today, data.due)) : 0;
            const summary = `${overdue ? "⚠ 逾期 · " : "☐ "}${title}`;
            const description: string[] = [];
            if (overdue) {
                description.push(`截止日期：${data.due}（已逾期 ${overdueDays} 天）`);
            } else {
                description.push(`截止日期：${data.due}`);
            }
            description.push(`提醒时间：${reminderTime}`);
            const priorityLabel = dueTextZh(data.priority);
            if (priorityLabel) {
                description.push(`优先级：${priorityLabel}`);
            }
            if (data.estimate) {
                description.push(`预计耗时：${data.estimate} 分钟`);
            }
            if (data.tags && data.tags.length > 0) {
                description.push(`标签：${data.tags.map((tag) => `#${tag}`).join(" ")}`);
            }
            if (row.sourceName) {
                description.push(`来源：${row.sourceName}`);
            }
            if (row.storage !== "standalone") {
                description.push(`在思源中打开：siyuan://blocks/${row.id}`);
            }
            const start = localDateTime(date, reminderMinutes);
            drafts.push({
                start,
                date,
                uid: `thb-task-${sanitizeUidPart(row.id)}@${ICS_UID_DOMAIN}`,
                summary,
                description,
                rowId: row.id,
                sourceName: row.sourceName,
                priority: data.priority,
                categories: data.tags,
                transparent: false,
                durationMinutes: data.estimate
                    ? clampDuration(data.estimate, DEFAULT_TASK_DURATION, MAX_TASK_DURATION)
                    : undefined,
            });
            taskCount++;
        }
    }

    if (includeHabits) {
        for (const row of rows) {
            const data = row.data;
            if (!data || data.kind !== "habit") {
                continue;
            }
            const rule = data.repeat;
            if (!rule) {
                continue;
            }
            const anchor = anchorOf(data, today);
            const history = new Set(data.history ?? []);
            const countBased = isCountBasedRule(rule);
            const targetCount = Math.max(1, Math.round(rule.count ?? 1));
            const periodDone = new Map<string, number>();
            const quantity = isQuantityHabit(data) && data.quantity ? data.quantity : undefined;
            const quantityTarget = quantity ? Math.max(0, Number(quantity.target) || 0) : 0;
            const quantityUnit = quantity?.unit ? ` ${quantity.unit}` : "";
            const title = String(data.title ?? "").trim() || "未命名习惯";
            for (let offset = 0; offset < horizonDays; offset++) {
                const date = addDays(today, offset);
                if (date < anchor) {
                    continue;
                }
                if (isHabitPaused(data, date) || isSkippedOn(data, date)) {
                    continue;
                }
                let periodProgress = "";
                if (countBased) {
                    const pStart = periodStartOf(date, rule);
                    let done = periodDone.get(pStart);
                    if (done === undefined) {
                        const stats = rangeStats(
                            rule,
                            anchor,
                            history,
                            pStart,
                            periodEndOf(date, rule),
                            {skips: data.skips ?? [], pauses: data.pauses ?? []},
                        );
                        done = stats.done;
                        periodDone.set(pStart, done);
                    }
                    if (done >= targetCount) {
                        continue;
                    }
                    periodProgress = `本周期进度：${done}/${targetCount} 次`;
                } else {
                    if (!isScheduledOn(rule, date, anchor)) {
                        continue;
                    }
                    // 今天的固定习惯已经打卡就不再提醒；按次数习惯未达标时仍保留提醒
                    if (date === today && isChecked(data, today)) {
                        continue;
                    }
                }
                const summary = `🔥 ${title}`;
                const description: string[] = [
                    "类型：习惯打卡",
                    `重复：${repeatLabelZh(rule)}`,
                    `提醒时间：${reminderTime}`,
                ];
                if (periodProgress) {
                    description.push(periodProgress);
                }
                if (quantity) {
                    description.push(`目标：${quantityTarget}${quantityUnit}`.trim());
                    if (date === today) {
                        const value = Math.max(0, Number(data.values?.[today] ?? 0) || 0);
                        description.push(`今日进度：${value}/${quantityTarget}${quantityUnit}`);
                    }
                }
                if (data.tags && data.tags.length > 0) {
                    description.push(`标签：${data.tags.map((tag) => `#${tag}`).join(" ")}`);
                }
                if (row.sourceName) {
                    description.push(`来源：${row.sourceName}`);
                }
                if (row.storage !== "standalone") {
                    description.push(`在思源中打开：siyuan://blocks/${row.id}`);
                }
                drafts.push({
                    start: localDateTime(date, reminderMinutes),
                    date,
                    uid: `thb-habit-${sanitizeUidPart(row.id)}-${date}@${ICS_UID_DOMAIN}`,
                    summary,
                    description,
                    rowId: row.id,
                    sourceName: row.sourceName,
                    categories: data.tags,
                    transparent: true,
                });
                habitCount++;
            }
        }
    }

    drafts.sort((a, b) => a.start.getTime() - b.start.getTime() || a.uid.localeCompare(b.uid));
    const fold = (line: string): string => foldIcsLine(line);
    const lines: string[] = [
        fold("BEGIN:VCALENDAR"),
        fold("VERSION:2.0"),
        fold(`PRODID:-//Task Habit Block//SiYuan//${timezone}`),
        fold("CALSCALE:GREGORIAN"),
        fold("METHOD:PUBLISH"),
        fold(`X-WR-CALNAME:${escapeIcsText(calendarName)}`),
        fold(`X-WR-TIMEZONE:${timezone}`),
        fold("REFRESH-INTERVAL;VALUE=DURATION:PT15M"),
        fold("X-PUBLISHED-TTL:PT15M"),
    ];
    for (const draft of drafts) {
        lines.push(...buildVEvent(draft, {
            now,
            fallbackDurationMinutes: draft.transparent ? habitDuration : taskDuration,
            leadMinutes,
            calendarName,
        }, fold));
    }
    lines.push(fold("END:VCALENDAR"));

    const dates = drafts.map((item) => item.date).sort();
    return {
        ics: `${lines.join("\r\n")}\r\n`,
        eventCount: drafts.length,
        taskCount,
        habitCount,
        ...(dates.length > 0 ? {firstDate: dates[0], lastDate: dates[dates.length - 1]} : {}),
    };
};

/** 从思源 serverAddrs 或 location.origin 中挑选一个手机可访问的局域网地址。 */
export const pickLanBaseUrl = (serverAddrs: unknown, fallback: string): string => {
    const raw = Array.isArray(serverAddrs)
        ? serverAddrs.map((item) => String(item))
        : String(serverAddrs ?? "").split(/\s+/);
    const candidates = raw
        .map((item) => item.trim().replace(/\/+$/, ""))
        .filter((item) => /^https?:\/\/[^/\s]+$/i.test(item));
    const isLoopback = (value: string): boolean => {
        try {
            const host = new URL(value).hostname.toLowerCase();
            return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]" || host === "0.0.0.0";
        } catch {
            return true;
        }
    };
    const lan = candidates.find((item) => !isLoopback(item));
    return lan || candidates[0] || fallback.replace(/\/+$/, "");
};