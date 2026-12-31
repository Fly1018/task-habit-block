import {isTaskPending, taskStatus} from "../../core/actions";
import type {DependencyBadgeSummary} from "../../core/dependencies";
import type {ISODate} from "../../core/date";
import type {ThTaskStatus} from "../../core/model";
import {taskProject, type ThProject} from "../../core/projects";
import {monthGridDays, monthKeyOf, taskQuadrant, timelineBucketFor, TIMELINE_BUCKETS, type QuadrantKey, type TaskProjectGroup, type TimelineBucket} from "../../core/taskViews";
import {fmt, minutesText, statusText, type TFunc} from "../labels";
import {buildTaskTableRowView, type RowLike, type TaskTableRowView} from "./rowModels";

export interface ProjectGroupView {
    key: string;
    project?: ThProject;
    rows: RowLike[];
    name: string;
    pillText: string;
    countText: string;
    parentTitle: string;
}

export interface KanbanColumnView {
    status: ThTaskStatus;
    label: string;
    colClass: string;
    emptyText: string;
    empty: boolean;
    rows: RowLike[];
    groups: ProjectGroupView[] | null;
}

export interface MatrixCellView {
    key: QuadrantKey;
    label: string;
    hint: string;
    cellClass: string;
    countText: string;
    empty: boolean;
    rows: RowLike[];
    groups: ProjectGroupView[] | null;
}

export function buildProjectGroupView(group: TaskProjectGroup<RowLike>, t: TFunc): ProjectGroupView {
    return {
        key: group.key,
        project: group.project,
        rows: group.rows,
        name: group.project ? group.project.title : t("taskGroupUngrouped", "未归入项目"),
        pillText: `↳ ${t("projectParentBadge", "父任务")}`,
        countText: fmt(t("taskGroupCount", "{n} 项"), {n: group.rows.length}),
        parentTitle: group.project
            ? fmt(t("projectParentBadgeTitle", "来自项目：{title}（点击查看父项目）"), {title: group.project.title})
            : "",
    };
}

const KANBAN_DEFS: {status: ThTaskStatus; emptyText: string}[] = [
    {status: "todo", emptyText: "暂无待办任务"},
    {status: "doing", emptyText: "暂无进行中的任务"},
    {status: "done", emptyText: "拖到这里标记完成"},
    {status: "cancelled", emptyText: "拖到这里取消任务"},
];

export function buildKanbanColumns(
    rows: RowLike[],
    groupRows: (rows: RowLike[]) => TaskProjectGroup<RowLike>[] | null,
    t: TFunc,
): KanbanColumnView[] {
    return KANBAN_DEFS.map((def) => {
        const items = rows.filter((row) => {
            const status = taskStatus(row.data);
            return row.data.repeat ? def.status === "todo" : status === def.status;
        });
        const groups = groupRows(items);
        return {
            status: def.status,
            label: statusText(def.status, t),
            colClass: `thb-kb__col thb-kb__col--${def.status}${items.length === 0 ? " is-empty" : ""}`,
            emptyText: t(dynamicEmptyKey(def.status), def.emptyText),
            empty: items.length === 0,
            rows: items,
            groups: groups ? groups.map((group) => buildProjectGroupView(group, t)) : null,
        };
    });
}

const dynamicEmptyKey = (status: ThTaskStatus): string => {
    switch (status) {
        case "todo":
            return "kanbanEmptyTodo";
        case "doing":
            return "kanbanEmptyDoing";
        case "done":
            return "kanbanEmptyDone";
        default:
            return "kanbanEmptyCancelled";
    }
};

export interface CalendarChipView {
    className: string;
    text: string;
}

export interface CalendarDayView {
    day: string;
    cellClass: string;
    dayNum: string;
    addTitle: string;
    chips: CalendarChipView[];
    moreText: string;
}

export interface CalendarUndatedView {
    countText: string;
    className: string;
    groups: ProjectGroupView[] | null;
    rows: RowLike[];
}

export interface CalendarViewModel {
    monthLabel: string;
    monthCountText: string;
    prevTitle: string;
    nextTitle: string;
    todayLabel: string;
    addTaskLabel: string;
    addAnyTitle: string;
    selected: string;
    weekdays: {className: string; label: string}[];
    days: CalendarDayView[];
    panelClassName: string;
    selectedCountText: string;
    panelAddLabel: string;
    panelEmptyText: string;
    selectedEmpty: boolean;
    selectedGroups: ProjectGroupView[] | null;
    selectedRows: RowLike[];
    undated: CalendarUndatedView | null;
}

