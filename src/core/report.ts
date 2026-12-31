import {addDays, type ISODate} from "./date";
import type {ThData} from "./model";
import {isTaskFinished, isTaskOverdue, isTaskPending} from "./actions";
import {anchorOf, currentStreak, rangeStats, rateOf} from "./stats";

export type ReportSource = "task" | "habit" | "all";
export type ReportGroup = "none" | "tag" | "priority" | "source";
export type ReportMetric =
    | "count"
    | "done"
    | "pending"
    | "overdue"
    | "minutes"
    | "checkins"
    | "rate"
    | "streak";

export interface ReportConfig {
    id: string;
    name: string;
    source: ReportSource;
    /** 0 表示全部时间；习惯的完成率 / 打卡次数按该范围统计 */
    rangeDays: number;
    groupBy: ReportGroup;
    metrics: ReportMetric[];
}

export interface ReportEntity {
    id?: string;
    data: ThData;
    docTitle?: string;
}

export interface ReportResult {
    config: ReportConfig;
    columns: ReportMetric[];
    rows: {label: string; values: Record<ReportMetric, number>}[];
    totals: Record<ReportMetric, number>;
}

const SOURCES: ReportSource[] = ["task", "habit", "all"];
const GROUPS: ReportGroup[] = ["none", "tag", "priority", "source"];
const METRICS: ReportMetric[] = ["count", "done", "pending", "overdue", "minutes", "checkins", "rate", "streak"];
const RANGES = [0, 7, 30, 90];

export const defaultReportConfig = (): ReportConfig => ({
    id: `rpt_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name: "",
    source: "task",
    rangeDays: 30,
    groupBy: "none",
    metrics: ["count", "done", "pending", "overdue", "minutes"],
});

export const normalizeReportConfig = (input: unknown): ReportConfig | undefined => {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        return undefined;
    }
    const raw = input as Record<string, unknown>;
    const source = SOURCES.includes(raw.source as ReportSource) ? raw.source as ReportSource : "task";
    const groupBy = GROUPS.includes(raw.groupBy as ReportGroup) ? raw.groupBy as ReportGroup : "none";
    const rangeRaw = Number(raw.rangeDays);
    const rangeDays = RANGES.includes(rangeRaw) ? rangeRaw : 30;
    const metricsRaw = Array.isArray(raw.metrics) ? raw.metrics : [];
    const seen = new Set<ReportMetric>();
    const metrics: ReportMetric[] = [];
    for (const item of metricsRaw) {
        if (METRICS.includes(item as ReportMetric) && !seen.has(item as ReportMetric)) {
            seen.add(item as ReportMetric);
            metrics.push(item as ReportMetric);
        }
    }
    const fallback = defaultReportConfig();
    return {
        id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : fallback.id,
        name: typeof raw.name === "string" ? raw.name.trim().slice(0, 60) : "",
        source,
        rangeDays,
        groupBy,
        metrics: metrics.length > 0 ? metrics : fallback.metrics,
    };
};

const emptyValues = (): Record<ReportMetric, number> => ({
    count: 0,
    done: 0,
    pending: 0,
    overdue: 0,
    minutes: 0,
    checkins: 0,
    rate: 0,
    streak: 0,
});

/** 计算一组实体的统计指标；习惯的完成率用区间内 完成次数 / 应完成次数 汇总。 */
const computeMetrics = (entities: ReportEntity[], rangeDays: number, today: ISODate): Record<ReportMetric, number> => {
    const values = emptyValues();
    const from = rangeDays > 0 ? addDays(today, -(rangeDays - 1)) : "";
    let habitDone = 0;
    let habitExpected = 0;
    for (const entity of entities) {
        const data = entity.data;
        values.count++;
        if (data.kind === "task") {
            if (isTaskFinished(data, today)) {
                values.done++;
            }
            if (isTaskPending(data, today)) {
                values.pending++;
                values.minutes += data.estimate ?? 0;
            }
            if (isTaskOverdue(data, today)) {
                values.overdue++;
            }
            continue;
        }
        const rule = data.repeat ?? {freq: "daily" as const, interval: 1};
        const anchor = anchorOf(data, today);
        const history = data.history ?? [];
        const checkins = rangeDays > 0 ? history.filter((day) => day >= from && day <= today).length : history.length;
        values.checkins += checkins;
        const ctx = {skips: data.skips ?? [], pauses: data.pauses ?? []};
        const allTimeFrom = [data.created, anchor, ...history].filter((day): day is string => Boolean(day)).sort()[0] ?? today;
        const stat = rangeStats(rule, anchor, new Set(history), rangeDays > 0 ? from : allTimeFrom, today, ctx);
        habitDone += stat.done;
        habitExpected += stat.expected;
        values.streak = Math.max(values.streak, currentStreak(rule, anchor, new Set(history), today, ctx));
    }
    values.rate = rateOf(habitDone, habitExpected);
    return values;
};

const matchesSource = (data: ThData, source: ReportSource): boolean =>
    source === "all" || data.kind === source;

const groupEntities = (entities: ReportEntity[], groupBy: ReportGroup): {label: string; items: ReportEntity[]}[] => {
    if (groupBy === "none") {
        return [{label: "__all__", items: entities}];
    }
    const map = new Map<string, ReportEntity[]>();
    const push = (key: string, entity: ReportEntity): void => {
        const list = map.get(key);
        if (list) {
            list.push(entity);
        } else {
            map.set(key, [entity]);
        }
    };
    for (const entity of entities) {
        const data = entity.data;
        if (groupBy === "tag") {
            const tags = data.tags ?? [];
            if (tags.length === 0) {
                push("__untagged__", entity);
            } else {
                for (const tag of tags) {
                    push(tag, entity);
                }
            }
        } else if (groupBy === "priority") {
            push(String(data.kind === "task" ? data.priority ?? 0 : 0), entity);
        } else {
            push(entity.docTitle?.trim() || "—", entity);
        }
    }
    return Array.from(map.entries()).map(([label, items]) => ({label, items}));
};

export const buildReport = (entities: ReportEntity[], configInput: ReportConfig, today: ISODate): ReportResult => {
    const config = normalizeReportConfig(configInput) ?? defaultReportConfig();
    const scope = entities.filter((entity) => matchesSource(entity.data, config.source));
    const groups = groupEntities(scope, config.groupBy);
    const columns = config.metrics.filter((metric) => METRICS.includes(metric));
    const rows = groups.map((group) => ({
        label: group.label,
        values: computeMetrics(group.items, config.rangeDays, today),
    }));
    const totals = computeMetrics(scope, config.rangeDays, today);
    return {config, columns, rows, totals};
};