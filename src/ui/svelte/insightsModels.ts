import type {ISODate} from "../../core/date";
import {weekdayISO} from "../../core/date";
import {
    habitTrendSummary,
    taskCompletionSeries,
    taskWorkload,
} from "../../core/insights";
import {
    buildReport,
    type ReportConfig,
    type ReportGroup,
    type ReportMetric,
    type ReportSource,
} from "../../core/report";
import type {PluginSettings} from "../../core/settings";
import {fmt, minutesText, percentText, priorityText, shortDate, weekdayNames, type TFunc} from "../labels";
import {METRIC_LABEL, metricText} from "../dashboardExt";
import type {DashboardRow} from "../dashboard";

export interface ReportDraftInput {
    name: string;
    source: ReportSource;
    rangeDays: number;
    groupBy: ReportGroup;
    metrics: ReportMetric[];
}

export interface InsightBarView {
    label: string;
    sub: string;
    value: number;
    max: number;
    display: string;
    className: string;
    title: string;
}

export interface InsightBadgeView {
    cls: string;
    text: string;
}

export interface HabitTrendRateView {
    label: string;
    value: string;
    detail: string;
    percent: number;
}

export interface HabitTrendCardView {
    id: string;
    title: string;
    current: number;
    best: number;
    currentCls: string;
    rates: HabitTrendRateView[];
    spark: {height: string; title: string; current: boolean}[];
    foot: string;
}

export interface ReportChipView {
    id: string;
    name: string;
    active: boolean;
}

export interface ReportTableView {
    id: string;
    name: string;
    empty: boolean;
    emptyText: string;
    headers: {metric: ReportMetric; label: string}[];
    rows: {label: string; cells: string[]}[];
    total: {label: string; cells: string[]} | null;
    copyLabel: string;
    groupCol: string;
}

export interface ReportMetricOption {
    metric: ReportMetric;
    label: string;
    defaultSelected: boolean;
}

export interface InsightsViewModel {
    workloadTitle: string;
    workloadBadges: InsightBadgeView[];
    workloadBars: InsightBarView[];
    workloadWarn: string;
    taskTitle: string;
    taskTotalHint: string;
    taskBars: InsightBarView[];
    habitTitle: string;
    habitCount: number;
    habitEmpty: string;
    habitCards: HabitTrendCardView[];
    reportTitle: string;
    reportChips: ReportChipView[];
    reportTable: ReportTableView | null;
    reportNone: string;
    reportBuilderOpen: boolean;
    builderTitle: string;
    labels: {
        name: string;
        source: string;
        range: string;
        group: string;
        metrics: string;
        hint: string;
        save: string;
        namePlaceholder: string;
    };
    sourceOptions: {value: string; label: string}[];
    rangeOptions: {value: string; label: string}[];
    groupOptions: {value: string; label: string}[];
    metricOptions: ReportMetricOption[];
    defaultMetrics: ReportMetric[];
    reportNameFallbackCount: number;
    t: TFunc;
}

const reportGroupLabel = (label: string, config: ReportConfig, t: TFunc): string => {
    if (label === "__all__") {
        return t("reportGroupAll", "全部");
    }
    if (label === "__untagged__") {
        return t("reportGroupUntagged", "未分类");
    }
    if (config.groupBy === "priority") {
        return Number(label) === 0 ? t("priorityNone", "无优先级") : priorityText(Number(label), t);
    }
    if (config.groupBy === "tag") {
        return `#${label}`;
    }
    return label;
};

export interface InsightsHostInput {
    t: TFunc;
    today: ISODate;
    rows: DashboardRow[];
    settings: PluginSettings;
    activeReportId?: string;
}

