import type {ISODate} from "../../core/date";
import {addDays, diffDays} from "../../core/date";
import {
    isChecked,
    isHabitPaused,
    isSkippedOn,
    isTaskCancelled,
    isTaskFinished,
    isTaskPending,
    taskStatus,
} from "../../core/actions";
import {isQuantityHabit} from "../../core/model";
import {anchorOf, currentStreak} from "../../core/stats";
import {taskWorkload} from "../../core/insights";
import {
    dueText,
    fmt,
    minutesText,
    priorityText,
    quantityText,
    repeatText,
    shortDate,
    type TFunc,
} from "../labels";
import type {DashboardRow} from "../dashboard";

export interface TodayBadge {
    cls: string;
    text: string;
    title?: string;
    projectId?: string;
}

export interface TodayTaskItemView {
    id: string;
    title: string;
    checked: boolean;
    cancelled: boolean;
    overdue: boolean;
    disabled: boolean;
    checkTitle: string;
    sourceHint: string;
    extraClass: string;
    badges: TodayBadge[];
    postpone: boolean;
    skip: boolean;
}

export interface TodayHabitItemView {
    id: string;
    title: string;
    checked: boolean;
    paused: boolean;
    disabled: boolean;
    checkTitle: string;
    sourceHint: string;
    badges: TodayBadge[];
    quantity: boolean;
}

export interface TodayRecentView {
    id: string;
    date: string;
    icon: string;
    title: string;
    sourceHint: string;
}

export interface TodayPickerRowView {
    id: string;
    title: string;
    meta: string;
    selected: boolean;
    disabled: boolean;
    action: string;
}

export interface TodayViewModel {
    heroTitle: string;
    heroSub: string;
    heroBadges: TodayBadge[];
    heroRate: number;
    focusSummaryTitle: string;
    focusStats: string[];
    focusLive: string;
    focusLiveRunning: boolean;
    focusOpenLabel: string;
    focusTitle: string;
    focusCount: number;
    focusBtnLabel: string;
    focusBtnActive: boolean;
    focusHint: string;
    focusEmpty: string;
    focusHasRows: boolean;
    focusRows: TodayTaskItemView[];
    focusManual: boolean;
    pickerOpen: boolean;
    pickerHint: string;
    pickerRows: TodayPickerRowView[];
    pickerEmpty: boolean;
    pickerAuto: boolean;
    todayTitle: string;
    todayCount: number;
    todayRows: TodayTaskItemView[];
    todayEmpty: string;
    overdueTitle: string;
    overdueCount: number;
    overdueRows: TodayTaskItemView[];
    habitTitle: string;
    habitCount: number;
    habitEmpty: string;
    habitRows: TodayHabitItemView[];
    recentTitle: string;
    recentCount: number;
    recentRange: string;
    recentEmpty: string;
    recentItems: TodayRecentView[];
    t: TFunc;
}

const sortTasks = (rows: DashboardRow[]): DashboardRow[] => [...rows].sort((a, b) => {
    const pa = a.data.priority ?? 0;
    const pb = b.data.priority ?? 0;
    if (pb !== pa) {
        return pb - pa;
    }
    const da = a.data.due || "9999-12-31";
    const db = b.data.due || "9999-12-31";
    if (da !== db) {
        return da.localeCompare(db);
    }
    return (b.data.estimate ?? 0) - (a.data.estimate ?? 0);
});

const sortFocusCandidates = (rows: DashboardRow[], today: ISODate): DashboardRow[] =>
    [...rows]
        .filter((row) => row.data.kind === "task" && isTaskPending(row.data, today))
        .sort((a, b) => {
            const oa = a.data.due && a.data.due < today ? 1 : 0;
            const ob = b.data.due && b.data.due < today ? 1 : 0;
            if (ob !== oa) {
                return ob - oa;
            }
            return (b.data.priority ?? 0) - (a.data.priority ?? 0);
        });

const projectBadge = (row: DashboardRow, projects: readonly {id: string; title: string; color: string}[], t: TFunc): TodayBadge | null => {
    const data = row.data;
    if (data.kind !== "task" || !data.projectId) {
        return null;
    }
    const project = projects.find((item) => item.id === data.projectId);
    if (!project) {
        return null;
    }
    return {
        cls: `thb-badge--project thb-badge--parent is-color-${project.color} is-compact`,
        text: `↳ ${t("fromProject", "来自项目")} · ${project.title}`,
        title: fmt(t("projectParentBadgeTitle", "来自项目：{title}（点击查看父项目）"), {title: project.title}),
        projectId: project.id,
    };
};

