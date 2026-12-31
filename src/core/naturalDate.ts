import {addDays, isValidISO, type ISODate} from "./date";
import type {ThRepeat} from "./model";
import {isScheduledOn, nextOccurrence} from "./recurrence";

export interface NaturalDateTimeResult {
    /** 截止日期 YYYY-MM-DD */
    date?: ISODate;
    /** 提醒/截止时间 HH:mm（24 小时制） */
    time?: string;
    /** 识别到的重复规则（每天 / 每周几 / 每月几号） */
    repeat?: ThRepeat;
    /** 去掉已识别日期时间后的标题 */
    cleanTitle: string;
    hasDate: boolean;
    hasTime: boolean;
}

const CN_DIGITS: Record<string, number> = {
    零: 0,
    〇: 0,
    一: 1,
    二: 2,
    两: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
};

const parseNumber = (raw: string): number | undefined => {
    const text = raw.trim();
    if (!text) {
        return undefined;
    }
    if (/^\d+$/.test(text)) {
        return Number(text);
    }
    if (text === "十") {
        return 10;
    }
    if (!/^[零〇一二两三四五六七八九十]+$/.test(text)) {
        return undefined;
    }
    const tenIndex = text.indexOf("十");
    if (tenIndex < 0) {
        let value = 0;
        for (const ch of text) {
            const digit = CN_DIGITS[ch];
            if (digit === undefined) {
                return undefined;
            }
            value = value * 10 + digit;
        }
        return value;
    }
    const left = tenIndex > 0 ? CN_DIGITS[text[tenIndex - 1]] : 1;
    const rightText = text.slice(tenIndex + 1);
    const right = rightText ? CN_DIGITS[rightText[0]] : 0;
    if (left === undefined || right === undefined || rightText.length > 1) {
        return undefined;
    }
    return left * 10 + right;
};

const pad2 = (value: number): string => String(value).padStart(2, "0");

