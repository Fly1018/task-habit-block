import {addDays, daysInMonth, isValidISO, monthOf, startOfWeek, yearOf, type ISODate} from "./date";
import {isScheduledOn, occurrencesBetween, prevOccurrence, repeatCount} from "./recurrence";
import {isCountBasedRule, isPausedOn, type ThData, type ThPause, type ThRepeat} from "./model";

/** 额外统计上下文：主动跳过的日期与暂停区间（都不算缺卡）。 */
export interface HabitContext {
    skips?: Iterable<string>;
    pauses?: ThPause[];
}

/** 规则的相位起点：优先 created，其次最早历史，最后今天。 */
export const anchorOf = (data: ThData, today: ISODate): ISODate => {
    if (isValidISO(data.created)) {
        return data.created;
    }
    const first = data.history && data.history.length > 0 ? data.history[0] : "";
    return isValidISO(first) && first <= today ? first : today;
};

const skipSetOf = (ctx?: HabitContext): Set<string> => new Set(ctx?.skips ?? []);

const isExcused = (date: ISODate, skips: Set<string>, pauses?: ThPause[]): boolean =>
    skips.has(date) || isPausedOn(pauses, date);

// ---------- 按周期计数的规则（每周 N 次 / 每月 N 次） ----------

type PeriodFreq = "week" | "month";

const periodKind = (rule: ThRepeat): PeriodFreq =>
    rule.freq === "monthlyCount" ? "month" : "week";

export const periodStartOf = (date: ISODate, rule: ThRepeat): ISODate => {
    if (periodKind(rule) === "month") {
        return `${date.slice(0, 7)}-01`;
    }
    return startOfWeek(date);
};

export const periodEndOf = (date: ISODate, rule: ThRepeat): ISODate => {
    if (periodKind(rule) === "month") {
        const year = yearOf(date);
        const month = monthOf(date);
        return `${date.slice(0, 7)}-${String(daysInMonth(year, month)).padStart(2, "0")}`;
    }
    return addDays(startOfWeek(date), 6);
};

const nextPeriodStart = (periodStart: ISODate, rule: ThRepeat): ISODate => {
    if (periodKind(rule) === "month") {
        const year = yearOf(periodStart);
        const month = monthOf(periodStart);
        const nextYear = month === 12 ? year + 1 : year;
        const nextMonth = month === 12 ? 1 : month + 1;
        return `${nextYear}-${String(nextMonth).padStart(2, "0")}-01`;
    }
    return addDays(periodStart, 7);
};

const prevPeriodStart = (periodStart: ISODate, rule: ThRepeat): ISODate => {
    if (periodKind(rule) === "month") {
        const year = yearOf(periodStart);
        const month = monthOf(periodStart);
        const prevYear = month === 1 ? year - 1 : year;
        const prevMonth = month === 1 ? 12 : month - 1;
        return `${prevYear}-${String(prevMonth).padStart(2, "0")}-01`;
    }
    return addDays(periodStart, -7);
};

/** 整个周期都在暂停中：这个周期的目标次数不计入。 */
const periodFullyPaused = (start: ISODate, end: ISODate, pauses?: ThPause[]): boolean => {
    if (!pauses || pauses.length === 0) {
        return false;
    }
    let cursor = start;
    while (cursor <= end) {
        if (!isPausedOn(pauses, cursor)) {
            return false;
        }
        cursor = addDays(cursor, 1);
    }
    return true;
};

const countPeriodDone = (
    rule: ThRepeat,
    history: Set<string>,
    periodStart: ISODate,
    periodEnd: ISODate,
    anchor: ISODate,
    from: ISODate,
    to: ISODate,
    skips: Set<string>,
    pauses?: ThPause[],
): number => {
    const start = periodStart < anchor ? anchor : periodStart;
    const low = start > from ? start : from;
    const high = periodEnd < to ? periodEnd : to;
    if (low > high) {
        return 0;
    }
    let actual = 0;
    for (const day of history) {
        if (day >= low && day <= high && !isExcused(day, skips, pauses)) {
            actual++;
        }
    }
    return Math.min(repeatCount(rule), actual);
};

