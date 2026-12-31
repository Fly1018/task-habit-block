import {addDays, diffDays, type ISODate} from "./date";
import type {ThData} from "./model";
import {isTaskOverdue, isTaskPending, taskStatus} from "./actions";
import {
    anchorOf,
    bestStreak,
    currentStreak,
    habitRates,
    rateOf,
    rangeStats,
    weeklyRateSeries,
    type RateStat,
} from "./stats";
import type {ReportEntity} from "./report";

export interface WorkloadDay {
    date: ISODate;
    minutes: number;
    count: number;
    overdueCount: number;
}

export interface WorkloadSummary {
    days: WorkloadDay[];
    todayMinutes: number;
    weekMinutes: number;
    overdueCount: number;
    unscheduledCount: number;
    pendingCount: number;
}

export const taskWorkload = (entities: ReportEntity[], today: ISODate, days = 7): WorkloadSummary => {
    const buckets: WorkloadDay[] = Array.from({length: days}, (_, index) => ({
        date: addDays(today, index),
        minutes: 0,
        count: 0,
        overdueCount: 0,
    }));
    const lastDate = addDays(today, days - 1);
    let overdueCount = 0;
    let unscheduledCount = 0;
    let pendingCount = 0;
    for (const entity of entities) {
        const data = entity.data;
        if (data.kind !== "task" || !isTaskPending(data, today)) {
            continue;
        }
        pendingCount++;
        const minutes = data.estimate ?? 0;
        const due = data.due;
        if (!due) {
            unscheduledCount++;
            continue;
        }
        if (due < today) {
            overdueCount++;
            buckets[0].minutes += minutes;
            buckets[0].count++;
            buckets[0].overdueCount++;
            continue;
        }
        if (due > lastDate) {
            continue;
        }
        const bucket = buckets[diffDays(due, today)];
        bucket.minutes += minutes;
        bucket.count++;
    }
    return {
        days: buckets,
        todayMinutes: buckets[0]?.minutes ?? 0,
        weekMinutes: buckets.reduce((sum, day) => sum + day.minutes, 0),
        overdueCount,
        unscheduledCount,
        pendingCount,
    };
};

/** 最近 N 天每天完成的任务次数（按 task 的完成日志 / doneAt 去重统计）。 */
export const taskCompletionSeries = (
    entities: ReportEntity[],
    today: ISODate,
    days = 30,
): {date: ISODate; count: number}[] => {
    const counts = new Map<string, number>();
    const from = addDays(today, -(days - 1));
    for (const entity of entities) {
        const data = entity.data;
        if (data.kind !== "task") {
            continue;
        }
        const eventDates = new Set<string>();
        if (!data.repeat) {
            if (taskStatus(data) === "done" && data.doneAt) {
                eventDates.add(data.doneAt);
            }
        }
        for (const entry of data.log ?? []) {
            if (entry.op === "complete") {
                eventDates.add(entry.d);
            }
        }
        for (const date of eventDates) {
            if (date >= from && date <= today) {
                counts.set(date, (counts.get(date) ?? 0) + 1);
            }
        }
    }
    return Array.from({length: days}, (_, index) => {
        const date = addDays(from, index);
        return {date, count: counts.get(date) ?? 0};
    });
};

export interface HabitTrendSummary {
    id: string;
    title: string;
    rates: {week: RateStat; month: RateStat; last90: RateStat};
    current: number;
    best: number;
    totalDone: number;
    weekly: {start: ISODate; end: ISODate; done: number; expected: number; rate: number}[];
    valuesTotal30: number;
    quantity?: {target: number; unit?: string};
}

export const habitTrendSummary = (data: ThData, today: ISODate, weeks = 8, id = ""): HabitTrendSummary => {
    const rule = data.repeat ?? {freq: "daily" as const, interval: 1};
    const anchor = anchorOf(data, today);
    const history = data.history ?? [];
    const ctx = {skips: data.skips ?? [], pauses: data.pauses ?? []};
    const rates = habitRates(rule, anchor, history, today, ctx);
    const from = addDays(today, -29);
    let valuesTotal30 = 0;
    if (data.values) {
        for (const [day, value] of Object.entries(data.values)) {
            if (day >= from && day <= today) {
                valuesTotal30 += value;
            }
        }
    }
    return {
        id,
        title: data.title || "",
        rates,
        current: currentStreak(rule, anchor, new Set(history), today, ctx),
        best: bestStreak(rule, anchor, new Set(history), today, ctx),
        totalDone: history.length,
        weekly: weeklyRateSeries(rule, anchor, history, today, weeks, ctx),
        valuesTotal30: Math.round(valuesTotal30 * 100) / 100,
        quantity: data.quantity,
    };
};