export interface CalendarViewModelInput {
    rows: RowLike[];
    projects: ThProject[];
    groupRows: (rows: RowLike[]) => TaskProjectGroup<RowLike>[] | null;
    today: ISODate;
    monthKey: string;
    selected: string;
    t: TFunc;
}

export function buildCalendarViewModel(input: CalendarViewModelInput): CalendarViewModel {
    const {rows, projects, groupRows, today, monthKey, selected, t} = input;
    const days = monthGridDays(monthKey);
    const byDate = new Map<string, RowLike[]>();
    for (const row of rows) {
        const due = row.data.due;
        if (!due) {
            continue;
        }
        const bucket = byDate.get(due);
        if (bucket) {
            bucket.push(row);
        } else {
            byDate.set(due, [row]);
        }
    }
    const year = Number(monthKey.slice(0, 4));
    const month = Number(monthKey.slice(5, 7));
    const weekdayLabels = t("weekdaysShort", "一,二,三,四,五,六,日").split(",");
    const dayViews: CalendarDayView[] = days.map((day, index) => {
        const dayTasks = byDate.get(day) ?? [];
        const isOutside = monthKeyOf(day) !== monthKey;
        const isToday = day === today;
        const isSelected = day === selected;
        const chips: CalendarChipView[] = dayTasks.slice(0, 3).map((row) => {
            const status = taskStatus(row.data);
            const doneLike = status === "done" || status === "cancelled";
            const overdue = row.data.due === day && day < today && !doneLike;
            const chipProject = taskProject(row.data, projects);
            return {
                className: `thb-cal__chip${doneLike ? " is-done" : ""}${overdue ? " is-overdue" : ""}${chipProject ? ` has-project is-color-${chipProject.color}` : ""}`,
                text: row.data.title || t("unnamedTask", "未命名任务"),
            };
        });
        return {
            day,
            cellClass: `thb-cal__cell${isOutside ? " is-outside" : ""}${isToday ? " is-today" : ""}${isSelected ? " is-selected" : ""}${index % 7 >= 5 ? " is-weekend" : ""}`,
            dayNum: String(Number(day.slice(8, 10))),
            addTitle: fmt(t("weekAddOn", "在 {date} 新建任务"), {date: day}),
            chips,
            moreText: dayTasks.length > 3 ? `+${dayTasks.length - 3}` : "",
        };
    });

    const selectedTasks = byDate.get(selected) ?? [];
    const selectedGroupsRaw = groupRows(selectedTasks);
    const selectedGroups = selectedGroupsRaw ? selectedGroupsRaw.map((group) => buildProjectGroupView(group, t)) : null;
    const undated = rows.filter((row) => !row.data.due);
    const undatedGroupsRaw = undated.length > 0 ? groupRows(undated) : null;
    const undatedGroups = undatedGroupsRaw ? undatedGroupsRaw.map((group) => buildProjectGroupView(group, t)) : null;

    return {
        monthLabel: fmt(t("calendarMonthLabel", "{year} 年 {month} 月"), {year, month}),
        monthCountText: fmt(t("weekDayCount", "{n} 项"), {
            n: days.reduce((sum, day) => sum + (monthKeyOf(day) === monthKey ? (byDate.get(day)?.length ?? 0) : 0), 0),
        }),
        prevTitle: t("calendarPrev", "上个月"),
        nextTitle: t("calendarNext", "下个月"),
        todayLabel: t("calendarToday", "回到本月"),
        addTaskLabel: `＋ ${t("calendarAddTask", "新增任务")}`,
        addAnyTitle: fmt(t("weekAddOn", "在 {date} 新建任务"), {date: selected}),
        selected,
        weekdays: Array.from({length: 7}, (_, index) => ({
            className: `thb-cal__weekday${index >= 5 ? " is-weekend" : ""}`,
            label: weekdayLabels[index] ?? "一二三四五六日"[index],
        })),
        days: dayViews,
        panelClassName: `thb-cal__panel${selectedGroups ? " is-grouped" : ""}`,
        selectedCountText: fmt(t("weekDayCount", "{n} 项"), {n: selectedTasks.length}),
        panelAddLabel: `＋ ${t("calendarAddOnDay", "在这一天新增")}`,
        panelEmptyText: t("calendarDayEmpty", "这一天还没有任务"),
        selectedEmpty: selectedTasks.length === 0,
        selectedGroups,
        selectedRows: selectedTasks,
        undated: undated.length > 0
            ? {
                countText: String(undated.length),
                className: `thb-cal__undated${undatedGroups ? " is-grouped" : ""}`,
                groups: undatedGroups,
                rows: undated,
            }
            : null,
    };
}

