import {
    isChecked,
    isHabitPaused,
    isSkippedOn,
    isTaskCancelled,
    isTaskPending,
    subtaskOverdueCount,
    subtaskProgress,
    taskStatus,
} from "../../core/actions";
import type {ISODate} from "../../core/date";
import type {DependencyBadgeSummary} from "../../core/dependencies";
import {
    isPausedOn,
    isQuantityHabit,
    type ThData,
    type ThTaskStatus,
} from "../../core/model";
import type {ThProject} from "../../core/projects";
import {isScheduledOn} from "../../core/recurrence";
import type {RowStorage} from "../../core/standalone";
import {anchorOf, bestStreak, currentStreak, currentWeek, heatmapWeeks, monthRange, rangeStats} from "../../core/stats";
import {
    bestStreakText,
    dueText,
    fmt,
    minutesText,
    priorityText,
    quantityText,
    repeatText,
    shortDate,
    statusText,
    streakText,
    weekdayNames,
    type TFunc,
} from "../labels";

export interface RowLike {
    id: string;
    rootID: string;
    hpath: string;
    sourceName: string;
    data: ThData;
    storage?: RowStorage;
}

export interface BadgeView {
    className: string;
    text: string;
    title: string;
}

export interface StatusItemView {
    value: ThTaskStatus;
    label: string;
    active: boolean;
}

export interface PostponeItemView {
    value: "day" | "week" | "month" | "custom";
    label: string;
}

export interface TaskRowView {
    rootClass: string;
    checked: boolean;
    cancelled: boolean;
    busy: boolean;
    selected: boolean;
    data: ThData;
    checkTitle: string;
    checkDisabled: boolean;
    mainHint: string;
    mainTitle: string;
    projectBadge: BadgeView | null;
    dependencyBadge: BadgeView | null;
    bodyBadges: BadgeView[];
    metaBadges: BadgeView[];
    showStatusMenu: boolean;
    statusMenuClass: string;
    statusLabel: string;
    statusSummaryTitle: string;
    statusItems: StatusItemView[];
    pending: boolean;
    focusLabel: string;
    focusTitle: string;
    postponeItems: PostponeItemView[];
    deleteTitle: string;
}

export interface HabitToolView {
    paused: boolean;
    quantity: boolean;
    skippedToday: boolean;
    skipLabel: string;
    pauseLabel: string;
    deleteTitle: string;
}

export interface WeekCellView {
    className: string;
    title: string;
    weekday: string;
    dotClass: string;
}

export interface HeatSquareView {
    className: string;
    title: string;
}

export interface HabitRowView {
    rootClass: string;
    checked: boolean;
    busy: boolean;
    data: ThData;
    checkTitle: string;
    checkDisabled: boolean;
    mainHint: string;
    mainTitle: string;
    metaBadges: BadgeView[];
    weekCells: WeekCellView[];
    heatTitle: string;
    heatColumns: HeatSquareView[][];
    tools: HabitToolView;
    sourceClass: string;
    sourceLabel: string;
    sourceTitle: string;
}

const makeBadge = (className: string, text: string, title = ""): BadgeView => ({
    className: className ? `thb-badge ${className}` : "thb-badge",
    text,
    title,
});

const dependencyBadgeView = (info: DependencyBadgeSummary | undefined, t: TFunc): BadgeView | null => {
    if (!info || info.total <= 0) {
        return null;
    }
    if (info.blocked > 0) {
        return makeBadge(
            "thb-badge--dependency is-blocked",
            `⏳ ${fmt(t("dependencyBlockedBadge", "等待 {n} 个前置"), {n: info.blocked})}`,
            fmt(t("dependencyBlockedTitle", "等待前置：{titles}"), {
                titles: info.blockedTitles.join("、") || info.titles.join("、"),
            }),
        );
    }
    return makeBadge(
        "thb-badge--dependency",
        `🔗 ${fmt(t("dependencyCountBadge", "{n} 个前置"), {n: info.total})}`,
        fmt(t("dependencyBadgeTitle", "前置任务：{titles}"), {titles: info.titles.join("、")}),
    );
};

