/**
 * 日期工具：全部按「本地日历日」处理，内部用 UTC 毫秒计算避免夏令时偏移。
 * ISO 日期一律为 YYYY-MM-DD。
 */
export type ISODate = string;

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86400000;

export const pad2 = (value: number): string => String(value).padStart(2, "0");

export const isValidISO = (value: unknown): value is ISODate => {
    if (typeof value !== "string") {
        return false;
    }
    const match = ISO_RE.exec(value);
    if (!match) {
        return false;
    }
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) {
        return false;
    }
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

export const toUTC = (iso: ISODate): number => {
    const [year, month, day] = iso.split("-").map(Number);
    return Date.UTC(year, month - 1, day);
};

export const fromUTC = (ms: number): ISODate => {
    const date = new Date(ms);
    return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
};

export const addDays = (iso: ISODate, days: number): ISODate => fromUTC(toUTC(iso) + days * DAY_MS);

/** a - b 的天数差。 */
export const diffDays = (a: ISODate, b: ISODate): number => Math.round((toUTC(a) - toUTC(b)) / DAY_MS);

/** 1 = 周一 … 7 = 周日（ISO 星期）。 */
export const weekdayISO = (iso: ISODate): number => {
    const day = new Date(toUTC(iso)).getUTCDay();
    return (day + 6) % 7 + 1;
};

export const todayISO = (now: Date = new Date()): ISODate =>
    `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;

export const yearOf = (iso: ISODate): number => Number(iso.slice(0, 4));
export const monthOf = (iso: ISODate): number => Number(iso.slice(5, 7));
export const dayOf = (iso: ISODate): number => Number(iso.slice(8, 10));

export const daysInMonth = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** 所在周的周一。 */
export const startOfWeek = (iso: ISODate): ISODate => addDays(iso, -(weekdayISO(iso) - 1));

export const minISO = (a: ISODate, b: ISODate): ISODate => (a <= b ? a : b);
export const maxISO = (a: ISODate, b: ISODate): ISODate => (a >= b ? a : b);

/** 加 N 个月，遇到小月自动压到当月最后一天（如 1-31 + 1 月 → 2-28）。 */
export const addMonthsISO = (iso: ISODate, months: number): ISODate => {
    const total = yearOf(iso) * 12 + (monthOf(iso) - 1) + months;
    const year = Math.floor(total / 12);
    const month = ((total % 12) + 12) % 12 + 1;
    const day = Math.min(dayOf(iso), daysInMonth(year, month));
    return `${year}-${pad2(month)}-${pad2(day)}`;
};

/** 当前本地时间的 HH:MM，用于每日提醒。 */
export const nowHHMM = (now: Date = new Date()): string => `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;