import {diffDays, todayISO, type ISODate} from "../../core/date";
import {
    createProject,
    milestoneProgress,
    PROJECT_COLORS,
    type ProjectStatus,
    type ThProject,
} from "../../core/projects";
import {dueText, fmt, minutesText, priorityText, shortDate, type TFunc} from "../labels";
import type {BadgeView, RowLike} from "./rowModels";

export interface ProjectFactView {
    className: string;
    text: string;
}

export interface ProjectMilestoneChipView {
    className: string;
    text: string;
    title: string;
    dueText: string;
}

export interface ProjectCardTaskView {
    row: RowLike;
    checkTitle: string;
    busy: boolean;
    title: string;
    titleHint: string;
    dueClass: string;
    dueText: string;
    priorityBadge: BadgeView | null;
    showUnlink: boolean;
    focusTitle: string;
    unlinkTitle: string;
}

export interface ProjectCardView {
    project: ThProject;
    inbox: boolean;
    cardClass: string;
    icon: string;
    identityTitle: string;
    title: string;
    showDefaultPill: boolean;
    defaultPillText: string;
    defaultPillTitle: string;
    statusPillClass: string;
    statusPillText: string;
    showParentTag: boolean;
    parentTagText: string;
    parentTagTitle: string;
    description: string;
    showTools: boolean;
    statusActionLabel: string;
    editLabel: string;
    deleteTitle: string;
    showConfirm: boolean;
    confirmText: string;
    confirmOkLabel: string;
    cancelLabel: string;
    facts: ProjectFactView[];
    progressLabel: string;
    percentText: string;
    percent: number;
    progressMeta: ProjectFactView[];
    milestones: ProjectMilestoneChipView[];
    tasksTitle: string;
    tasksCountText: string;
    tasksHint: string;
    showTasksToggle: boolean;
    tasksToggleLabel: string;
    tasksToggleTitle: string;
    tasksExpanded: boolean;
    tasksEmpty: boolean;
    tasksEmptyText: string;
    tasks: ProjectCardTaskView[];
    quickPlaceholder: string;
    addLabel: string;
}

export function projectStatusText(status: ProjectStatus, t: TFunc): string {
    return status === "paused"
        ? t("projectStatusPaused", "已暂停")
        : status === "done"
            ? t("projectStatusDone", "已完成")
            : t("projectStatusActive", "进行中");
}

export function projectDueInfo(project: ThProject, today: ISODate, t: TFunc): {text: string; tone: string} {
    if (!project.due) {
        return {text: t("projectNoDue", "未设截止"), tone: "none"};
    }
    if (project.status === "done") {
        return {text: `${t("projectDeadline", "截止")} ${shortDate(project.due)}`, tone: "done"};
    }
    const days = diffDays(project.due, today);
    if (days < 0) {
        return {text: fmt(t("projectOverdueDays", "已逾期 {n} 天"), {n: -days}), tone: "overdue"};
    }
    if (days === 0) {
        return {text: t("projectDueToday", "今天截止"), tone: "today"};
    }
    return {text: fmt(t("projectRemainDays", "剩余 {n} 天"), {n: days}), tone: "normal"};
}

export interface ProjectCardInput {
    project: ThProject;
    today: ISODate;
    inbox: boolean;
    stats: {
        total: number;
        done: number;
        cancelled: number;
        open: number;
        overdue: number;
        percent: number;
        focusMinutes: number;
        pomodoros: number;
        openEstimateMinutes: number;
    };
    openTasks: RowLike[];
    collapsed: boolean;
    confirmDelete: boolean;
    busyIds: string[];
    t: TFunc;
}