const STATUSES: ThTaskStatus[] = ["todo", "doing", "done", "cancelled"];

const mainHint = (row: RowLike, t: TFunc): string => row.storage === "standalone"
    ? t("standaloneTaskSourceHint", "仅保存在插件数据中，没有写入任何文档")
    : t("openSource", "打开来源文档");

const sourceInfo = (row: RowLike, t: TFunc): {className: string; label: string; title: string} => {
    const standalone = row.storage === "standalone";
    const importedDoc = standalone && Boolean(row.rootID);
    const label = row.sourceName || (standalone
        ? t("standaloneTaskSource", "本地任务")
        : t("sourceUnknown", "未知文档"));
    const suffix = row.hpath ? `：${row.hpath}` : "";
    const title = standalone
        ? (importedDoc
            ? `${t("docTaskListSourceHint", "自动收录自文档原生待办列表，点击打开来源文档")}${suffix}`
            : t("standaloneTaskSourceHint", "仅保存在插件数据中，没有写入任何文档"))
        : `${t("openSource", "打开来源文档")}${suffix}`;
    return {
        className: `thb-dash__source${standalone ? " is-local" : ""}`,
        label,
        title,
    };
};

export function buildTaskRowView(
    row: RowLike,
    today: ISODate,
    selected: boolean,
    busy: boolean,
    project: ThProject | null,
    hideProject: boolean,
    t: TFunc,
    depInfo?: DependencyBadgeSummary,
): TaskRowView {
    const data = row.data;
    const checked = isChecked(data, today);
    const pending = isTaskPending(data, today);
    const status = taskStatus(data);
    const cancelled = isTaskCancelled(data);
    const skippedToday = isSkippedOn(data, today);
    const overdue = pending && Boolean(data.due) && (data.due as string) < today;

    const bodyBadges: BadgeView[] = [];
    const progress = subtaskProgress(data);
    if (progress.total > 0) {
        bodyBadges.push(makeBadge("thb-badge--progress", `☑ ${fmt(t("subtaskProgress", "{done}/{total}"), {...progress})}`));
    }
    const overdueSubtasks = pending && !checked ? subtaskOverdueCount(data, today) : 0;
    if (overdueSubtasks > 0) {
        bodyBadges.push(makeBadge(
            "thb-badge--subtask-overdue",
            `⚠ ${fmt(t("subtaskOverdueBadge", "{n} 项子任务逾期"), {n: overdueSubtasks})}`,
            t("subtaskOverdueTitle", "有子任务已超过各自的截止日期"),
        ));
    }

    const metaBadges: BadgeView[] = [];
    if (data.due) {
        const donePlain = !data.repeat && (status === "done" || cancelled);
        let className = donePlain ? "thb-badge--due thb-badge--muted" : "thb-badge--due";
        if (overdue) {
            className += " is-overdue";
        } else if (!donePlain && data.due === today) {
            className += " is-today";
        }
        metaBadges.push(makeBadge(
            className,
            `📅 ${donePlain ? shortDate(data.due) : dueText(data.due, today, t)}`,
            data.due,
        ));
    }
    if (data.repeat) {
        metaBadges.push(makeBadge("thb-badge--repeat", `🔁 ${repeatText(data.repeat, t)}`));
    }
    if (data.priority && data.priority > 0) {
        metaBadges.push(makeBadge(`thb-badge--priority is-p${data.priority}`, priorityText(data.priority, t)));
    }
    if (data.estimate && data.estimate > 0) {
        metaBadges.push(makeBadge("thb-badge--estimate", `⏱ ${minutesText(data.estimate, t)}`));
    }
    if ((data.pomodoros && data.pomodoros > 0) || data.pomodoroPlan) {
        const done = data.pomodoros ?? 0;
        const plan = data.pomodoroPlan;
        const totalFocus = data.focusMinutes ?? done * (data.pomodoroFocusMinutes ?? 25);
        const focused = totalFocus > 0 ? minutesText(totalFocus, t) : t("pomoZeroMinutes", "0 分钟");
        metaBadges.push(makeBadge(
            "thb-badge--pomodoro",
            plan ? `🍅 ${done}/${plan}` : `🍅 ${done}`,
            plan
                ? fmt(t("pomodoroPlanBadgeTitle", "预计 {plan} 个番茄 · 已完成 {done} 个 · 累计专注 {m}"), {
                    plan,
                    done,
                    m: focused,
                })
                : fmt(t("pomodoroCountTitle", "已完成 {n} 个番茄 · 累计专注 {m}"), {
                    n: done,
                    m: focused,
                }),
        ));
    }
    for (const tag of data.tags ?? []) {
        metaBadges.push(makeBadge("thb-badge--tag", `#${tag}`));
    }
    if (data.repeat && checked && data.due) {
        metaBadges.push(makeBadge("thb-badge--done", `✓ ${fmt(t("nextDue", "下次 {date}"), {date: shortDate(data.due)})}`, data.due));
    }
    if (skippedToday && !checked) {
        metaBadges.push(makeBadge("thb-badge--skipped", `⏭ ${t("skippedBadge", "已跳过")}`));
    }

    const customMinutes = data.pomodoroFocusMinutes;
    return {
        rootClass: `thb-dash__row thb-dash__row--task${checked ? " is-done" : ""}${cancelled ? " is-cancelled" : ""}${overdue ? " is-overdue" : ""}${metaBadges.length > 0 ? " has-attrs" : ""}`,
        checked,
        cancelled,
        busy,
        selected,
        data,
        checkTitle: checked ? t("markUndone", "取消完成") : t("markDone", "标记完成"),
        checkDisabled: cancelled && !checked,
        mainHint: mainHint(row, t),
        mainTitle: data.title || t("unnamedTask", "未命名任务"),
        projectBadge: !hideProject && project
            ? {
                className: `thb-badge thb-badge--project thb-badge--parent is-color-${project.color}`,
                text: `↳ ${t("fromProject", "来自项目")} · ${project.title}`,
                title: fmt(t("projectParentBadgeTitle", "来自项目：{title}（点击查看父项目）"), {title: project.title}),
            }
            : null,
        dependencyBadge: dependencyBadgeView(depInfo, t),
        bodyBadges,
        metaBadges,
        showStatusMenu: !data.repeat,
        statusMenuClass: `thb-statusmenu thb-statusmenu--${status}`,
        statusLabel: statusText(status, t),
        statusSummaryTitle: t("statusLabel", "状态"),
        statusItems: STATUSES.map((item) => ({
            value: item,
            label: statusText(item, t),
            active: item === status,
        })),
        pending,
        focusLabel: customMinutes
            ? `🍅 ${t("pomodoroFocus", "专注")} ${customMinutes}′`
            : `🍅 ${t("pomodoroFocus", "专注")}`,
        focusTitle: customMinutes
            ? fmt(t("pomodoroFocusHintCustom", "用番茄钟专注这个任务（单次 {n} 分钟）"), {n: customMinutes})
            : t("pomodoroFocusHint", "用番茄钟专注这个任务"),
        postponeItems: [
            {value: "day", label: t("postponeDay", "推迟 1 天")},
            {value: "week", label: t("postponeWeek", "推迟 1 周")},
            {value: "month", label: t("postponeMonth", "推迟 1 个月")},
            {value: "custom", label: t("postponeCustom", "自定义日期")},
        ],
        deleteTitle: t("deleteRowAriaTask", "删除任务"),
    };
}

