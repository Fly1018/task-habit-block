import type {ISODate} from "../core/date";
import type {ThRepeat} from "../core/model";
import type {TriageSuggestion} from "../core/insights";
import {
    type ReportConfig,
    type ReportMetric,
    type ReportResult,
} from "../core/report";
import type {IcsFeedStatus} from "../core/ics";
import type {PomodoroState} from "../core/pomodoro";
import type {OpenApiHealth} from "../core/openapi";
import type {PluginSettings} from "../core/settings";
import type {DashboardRow} from "./dashboard";
import {
    fmt,
    minutesText,
    percentText,
    priorityText,
    type TFunc,
} from "./labels";

export interface AIState {
    suggestions: TriageSuggestion[];
    triageSource?: "ai" | "local";
    triageTitle?: string;
    review: string;
    reviewSource?: "ai" | "local" | "fallback";
    reviewPeriodDays: number;
    busyKind?: "triage" | "review";
    error?: string;
}

export const defaultAIState = (): AIState => ({
    suggestions: [],
    review: "",
    reviewPeriodDays: 7,
});

export interface IcsUiState {
    status?: IcsFeedStatus;
    loaded: boolean;
    busy: boolean;
    error?: string;
}

export const defaultIcsUiState = (): IcsUiState => ({
    loaded: false,
    busy: false,
});

export interface OpenApiUiState {
    status?: OpenApiHealth;
    loaded: boolean;
    loading: boolean;
    error?: string;
}

export const defaultOpenApiUiState = (): OpenApiUiState => ({
    loaded: false,
    loading: false,
});

export interface ExtHost {
    t: TFunc;
    today: ISODate;
    rows: DashboardRow[];
    settings: PluginSettings;
    aiState: AIState;
    icsState: IcsUiState;
    openApiState: OpenApiUiState;
    pomodoroState: PomodoroState;
    pomodoroSelectedTaskId?: string;
    pomodoroSelectedSubtaskId?: string;
    activeReportId?: string;
    todayPickerOpen: boolean;
    weekOffset: number;
    quickAddKind: "task" | "habit";
    quickPrefillDate?: string;
    quickEditRow?: DashboardRow;
}

/* ------------------------------------------------------------------ */
/* 今日视图                                                            */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* 统计 / 报告视图                                                     */
/* ------------------------------------------------------------------ */

export const METRIC_LABEL: Record<ReportMetric, [string, string]> = {
    count: ["count", "数量"],
    done: ["done", "已完成"],
    pending: ["pending", "待办"],
    overdue: ["overdue", "逾期"],
    minutes: ["minutes", "待办预计耗时"],
    checkins: ["checkins", "打卡次数"],
    rate: ["rate", "完成率"],
    streak: ["streak", "最长连续"],
};

export const metricText = (t: TFunc, metric: ReportMetric, value: number): string => {
    if (metric === "rate") {
        return percentText(value);
    }
    if (metric === "minutes") {
        return minutesText(value, t) || "0";
    }
    return String(value);
};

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

export const reportToMarkdown = (host: ExtHost, config: ReportConfig, result: ReportResult): string => {
    const {t} = host;
    const head = `| ${[t("reportGroupCol", "分组"), ...result.columns.map((m) => t(METRIC_LABEL[m][0], METRIC_LABEL[m][1]))].join(" | ")} |`;
    const sep = `| ${["---", ...result.columns.map(() => "---")].join(" | ")} |`;
    const lines = [
        `# ${config.name || t("reportUntitled", "未命名报表")}`,
        "",
        head,
        sep,
        ...result.rows.map((row) => `| ${[reportGroupLabel(row.label, config, t), ...result.columns.map((m) => metricText(t, m, row.values[m]))].join(" | ")} |`),
    ];
    return lines.join("\n");
};

/* ------------------------------------------------------------------ */
/* AI 视图                                                             */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* 快速新增弹窗                                                        */
/* ------------------------------------------------------------------ */

const REPEAT_WEEKDAY_CN = ["一", "二", "三", "四", "五", "六", "日"];

/** 把重复规则编码成下拉框值，便于“智能识别日期”自动选中。 */
export const encodeRepeatValue = (rule: ThRepeat): string => {
    if (rule.freq === "workday") {
        return "workday";
    }
    if (rule.freq === "daily") {
        return "daily";
    }
    if (rule.freq === "weekly") {
        const days = [...new Set(rule.weekdays ?? [])].filter((day) => day >= 1 && day <= 7).sort((a, b) => a - b);
        return days.length > 0 ? `weekly:${days.join(",")}` : "weekly";
    }
    if (rule.freq === "monthly") {
        if (rule.day === 31) {
            return "monthly:last";
        }
        return rule.day ? `monthly:${rule.day}` : "monthly";
    }
    if (rule.freq === "yearly") {
        return rule.month && rule.day ? `yearly:${rule.month}-${rule.day}` : "yearly";
    }
    return "keep";
};