const taskBadges = (row: DashboardRow, t: TFunc, today: ISODate, projects: readonly {id: string; title: string; color: string}[]): TodayBadge[] => {
    const data = row.data;
    const result: TodayBadge[] = [];
    const project = projectBadge(row, projects, t);
    if (project) {
        result.push(project);
    }
    if (data.due) {
        const pending = isTaskPending(data, today);
        const overdue = pending && data.due < today;
        const donePlain = !data.repeat && (taskStatus(data) === "done" || isTaskCancelled(data));
        let cls = donePlain ? "thb-badge--due thb-badge--muted" : "thb-badge--due";
        if (overdue) {
            cls += " is-overdue";
        } else if (!donePlain && data.due === today) {
            cls += " is-today";
        }
        result.push({
            cls,
            text: `📅 ${donePlain ? shortDate(data.due) : dueText(data.due, today, t)}`,
            title: data.due,
        });
    }
    if (data.kind === "task" && data.priority) {
        result.push({cls: `thb-badge--priority is-p${data.priority}`, text: priorityText(data.priority, t)});
    }
    if (data.estimate) {
        result.push({cls: "thb-badge--estimate", text: `⏱ ${minutesText(data.estimate, t)}`});
    }
    if (data.repeat) {
        result.push({cls: "thb-badge--repeat", text: `🔁 ${repeatText(data.repeat, t)}`});
    }
    if (data.repeat && isChecked(data, today) && data.due) {
        result.push({cls: "thb-badge--done", text: `✓ ${fmt(t("nextDue", "下次 {date}"), {date: shortDate(data.due)})}`});
    }
    for (const tag of data.tags ?? []) {
        result.push({cls: "thb-badge--tag", text: `#${tag}`});
    }
    return result;
};

const buildTaskItem = (
    row: DashboardRow,
    t: TFunc,
    today: ISODate,
    projects: readonly {id: string; title: string; color: string}[],
    busy: ReadonlySet<string>,
    extraClass = "",
): TodayTaskItemView => {
    const data = row.data;
    const checked = isChecked(data, today);
    const pending = isTaskPending(data, today);
    const cancelled = isTaskCancelled(data);
    const overdue = pending && Boolean(data.due) && (data.due as string) < today;
    return {
        id: row.id,
        title: data.title || t("unnamedTask", "未命名任务"),
        checked,
        cancelled,
        overdue,
        disabled: (cancelled && !checked) || busy.has(row.id),
        checkTitle: checked ? t("markUndone", "取消完成") : t("markDone", "标记完成"),
        sourceHint: row.storage === "standalone"
            ? t("standaloneTaskSourceHint", "仅保存在插件数据中，没有写入任何文档")
            : t("openSource", "打开来源文档"),
        extraClass,
        badges: taskBadges(row, t, today, projects),
        postpone: pending,
        skip: pending && Boolean(data.repeat),
    };
};

const buildHabitItem = (
    row: DashboardRow,
    t: TFunc,
    today: ISODate,
    busy: ReadonlySet<string>,
): TodayHabitItemView => {
    const data = row.data;
    const rule = data.repeat ?? {freq: "daily" as const, interval: 1};
    const anchor = anchorOf(data, today);
    const history = new Set(data.history ?? []);
    const ctx = {skips: data.skips ?? [], pauses: data.pauses ?? []};
    const checked = isChecked(data, today);
    const paused = isHabitPaused(data, today);
    const skippedToday = isSkippedOn(data, today);
    const streak = currentStreak(rule, anchor, history, today, ctx);
    const badges: TodayBadge[] = [];
    if (streak > 0) {
        badges.push({cls: "thb-badge--streak", text: `🔥 ${streak}`});
    }
    if (isQuantityHabit(data) && data.quantity) {
        const actual = data.values?.[today] ?? 0;
        badges.push({cls: `thb-badge--quantity${checked ? " is-done" : ""}`, text: `🎯 ${quantityText(data.quantity, actual)}`});
    }
    if (skippedToday && !checked && !paused) {
        badges.push({cls: "thb-badge--skipped", text: `⏭ ${t("skippedBadge", "已跳过")}`});
    }
    badges.push({cls: "thb-badge--repeat", text: `🔁 ${repeatText(rule, t)}`});
    return {
        id: row.id,
        title: data.title || t("unnamedHabit", "未命名习惯"),
        checked,
        paused,
        disabled: (paused && !checked) || busy.has(row.id),
        checkTitle: paused ? t("pausedBadge", "已暂停") : checked ? t("uncheckToday", "取消今日打卡") : t("checkToday", "今日打卡"),
        sourceHint: row.storage === "standalone"
            ? t("standaloneTaskSourceHint", "仅保存在插件数据中，没有写入任何文档")
            : t("openSource", "打开来源文档"),
        badges,
        quantity: Boolean(isQuantityHabit(data) && data.quantity && !paused),
    };
};