export const averageHabitRate = (entities: ReportEntity[], today: ISODate): {week: number; month: number; last90: number; count: number} => {
    let weekDone = 0;
    let weekExpected = 0;
    let monthDone = 0;
    let monthExpected = 0;
    let d90Done = 0;
    let d90Expected = 0;
    let count = 0;
    for (const entity of entities) {
        const data = entity.data;
        if (data.kind !== "habit") {
            continue;
        }
        count++;
        const rule = data.repeat ?? {freq: "daily" as const, interval: 1};
        const anchor = anchorOf(data, today);
        const history = data.history ?? [];
        const ctx = {skips: data.skips ?? [], pauses: data.pauses ?? []};
        const rates = habitRates(rule, anchor, history, today, ctx);
        weekDone += rates.week.done;
        weekExpected += rates.week.expected;
        monthDone += rates.month.done;
        monthExpected += rates.month.expected;
        d90Done += rates.last90.done;
        d90Expected += rates.last90.expected;
    }
    return {
        week: rateOf(weekDone, weekExpected),
        month: rateOf(monthDone, monthExpected),
        last90: rateOf(d90Done, d90Expected),
        count,
    };
};

export interface HabitQuickStats {
    done: number;
    expected: number;
    rate: number;
    totalDone: number;
    current: number;
    valuesTotal30: number;
}

export const habitQuickStats = (entities: ReportEntity[], today: ISODate): HabitQuickStats => {
    const from = addDays(today, -29);
    let done = 0;
    let expected = 0;
    let totalDone = 0;
    let bestCurrent = 0;
    let valuesTotal30 = 0;
    for (const entity of entities) {
        const data = entity.data;
        if (data.kind !== "habit") {
            continue;
        }
        const rule = data.repeat ?? {freq: "daily" as const, interval: 1};
        const anchor = anchorOf(data, today);
        const history = data.history ?? [];
        const ctx = {skips: data.skips ?? [], pauses: data.pauses ?? []};
        const stat = rangeStats(rule, anchor, new Set(history), from, today, ctx);
        done += stat.done;
        expected += stat.expected;
        totalDone += history.length;
        bestCurrent = Math.max(bestCurrent, currentStreak(rule, anchor, new Set(history), today, ctx));
        if (data.values) {
            for (const [day, value] of Object.entries(data.values)) {
                if (day >= from && day <= today) {
                    valuesTotal30 += value;
                }
            }
        }
    }
    return {
        done,
        expected,
        rate: rateOf(done, expected),
        totalDone,
        current: bestCurrent,
        valuesTotal30: Math.round(valuesTotal30 * 100) / 100,
    };
};

/* ------------------------------------------------------------------ */
/* 本地规则：任务整理建议                                              */
/* ------------------------------------------------------------------ */

export type TriageField = "priority" | "due" | "estimate" | "note";

export interface TriageSuggestion {
    id: string;
    title: string;
    field: TriageField;
    /** priority: 1..3；due: ISO 日期；estimate: 分钟数；note: 无 */
    value?: string | number;
    reason: string;
}

const minutesText = (minutes: number): string => {
    if (minutes < 60) {
        return `${minutes} 分钟`;
    }
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return rest === 0 ? `${hours} 小时` : `${hours} 小时 ${rest} 分`;
};

const dueTextForTriage = (date: ISODate, today: ISODate): string => {
    const delta = diffDays(date, today);
    if (delta === 0) {
        return "今天";
    }
    if (delta === 1) {
        return "明天";
    }
    return date.slice(5);
};