export function buildProjectCardView(input: ProjectCardInput): ProjectCardView {
    const {project, today, inbox, stats, openTasks, collapsed, confirmDelete, busyIds, t} = input;
    const ms = milestoneProgress(project);
    const dueInfo = projectDueInfo(project, today, t);

    const facts: ProjectFactView[] = [];
    if (inbox) {
        facts.push({
            className: "thb-project-fact",
            text: `📥 ${fmt(t("inboxProjectOpen", "{n} 项待整理"), {n: stats.open})}`,
        });
    } else {
        facts.push({className: `thb-project-fact thb-project-fact--${dueInfo.tone}`, text: `📅 ${dueInfo.text}`});
        if (ms.total > 0) {
            facts.push({
                className: "thb-project-fact",
                text: `◆ ${ms.done}/${ms.total} ${t("projectMilestoneUnit", "里程碑")}`,
            });
        }
    }
    if (stats.focusMinutes > 0 || stats.pomodoros > 0) {
        const focus = stats.focusMinutes > 0 ? minutesText(stats.focusMinutes, t) : `${stats.pomodoros}`;
        facts.push({className: "thb-project-fact thb-project-fact--focus", text: `🍅 ${focus}`});
    }

    const progressMeta: ProjectFactView[] = [];
    if (stats.total === 0) {
        progressMeta.push({
            className: "thb-project-progress__hint",
            text: inbox
                ? t("inboxProjectNoTasksHint", "收件箱是空的，在下面记一条任务")
                : t("projectNoTasksHint", "还没有任务，在下面添加第一条"),
        });
    } else {
        progressMeta.push({
            className: "",
            text: fmt(t("projectTaskDone", "{done}/{total} 任务完成"), {
                done: stats.done,
                total: stats.total - stats.cancelled,
            }),
        });
        if (stats.open > 0) {
            progressMeta.push({className: "", text: fmt(t("projectTaskOpen", "{n} 项待办"), {n: stats.open})});
        }
        if (stats.overdue > 0) {
            progressMeta.push({
                className: "is-overdue",
                text: fmt(t("projectTaskOverdue", "⚠ {n} 项逾期"), {n: stats.overdue}),
            });
        }
        if (stats.openEstimateMinutes > 0) {
            progressMeta.push({
                className: "",
                text: `⏱ ${t("projectOpenEstimate", "待办预计")} ${minutesText(stats.openEstimateMinutes, t)}`,
            });
        }
    }

    const milestones: ProjectMilestoneChipView[] = project.milestones.slice(0, 5).map((item) => ({
        className: `thb-project-ms-chip${item.done ? " is-done" : ""}`,
        text: `${item.done ? "✓" : "○"} ${item.title}`,
        title: item.due ? `${t("projectMilestoneDue", "里程碑截止日期")}：${shortDate(item.due)}` : "",
        dueText: item.due ? shortDate(item.due) : "",
    }));
    if (project.milestones.length > 5) {
        milestones.push({
            className: "thb-project-ms-chip is-more",
            text: `+${project.milestones.length - 5}`,
            title: "",
            dueText: "",
        });
    }

    const tasks: ProjectCardTaskView[] = openTasks.map((row) => {
        const data = row.data;
        const due = data.due;
        const priorityBadge: BadgeView | null = data.priority && data.priority > 0
            ? {
                className: `thb-badge thb-badge--priority is-p${data.priority}`,
                text: priorityText(data.priority, t),
                title: "",
            }
            : null;
        return {
            row,
            checkTitle: t("markDone", "标记完成"),
            busy: busyIds.includes(row.id),
            title: data.title || t("unnamedTask", "未命名任务"),
            titleHint: row.storage === "standalone"
                ? t("standaloneTaskSourceHint", "仅保存在插件数据中，没有写入任何文档")
                : t("openSource", "打开来源文档"),
            dueClass: `thb-project-task__due${due && due < today ? " is-overdue" : due === today ? " is-today" : ""}`,
            dueText: due
                ? (due < today ? `📅 ${dueText(due, today, t)}` : `📅 ${shortDate(due)}`)
                : "",
            priorityBadge,
            showUnlink: !inbox,
            focusTitle: t("pomodoroFocusHint", "用番茄钟专注这个任务"),
            unlinkTitle: t("projectUnlinkTask", "移出项目"),
        };
    });

    const statusActionLabel = project.status === "active"
        ? `⏸ ${t("projectPause", "暂停")}`
        : project.status === "paused"
            ? `▶ ${t("projectResume", "继续")}`
            : `↻ ${t("projectReopen", "重新开始")}`;
    const description = (inbox
        ? (project.description || t("inboxProjectDesc", "未归入其他项目的任务先放这里，可随时移入具体项目。"))
        : project.description) ?? "";
    const expandTasksText = fmt(t("projectExpandTasks", "展开全部 {n} 项"), {n: openTasks.length});
    const tasksToggleLabel = collapsed
        ? `${expandTasksText} ▾`
        : `${t("projectCollapseTasks", "收起任务")} ▴`;

    return {
        project,
        inbox,
        cardClass: `thb-project-card is-color-${project.color} is-${project.status}${inbox ? " is-inbox" : ""}`,
        icon: inbox ? "📥" : "📁",
        identityTitle: t("projectOpenDetailHint", "点击查看项目详情与时间线"),
        title: project.title,
        showDefaultPill: inbox,
        defaultPillText: t("inboxProjectDefaultBadge", "默认项目"),
        defaultPillTitle: t("inboxProjectDefaultHint", "未指定项目的任务默认归入收件箱"),
        statusPillClass: `thb-project-pill is-${inbox ? "active" : project.status}`,
        statusPillText: projectStatusText(project.status, t),
        showParentTag: !inbox,
        parentTagText: `↳ ${t("projectParentBadge", "父任务")}`,
        parentTagTitle: t("projectParentHint", "项目就是父任务，下面的任务都是它的子任务"),
        description,
        showTools: !inbox,
        statusActionLabel,
        editLabel: `✎ ${t("edit", "编辑")}`,
        deleteTitle: t("deleteProject", "删除项目"),
        showConfirm: !inbox && confirmDelete,
        confirmText: t("projectDeleteConfirm", "删除这个项目？关联任务会保留并移出项目。"),
        confirmOkLabel: t("projectDeleteOk", "确认删除"),
        cancelLabel: t("cancel", "取消"),
        facts,
        progressLabel: t("projectProgressLabel", "任务完成进度"),
        percentText: `${stats.percent}%`,
        percent: stats.percent,
        progressMeta,
        milestones,
        tasksTitle: t("projectTasksTitle", "子任务"),
        tasksCountText: String(openTasks.length),
        tasksHint: t("projectChildrenHint", "项目即父任务"),
        showTasksToggle: openTasks.length > 0,
        tasksToggleLabel,
        tasksToggleTitle: collapsed ? expandTasksText : t("projectCollapseTasks", "收起任务"),
        tasksExpanded: !collapsed,
        tasksEmpty: openTasks.length === 0,
        tasksEmptyText: stats.done > 0
            ? t("projectAllTasksDone", "太棒了，项目里的待办任务已全部完成 🎉")
            : t("projectNoTasks", "还没有待办任务"),
        tasks,
        quickPlaceholder: inbox
            ? t("inboxProjectQuickPlaceholder", "＋ 记一条任务到收件箱，回车添加…")
            : t("projectQuickPlaceholder", "＋ 在本项目新增任务，回车添加…"),
        addLabel: t("add", "添加"),
    };
}