const currentCountStreak = (
    rule: ThRepeat,
    anchor: ISODate,
    history: Set<string>,
    today: ISODate,
    skips: Set<string>,
    pauses?: ThPause[],
): number => {
    const target = repeatCount(rule);
    const anchorPeriod = periodStartOf(anchor, rule);
    const todayPeriod = periodStartOf(today, rule);
    let count = 0;
    // 当前周期：达标才 +1；未达标不算断（和「今天还没打卡不算断」一致）
    const todayEnd = periodEndOf(todayPeriod, rule);
    if (!periodFullyPaused(todayPeriod, todayEnd, pauses)) {
        const done = countPeriodDone(rule, history, todayPeriod, todayEnd, anchor, anchor, today, skips, pauses);
        if (done >= target) {
            count++;
        }
    }
    let cursor = prevPeriodStart(todayPeriod, rule);
    while (cursor >= anchorPeriod) {
        const end = periodEndOf(cursor, rule);
        if (end < anchor) {
            break;
        }
        if (!periodFullyPaused(cursor, end, pauses)) {
            const done = countPeriodDone(rule, history, cursor, end, anchor, anchor, today, skips, pauses);
            if (done >= target) {
                count++;
            } else {
                break;
            }
        }
        cursor = prevPeriodStart(cursor, rule);
    }
    return count;
};

const bestCountStreak = (
    rule: ThRepeat,
    anchor: ISODate,
    history: Set<string>,
    today: ISODate,
    skips: Set<string>,
    pauses?: ThPause[],
): number => {
    const target = repeatCount(rule);
    const anchorPeriod = periodStartOf(anchor, rule);
    const todayPeriod = periodStartOf(today, rule);
    let best = 0;
    let run = 0;
    let cursor = anchorPeriod;
    while (cursor <= todayPeriod) {
        const end = periodEndOf(cursor, rule);
        if (!periodFullyPaused(cursor, end, pauses)) {
            const done = countPeriodDone(rule, history, cursor, end, anchor, anchor, today, skips, pauses);
            if (done >= target) {
                run++;
                if (run > best) {
                    best = run;
                }
            } else if (cursor !== todayPeriod) {
                run = 0;
            }
        }
        cursor = nextPeriodStart(cursor, rule);
    }
    return best;
};

// ---------- 连续与最佳连续 ----------

/** 当前连续次数：今天还没打卡不算断；今天不是日程日则看上一个日程日。跳过/暂停的日子跨过去，不算断。 */
export const currentStreak = (
    rule: ThRepeat,
    anchor: ISODate,
    history: Set<string>,
    today: ISODate,
    ctx?: HabitContext,
): number => {
    const skips = skipSetOf(ctx);
    const pauses = ctx?.pauses;
    if (isCountBasedRule(rule)) {
        return currentCountStreak(rule, anchor, history, today, skips, pauses);
    }
    let count = 0;
    let cursor: ISODate | null;
    if (isScheduledOn(rule, today, anchor)) {
        if (history.has(today)) {
            count = 1;
        }
        cursor = prevOccurrence(rule, today, anchor);
    } else {
        cursor = prevOccurrence(rule, addDays(today, 1), anchor);
    }
    while (cursor) {
        if (isExcused(cursor, skips, pauses)) {
            cursor = prevOccurrence(rule, cursor, anchor);
            continue;
        }
        if (history.has(cursor)) {
            count++;
            cursor = prevOccurrence(rule, cursor, anchor);
        } else {
            break;
        }
    }
    return count;
};

/** 历史最长连续次数（跳过/暂停不算断）。 */
export const bestStreak = (
    rule: ThRepeat,
    anchor: ISODate,
    history: Set<string>,
    today: ISODate,
    ctx?: HabitContext,
): number => {
    const skips = skipSetOf(ctx);
    const pauses = ctx?.pauses;
    if (isCountBasedRule(rule)) {
        return bestCountStreak(rule, anchor, history, today, skips, pauses);
    }
    let best = 0;
    let run = 0;
    for (const day of occurrencesBetween(rule, anchor, anchor, today)) {
        if (history.has(day)) {
            run++;
            if (run > best) {
                best = run;
            }
        } else if (isExcused(day, skips, pauses)) {
            // 主动跳过 / 暂停：不算完成，也不打断连续
            continue;
        } else if (day !== today) {
            run = 0;
        }
    }
    return best;
};

export interface RangeStats {
    done: number;
    expected: number;
}

