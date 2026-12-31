import {addDays, dayOf, diffDays, isValidISO, weekdayISO, type ISODate} from "./date";
import {
    blockingDependencies,
    isDependencyConflict,
    taskDateRange,
    taskDependencyIds,
    type DependencyRow,
    type TaskDateRange,
} from "./dependencies";
import type {ThData, ThTaskStatus} from "./model";
import {taskProject, type ThProject} from "./projects";

export const GANTT_ROW_HEIGHT = 44;
export const GANTT_LABEL_WIDTH = 260;
export const GANTT_MIN_RANGE_DAYS = 14;
export const GANTT_RANGE_PADDING = 2;

export interface GanttDay {
    date: ISODate;
    day: number;
    weekday: number;
    monthKey: string;
    isToday: boolean;
    isWeekend: boolean;
}

export interface GanttMonth {
    key: string;
    year: number;
    month: number;
    offset: number;
    span: number;
}

export interface GanttBar {
    id: string;
    title: string;
    start: ISODate;
    end: ISODate;
    startOffset: number;
    span: number;
    status: ThTaskStatus;
    pending: boolean;
    overdue: boolean;
    hasStart: boolean;
    hasDue: boolean;
    blockedBy: string[];
    dependsOn: string[];
    color?: string;
    subtaskDone: number;
    subtaskTotal: number;
}

export interface GanttLink {
    fromIndex: number;
    toIndex: number;
    fromId: string;
    toId: string;
    conflict: boolean;
}

export interface GanttModel {
    bars: GanttBar[];
    unscheduled: DependencyRow[];
    rangeStart: ISODate;
    rangeEnd: ISODate;
    days: GanttDay[];
    months: GanttMonth[];
    links: GanttLink[];
    dependencyCount: number;
    conflictCount: number;
    blockedCount: number;
    todayOffset: number | null;
    dayWidth: number;
    rowHeight: number;
    labelWidth: number;
}

export interface GanttBuildInput {
    rows: readonly DependencyRow[];
    /** 全量任务（用于计算被筛掉的前置任务是否完成）；缺省使用 rows。 */
    allRows?: readonly DependencyRow[];
    today: ISODate;
    projects?: readonly ThProject[];
}

const ganttStatus = (data: ThData, today: ISODate): ThTaskStatus => {
    if (data.repeat) {
        return (data.history ?? []).includes(today) ? "done" : "todo";
    }
    return data.status ?? (data.done ? "done" : "todo");
};

const dayWidthFor = (totalDays: number): number => {
    if (totalDays <= 45) {
        return 36;
    }
    if (totalDays <= 120) {
        return 30;
    }
    if (totalDays <= 240) {
        return 24;
    }
    return 18;
};

