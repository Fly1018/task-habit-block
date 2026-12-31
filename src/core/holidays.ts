import {weekdayISO, type ISODate} from "./date";

/**
 * 中国内地法定节假日与调休上班日（依据国务院办公厅 2024–2027 年节假日安排）。
 * 仅收录放假日与周末调休上班日；普通周末由 weekdayISO 判断。
 * 未收录年份的工作日回退为「周一至周五」，且不跳过法定节假日。
 */
export const CN_HOLIDAY_YEARS = [2024, 2025, 2026, 2027] as const;
export const CN_HOLIDAY_COVERAGE = "2024–2027";

const HOLIDAY_RANGES: [ISODate, ISODate][] = [
    // 2026
    ["2026-01-01", "2026-01-03"],
    ["2026-02-15", "2026-02-23"],
    ["2026-04-04", "2026-04-06"],
    ["2026-05-01", "2026-05-05"],
    ["2026-06-19", "2026-06-21"],
    ["2026-09-25", "2026-09-27"],
    ["2026-10-01", "2026-10-07"],
    // 2027
    ["2027-01-01", "2027-01-03"],
    ["2027-02-05", "2027-02-13"],
    ["2027-04-03", "2027-04-05"],
    ["2027-05-01", "2027-05-05"],
    ["2027-06-09", "2027-06-09"],
    ["2027-09-15", "2027-09-15"],
    ["2027-10-01", "2027-10-07"],
    // 2025
    ["2025-01-01", "2025-01-01"],
    ["2025-01-28", "2025-02-04"],
    ["2025-04-04", "2025-04-06"],
    ["2025-05-01", "2025-05-05"],
    ["2025-05-31", "2025-06-02"],
    ["2025-10-01", "2025-10-08"],
    // 2024
    ["2024-01-01", "2024-01-01"],
    ["2024-02-10", "2024-02-17"],
    ["2024-04-04", "2024-04-06"],
    ["2024-05-01", "2024-05-05"],
    ["2024-06-10", "2024-06-10"],
    ["2024-09-15", "2024-09-17"],
    ["2024-10-01", "2024-10-07"],
];

const MAKEUP_WORKDAYS: ISODate[] = [
    // 2026
    "2026-01-04", "2026-02-14", "2026-02-28", "2026-05-09", "2026-09-20", "2026-10-10",
    // 2027
    "2027-01-31", "2027-02-14", "2027-05-08", "2027-09-26", "2027-10-09",
    // 2025
    "2025-01-26", "2025-02-08", "2025-04-27", "2025-09-28", "2025-10-11",
    // 2024
    "2024-02-04", "2024-02-18", "2024-04-07", "2024-04-28", "2024-05-11",
    "2024-09-14", "2024-09-29", "2024-10-12",
];

const addDateRange = (set: Set<ISODate>, from: ISODate, to: ISODate): void => {
    let cursor = from;
    let guard = 0;
    while (cursor <= to && guard < 40) {
        set.add(cursor);
        const date = new Date(`${cursor}T00:00:00Z`);
        date.setUTCDate(date.getUTCDate() + 1);
        cursor = date.toISOString().slice(0, 10);
        guard++;
    }
};

const HOLIDAY_SET = (() => {
    const set = new Set<ISODate>();
    for (const [from, to] of HOLIDAY_RANGES) {
        addDateRange(set, from, to);
    }
    return set;
})();

const MAKEUP_SET = new Set<ISODate>(MAKEUP_WORKDAYS);

/** 年份是否有内置的法定节假日 / 调休数据。 */
export const hasCNHolidayData = (year: number): boolean =>
    (CN_HOLIDAY_YEARS as readonly number[]).includes(year);

/** 是否为中国内地法定放假日（含假期内的周末）。 */
export const isCNHoliday = (date: ISODate): boolean => HOLIDAY_SET.has(date);

/** 是否为调休上班日（周末但需要上班）。 */
export const isCNMakeupWorkday = (date: ISODate): boolean => MAKEUP_SET.has(date);

/**
 * 是否为中国内地法定工作日：
 * 调休上班日 → 是；法定放假日 → 否；其余按周一至周五。
 * 未收录年份回退为周一至周五。
 */
export const isCNWorkday = (date: ISODate): boolean => {
    if (MAKEUP_SET.has(date)) {
        return true;
    }
    if (HOLIDAY_SET.has(date)) {
        return false;
    }
    return weekdayISO(date) <= 5;
};