export interface TimelineGroupView {
    key: TimelineBucket;
    groupClass: string;
    dotClass: string;
    label: string;
    countText: string;
    groups: ProjectGroupView[] | null;
    rows: RowLike[];
}

export interface TimelineViewModel {
    groups: TimelineGroupView[];
}

export function buildTimelineViewModel(
    rows: RowLike[],
    today: ISODate,
    groupRows: (rows: RowLike[]) => TaskProjectGroup<RowLike>[] | null,
    t: TFunc,
): TimelineViewModel {
    const groups: Record<TimelineBucket, RowLike[]> = {
        overdue: [],
        today: [],
        next7: [],
        later: [],
        finished: [],
        noDue: [],
    };
    for (const row of rows) {
        const bucket = timelineBucketFor(row.data.due, today, isTaskPending(row.data, today));
        groups[bucket].push(row);
    }
    const labels: Record<TimelineBucket, [string, string]> = {
        overdue: ["timelineOverdue", "已逾期"],
        today: ["timelineToday", "今天"],
        next7: ["timelineNext7", "未来 7 天"],
        later: ["timelineLater", "更晚"],
        finished: ["timelineFinished", "已结束"],
        noDue: ["timelineNoDue", "无日期"],
    };
    const views: TimelineGroupView[] = [];
    for (const key of TIMELINE_BUCKETS) {
        const items = groups[key];
        if (items.length === 0) {
            continue;
        }
        const grouped = groupRows(items);
        const [labelKey, fallback] = labels[key];
        views.push({
            key,
            groupClass: `thb-tl__group thb-tl__group--${key}`,
            dotClass: `thb-tl__dot thb-tl__dot--${key}`,
            label: t(labelKey, fallback),
            countText: fmt(t("weekDayCount", "{n} 项"), {n: items.length}),
            groups: grouped ? grouped.map((group) => buildProjectGroupView(group, t)) : null,
            rows: items,
        });
    }
    return {groups: views};
}

export interface TaskTableHeaderView {
    label: string;
    className: string;
}

export interface TaskTableGroupEntry {
    type: "group";
    group: ProjectGroupView;
}

export interface TaskTableRowEntry {
    type: "row";
    view: TaskTableRowView;
}

export type TaskTableEntry = TaskTableGroupEntry | TaskTableRowEntry;

export interface TaskTableModel {
    headers: TaskTableHeaderView[];
    entries: TaskTableEntry[];
}

export function buildTaskTableModel(
    rows: RowLike[],
    groups: TaskProjectGroup<RowLike>[] | null,
    today: ISODate,
    projects: ThProject[],
    busyIds: string[],
    t: TFunc,
    depBadges: Record<string, DependencyBadgeSummary> = {},
): TaskTableModel {
    const headerDefs: {label: string; className?: string}[] = [
        {label: "✓", className: "thb-ttable__th--check"},
        {label: t("tableTask", "任务"), className: "thb-ttable__th--task"},
        {label: t("statusLabel", "状态")},
        {label: t("priorityLabel", "优先级")},
        {label: t("dueLabel", "截止日期")},
        {label: t("taskRemindTimeLabel", "提醒时间")},
        {label: t("tableFromProject", "来自项目")},
        {label: t("estimateLabel", "预计耗时")},
        {label: t("tagsLabel", "标签")},
        {label: t("tableSource", "所在文档")},
    ];
    const headers: TaskTableHeaderView[] = headerDefs.map((def) => ({
        label: def.label,
        className: `thb-ttable__th${def.className ? ` ${def.className}` : ""}`,
    }));
    const entries: TaskTableEntry[] = [];
    const appendRow = (row: RowLike): void => {
        const project = taskProject(row.data, projects) ?? null;
        entries.push({
            type: "row",
            view: buildTaskTableRowView(row, today, busyIds.includes(row.id), project, t, depBadges[row.id]),
        });
    };
    if (groups) {
        for (const group of groups) {
            entries.push({type: "group", group: buildProjectGroupView(group, t)});
            for (const row of group.rows) {
                appendRow(row);
            }
        }
    } else {
        for (const row of rows) {
            appendRow(row);
        }
    }
    return {headers, entries};
}