const isoFromDate = (date: Date): ISODate =>
    `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;

const makeISO = (year: number, month: number, day: number): ISODate | undefined => {
    if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) {
        return undefined;
    }
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
        return undefined;
    }
    const iso = isoFromDate(date);
    return isValidISO(iso) ? iso : undefined;
};

const daysInMonth = (year: number, month: number): number => new Date(year, month, 0).getDate();

const shiftYearMonth = (year: number, month: number, delta: number): {year: number; month: number} => {
    const total = year * 12 + (month - 1) + delta;
    return {year: Math.floor(total / 12), month: total % 12 + 1};
};

const dateFromISO = (iso: ISODate): Date => new Date(`${iso}T00:00:00`);

const weekdayOfISO = (iso: ISODate): number => {
    const day = dateFromISO(iso).getDay();
    return day === 0 ? 6 : day - 1; // 周一 = 0 ... 周日 = 6
};

const mondayOfISO = (iso: ISODate): ISODate => addDays(iso, -weekdayOfISO(iso));

const WEEKDAY_INDEX: Record<string, number> = {
    一: 0,
    二: 1,
    三: 2,
    四: 3,
    五: 4,
    六: 5,
    日: 6,
    天: 6,
};

const parseWeekdayList = (raw: string): number[] => {
    const result = new Set<number>();
    for (const ch of raw) {
        const index = WEEKDAY_INDEX[ch];
        if (index !== undefined) {
            result.add(index + 1);
        }
    }
    return [...result].sort((a, b) => a - b);
};

/** 返回从今天起最近一次落在这些星期几（1=周一 … 7=周日）的日期。 */
const nextDateForWeekdays = (today: ISODate, weekdays: number[]): ISODate | undefined => {
    if (weekdays.length === 0) {
        return undefined;
    }
    const current = weekdayOfISO(today) + 1;
    let best = 7;
    for (const day of weekdays) {
        const diff = (day - current + 7) % 7;
        if (diff < best) {
            best = diff;
        }
    }
    return addDays(today, best);
};

const nextMonthlyDate = (today: ISODate, day: number): ISODate | undefined => {
    const year = Number(today.slice(0, 4));
    const month = Number(today.slice(5, 7));
    const clamped = (y: number, m: number): ISODate | undefined =>
        makeISO(y, m, Math.min(day, daysInMonth(y, m)));
    let date = clamped(year, month);
    if (!date) {
        return undefined;
    }
    if (date < today) {
        const next = shiftYearMonth(year, month, 1);
        date = clamped(next.year, next.month);
    }
    return date;
};

const nthWeekdayOfMonth = (year: number, month: number, nth: number, weekday: number): ISODate | undefined => {
    if (nth < 1 || nth > 5) {
        return undefined;
    }
    const first = new Date(year, month - 1, 1);
    const firstIndex = first.getDay() === 0 ? 6 : first.getDay() - 1;
    const offset = (weekday - firstIndex + 7) % 7;
    const day = 1 + offset + (nth - 1) * 7;
    if (day > daysInMonth(year, month)) {
        return undefined;
    }
    return makeISO(year, month, day);
};

interface DateMatch {
    date: ISODate;
    raw: string;
    /** 由「今晚 / 明早 / 明晚」等词隐含的时段 */
    period?: string;
}

interface RepeatMatch {
    repeat: ThRepeat;
    raw: string;
    date?: ISODate;
}

const findRepeat = (text: string, today: ISODate): RepeatMatch | undefined => {
    const tryMatch = (
        pattern: RegExp,
        resolve: (match: RegExpExecArray) => {repeat: ThRepeat; date?: ISODate} | undefined,
    ): RepeatMatch | undefined => {
        const match = pattern.exec(text);
        if (!match) {
            return undefined;
        }
        const resolved = resolve(match);
        return resolved ? {repeat: resolved.repeat, raw: match[0], ...(resolved.date ? {date: resolved.date} : {})} : undefined;
    };

    const daily = tryMatch(/每天|每日/, () => ({repeat: {freq: "daily", interval: 1}, date: today}));
    if (daily) {
        return daily;
    }

    const workday = tryMatch(/每(?:个)?工作日/, () => {
        const repeat: ThRepeat = {freq: "workday", interval: 1};
        return {
            repeat,
            date: isScheduledOn(repeat, today, today) ? today : nextOccurrence(repeat, today, today),
        };
    });
    if (workday) {
        return workday;
    }

    const weekend = tryMatch(/每(?:个)?周末/, () => {
        const weekdays = [6, 7];
        return {repeat: {freq: "weekly", interval: 1, weekdays}, date: nextDateForWeekdays(today, weekdays)};
    });
    if (weekend) {
        return weekend;
    }

    const monthlyLast = tryMatch(/每(?:个)?月(?:的)?最后(?:一)?天/, () => ({
        repeat: {freq: "monthly", interval: 1, day: 31},
        date: nextMonthlyDate(today, 31),
    }));
    if (monthlyLast) {
        return monthlyLast;
    }

    const monthly = tryMatch(/每(?:个)?月\s*(\d{1,2}|[零〇一二两三四五六七八九十]+)\s*[号日]/, (m) => {
        const day = parseNumber(m[1]);
        if (day === undefined || day < 1 || day > 31) {
            return undefined;
        }
        return {repeat: {freq: "monthly", interval: 1, day}, date: nextMonthlyDate(today, day)};
    });
    if (monthly) {
        return monthly;
    }

    const weekly = tryMatch(/每(?:个)?(?:周|星期|礼拜)\s*([一二三四五六日天](?:[、,，和及\s]?[一二三四五六日天])*)/, (m) => {
        const weekdays = parseWeekdayList(m[1]);
        if (weekdays.length === 0) {
            return undefined;
        }
        return {repeat: {freq: "weekly", interval: 1, weekdays}, date: nextDateForWeekdays(today, weekdays)};
    });
    if (weekly) {
        return weekly;
    }

    const everyWeek = tryMatch(/每(?:个)?(?:周|星期|礼拜)(?!天|日)/, () => {
        const weekdays = [weekdayOfISO(today) + 1];
        return {repeat: {freq: "weekly", interval: 1, weekdays}, date: today};
    });
    return everyWeek;
};

const findDate = (text: string, today: ISODate): DateMatch | undefined => {
    const tryMatch = (pattern: RegExp, resolve: (match: RegExpExecArray) => ISODate | undefined): DateMatch | undefined => {
        const match = pattern.exec(text);
        if (!match) {
            return undefined;
        }
        const date = resolve(match);
        return date ? {date, raw: match[0]} : undefined;
    };

    const relativeMatch = /大后天|后天|明天|明日|今天|今日|今晚|今早|明晚|明早|明晨/.exec(text);
    if (relativeMatch) {
        const raw = relativeMatch[0];
        let date: ISODate;
        let period: string | undefined;
        switch (raw) {
            case "大后天":
                date = addDays(today, 3);
                break;
            case "后天":
                date = addDays(today, 2);
                break;
            case "明天":
            case "明日":
            case "明早":
            case "明晨":
            case "明晚":
                date = addDays(today, 1);
                break;
            default:
                date = today;
                break;
        }
        if (raw === "今晚" || raw === "明晚") {
            period = "晚上";
        } else if (raw === "今早" || raw === "明早" || raw === "明晨") {
            period = "早上";
        }
        return period ? {date, raw, period} : {date, raw};
    }

    const explicit = tryMatch(/(\d{4})\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*[日号]?/, (m) =>
        makeISO(Number(m[1]), Number(m[2]), Number(m[3])));
    if (explicit) {
        return explicit;
    }

    const compact = tryMatch(/(?:^|[^\d])(\d{4})(\d{2})(\d{2})(?!\d)/, (m) =>
        makeISO(Number(m[1]), Number(m[2]), Number(m[3])));
    if (compact) {
        compact.raw = compact.raw.replace(/^[^\d]/, "");
        return compact;
    }

    const year = Number(today.slice(0, 4));
    const month = Number(today.slice(5, 7));

    const nextMonthEnd = tryMatch(/下(?:个)?月\s*(?:底|末)/, () => {
        const next = shiftYearMonth(year, month, 1);
        return makeISO(next.year, next.month, daysInMonth(next.year, next.month));
    });
    if (nextMonthEnd) {
        return nextMonthEnd;
    }

    const thisMonthEnd = tryMatch(/(?:本|这个|这)?月(?:底|末)/, () =>
        makeISO(year, month, daysInMonth(year, month)));
    if (thisMonthEnd) {
        return thisMonthEnd;
    }

    const nextMonthStart = tryMatch(/下(?:个)?月\s*初/, () => {
        const next = shiftYearMonth(year, month, 1);
        return makeISO(next.year, next.month, 1);
    });
    if (nextMonthStart) {
        return nextMonthStart;
    }

    const thisMonthStart = tryMatch(/(?:本|这个|这)?月\s*初/, () => {
        const start = makeISO(year, month, 1);
        if (start && start < today) {
            const next = shiftYearMonth(year, month, 1);
            return makeISO(next.year, next.month, 1);
        }
        return start;
    });
    if (thisMonthStart) {
        return thisMonthStart;
    }

    const nextMonthDay = tryMatch(/下(?:个)?月\s*(\d{1,2}|[零〇一二两三四五六七八九十]+)\s*[日号]/, (m) => {
        const day = parseNumber(m[1]);
        if (day === undefined) {
            return undefined;
        }
        const next = shiftYearMonth(year, month, 1);
        return makeISO(next.year, next.month, day);
    });
    if (nextMonthDay) {
        return nextMonthDay;
    }

    const nthMatch = /(下(?:个)?月|本(?:个)?月|这个月)\s*第\s*(\d{1,2}|[一二三四五六七八九十]+)\s*个?\s*(?:周|星期|礼拜)\s*([一二三四五六日天])/.exec(text);
    if (nthMatch) {
        const nth = parseNumber(nthMatch[2]);
        const target = WEEKDAY_INDEX[nthMatch[3]];
        if (nth === undefined || target === undefined || nth < 1 || nth > 5) {
            return undefined;
        }
        const offset = nthMatch[1].startsWith("下") ? 1 : 0;
        const targetMonth = shiftYearMonth(year, month, offset);
        const resolved = nthWeekdayOfMonth(targetMonth.year, targetMonth.month, nth, target);
        return resolved ? {date: resolved, raw: nthMatch[0]} : undefined;
    }

    const weekend = tryMatch(/(下个|下|本|这个|这)?\s*周末/, (m) => {
        const prefix = m[1] ?? "";
        if (prefix === "下" || prefix === "下个") {
            return addDays(mondayOfISO(today), 12);
        }
        if (prefix === "本" || prefix === "这个" || prefix === "这") {
            return addDays(mondayOfISO(today), 5);
        }
        return addDays(today, (5 - weekdayOfISO(today) + 7) % 7);
    });
    if (weekend) {
        return weekend;
    }

    const monthDay = tryMatch(/(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?/, (m) => {
        const targetMonth = Number(m[1]);
        const targetDay = Number(m[2]);
        let date = makeISO(year, targetMonth, targetDay);
        if (date && date < today) {
            date = makeISO(year + 1, targetMonth, targetDay);
        }
        return date;
    });
    if (monthDay) {
        return monthDay;
    }

    const slashDate = tryMatch(/(\d{1,2})\s*[./-]\s*(\d{1,2})/, (m) => {
        const targetMonth = Number(m[1]);
        const targetDay = Number(m[2]);
        let date = makeISO(year, targetMonth, targetDay);
        if (date && date < today) {
            date = makeISO(year + 1, targetMonth, targetDay);
        }
        return date;
    });
    if (slashDate) {
        return slashDate;
    }

    const daysLater = tryMatch(/(\d+|[一二两三四五六七八九十]+)\s*天\s*(?:后|以后|之后)/, (m) => {
        const days = parseNumber(m[1]);
        return days !== undefined && days >= 0 ? addDays(today, days) : undefined;
    });
    if (daysLater) {
        return daysLater;
    }

    const weeksLater = tryMatch(/(\d+|[一二两三四五六七八九十]+)\s*(?:周|星期|礼拜)\s*(?:后|以后|之后)/, (m) => {
        const weeks = parseNumber(m[1]);
        return weeks !== undefined && weeks >= 0 ? addDays(today, weeks * 7) : undefined;
    });
    if (weeksLater) {
        return weeksLater;
    }

    const weekday = tryMatch(/(下下|下|本|这)?\s*(?:周|星期|礼拜)\s*([一二三四五六日天])/, (m) => {
        const target = WEEKDAY_INDEX[m[2]];
        if (target === undefined) {
            return undefined;
        }
        const prefix = m[1];
        if (prefix === "下下") {
            return addDays(mondayOfISO(today), 14 + target);
        }
        if (prefix === "下") {
            return addDays(mondayOfISO(today), 7 + target);
        }
        if (prefix === "本" || prefix === "这") {
            return addDays(mondayOfISO(today), target);
        }
        const diff = (target - weekdayOfISO(today) + 7) % 7;
        return addDays(today, diff);
    });
    if (weekday) {
        return weekday;
    }

    const englishRelative = tryMatch(/\b(today|tomorrow|day after tomorrow)\b/i, (m) => {
        switch (m[1].toLowerCase()) {
            case "tomorrow":
                return addDays(today, 1);
            case "day after tomorrow":
                return addDays(today, 2);
            default:
                return today;
        }
    });
    if (englishRelative) {
        return englishRelative;
    }

    const englishWeekday = tryMatch(/\b(next\s+|this\s+)?(mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b/i, (m) => {
        const names = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
        const target = names.findIndex((name) => m[2].toLowerCase().startsWith(name));
        if (target < 0) {
            return undefined;
        }
        const prefix = (m[1] ?? "").trim().toLowerCase();
        if (prefix === "next") {
            return addDays(mondayOfISO(today), 7 + target);
        }
        if (prefix === "this") {
            return addDays(mondayOfISO(today), target);
        }
        const diff = (target - weekdayOfISO(today) + 7) % 7;
        return addDays(today, diff);
    });
    if (englishWeekday) {
        return englishWeekday;
    }

    return undefined;
};

interface TimeMatch {
    time: string;
    raw: string;
}

const shiftHour = (hour: number, period: string | undefined): number => {
    if (!period) {
        return hour;
    }
    if (period === "凌晨") {
        return hour === 12 ? 0 : hour;
    }
    if (period === "早上" || period === "早晨" || period === "上午") {
        return hour === 12 ? 0 : hour;
    }
    if (period === "中午") {
        if (hour >= 1 && hour <= 5) {
            return hour + 12;
        }
        return hour;
    }
    if (period === "下午" || period === "傍晚") {
        return hour < 12 ? hour + 12 : hour;
    }
    if (period === "晚上" || period === "夜里" || period === "深夜") {
        if (hour === 12) {
            return 0;
        }
        return hour < 12 ? hour + 12 : hour;
    }
    return hour;
};

const formatMinutes = (totalMinutes: number, raw: string): TimeMatch | undefined => {
    if (totalMinutes < 0 || totalMinutes >= 24 * 60) {
        return undefined;
    }
    return {
        time: `${pad2(Math.floor(totalMinutes / 60))}:${pad2(totalMinutes % 60)}`,
        raw,
    };
};

const findTime = (text: string, periodHint?: string): TimeMatch | undefined => {
    const periodPattern = "(凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|深夜)?";
    const hourPattern = "(\\d{1,2}|[零〇一二两三四五六七八九十]+)";
    const minuteNumber = "(\\d{1,2}|[零〇一二两三四五六七八九十]+)";

    const colonRe = new RegExp(`${periodPattern}\\s*${hourPattern}\\s*[:：]\\s*(\\d{1,2})(?:\\s*[:：]\\s*\\d{2})?`);
    const dotRe = new RegExp(`${periodPattern}\\s*${hourPattern}\\s*点(?:多)?(?:\\s*(半)|\\s*${minuteNumber}\\s*分?|\\s*整)?`);
    const quarterRe = new RegExp(`${periodPattern}\\s*${hourPattern}\\s*点\\s*(一刻|三刻)`);
    const diffAfterRe = new RegExp(`${periodPattern}\\s*${hourPattern}\\s*点\\s*差\\s*${minuteNumber}\\s*分?`);
    const diffBeforeRe = new RegExp(`差\\s*${minuteNumber}\\s*分?\\s*${periodPattern}\\s*${hourPattern}\\s*点`);

    const resolve = (match: RegExpExecArray, minuteIndex: number, halfIndex?: number): TimeMatch | undefined => {
        const period = match[1] || periodHint;
        const hour = parseNumber(match[2]);
        if (hour === undefined) {
            return undefined;
        }
        let minute: number | undefined = 0;
        if (halfIndex !== undefined && match[halfIndex] === "半") {
            minute = 30;
        } else if (match[minuteIndex]) {
            minute = parseNumber(match[minuteIndex]);
        }
        if (minute === undefined) {
            return undefined;
        }
        const shifted = shiftHour(hour, period);
        if (shifted < 0 || shifted > 23 || minute < 0 || minute > 59) {
            return undefined;
        }
        return {time: `${pad2(shifted)}:${pad2(minute)}`, raw: match[0]};
    };

    const diffAfter = diffAfterRe.exec(text);
    if (diffAfter) {
        const period = diffAfter[1] || periodHint;
        const hour = parseNumber(diffAfter[2]);
        const diff = parseNumber(diffAfter[3]);
        if (hour !== undefined && diff !== undefined && diff > 0 && diff <= 60) {
            const shifted = shiftHour(hour, period);
            const result = formatMinutes(shifted * 60 - diff, diffAfter[0]);
            if (result) {
                return result;
            }
        }
    }

    const diffBefore = diffBeforeRe.exec(text);
    if (diffBefore) {
        const diff = parseNumber(diffBefore[1]);
        const period = diffBefore[2] || periodHint;
        const hour = parseNumber(diffBefore[3]);
        if (hour !== undefined && diff !== undefined && diff > 0 && diff <= 60) {
            const shifted = shiftHour(hour, period);
            const result = formatMinutes(shifted * 60 - diff, diffBefore[0]);
            if (result) {
                return result;
            }
        }
    }

    const quarter = quarterRe.exec(text);
    if (quarter) {
        const period = quarter[1] || periodHint;
        const hour = parseNumber(quarter[2]);
        if (hour !== undefined) {
            const shifted = shiftHour(hour, period);
            const minute = quarter[3] === "一刻" ? 15 : 45;
            if (shifted >= 0 && shifted <= 23) {
                return {time: `${pad2(shifted)}:${pad2(minute)}`, raw: quarter[0]};
            }
        }
    }

    const colon = colonRe.exec(text);
    if (colon) {
        const result = resolve(colon, 3);
        if (result) {
            return result;
        }
    }
    const dot = dotRe.exec(text);
    if (dot) {
        return resolve(dot, 4, 3);
    }
    const ampm = /(?:^|\s)(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i.exec(text);
    if (ampm) {
        const hour = Number(ampm[1]);
        const minute = ampm[2] ? Number(ampm[2]) : 0;
        if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
            const period = ampm[3].toLowerCase() === "pm" ? "下午" : "上午";
            const shifted = shiftHour(hour, period);
            return {time: `${pad2(shifted)}:${pad2(minute)}`, raw: ampm[0].trim()};
        }
    }
    return undefined;
};

const trimTitle = (text: string): string =>
    text
        .replace(/^[\s,，。、;；~至到\-]+|[\s,，。、;；~至到\-]+$/g, "")
        .replace(/\s{2,}/g, " ")
        .trim();

/**
 * 从一句自然语言标题中识别日期、时间和重复规则，例如：
 * - 明天9点阅读 → 明天 09:00，标题「阅读」
 * - 下午3点跑步 → 今天/明天 15:00（取决于当前是否已过 15:00），标题「跑步」
 * - 下周五下午3点开会 → 下周五 15:00，标题「开会」
 * - 2026年12月31日交报告 → 2026-12-31，标题「交报告」
 * - 每周一三五早上8点晨读 → 下一次 08:00，每周一三五重复，标题「晨读」
 */
export const parseNaturalDateTime = (
    text: string,
    today: ISODate,
    nowMinutes?: number,
): NaturalDateTimeResult => {
    const input = text.trim();
    if (!input) {
        return {cleanTitle: "", hasDate: false, hasTime: false};
    }
    const repeatMatch = findRepeat(input, today);
    const dateMatch = repeatMatch?.date
        ? {date: repeatMatch.date, raw: repeatMatch.raw}
        : findDate(input, today);
    const timeMatch = findTime(input, dateMatch?.period);
    let date = dateMatch?.date;
    const time = timeMatch?.time;
    let hasDate = Boolean(dateMatch);
    if (!date && time) {
        const [hour, minute] = time.split(":").map(Number);
        const currentMinutes = nowMinutes ?? (new Date().getHours() * 60 + new Date().getMinutes());
        date = hour * 60 + minute >= currentMinutes ? today : addDays(today, 1);
        hasDate = true;
    }
    let cleanTitle = input;
    const rawParts = new Set<string>([repeatMatch?.raw ?? "", dateMatch?.raw ?? "", timeMatch?.raw ?? ""]);
    for (const raw of rawParts) {
        if (raw) {
            cleanTitle = cleanTitle.replace(raw, " ");
        }
    }
    cleanTitle = trimTitle(cleanTitle);
    return {
        ...(date ? {date} : {}),
        ...(time ? {time} : {}),
        ...(repeatMatch ? {repeat: repeatMatch.repeat} : {}),
        cleanTitle,
        hasDate,
        hasTime: Boolean(time),
    };
};