export function buildInsightsViewModel(host: InsightsHostInput): InsightsViewModel {
    const {t, today, rows, settings} = host;

    const workload = taskWorkload(rows, today, 7);
    const maxMinutes = Math.max(60, ...workload.days.map((day) => day.minutes));
    const names = weekdayNames(t);
    const workloadBars: InsightBarView[] = workload.days.map((day, index) => ({
        label: index === 0 ? t("today", "今天") : names[weekdayISO(day.date) - 1] ?? "",
        sub: shortDate(day.date),
        value: day.minutes,
        max: maxMinutes,
        display: day.minutes > 0 ? minutesText(day.minutes, t) : "0",
        className: `${index === 0 ? "is-today" : ""}${day.minutes > 240 ? " is-overload" : ""}`,
        title: fmt(t("workloadDayTitle", "{date}：{count} 项待办，预计 {minutes}"), {
            date: day.date,
            count: day.count,
            minutes: minutesText(day.minutes, t) || "0",
        }),
    }));

    const series = taskCompletionSeries(rows, today, 14);
    const maxCount = Math.max(1, ...series.map((item) => item.count));
    const totalDone = series.reduce((sum, item) => sum + item.count, 0);
    const taskBars: InsightBarView[] = series.map((item, index) => ({
        label: index % 2 === 0 || index === series.length - 1 ? item.date.slice(8) : "",
        sub: index === series.length - 1 ? t("today", "今天") : item.date.slice(5, 7),
        value: item.count,
        max: maxCount,
        display: item.count > 0 ? String(item.count) : "",
        className: index === series.length - 1 ? "is-today" : "",
        title: `${item.date} · ${fmt(t("taskTrendCount", "完成 {n} 次"), {n: item.count})}`,
    }));

    const habitRows = rows.filter((row) => row.data.kind === "habit");
    const habitCards: HabitTrendCardView[] = habitRows.map((row) => {
        const summary = habitTrendSummary(row.data, today, 8, row.id);
        const rates: HabitTrendRateView[] = [
            [t("trendWeek", "本周"), percentText(summary.rates.week.rate), summary.rates.week.rate, `${summary.rates.week.done}/${summary.rates.week.expected}`],
            [t("trendMonth", "本月"), percentText(summary.rates.month.rate), summary.rates.month.rate, `${summary.rates.month.done}/${summary.rates.month.expected}`],
            [t("trend90", "近 90 天"), percentText(summary.rates.last90.rate), summary.rates.last90.rate, `${summary.rates.last90.done}/${summary.rates.last90.expected}`],
        ].map(([label, value, rate, detail]) => ({
            label: label as string,
            value: value as string,
            detail: detail as string,
            percent: Math.round((rate as number) * 100),
        }));
        const spark = summary.weekly.map((week, index) => ({
            height: `${Math.max(3, Math.round(week.rate * 100))}%`,
            title: `${week.start} ~ ${week.end} · ${percentText(week.rate)}（${week.done}/${week.expected}）`,
            current: index === summary.weekly.length - 1,
        }));
        const footBits: string[] = [fmt(t("trendTotalDone", "累计完成 {n} 次"), {n: summary.totalDone})];
        if (summary.quantity) {
            footBits.push(fmt(t("trendQty30", "近 30 天累计 {v}{unit}"), {
                v: summary.valuesTotal30,
                unit: summary.quantity.unit ?? "",
            }));
        }
        return {
            id: row.id,
            title: row.data.title || t("unnamedHabit", "未命名习惯"),
            current: summary.current,
            best: summary.best,
            currentCls: summary.current > 0 ? "thb-badge--streak" : "thb-badge--muted",
            rates,
            spark,
            foot: footBits.join(" · "),
        };
    });

    const reports = settings.reports;
    const active = reports.find((item) => item.id === host.activeReportId) ?? reports[0];
    let reportTable: ReportTableView | null = null;
    if (active) {
        const result = buildReport(rows.map((row) => ({id: row.id, data: row.data, docTitle: row.sourceName})), active, today);
        const headers = result.columns.map((metric) => ({
            metric,
            label: t(METRIC_LABEL[metric][0], METRIC_LABEL[metric][1]),
        }));
        reportTable = {
            id: active.id,
            name: active.name || t("reportUntitled", "未命名报表"),
            empty: result.rows.length === 0,
            emptyText: t("reportEmpty", "没有符合条件的数据"),
            headers,
            rows: result.rows.map((row) => ({
                label: reportGroupLabel(row.label, active, t),
                cells: result.columns.map((metric) => metricText(t, metric, row.values[metric])),
            })),
            total: active.groupBy !== "none" && result.rows.length > 1
                ? {
                    label: t("reportTotal", "总计（去重）"),
                    cells: result.columns.map((metric) => metricText(t, metric, result.totals[metric])),
                }
                : null,
            copyLabel: `📋 ${t("reportCopy", "复制 Markdown")}`,
            groupCol: t("reportGroupCol", "分组"),
        };
    }

    const defaultMetrics: ReportMetric[] = ["count", "done", "pending", "overdue", "minutes"];
    const metricOptions: ReportMetricOption[] = (Object.keys(METRIC_LABEL) as ReportMetric[]).map((metric) => ({
        metric,
        label: t(METRIC_LABEL[metric][0], METRIC_LABEL[metric][1]),
        defaultSelected: defaultMetrics.includes(metric),
    }));

    return {
        workloadTitle: `📊 ${t("workloadTitle", "工作量分析（未来 7 天）")}`,
        workloadBadges: [
            {cls: "thb-badge--estimate", text: fmt(t("workloadToday", "今日预计 {v}"), {v: minutesText(workload.todayMinutes, t) || "0"})},
            {cls: "thb-badge--due", text: fmt(t("workloadWeek", "7 天预计 {v}"), {v: minutesText(workload.weekMinutes, t) || "0"})},
            {cls: workload.overdueCount > 0 ? "thb-badge--due is-overdue" : "thb-badge--muted", text: fmt(t("workloadOverdue", "逾期 {n} 项"), {n: workload.overdueCount})},
            {cls: "thb-badge--muted", text: fmt(t("workloadUnscheduled", "无日期 {n} 项"), {n: workload.unscheduledCount})},
        ],
        workloadBars,
        workloadWarn: workload.days.some((day) => day.minutes > 240)
            ? t("workloadWarn", "有单日预计超过 4 小时，建议把低优先级任务分散到其他日期，或使用 AI 整理建议。")
            : "",
        taskTitle: `📈 ${t("taskTrendTitle", "任务完成趋势（近 14 天）")}`,
        taskTotalHint: fmt(t("taskTrendTotal", "共完成 {n} 次"), {n: totalDone}),
        taskBars,
        habitTitle: `🔥 ${t("habitTrendTitle", "习惯趋势")}`,
        habitCount: habitRows.length,
        habitEmpty: t("habitTrendEmpty", "还没有习惯数据"),
        habitCards,
        reportTitle: `🧾 ${t("reportTitle", "自定义统计报表")}`,
        reportChips: reports.map((item) => ({
            id: item.id,
            name: item.name || t("reportUntitled", "未命名报表"),
            active: Boolean(active && item.id === active.id),
        })),
        reportTable,
        reportNone: t("reportNone", "还没有保存的报表，在下方配置一个并点击「生成并保存」。"),
        reportBuilderOpen: reports.length === 0,
        builderTitle: `＋ ${t("reportBuilderTitle", "新建自定义报表")}`,
        labels: {
            name: t("reportName", "名称"),
            source: t("reportSource", "数据范围"),
            range: t("reportRange", "时间范围"),
            group: t("reportGroup", "分组方式"),
            metrics: t("reportMetrics", "指标"),
            hint: t("reportMetricHint", "任务建议：数量 / 已完成 / 待办 / 逾期 / 预计耗时；习惯建议：数量 / 打卡次数 / 完成率 / 最长连续。"),
            save: `＋ ${t("reportSave", "生成并保存报表")}`,
            namePlaceholder: t("reportNamePlaceholder", "报表名称，如：本周任务概览"),
        },
        sourceOptions: [
            {value: "task", label: t("task", "任务")},
            {value: "habit", label: t("habit", "习惯")},
            {value: "all", label: t("reportSourceAll", "全部")},
        ],
        rangeOptions: [
            {value: "7", label: t("range7", "近 7 天")},
            {value: "30", label: t("range30", "近 30 天")},
            {value: "90", label: t("range90", "近 90 天")},
            {value: "0", label: t("rangeAll", "全部时间")},
        ],
        groupOptions: [
            {value: "none", label: t("groupNone", "不分组（汇总）")},
            {value: "tag", label: t("groupTag", "按标签")},
            {value: "priority", label: t("groupPriority", "按优先级")},
            {value: "source", label: t("groupSource", "按来源文档")},
        ],
        metricOptions,
        defaultMetrics,
        reportNameFallbackCount: reports.length + 1,
        t,
    };
}