export interface ControlItemView {
    value: string;
    label: string;
    active: boolean;
}

export interface TaskCardView {
    rootClass: string;
    draggable: boolean;
    data: ThData;
    busy: boolean;
    checked: boolean;
    cancelled: boolean;
    checkTitle: string;
    checkDisabled: boolean;
    mainTitle: string;
    mainHint: string;
    badges: BadgeView[];
    projectBadge: BadgeView | null;
    dependencyBadge: BadgeView | null;
    showStatusMenu: boolean;
    statusStaticText: string;
    statusMenuClass: string;
    statusLabel: string;
    statusSummaryTitle: string;
    statusItems: ControlItemView[];
    priorityMenuClass: string;
    priorityLabel: string;
    prioritySummaryTitle: string;
    priorityItems: ControlItemView[];
    dueClass: string;
    dueValue: string;
    dueLabel: string;
    dueHint: string;
    remindClass: string;
    remindValue: string;
    remindHint: string;
    remindLabel: string;
    showFocus: boolean;
    focusLabel: string;
    focusTitle: string;
    deleteTitle: string;
}

export function buildTaskCardView(
    row: RowLike,
    today: ISODate,
    busy: boolean,
    project: ThProject | null,
    draggable: boolean,
    weekMode: boolean,
    t: TFunc,
    depInfo?: DependencyBadgeSummary,
): TaskCardView {
    const data = row.data;
    const checked = isChecked(data, today);
    const pending = isTaskPending(data, today);
    const cancelled = isTaskCancelled(data);
    const overdue = pending && Boolean(data.due) && (data.due as string) < today;
    const status = taskStatus(data);
    const canDrag = draggable && !data.repeat;

    const badges: BadgeView[] = [];
    if (data.estimate && data.estimate > 0) {
        badges.push(makeBadge("thb-badge--estimate", `⏱ ${minutesText(data.estimate, t)}`));
    }
    if ((data.pomodoros && data.pomodoros > 0) || data.pomodoroPlan) {
        const done = data.pomodoros ?? 0;
        const plan = data.pomodoroPlan;
        badges.push(makeBadge(
            "thb-badge--pomodoro",
            plan ? `🍅 ${done}/${plan}` : `🍅 ${done}`,
            t("pomodoroBadgeTitle", "番茄专注"),
        ));
    }
    const tags = data.tags ?? [];
    for (const tag of tags.slice(0, 2)) {
        badges.push(makeBadge("thb-badge--tag", `#${tag}`));
    }
    if (tags.length > 2) {
        badges.push(makeBadge("thb-badge--tag", `+${tags.length - 2}`));
    }
    const progress = subtaskProgress(data);
    if (progress.total > 0) {
        badges.push(makeBadge("thb-badge--progress", `☑ ${fmt(t("subtaskProgress", "{done}/{total}"), {...progress})}`));
    }
    const overdueSubtasks = pending && !checked ? subtaskOverdueCount(data, today) : 0;
    if (overdueSubtasks > 0) {
        badges.push(makeBadge(
            "thb-badge--subtask-overdue",
            `⚠ ${fmt(t("subtaskOverdueBadge", "{n} 项子任务逾期"), {n: overdueSubtasks})}`,
            t("subtaskOverdueTitle", "有子任务已超过各自的截止日期"),
        ));
    }

    const currentPriority = data.priority ?? 0;
    const priorities = [0, 1, 2, 3] as const;
    let dueClass = "b3-text-field thb-vctl thb-vctl--due";
    if (data.due) {
        if (pending && data.due < today) {
            dueClass += " is-overdue";
        } else if (pending && data.due === today) {
            dueClass += " is-today";
        } else if (!pending || cancelled) {
            dueClass += " is-muted";
        }
    }
    if (weekMode) {
        dueClass += " thb-wk__hoverdue";
    }
    const customMinutes = data.pomodoroFocusMinutes;
    return {
        rootClass: `thb-tcard${weekMode ? " thb-wkcard" : ""}${checked ? " is-done" : ""}${cancelled ? " is-cancelled" : ""}${overdue ? " is-overdue" : ""}${canDrag ? " is-draggable" : ""}`,
        draggable: canDrag,
        data,
        busy,
        checked,
        cancelled,
        checkTitle: checked ? t("markUndone", "取消完成") : t("markDone", "标记完成"),
        checkDisabled: cancelled && !checked,
        mainTitle: data.title || t("unnamedTask", "未命名任务"),
        mainHint: mainHint(row, t),
        badges,
        projectBadge: project
            ? {
                className: `thb-badge thb-badge--project thb-badge--parent is-color-${project.color} is-compact`,
                text: `↳ ${t("fromProject", "来自项目")} · ${project.title}`,
                title: fmt(t("projectParentBadgeTitle", "来自项目：{title}（点击查看父项目）"), {title: project.title}),
            }
            : null,
        dependencyBadge: dependencyBadgeView(depInfo, t),
        showStatusMenu: !data.repeat,
        statusStaticText: data.repeat ? `🔁 ${repeatText(data.repeat, t)}` : "",
        statusMenuClass: `thb-statusmenu thb-vctlmenu thb-statusmenu--${status}`,
        statusLabel: statusText(status, t),
        statusSummaryTitle: t("statusLabel", "状态"),
        statusItems: STATUSES.map((item) => ({
            value: item,
            label: statusText(item, t),
            active: item === status,
        })),
        priorityMenuClass: `thb-statusmenu thb-vctlmenu thb-prioritymenu thb-prioritymenu--p${currentPriority}`,
        priorityLabel: priorityText(currentPriority, t),
        prioritySummaryTitle: t("priorityLabel", "优先级"),
        priorityItems: priorities.map((value) => ({
            value: String(value),
            label: priorityText(value, t),
            active: value === currentPriority,
        })),
        dueClass,
        dueValue: data.due ?? "",
        dueLabel: t("dueLabel", "截止日期"),
        dueHint: t("dueLabel", "截止日期"),
        remindClass: "b3-text-field thb-vctl thb-vctl--remind",
        remindValue: data.remindTime ?? "",
        remindHint: t("taskRemindTimeHint", "留空按每天汇总提醒；设置后到点单独提醒"),
        remindLabel: t("taskRemindTimeLabel", "提醒时间"),
        showFocus: pending,
        focusLabel: customMinutes ? `🍅 ${customMinutes}′` : "🍅",
        focusTitle: customMinutes
            ? fmt(t("pomodoroFocusHintCustom", "用番茄钟专注这个任务（单次 {n} 分钟）"), {n: customMinutes})
            : t("pomodoroFocusHint", "用番茄钟专注这个任务"),
        deleteTitle: t("deleteRowAriaTask", "删除任务"),
    };
}