export function linkedProjectTasks(
    rows: RowLike[],
    projectId: string,
    inbox: boolean,
    today: ISODate,
    isPending: (data: RowLike["data"], today: ISODate) => boolean,
): RowLike[] {
    return rows
        .filter((row) => row.data.kind === "task" && (inbox ? !row.data.projectId : row.data.projectId === projectId))
        .filter((row) => isPending(row.data, today))
        .sort((a, b) => (a.data.due || "9999-12-31").localeCompare(b.data.due || "9999-12-31")
            || (b.data.priority ?? 0) - (a.data.priority ?? 0)
            || a.data.title.localeCompare(b.data.title));
}


export function newMilestoneId(): string {
    return `ms_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export interface ProjectEditorMilestoneView {
    id: string;
    title: string;
    due: string;
    done: boolean;
}

export interface ProjectEditorStatusOptionView {
    value: ProjectStatus;
    label: string;
    active: boolean;
}

export interface ProjectEditorColorView {
    value: string;
    className: string;
    active: boolean;
    label: string;
}

export interface ProjectEditorViewModel {
    isNew: boolean;
    eyebrow: string;
    title: string;
    closeTitle: string;
    nameLabel: string;
    namePlaceholder: string;
    nameValue: string;
    dueLabel: string;
    dueValue: string;
    statusLabel: string;
    statusValue: ProjectStatus;
    statusOptions: ProjectEditorStatusOptionView[];
    colorLabel: string;
    colorValue: string;
    colors: ProjectEditorColorView[];
    descLabel: string;
    descPlaceholder: string;
    descValue: string;
    milestonesLabel: string;
    milestonesHint: string;
    milestoneAddLabel: string;
    milestones: ProjectEditorMilestoneView[];
    milestoneDoneTitle: string;
    milestonePlaceholder: string;
    milestoneDueTitle: string;
    milestoneRemoveTitle: string;
    cancelLabel: string;
    saveLabel: string;
}

export function buildProjectEditorView(
    project: ThProject | undefined,
    newId: string,
    projectCount: number,
    t: TFunc,
): ProjectEditorViewModel {
    const today = todayISO();
    const isNew = !project;
    const draft = project ?? createProject(
        {
            title: "",
            color: PROJECT_COLORS[(projectCount || 0) % PROJECT_COLORS.length],
        },
        today,
        newId || createProject({title: ""}, today).id,
    );
    const statuses: ProjectStatus[] = ["active", "paused", "done"];
    const milestones: ProjectEditorMilestoneView[] = draft.milestones.length > 0
        ? draft.milestones.map((item) => ({id: item.id, title: item.title, due: item.due ?? "", done: Boolean(item.done)}))
        : (isNew ? [{id: newMilestoneId(), title: "", due: "", done: false}] : []);
    return {
        isNew,
        eyebrow: isNew ? t("projectNewEyebrow", "NEW PROJECT") : t("projectEditEyebrow", "EDIT PROJECT"),
        title: isNew ? t("projectNewTitle", "新建项目") : t("projectEditTitle", "编辑项目"),
        closeTitle: t("cancel", "取消"),
        nameLabel: t("projectNameLabel", "项目名称"),
        namePlaceholder: t("projectNamePlaceholder", "例如：官网改版、年度体检、季度汇报"),
        nameValue: draft.title,
        dueLabel: t("projectDueLabel", "项目截止日期"),
        dueValue: draft.due ?? "",
        statusLabel: t("projectStatusLabel", "项目状态"),
        statusValue: draft.status,
        statusOptions: statuses.map((value) => ({
            value,
            label: projectStatusText(value, t),
            active: draft.status === value,
        })),
        colorLabel: t("projectColorLabel", "项目颜色"),
        colorValue: draft.color,
        colors: PROJECT_COLORS.map((color) => ({
            value: color,
            className: `thb-project-swatch is-color-${color}${draft.color === color ? " is-active" : ""}`,
            active: draft.color === color,
            label: t(`projectColor_${color}`, color),
        })),
        descLabel: t("projectDescLabel", "项目说明"),
        descPlaceholder: t("projectDescPlaceholder", "一句话说明项目目标或范围（可选）"),
        descValue: draft.description ?? "",
        milestonesLabel: t("projectMilestonesLabel", "里程碑"),
        milestonesHint: t("projectMilestonesHint", "把项目拆成几个关键节点，可选日期"),
        milestoneAddLabel: `＋ ${t("projectMilestoneAdd", "添加里程碑")}`,
        milestones,
        milestoneDoneTitle: t("projectMilestoneDone", "里程碑已完成"),
        milestonePlaceholder: t("projectMilestonePlaceholder", "里程碑名称，如：完成初稿"),
        milestoneDueTitle: t("projectMilestoneDue", "里程碑截止日期"),
        milestoneRemoveTitle: t("delete", "删除"),
        cancelLabel: t("cancel", "取消"),
        saveLabel: `✓ ${t("projectSave", "保存项目")}`,
    };
}

export interface ProjectsViewModel {
    heroEyebrow: string;
    heroTitle: string;
    heroSub: string;
    newLabel: string;
    editor: ProjectEditorViewModel | null;
    cards: ProjectCardView[];
    showEmpty: boolean;
    emptyIcon: string;
    emptyTitle: string;
    emptySub: string;
}

export function buildProjectsView(input: {
    projectsCount: number;
    cards: ProjectCardView[];
    editorProject: ThProject | undefined;
    hasEditor: boolean;
    newId: string;
    t: TFunc;
}): ProjectsViewModel {
    const {projectsCount, cards, editorProject, hasEditor, newId, t} = input;
    return {
        heroEyebrow: t("projectsEyebrow", "PROJECTS · 项目化管理"),
        heroTitle: t("projectsHeroTitle", "把目标拆成项目，一步步推进"),
        heroSub: t("projectsHeroSub", "项目就是父任务，任务归入项目后自动成为子任务；用进度、里程碑与截止日期看清全局，同样支持番茄钟、子任务与提醒。"),
        newLabel: `＋ ${t("projectNew", "新建项目")}`,
        editor: hasEditor ? buildProjectEditorView(editorProject, newId, projectsCount, t) : null,
        cards,
        showEmpty: projectsCount === 0,
        emptyIcon: "📁",
        emptyTitle: t("projectsEmptyTitle", "还没有项目"),
        emptySub: t("projectsEmptySub", "新建一个项目，把相关任务归进来，就能看到整体进度、逾期风险和里程碑。"),
    };
}