export const repeatSelectLabel = (value: string, t: TFunc): string => {
    if (!value) {
        return t("repeatNone", "不重复");
    }
    if (value === "keep") {
        return t("repeatKeep", "保持原重复规则");
    }
    if (value === "workday") {
        return t("repeatWorkday", "每个工作日");
    }
    if (value === "daily") {
        return t("repeatDaily", "每天");
    }
    if (value === "weekly") {
        return t("repeatWeekly", "每周");
    }
    if (value.startsWith("weekly:")) {
        const days = value.slice("weekly:".length).split(",").map(Number).filter((day) => day >= 1 && day <= 7);
        if (days.length > 0) {
            return `${t("repeatWeekly", "每周")}${days.map((day) => REPEAT_WEEKDAY_CN[day - 1]).join("、")}`;
        }
        return t("repeatWeekly", "每周");
    }
    if (value === "yearly") {
        return t("repeatYearly", "每年");
    }
    if (value.startsWith("yearly:")) {
        const parts = value.slice("yearly:".length).split("-").map(Number);
        const month = parts[0];
        const day = parts[1];
        if (Number.isInteger(month) && month >= 1 && month <= 12 && Number.isInteger(day) && day >= 1 && day <= 31) {
            return fmt(t("repeatYearlyDay", "每年 {m} 月 {d} 日"), {m: month, d: day});
        }
        return t("repeatYearly", "每年");
    }
    if (value === "monthly") {
        return t("repeatMonthly", "每月");
    }
    if (value === "monthly:last") {
        return t("repeatMonthlyLast", "每月最后一天");
    }
    if (value.startsWith("monthly:")) {
        const day = Number(value.slice("monthly:".length));
        if (day === 31) {
            return t("repeatMonthlyLast", "每月最后一天");
        }
        return day >= 1 && day <= 31
            ? `${t("repeatMonthly", "每月")}${day}${t("repeatDaySuffix", "号")}`
            : t("repeatMonthly", "每月");
    }
    return value;
};

/** 插件内统一的下拉选择控件（替代原生 select，避免思源 base-select 的蓝色描边和原生弹层）。 */
export const decodeRepeatSelectValue = (value: string, due?: string): ThRepeat | null | undefined => {
    if (!value) {
        return null;
    }
    if (value === "keep") {
        return undefined;
    }
    if (value === "workday") {
        return {freq: "workday", interval: 1};
    }
    if (value === "daily") {
        return {freq: "daily", interval: 1};
    }
    const dueDate = due && /^\d{4}-\d{2}-\d{2}$/.test(due) ? new Date(`${due}T00:00:00`) : new Date();
    if (value === "yearly" || value.startsWith("yearly:")) {
        let month = dueDate.getMonth() + 1;
        let day = dueDate.getDate();
        if (value.startsWith("yearly:")) {
            const parts = value.slice("yearly:".length).split("-").map(Number);
            if (Number.isInteger(parts[0]) && parts[0] >= 1 && parts[0] <= 12) {
                month = parts[0];
            }
            if (Number.isInteger(parts[1]) && parts[1] >= 1 && parts[1] <= 31) {
                day = parts[1];
            }
        }
        return {freq: "yearly", interval: 1, month, day};
    }
    if (value === "weekly" || value.startsWith("weekly:")) {
        const days = value.startsWith("weekly:")
            ? value.slice("weekly:".length).split(",").map(Number).filter((day) => day >= 1 && day <= 7)
            : [];
        if (days.length === 0) {
            const jsDay = dueDate.getDay();
            days.push(jsDay === 0 ? 7 : jsDay);
        }
        return {freq: "weekly", interval: 1, weekdays: [...new Set(days)].sort((a, b) => a - b)};
    }
    if (value === "monthly:last") {
        return {freq: "monthly", interval: 1, day: 31};
    }
    if (value === "monthly" || value.startsWith("monthly:")) {
        const parsed = value.startsWith("monthly:") ? Number(value.slice("monthly:".length)) : dueDate.getDate();
        const day = Math.min(31, Math.max(1, Number.isFinite(parsed) ? parsed : dueDate.getDate()));
        return {freq: "monthly", interval: 1, day};
    }
    return null;
};