export interface TaskTableRowView {
    row: RowLike;
    rootClass: string;
    busy: boolean;
    checked: boolean;
    cancelled: boolean;
    checkTitle: string;
    checkDisabled: boolean;
    title: string;
    titleHint: string;
    showStatusMenu: boolean;
    statusStaticText: string;
    statusMenuClass: string;
    statusLabel: string;
    statusSummaryTitle: string;
    statusItems: ControlItemView[];
    priorityMenuClass: string;
    priorityLabel: string;
    prioritySummaryTitle: string;
    priorityItems: ControlItemView[];
    dueClass: string;
    dueValue: string;
    dueLabel: string;
    dueHint: string;
    remindClass: string;
    remindValue: string;
    remindHint: string;
    remindLabel: string;
    projectBadge: {
        className: string;
        text: string;
        title: string;
        projectId: string;
    } | null;
    dependencyBadge: BadgeView | null;
    estimateText: string;
    tagsText: string;
    sourceClass: string;
    sourceLabel: string;
    sourceTitle: string;
}

export function buildTaskTableRowView(
    row: RowLike,
    today: ISODate,
    busy: boolean,
    project: ThProject | null,
    t: TFunc,
    depInfo?: DependencyBadgeSummary,
): TaskTableRowView {
    const data = row.data;
    const checked = isChecked(data, today);
    const pending = isTaskPending(data, today);
    const cancelled = isTaskCancelled(data);
    const overdue = pending && Boolean(data.due) && (data.due as string) < today;
    const card = buildTaskCardView(row, today, busy, project, false, false, t, depInfo);
    const source = sourceInfo(row, t);
    return {
        row,
        rootClass: `thb-ttable__row${checked ? " is-done" : ""}${cancelled ? " is-cancelled" : ""}${overdue ? " is-overdue" : ""}`,
        busy,
        checked,
        cancelled,
        checkTitle: card.checkTitle,
        checkDisabled: card.checkDisabled,
        title: card.mainTitle,
        titleHint: card.mainHint,
        showStatusMenu: card.showStatusMenu,
        statusStaticText: card.statusStaticText,
        statusMenuClass: card.statusMenuClass,
        statusLabel: card.statusLabel,
        statusSummaryTitle: card.statusSummaryTitle,
        statusItems: card.statusItems,
        priorityMenuClass: card.priorityMenuClass,
        priorityLabel: card.priorityLabel,
        prioritySummaryTitle: card.prioritySummaryTitle,
        priorityItems: card.priorityItems,
        dueClass: card.dueClass,
        dueValue: card.dueValue,
        dueLabel: card.dueLabel,
        dueHint: card.dueHint,
        remindClass: card.remindClass,
        remindValue: card.remindValue,
        remindHint: card.remindHint,
        remindLabel: card.remindLabel,
        projectBadge: project
            ? {
                className: `thb-badge thb-badge--project thb-badge--parent is-color-${project.color}`,
                text: `↳ ${t("fromProject", "来自项目")} · ${project.title}`,
                title: fmt(t("projectParentBadgeTitle", "来自项目：{title}（点击查看父项目）"), {title: project.title}),
                projectId: project.id,
            }
            : null,
        dependencyBadge: card.dependencyBadge,
        estimateText: data.estimate && data.estimate > 0 ? minutesText(data.estimate, t) : "—",
        tagsText: data.tags && data.tags.length > 0 ? data.tags.map((tag) => `#${tag}`).join(" ") : "—",
        sourceClass: source.className,
        sourceLabel: source.label,
        sourceTitle: source.title,
    };
}

