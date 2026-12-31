import {addDays, isValidISO, startOfWeek, type ISODate} from "./date";

/** 任务时间范围筛选（v0.24）：全部 / 今天 / 本周（按周一对齐）/ 已逾期 / 自定义日期范围。 */
export type DueFilter = "all" | "today" | "overdue" | "week" | "custom";

export const DUE_FILTERS: readonly DueFilter[] = ["all", "today", "overdue", "week", "custom"];

export const isDueFilter = (value: unknown): value is DueFilter =>
    typeof value === "string" && (DUE_FILTERS as readonly string[]).includes(value);

export interface WeekRange {
    /** 周一 */
    start: ISODate;
    /** 周日 */
    end: ISODate;
    /** 周一至周日共 7 天 */
    days: ISODate[];
}

/** 以周一为一周起点，按 offset 周偏移计算 7 天范围（0 = 本周）。 */
export const weekRange = (today: ISODate, offset = 0): WeekRange => {
    const base = isValidISO(today) ? today : new Date().toISOString().slice(0, 10);
    const start = addDays(startOfWeek(base), Math.trunc(offset) * 7);
    const days = Array.from({length: 7}, (_, index) => addDays(start, index));
    return {start, end: days[6], days};
};

/** 判断截止日期是否落在 [from, to] 范围内；未填日期或两端都无效时返回 false（无日期不参与日期范围）。 */
export const dueInRange = (due: string | undefined, from?: string, to?: string): boolean => {
    if (!due || !isValidISO(due)) {
        return false;
    }
    const hasFrom = isValidISO(from);
    const hasTo = isValidISO(to);
    if (!hasFrom && !hasTo) {
        return false;
    }
    if (hasFrom && due < (from as string)) {
        return false;
    }
    if (hasTo && due > (to as string)) {
        return false;
    }
    return true;
};

export interface DueFilterInput {
    due: DueFilter;
    customFrom?: string;
    customTo?: string;
}

/**
 * 统一的时间范围过滤：
 * - all：不过滤
 * - today：截止日期等于今天
 * - overdue：早于今天
 * - week：落在 weekOffset 指向的自然周（周一至周日）
 * - custom：落在自定义日期范围内（只填一端时按单端过滤）
 */
export const matchesDueFilter = (
    due: string | undefined,
    filters: DueFilterInput,
    today: ISODate,
    weekOffset = 0,
): boolean => {
    switch (filters.due) {
        case "today":
            return due === today;
        case "overdue":
            return Boolean(due) && (due as string) < today;
        case "week": {
            const range = weekRange(today, weekOffset);
            return dueInRange(due, range.start, range.end);
        }
        case "custom":
            return dueInRange(due, filters.customFrom, filters.customTo);
        case "all":
        default:
            return true;
    }
};

export interface WeekPresetState {
    status: string;
    due: string;
    taskView: string;
    groupMode: string;
    weekOffset: number;
}

/** 「本周排期」预设高亮条件：未完成 + 本周 + 周视图 + 按天分组 + 停留在本周。 */
export const isWeekPresetActive = (state: WeekPresetState): boolean =>
    state.status === "open"
    && state.due === "week"
    && state.taskView === "week"
    && state.groupMode === "day"
    && state.weekOffset === 0;

/** 按 id 去重（保留首次出现）：避免同一习惯 / 任务被重复行渲染多次。 */
export const dedupeRowsById = <T extends {id: string}>(rows: readonly T[]): T[] => {
    const seen = new Set<string>();
    const result: T[] = [];
    for (const row of rows) {
        if (seen.has(row.id)) {
            continue;
        }
        seen.add(row.id);
        result.push(row);
    }
    return result;
};

/**
 * 周视图习惯按「标题归一化」去重（保留首次出现）：
 * 不同文档里可能存在同名习惯块（例如两个「每日喝水」），周视图同一天只展示一次，避免同一天同一习惯重复渲染。
 */
export const dedupeRowsByTitle = <T>(rows: readonly T[], titleOf: (row: T) => string | undefined): T[] => {
    const seen = new Set<string>();
    const result: T[] = [];
    for (const row of rows) {
        const key = (titleOf(row) ?? "").trim().toLocaleLowerCase();
        if (key) {
            if (seen.has(key)) {
                continue;
            }
            seen.add(key);
        }
        result.push(row);
    }
    return result;
};