export interface WeekHabitView {
    row: RowLike;
    checked: boolean;
    className: string;
    name: string;
    title: string;
}

export interface WeekDayView {
    day: string;
    colClass: string;
    isToday: boolean;
    weekday: string;
    dateShort: string;
    showTodayBadge: boolean;
    addTitle: string;
    countText: string;
    minutesText: string;
    pending: RowLike[];
    done: RowLike[];
    showHabitsPill: boolean;
    habitsVisible: boolean;
    pillClass: string;
    pillLabel: string;
    habits: WeekHabitView[];
    showDoneToggle: boolean;
    doneExpanded: boolean;
    doneToggleClass: string;
    doneToggleTitle: string;
    doneToggleLabel: string;
    empty: boolean;
}

export interface WeekViewModel {
    rangeLabel: string;
    rangeTitle: string;
    weekOffset: number;
    weekPrevTitle: string;
    weekNextTitle: string;
    weekTodayLabel: string;
    totalPendingText: string;
    totalMinutesText: string;
    estimateTitle: string;
    showHabits: boolean;
    habitsSwitchClass: string;
    habitsSwitchTitle: string;
    habitsSwitchLabel: string;
    habitsPillHint: string;
    habitsPillIcon: string;
    dayEmptyText: string;
    days: WeekDayView[];
}

export interface WeekBucketInput {
    pending: RowLike[];
    done: RowLike[];
    habits: {row: RowLike; checked: boolean}[];
    habitDone: number;
    habitTotal: number;
}

export interface WeekViewModelInput {
    range: {start: string; end: string; days: string[]};
    buckets: Map<string, WeekBucketInput>;
    totalPending: number;
    totalMinutes: number;
    weekOffset: number;
    showHabits: boolean;
    expandedHabits: Set<string>;
    expandedDone: Set<string>;
    today: string;
    weekdayNames: string[];
    t: TFunc;
}