/** [from, to] 内应完成次数与已完成次数；跳过与暂停的日子不计入应完成。 */
export const rangeStats = (
    rule: ThRepeat,
    anchor: ISODate,
    history: Set<string>,
    from: ISODate,
    to: ISODate,
    ctx?: HabitContext,
): RangeStats => {
    const skips = skipSetOf(ctx);
    const pauses = ctx?.pauses;
    if (isCountBasedRule(rule)) {
        const target = repeatCount(rule);
        let done = 0;
        let expected = 0;
        let cursor = periodStartOf(from, rule);
        while (cursor <= to) {
            const end = periodEndOf(cursor, rule);
            if (end >= anchor && end >= from) {
                if (!periodFullyPaused(cursor, end, pauses)) {
                    expected += target;
                    done += countPeriodDone(rule, history, cursor, end, anchor, from, to, skips, pauses);
                }
            }
            cursor = nextPeriodStart(cursor, rule);
        }
        return {done, expected};
    }
    const days = occurrencesBetween(rule, anchor, from, to);
    let done = 0;
    let expected = 0;
    for (const day of days) {
        if (isExcused(day, skips, pauses)) {
            continue;
        }
        expected++;
        if (history.has(day)) {
            done++;
        }
    }
    return {done, expected};
};

export const monthRange = (today: ISODate): [ISODate, ISODate] => {
    const year = yearOf(today);
    const month = monthOf(today);
    const prefix = `${year}-${String(month).padStart(2, "0")}`;
    return [`${prefix}-01`, `${prefix}-${String(daysInMonth(year, month)).padStart(2, "0")}`];
};

/** 当前周（周一到周日）。 */
export const currentWeek = (today: ISODate): ISODate[] => {
    const monday = startOfWeek(today);
    return Array.from({length: 7}, (_, index) => addDays(monday, index));
};

export interface HeatCell {
    date: ISODate;
    future: boolean;
}

/** 最近 N 周的热力格：按列（周）返回，每列周一到周日 7 格。 */
export const heatmapWeeks = (today: ISODate, weeks = 12): HeatCell[][] => {
    const end = addDays(startOfWeek(today), 6);
    let cursor = addDays(end, -(weeks * 7 - 1));
    const columns: HeatCell[][] = [];
    for (let week = 0; week < weeks; week++) {
        const column: HeatCell[] = [];
        for (let day = 0; day < 7; day++) {
            column.push({date: cursor, future: cursor > today});
            cursor = addDays(cursor, 1);
        }
        columns.push(column);
    }
    return columns;
};
export interface RateStat {
    done: number;
    expected: number;
    rate: number;
}

export const rateOf = (done: number, expected: number): number =>
    expected > 0 ? Math.min(1, done / expected) : 0;

/** 习惯完成率：本周（截至今天）/ 本月（截至今天）/ 最近 90 天。 */
export const habitRates = (
    rule: ThRepeat,
    anchor: ISODate,
    history: ISODate[],
    today: ISODate,
    ctx?: HabitContext,
): {week: RateStat; month: RateStat; last90: RateStat} => {
    const weekStart = startOfWeek(today);
    const [monthStart] = monthRange(today);
    const make = (from: ISODate): RateStat => {
        const stat = rangeStats(rule, anchor, new Set(history), from, today, ctx);
        return {done: stat.done, expected: stat.expected, rate: rateOf(stat.done, stat.expected)};
    };
    return {
        week: make(weekStart),
        month: make(monthStart),
        last90: make(addDays(today, -89)),
    };
};

/** 最近 N 周（按周一到周日）的完成率序列，最后一项为本周。 */
export const weeklyRateSeries = (
    rule: ThRepeat,
    anchor: ISODate,
    history: ISODate[],
    today: ISODate,
    weeks = 8,
    ctx?: HabitContext,
): {start: ISODate; end: ISODate; done: number; expected: number; rate: number}[] => {
    const series: {start: ISODate; end: ISODate; done: number; expected: number; rate: number}[] = [];
    const currentStart = startOfWeek(today);
    for (let offset = weeks - 1; offset >= 0; offset--) {
        const start = addDays(currentStart, -offset * 7);
        const rawEnd = addDays(start, 6);
        const end = rawEnd > today ? today : rawEnd;
        const stat = rangeStats(rule, anchor, new Set(history), start, end, ctx);
        series.push({start, end, done: stat.done, expected: stat.expected, rate: rateOf(stat.done, stat.expected)});
    }
    return series;
};

/** 数量型习惯在某个日期区间内的实际值合计。 */
export const rangeValuesTotal = (values: Record<ISODate, number> | undefined, from: ISODate, to: ISODate): number => {
    if (!values) {
        return 0;
    }
    let total = 0;
    for (const [day, value] of Object.entries(values)) {
        if (day >= from && day <= to && Number.isFinite(value)) {
            total += value;
        }
    }
    return Math.round(total * 100) / 100;
};