export function buildHabitRowView(
    row: RowLike,
    today: ISODate,
    busy: boolean,
    t: TFunc,
): HabitRowView | null {
    const data = row.data;
    if (!data.repeat) {
        return null;
    }
    const rule = data.repeat;
    const checked = isChecked(data, today);
    const paused = isHabitPaused(data, today);
    const skippedToday = isSkippedOn(data, today);
    const anchor = anchorOf(data, today);
    const history = new Set(data.history ?? []);
    const ctx = {skips: data.skips ?? [], pauses: data.pauses ?? []};

    const metaBadges: BadgeView[] = [];
    const streak = currentStreak(rule, anchor, history, today, ctx);
    const best = bestStreak(rule, anchor, history, today, ctx);
    const [monthStart, monthEnd] = monthRange(today);
    const month = rangeStats(rule, anchor, history, monthStart, monthEnd, ctx);
    metaBadges.push(makeBadge(
        streak > 0 ? "thb-badge--streak" : "thb-badge--muted",
        streak > 0 ? `🔥 ${streakText(rule, streak, t)}` : t("habitNone", "尚未开始"),
    ));
    metaBadges.push(makeBadge("", bestStreakText(rule, best, t)));
    metaBadges.push(makeBadge("", fmt(t("habitMonth", "本月 {done}/{total}"), {done: month.done, total: month.expected})));
    const week = currentWeek(today);
    const skips = new Set(data.skips ?? []);
    const missedWeek = week.filter((date) =>
        date < today
        && !history.has(date)
        && !isPausedOn(data.pauses, date)
        && !skips.has(date)
        && isScheduledOn(rule, date, anchor));
    if (missedWeek.length > 0) {
        metaBadges.push(makeBadge(
            "thb-badge--missed",
            fmt(t("habitWeekMissedBadge", "本周漏卡 {n} 天"), {n: missedWeek.length}),
            fmt(t("habitWeekMissedTitle", "漏卡日期：{dates}"), {
                dates: missedWeek.map((date) => date.slice(5)).join("、"),
            }),
        ));
    }
    if (isQuantityHabit(data) && data.quantity) {
        const actual = data.values?.[today] ?? 0;
        metaBadges.push(makeBadge("thb-badge--quantity", `🎯 ${quantityText(data.quantity, actual)}`));
    }
    metaBadges.push(makeBadge("thb-badge--repeat", `🔁 ${repeatText(rule, t)}`));
    if (paused) {
        metaBadges.push(makeBadge("thb-badge--paused", `⏸ ${t("pausedBadge", "已暂停")}`));
    }
    if (skippedToday && !checked && !paused) {
        metaBadges.push(makeBadge("thb-badge--skipped", `⏭ ${t("skippedBadge", "已跳过")}`));
    }

    const names = weekdayNames(t);
    const weekCells: WeekCellView[] = week.map((date, index) => {
        const cellClasses = ["thb-week__cell"];
        if (date === today) {
            cellClasses.push("is-today");
        }
        if (date > today) {
            cellClasses.push("is-future");
        }
        const dotClasses = ["thb-dot"];
        let cellTitle = date;
        if (history.has(date)) {
            dotClasses.push("is-done");
            cellTitle = fmt(t("habitCellDone", "{date} · 已打卡"), {date});
        } else if (isPausedOn(data.pauses, date)) {
            dotClasses.push("is-paused");
            cellTitle = fmt(t("habitCellPaused", "{date} · 暂停"), {date});
        } else if (skips.has(date)) {
            dotClasses.push("is-skipped");
            cellTitle = fmt(t("habitCellSkipped", "{date} · 已跳过"), {date});
        } else if (isScheduledOn(rule, date, anchor)) {
            if (date < today) {
                dotClasses.push("is-missed");
                cellTitle = fmt(t("habitCellMissed", "{date} · 漏卡"), {date});
            } else {
                dotClasses.push("is-scheduled");
                cellTitle = fmt(t("habitCellScheduled", "{date} · 待打卡"), {date});
            }
        } else {
            dotClasses.push("is-off");
        }
        return {
            className: cellClasses.join(" "),
            title: cellTitle,
            weekday: names[index] ?? "",
            dotClass: dotClasses.join(" "),
        };
    });

    const heatColumns = heatmapWeeks(today, 12).map((column) => column.map((cell) => {
        const classes = ["thb-heat__cell"];
        if (history.has(cell.date)) {
            classes.push("is-done");
        } else if (isPausedOn(data.pauses, cell.date)) {
            classes.push("is-paused");
        } else if (skips.has(cell.date)) {
            classes.push("is-skipped");
        } else if (!cell.future && isScheduledOn(rule, cell.date, anchor)) {
            classes.push("is-missed");
        } else if (cell.future && isScheduledOn(rule, cell.date, anchor)) {
            classes.push("is-planned");
        } else {
            classes.push("is-off");
        }
        if (cell.date === today) {
            classes.push("is-today");
        }
        return {className: classes.join(" "), title: cell.date};
    }));

    const source = sourceInfo(row, t);
    return {
        rootClass: `thb-dash__row thb-dash__row--habit${checked ? " is-done" : ""}${paused ? " is-paused" : ""}`,
        checked,
        busy,
        data,
        checkTitle: paused
            ? t("pausedBadge", "已暂停")
            : checked ? t("uncheckToday", "取消今日打卡") : t("checkToday", "今日打卡"),
        checkDisabled: paused && !checked,
        mainHint: mainHint(row, t),
        mainTitle: data.title || t("unnamedHabit", "未命名习惯"),
        metaBadges,
        weekCells,
        heatTitle: t("heatmapTitle", "最近 12 周"),
        heatColumns,
        tools: {
            paused,
            quantity: isQuantityHabit(data),
            skippedToday,
            skipLabel: skippedToday ? `↩ ${t("unskipToday", "取消跳过")}` : `⏭ ${t("skipToday", "跳过今日")}`,
            pauseLabel: paused ? `▶ ${t("resume", "恢复")}` : `⏸ ${t("pause", "暂停")}`,
            deleteTitle: t("deleteRowAriaHabit", "删除习惯"),
        },
        sourceClass: source.className,
        sourceLabel: source.label,
        sourceTitle: source.title,
    };
}