/** 本地启发式：给待办生成可一键应用的整理建议（不联网也能用）。 */
export const buildTaskTriage = (entities: ReportEntity[], today: ISODate): TriageSuggestion[] => {
    const pending = entities
        .filter((entity) => entity.data.kind === "task" && isTaskPending(entity.data, today))
        .sort((a, b) => {
            const pa = a.data.priority ?? 0;
            const pb = b.data.priority ?? 0;
            if (pb !== pa) {
                return pb - pa;
            }
            return (a.data.due || "9999-12-31").localeCompare(b.data.due || "9999-12-31");
        });
    const workload = taskWorkload(entities, today, 7);
    const todayMinutes = workload.todayMinutes;
    const suggestions: TriageSuggestion[] = [];
    const used = new Set<string>();
    const push = (id: string, data: ThData, field: TriageField, value: string | number | undefined, reason: string): void => {
        if (!id || used.has(id)) {
            return;
        }
        used.add(id);
        suggestions.push({
            id,
            title: data.title || "未命名任务",
            field,
            value,
            reason,
        });
    };
    for (const entity of pending) {
        const data = entity.data;
        const id = entity.id ?? "";
        const priority = data.priority ?? 0;
        const due = data.due;
        if (due && due < today) {
            const lateDays = diffDays(today, due);
            const target = priority <= 1 && lateDays >= 3 ? addDays(today, 1) : today;
            push(
                id,
                data,
                "due",
                target,
                `已逾期 ${lateDays} 天，建议重新安排到${dueTextForTriage(target, today)}，避免一直挂起。`,
            );
            continue;
        }
        if (!due && priority >= 2) {
            push(id, data, "due", today, "高优先级任务还没有截止日期，建议安排到今天，确保会被看见。");
            continue;
        }
        if (todayMinutes > 240 && due === today && priority <= 1) {
            push(
                id,
                data,
                "due",
                addDays(today, 1),
                `今日预计耗时 ${minutesText(todayMinutes)}，已超过 4 小时，建议把低优先级任务顺延到明天。`,
            );
            continue;
        }
        if (due === today && !data.estimate) {
            push(id, data, "estimate", 30, "今天的任务还没填预计耗时，先按 30 分钟估算，便于评估今日负载。");
            continue;
        }
        if ((data.estimate ?? 0) >= 120 && (data.subtasks ?? []).length === 0) {
            push(id, data, "note", undefined, `预计耗时 ${minutesText(data.estimate ?? 0)} 且没有子任务，建议拆成 2–3 个可执行步骤。`);
        }
    }
    return suggestions.slice(0, 10);
};

/** 本地复盘文本（中文 Markdown），未配置 AI 或 AI 调用失败时使用。 */
export const buildLocalReview = (entities: ReportEntity[], today: ISODate, periodDays = 7): string => {
    const from = addDays(today, -(periodDays - 1));
    const series = taskCompletionSeries(entities, today, periodDays);
    const completed = series.reduce((sum, item) => sum + item.count, 0);
    const tasks = entities.filter((entity) => entity.data.kind === "task");
    const pending = tasks.filter((entity) => isTaskPending(entity.data, today));
    const overdue = tasks.filter((entity) => isTaskOverdue(entity.data, today));
    const workload = taskWorkload(entities, today, 7);
    const habitAvg = averageHabitRate(entities, today);
    const habits = entities.filter((entity) => entity.data.kind === "habit");
    const triage = buildTaskTriage(entities, today);

    const lines: string[] = [];
    lines.push(`## 复盘 ${from.slice(5)} ~ ${today.slice(5)}`);
    lines.push("");
    lines.push("### 完成情况");
    lines.push(`- 任务：期间完成 **${completed}** 次；当前待办 ${pending.length} 项，其中逾期 ${overdue.length} 项。`);
    if (habitAvg.count > 0) {
        lines.push(
            `- 习惯：共 ${habitAvg.count} 个，平均完成率 本周 **${Math.round(habitAvg.week * 100)}%** / 本月 ${Math.round(habitAvg.month * 100)}% / 近 90 天 ${Math.round(habitAvg.last90 * 100)}%。`,
        );
    } else {
        lines.push("- 习惯：还没有习惯卡片，可以先从 1 个小习惯开始。");
    }
    lines.push("");
    if (habits.length > 0) {
        lines.push("### 习惯表现");
        const ranked = habits
            .map((entity) => ({entity, summary: habitTrendSummary(entity.data, today, 1, entity.id ?? "")}))
            .sort((a, b) => b.summary.rates.week.rate - a.summary.rates.week.rate);
        for (const item of ranked.slice(0, 4)) {
            const rates = item.summary.rates;
            const qty = item.summary.quantity;
            const qtyText = qty ? `；近 30 天累计 ${item.summary.valuesTotal30}${qty.unit ?? ""}（目标 ${qty.target}${qty.unit ?? ""}/次）` : "";
            lines.push(
                `- **${item.summary.title || "未命名习惯"}**：本周 ${rates.week.done}/${rates.week.expected}（${Math.round(rates.week.rate * 100)}%），当前连续 ${item.summary.current}，最佳 ${item.summary.best}${qtyText}。`,
            );
        }
        lines.push("");
    }
    lines.push("### 工作量");
    lines.push(`- 今日预计 **${minutesText(workload.todayMinutes)}**（含 ${workload.overdueCount} 项逾期）；未来 7 天预计 ${minutesText(workload.weekMinutes)}。`);
    lines.push(`- 待办共 ${workload.pendingCount} 项，其中 ${workload.unscheduledCount} 项没有截止日。`);
    lines.push("");
    lines.push("### 下一步建议");
    if (triage.length === 0) {
        lines.push("- 当前安排比较均衡，可以保持节奏，优先完成今日重点。");
    } else {
        for (const item of triage.slice(0, 4)) {
            lines.push(`- **${item.title}**：${item.reason}`);
        }
    }
    return lines.join("\n");
};