export function buildWeekViewModel(input: WeekViewModelInput): WeekViewModel {
    const {range, buckets, totalPending, totalMinutes, weekOffset, showHabits, expandedHabits, expandedDone, today, weekdayNames, t} = input;
    const days: WeekDayView[] = range.days.map((day, index) => {
        const bucket = buckets.get(day) ?? {pending: [], done: [], habits: [], habitDone: 0, habitTotal: 0};
        const isToday = day === today;
        const isPast = day < today;
        const dayMinutes = bucket.pending.reduce((sum, row) => sum + (row.data.estimate && row.data.estimate > 0 ? row.data.estimate : 0), 0);
        const habitsVisible = bucket.habitTotal > 0 && (showHabits || expandedHabits.has(day));
        const doneExpanded = expandedDone.has(day);
        const habits: WeekHabitView[] = bucket.habits.map((item) => {
            const name = item.row.data.title || t("unnamedHabit", "未命名习惯");
            return {
                row: item.row,
                checked: item.checked,
                className: `thb-wk__habit${item.checked ? " is-checked" : ""}`,
                name,
                title: isToday
                    ? (item.checked ? t("uncheckToday", "取消今日打卡") : t("checkToday", "今日打卡"))
                    : name,
            };
        });
        return {
            day,
            colClass: `thb-wk__col${isToday ? " is-today" : ""}${isPast ? " is-past" : ""}`,
            isToday,
            weekday: weekdayNames[index] ?? "",
            dateShort: day.slice(5),
            showTodayBadge: isToday,
            addTitle: fmt(t("weekAddOn", "在 {date} 新增任务"), {date: day}),
            countText: fmt(t("weekDayCount", "{n} 项"), {n: String(bucket.pending.length)}),
            minutesText: dayMinutes > 0 ? `⏱ ${minutesText(dayMinutes, t)}` : "",
            pending: bucket.pending,
            done: bucket.done,
            showHabitsPill: bucket.habitTotal > 0,
            habitsVisible,
            pillClass: `thb-wk__habits${habitsVisible ? " is-open" : ""}${bucket.habitDone >= bucket.habitTotal && bucket.habitTotal > 0 ? " is-all-done" : ""}`,
            pillLabel: `${t("weekHabitsPill", "习惯")} ${bucket.habitDone}/${bucket.habitTotal}`,
            habits,
            showDoneToggle: bucket.done.length > 0,
            doneExpanded,
            doneToggleClass: `thb-wk__done-toggle${doneExpanded ? " is-open" : ""}`,
            doneToggleTitle: doneExpanded
                ? t("weekDoneCollapse", "收起已完成任务")
                : t("weekDoneExpand", "展开已完成任务"),
            doneToggleLabel: fmt(t("weekDoneCount", "已完成 {n} 项"), {n: String(bucket.done.length)}),
            empty: bucket.pending.length === 0 && bucket.done.length === 0 && bucket.habitTotal === 0,
        };
    });
    return {
        rangeLabel: `${range.start.slice(5)} – ${range.end.slice(5)}`,
        rangeTitle: `${range.start} ~ ${range.end}`,
        weekOffset,
        weekPrevTitle: t("weekPrev", "上一周"),
        weekNextTitle: t("weekNext", "下一周"),
        weekTodayLabel: t("weekToday", "回到本周"),
        totalPendingText: fmt(t("weekPending", "待办 {n}"), {n: String(totalPending)}),
        totalMinutesText: `⏱ ${fmt(t("weekEstimate", "预计 {time}"), {time: minutesText(totalMinutes, t) || "0"})}`,
        estimateTitle: t("weekEstimateTitle", "本周待办任务预计总耗时"),
        showHabits,
        habitsSwitchClass: `thb-wk__switch${showHabits ? " is-active" : ""}`,
        habitsSwitchTitle: t("weekShowHabitsHint", "展开/收起各列全部习惯；关闭时仅显示紧凑胶囊，点击单日胶囊可展开当天习惯"),
        habitsSwitchLabel: t("weekShowHabits", "显示习惯"),
        habitsPillHint: t("weekHabitsHint", "点击展开或收起当天习惯"),
        habitsPillIcon: "🧘",
        dayEmptyText: t("weekDayEmpty", "暂无安排"),
        days,
    };
}

const MATRIX_DEFS: {key: QuadrantKey; label: string; hint: string}[] = [
    {key: "q1", label: "重要且紧急", hint: "立即处理"},
    {key: "q2", label: "重要不紧急", hint: "计划推进"},
    {key: "q3", label: "紧急不重要", hint: "尽快处理或委派"},
    {key: "q4", label: "不重要不紧急", hint: "有空再做"},
];

export function buildMatrixCells(
    rows: RowLike[],
    today: ISODate,
    groupRows: (rows: RowLike[]) => TaskProjectGroup<RowLike>[] | null,
    t: TFunc,
): MatrixCellView[] {
    const groups: Record<QuadrantKey, RowLike[]> = {q1: [], q2: [], q3: [], q4: []};
    for (const row of rows) {
        groups[taskQuadrant(row.data, today)].push(row);
    }
    const labels: Record<QuadrantKey, [string, string]> = {
        q1: ["quadrantQ1", "重要且紧急"],
        q2: ["quadrantQ2", "重要不紧急"],
        q3: ["quadrantQ3", "紧急不重要"],
        q4: ["quadrantQ4", "不重要不紧急"],
    };
    const hints: Record<QuadrantKey, [string, string]> = {
        q1: ["quadrantQ1Hint", "立即处理"],
        q2: ["quadrantQ2Hint", "计划推进"],
        q3: ["quadrantQ3Hint", "尽快处理或委派"],
        q4: ["quadrantQ4Hint", "有空再做"],
    };
    return MATRIX_DEFS.map((def) => {
        const items = groups[def.key];
        const grouped = groupRows(items);
        const [labelKey, labelFallback] = labels[def.key];
        const [hintKey, hintFallback] = hints[def.key];
        return {
            key: def.key,
            label: t(labelKey, labelFallback),
            hint: t(hintKey, hintFallback),
            cellClass: `thb-mx__cell thb-mx__cell--${def.key}`,
            countText: String(items.length),
            empty: items.length === 0,
            rows: items,
            groups: grouped ? grouped.map((group) => buildProjectGroupView(group, t)) : null,
        };
    });
}