/** 构建甘特图视图模型：排期条、时间轴、月份分组、依赖连线与冲突统计。 */
export function buildGanttModel(input: GanttBuildInput): GanttModel {
    const {rows, today} = input;
    const allRows = input.allRows ?? rows;
    const projects = input.projects ?? [];
    const tasks = rows.filter((row) => row.data.kind === "task");

    const scheduled: {row: DependencyRow; range: TaskDateRange}[] = [];
    const unscheduled: DependencyRow[] = [];
    for (const row of tasks) {
        const range = taskDateRange(row.data);
        if (range) {
            scheduled.push({row, range});
        } else {
            unscheduled.push(row);
        }
    }

    if (scheduled.length === 0) {
        return {
            bars: [],
            unscheduled,
            rangeStart: today,
            rangeEnd: today,
            days: [],
            months: [],
            links: [],
            dependencyCount: 0,
            conflictCount: 0,
            blockedCount: 0,
            todayOffset: null,
            dayWidth: 36,
            rowHeight: GANTT_ROW_HEIGHT,
            labelWidth: GANTT_LABEL_WIDTH,
        };
    }

    scheduled.sort((a, b) => {
        if (a.range.start !== b.range.start) {
            return a.range.start.localeCompare(b.range.start);
        }
        if (a.range.end !== b.range.end) {
            return a.range.end.localeCompare(b.range.end);
        }
        return a.row.data.title.localeCompare(b.row.data.title, "zh-Hans-CN");
    });

    let earliest = scheduled[0].range.start;
    let latest = scheduled[0].range.end;
    for (const item of scheduled) {
        if (item.range.start < earliest) {
            earliest = item.range.start;
        }
        if (item.range.end > latest) {
            latest = item.range.end;
        }
    }
    const rangeStart = addDays(earliest, -GANTT_RANGE_PADDING);
    let rangeEnd = addDays(latest, GANTT_RANGE_PADDING);
    const minEnd = addDays(rangeStart, GANTT_MIN_RANGE_DAYS - 1);
    if (rangeEnd < minEnd) {
        rangeEnd = minEnd;
    }
    const totalDays = diffDays(rangeEnd, rangeStart) + 1;
    const dayWidth = dayWidthFor(totalDays);

    const bars: GanttBar[] = scheduled.map(({row, range}) => {
        const data = row.data;
        const status = ganttStatus(data, today);
        const pending = status === "todo" || status === "doing";
        const subtasks = data.subtasks ?? [];
        return {
            id: row.id,
            title: data.title || "",
            start: range.start,
            end: range.end,
            startOffset: diffDays(range.start, rangeStart),
            span: diffDays(range.end, range.start) + 1,
            status,
            pending,
            overdue: pending && Boolean(data.due) && (data.due as string) < today,
            hasStart: isValidISO(data.start),
            hasDue: isValidISO(data.due),
            blockedBy: blockingDependencies(row, allRows),
            dependsOn: taskDependencyIds(data),
            color: taskProject(data, projects)?.color,
            subtaskDone: subtasks.filter((item) => item.done).length,
            subtaskTotal: subtasks.length,
        };
    });

    const indexById = new Map(bars.map((bar, index) => [bar.id, index]));
    const rangeById = new Map(scheduled.map((item) => [item.row.id, item.range]));
    const links: GanttLink[] = [];
    for (let toIndex = 0; toIndex < bars.length; toIndex++) {
        const bar = bars[toIndex];
        for (const fromId of bar.dependsOn) {
            const fromIndex = indexById.get(fromId);
            if (fromIndex === undefined) {
                continue;
            }
            const fromRange = rangeById.get(fromId);
            const toRange = rangeById.get(bar.id);
            const conflict = Boolean(fromRange && toRange && isDependencyConflict(fromRange, toRange));
            links.push({
                fromIndex,
                toIndex,
                fromId,
                toId: bar.id,
                conflict,
            });
        }
    }

    const days: GanttDay[] = [];
    const months: GanttMonth[] = [];
    for (let offset = 0; offset < totalDays; offset++) {
        const date = addDays(rangeStart, offset);
        const monthKey = date.slice(0, 7);
        const weekday = weekdayISO(date);
        days.push({
            date,
            day: dayOf(date),
            weekday,
            monthKey,
            isToday: date === today,
            isWeekend: weekday >= 6,
        });
        const lastMonth = months[months.length - 1];
        if (lastMonth && lastMonth.key === monthKey) {
            lastMonth.span += 1;
        } else {
            months.push({
                key: monthKey,
                year: Number(date.slice(0, 4)),
                month: Number(date.slice(5, 7)),
                offset,
                span: 1,
            });
        }
    }

    const todayOffset = today >= rangeStart && today <= rangeEnd ? diffDays(today, rangeStart) : null;
    return {
        bars,
        unscheduled,
        rangeStart,
        rangeEnd,
        days,
        months,
        links,
        dependencyCount: links.length,
        conflictCount: links.filter((link) => link.conflict).length,
        blockedCount: bars.filter((bar) => bar.blockedBy.length > 0).length,
        todayOffset,
        dayWidth,
        rowHeight: GANTT_ROW_HEIGHT,
        labelWidth: GANTT_LABEL_WIDTH,
    };
}

/** 甘特图上方月份标题：优先本地化的「YYYY 年 M 月」，英文使用短月份名。 */
export const ganttMonthLabel = (month: Pick<GanttMonth, "year" | "month">, locale: "zh" | "en" = "zh"): string => {
    if (locale === "en") {
        const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        return `${names[month.month - 1] ?? month.month} ${month.year}`;
    }
    return `${month.year} 年 ${month.month} 月`;
};

/** 任务日期是否已具备甘特图排期条件。 */
export const isGanttScheduled = (data: ThData): boolean => Boolean(taskDateRange(data));

/** 日期范围标签：单日只显示一个日期。 */
export const ganttRangeLabel = (start: ISODate, end: ISODate): string =>
    isValidISO(start) && isValidISO(end) && start !== end ? `${start} → ${end}` : start;