export interface TodayHostInput {
    t: TFunc;
    today: ISODate;
    rows: DashboardRow[];
    settings: {
        focusDate?: string;
        focusIds: string[];
        projects: readonly {id: string; title: string; color: string}[];
        pomodoro: {dailyGoal: number};
    };
    pomodoroState: {dailyDate?: string; dailyCount: number; dailyMinutes: number; phase: string; running: boolean};
    todayPickerOpen: boolean;
    busy: ReadonlySet<string>;
}

export function buildTodayViewModel(host: TodayHostInput): TodayViewModel {
    const {t, today, rows, settings} = host;
    const tasks = rows.filter((row) => row.data.kind === "task");
    const habits = rows.filter((row) => row.data.kind === "habit");
    const pending = tasks.filter((row) => isTaskPending(row.data, today));
    const dueToday = sortTasks(pending.filter((row) => row.data.due === today));
    const overdue = sortTasks(pending.filter((row) => Boolean(row.data.due) && (row.data.due as string) < today))
        .sort((a, b) => (a.data.due as string).localeCompare(b.data.due as string));
    const habitsActive = habits.filter((row) => !isHabitPaused(row.data, today) && !isSkippedOn(row.data, today));
    const habitsDone = habitsActive.filter((row) => isChecked(row.data, today)).length;
    const tasksDoneToday = tasks.filter((row) => isTaskFinished(row.data, today)).length;
    const totalTasks = tasksDoneToday + dueToday.length + overdue.length;
    const totalHabits = habitsActive.length;
    const overallDone = tasksDoneToday + habitsDone;
    const overallTotal = totalTasks + totalHabits;
    const overallRate = overallTotal > 0 ? overallDone / overallTotal : 0;
    const workload = taskWorkload(rows, today, 7);
    const heroes: TodayBadge[] = [
        {cls: "thb-badge--due", text: `☑ ${fmt(t("todayTaskProgress", "任务 {done}/{total}"), {done: tasksDoneToday, total: totalTasks})}`},
        {cls: "thb-badge--repeat", text: `🔥 ${fmt(t("todayHabitProgress", "习惯 {done}/{total}"), {done: habitsDone, total: totalHabits})}`},
        {cls: "thb-badge--estimate", text: `⏱ ${minutesText(workload.todayMinutes, t) || "0"}`},
    ];

    const pomoState = host.pomodoroState;
    const dailyCount = pomoState.dailyDate === today ? pomoState.dailyCount : 0;
    const dailyMinutes = pomoState.dailyDate === today ? pomoState.dailyMinutes : 0;
    const pomoSettings = settings.pomodoro;
    const focusStats = [
        fmt(t("todayFocusCount", "{n} 个番茄"), {n: dailyCount}),
        fmt(t("todayFocusMinutes", "专注 {m}"), {m: minutesText(dailyMinutes, t) || t("pomoZeroMinutes", "0 分钟")}),
        fmt(t("todayFocusGoal", "目标 {done}/{goal}"), {done: Math.min(dailyCount, pomoSettings.dailyGoal), goal: pomoSettings.dailyGoal}),
    ];

    const manualActive = settings.focusDate === today && settings.focusIds.length > 0;
    const focusRows: DashboardRow[] = manualActive
        ? settings.focusIds
            .map((id) => tasks.find((row) => row.id === id))
            .filter((row): row is DashboardRow => Boolean(row && row.data.kind === "task" && !isTaskCancelled(row.data)))
        : sortFocusCandidates(rows, today).slice(0, 3);

    const candidates = sortFocusCandidates(rows, today);
    const pickerRows: TodayPickerRowView[] = candidates.map((row) => {
        const selected = focusRows.some((item) => item.id === row.id);
        const metaBits: string[] = [];
        const focusProject = row.data.kind === "task" && row.data.projectId
            ? settings.projects.find((item) => item.id === row.data.projectId)
            : undefined;
        if (focusProject) {
            metaBits.push(`↳ ${t("fromProject", "来自项目")} · ${focusProject.title}`);
        }
        if (row.data.due === today) {
            metaBits.push(t("today", "今天"));
        } else if (row.data.due && row.data.due < today) {
            metaBits.push(fmt(t("overdueDays", "逾期 {n} 天"), {n: diffDays(today, row.data.due)}));
        }
        if (row.data.priority) {
            metaBits.push(priorityText(row.data.priority, t));
        }
        if (row.data.estimate) {
            metaBits.push(minutesText(row.data.estimate, t));
        }
        return {
            id: row.id,
            title: row.data.title || t("unnamedTask", "未命名任务"),
            meta: metaBits.join(" · "),
            selected,
            disabled: !selected && focusRows.length >= 3,
            action: selected ? "focus-remove" : "focus-add",
        };
    });

    const since = addDays(today, -6);
    interface RecentItem {
        date: ISODate;
        title: string;
        kind: "task" | "habit";
        row: DashboardRow;
    }
    const recentMap = new Map<string, RecentItem>();
    for (const row of tasks) {
        const data = row.data;
        const dates: string[] = [];
        if (!data.repeat && taskStatus(data) === "done" && data.doneAt) {
            dates.push(data.doneAt);
        }
        for (const entry of data.log ?? []) {
            if (entry.op === "complete") {
                dates.push(entry.d);
            }
        }
        for (const date of dates) {
            if (date >= since && date <= today) {
                recentMap.set(`${row.id}|${date}`, {date, title: data.title || t("unnamedTask", "未命名任务"), kind: "task", row});
            }
        }
    }
    for (const row of habits) {
        for (const date of row.data.history ?? []) {
            if (date >= since && date <= today) {
                recentMap.set(`${row.id}|${date}`, {date, title: row.data.title || t("unnamedHabit", "未命名习惯"), kind: "habit", row});
            }
        }
    }
    const recent = Array.from(recentMap.values()).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);

    return {
        heroTitle: t("todayTitle", "今日进度"),
        heroSub: fmt(t("todaySummary", "完成 {done}/{total} 项 · 预计投入 {minutes}"), {
            done: overallDone,
            total: overallTotal,
            minutes: minutesText(workload.todayMinutes, t) || "0",
        }),
        heroBadges: heroes,
        heroRate: Math.round(overallRate * 100),
        focusSummaryTitle: `🍅 ${t("todayFocusTitle", "今日专注")}`,
        focusStats,
        focusLive: pomoState.phase !== "idle"
            ? (pomoState.running ? t("todayFocusActive", "专注中 · 点击继续") : t("todayFocusPaused", "已暂停 · 点击继续"))
            : "",
        focusLiveRunning: Boolean(pomoState.running),
        focusOpenLabel: `🍅 ${t("todayFocusOpen", "进入专注")}`,
        focusTitle: `⭐ ${t("todayFocus", "今日重点")}`,
        focusCount: focusRows.length,
        focusBtnLabel: manualActive ? t("focusEdit", "调整重点") : t("focusChoose", "选择重点"),
        focusBtnActive: Boolean(host.todayPickerOpen),
        focusHint: manualActive
            ? t("focusManualHint", "已手动选择，最多 3 个；只对今天生效")
            : t("focusAutoHint", "自动推荐：逾期优先、优先级高优先；可手动挑选"),
        focusEmpty: t("focusEmpty", "今天没有待办重点，享受轻松的一天。"),
        focusHasRows: focusRows.length > 0,
        focusRows: focusRows.map((row) => buildTaskItem(row, t, today, settings.projects, host.busy)),
        focusManual: manualActive,
        pickerOpen: Boolean(host.todayPickerOpen),
        pickerHint: fmt(t("focusPickerHint", "选择今日重点（{n}/3）"), {n: focusRows.length}),
        pickerRows,
        pickerEmpty: candidates.length === 0,
        pickerAuto: manualActive,
        todayTitle: `📅 ${t("todayTasks", "今日任务")}`,
        todayCount: dueToday.length,
        todayRows: dueToday.map((row) => buildTaskItem(row, t, today, settings.projects, host.busy)),
        todayEmpty: t("todayTasksEmpty", "今天没有到期的待办任务"),
        overdueTitle: `⚠️ ${t("overdueTasks", "逾期任务")}`,
        overdueCount: overdue.length,
        overdueRows: overdue.map((row) => buildTaskItem(row, t, today, settings.projects, host.busy, "thb-titem--overdue")),
        habitTitle: `🔥 ${t("todayHabits", "今日习惯")}`,
        habitCount: habitsActive.length,
        habitEmpty: t("todayHabitsEmpty", "今天没有需要打卡的习惯"),
        habitRows: habitsActive.map((row) => buildHabitItem(row, t, today, host.busy)),
        recentTitle: `✅ ${t("recentDone", "最近完成")}`,
        recentCount: recent.length,
        recentRange: t("recentDoneRange", "近 7 天"),
        recentEmpty: t("recentEmpty", "最近 7 天还没有完成记录"),
        recentItems: recent.map((item) => ({
            id: item.row.id,
            date: shortDate(item.date),
            icon: item.kind === "habit" ? "🔥" : "✓",
            title: item.title,
            sourceHint: item.row.storage === "standalone"
                ? t("standaloneTaskSourceHint", "仅保存在插件数据中，没有写入任何文档")
                : t("openSource", "打开来源文档"),
        })),
        t,
    };
}
