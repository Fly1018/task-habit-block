import {showMessage} from "siyuan";
import {
    applyPatch,
    bumpHabitValue,
    isChecked,
    isHabitPaused,
    isSkippedOn,
    isTaskCancelled,
    isTaskFinished,
    isTaskPending,
    parseTagsInput,
    postponeTask,
    setTaskStatus,
    skipCurrent,
    subtaskOverdueCount,
    subtaskProgress,
    taskStatus,
    toggleCheck,
    togglePause,
    toggleSkipToday,
    type PostponeChoice,
} from "../core/actions";
import {
    buildReviewMessages,
    buildTriageMessages,
    parseTriageResponse,
} from "../core/ai";
import {FEISHU_DEFAULT_REDIRECT_URI, type FeishuSettings} from "../core/feishu";
import {diffDays, isValidISO, addDays, todayISO, weekdayISO, type ISODate} from "../core/date";
import {normalizePomodoroSettings, type PomodoroState} from "../core/pomodoro";
import {
    createProject,
    milestoneProgress,
    normalizeProjectColor,
    normalizeProjectStatus,
    normalizeProjects,
    PROJECT_COLORS,
    projectStats,
    taskProject,
    type ProjectMilestone,
    type ProjectStatus,
    type ThProject,
} from "../core/projects";
import {
    buildLocalReview,
    buildTaskTriage,
    type TriageSuggestion,
} from "../core/insights";
import {isInboxTask, selectionToTaskTitle} from "../core/inbox";
import {parseNaturalDateTime} from "../core/naturalDate";
import {
    isPausedOn,
    isQuantityHabit,
    type ThData,
    type ThLogOp,
    type ThPriority,
    type ThSubtask,
    type ThTaskStatus,
} from "../core/model";
import {isScheduledOn} from "../core/recurrence";
import type {DesktopPermission} from "../core/reminder";
import {
    DEFAULT_TASK_DENSITY,
    DEFAULT_TASK_GROUP_MODE,
    groupTaskRowsByProject,
    isTaskDensity,
    isTaskGroupMode,
    isTaskSortCriterionKey,
    isTaskViewMode,
    monthGridDays,
    monthKeyOf,
    moveTaskSortCriterion,
    normalizeEnabledTaskViews,
    normalizeTaskDensity,
    normalizeTaskSorts,
    resolveTaskView,
    shiftMonthKey,
    sortTaskRows,
    taskQuadrant,
    timelineBucketFor,
    TIMELINE_BUCKETS,
    TASK_DENSITIES,
    TASK_SORT_KEYS,
    TASK_VIEW_MODES,
    toggleEnabledTaskView,
    toggleTaskSortCriterion,
    toggleTaskSortCriterionDir,
    type QuadrantKey,
    type TaskDensity,
    type TaskGroupMode,
    type TaskProjectGroup,
    type TaskSortCriterionKey,
    type TaskSortKey,
    type TaskViewMode,
    type TimelineBucket,
} from "../core/taskViews";
import {
    buildReport,
    type ReportConfig,
    type ReportMetric,
    type ReportSource,
    type ReportGroup,
} from "../core/report";
import type {DocOption, PluginSettings, QuickAddDocMode, QuickAddInput} from "../core/settings";
import type {RowStorage} from "../core/standalone";
import {anchorOf, bestStreak, currentStreak, currentWeek, heatmapWeeks, monthRange, rangeStats} from "../core/stats";
import {
    dedupeRowsById,
    dedupeRowsByTitle,
    isDueFilter,
    isWeekPresetActive,
    matchesDueFilter,
    weekRange,
    type DueFilter,
} from "../core/weekPlan";
import {
    buildAI,
    buildFocusModal,
    buildInsights,
    buildPicker,
    buildPomodoroSettings,
    buildQuickAdd,
    buildToday,
    defaultAIState,
    defaultIcsUiState,
    defaultOpenApiUiState,
    decodeRepeatSelectValue,
    encodeRepeatValue,
    repeatSelectLabel,
    reportToMarkdown,
    setPickerValue,
    updatePomodoroClock,
    type AIState,
    type ExtHost,
    type IcsUiState,
    type OpenApiUiState,
} from "./dashboardExt";
import {ICON_REFRESH, ICON_TRASH, iconSpan} from "./icons";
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
} from "./labels";

export interface DashboardRow {
    /** 自定义块 id */
    id: string;
    rootID: string;
    box: string;
    path: string;
    hpath: string;
    data: ThData;
    sourceName: string;
    updated: string;
    /** v0.25：doc=思源文档自定义块（默认），standalone=插件私有数据，不写入文档 */
    storage?: RowStorage;
}

export interface DashboardDeps {
    t: TFunc;
    fetchRows: () => Promise<{rows: DashboardRow[]; truncated: boolean}>;
    writeEntity: (row: DashboardRow, next: ThData) => Promise<void>;
    deleteRow: (row: DashboardRow) => Promise<void>;
    openRow: (row: DashboardRow) => void;
    getSettings: () => PluginSettings;
    updateSettings: (patch: Partial<PluginSettings>) => Promise<void>;
    quickAdd: (input: QuickAddInput) => Promise<{docId: string; docTitle: string; storage?: RowStorage}>;
    fetchDocs: () => Promise<DocOption[]>;
    aiChat: (messages: {role: "system" | "user" | "assistant"; content: string}[]) => Promise<string>;
    /** 飞书开放平台授权与同步（任务 → 飞书任务，习惯 → 飞书日程） */
    feishuBeginAuth?: (input: {appId: string; appSecret: string; redirectUri: string}) => Promise<string>;
    feishuAuthorize?: (input: {appId: string; appSecret: string; redirectUri: string; code: string}) => Promise<void>;
    feishuSyncNow?: () => Promise<void>;
    feishuClear?: () => Promise<void>;
    getFeishuStatus?: () => {
        enabled: boolean;
        authorized: boolean;
        syncing: boolean;
        lastSyncAt: number;
        lastError: string;
        taskCount: number;
        eventCount: number;
    };
    getPomodoroState: () => PomodoroState;
    startPomodoro: (task?: {
        id: string;
        title: string;
        focusMinutes?: number;
        subtaskId?: string;
        subtaskTitle?: string;
    }) => void;
    pomodoroAction: (action: "toggle" | "pause" | "resume" | "skip" | "stop") => void;
    /** 最近一次在思源文档编辑区选中的文字（用于收件箱页的「填入输入框」）。 */
    getSelectionText: () => string;
    /** 文档内视图块点击「来自项目」时，打开总览面板的项目页并定位到父项目。 */
    openProject?: (projectId: string) => void;
    /** 桌面提醒：系统通知权限查询 / 请求与测试（v0.23） */
    getDesktopPermission?: () => DesktopPermission;
    requestDesktopPermission?: () => Promise<DesktopPermission>;
    testDesktopNotification?: () => Promise<void>;
}

export interface DashboardEmbedOptions {
    /** 文档内任务视图块：只挂载六视图与最少的筛选控件，不读写全局面板偏好。 */
    view: TaskViewMode;
    onChangeView?: (view: TaskViewMode) => void;
}

type TabKey = "today" | "inbox" | "project" | "task" | "habit" | "insights" | "ai";
type TabGroup = "today" | "tasks" | "habits" | "review";
type SettingsPage = "reminder" | "feishu" | "pomodoro" | "misc";
type StatusFilter = "open" | "all" | "done" | "cancelled";

const TAB_KEYS: TabKey[] = ["today", "inbox", "project", "task", "habit", "insights", "ai"];
/** v0.26：主 Tab 只保留 今日 / 任务 / 习惯 / 回顾；番茄钟与同步收敛到设置与快捷入口。 */
const TAB_GROUPS: {key: TabGroup; defaultTab: TabKey}[] = [
    {key: "today", defaultTab: "today"},
    {key: "tasks", defaultTab: "task"},
    {key: "habits", defaultTab: "habit"},
    {key: "review", defaultTab: "insights"},
];
const TAB_GROUP: Record<TabKey, TabGroup> = {
    today: "today",
    inbox: "tasks",
    task: "tasks",
    project: "tasks",
    habit: "habits",
    insights: "review",
    ai: "review",
};
/** 内置默认项目「收件箱」：未指定 projectId 的任务都归在这里。 */
const INBOX_PROJECT_ID = "__inbox__";
const STATUSES: ThTaskStatus[] = ["todo", "doing", "done", "cancelled"];
const REPORT_METRICS: ReportMetric[] = ["count", "done", "pending", "overdue", "minutes", "checkins", "rate", "streak"];

/** 面板勾选写入后延迟对账的间隔（毫秒），给内核 SQL 索引留出追平时间。 */
const RECONCILE_MS = 1500;
/** 本地乐观状态的最长保留时间（毫秒）。 */
const OPTIMISTIC_TTL_MS = 12000;
/** 对账最多重试次数。 */
const MAX_RECONCILE_ATTEMPTS = 8;
/** 任务视图模式在 localStorage 中的记忆键（仅展示状态，不存任务数据）。 */
const TASK_VIEW_STORAGE_KEY = "thb-task-view-v1";
/** v0.24 周视图的展示偏好（只影响展示，不存任务数据）。 */
const WEEK_SHOW_HABITS_STORAGE_KEY = "thb-week-show-habits-v1";

const TASK_VIEW_ICONS: Record<TaskViewMode, string> = {
    list: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M5.4 4h7.2M5.4 8h7.2M5.4 12h7.2"/><circle cx="2.7" cy="4" r="1" fill="currentColor" stroke="none"/><circle cx="2.7" cy="8" r="1" fill="currentColor" stroke="none"/><circle cx="2.7" cy="12" r="1" fill="currentColor" stroke="none"/></svg>',
    kanban: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="1.8" y="2.2" width="3.2" height="11.6" rx="1"/><rect x="6.4" y="2.2" width="3.2" height="8" rx="1"/><rect x="11" y="2.2" width="3.2" height="10" rx="1"/></svg>',
    matrix: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="2" y="2" width="5" height="5" rx="1.2"/><rect x="9" y="2" width="5" height="5" rx="1.2"/><rect x="2" y="9" width="5" height="5" rx="1.2"/><rect x="9" y="9" width="5" height="5" rx="1.2"/></svg>',
    calendar: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><rect x="2" y="3" width="12" height="11" rx="2"/><path d="M2 6.5h12M5.3 1.8v2.6M10.7 1.8v2.6"/></svg>',
    timeline: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M4 2v12"/><circle cx="4" cy="4.2" r="1.4" fill="currentColor" stroke="none"/><circle cx="4" cy="8" r="1.4" fill="currentColor" stroke="none"/><circle cx="4" cy="11.8" r="1.4" fill="currentColor" stroke="none"/><path d="M6.8 4.2h6M6.8 8h4.5M6.8 11.8h5.5"/></svg>',
    table: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="2" y="2.5" width="12" height="11" rx="1.6"/><path d="M2 6h12M2 9.5h12M6.2 6v7.5"/></svg>',
    week: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><rect x="1.8" y="2.8" width="12.4" height="10.4" rx="1.6"/><path d="M6 2.8v10.4M10 2.8v10.4M1.8 6.2h12.4"/></svg>',
};

const TASK_VIEW_LABELS: Record<TaskViewMode, [string, string]> = {
    list: ["taskViewList", "列表"],
    kanban: ["taskViewKanban", "看板"],
    matrix: ["taskViewMatrix", "四象限"],
    calendar: ["taskViewCalendar", "日历"],
    timeline: ["taskViewTimeline", "时间线"],
    table: ["taskViewTable", "表格"],
    week: ["taskViewWeek", "周视图"],
};

const TASK_SORT_LABELS: Record<TaskSortKey, [string, string, string, string]> = {
    smart: ["taskSortSmart", "智能排序", "taskSortSmartHint", "默认顺序：未完成 → 逾期 → 截止日期 → 优先级"],
    due: ["taskSortDue", "截止日期", "taskSortDueHint", "按截止日期由早到晚，无日期排最后"],
    priority: ["taskSortPriority", "优先级", "taskSortPriorityHint", "按优先级高低排列"],
    status: ["taskSortStatus", "状态", "taskSortStatusHint", "待办 → 进行中 → 已完成 → 已取消"],
    project: ["taskSortProject", "项目", "taskSortProjectHint", "按所属项目名称排列，未归入项目排最后"],
    estimate: ["taskSortEstimate", "预计耗时", "taskSortEstimateHint", "按预计耗时由短到长，未填写排最后"],
    created: ["taskSortCreated", "创建日期", "taskSortCreatedHint", "按创建日期由新到旧"],
    title: ["taskSortTitle", "标题", "taskSortTitleHint", "按任务标题字母 / 拼音顺序"],
};

const TASK_VIEW_SORT_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 2.2v11.4M2.6 4.6 5 2.2l2.4 2.4M11 13.8V2.4M8.6 11.4 11 13.8l2.4-2.4"/></svg>';
const TASK_VIEW_GROUP_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2.2 4.2h3.1l1.1 1.4h7.4v7.2H2.2z"/><path d="M2.2 4.2V2.9h3l1 1.3"/></svg>';

const TASK_VIEW_MANAGE_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="2.3"/><path d="M8 1.8v1.7M8 12.5v1.7M1.8 8h1.7M12.5 8h1.7M3.6 3.6l1.2 1.2M11.2 11.2l1.2 1.2M12.4 3.6l-1.2 1.2M4.8 11.2l-1.2 1.2"/></svg>';

interface TaskFilters {
    status: StatusFilter;
    due: DueFilter;
    query: string;
    customFrom?: string;
    customTo?: string;
}

interface WeekDayBucket {
    pending: DashboardRow[];
    done: DashboardRow[];
    habits: {row: DashboardRow; checked: boolean}[];
    habitDone: number;
    habitTotal: number;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] => {
    const node = document.createElement(tag);
    if (className) {
        node.className = className;
    }
    if (text) {
        node.textContent = text;
    }
    return node;
};

const badge = (className: string, text: string, title = ""): HTMLSpanElement => {
    const node = el("span", `thb-badge ${className}`.trim(), text);
    if (title) {
        node.title = title;
    }
    return node;
};

export class DashboardView {
    private readonly container: HTMLElement;
    private readonly deps: DashboardDeps;
    private readonly embed: DashboardEmbedOptions | null = null;
    private readonly controller = new AbortController();
    private rows: DashboardRow[] = [];
    private truncated = false;
    private loading = false;
    private loaded = false;
    private readonly busy = new Set<string>();
    private tab: TabKey = "today";
    /** 记住用户在每个分组里最后停留的子页签，切回分组时回到上次位置。 */
    private readonly lastTabByGroup: Partial<Record<TabGroup, TabKey>> = {today: "today", tasks: "task", habits: "habit", review: "insights"};
    private readonly filters: TaskFilters = {status: "open", due: "all", query: ""};
    private readonly selected = new Set<string>();
    private weekOffset = 0;
    /** v0.24 周视图：是否全局展开各列习惯（默认紧凑，仅显示「习惯 x/y」胶囊）。 */
    private weekShowHabits = false;
    /** 单日习惯胶囊 / 已完成折叠条的展开状态（只影响展示）。 */
    private readonly weekExpandedHabits = new Set<string>();
    private readonly weekExpandedDone = new Set<string>();
    private weekPresetEl: HTMLButtonElement | null = null;
    private customRangeEl: HTMLElement | null = null;
    private customFromInput: HTMLInputElement | null = null;
    private customToInput: HTMLInputElement | null = null;
    private todayPickerOpen = false;
    private filterSaveOpen = false;
    private quickAddOpen = false;
    private quickAddKind: "task" | "habit" = "task";
    private miscDocs: DocOption[] = [];
    private miscDocsLoaded = false;
    private miscLoadingDocs = false;
    private miscDocSearch = "";
    private miscSelectedDocId = "";
    private quickPrefillDate: string | undefined;
    private quickEditRowId: string | undefined;
    private quickSubmitting = false;
    private inboxDraft = "";
    private inboxSubmitting = false;
    private inboxFocusPending = false;
    /** v0.25：收件箱快速记录时是否不写入文档（仅保存在插件数据） */
    private inboxStandalone = false;
    private activeReportId: string | undefined;
    private pomodoroSelectedTaskId: string | undefined;
    private pomodoroSelectedSubtaskId: string | undefined;
    /** v0.26：统一设置弹窗与专注弹窗（独立于主列表，不随 Tab 切换销毁） */
    private settingsOpen = false;
    private settingsPage: SettingsPage = "reminder";
    private settingsJumpTarget: SettingsPage | null = null;
    private settingsScrollTop = 0;
    private settingsJumpHoldPage: SettingsPage | null = null;
    private settingsJumpHoldUntil = 0;
    private focusModalOpen = false;
    private deleteTargetId: string | null = null;
    private bulkMenu: "postpone" | "priority" | null = null;
    private bulkDeleteTargets: string[] | null = null;
    private bulkDeleteSubmitting = false;
    /** 自定义推迟日期弹窗：rowId 存在表示单个任务，空表示批量所选任务 */
    private postponeCustomTarget: {rowId?: string; bulk?: boolean} | null = null;
    private deleteSubmitting = false;
    private projectEditorId: string | null = null;
    /** 项目详情页：当前点进查看的项目 ID（含收件箱） */
    private projectDetailId: string | null = null;
    private projectNewId = "";
    private projectConfirmDeleteId: string | null = null;
    private readonly projectExpanded = new Set<string>();
    private readonly projectCollapsed = new Set<string>();
    private readonly projectSubmitting = new Set<string>();
    private readonly aiState: AIState = defaultAIState();
    private readonly icsState: IcsUiState = defaultIcsUiState();
    private readonly openApiState: OpenApiUiState = defaultOpenApiUiState();
    private readonly delayedTimers: number[] = [];
    private searchTimer: number | null = null;
    private refreshing: Promise<void> | null = null;
    /**
     * 刚在面板里勾选过的行：内核的 SQL 索引比 writeEntity 返回略慢，
     * 期间收到的 ws-main 刷新可能读到旧内容，用本地新状态临时覆盖，稍后再对账。
     */
    private readonly optimistic = new Map<string, {data: ThData; until: number}>();
    private reconcileTimer: number | null = null;
    private reconcileAttempts = 0;

    private titleEl: HTMLElement | null = null;
    private remindWrapEl: HTMLElement | null = null;
    private remindGearEl: HTMLButtonElement | null = null;
    /** v0.23 桌面提醒设置浮层（v0.26 起统一收进设置弹窗，保留字段兼容旧逻辑） */
    private reminderSettingsOpen = false;
    private summaryEl: HTMLElement | null = null;
    private tabsEl: HTMLElement | null = null;
    private subTabsEl: HTMLElement | null = null;
    private filtersEl: HTMLElement | null = null;
    private viewBarEl: HTMLElement | null = null;
    private taskView: TaskViewMode = "list";
    /** 视图管理面板是否展开（总览面板与嵌入块各自记忆展开状态）。 */
    private viewManageOpen = false;
    /** 排序条件菜单是否展开。 */
    private sortMenuOpen = false;

    /** v0.22：分组 / 排序 / 密度收进「视图设置」折叠面板 */
    private viewSettingsOpen = false;
    private calendarMonth = monthKeyOf(todayISO());
    private calendarSelected: string = todayISO();
    private calendarScrollTop = 0;
    private calendarScrollPending: "auto" | "top" | null = null;
    private draggingTaskId: string | null = null;
    private statusGroup: HTMLElement | null = null;
    private dueSelect: HTMLElement | null = null;
    private searchInput: HTMLInputElement | null = null;
    private savedFiltersEl: HTMLElement | null = null;
    private bulkEl: HTMLElement | null = null;
    private listEl: HTMLElement | null = null;

    constructor(container: HTMLElement, deps: DashboardDeps, embed?: DashboardEmbedOptions) {
        this.container = container;
        this.deps = deps;
        try {
            this.weekShowHabits = window.localStorage.getItem(WEEK_SHOW_HABITS_STORAGE_KEY) === "1";
        } catch {
            this.weekShowHabits = false;
        }
        const enabled = this.enabledTaskViews();
        if (embed) {
            this.embed = embed;
            this.tab = "task";
            const requested = isTaskViewMode(embed.view) ? embed.view : "list";
            this.taskView = resolveTaskView(requested, enabled);
            this.mountEmbedded();
            if (this.taskView !== requested) {
                // 块里原来记住的视图已被关闭：立刻回写为仍启用的第一个视图
                embed.onChangeView?.(this.taskView);
            }
            return;
        }
        let requested: unknown = "list";
        try {
            requested = window.localStorage.getItem(TASK_VIEW_STORAGE_KEY) ?? "list";
        } catch {
            // 本地存储不可用时退回列表视图
        }
        this.taskView = resolveTaskView(requested, enabled);
        if (this.taskView !== requested) {
            this.persistTaskView(this.taskView);
        }
        this.mount();
    }

    /** 当前启用的视图（与总览面板、所有文档内任务视图块共享一份设置）。 */
    private enabledTaskViews(): TaskViewMode[] {
        return normalizeEnabledTaskViews(this.deps.getSettings().enabledTaskViews);
    }

    private persistTaskView(mode: TaskViewMode): void {
        try {
            window.localStorage.setItem(TASK_VIEW_STORAGE_KEY, mode);
        } catch {
            // 忽略本地存储异常
        }
    }

    /**
     * 若当前视图已被关闭，回退到第一个仍启用的视图；嵌入块同时把新视图写回块属性。
     * 返回是否发生了回退。
     */
    private ensureTaskViewEnabled(): boolean {
        const enabled = this.enabledTaskViews();
        if (enabled.includes(this.taskView)) {
            return false;
        }
        const fallback = resolveTaskView(this.taskView, enabled);
        this.taskView = fallback;
        if (this.embed) {
            this.embed.onChangeView?.(fallback);
        } else {
            this.persistTaskView(fallback);
        }
        return true;
    }

    /** 视图开关变化后同步本实例：必要时回退当前视图并重绘。 */
    syncTaskViews(): void {
        this.ensureTaskViewEnabled();
        this.render();
    }

    private get t(): TFunc {
        return this.deps.t;
    }

    private mount(): void {
        const t = this.t;
        this.container.replaceChildren();
        this.container.classList.add("thb-dash");

        const head = el("header", "thb-dash__head");
        this.titleEl = el("div", "thb-dash__title", `📋 ${t("dashboardTitle", "任务与习惯")}`);
        const headActions = el("div", "thb-dash__head-actions");
        const quickAddButton = el("button", "thb-dash__quick-add");
        quickAddButton.type = "button";
        quickAddButton.dataset.action = "quick-open";
        quickAddButton.append(document.createTextNode(`＋ ${t("quickAddTitle", "快速新增")}`));
        // v0.26：右上角专注快捷入口与统一设置齿轮
        const focusButton = el("button", "thb-dash__focus-shortcut");
        focusButton.type = "button";
        focusButton.dataset.action = "focus-open";
        focusButton.title = t("focusShortcutHint", "打开专注弹窗，开始番茄钟");
        focusButton.setAttribute("aria-label", t("focusShortcutHint", "打开专注弹窗，开始番茄钟"));
        focusButton.append(el("span", "thb-dash__focus-icon", "🍅"), el("span", "", t("focusShortcut", "专注")));
        const refreshButton = el("button", "b3-button b3-button--outline thb-dash__refresh");
        refreshButton.type = "button";
        refreshButton.dataset.role = "refresh";
        refreshButton.append(iconSpan(ICON_REFRESH), document.createTextNode(t("refresh", "刷新")));
        const settingsButton = el("button", "thb-dash__settings");
        settingsButton.type = "button";
        settingsButton.dataset.action = "settings-open";
        settingsButton.title = t("settingsTitle", "设置");
        settingsButton.setAttribute("aria-label", t("settingsTitle", "设置"));
        settingsButton.append(el("span", "thb-dash__settings-icon", "⚙"), el("span", "", t("settingsTitle", "设置")));
        headActions.append(quickAddButton, focusButton, refreshButton, settingsButton);
        head.append(this.titleEl, headActions);
        this.container.append(head);

        this.summaryEl = el("section", "thb-dash__summary");
        this.container.append(this.summaryEl);

        this.tabsEl = el("nav", "thb-dash__tabs");
        this.container.append(this.tabsEl);

        this.subTabsEl = el("nav", "thb-dash__subtabs");
        this.subTabsEl.hidden = true;

        this.viewBarEl = el("div", "thb-viewbar");
        this.viewBarEl.hidden = true;

        // 第一层工具条：任务分类 + 视图切换 + 分组 / 排序 / 密度，合并为同一行
        const taskbar = el("div", "thb-taskbar");
        taskbar.append(this.subTabsEl, this.viewBarEl);
        this.container.append(taskbar);

        this.filtersEl = el("div", "thb-dash__filters");
        this.statusGroup = el("div", "thb-dash__seg");
        for (const status of ["open", "all", "done", "cancelled"] as StatusFilter[]) {
            const button = el("button", "thb-dash__seg-btn");
            button.type = "button";
            button.dataset.role = "status";
            button.dataset.status = status;
            button.textContent = status === "open"
                ? t("filterOpen", "未完成")
                : status === "all"
                    ? t("filterAll", "全部")
                    : status === "done"
                        ? t("filterDone", "已完成")
                        : t("filterCancelled", "已取消");
            this.statusGroup.append(button);
        }
        const dueOptions: [DueFilter, string][] = [
            ["all", t("dueFilterAll", "全部日期")],
            ["today", t("dueFilterToday", "今天到期")],
            ["overdue", t("dueFilterOverdue", "已逾期")],
            ["week", t("dueFilterWeek", "本周")],
            ["custom", t("dueFilterCustom", "自定义日期")],
        ];
        this.dueSelect = buildPicker("due", dueOptions, "all");
        this.dueSelect.classList.add("thb-dash__duepick");
        this.dueSelect.dataset.role = "due";
        // v0.24：周计划降级为「全部任务」下的显性快捷预设，一键应用 全部任务 + 未完成 + 本周 + 周视图 + 按天
        this.weekPresetEl = el("button", "thb-weekpreset");
        this.weekPresetEl.type = "button";
        this.weekPresetEl.dataset.action = "week-preset";
        this.weekPresetEl.title = t("weekPresetHint", "一键查看本周排期：未完成 · 本周（周一至周日）· 周视图 · 按天");
        this.weekPresetEl.append(
            el("span", "thb-weekpreset__icon", "🗓"),
            el("span", "thb-weekpreset__label", t("weekPreset", "本周排期")),
        );
        this.customRangeEl = el("div", "thb-daterange");
        this.customFromInput = el("input", "b3-text-field thb-daterange__input");
        this.customFromInput.type = "date";
        this.customFromInput.dataset.role = "custom-from";
        this.customFromInput.title = t("dueFilterCustomFrom", "开始日期");
        this.customFromInput.setAttribute("aria-label", t("dueFilterCustomFrom", "开始日期"));
        this.customToInput = el("input", "b3-text-field thb-daterange__input");
        this.customToInput.type = "date";
        this.customToInput.dataset.role = "custom-to";
        this.customToInput.title = t("dueFilterCustomTo", "结束日期");
        this.customToInput.setAttribute("aria-label", t("dueFilterCustomTo", "结束日期"));
        this.customRangeEl.append(this.customFromInput, el("span", "thb-daterange__sep", "–"), this.customToInput);
        this.customRangeEl.hidden = true;
        this.searchInput = el("input", "b3-text-field thb-dash__search");
        this.searchInput.type = "text";
        this.searchInput.dataset.role = "search";
        this.searchInput.placeholder = t("searchPlaceholder", "搜索标题或标签…");
        this.savedFiltersEl = el("div", "thb-saved-filters");
        // 保存筛选并入第二层过滤条末尾，存在时才显示，不再单独占一行
        this.filtersEl.append(this.statusGroup, this.weekPresetEl, this.dueSelect, this.customRangeEl, this.searchInput, this.savedFiltersEl);
        this.container.append(this.filtersEl);

        this.bulkEl = el("div", "thb-bulk");
        this.container.append(this.bulkEl);

        this.listEl = el("div", "thb-dash__list");
        this.container.append(this.listEl);
        this.listEl.addEventListener("dragstart", (event) => this.onTaskDragStart(event), {signal: this.controller.signal});
        this.listEl.addEventListener("dragover", (event) => this.onTaskDragOver(event), {signal: this.controller.signal});
        this.listEl.addEventListener("dragleave", (event) => this.onTaskDragLeave(event), {signal: this.controller.signal});
        this.listEl.addEventListener("drop", (event) => this.onTaskDrop(event), {signal: this.controller.signal});
        this.listEl.addEventListener("dragend", () => this.clearTaskDrag(), {signal: this.controller.signal});

        const hintText = t("newHint", "在文档里输入 /任务 或 /习惯 插入新块，或用右上角「快速新增」直接写入文档，回到面板即可看到汇总。");
        const hint = el("footer", "thb-dash__hint");
        hint.title = hintText;
        const hintIcon = el("span", "thb-dash__hint-icon", "?");
        hintIcon.setAttribute("aria-hidden", "true");
        const hintTextEl = el("span", "thb-dash__hint-text", hintText);
        hint.append(hintIcon, hintTextEl);
        this.container.append(hint);

        const {signal} = this.controller;
        this.container.addEventListener("click", (event) => this.onClick(event), {signal});
        this.container.addEventListener("change", (event) => this.onChange(event), {signal});
        // 点击浮层之外的任意位置时收起视图设置 / 提醒设置浮层
        document.addEventListener("click", (event) => {
            const target = event.target as HTMLElement | null;
            if (this.viewSettingsOpen && !target?.closest(".thb-taskprefs, .thb-sortmenu")) {
                this.viewSettingsOpen = false;
                this.sortMenuOpen = false;
                this.render();
            }
            if (this.reminderSettingsOpen && !target?.closest(".thb-remind")) {
                this.reminderSettingsOpen = false;
                this.renderReminderPanel();
            }
        }, {signal});
        this.tabsEl.addEventListener("click", (event) => {
            const target = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-group]");
            if (!target) {
                return;
            }
            const group = target.dataset.group as TabGroup;
            const def = TAB_GROUPS.find((item) => item.key === group);
            if (!def) {
                return;
            }
            if (TAB_GROUP[this.tab] !== group) {
                this.activateTab(this.lastTabByGroup[group] ?? def.defaultTab);
            }
        }, {signal});
        this.subTabsEl.addEventListener("click", (event) => {
            const target = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-tab]");
            if (!target) {
                return;
            }
            const tab = target.dataset.tab as TabKey;
            if (!TAB_KEYS.includes(tab)) {
                return;
            }
            if (tab !== this.tab) {
                this.activateTab(tab);
            }
        }, {signal});
        this.statusGroup.addEventListener("click", (event) => {
            const target = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-status]");
            if (!target) {
                return;
            }
            this.filters.status = target.dataset.status === "all"
                || target.dataset.status === "done"
                || target.dataset.status === "cancelled"
                ? target.dataset.status as StatusFilter
                : "open";
            this.render();
        }, {signal});
        this.dueSelect.addEventListener("click", (event) => {
            const item = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-pick-value]");
            if (!item) {
                return;
            }
            const value = item.dataset.pickValue ?? "all";
            this.filters.due = isDueFilter(value) ? value : "all";
            if (this.filters.due === "week") {
                // 手动选择「本周」时回到当前自然周
                this.weekOffset = 0;
            } else if (this.filters.due === "custom") {
                const today = todayISO();
                if (!isValidISO(this.filters.customFrom)) {
                    this.filters.customFrom = today;
                }
                if (!isValidISO(this.filters.customTo)) {
                    this.filters.customTo = addDays(today, 6);
                }
                if ((this.filters.customFrom as string) > (this.filters.customTo as string)) {
                    this.filters.customTo = this.filters.customFrom;
                }
            }
            this.render();
        }, {signal});
        // 点击筛选下拉以外的区域时收起菜单
        this.container.addEventListener("click", (event) => {
            const picker = this.dueSelect;
            if (picker?.hasAttribute("open") && !picker.contains(event.target as Node)) {
                picker.removeAttribute("open");
            }
        }, {signal});
        this.customFromInput.addEventListener("change", () => {
            const value = this.customFromInput?.value ?? "";
            if (isValidISO(value)) {
                this.filters.customFrom = value;
            }
            if (isValidISO(this.filters.customFrom) && isValidISO(this.filters.customTo) && (this.filters.customFrom as string) > (this.filters.customTo as string)) {
                this.filters.customTo = this.filters.customFrom;
            }
            this.render();
        }, {signal});
        this.customToInput.addEventListener("change", () => {
            const value = this.customToInput?.value ?? "";
            if (isValidISO(value)) {
                this.filters.customTo = value;
            }
            if (isValidISO(this.filters.customFrom) && isValidISO(this.filters.customTo) && (this.filters.customTo as string) < (this.filters.customFrom as string)) {
                this.filters.customFrom = this.filters.customTo;
            }
            this.render();
        }, {signal});
        this.searchInput.addEventListener("input", () => {
            if (this.searchTimer !== null) {
                window.clearTimeout(this.searchTimer);
            }
            this.searchTimer = window.setTimeout(() => {
                this.searchTimer = null;
                this.filters.query = (this.searchInput?.value ?? "").trim().toLocaleLowerCase();
                this.render();
            }, 120);
        }, {signal});
        this.container.addEventListener("input", (event) => {
            const target = event.target as HTMLElement | null;
            if (target instanceof HTMLInputElement && target.dataset.role === "inbox-capture-input") {
                this.inboxDraft = target.value;
            } else if (target instanceof HTMLInputElement && target.dataset.miscDocSearch === "1") {
                this.miscDocSearch = target.value;
                this.updateMiscDocResults();
            }
        }, {signal});
        this.container.addEventListener("keydown", (event) => {
            if (event.key === "Escape" && !event.isComposing) {
                this.container.querySelectorAll<HTMLDetailsElement>("details.thb-statusmenu[open], details.thb-actionmenu[open], details.thb-rowmore[open], details.thb-pick[open]").forEach((menu) => {
                    menu.open = false;
                });
                return;
            }
            if (event.key !== "Enter" || event.isComposing) {
                return;
            }
            const target = event.target as HTMLInputElement | null;
            if (!(target instanceof HTMLInputElement)) {
                return;
            }
            if (target.dataset.role === "inbox-capture-input") {
                event.preventDefault();
                void this.submitInboxCapture();
            } else if (target.dataset.role === "inbox-tags-input") {
                event.preventDefault();
                this.commitInboxTags(target);
            } else if (target.dataset.role === "project-quick-input") {
                event.preventDefault();
                const projectId = target.dataset.projectId ?? "";
                if (projectId) {
                    void this.submitProjectQuickAdd(projectId, target.value);
                }
            }
        }, {signal});
        this.container.addEventListener("toggle", (event) => {
            const menu = event.target;
            if (!(menu instanceof HTMLDetailsElement) || !menu.open || !menu.classList.contains("thb-vctlmenu")) {
                return;
            }
            this.positionVctlMenu(menu);
        }, true);
        const closeVctlMenus = (): void => {
            this.container.querySelectorAll<HTMLDetailsElement>("details.thb-vctlmenu[open]").forEach((menu) => {
                menu.open = false;
            });
        };
        this.container.addEventListener("scroll", closeVctlMenus, true);
        window.addEventListener("resize", closeVctlMenus, {signal});
        refreshButton.addEventListener("click", () => {
            void this.refresh(true);
        }, {signal});
    }

    /** 构建 / 更新总览头部「桌面提醒」设置浮层（v0.23）。 */
    private renderReminderPanel(): void {
        const host = this.remindWrapEl;
        if (!host) {
            return;
        }
        const t = this.t;
        host.querySelectorAll(".thb-remindpanel").forEach((node) => node.remove());
        if (this.remindGearEl) {
            this.remindGearEl.classList.toggle("is-open", this.reminderSettingsOpen);
            this.remindGearEl.setAttribute("aria-expanded", this.reminderSettingsOpen ? "true" : "false");
        }
        if (!this.reminderSettingsOpen) {
            return;
        }
        const settings = this.deps.getSettings();
        const permission = this.deps.getDesktopPermission?.() ?? "unsupported";
        const panel = el("div", "thb-remindpanel");
        panel.dataset.role = "reminder-panel";

        const head = el("div", "thb-remindpanel__head");
        const titles = el("div", "thb-remindpanel__titles");
        titles.append(
            el("div", "thb-remindpanel__title", t("reminderPanelTitle", "桌面提醒")),
            el("div", "thb-remindpanel__sub", t("reminderPanelSub", "每天一次 · 系统通知")),
        );
        const close = el("button", "thb-remindpanel__close", "×");
        close.type = "button";
        close.dataset.action = "reminder-settings-toggle";
        close.title = t("reminderClose", "关闭");
        close.setAttribute("aria-label", t("reminderClose", "关闭"));
        head.append(titles, close);

        const timeRow = el("label", "thb-remindpanel__row");
        const timeInput = document.createElement("input");
        timeInput.type = "time";
        timeInput.className = "b3-text-field thb-remindpanel__time";
        timeInput.value = settings.reminderTime;
        timeInput.dataset.remindField = "time";
        timeInput.step = "60";
        timeInput.setAttribute("aria-label", t("reminderTimeLabel", "每天提醒时间"));
        timeRow.append(el("span", "thb-remindpanel__label", t("reminderTimeLabel", "每天提醒时间")), timeInput);

        const leadRow = el("label", "thb-remindpanel__row");
        const leadSelect = document.createElement("select");
        leadSelect.className = "b3-select thb-remindpanel__select";
        leadSelect.dataset.remindField = "lead";
        leadSelect.setAttribute("aria-label", t("reminderLeadLabel", "提前提醒"));
        for (const days of [0, 1, 2, 3, 7]) {
            const option = document.createElement("option");
            option.value = String(days);
            option.textContent = days === 0
                ? t("reminderLeadSameDay", "当天")
                : fmt(t("reminderLeadDays", "提前 {n} 天"), {n: days});
            leadSelect.append(option);
        }
        leadSelect.value = String([0, 1, 2, 3, 7].includes(settings.reminderLeadDays) ? settings.reminderLeadDays : 0);
        leadRow.append(el("span", "thb-remindpanel__label", t("reminderLeadLabel", "提前提醒")), leadSelect);

        const permissionCopy = permission === "granted"
            ? t("reminderPermGranted", "系统通知已开启")
            : permission === "denied"
                ? t("reminderPermDenied", "系统通知已被拒绝，请在系统设置中允许")
                : permission === "default"
                    ? t("reminderPermDefault", "尚未开启系统通知")
                    : t("reminderPermUnsupported", "当前环境不支持系统通知，将用思源内提示");
        const status = el("div", `thb-remindpanel__status is-${permission}`);
        status.append(
            el("span", "thb-remindpanel__dot"),
            el("span", "thb-remindpanel__status-text", permissionCopy),
        );
        if (permission === "default") {
            const allow = el("button", "thb-remindpanel__allow", t("reminderPermAllow", "开启系统通知"));
            allow.type = "button";
            allow.dataset.action = "reminder-request-permission";
            status.append(allow);
        }

        const actions = el("div", "thb-remindpanel__actions");
        const test = el("button", "b3-button b3-button--outline thb-remindpanel__test", t("reminderTest", "发送测试通知"));
        test.type = "button";
        test.dataset.action = "reminder-test";
        actions.append(test);

        panel.append(
            head,
            timeRow,
            leadRow,
            status,
            actions,
            el("div", "thb-remindpanel__hint", t(
                "reminderHint",
                "每天到达提醒时间后只提醒一次；提前天数按截止日期计算，已逾期任务和未打卡习惯始终包含。点击系统通知可打开任务与习惯面板。",
            )),
        );
        host.append(panel);
    }

    /* ------------------------------------------------------------------ */
    /* v0.26 统一设置弹窗与专注弹窗                                         */
    /* ------------------------------------------------------------------ */

    /** 公开入口：打开统一设置弹窗，可指定分页（提醒 / 机器人推送 / 番茄钟）。 */
    public openSettingsPage(page: SettingsPage = "reminder"): void {
        this.openSettings(page);
    }

    /** 公开入口：打开专注弹窗（不改变主 Tab，也不影响正在进行的计时）。 */
    public openFocusModal(): void {
        this.settingsOpen = false;
        this.renderSettingsModal();
        this.focusModalOpen = true;
        this.renderFocusModal();
    }

    private openSettings(page?: SettingsPage): void {
        const wasOpen = this.settingsOpen;
        this.settingsOpen = true;
        if (page) {
            this.settingsPage = page;
            this.settingsJumpTarget = page;
        } else if (!wasOpen) {
            this.settingsPage = "reminder";
            this.settingsScrollTop = 0;
            this.settingsJumpTarget = null;
            this.miscDocSearch = "";
            this.miscSelectedDocId = (this.deps.getSettings().quickAddDocId ?? "").trim();
            if (!this.miscDocsLoaded && !this.miscLoadingDocs) {
                this.miscLoadingDocs = true;
                void this.loadMiscDocs();
            }
        }
        this.focusModalOpen = false;
        this.renderFocusModal();
        // v0.29：统一设置单窗口展示「提醒 / 飞书提醒 / 番茄钟 / 杂项」，不再读取或刷新 ICS 订阅状态。
        this.renderSettingsModal();
    }

    private closeSettings(): void {
        if (!this.settingsOpen) {
            return;
        }
        this.settingsOpen = false;
        this.settingsJumpTarget = null;
        this.renderSettingsModal();
    }

    private closeFocusModal(): void {
        if (!this.focusModalOpen) {
            return;
        }
        // 只关闭弹窗，番茄计时仍由 PomodoroController 在后台继续
        this.focusModalOpen = false;
        this.renderFocusModal();
    }

    private renderFocusModal(): void {
        const hadModal = Boolean(this.container.querySelector(".thb-focus-modal"));
        this.container.querySelectorAll(".thb-focus-modal").forEach((node) => node.remove());
        if (!this.focusModalOpen || this.embed) {
            return;
        }
        const modal = buildFocusModal(this.extHost());
        if (hadModal) {
            // 切换专注任务等弹窗内更新：同帧替换并关闭入场动画，避免整窗闪动
            modal.classList.add("thb-focus-modal--instant");
        }
        this.container.append(modal);
    }

    private renderSettingsModal(): void {
        const oldBody = this.container.querySelector<HTMLElement>(".thb-settings-modal .thb-settings__body");
        if (oldBody) {
            this.settingsScrollTop = oldBody.scrollTop;
        }
        this.container.querySelectorAll(".thb-settings-modal").forEach((node) => node.remove());
        if (!this.settingsOpen || this.embed) {
            this.settingsJumpTarget = null;
            return;
        }
        const t = this.t;
        const overlay = el("div", "thb-modal thb-settings thb-settings-modal");
        overlay.dataset.role = "settings-modal";
        const panel = el("div", "thb-settings__panel");
        const head = el("div", "thb-settings__head");
        const titles = el("div", "thb-settings__titles");
        titles.append(
            el("div", "thb-settings__title", `⚙ ${t("settingsTitle", "设置")}`),
            el("div", "thb-settings__sub", t("settingsSubtitle", "统一管理桌面提醒、飞书日程 / 任务、番茄钟与杂项")),
        );
        const close = el("button", "thb-settings__close", "×");
        close.type = "button";
        close.dataset.action = "settings-close";
        close.title = t("settingsClose", "关闭设置");
        close.setAttribute("aria-label", t("settingsClose", "关闭设置"));
        head.append(titles, close);

        // 同一滚动窗口内的分区导航（锚点定位，不切换页面，三块设置始终同时保留）
        const nav = el("nav", "thb-settings__jump");
        nav.setAttribute("aria-label", t("settingsNavLabel", "设置分区"));
        const pages: [SettingsPage, string][] = [
            ["reminder", `🔔 ${t("settingsTabReminder", "提醒")}`],
            ["feishu", `📅 ${t("settingsTabFeishu", "飞书提醒")}`],
            ["pomodoro", `🍅 ${t("settingsTabPomodoro", "番茄钟")}`],
            ["misc", `🧩 ${t("settingsTabMisc", "杂项")}`],
        ];
        for (const [key, label] of pages) {
            const link = el("button", `thb-settings__jump-link${this.settingsPage === key ? " is-active" : ""}`, label);
            link.type = "button";
            link.dataset.action = "settings-jump";
            link.dataset.page = key;
            nav.append(link);
        }

        const body = el("div", "thb-settings__body");
        const sections = el("div", "thb-settings__sections");
        const addSection = (key: SettingsPage, content: HTMLElement): void => {
            const section = el("section", "thb-settings-section");
            section.dataset.settingsSection = key;
            section.append(content);
            sections.append(section);
        };
        // v0.26.1：三块设置在同一窗口内连续展示，不再按分页替换内容
        addSection("reminder", this.buildReminderSettingsPage());
        addSection("feishu", this.buildFeishuSettingsPage());
        addSection("pomodoro", buildPomodoroSettings(this.extHost()));
        addSection("misc", this.buildMiscSettingsPage());
        const tailSpacer = el("div", "thb-settings__tail-spacer");
        tailSpacer.setAttribute("aria-hidden", "true");
        body.append(sections, tailSpacer);
        body.addEventListener("scroll", () => {
            this.settingsScrollTop = body.scrollTop;
            if (this.settingsJumpHoldPage && performance.now() < this.settingsJumpHoldUntil) {
                this.setSettingsActive(body, this.settingsJumpHoldPage);
                return;
            }
            this.settingsJumpHoldPage = null;
            this.syncSettingsJumpActive(body);
        });
        // 固定底栏：保存设置始终可见，不随设置内容滚动（v0.29 不再上传 ICS）
        const foot = el("div", "thb-settings__foot");
        const footCopy = el("div", "thb-settings__foot-copy");
        footCopy.append(
            el("div", "thb-settings__foot-title", `⚙ ${t("settingsSaveFooterTitle", "设置")}`),
            el("div", "thb-settings__foot-hint", t("settingsSaveFooterHint", "保存飞书提醒配置；桌面提醒、杂项与番茄钟会自动保存")),
        );
        const footSave = el("button", "thb-btn thb-btn--primary thb-settings__foot-save", `💾 ${t("settingsSave", "保存设置")}`);
        footSave.type = "button";
        footSave.dataset.action = "settings-save";
        foot.append(footCopy, footSave);
        panel.append(head, nav, body, foot);
        overlay.append(panel);
        this.container.append(overlay);
        this.updateMiscDocResults();
        this.sizeSettingsTailSpacer(body, sections, tailSpacer);

        const jump = this.settingsJumpTarget;
        if (jump) {
            body.scrollTop = this.settingsScrollTarget(body, jump);
            this.holdSettingsActive(body, jump);
            this.settingsJumpTarget = null;
        } else {
            body.scrollTop = this.settingsScrollTop;
            this.syncSettingsJumpActive(body);
        }
    }

    /** 给底部留出可滚动空间，保证「番茄钟」等靠后的分区也能对齐到顶部，而不是被强行滚到底部。 */
    private sizeSettingsTailSpacer(body: HTMLElement, sections: HTMLElement, spacer: HTMLElement): void {
        const pomSection = sections.querySelector<HTMLElement>('[data-settings-section="pomodoro"]');
        if (!pomSection) {
            spacer.style.height = "0px";
            return;
        }
        const sectionsTop = sections.getBoundingClientRect().top;
        const pomTop = pomSection.getBoundingClientRect().top - sectionsTop;
        const tailAfterPomodoro = sections.offsetHeight - pomTop;
        const needed = Math.max(0, Math.ceil(body.clientHeight - tailAfterPomodoro + 8));
        spacer.style.height = `${needed}px`;
    }

    /** 计算点击分区导航后应该滚动到的位置：杂项直接贴到底部，避免底部出现大片空白。 */
    private settingsScrollTarget(body: HTMLElement, page: SettingsPage): number {
        if (page === "misc") {
            const spacer = body.querySelector<HTMLElement>(".thb-settings__tail-spacer");
            const spacerHeight = spacer?.offsetHeight ?? 0;
            return Math.max(0, body.scrollHeight - spacerHeight - body.clientHeight);
        }
        return this.settingsSectionTop(body, page);
    }

    /** 切换分区高亮并短暂保持，避免点击「番茄钟」时被底部滚动检测误判成「杂项」。 */
    private setSettingsActive(body: HTMLElement, page: SettingsPage): void {
        this.settingsPage = page;
        body.closest(".thb-settings__panel")?.querySelectorAll<HTMLElement>(".thb-settings__jump-link").forEach((link) => {
            link.classList.toggle("is-active", link.dataset.page === page);
        });
    }

    private holdSettingsActive(body: HTMLElement, page: SettingsPage): void {
        this.settingsJumpHoldPage = page;
        this.settingsJumpHoldUntil = performance.now() + 400;
        this.setSettingsActive(body, page);
    }

    /** 计算某个设置分区在统一滚动窗口内的纵向位置。 */
    private settingsSectionTop(body: HTMLElement, page: SettingsPage): number {
        const section = body.querySelector<HTMLElement>(`[data-settings-section="${page}"]`);
        if (!section) {
            return 0;
        }
        const offset = section.getBoundingClientRect().top - body.getBoundingClientRect().top;
        return Math.max(0, body.scrollTop + offset - 6);
    }

    /** 根据当前滚动位置同步分区导航高亮，不重建窗口内容。 */
    private syncSettingsJumpActive(body: HTMLElement): void {
        const sections = Array.from(body.querySelectorAll<HTMLElement>("[data-settings-section]"));
        if (!sections.length) {
            return;
        }
        const bodyTop = body.getBoundingClientRect().top;
        const marker = bodyTop + 72;
        let active = sections[0].dataset.settingsSection ?? "reminder";
        const spacerHeight = body.querySelector<HTMLElement>(".thb-settings__tail-spacer")?.offsetHeight ?? 0;
        const contentScrollHeight = body.scrollHeight - spacerHeight;
        const atBottom = body.scrollTop + body.clientHeight >= contentScrollHeight - 6;
        if (atBottom && sections.length > 1) {
            active = sections[sections.length - 1].dataset.settingsSection ?? active;
        } else {
            for (const section of sections) {
                if (section.getBoundingClientRect().top <= marker) {
                    active = section.dataset.settingsSection ?? active;
                }
            }
        }
        this.settingsPage = active as SettingsPage;
        body.closest(".thb-settings__panel")?.querySelectorAll<HTMLElement>(".thb-settings__jump-link").forEach((link) => {
            link.classList.toggle("is-active", link.dataset.page === active);
        });
    }

    /** 设置弹窗 · 桌面提醒分页：原头部提醒开关与提醒设置浮层完整迁入。 */
    private buildReminderSettingsPage(): HTMLElement {
        const t = this.t;
        const settings = this.deps.getSettings();
        const permission = this.deps.getDesktopPermission?.() ?? "unsupported";
        const page = el("div", "thb-settings-page thb-settings-reminder");
        const card = el("section", "thb-settings-card");
        const head = el("div", "thb-settings-card__head");
        head.append(
            el("div", "thb-settings-card__title", `🔔 ${t("reminderPanelTitle", "桌面提醒")}`),
            el("div", "thb-settings-card__desc", t("reminderPanelSub", "每天一次 · 系统通知")),
        );
        card.append(head);

        const toggleRow = el("label", "thb-settings-switch");
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.dataset.remindField = "enabled";
        checkbox.checked = settings.reminderEnabled;
        const toggleCopy = el("span", "thb-settings-switch__copy");
        const toggleHint = el("span", "thb-settings-switch__desc", fmt(
            t("reminderToggleHint", "每天 {time} 通过系统桌面通知提醒到期任务和未打卡习惯"),
            {time: settings.reminderTime},
        ));
        toggleHint.dataset.remindToggleHint = "1";
        toggleCopy.append(
            el("span", "thb-settings-switch__label", t("reminderToggle", "桌面提醒")),
            toggleHint,
        );
        toggleRow.append(checkbox, toggleCopy);
        card.append(toggleRow);

        const rows = el("div", "thb-settings-rows");
        const timeRow = el("label", "thb-settings-row");
        const timeInput = document.createElement("input");
        timeInput.type = "time";
        timeInput.className = "b3-text-field thb-input thb-settings-row__control";
        timeInput.value = settings.reminderTime;
        timeInput.dataset.remindField = "time";
        timeInput.step = "60";
        timeRow.append(el("span", "thb-settings-row__label", t("reminderTimeLabel", "每天提醒时间")), timeInput);

        const leadRow = el("label", "thb-settings-row");
        const leadSelect = document.createElement("select");
        leadSelect.className = "b3-select thb-select thb-settings-row__control";
        leadSelect.dataset.remindField = "lead";
        for (const days of [0, 1, 2, 3, 7]) {
            const option = document.createElement("option");
            option.value = String(days);
            option.textContent = days === 0
                ? t("reminderLeadSameDay", "当天")
                : fmt(t("reminderLeadDays", "提前 {n} 天"), {n: days});
            leadSelect.append(option);
        }
        leadSelect.value = String([0, 1, 2, 3, 7].includes(settings.reminderLeadDays) ? settings.reminderLeadDays : 0);
        leadRow.append(el("span", "thb-settings-row__label", t("reminderLeadLabel", "提前提醒")), leadSelect);
        rows.append(timeRow, leadRow);
        card.append(rows);

        const permissionCopy = permission === "granted"
            ? t("reminderPermGranted", "系统通知已开启")
            : permission === "denied"
                ? t("reminderPermDenied", "系统通知已被拒绝，请在系统设置中允许")
                : permission === "default"
                    ? t("reminderPermDefault", "尚未开启系统通知")
                    : t("reminderPermUnsupported", "当前环境不支持系统通知，将用思源内提示");
        const status = el("div", `thb-settings-status is-${permission}`);
        status.append(el("span", "thb-settings-status__dot"), el("span", "", permissionCopy));
        if (permission === "default") {
            const allow = el("button", "thb-settings-status__allow", t("reminderPermAllow", "开启系统通知"));
            allow.type = "button";
            allow.dataset.action = "reminder-request-permission";
            status.append(allow);
        }
        card.append(status);

        const actions = el("div", "thb-settings-card__actions");
        const test = el("button", "thb-btn thb-btn--soft", t("reminderTest", "发送测试通知"));
        test.type = "button";
        test.dataset.action = "reminder-test";
        actions.append(test);
        card.append(actions);
        card.append(el("div", "thb-settings-hint", t(
            "reminderHint",
            "每天到达提醒时间后只提醒一次；提前天数按截止日期计算，已逾期任务和未打卡习惯始终包含。点击系统通知可打开任务与习惯面板。",
        )));
        page.append(card);
        return page;
    }

    /** v0.33 设置弹窗 · 杂项：快速新增默认只存插件数据，可改为写入收件箱 / 每日日记 / 指定文档。 */
    private buildMiscSettingsPage(): HTMLElement {
        const t = this.t;
        const settings = this.deps.getSettings();
        const noDoc = settings.quickAddWriteToDocument !== true;
        const page = el("div", "thb-settings-page thb-settings-misc");
        const card = el("section", "thb-settings-card");
        const head = el("div", "thb-settings-card__head");
        head.append(
            el("div", "thb-settings-card__title", `🧩 ${t("settingsMiscTitle", "杂项")}`),
            el("div", "thb-settings-card__desc", t("settingsMiscDesc", "快速新增的默认写入行为")),
        );
        card.append(head);

        const toggleRow = el("label", "thb-settings-switch");
        const noDocBox = document.createElement("input");
        noDocBox.type = "checkbox";
        noDocBox.dataset.miscField = "noDoc";
        noDocBox.checked = noDoc;
        const toggleCopy = el("span", "thb-settings-switch__copy");
        toggleCopy.append(
            el("span", "thb-settings-switch__label", t("quickAddNoWriteDoc", "不写入文档，仅保存在插件数据")),
            el("span", "thb-settings-switch__desc", t("settingsMiscNoDocHint", "默认开启：快速新增的任务和习惯只保存在插件数据中，不会改动任何文档。")),
        );
        toggleRow.append(noDocBox, toggleCopy);
        card.append(toggleRow);

        const target = el("div", `thb-qa-target thb-settings-misc__target${noDoc ? " is-disabled" : ""}`);
        target.dataset.miscTarget = "1";
        target.append(el("span", "thb-form-row__label", t("quickAddTargetDoc", "添加到文档")));
        const seg = el("div", "thb-seg thb-seg--editor thb-qa-target__seg");
        const modes: Array<[QuickAddDocMode, string]> = [
            ["inbox", t("quickAddTargetInbox", "收件箱")],
            ["daily", t("quickAddTargetDaily", "每日日记")],
            ["doc", t("quickAddTargetPickedDoc", "指定文档")],
        ];
        for (const [mode, label] of modes) {
            const button = el("button", `thb-seg__btn${settings.quickAddDocMode === mode ? " is-active" : ""}`, label);
            button.type = "button";
            button.dataset.action = "misc-target";
            button.dataset.mode = mode;
            button.disabled = noDoc;
            seg.append(button);
        }
        target.append(seg);

        const inboxPanel = el("div", "thb-form-hint", t("quickAddInboxHint", "自动写入「任务与习惯收件箱」，文档不存在时会自动创建。"));
        inboxPanel.dataset.miscTargetPanel = "inbox";
        inboxPanel.hidden = settings.quickAddDocMode !== "inbox";
        const dailyPanel = el("div", "thb-form-hint", t("quickAddDailyHint", "写入当前日记笔记本的今日日记，没有时会自动创建。"));
        dailyPanel.dataset.miscTargetPanel = "daily";
        dailyPanel.hidden = settings.quickAddDocMode !== "daily";

        const docPanel = el("div", "thb-qa-doc");
        docPanel.dataset.miscTargetPanel = "doc";
        docPanel.hidden = settings.quickAddDocMode !== "doc";
        const docSearch = document.createElement("input");
        docSearch.type = "search";
        docSearch.className = "b3-text-field thb-input thb-qa-doc__search";
        docSearch.dataset.miscDocSearch = "1";
        docSearch.placeholder = t("quickAddDocSearchPlaceholder", "搜索文档标题或路径…");
        docSearch.value = this.miscDocSearch;
        docSearch.disabled = noDoc || this.miscLoadingDocs;
        const docStatus = el("div", "thb-form-hint thb-qa-doc__status");
        docStatus.dataset.miscDocStatus = "1";
        docStatus.textContent = this.miscLoadingDocs
            ? t("loading", "正在加载…")
            : t("quickAddDocSearchHint", "输入关键词搜索文档");
        const docResults = el("div", "thb-qa-doc__results");
        docResults.dataset.miscDocResults = "1";
        docResults.hidden = true;
        docPanel.append(docSearch, docStatus, docResults);
        target.append(inboxPanel, dailyPanel, docPanel);
        card.append(target);
        card.append(el("div", "thb-settings-hint", t("settingsMiscHint", "杂项配置会自动保存；关闭“不写入文档”后，快速新增会按所选位置写入文档。")));
        page.append(card);
        return page;
    }

    /** v0.30 设置弹窗 · 飞书提醒：App 凭证、OAuth 授权、提醒时间与同步范围。 */
    private buildFeishuSettingsPage(): HTMLElement {
        const t = this.t;
        const feishu = this.deps.getSettings().feishu;
        const status = this.deps.getFeishuStatus?.() ?? {
            enabled: feishu.enabled,
            authorized: Boolean(feishu.appId && feishu.appSecret),
            syncing: false,
            lastSyncAt: 0,
            lastError: "",
            taskCount: 0,
            eventCount: 0,
        };
        const page = el("div", "thb-settings-page thb-settings-feishu");
        const card = el("section", "thb-settings-card");
        const head = el("div", "thb-settings-card__head");
        head.append(
            el("div", "thb-settings-card__title", `📅 ${t("feishuCardTitle", "飞书日程 / 任务")}`),
            el("div", "thb-settings-card__desc", t("feishuCardDesc", "任务写入飞书任务，习惯写入飞书日程（每日重复）；由飞书到点提醒，不依赖电脑开机")),
        );
        card.append(head);

        const summary = el("div", `thb-settings-status thb-feishu-summary${status.authorized ? " is-configured" : ""}`);
        let summaryText = status.authorized
            ? fmt(t("feishuStatusReady", "已配置 · 已同步 {tasks} 个任务 / {events} 个日程"), {
                tasks: status.taskCount,
                events: status.eventCount,
            })
            : t("feishuStatusMissing", "尚未配置 · 填写应用凭证后自动开始同步");
        if (status.authorized && status.lastSyncAt > 0) {
            const date = new Date(status.lastSyncAt);
            const time = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
            summaryText += ` · ${fmt(t("feishuLastSync", "最近同步 {time}"), {time})}`;
        }
        if (status.syncing) {
            summaryText += ` · ${t("feishuSyncing", "同步中…")}`;
        }
        summary.append(el("span", "thb-settings-status__dot"), el("span", "", summaryText));
        if (status.lastError) {
            summary.title = status.lastError;
        }
        card.append(summary);

        const toggleRow = el("label", "thb-settings-switch");
        const enabledBox = document.createElement("input");
        enabledBox.type = "checkbox";
        enabledBox.dataset.feishuField = "enabled";
        enabledBox.checked = feishu.enabled;
        const toggleCopy = el("span", "thb-settings-switch__copy");
        toggleCopy.append(
            el("span", "thb-settings-switch__label", t("feishuEnabledLabel", "启用飞书提醒")),
            el("span", "thb-settings-switch__desc", t("feishuEnabledDesc", "自动把未完成任务同步为飞书任务、活跃习惯同步为每日飞书日程；关闭后会清理本插件创建的飞书条目")),
        );
        toggleRow.append(enabledBox, toggleCopy);
        card.append(toggleRow);

        const rows = el("div", "thb-settings-rows thb-feishu-rows");
        const addInputRow = (field: keyof FeishuSettings, label: string, options: {
            type?: string;
            placeholder?: string;
            hint?: string;
            value?: string;
            min?: string;
            max?: string;
            step?: string;
            autocomplete?: string;
        } = {}): void => {
            const row = el("label", "thb-settings-row thb-feishu-row--wide");
            const input = document.createElement("input");
            input.type = options.type ?? "text";
            input.className = "b3-text-field thb-input thb-settings-row__control";
            input.dataset.feishuField = String(field);
            input.placeholder = options.placeholder ?? "";
            input.value = options.value ?? String(feishu[field] ?? "");
            input.spellcheck = false;
            input.autocomplete = (options.autocomplete ?? "off") as AutoFill;
            if (options.min !== undefined) input.min = options.min;
            if (options.max !== undefined) input.max = options.max;
            if (options.step !== undefined) input.step = options.step;
            row.append(el("span", "thb-settings-row__label", label), input);
            if (options.hint) {
                row.append(el("span", "thb-settings-row__hint", options.hint));
            }
            rows.append(row);
        };

        addInputRow("appId", `${t("feishuAppIdLabel", "App ID")} *`, {
            placeholder: t("feishuAppIdPlaceholder", "cli_xxxxxxxxxxxxxxxx"),
            hint: t("feishuAppIdHint", "飞书开放平台 → 应用 → 凭证与基础信息"),
        });
        addInputRow("appSecret", `${t("feishuAppSecretLabel", "App Secret")} *`, {
            type: "password",
            placeholder: t("feishuAppSecretPlaceholder", "应用凭证 App Secret"),
            hint: t("feishuAppSecretHint", "仅保存在本机插件设置中，不会上传到第三方"),
            autocomplete: "new-password",
        });
        addInputRow("reminderTime", t("feishuTimeLabel", "每天提醒时间"), {
            type: "time",
            step: "60",
            hint: t("feishuTimeHint", "任务单独设置了提醒时间时优先使用该时间；未设置的任务以当天该时刻为截止时间，习惯以该时刻开始每日日程"),
        });
        addInputRow("leadMinutes", t("feishuLeadLabel", "提前提醒分钟数"), {
            type: "number",
            min: "0",
            max: "1440",
            step: "1",
            hint: t("feishuLeadHint", "提前多少分钟由飞书提醒；0 表示准点提醒"),
        });
        card.append(rows);

        const switchGrid = el("div", "thb-bot-switches thb-feishu-switches");
        const addSwitch = (field: keyof FeishuSettings, label: string, desc: string, checked: boolean): void => {
            const wrap = el("label", "thb-settings-switch thb-bot-switch");
            const box = document.createElement("input");
            box.type = "checkbox";
            box.dataset.feishuField = String(field);
            box.checked = checked;
            const copy = el("span", "thb-settings-switch__copy");
            copy.append(el("span", "thb-settings-switch__label", label), el("span", "thb-settings-switch__desc", desc));
            wrap.append(box, copy);
            switchGrid.append(wrap);
        };
        addSwitch("includeTasks", t("feishuIncludeTasks", "任务截止提醒"), t("feishuIncludeTasksDesc", "今天及未来到期的待办任务 → 飞书任务"), feishu.includeTasks);
        addSwitch("includeOverdue", t("feishuIncludeOverdue", "逾期任务提醒"), t("feishuIncludeOverdueDesc", "已过期仍未完成的任务 → 飞书任务"), feishu.includeOverdue);
        addSwitch("includeHabits", t("feishuIncludeHabits", "习惯打卡提醒"), t("feishuIncludeHabitsDesc", "活跃习惯 → 飞书日程，每天重复提醒"), feishu.includeHabits);
        card.append(switchGrid);

        const authBlock = el("div", "thb-feishu-auth");
        const authTitle = el("div", "thb-feishu-auth__title", `🔐 ${t("feishuAppIdentityTitle", "应用身份自动同步")}`);
        const authHint = el("div", "thb-settings-hint", t(
            "feishuAppIdentityHint",
            "本插件使用飞书自建应用的「应用身份」自动同步，无需扫码或粘贴授权码。保存 App ID / App Secret 后，会自动获取应用令牌、找到你的飞书账号，并把任务和习惯同步过去；接收人首次会收到日程邀请，接受后即可在飞书日历中查看。",
        ));
        authBlock.append(authTitle, authHint);
        card.append(authBlock);

        const actions = el("div", "thb-settings-card__actions");
        const syncNow = el("button", "thb-btn thb-btn--soft", `🔄 ${t("feishuSyncNow", "立即同步")}`);
        syncNow.type = "button";
        syncNow.dataset.action = "feishu-sync-now";
        const clearAll = el("button", "thb-btn thb-btn--soft", `🧹 ${t("feishuClear", "清理飞书提醒")}`);
        clearAll.type = "button";
        clearAll.dataset.action = "feishu-clear";
        const syncStatus = el("span", "thb-bot-test-status");
        syncStatus.dataset.role = "feishu-sync-status";
        actions.append(syncNow, clearAll, syncStatus);
        card.append(actions);

        const fold = el("details", "thb-settings-fold thb-bot-guide");
        const summaryEl = document.createElement("summary");
        summaryEl.textContent = t("feishuGuideFold", "飞书应用怎么创建？权限与同步说明");
        const guide = el("div", "thb-settings-hint thb-bot-guide__body thb-feishu-guide");
        guide.textContent = t(
            "feishuGuideText",
            "1. 打开飞书开放平台（open.feishu.cn/app）创建企业自建应用；2. 在「权限管理 → 应用身份权限」开通 task:task:write、calendar:calendar、calendar:calendar:readonly、contact:contact.base:readonly；3. 在应用能力中启用机器人，并把应用发布到最新版本；4. 在「可用范围」中至少包含你自己；5. 回到这里填写 App ID / App Secret 并保存。同步后：待办任务进入飞书「任务」，到期前按提前分钟数提醒；习惯进入飞书「日程」并按每天重复提醒，首次需在飞书接受一次日历邀请；之后即使思源或电脑关闭，飞书仍会按时提醒。手机上只需打开飞书通知权限。",
        );
        fold.append(summaryEl, guide);
        card.append(fold);

        page.append(card);
        return page;
    }

    /** 文档内嵌的任务视图块：只保留标题、状态筛选、六视图切换条和共享视图主体。 */
    private mountEmbedded(): void {
        const t = this.t;
        this.container.replaceChildren();
        this.container.classList.add("thb-dash", "thb-embed");

        const {signal} = this.controller;
        const head = el("header", "thb-embed__head");
        const heading = el("div", "thb-embed__heading");
        const icon = el("span", "thb-embed__icon");
        icon.innerHTML = TASK_VIEW_ICONS[this.taskView];
        icon.setAttribute("aria-hidden", "true");
        heading.append(icon, el("span", "thb-embed__title", t("taskViewBlockTitle", "任务视图")));

        this.statusGroup = el("div", "thb-dash__seg thb-embed__seg");
        for (const status of ["open", "all", "done", "cancelled"] as StatusFilter[]) {
            const button = el("button", "thb-dash__seg-btn");
            button.type = "button";
            button.dataset.role = "status";
            button.dataset.status = status;
            button.textContent = status === "open"
                ? t("filterOpen", "未完成")
                : status === "all"
                    ? t("filterAll", "全部")
                    : status === "done"
                        ? t("filterDone", "已完成")
                        : t("filterCancelled", "已取消");
            this.statusGroup.append(button);
        }

        const actions = el("div", "thb-embed__actions");
        const refreshButton = el("button", "thb-embed__iconbtn");
        refreshButton.type = "button";
        refreshButton.dataset.role = "refresh";
        refreshButton.title = t("refresh", "刷新");
        refreshButton.setAttribute("aria-label", t("refresh", "刷新"));
        refreshButton.append(iconSpan(ICON_REFRESH));
        const quickAddButton = el("button", "thb-dash__quick-add thb-embed__quick-add");
        quickAddButton.type = "button";
        quickAddButton.dataset.action = "quick-open";
        quickAddButton.dataset.kind = "task";
        quickAddButton.append(document.createTextNode(`＋ ${t("quickAddTitle", "快速新增")}`));
        actions.append(refreshButton, quickAddButton);
        head.append(heading, this.statusGroup, actions);
        this.container.append(head);

        this.viewBarEl = el("div", "thb-viewbar thb-embed__viewbar");
        this.container.append(this.viewBarEl);

        this.listEl = el("div", "thb-dash__list thb-embed__body");
        this.container.append(this.listEl);
        this.listEl.addEventListener("dragstart", (event) => this.onTaskDragStart(event), {signal});
        this.listEl.addEventListener("dragover", (event) => this.onTaskDragOver(event), {signal});
        this.listEl.addEventListener("dragleave", (event) => this.onTaskDragLeave(event), {signal});
        this.listEl.addEventListener("drop", (event) => this.onTaskDrop(event), {signal});
        this.listEl.addEventListener("dragend", () => this.clearTaskDrag(), {signal});

        this.container.addEventListener("click", (event) => this.onClick(event), {signal});
        this.container.addEventListener("change", (event) => this.onChange(event), {signal});
        document.addEventListener("click", (event) => {
            if (!this.viewSettingsOpen) {
                return;
            }
            const target = event.target as HTMLElement | null;
            if (target?.closest(".thb-taskprefs, .thb-sortmenu")) {
                return;
            }
            this.viewSettingsOpen = false;
            this.sortMenuOpen = false;
            this.render();
        }, {signal});
        this.statusGroup.addEventListener("click", (event) => {
            const target = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-status]");
            if (!target) {
                return;
            }
            this.filters.status = target.dataset.status === "all"
                || target.dataset.status === "done"
                || target.dataset.status === "cancelled"
                ? target.dataset.status as StatusFilter
                : "open";
            this.render();
        }, {signal});
        refreshButton.addEventListener("click", () => {
            void this.refresh(true);
        }, {signal});
    }

    private onClick(event: MouseEvent): void {
        const origin = event.target as HTMLElement | null;
        if (!origin) {
            return;
        }
        if (origin.classList.contains("thb-modal")) {
            if (origin.classList.contains("thb-delete-confirm")) {
                this.closeDeleteConfirm();
            } else if (origin.classList.contains("thb-bulk-delete-confirm")) {
                this.closeBulkDeleteConfirm();
            } else if (origin.classList.contains("thb-settings")) {
                this.closeSettings();
            } else if (origin.classList.contains("thb-focus-modal")) {
                this.closeFocusModal();
            } else if (origin.classList.contains("thb-quickadd")) {
                this.closeQuickAdd();
            }
            return;
        }
        this.container.querySelectorAll<HTMLDetailsElement>(".thb-rowmore[open], .thb-statusmenu[open], .thb-actionmenu[open], .thb-pick[open]").forEach((menu) => {
            if (!menu.contains(origin)) {
                menu.open = false;
            }
        });
        if (this.bulkMenu && !origin.closest(".thb-bulk__menu-wrap")) {
            this.bulkMenu = null;
            this.renderBulk();
        }
        const target = origin.closest<HTMLElement>("[data-action]");
        if (!target || !this.container.contains(target)) {
            return;
        }
        const action = target.dataset.action ?? "";
        const id = target.dataset.id ?? "";
        const row = id ? this.rows.find((item) => item.id === id) : undefined;
        const today = todayISO();
        switch (action) {
            case "settings-open":
                this.openSettings();
                return;
            case "settings-close":
                this.closeSettings();
                return;
            case "settings-jump": {
                const page = target.dataset.page;
                if (page === "reminder" || page === "feishu" || page === "pomodoro" || page === "misc") {
                    const body = this.container.querySelector<HTMLElement>(".thb-settings-modal .thb-settings__body");
                    if (!body) {
                        return;
                    }
                    this.setSettingsActive(body, page);
                    body.scrollTop = this.settingsScrollTarget(body, page);
                    this.holdSettingsActive(body, page);
                }
                return;
            }
            case "focus-open":
                this.openFocusModal();
                return;
            case "focus-close":
                this.closeFocusModal();
                return;
            case "view-mode": {
                const mode = target.dataset.view;
                if (isTaskViewMode(mode) && this.enabledTaskViews().includes(mode)) {
                    this.viewManageOpen = false;
                    this.sortMenuOpen = false;
                    this.viewSettingsOpen = false;
                    this.setTaskView(mode);
                }
                return;
            }
            case "week-preset":
                void this.applyWeekPreset();
                return;
            case "week-habits-toggle": {
                const date = target.dataset.date ?? "";
                if (date) {
                    if (this.weekExpandedHabits.has(date)) {
                        this.weekExpandedHabits.delete(date);
                    } else {
                        this.weekExpandedHabits.add(date);
                    }
                    this.render();
                }
                return;
            }
            case "week-habits-global":
                this.weekShowHabits = !this.weekShowHabits;
                try {
                    window.localStorage.setItem(WEEK_SHOW_HABITS_STORAGE_KEY, this.weekShowHabits ? "1" : "0");
                } catch {
                    // 本地存储不可用时只在本次会话生效
                }
                this.render();
                return;
            case "week-done-toggle": {
                const date = target.dataset.date ?? "";
                if (date) {
                    if (this.weekExpandedDone.has(date)) {
                        this.weekExpandedDone.delete(date);
                    } else {
                        this.weekExpandedDone.add(date);
                    }
                    this.render();
                }
                return;
            }
            case "task-group": {
                const mode = target.dataset.groupMode;
                const current = this.deps.getSettings().taskGroupMode;
                if (isTaskGroupMode(mode) && mode !== current) {
                    this.sortMenuOpen = false;
                    this.viewSettingsOpen = false;
                    if (mode === "day") {
                        // 选择「按天」即进入周视图（按天分组的唯一承载视图）
                        this.taskView = "week";
                        this.weekOffset = 0;
                        if (this.embed) {
                            this.embed.onChangeView?.("week");
                        } else {
                            this.persistTaskView("week");
                        }
                    } else if (this.taskView === "week") {
                        // 从周视图手动改分组：切回能承载该分组的常规视图，不强制覆盖用户选择
                        this.taskView = mode === "project" ? "kanban" : "list";
                        if (this.embed) {
                            this.embed.onChangeView?.(this.taskView);
                        } else {
                            this.persistTaskView(this.taskView);
                        }
                    }
                    void this.applyTaskViewPrefs({taskGroupMode: mode});
                }
                return;
            }
            case "reminder-settings-toggle":
                this.reminderSettingsOpen = !this.reminderSettingsOpen;
                if (this.reminderSettingsOpen) {
                    this.viewSettingsOpen = false;
                    this.sortMenuOpen = false;
                    this.viewManageOpen = false;
                    this.render();
                }
                this.renderReminderPanel();
                return;
            case "reminder-test":
                void this.deps.testDesktopNotification?.();
                return;
            case "reminder-request-permission":
                void (async () => {
                    const permission = await this.deps.requestDesktopPermission?.();
                    this.renderSettingsModal();
                    const tt = this.t;
                    if (permission === "granted") {
                        showMessage(tt("reminderPermissionGranted", "系统通知已开启"), 3000, "info");
                    } else if (permission === "denied") {
                        showMessage(tt("reminderPermissionDenied", "系统通知被拒绝，请在系统或浏览器设置中允许"), 4000, "error");
                    }
                })();
                return;
            case "view-settings-toggle":
                this.viewSettingsOpen = !this.viewSettingsOpen;
                if (this.viewSettingsOpen) {
                    this.viewManageOpen = false;
                    this.sortMenuOpen = false;
                } else {
                    this.sortMenuOpen = false;
                }
                if (this.viewSettingsOpen && this.reminderSettingsOpen) {
                    this.reminderSettingsOpen = false;
                    this.renderReminderPanel();
                }
                this.render();
                return;
            case "stat-jump": {
                const kind = target.dataset.kind;
                if (kind === "pending" || kind === "overdue") {
                    this.filters.status = "open";
                    this.filters.due = kind === "overdue" ? "overdue" : "all";
                    this.filters.query = "";
                    if (this.searchInput) {
                        this.searchInput.value = "";
                    }
                    if (this.tab !== "task") {
                        this.activateTab("task");
                    } else {
                        this.render();
                    }
                } else if (kind === "habits") {
                    if (this.tab !== "habit") {
                        this.activateTab("habit");
                    } else {
                        this.render();
                    }
                } else if (kind === "streak") {
                    if (this.tab !== "insights") {
                        this.activateTab("insights");
                    } else {
                        this.render();
                    }
                }
                return;
            }
            case "task-density": {
                const density = target.dataset.density;
                const current = normalizeTaskDensity(this.deps.getSettings().taskDensity);
                if (isTaskDensity(density) && density !== current) {
                    this.viewSettingsOpen = false;
                    void this.applyTaskViewPrefs({taskDensity: density});
                }
                return;
            }
            case "task-sort-toggle":
                this.sortMenuOpen = !this.sortMenuOpen;
                if (this.sortMenuOpen) {
                    this.viewManageOpen = false;
                    this.viewSettingsOpen = true;
                    if (this.reminderSettingsOpen) {
                        this.reminderSettingsOpen = false;
                        this.renderReminderPanel();
                    }
                }
                this.render();
                return;
            case "task-sort-smart":
                this.sortMenuOpen = false;
                this.viewSettingsOpen = false;
                void this.applyTaskViewPrefs({taskSorts: []});
                return;
            case "task-sort-key": {
                const key = target.dataset.sortKey;
                if (isTaskSortCriterionKey(key)) {
                    const next = toggleTaskSortCriterion(this.deps.getSettings().taskSorts, key);
                    // 多选时保持菜单展开，方便连续勾选 / 调整顺序
                    void this.applyTaskViewPrefs({taskSorts: next});
                }
                return;
            }
            case "task-sort-criterion-dir": {
                const key = target.dataset.sortKey;
                if (isTaskSortCriterionKey(key)) {
                    const next = toggleTaskSortCriterionDir(this.deps.getSettings().taskSorts, key);
                    void this.applyTaskViewPrefs({taskSorts: next});
                }
                return;
            }
            case "task-sort-move": {
                const key = target.dataset.sortKey;
                const delta = Number(target.dataset.delta);
                if (isTaskSortCriterionKey(key) && (delta === -1 || delta === 1)) {
                    const next = moveTaskSortCriterion(this.deps.getSettings().taskSorts, key, delta);
                    void this.applyTaskViewPrefs({taskSorts: next});
                }
                return;
            }
            case "task-sort-remove": {
                const key = target.dataset.sortKey;
                if (isTaskSortCriterionKey(key)) {
                    const next = this.deps.getSettings().taskSorts.filter((criterion) => criterion.key !== key);
                    void this.applyTaskViewPrefs({taskSorts: next});
                }
                return;
            }
            case "task-sort-dir": {
                const criteria = this.deps.getSettings().taskSorts;
                if (criteria.length === 0) {
                    return;
                }
                const next = toggleTaskSortCriterionDir(criteria, criteria[0].key);
                void this.applyTaskViewPrefs({taskSorts: next});
                return;
            }
            case "task-prefs-reset":
                this.sortMenuOpen = false;
                this.viewSettingsOpen = false;
                if (this.taskView === "week") {
                    this.taskView = "list";
                    if (this.embed) {
                        this.embed.onChangeView?.("list");
                    } else {
                        this.persistTaskView("list");
                    }
                }
                void this.applyTaskViewPrefs({
                    taskGroupMode: DEFAULT_TASK_GROUP_MODE,
                    taskSorts: [],
                    taskDensity: DEFAULT_TASK_DENSITY,
                });
                return;
            case "view-manage-toggle":
                this.viewManageOpen = !this.viewManageOpen;
                if (this.viewManageOpen) {
                    this.sortMenuOpen = false;
                    this.viewSettingsOpen = false;
                    if (this.reminderSettingsOpen) {
                        this.reminderSettingsOpen = false;
                        this.renderReminderPanel();
                    }
                }
                this.render();
                return;
            case "view-manage-reset":
                void this.applyEnabledTaskViews([...TASK_VIEW_MODES]);
                return;
            case "view-manage-toggle-mode": {
                const mode = target.dataset.view;
                if (!isTaskViewMode(mode)) {
                    return;
                }
                const enabled = this.enabledTaskViews();
                const next = toggleEnabledTaskView(enabled, mode, !enabled.includes(mode));
                if (next.length === enabled.length) {
                    return;
                }
                void this.applyEnabledTaskViews(next);
                return;
            }
            case "calendar-prev":
                this.calendarMonth = shiftMonthKey(this.calendarMonth, -1);
                this.calendarSelected = `${this.calendarMonth}-01`;
                this.calendarScrollPending = "top";
                this.render();
                return;
            case "calendar-next":
                this.calendarMonth = shiftMonthKey(this.calendarMonth, 1);
                this.calendarSelected = `${this.calendarMonth}-01`;
                this.calendarScrollPending = "top";
                this.render();
                return;
            case "calendar-today":
                this.calendarMonth = monthKeyOf(today);
                this.calendarSelected = today;
                this.calendarScrollPending = "auto";
                this.render();
                return;
            case "calendar-day": {
                const date = target.dataset.date ?? "";
                if (isValidISO(date)) {
                    this.calendarSelected = date;
                    this.calendarMonth = monthKeyOf(date);
                    this.calendarScrollPending = "auto";
                    this.render();
                }
                return;
            }
            case "quick-open":
                this.closeSettings();
                this.closeFocusModal();
                this.openQuickAdd(target.dataset.kind === "habit" ? "habit" : "task", target.dataset.date);
                return;
            case "quick-close":
                this.closeQuickAdd();
                return;
            case "quick-detect-date":
                this.detectQuickAddDate();
                return;
            case "quick-kind":
                this.switchQuickKind(target.dataset.kind === "habit" ? "habit" : "task");
                return;
            case "misc-target": {
                const mode = target.dataset.mode;
                if (mode === "inbox" || mode === "daily" || mode === "doc") {
                    if (mode === "doc" && !this.miscDocsLoaded && !this.miscLoadingDocs) {
                        this.miscLoadingDocs = true;
                        void this.loadMiscDocs();
                    }
                    void this.saveMiscSettings({quickAddDocMode: mode});
                }
                return;
            }
            case "misc-doc-pick": {
                const id = target.dataset.id ?? "";
                if (id && this.miscDocs.some((doc) => doc.id === id)) {
                    this.miscSelectedDocId = id;
                    this.updateMiscDocResults();
                    void this.saveMiscSettings({quickAddDocId: id});
                }
                return;
            }
            case "quick-submit":
                void this.submitQuickAdd();
                return;
            case "inbox-add":
                void this.submitInboxCapture();
                return;
            case "inbox-use-selection": {
                const selected = this.deps.getSelectionText();
                if (selected) {
                    this.inboxDraft = selected;
                    this.inboxFocusPending = true;
                    this.render();
                }
                return;
            }
            case "focus-edit":
                this.todayPickerOpen = !this.todayPickerOpen;
                this.render();
                return;
            case "focus-close":
                this.todayPickerOpen = false;
                this.render();
                return;
            case "focus-add":
                if (row) {
                    void this.addFocus(row.id);
                }
                return;
            case "focus-remove":
                if (id) {
                    void this.removeFocus(id);
                }
                return;
            case "focus-auto":
                void this.resetFocus();
                return;
            case "week-prev":
                this.weekOffset -= 1;
                this.render();
                return;
            case "week-next":
                this.weekOffset += 1;
                this.render();
                return;
            case "week-today":
                this.weekOffset = 0;
                this.render();
                return;
            case "week-add":
                this.openQuickAdd("task", target.dataset.date);
                return;
            case "row-postpone-day":
                if (row) {
                    void this.mutate(row, (data) => postponeTask(data, "day", today));
                }
                return;
            case "qty-dec":
                if (row) {
                    void this.mutate(row, (data) => bumpHabitValue(data, -1, today));
                }
                return;
            case "qty-inc":
                if (row) {
                    void this.mutate(row, (data) => bumpHabitValue(data, 1, today));
                }
                return;
            case "report-view":
                if (id) {
                    this.activeReportId = id;
                    this.render();
                }
                return;
            case "report-delete":
                void this.deleteReport(id);
                return;
            case "report-save":
                void this.saveReportFromForm();
                return;
            case "report-copy":
                void this.copyReport(id);
                return;
            case "ai-save-config":
                void this.saveAiConfig();
                return;
            case "ai-triage":
                void this.runAiTriage();
                return;
            case "ai-review":
                void this.runAiReview();
                return;
            case "ai-apply":
                void this.applyAiSuggestion(Number(target.dataset.index));
                return;
            case "ai-apply-all":
                void this.applyAiSuggestions(this.aiState.suggestions.slice());
                return;
            case "ai-review-copy":
                void this.copyText(this.aiState.review, this.t("copied", "已复制到剪贴板"));
                return;
            case "settings-save":
                void this.saveFeishuConfig();
                return;
            case "feishu-open-auth":
                void this.openFeishuAuthPage(target);
                return;
            case "feishu-complete-auth":
                void this.completeFeishuAuth(target);
                return;
            case "feishu-sync-now":
                void this.syncFeishuManually(target);
                return;
            case "feishu-clear":
                void this.clearFeishuManually(target);
                return;
            case "pomo-task-select": {
                const value = target.dataset.pickValue ?? "";
                const [taskId, subtaskId] = value.split("::");
                this.pomodoroSelectedTaskId = taskId || undefined;
                this.pomodoroSelectedSubtaskId = subtaskId || undefined;
                this.renderFocusModal();
                return;
            }
            case "pomo-start": {
                const pickedId = this.pomodoroSelectedTaskId ?? "";
                const pickedSubtaskId = this.pomodoroSelectedSubtaskId ?? "";
                const picked = pickedId ? this.rows.find((item) => item.id === pickedId) : undefined;
                const pickedSubtask = picked && pickedSubtaskId
                    ? (picked.data.subtasks ?? []).find((item) => item.id === pickedSubtaskId)
                    : undefined;
                this.focusModalOpen = true;
                this.deps.startPomodoro(picked ? {
                    id: picked.id,
                    title: picked.data.title || this.t("unnamedTask", "未命名任务"),
                    focusMinutes: pickedSubtask
                        ? (pickedSubtask.pomodoroFocusMinutes ?? picked.data.pomodoroFocusMinutes)
                        : picked.data.pomodoroFocusMinutes,
                    subtaskId: pickedSubtask?.id,
                    subtaskTitle: pickedSubtask?.title,
                } : undefined);
                this.renderFocusModal();
                return;
            }
            case "pomo-start-task":
            case "pomodoro-focus": {
                if (row) {
                    const subtaskId = action === "pomo-start-task"
                        ? (target.dataset.subtaskId || this.pomodoroSelectedSubtaskId || "")
                        : "";
                    const subtask = subtaskId ? (row.data.subtasks ?? []).find((item) => item.id === subtaskId) : undefined;
                    this.pomodoroSelectedTaskId = row.id;
                    this.pomodoroSelectedSubtaskId = subtaskId || undefined;
                    this.focusModalOpen = true;
                    this.settingsOpen = false;
                    this.renderSettingsModal();
                    this.deps.startPomodoro({
                        id: row.id,
                        title: row.data.title || this.t("unnamedTask", "未命名任务"),
                        focusMinutes: subtask
                            ? (subtask.pomodoroFocusMinutes ?? row.data.pomodoroFocusMinutes)
                            : row.data.pomodoroFocusMinutes,
                        subtaskId: subtask?.id,
                        subtaskTitle: subtask?.title,
                    });
                    this.renderFocusModal();
                }
                return;
            }
            case "pomo-toggle":
                this.deps.pomodoroAction("toggle");
                return;
            case "pomo-pause":
                this.deps.pomodoroAction("pause");
                return;
            case "pomo-resume":
                this.deps.pomodoroAction("resume");
                return;
            case "pomo-skip":
                this.deps.pomodoroAction("skip");
                return;
            case "pomo-stop":
                this.deps.pomodoroAction("stop");
                return;
            case "pomo-save-settings":
                void this.savePomodoroSettings();
                return;
            case "project-new":
                this.openProjectEditor(null);
                return;
            case "project-edit": {
                const projectId = target.dataset.projectId ?? "";
                if (projectId) {
                    this.openProjectEditor(projectId);
                }
                return;
            }
            case "project-cancel-edit":
                this.projectEditorId = null;
                this.projectConfirmDeleteId = null;
                this.render();
                return;
            case "project-save":
                void this.saveProjectFromEditor();
                return;
            case "project-delete": {
                const projectId = target.dataset.projectId ?? "";
                this.projectConfirmDeleteId = projectId || null;
                this.render();
                return;
            }
            case "project-delete-cancel":
                this.projectConfirmDeleteId = null;
                this.render();
                return;
            case "project-delete-confirm": {
                const projectId = target.dataset.projectId ?? "";
                void this.deleteProject(projectId);
                return;
            }
            case "project-color": {
                const editor = target.closest<HTMLElement>("[data-project-editor]");
                if (editor) {
                    const color = normalizeProjectColor(target.dataset.color);
                    const input = editor.querySelector<HTMLInputElement>('[data-project-field="color"]');
                    if (input) {
                        input.value = color;
                    }
                    editor.querySelectorAll<HTMLElement>('[data-action="project-color"]').forEach((node) => {
                        node.classList.toggle("is-active", node === target);
                        node.setAttribute("aria-pressed", node === target ? "true" : "false");
                    });
                }
                return;
            }
            case "project-ms-add": {
                const editor = target.closest<HTMLElement>("[data-project-editor]");
                const list = editor?.querySelector<HTMLElement>("[data-project-ms-list]");
                if (list) {
                    list.append(this.makeMilestoneRow());
                    list.lastElementChild?.querySelector<HTMLInputElement>("[data-ms-title]")?.focus();
                }
                return;
            }
            case "project-ms-remove": {
                target.closest<HTMLElement>("[data-project-ms-row]")?.remove();
                return;
            }
            case "project-expand": {
                const projectId = target.dataset.projectId ?? "";
                if (projectId) {
                    if (this.projectExpanded.has(projectId)) {
                        this.projectExpanded.delete(projectId);
                    } else {
                        this.projectExpanded.add(projectId);
                    }
                    this.render();
                }
                return;
            }
            case "project-tasks-toggle": {
                const projectId = target.dataset.projectId ?? "";
                if (projectId) {
                    if (this.projectCollapsed.has(projectId)) {
                        this.projectCollapsed.delete(projectId);
                    } else {
                        this.projectCollapsed.add(projectId);
                    }
                    this.render();
                }
                return;
            }
            case "open-project": {
                this.openParentProject(target.dataset.projectId ?? "");
                return;
            }
            case "project-open-detail":
                this.openProjectDetail(target.dataset.projectId ?? "");
                return;
            case "project-detail-back":
                this.projectDetailId = null;
                if (this.listEl) {
                    this.listEl.scrollTop = 0;
                }
                this.render();
                return;
            case "project-status": {
                const projectId = target.dataset.projectId ?? "";
                void this.toggleProjectStatus(projectId);
                return;
            }
            case "project-quick-add": {
                const projectId = target.dataset.projectId ?? "";
                const card = target.closest<HTMLElement>(".thb-project-card");
                const input = card?.querySelector<HTMLInputElement>('[data-role="project-quick-input"]');
                if (projectId && input) {
                    void this.submitProjectQuickAdd(projectId, input.value);
                }
                return;
            }
            case "project-unlink-task":
                if (row) {
                    void this.mutate(row, (data) => applyPatch(data, {projectId: null}, today));
                }
                return;
            case "saved-apply":
                this.applySavedFilter(id);
                return;
            case "delete-row-open":
                if (row) {
                    target.closest("details.thb-rowmore")?.removeAttribute("open");
                    this.openDeleteConfirm(row);
                }
                return;
            case "row-status-set": {
                const nextStatus = target.dataset.status;
                if (row && (nextStatus === "todo" || nextStatus === "doing" || nextStatus === "done" || nextStatus === "cancelled")) {
                    target.closest("details.thb-statusmenu")?.removeAttribute("open");
                    void this.mutate(row, (data) => setTaskStatus(data, nextStatus, today));
                }
                return;
            }
            case "row-priority-set": {
                const nextPriority = Number(target.dataset.priority);
                if (row && (nextPriority === 0 || nextPriority === 1 || nextPriority === 2 || nextPriority === 3)) {
                    target.closest("details.thb-prioritymenu")?.removeAttribute("open");
                    void this.mutate(row, (data) => applyPatch(data, {priority: nextPriority as ThPriority}, today));
                }
                return;
            }
            case "row-postpone-set": {
                target.closest("details.thb-postponemenu")?.removeAttribute("open");
                const choice = target.dataset.postpone;
                if (!row) {
                    return;
                }
                if (choice === "custom") {
                    this.openPostponeCustom({rowId: row.id});
                } else if (choice === "day" || choice === "week" || choice === "month") {
                    void this.mutate(row, (data) => postponeTask(data, choice, today));
                }
                return;
            }
            case "bulk-menu-toggle": {
                const menu = target.dataset.menu === "priority" ? "priority" : "postpone";
                this.bulkMenu = this.bulkMenu === menu ? null : menu;
                this.renderBulk();
                return;
            }
            case "bulk-postpone-set": {
                const choice = target.dataset.postpone;
                this.bulkMenu = null;
                this.renderBulk();
                if (choice === "custom") {
                    this.openPostponeCustom({bulk: true});
                } else if (choice === "day" || choice === "week" || choice === "month") {
                    void this.bulkPostpone(choice);
                }
                return;
            }
            case "bulk-priority-set": {
                const priority = Number(target.dataset.priority);
                this.bulkMenu = null;
                this.renderBulk();
                if (priority === 0 || priority === 1 || priority === 2 || priority === 3) {
                    void this.bulkPriority(priority as ThPriority);
                }
                return;
            }
            case "bulk-delete-open":
                this.bulkMenu = null;
                this.openBulkDeleteConfirm();
                return;
            case "bulk-delete-cancel":
                this.closeBulkDeleteConfirm();
                return;
            case "bulk-delete-confirm":
                void this.confirmBulkDelete();
                return;
            case "delete-row-cancel":
                this.closeDeleteConfirm();
                return;
            case "delete-row-confirm":
                void this.confirmDeleteRow();
                return;
            case "saved-delete":
                void this.deleteSavedFilter(id);
                return;
            case "filter-save-open":
                this.filterSaveOpen = true;
                this.renderSavedFilters();
                return;
            case "filter-save-cancel":
                this.filterSaveOpen = false;
                this.renderSavedFilters();
                return;
            case "filter-save-confirm":
                void this.saveCurrentFilter();
                return;
            case "bulk-complete":
                void this.bulkComplete();
                return;
            case "bulk-clear":
                this.selected.clear();
                this.render();
                return;
            default:
        }
        if (!row) {
            return;
        }
        switch (action) {
            case "toggle":
                void this.mutate(row, (data) => toggleCheck(data, today));
                return;
            case "skip":
                void this.mutate(row, (data) => skipCurrent(data, today));
                return;
            case "skip-today":
                void this.mutate(row, (data) => toggleSkipToday(data, today));
                return;
            case "pause-toggle":
                void this.mutate(row, (data) => togglePause(data, today));
                return;
            case "open":
                if (!row) {
                    return;
                }
                // 来源文档按钮仍然打开原文；点击任务/习惯标题则直接进入编辑。
                if (target.classList.contains("thb-dash__source") && (row.storage !== "standalone" || Boolean(row.rootID))) {
                    this.deps.openRow(row);
                } else {
                    this.openEditRow(row);
                }
                return;
            case "inbox-due-today":
                void this.mutate(row, (data) => applyPatch(data, {due: today}, today));
                return;
            case "inbox-due-tomorrow":
                void this.mutate(row, (data) => applyPatch(data, {due: addDays(today, 1)}, today));
                return;
            default:
        }
    }

    private onChange(event: Event): void {
        const target = event.target as HTMLElement | null;
        if (!target || !this.container.contains(target)) {
            return;
        }
        const role = target.dataset?.role;
        const remindField = target.dataset?.remindField;
        if (remindField === "enabled") {
            void this.deps.updateSettings({reminderEnabled: (target as HTMLInputElement).checked}).catch((error) => {
                showMessage((error as {msg?: string})?.msg || this.t("saveFailed", "保存失败"), 4000, "error");
            });
            return;
        }
        if (remindField === "time") {
            const value = (target as HTMLInputElement).value;
            if (/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
                void this.deps.updateSettings({reminderTime: value}).then(() => {
                    const hint = this.container.querySelector<HTMLElement>("[data-remind-toggle-hint]");
                    if (hint) {
                        hint.textContent = fmt(
                            this.t("reminderToggleHint", "每天 {time} 通过系统桌面通知提醒到期任务和未打卡习惯"),
                            {time: value},
                        );
                    }
                }).catch((error) => {
                    showMessage((error as {msg?: string})?.msg || this.t("saveFailed", "保存失败"), 4000, "error");
                });
            }
            return;
        }
        if (remindField === "lead") {
            const days = Math.max(0, Math.min(7, Math.round(Number((target as HTMLSelectElement).value) || 0)));
            void this.deps.updateSettings({reminderLeadDays: days}).catch((error) => {
                showMessage((error as {msg?: string})?.msg || this.t("saveFailed", "保存失败"), 4000, "error");
            });
            return;
        }
        if (role === "pomo-task-select") {
            const value = (target as HTMLSelectElement).value;
            const [taskId, subtaskId] = value.split("::");
            this.pomodoroSelectedTaskId = taskId || undefined;
            this.pomodoroSelectedSubtaskId = subtaskId || undefined;
            this.renderFocusModal();
            return;
        }
        const miscField = target.dataset?.miscField;
        if (miscField === "noDoc") {
            void this.saveMiscSettings({quickAddWriteToDocument: !(target as HTMLInputElement).checked});
            return;
        }
        if (role === "inbox-no-doc") {
            this.inboxStandalone = (target as HTMLInputElement).checked;
            return;
        }
        if (role === "select-row") {
            const id = target.dataset.id ?? "";
            if ((target as HTMLInputElement).checked) {
                this.selected.add(id);
            } else {
                this.selected.delete(id);
            }
            this.render();
            return;
        }
        if (role === "bulk-all") {
            if ((target as HTMLInputElement).checked) {
                for (const row of this.filteredTasks()) {
                    this.selected.add(row.id);
                }
            } else {
                this.selected.clear();
            }
            this.render();
            return;
        }
        const action = target.dataset?.cardAction;
        if (!action) {
            return;
        }
        if (action === "ai-period") {
            const days = Number((target as HTMLSelectElement).value);
            this.aiState.reviewPeriodDays = days === 30 || days === 90 ? days : 7;
            return;
        }
        if (action === "bulk-postpone") {
            const value = (target as HTMLSelectElement).value;
            if (value === "custom") {
                (target as HTMLSelectElement).value = "";
                this.openPostponeCustom({bulk: true});
            } else if (value === "day" || value === "week" || value === "month") {
                void this.bulkPostpone(value as PostponeChoice);
            }
            return;
        }
        if (action === "bulk-priority") {
            const value = Number((target as HTMLSelectElement).value);
            if (value === 0 || value === 1 || value === 2 || value === 3) {
                void this.bulkPriority(value as ThPriority);
            }
            return;
        }
        const id = target.dataset.id ?? "";
        const row = this.rows.find((item) => item.id === id);
        if (!row) {
            return;
        }
        const value = (target as HTMLInputElement | HTMLSelectElement).value;
        const today = todayISO();
        if (action === "row-status") {
            const status: ThTaskStatus = value === "doing" || value === "done" || value === "cancelled" ? value : "todo";
            void this.mutate(row, (data) => setTaskStatus(data, status, today));
        } else if (action === "row-postpone") {
            if (value === "custom") {
                (target as HTMLSelectElement).value = "";
                this.openPostponeCustom({rowId: row.id});
            } else if (value === "day" || value === "week" || value === "month") {
                void this.mutate(row, (data) => postponeTask(data, value as PostponeChoice, today));
            }
        } else if (action === "row-due") {
            if (value && isValidISO(value)) {
                void this.mutate(row, (data) => postponeTask(data, value, today));
            } else if (!value) {
                void this.mutate(row, (data) => applyPatch(data, {due: null}, today));
            }
        } else if (action === "row-remind-time") {
            void this.mutate(row, (data) => applyPatch(data, {remindTime: value || null}, today));
        } else if (action === "row-priority") {
            const priority = Number(value);
            if (priority === 0 || priority === 1 || priority === 2 || priority === 3) {
                void this.mutate(row, (data) => applyPatch(data, {priority: priority as ThPriority}, today));
            }
        } else if (action === "inbox-date") {
            if (value && isValidISO(value)) {
                void this.mutate(row, (data) => applyPatch(data, {due: value}, today));
            }
        } else if (action === "inbox-tags") {
            this.commitInboxTags(target as HTMLInputElement);
        }
    }

    /** 面板内的写操作统一入口：乐观更新 → 写入块 → 延迟对账。 */
    private async mutate(row: DashboardRow, updater: (data: ThData) => ThData): Promise<void> {
        if (this.busy.has(row.id)) {
            return;
        }
        const now = Date.now();
        const next = updater(row.data);
        if (next === row.data) {
            return;
        }
        this.busy.add(row.id);
        this.optimistic.set(row.id, {data: next, until: now + OPTIMISTIC_TTL_MS});
        this.render();
        try {
            await this.deps.writeEntity(row, next);
            row.data = next;
            this.reconcileAttempts = 0;
            this.scheduleReconcile(RECONCILE_MS);
        } catch (error) {
            this.optimistic.delete(row.id);
            const message = (error as {msg?: string} | null)?.msg || this.t("writeFailed", "写入块失败");
            showMessage(message, 5000, "error");
        } finally {
            this.busy.delete(row.id);
            this.render();
        }
    }

    /** 写入后延迟对账：等内核 SQL 索引追上，再以索引结果为准；未追上则保留本地状态并继续重试。 */
    private scheduleReconcile(delay: number): void {
        if (this.reconcileTimer !== null) {
            window.clearTimeout(this.reconcileTimer);
        }
        this.reconcileTimer = window.setTimeout(() => {
            this.reconcileTimer = null;
            this.reconcileAttempts += 1;
            void this.refresh(false);
        }, delay);
    }

    /**
     * 用本地刚写入的状态覆盖可能滞后的 SQL 结果。
     * 某行的 SQL 结果已经和本地状态一致时移除覆盖；超过 TTL 的覆盖也一并清除。
     */
    private applyOptimistic(rows: DashboardRow[]): DashboardRow[] {
        const now = Date.now();
        for (const [id, entry] of this.optimistic) {
            if (entry.until <= now) {
                this.optimistic.delete(id);
            }
        }
        if (this.optimistic.size === 0) {
            return rows;
        }
        return rows.map((row) => {
            const override = this.optimistic.get(row.id);
            if (!override) {
                return row;
            }
            if (JSON.stringify(row.data) === JSON.stringify(override.data)) {
                this.optimistic.delete(row.id);
                return row;
            }
            return {...row, data: override.data};
        });
    }

    /** 重新从内核拉取全部任务/习惯块。 */
    async refresh(showLoading = true): Promise<void> {
        if (this.refreshing) {
            return this.refreshing;
        }
        this.loading = true;
        if (showLoading) {
            this.render();
        }
        this.refreshing = (async () => {
            try {
                const result = await this.deps.fetchRows();
                this.rows = this.applyOptimistic(result.rows);
                this.truncated = result.truncated;
                this.loaded = true;
            } catch (error) {
                const message = (error as {msg?: string} | null)?.msg || this.t("loadFailed", "加载任务习惯块失败");
                showMessage(message, 5000, "error");
            } finally {
                this.loading = false;
                this.refreshing = null;
                this.render();
                // 索引还没追上：稍后再对账一次（受 TTL 与次数上限约束，不会无限重试）
                if (this.optimistic.size > 0 && this.reconcileTimer === null && this.reconcileAttempts < MAX_RECONCILE_ATTEMPTS) {
                    this.scheduleReconcile(RECONCILE_MS);
                }
            }
        })();
        return this.refreshing;
    }

    destroy(): void {
        this.controller.abort();
        if (this.searchTimer !== null) {
            window.clearTimeout(this.searchTimer);
            this.searchTimer = null;
        }
        if (this.reconcileTimer !== null) {
            window.clearTimeout(this.reconcileTimer);
            this.reconcileTimer = null;
        }
        this.optimistic.clear();
        this.reconcileAttempts = 0;
        for (const timer of this.delayedTimers) {
            window.clearTimeout(timer);
        }
        this.delayedTimers.length = 0;
        this.closeDeleteConfirm();
        this.container.querySelector(".thb-modal")?.remove();
        this.container.classList.remove("thb-dash", "thb-embed");
    }

    private taskRows(): DashboardRow[] {
        return this.rows.filter((row) => row.data.kind === "task");
    }

    private habitRows(): DashboardRow[] {
        return this.rows.filter((row) => row.data.kind === "habit");
    }

    /** 收件箱：未完成、无截止日期、无标签、非重复的任务，最新收进来的排在最前。 */
    private inboxRows(): DashboardRow[] {
        const today = todayISO();
        return this.taskRows()
            .filter((row) => isInboxTask(row.data, today))
            .sort((a, b) => b.id.localeCompare(a.id));
    }

    private buildInbox(rows: DashboardRow[]): HTMLElement {
        const t = this.t;
        const today = todayISO();
        const tomorrow = addDays(today, 1);
        const wrap = el("div", "thb-inbox");

        const capture = el("section", "thb-inbox__capture");
        const head = el("div", "thb-inbox__head");
        head.append(
            el("div", "thb-inbox__eyebrow", t("inboxEyebrow", "INBOX · 先记下来，不急着分类")),
            el("h3", "thb-inbox__title", t("inboxCaptureTitle", "想到什么，先丢进收件箱")),
            el("p", "thb-inbox__sub", t("inboxCaptureSub", "不用填截止日期、优先级或标签；之后在这里安排日期或贴上标签，就会自动离开收件箱。")),
        );
        const bar = el("div", "thb-inbox__bar");
        const input = document.createElement("input");
        input.type = "text";
        input.className = "b3-text-field thb-inbox__input";
        input.dataset.role = "inbox-capture-input";
        input.placeholder = t("inboxCapturePlaceholder", "记一条任务，回车收进收件箱…");
        input.setAttribute("aria-label", t("inboxCapturePlaceholder", "记一条任务，回车收进收件箱…"));
        input.maxLength = 200;
        input.autocomplete = "off";
        input.value = this.inboxDraft;
        const submit = el("button", "thb-inbox__submit", t("inboxCaptureSubmit", "收进收件箱"));
        submit.type = "button";
        submit.dataset.action = "inbox-add";
        submit.disabled = this.inboxSubmitting;
        const noDocLabel = el("label", "thb-checkchip thb-inbox__nodoc");
        noDocLabel.title = t("inboxNoWriteDocTitle", "勾选后，收进收件箱的任务只保存在插件数据里，不往思源文档插入块");
        const noDocBox = document.createElement("input");
        noDocBox.type = "checkbox";
        noDocBox.dataset.role = "inbox-no-doc";
        noDocBox.checked = this.inboxStandalone;
        noDocLabel.append(noDocBox, document.createTextNode(t("inboxNoWriteDoc", "不写入文档")));
        bar.append(input, noDocLabel, submit);
        capture.append(head, bar);

        const selected = this.deps.getSelectionText();
        if (selected) {
            const pick = el("div", "thb-inbox__selection");
            const textWrap = el("div", "thb-inbox__selection-main");
            textWrap.append(
                el("span", "thb-inbox__selection-label", t("inboxRecentSelection", "最近从文档选中的文字")),
                el("span", "thb-inbox__selection-text", selected),
            );
            const use = el("button", "thb-inbox__use", t("inboxFillSelection", "填入输入框"));
            use.type = "button";
            use.dataset.action = "inbox-use-selection";
            pick.append(textWrap, use);
            capture.append(pick);
        }
        capture.append(el("div", "thb-inbox__tip", `💡 ${t("inboxSelectionTip", "文档里的原生待办列表（- [ ]）会自动收录到这里；也可以在上方手动记一条。")}`));
        wrap.append(capture);

        if (rows.length === 0) {
            const empty = el("div", "thb-inbox__empty");
            empty.append(
                el("div", "thb-inbox__empty-icon", "📥"),
                el("div", "thb-inbox__empty-title", t("inboxEmptyTitle", "收件箱清空了 🎉")),
                el("div", "thb-inbox__empty-sub", t("inboxEmptySub", "想到什么先记下来，之后再安排日期或贴上标签。")),
            );
            wrap.append(empty);
            return wrap;
        }

        const header = el("div", "thb-inbox__list-head");
        header.append(
            el("span", "thb-inbox__count", fmt(t("inboxCount", "待整理 {n} 项"), {n: rows.length})),
            el("span", "thb-inbox__hint", t("inboxItemHint", "安排日期或贴上标签后，任务会自动离开收件箱")),
        );
        const list = el("div", "thb-inbox__list");
        const fragment = document.createDocumentFragment();
        for (const row of rows) {
            fragment.append(this.buildInboxRow(row, today, tomorrow));
        }
        list.append(fragment);
        wrap.append(header, list);
        return wrap;
    }

    private buildInboxRow(row: DashboardRow, today: string, tomorrow: string): HTMLElement {
        const t = this.t;
        const data = row.data;
        const root = el("div", "thb-inbox__row");
        root.append(this.checkButton(row, t("markDone", "标记完成")));

        const main = el("div", "thb-inbox__main");
        main.dataset.action = "open";
        main.dataset.id = row.id;
        main.title = row.storage === "standalone"
            ? t("standaloneTaskSourceHint", "仅保存在插件数据中，没有写入任何文档")
            : t("openSource", "打开来源文档");
        main.append(el("div", "thb-inbox__name", data.title || t("unnamedTask", "未命名任务")));
        const source = row.sourceName || t("sourceUnknown", "未知文档");
        const created = data.created ? shortDate(data.created) : "";
        const metaText = created
            ? fmt(t("inboxMeta", "来自 {source} · 记录于 {date}"), {source, date: created})
            : fmt(t("inboxFromSource", "来自 {source}"), {source});
        main.append(el("div", "thb-inbox__meta", `📥 ${metaText}`));

        const assign = el("div", "thb-inbox__assign");
        const quickToday = el("button", "thb-inbox__chip", `📅 ${t("inboxDueToday", "今天")}`);
        quickToday.type = "button";
        quickToday.dataset.action = "inbox-due-today";
        quickToday.dataset.id = row.id;
        quickToday.title = `${t("inboxDueToday", "今天")} · ${today}`;
        const quickTomorrow = el("button", "thb-inbox__chip", `⏭ ${t("inboxDueTomorrow", "明天")}`);
        quickTomorrow.type = "button";
        quickTomorrow.dataset.action = "inbox-due-tomorrow";
        quickTomorrow.dataset.id = row.id;
        quickTomorrow.title = `${t("inboxDueTomorrow", "明天")} · ${tomorrow}`;

        const dateInput = document.createElement("input");
        dateInput.type = "date";
        dateInput.className = "b3-text-field thb-inbox__date";
        dateInput.dataset.cardAction = "inbox-date";
        dateInput.dataset.id = row.id;
        dateInput.title = t("inboxDateLabel", "安排日期");
        dateInput.setAttribute("aria-label", t("inboxDateLabel", "安排日期"));

        const tagInput = document.createElement("input");
        tagInput.type = "text";
        tagInput.className = "b3-text-field thb-inbox__tags";
        tagInput.dataset.role = "inbox-tags-input";
        tagInput.dataset.cardAction = "inbox-tags";
        tagInput.dataset.id = row.id;
        tagInput.placeholder = t("inboxTagsPlaceholder", "＋ 项目 / 标签，回车确认");
        tagInput.title = t("inboxTagsTitle", "给任务贴上项目 / 标签（多个用逗号隔开），回车整理出收件箱");
        tagInput.setAttribute("aria-label", t("inboxTagsTitle", "给任务贴上项目 / 标签（多个用逗号隔开），回车整理出收件箱"));
        tagInput.maxLength = 120;
        tagInput.autocomplete = "off";

        assign.append(quickToday, quickTomorrow, dateInput, tagInput);
        root.append(main, assign);
        return root;
    }

    private commitInboxTags(input: HTMLInputElement): void {
        const id = input.dataset.id ?? "";
        const row = this.rows.find((item) => item.id === id);
        if (!row) {
            return;
        }
        const tags = parseTagsInput(input.value);
        if (tags.length === 0) {
            return;
        }
        void this.mutate(row, (data) => applyPatch(data, {tags}, todayISO()));
    }

    private async submitInboxCapture(): Promise<void> {
        if (this.inboxSubmitting) {
            return;
        }
        const t = this.t;
        const input = this.listEl?.querySelector<HTMLInputElement>('[data-role="inbox-capture-input"]');
        const raw = (input?.value ?? this.inboxDraft).trim();
        const title = selectionToTaskTitle(raw, 200);
        if (!title) {
            showMessage(t("inboxCaptureRequired", "先写点什么再收进收件箱"), 3000, "error");
            input?.focus();
            return;
        }
        this.inboxSubmitting = true;
        if (input) {
            input.disabled = true;
        }
        const submit = this.listEl?.querySelector<HTMLButtonElement>('[data-action="inbox-add"]');
        if (submit) {
            submit.disabled = true;
        }
        try {
            const result = await this.deps.quickAdd({
                kind: "task",
                title,
                ...(this.inboxStandalone ? {writeToDocument: false} : {}),
            });
            this.inboxDraft = "";
            this.inboxFocusPending = true;
            showMessage(
                result.storage === "standalone"
                    ? t("quickAddedLocal", "已添加为本地任务（不写入文档）")
                    : t("inboxCaptureAdded", "已收进收件箱"),
                2200,
                "info",
            );
            // SQL 索引可能稍慢，立刻刷新一次并延迟补两次，保证新任务尽快出现
            await this.refresh(false);
            const timer = window.setTimeout(() => {
                void this.refresh(false);
            }, 1200);
            this.delayedTimers.push(timer);
            const timer2 = window.setTimeout(() => {
                void this.refresh(false);
            }, 3000);
            this.delayedTimers.push(timer2);
        } catch (error) {
            showMessage(this.errorText(error, t("quickAddFailed", "添加失败")), 5000, "error");
            input?.focus();
        } finally {
            this.inboxSubmitting = false;
            if (input?.isConnected) {
                input.disabled = false;
            }
            if (submit?.isConnected) {
                submit.disabled = false;
            }
        }
    }

    private filteredTasks(): DashboardRow[] {
        const today = todayISO();
        const {status, due, query, customFrom, customTo} = this.filters;
        let list = this.taskRows();

        if (status === "open") {
            list = list.filter((row) => isTaskPending(row.data, today));
        } else if (status === "done") {
            list = list.filter((row) => isTaskFinished(row.data, today));
        } else if (status === "cancelled") {
            list = list.filter((row) => isTaskCancelled(row.data));
        }

        if (due === "overdue") {
            list = list.filter((row) => isTaskPending(row.data, today) && row.data.due && row.data.due < today);
        } else if (due !== "all") {
            // v0.24：「本周」按自然周（周一至周日）计算，并跟随周视图翻页偏移；自定义日期支持单端 / 双端范围
            list = list.filter((row) => matchesDueFilter(row.data.due, {due, customFrom, customTo}, today, this.weekOffset));
        }

        if (query) {
            list = list.filter((row) => this.matchesQuery(row, query));
        }

        const settings = this.deps.getSettings();
        return sortTaskRows(list, settings.taskSorts, settings.projects, today);
    }

    /** v0.24 周视图数据：与全部任务共用同一份 rows，只做按天投影，不保存任何副本。 */
    private weekViewData(): {range: ReturnType<typeof weekRange>; buckets: Map<string, WeekDayBucket>; totalPending: number; totalMinutes: number} {
        const today = todayISO();
        const range = weekRange(today, this.weekOffset);
        const settings = this.deps.getSettings();
        const {due, query, customFrom, customTo} = this.filters;
        let tasks = dedupeRowsById(this.taskRows()).filter((row) => (
            Boolean(row.data.due) && (row.data.due as string) >= range.start && (row.data.due as string) <= range.end
        ));
        if (due === "today" || due === "overdue" || due === "custom") {
            tasks = tasks.filter((row) => matchesDueFilter(row.data.due, {due, customFrom, customTo}, today, this.weekOffset));
        }
        if (query) {
            tasks = tasks.filter((row) => this.matchesQuery(row, query));
        }
        // 周视图列内只展示未取消任务：待办在上，已完成/已取消？—— 已取消不进入周视图；已完成默认折叠
        tasks = tasks.filter((row) => !isTaskCancelled(row.data));
        const pending = sortTaskRows(tasks.filter((row) => isTaskPending(row.data, today)), settings.taskSorts, settings.projects, today);
        const done = sortTaskRows(tasks.filter((row) => isTaskFinished(row.data, today)), settings.taskSorts, settings.projects, today);

        let habitList = dedupeRowsByTitle(
            dedupeRowsById(this.habitRows()).filter((row) => Boolean(row.data.repeat)),
            (row) => row.data.title,
        );
        if (query) {
            habitList = habitList.filter((row) => this.matchesQuery(row, query));
        }

        const buckets = new Map<string, WeekDayBucket>();
        for (const day of range.days) {
            const dayPending = pending.filter((row) => row.data.due === day);
            const dayDone = done.filter((row) => row.data.due === day);
            const dayHabits: {row: DashboardRow; checked: boolean}[] = [];
            const seenHabits = new Set<string>();
            for (const row of habitList) {
                if (seenHabits.has(row.id) || !this.isHabitScheduledOnDate(row.data, day, today)) {
                    continue;
                }
                seenHabits.add(row.id);
                dayHabits.push({row, checked: isChecked(row.data, day)});
            }
            buckets.set(day, {
                pending: dayPending,
                done: dayDone,
                habits: dayHabits,
                habitDone: dayHabits.filter((item) => item.checked).length,
                habitTotal: dayHabits.length,
            });
        }
        const totalMinutes = pending.reduce((sum, row) => sum + (row.data.estimate && row.data.estimate > 0 ? row.data.estimate : 0), 0);
        return {range, buckets, totalPending: pending.length, totalMinutes};
    }

    /** 习惯在某个日期是否排期（遵循暂停区间与重复规则）。 */
    private isHabitScheduledOnDate(data: ThData, date: ISODate, today: ISODate): boolean {
        if (data.kind !== "habit" || !data.repeat) {
            return false;
        }
        for (const pause of data.pauses ?? []) {
            if (date >= pause.start && (!pause.end || date < pause.end)) {
                return false;
            }
        }
        return isScheduledOn(data.repeat, date, anchorOf(data, today));
    }

    private filteredHabits(): DashboardRow[] {
        const query = this.filters.query;
        const list = this.habitRows();
        return query ? list.filter((row) => this.matchesQuery(row, query)) : list;
    }

    private matchesQuery(row: DashboardRow, query: string): boolean {
        const project = taskProject(row.data, this.deps.getSettings().projects);
        const haystack = [row.data.title, ...(row.data.tags ?? []), row.sourceName, project?.title ?? ""].join(" ").toLocaleLowerCase();
        return haystack.includes(query);
    }

    private extHost(): ExtHost {
        return {
            t: this.t,
            today: todayISO(),
            rows: this.rows,
            settings: this.deps.getSettings(),
            aiState: this.aiState,
            icsState: this.icsState,
            openApiState: this.openApiState,
            pomodoroState: this.deps.getPomodoroState(),
            pomodoroSelectedTaskId: this.pomodoroSelectedTaskId,
            pomodoroSelectedSubtaskId: this.pomodoroSelectedSubtaskId,
            activeReportId: this.activeReportId,
            todayPickerOpen: this.todayPickerOpen,
            weekOffset: this.weekOffset,
            quickAddKind: this.quickAddKind,
            quickPrefillDate: this.quickPrefillDate,
            quickEditRow: this.quickEditRowId ? this.rows.find((row) => row.id === this.quickEditRowId) : undefined,
            checkButton: (row, title, disabled) => this.checkButton(row, title, disabled),
            sourceButton: (row) => this.sourceButton(row),
        };
    }

    /** 当前启用的分组结果；未开启「按项目」或无任务时返回 null。 */
    private taskProjectGroups(rows: DashboardRow[]): TaskProjectGroup<DashboardRow>[] | null {
        const settings = this.deps.getSettings();
        if (settings.taskGroupMode !== "project" || rows.length === 0) {
            return null;
        }
        return groupTaskRowsByProject(rows, settings.projects, settings.taskSorts);
    }

    /** 项目分组标题：真实项目可点击回到父项目；未归入项目为不可点击的轻量标题。 */
    private buildProjectGroupHead(group: TaskProjectGroup<DashboardRow>, compact = false): HTMLElement {
        const t = this.t;
        const head = el(
            "div",
            `thb-pgroup__head${compact ? " is-compact" : ""}${group.project ? ` is-color-${group.project.color}` : " is-ungrouped"}`,
        );
        const main = group.project ? el("button", "thb-pgroup__main") : el("div", "thb-pgroup__main");
        if (main instanceof HTMLButtonElement && group.project) {
            main.type = "button";
            main.dataset.action = "open-project";
            main.dataset.projectId = group.project.id;
            main.title = fmt(t("projectParentBadgeTitle", "来自项目：{title}（点击查看父项目）"), {title: group.project.title});
        }
        const dot = el("span", "thb-pgroup__dot");
        dot.setAttribute("aria-hidden", "true");
        const name = el("span", "thb-pgroup__name", group.project ? group.project.title : t("taskGroupUngrouped", "未归入项目"));
        main.append(dot, name);
        head.append(main);
        if (group.project) {
            head.append(el("span", "thb-pgroup__pill", `↳ ${t("projectParentBadge", "父任务")}`));
        }
        head.append(el("span", "thb-pgroup__count", fmt(t("taskGroupCount", "{n} 项"), {n: group.rows.length})));
        return head;
    }

    /** 空状态：文案 + 可选的创建按钮（任务 / 习惯），点击打开快速新增弹窗并默认选中对应类型。 */
    private buildEmptyState(text: string, showCreate = false, createKind: "task" | "habit" = "task"): HTMLElement {
        const t = this.t;
        const box = el("div", "thb-dash__empty");
        box.append(el("div", "thb-dash__empty-text", text));
        if (showCreate) {
            const actions = el("div", "thb-dash__empty-actions");
            const button = el("button", "thb-dash__empty-btn");
            button.type = "button";
            button.dataset.action = "quick-open";
            button.dataset.kind = createKind;
            button.textContent = createKind === "habit"
                ? `＋ ${t("emptyCreateHabit", "创建习惯")}`
                : `＋ ${t("emptyCreateTask", "创建任务")}`;
            actions.append(button);
            box.append(actions);
        }
        return box;
    }

    /** 六视图共用出口：列表 / 看板 / 四象限 / 日历 / 时间线 / 表格都只读同一批 rows。 */
    private appendTaskView(
        container: HTMLElement,
        list: DashboardRow[],
        view: TaskViewMode,
        emptyText: string,
        showCreate = false,
    ): void {
        const groups = this.taskProjectGroups(list);
        if (view === "calendar") {
            const cal = this.buildCalendarView(list);
            container.append(cal);
            this.restoreCalendarScroll(cal);
        } else if (view === "kanban") {
            container.append(this.buildKanban(list));
        } else if (view === "matrix") {
            container.append(this.buildMatrix(list));
        } else if (view === "week") {
            container.append(this.buildWeekView());
        } else if (list.length === 0 && view !== "timeline") {
            container.append(this.buildEmptyState(emptyText, showCreate));
        } else if (view === "table") {
            container.append(this.buildTaskTable(list, groups));
        } else if (view === "timeline") {
            container.append(this.buildTimeline(list, showCreate));
        } else if (groups) {
            const fragment = document.createDocumentFragment();
            for (const group of groups) {
                const section = el(
                    "section",
                    `thb-pgroup${group.project ? ` is-color-${group.project.color}` : " is-ungrouped"}`,
                );
                section.dataset.groupKey = group.key;
                const body = el("div", "thb-pgroup__body");
                for (const row of group.rows) {
                    body.append(this.buildTaskRow(row, {hideProject: true}));
                }
                section.append(this.buildProjectGroupHead(group), body);
                fragment.append(section);
            }
            container.append(fragment);
        } else {
            const fragment = document.createDocumentFragment();
            for (const row of list) {
                fragment.append(this.buildTaskRow(row));
            }
            container.append(fragment);
        }
    }

    private renderEmbedded(): void {
        this.ensureTaskViewEnabled();
        if (!this.viewBarEl || !this.listEl || !this.statusGroup) {
            return;
        }
        const icon = this.container.querySelector<HTMLElement>(".thb-embed__icon");
        this.container.dataset.density = normalizeTaskDensity(this.deps.getSettings().taskDensity);
        if (icon) {
            icon.innerHTML = TASK_VIEW_ICONS[this.taskView];
        }
        if (this.taskView === "calendar") {
            const existingCal = this.listEl.querySelector<HTMLElement>(".thb-cal");
            if (existingCal) {
                this.calendarScrollTop = existingCal.scrollTop;
            } else if (!this.calendarScrollPending) {
                this.calendarScrollPending = "auto";
            }
        }
        this.renderViewBar();
        this.statusGroup.querySelectorAll<HTMLElement>("[data-status]").forEach((button) => {
            button.classList.toggle("is-active", button.dataset.status === this.filters.status);
        });
        const tasks = this.taskRows();
        this.listEl.replaceChildren();
        this.listEl.className = `thb-dash__list thb-dash__list--task thb-embed__body${this.taskView !== "list" ? ` is-view-${this.taskView}` : ""}`;
        if (this.loading && !this.loaded) {
            this.listEl.append(el("div", "thb-dash__empty", this.t("loading", "正在加载…")));
            return;
        }
        this.appendTaskView(
            this.listEl,
            this.filteredTasks(),
            this.taskView,
            tasks.length === 0
                ? this.t("taskViewBlockEmpty", "还没有任务 · 点击「快速新增」创建第一个任务")
                : this.t("emptyTasks", "没有符合条件的任务"),
            tasks.length === 0,
        );
        if (this.truncated) {
            this.listEl.append(el("div", "thb-dash__warn", this.t("truncated", "仅显示前 5000 个自定义块")));
        }
    }

    private render(): void {
        if (this.embed) {
            this.renderEmbedded();
            return;
        }
        this.ensureTaskViewEnabled();
        if (!this.summaryEl || !this.tabsEl || !this.subTabsEl || !this.listEl || !this.filtersEl || !this.statusGroup || !this.dueSelect) {
            return;
        }
        const t = this.t;
        const today = todayISO();
        const tasks = this.taskRows();
        const habits = this.habitRows();
        const inbox = this.inboxRows();
        const settings = this.deps.getSettings();
        // 显示密度只写 data 属性，由 CSS 统一控制列表与卡片间距
        this.container.dataset.density = normalizeTaskDensity(settings.taskDensity);
        this.container.classList.toggle("is-project-detail", this.tab === "project" && !!this.projectDetailId);
        if (this.tab === "task" && this.taskView === "calendar") {
            const existingCal = this.listEl.querySelector<HTMLElement>(".thb-cal");
            if (existingCal) {
                this.calendarScrollTop = existingCal.scrollTop;
            } else if (!this.calendarScrollPending) {
                this.calendarScrollPending = "auto";
            }
        }

        // summary
        const pending = tasks.filter((row) => isTaskPending(row.data, today));
        const overdue = pending.filter((row) => row.data.due && row.data.due < today);
        const habitsActive = habits.filter((row) => !isHabitPaused(row.data, today) && !isSkippedOn(row.data, today));
        const habitsDone = habitsActive.filter((row) => isChecked(row.data, today)).length;
        const bestCurrent = habits.reduce((max, row) => {
            if (!row.data.repeat) {
                return max;
            }
            const ctx = {skips: row.data.skips ?? [], pauses: row.data.pauses ?? []};
            return Math.max(max, currentStreak(row.data.repeat, anchorOf(row.data, today), new Set(row.data.history ?? []), today, ctx));
        }, 0);
        this.summaryEl.replaceChildren();
        const statCards: [string, string, string][] = [
            ["pending", String(pending.length), t("statPending", "待办任务")],
            ["overdue", String(overdue.length), t("statOverdue", "已逾期")],
            ["habits", `${habitsDone}/${habitsActive.length}`, t("statHabitsToday", "今日习惯")],
            ["streak", bestCurrent > 0 ? `🔥 ${bestCurrent}` : "0", t("statBestStreak", "最长连续")],
        ];
        for (const [kind, value, label] of statCards) {
            const card = el("button", `thb-stat thb-stat--${kind}`);
            card.type = "button";
            card.dataset.action = "stat-jump";
            card.dataset.kind = kind;
            card.title = kind === "pending"
                ? t("statJumpPending", "查看全部待办任务")
                : kind === "overdue"
                    ? t("statJumpOverdue", "只看已逾期任务")
                    : kind === "habits"
                        ? t("statJumpHabits", "查看今日习惯")
                        : t("statJumpStreak", "查看习惯统计");
            card.setAttribute("aria-label", `${label} ${value}`);
            card.append(
                el("div", "thb-stat__value", value),
                el("div", "thb-stat__label", label),
                el("span", "thb-stat__go", "→"),
            );
            if (kind === "overdue" && overdue.length > 0) {
                card.classList.add("is-alert");
            }
            this.summaryEl.append(card);
        }

        // tabs（v0.26：主 Tab 只保留 今日 / 任务 / 习惯 / 回顾）
        this.tabsEl.replaceChildren();
        const activeGroup = TAB_GROUP[this.tab];
        const tabDefs: {key: TabGroup; label: string; count?: number}[] = [
            {key: "today", label: t("tabToday", "今日")},
            {key: "tasks", label: t("tabTasks", "任务"), count: tasks.length},
            {key: "habits", label: t("tabHabits", "习惯"), count: habits.length},
            {key: "review", label: t("tabReview", "回顾")},
        ];
        for (const def of tabDefs) {
            const button = el("button", `thb-dash__tab${activeGroup === def.key ? " is-active" : ""}`);
            button.type = "button";
            button.dataset.group = def.key;
            button.append(document.createTextNode(def.label));
            if (def.count !== undefined) {
                button.append(el("span", "thb-dash__tab-count", String(def.count)));
            }
            this.tabsEl.append(button);
        }

        const subTabDefs: {key: TabKey; label: string; count?: number}[] = activeGroup === "tasks"
            ? [
                {key: "task", label: t("subtabAllTasks", "全部任务"), count: tasks.length},
                {key: "project", label: t("tabProjects", "项目"), count: settings.projects.length + 1},
            ]
            : activeGroup === "review"
                ? [
                    {key: "insights", label: t("tabInsights", "统计报表")},
                    {key: "ai", label: t("tabAI", "AI 复盘")},
                ]
                : [];
        this.subTabsEl.hidden = subTabDefs.length <= 1;
        this.subTabsEl.replaceChildren();
        if (subTabDefs.length > 1) {
            for (const def of subTabDefs) {
                const button = el("button", `thb-dash__subtab${this.tab === def.key ? " is-active" : ""}`);
                button.type = "button";
                button.dataset.tab = def.key;
                button.append(document.createTextNode(def.label));
                if (def.count !== undefined) {
                    button.append(el("span", "thb-dash__subtab-count", String(def.count)));
                }
                this.subTabsEl.append(button);
            }
        }

        // filters / saved filters / bulk
        this.renderViewBar();
        const showFilterBar = this.tab === "task" || this.tab === "habit";
        this.filtersEl.hidden = !showFilterBar;
        const showTaskFilters = this.tab === "task";
        this.statusGroup.hidden = !showTaskFilters;
        if (this.weekPresetEl) {
            this.weekPresetEl.hidden = !showTaskFilters;
            const presetActive = this.isWeekPresetActiveNow();
            this.weekPresetEl.classList.toggle("is-active", presetActive);
            this.weekPresetEl.setAttribute("aria-pressed", presetActive ? "true" : "false");
        }
        this.dueSelect.hidden = !showTaskFilters;
        if (this.customRangeEl && this.customFromInput && this.customToInput) {
            this.customRangeEl.hidden = !showTaskFilters || this.filters.due !== "custom";
            this.customFromInput.value = isValidISO(this.filters.customFrom) ? this.filters.customFrom : "";
            this.customToInput.value = isValidISO(this.filters.customTo) ? this.filters.customTo : "";
        }
        this.statusGroup.querySelectorAll<HTMLElement>("[data-status]").forEach((button) => {
            button.classList.toggle("is-active", button.dataset.status === this.filters.status);
        });
        setPickerValue(this.dueSelect, this.filters.due);
        this.renderSavedFilters();
        this.renderBulk();

        // list
        const activeBefore = document.activeElement;
        const captureFocused = activeBefore instanceof HTMLInputElement
            && activeBefore.dataset.role === "inbox-capture-input"
            && this.container.contains(activeBefore);
        const captureCaret = captureFocused ? activeBefore.selectionStart : null;
        const hadInboxFocusPending = this.inboxFocusPending;
        this.listEl.replaceChildren();
        this.listEl.className = `thb-dash__list thb-dash__list--${this.tab}${this.tab === "task" && this.taskView !== "list" ? ` is-view-${this.taskView}` : ""}`;
        if (this.loading && !this.loaded) {
            this.listEl.append(el("div", "thb-dash__empty", t("loading", "正在加载…")));
        } else if (this.tab === "inbox") {
            this.listEl.append(this.buildInbox(inbox));
        } else if (this.tab === "today") {
            this.listEl.append(buildToday(this.extHost()));
        } else if (this.tab === "project") {
            this.listEl.append(this.buildProjects(settings.projects));
        } else if (this.tab === "insights") {
            this.listEl.append(buildInsights(this.extHost()));
        } else if (this.tab === "ai") {
            this.listEl.append(buildAI(this.extHost()));
        } else {
            if (this.tab === "task") {
                const emptyText = tasks.length === 0 && habits.length === 0
                    ? t("emptyAll", "还没有任务或习惯块，点击右上角「快速新增」，或在文档里输入 /任务 或 /习惯 新建一个")
                    : t("emptyTasks", "没有符合条件的任务");
                this.appendTaskView(this.listEl, this.filteredTasks(), this.taskView, emptyText, tasks.length === 0);
            } else {
                const list = this.filteredHabits();
                if (list.length === 0) {
                    const emptyAll = tasks.length === 0 && habits.length === 0;
                    const text = emptyAll
                        ? t("emptyAll", "还没有任务或习惯块，点击右上角「快速新增」，或在文档里输入 /任务 或 /习惯 新建一个")
                        : t("emptyHabits", "还没有习惯块，点击右上角「快速新增」或在文档里输入 /习惯 新建一个");
                    this.listEl.append(this.buildEmptyState(text, list.length === 0, "habit"));
                } else {
                    const fragment = document.createDocumentFragment();
                    for (const row of list) {
                        fragment.append(this.buildHabitRow(row));
                    }
                    this.listEl.append(fragment);
                }
            }
        }
        if (this.truncated) {
            this.listEl.append(el("div", "thb-dash__warn", t("truncated", "仅显示前 5000 个自定义块")));
        }
        if (this.titleEl) {
            this.titleEl.textContent = `📋 ${t("dashboardTitle", "任务与习惯")}`;
        }
        if (this.tab === "inbox" && (this.inboxFocusPending || captureFocused)) {
            this.inboxFocusPending = false;
            const caret = captureFocused ? captureCaret : null;
            window.setTimeout(() => {
                const input = this.listEl?.querySelector<HTMLInputElement>('[data-role="inbox-capture-input"]');
                if (!input) {
                    return;
                }
                input.focus();
                try {
                    const pos = caret ?? input.value.length;
                    input.setSelectionRange(pos, pos);
                } catch {
                    // 某些输入状态下不支持 setSelectionRange，忽略
                }
            }, 0);
        } else if (hadInboxFocusPending) {
            this.inboxFocusPending = false;
        }
    }

    private renderSavedFilters(): void {
        if (!this.savedFiltersEl) {
            return;
        }
        this.savedFiltersEl.replaceChildren();
        if (this.tab !== "task") {
            this.savedFiltersEl.hidden = true;
            return;
        }
        this.savedFiltersEl.hidden = false;
        const t = this.t;
        const saved = this.deps.getSettings().savedFilters;
        if (saved.length > 0) {
            const chips = el("div", "thb-saved__chips");
            for (const filter of saved) {
                const chip = el("span", "thb-saved-chip");
                const apply = el("button", "thb-saved-chip__name", `🔖 ${filter.name}`);
                apply.type = "button";
                apply.dataset.action = "saved-apply";
                apply.dataset.id = filter.id;
                apply.title = `${filter.status} / ${filter.due}${filter.query ? ` / ${filter.query}` : ""}`;
                const del = el("button", "thb-saved-chip__del", "×");
                del.type = "button";
                del.dataset.action = "saved-delete";
                del.dataset.id = filter.id;
                del.title = t("remove", "删除");
                chip.append(apply, del);
                chips.append(chip);
            }
            this.savedFiltersEl.append(chips);
        }
        if (this.filterSaveOpen) {
            const form = el("div", "thb-saved-form");
            const input = el("input", "b3-text-field thb-input thb-saved-form__input");
            input.type = "text";
            input.placeholder = t("savedFilterName", "给当前筛选起个名字…");
            input.maxLength = 40;
            const save = el("button", "thb-mini-btn is-active", t("save", "保存"));
            save.type = "button";
            save.dataset.action = "filter-save-confirm";
            const cancel = el("button", "thb-mini-btn", t("cancel", "取消"));
            cancel.type = "button";
            cancel.dataset.action = "filter-save-cancel";
            form.append(input, save, cancel);
            this.savedFiltersEl.append(form);
            window.setTimeout(() => input.focus(), 0);
        } else {
            const add = el("button", "thb-mini-btn thb-saved-add", `＋ ${t("savedFilterAdd", "保存当前筛选")}`);
            add.type = "button";
            add.dataset.action = "filter-save-open";
            this.savedFiltersEl.append(add);
        }
    }

    private renderBulk(): void {
        if (!this.bulkEl) {
            return;
        }
        this.bulkEl.replaceChildren();
        if (this.tab !== "task" || this.taskView !== "list") {
            this.bulkMenu = null;
            this.bulkEl.hidden = true;
            return;
        }
        this.bulkEl.hidden = false;
        const t = this.t;
        const taskIds = new Set(this.taskRows().map((row) => row.id));
        for (const id of Array.from(this.selected)) {
            if (!taskIds.has(id)) {
                this.selected.delete(id);
            }
        }
        const visible = this.filteredTasks();
        const allSelected = visible.length > 0 && visible.every((row) => this.selected.has(row.id));
        const someSelected = visible.some((row) => this.selected.has(row.id));
        const left = el("label", "thb-bulk__all");
        const allCheck = document.createElement("input");
        allCheck.type = "checkbox";
        allCheck.dataset.role = "bulk-all";
        allCheck.checked = allSelected;
        allCheck.indeterminate = someSelected && !allSelected;
        allCheck.disabled = visible.length === 0;
        left.append(allCheck, el("span", "", this.selected.size > 0
            ? fmt(t("bulkSelected", "已选 {n} 项"), {n: this.selected.size})
            : t("selectAll", "全选")));
        this.bulkEl.append(left);
        if (this.selected.size === 0) {
            this.bulkMenu = null;
        }
        if (this.selected.size > 0) {
            const actions = el("div", "thb-bulk__actions");
            const complete = el("button", "thb-mini-btn", `✓ ${t("bulkComplete", "标记完成")}`);
            complete.type = "button";
            complete.dataset.action = "bulk-complete";

            // 多选菜单：不使用 details/summary，避免思源样式给触发器添加小三角
            const postponeWrap = el("div", "thb-bulk__menu-wrap");
            const postponeTrigger = el("button", `thb-mini-btn thb-bulk__trigger${this.bulkMenu === "postpone" ? " is-open" : ""}`, `⏰ ${t("postpone", "推迟")} ▾`);
            postponeTrigger.type = "button";
            postponeTrigger.dataset.action = "bulk-menu-toggle";
            postponeTrigger.dataset.menu = "postpone";
            postponeTrigger.setAttribute("aria-expanded", String(this.bulkMenu === "postpone"));
            postponeWrap.append(postponeTrigger);
            if (this.bulkMenu === "postpone") {
                const postponeMenu = el("div", "thb-bulk__menu");
                postponeMenu.append(el("div", "thb-bulk__menu-title", t("postponeMenuTitle", "推迟到")));
                for (const [value, label] of [
                    ["day", t("postponeDay", "推迟 1 天")],
                    ["week", t("postponeWeek", "推迟 1 周")],
                    ["month", t("postponeMonth", "推迟 1 个月")],
                    ["custom", t("postponeCustom", "自定义日期")],
                ]) {
                    const btn = el("button", "thb-bulk__menu-item", label);
                    btn.type = "button";
                    btn.dataset.action = "bulk-postpone-set";
                    btn.dataset.postpone = value;
                    postponeMenu.append(btn);
                }
                postponeWrap.append(postponeMenu);
            }

            const priorityWrap = el("div", "thb-bulk__menu-wrap");
            const priorityTrigger = el("button", `thb-mini-btn thb-bulk__trigger${this.bulkMenu === "priority" ? " is-open" : ""}`, `⚑ ${t("priorityLabel", "优先级")} ▾`);
            priorityTrigger.type = "button";
            priorityTrigger.dataset.action = "bulk-menu-toggle";
            priorityTrigger.dataset.menu = "priority";
            priorityTrigger.setAttribute("aria-expanded", String(this.bulkMenu === "priority"));
            priorityWrap.append(priorityTrigger);
            if (this.bulkMenu === "priority") {
                const priorityMenu = el("div", "thb-bulk__menu");
                priorityMenu.append(el("div", "thb-bulk__menu-title", t("bulkPriorityMenuTitle", "设置为")));
                for (const value of [3, 2, 1, 0]) {
                    const btn = el("button", "thb-bulk__menu-item", value === 0 ? t("priorityNone", "无优先级") : priorityText(value, t));
                    btn.type = "button";
                    btn.dataset.action = "bulk-priority-set";
                    btn.dataset.priority = String(value);
                    priorityMenu.append(btn);
                }
                priorityWrap.append(priorityMenu);
            }

            const del = el("button", "thb-mini-btn thb-bulk__delete");
            del.type = "button";
            del.dataset.action = "bulk-delete-open";
            del.title = t("bulkDelete", "删除所选");
            del.innerHTML = `${ICON_TRASH}<span>${t("bulkDelete", "删除所选")}</span>`;
            const clear = el("button", "thb-mini-btn thb-bulk__clear", t("bulkClear", "取消选择"));
            clear.type = "button";
            clear.dataset.action = "bulk-clear";
            actions.append(complete, postponeWrap, priorityWrap, del, clear);
            this.bulkEl.append(actions);
        }
    }

    private checkButton(row: DashboardRow, title: string, disabled = false): HTMLButtonElement {
        const checked = isChecked(row.data, todayISO());
        const button = el("button", "thb-check thb-check--dash");
        button.type = "button";
        button.dataset.action = "toggle";
        button.dataset.id = row.id;
        button.setAttribute("role", "checkbox");
        button.setAttribute("aria-checked", checked ? "true" : "false");
        button.title = title;
        button.setAttribute("aria-label", title);
        button.disabled = disabled || this.busy.has(row.id);
        button.innerHTML = `<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M3.2 8.6l3 3 6.6-7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
        return button;
    }

    private sourceButton(row: DashboardRow): HTMLButtonElement {
        const standalone = row.storage === "standalone";
        const source = el(
            "button",
            `thb-dash__source${standalone ? " is-local" : ""}`,
            row.sourceName || (standalone ? this.t("standaloneTaskSource", "本地任务") : this.t("sourceUnknown", "未知文档")),
        );
        source.type = "button";
        source.dataset.action = "open";
        source.dataset.id = row.id;
        const importedDoc = standalone && Boolean(row.rootID);
        source.title = standalone
            ? (importedDoc
                ? `${this.t("docTaskListSourceHint", "自动收录自文档原生待办列表，点击打开来源文档")}${row.hpath ? `：${row.hpath}` : ""}`
                : this.t("standaloneTaskSourceHint", "仅保存在插件数据中，没有写入任何文档"))
            : `${this.t("openSource", "打开来源文档")}${row.hpath ? `：${row.hpath}` : ""}`;
        return source;
    }

    /**
     * 所有任务视图共用的「来自项目」父任务徽标。
     * 项目本身只存在于设置 projects 中，这里仅根据任务 projectId 关联展示，不复制数据。
     */
    private projectParentBadge(data: ThData, options: {compact?: boolean} = {}): HTMLButtonElement | null {
        const project = taskProject(data, this.deps.getSettings().projects);
        if (!project) {
            return null;
        }
        const node = el(
            "button",
            `thb-badge thb-badge--project thb-badge--parent is-color-${project.color}${options.compact ? " is-compact" : ""}`,
        );
        node.type = "button";
        node.textContent = `↳ ${this.t("fromProject", "来自项目")} · ${project.title}`;
        node.title = fmt(this.t("projectParentBadgeTitle", "来自项目：{title}（点击查看父项目）"), {title: project.title});
        node.dataset.action = "open-project";
        node.dataset.projectId = project.id;
        return node;
    }

    /** 打开并定位到某个父项目；文档内嵌入视图交给总览面板处理。 */
    private openParentProject(projectId: string): void {
        if (!projectId) {
            return;
        }
        if (this.embed) {
            this.deps.openProject?.(projectId);
            return;
        }
        this.focusProject(projectId);
    }

    /** 切换到项目页并滚动高亮父项目卡片（供任务上的「来自项目」与外部入口调用）。 */
    focusProject(projectId: string): void {
        if (!projectId || !this.deps.getSettings().projects.some((project) => project.id === projectId)) {
            return;
        }
        this.activateTab("project");
        window.setTimeout(() => {
            const card = this.listEl?.querySelector<HTMLElement>(`[data-project-card="${CSS.escape(projectId)}"]`);
            if (!card) {
                return;
            }
            card.classList.add("is-parent-focus");
            card.scrollIntoView({behavior: "smooth", block: "center"});
            window.setTimeout(() => card.classList.remove("is-parent-focus"), 1800);
        }, 60);
    }

    private buildTaskTools(row: DashboardRow): HTMLElement {
        const t = this.t;
        const today = todayISO();
        const data = row.data;
        const wrap = el("div", "thb-dash__tools");
        const pending = isTaskPending(data, today);
        if (!data.repeat) {
            const status = taskStatus(data);
            const statusMenu = el("details", `thb-statusmenu thb-statusmenu--${status}`);
            statusMenu.dataset.id = row.id;
            const summary = el("summary", "thb-statusmenu__btn");
            summary.title = t("statusLabel", "状态");
            summary.setAttribute("aria-label", t("statusLabel", "状态"));
            summary.append(statusText(status, t), el("span", "thb-statusmenu__caret", "▾"));
            const menu = el("div", "thb-statusmenu__menu");
            for (const item of STATUSES) {
                const btn = el("button", `thb-statusmenu__item${item === status ? " is-active" : ""}`, statusText(item, t));
                btn.type = "button";
                btn.dataset.action = "row-status-set";
                btn.dataset.id = row.id;
                btn.dataset.status = item;
                menu.append(btn);
            }
            statusMenu.append(summary, menu);
            wrap.append(statusMenu);
        }
        if (pending) {
            const customMinutes = data.pomodoroFocusMinutes;
            const focus = el("button", "thb-quick-btn thb-focus-btn", customMinutes
                ? `🍅 ${t("pomodoroFocus", "专注")} ${customMinutes}′`
                : `🍅 ${t("pomodoroFocus", "专注")}`);
            focus.type = "button";
            focus.dataset.action = "pomodoro-focus";
            focus.dataset.id = row.id;
            focus.title = customMinutes
                ? fmt(t("pomodoroFocusHintCustom", "用番茄钟专注这个任务（单次 {n} 分钟）"), {n: customMinutes})
                : t("pomodoroFocusHint", "用番茄钟专注这个任务");
            wrap.append(focus);
            const postpone = el("details", "thb-actionmenu thb-postponemenu");
            const postponeSummary = el("summary", "thb-actionmenu__btn");
            postponeSummary.title = t("postpone", "推迟");
            postponeSummary.setAttribute("aria-label", t("postpone", "推迟"));
            postponeSummary.append(`⏰ ${t("postpone", "推迟")}`, el("span", "thb-actionmenu__caret", "▾"));
            const postponeMenu = el("div", "thb-actionmenu__menu");
            const options: [string, string][] = [
                ["day", t("postponeDay", "推迟 1 天")],
                ["week", t("postponeWeek", "推迟 1 周")],
                ["month", t("postponeMonth", "推迟 1 个月")],
                ["custom", t("postponeCustom", "自定义日期")],
            ];
            for (const [value, label] of options) {
                const btn = el("button", "thb-actionmenu__item", label);
                btn.type = "button";
                btn.dataset.action = "row-postpone-set";
                btn.dataset.id = row.id;
                btn.dataset.postpone = value;
                postponeMenu.append(btn);
            }
            postpone.append(postponeSummary, postponeMenu);
            wrap.append(postpone);
        }
        const del = el("button", "thb-quick-btn thb-quick-btn--danger thb-quick-btn--icon thb-delete-icon");
        del.type = "button";
        del.dataset.action = "delete-row-open";
        del.dataset.id = row.id;
        del.title = t("deleteRowAriaTask", "删除任务");
        del.setAttribute("aria-label", t("deleteRowAriaTask", "删除任务"));
        del.innerHTML = ICON_TRASH;
        wrap.append(del);
        return wrap;
    }

    /* ------------------------------------------------------------------ */
    /* v0.13 项目管理                                                      */
    /* ------------------------------------------------------------------ */

    private projectStatusText(status: ProjectStatus): string {
        const t = this.t;
        return status === "paused"
            ? t("projectStatusPaused", "已暂停")
            : status === "done"
                ? t("projectStatusDone", "已完成")
                : t("projectStatusActive", "进行中");
    }

    private projectDueInfo(project: ThProject, today: ISODate): {text: string; tone: string} {
        const t = this.t;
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

    private makeMilestoneRow(milestone?: ProjectMilestone): HTMLElement {
        const t = this.t;
        const row = el("div", "thb-project-ms-row");
        row.dataset.projectMsRow = "1";
        row.dataset.milestoneId = milestone?.id ?? `ms_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.className = "thb-project-ms-row__check";
        checkbox.dataset.msDone = "1";
        checkbox.checked = Boolean(milestone?.done);
        checkbox.title = t("projectMilestoneDone", "里程碑已完成");
        const title = document.createElement("input");
        title.type = "text";
        title.className = "b3-text-field thb-project-ms-row__title";
        title.dataset.msTitle = "1";
        title.maxLength = 80;
        title.value = milestone?.title ?? "";
        title.placeholder = t("projectMilestonePlaceholder", "里程碑名称，如：完成初稿");
        const due = document.createElement("input");
        due.type = "date";
        due.className = "b3-text-field thb-project-ms-row__due";
        due.dataset.msDue = "1";
        due.value = milestone?.due ?? "";
        due.title = t("projectMilestoneDue", "里程碑截止日期");
        const remove = el("button", "thb-project-ms-row__remove", "×");
        remove.type = "button";
        remove.dataset.action = "project-ms-remove";
        remove.title = t("delete", "删除");
        remove.setAttribute("aria-label", t("delete", "删除"));
        row.append(checkbox, title, due, remove);
        return row;
    }

    private buildProjectEditor(project: ThProject | undefined): HTMLElement {
        const t = this.t;
        const today = todayISO();
        const isNew = !project;
        const settings = this.deps.getSettings();
        const draft = project ?? createProject(
            {
                title: "",
                color: PROJECT_COLORS[(settings.projects.length || 0) % PROJECT_COLORS.length],
            },
            today,
            this.projectNewId || createProject({title: ""}, today).id,
        );
        const editor = el("section", "thb-project-editor");
        editor.dataset.projectEditor = "1";

        const head = el("div", "thb-project-editor__head");
        const headText = el("div", "thb-project-editor__heading");
        headText.append(
            el("div", "thb-project-editor__eyebrow", isNew ? t("projectNewEyebrow", "NEW PROJECT") : t("projectEditEyebrow", "EDIT PROJECT")),
            el("h3", "thb-project-editor__title", isNew ? t("projectNewTitle", "新建项目") : t("projectEditTitle", "编辑项目")),
        );
        const close = el("button", "thb-project-editor__close", "×");
        close.type = "button";
        close.dataset.action = "project-cancel-edit";
        close.title = t("cancel", "取消");
        close.setAttribute("aria-label", t("cancel", "取消"));
        head.append(headText, close);
        editor.append(head);

        const grid = el("div", "thb-project-editor__grid");

        const titleField = el("label", "thb-project-field thb-project-field--wide");
        titleField.append(el("span", "thb-project-field__label", t("projectNameLabel", "项目名称")));
        const titleInput = document.createElement("input");
        titleInput.type = "text";
        titleInput.className = "b3-text-field thb-project-field__input";
        titleInput.dataset.projectField = "title";
        titleInput.maxLength = 80;
        titleInput.placeholder = t("projectNamePlaceholder", "例如：官网改版、年度体检、季度汇报");
        titleInput.value = draft.title;
        titleInput.autocomplete = "off";
        titleField.append(titleInput);
        grid.append(titleField);

        const dueField = el("label", "thb-project-field");
        dueField.append(el("span", "thb-project-field__label", t("projectDueLabel", "项目截止日期")));
        const dueInput = document.createElement("input");
        dueInput.type = "date";
        dueInput.className = "b3-text-field thb-project-field__input";
        dueInput.dataset.projectField = "due";
        dueInput.value = draft.due ?? "";
        dueField.append(dueInput);
        grid.append(dueField);

        const statusField = el("label", "thb-project-field");
        statusField.append(el("span", "thb-project-field__label", t("projectStatusLabel", "项目状态")));
        const statusSelect = document.createElement("select");
        statusSelect.className = "b3-select thb-project-field__input";
        statusSelect.dataset.projectField = "status";
        for (const status of ["active", "paused", "done"] as ProjectStatus[]) {
            const option = el("option", "", this.projectStatusText(status));
            option.value = status;
            statusSelect.append(option);
        }
        statusSelect.value = draft.status;
        statusField.append(statusSelect);
        grid.append(statusField);

        const colorField = el("div", "thb-project-field thb-project-field--wide");
        colorField.append(el("span", "thb-project-field__label", t("projectColorLabel", "项目颜色")));
        const colorRow = el("div", "thb-project-colors");
        const colorInput = document.createElement("input");
        colorInput.type = "hidden";
        colorInput.dataset.projectField = "color";
        colorInput.value = draft.color;
        for (const color of PROJECT_COLORS) {
            const swatch = el("button", `thb-project-swatch is-color-${color}${draft.color === color ? " is-active" : ""}`);
            swatch.type = "button";
            swatch.dataset.action = "project-color";
            swatch.dataset.color = color;
            swatch.setAttribute("aria-pressed", draft.color === color ? "true" : "false");
            swatch.title = t(`projectColor_${color}`, color);
            swatch.setAttribute("aria-label", t(`projectColor_${color}`, color));
            colorRow.append(swatch);
        }
        colorField.append(colorRow, colorInput);
        grid.append(colorField);

        const descField = el("label", "thb-project-field thb-project-field--wide");
        descField.append(el("span", "thb-project-field__label", t("projectDescLabel", "项目说明")));
        const descInput = document.createElement("textarea");
        descInput.className = "b3-text-field thb-project-field__textarea";
        descInput.dataset.projectField = "description";
        descInput.rows = 2;
        descInput.maxLength = 500;
        descInput.placeholder = t("projectDescPlaceholder", "一句话说明项目目标或范围（可选）");
        descInput.value = draft.description ?? "";
        descField.append(descInput);
        grid.append(descField);

        editor.append(grid);

        const msSection = el("div", "thb-project-editor__ms");
        const msHead = el("div", "thb-project-ms-head");
        const msTitle = el("div", "thb-project-ms-head__title");
        msTitle.append(
            el("span", "thb-project-field__label", t("projectMilestonesLabel", "里程碑")),
            el("span", "thb-project-ms-head__hint", t("projectMilestonesHint", "把项目拆成几个关键节点，可选日期")),
        );
        const msAdd = el("button", "thb-project-ms-add", `＋ ${t("projectMilestoneAdd", "添加里程碑")}`);
        msAdd.type = "button";
        msAdd.dataset.action = "project-ms-add";
        msHead.append(msTitle, msAdd);
        msSection.append(msHead);
        const msList = el("div", "thb-project-ms-list");
        msList.dataset.projectMsList = "1";
        if (draft.milestones.length > 0) {
            for (const milestone of draft.milestones) {
                msList.append(this.makeMilestoneRow(milestone));
            }
        } else if (isNew) {
            msList.append(this.makeMilestoneRow());
        }
        msSection.append(msList);
        editor.append(msSection);

        const actions = el("div", "thb-project-editor__actions");
        const cancel = el("button", "thb-project-btn", t("cancel", "取消"));
        cancel.type = "button";
        cancel.dataset.action = "project-cancel-edit";
        const save = el("button", "thb-project-btn thb-project-btn--primary", `✓ ${t("projectSave", "保存项目")}`);
        save.type = "button";
        save.dataset.action = "project-save";
        actions.append(cancel, save);
        editor.append(actions);
        return editor;
    }

    private buildProjectCard(project: ThProject, today: ISODate, inbox = false): HTMLElement {
        const t = this.t;
        const statsRows = inbox
            ? this.rows.map((row) => (row.data.kind === "task" && !row.data.projectId
                ? {id: row.id, data: {...row.data, projectId: project.id}}
                : row))
            : this.rows;
        const stats = projectStats(project.id, statsRows, today);
        const ms = milestoneProgress(project);
        const dueInfo = this.projectDueInfo(project, today);
        const card = el(
            "article",
            `thb-project-card is-color-${project.color} is-${project.status}${inbox ? " is-inbox" : ""}`,
        );
        card.dataset.projectCard = project.id;

        const head = el("div", "thb-project-card__head");
        const identity = el("div", "thb-project-card__identity");
        identity.dataset.action = "project-open-detail";
        identity.dataset.projectId = project.id;
        identity.tabIndex = 0;
        identity.setAttribute("role", "button");
        identity.title = t("projectOpenDetailHint", "点击查看项目详情与时间线");
        const icon = el("div", "thb-project-card__icon", inbox ? "📥" : "📁");
        const titleWrap = el("div", "thb-project-card__titlewrap");
        const titleLine = el("div", "thb-project-card__titleline");
        titleLine.append(el("h4", "thb-project-card__title", project.title));
        if (inbox) {
            const defaultPill = el("span", "thb-project-pill is-default", t("inboxProjectDefaultBadge", "默认项目"));
            defaultPill.title = t("inboxProjectDefaultHint", "未指定项目的任务默认归入收件箱");
            titleLine.append(defaultPill, el("span", "thb-project-pill is-active", this.projectStatusText(project.status)));
        } else {
            const parentTag = el("span", "thb-project-parent-pill", `↳ ${t("projectParentBadge", "父任务")}`);
            parentTag.title = t("projectParentHint", "项目就是父任务，下面的任务都是它的子任务");
            const pill = el("span", `thb-project-pill is-${project.status}`, this.projectStatusText(project.status));
            titleLine.append(parentTag, pill);
        }
        titleWrap.append(titleLine);
        const description = inbox
            ? (project.description || t("inboxProjectDesc", "未归入其他项目的任务先放这里，可随时移入具体项目。"))
            : project.description;
        if (description) {
            titleWrap.append(el("p", "thb-project-card__desc", description));
        }
        identity.append(icon, titleWrap);

        if (!inbox) {
            const tools = el("div", "thb-project-card__tools");
            const statusBtn = el("button", "thb-project-tool", project.status === "active"
                ? `⏸ ${t("projectPause", "暂停")}`
                : project.status === "paused"
                    ? `▶ ${t("projectResume", "继续")}`
                    : `↻ ${t("projectReopen", "重新开始")}`);
            statusBtn.type = "button";
            statusBtn.dataset.action = "project-status";
            statusBtn.dataset.projectId = project.id;
            const editBtn = el("button", "thb-project-tool", `✎ ${t("edit", "编辑")}`);
            editBtn.type = "button";
            editBtn.dataset.action = "project-edit";
            editBtn.dataset.projectId = project.id;
            const deleteBtn = el("button", "thb-project-tool thb-project-tool--danger", "🗑");
            deleteBtn.type = "button";
            deleteBtn.dataset.action = "project-delete";
            deleteBtn.dataset.projectId = project.id;
            deleteBtn.title = t("deleteProject", "删除项目");
            deleteBtn.setAttribute("aria-label", t("deleteProject", "删除项目"));
            tools.append(statusBtn, editBtn, deleteBtn);
            head.append(identity, tools);
        } else {
            head.append(identity);
        }
        card.append(head);

        if (!inbox && this.projectConfirmDeleteId === project.id) {
            const confirm = el("div", "thb-project-confirm");
            confirm.append(el("span", "thb-project-confirm__text", t("projectDeleteConfirm", "删除这个项目？关联任务会保留并移出项目。")));
            const ok = el("button", "thb-project-btn thb-project-btn--danger", t("projectDeleteOk", "确认删除"));
            ok.type = "button";
            ok.dataset.action = "project-delete-confirm";
            ok.dataset.projectId = project.id;
            const cancel = el("button", "thb-project-btn", t("cancel", "取消"));
            cancel.type = "button";
            cancel.dataset.action = "project-delete-cancel";
            confirm.append(ok, cancel);
            card.append(confirm);
        }

        const facts = el("div", "thb-project-card__facts");
        if (inbox) {
            facts.append(el("span", "thb-project-fact", `📥 ${fmt(t("inboxProjectOpen", "{n} 项待整理"), {n: stats.open})}`));
        } else {
            facts.append(el("span", `thb-project-fact thb-project-fact--${dueInfo.tone}`, `📅 ${dueInfo.text}`));
            if (ms.total > 0) {
                facts.append(el("span", "thb-project-fact", `◆ ${ms.done}/${ms.total} ${t("projectMilestoneUnit", "里程碑")}`));
            }
        }
        if (stats.focusMinutes > 0 || stats.pomodoros > 0) {
            const focus = stats.focusMinutes > 0 ? minutesText(stats.focusMinutes, t) : `${stats.pomodoros}`;
            facts.append(el("span", "thb-project-fact thb-project-fact--focus", `🍅 ${focus}`));
        }
        card.append(facts);

        const progress = el("div", "thb-project-progress");
        const progressHead = el("div", "thb-project-progress__head");
        progressHead.append(
            el("span", "thb-project-progress__label", t("projectProgressLabel", "任务完成进度")),
            el("strong", "thb-project-progress__percent", `${stats.percent}%`),
        );
        const bar = el("div", "thb-project-progress__bar");
        bar.setAttribute("role", "progressbar");
        bar.setAttribute("aria-valuemin", "0");
        bar.setAttribute("aria-valuemax", "100");
        bar.setAttribute("aria-valuenow", String(stats.percent));
        const fill = el("div", "thb-project-progress__fill");
        fill.style.width = `${Math.max(0, Math.min(100, stats.percent))}%`;
        bar.append(fill);
        const progressMeta = el("div", "thb-project-progress__meta");
        if (stats.total === 0) {
            progressMeta.append(el("span", "thb-project-progress__hint", inbox
                ? t("inboxProjectNoTasksHint", "收件箱是空的，在下面记一条任务")
                : t("projectNoTasksHint", "还没有任务，在下面添加第一条")));
        } else {
            progressMeta.append(el("span", "", fmt(t("projectTaskDone", "{done}/{total} 任务完成"), {
                done: stats.done,
                total: stats.total - stats.cancelled,
            })));
            if (stats.open > 0) {
                progressMeta.append(el("span", "", fmt(t("projectTaskOpen", "{n} 项待办"), {n: stats.open})));
            }
            if (stats.overdue > 0) {
                progressMeta.append(el("span", "is-overdue", fmt(t("projectTaskOverdue", "⚠ {n} 项逾期"), {n: stats.overdue})));
            }
            if (stats.openEstimateMinutes > 0) {
                progressMeta.append(el("span", "", `⏱ ${t("projectOpenEstimate", "待办预计")} ${minutesText(stats.openEstimateMinutes, t)}`));
            }
        }
        progress.append(progressHead, bar, progressMeta);
        card.append(progress);

        if (project.milestones.length > 0) {
            const msWrap = el("div", "thb-project-card__milestones");
            const preview = project.milestones.slice(0, 5);
            for (const item of preview) {
                const chip = el("span", `thb-project-ms-chip${item.done ? " is-done" : ""}`);
                chip.append(document.createTextNode(`${item.done ? "✓" : "○"} ${item.title}`));
                if (item.due) {
                    chip.title = `${t("projectMilestoneDue", "里程碑截止日期")}：${shortDate(item.due)}`;
                    chip.append(el("em", "thb-project-ms-chip__due", shortDate(item.due)));
                }
                msWrap.append(chip);
            }
            if (project.milestones.length > preview.length) {
                msWrap.append(el("span", "thb-project-ms-chip is-more", `+${project.milestones.length - preview.length}`));
            }
            card.append(msWrap);
        }

        const linked = this.rows.filter((row) => row.data.kind === "task"
            && (inbox ? !row.data.projectId : row.data.projectId === project.id));
        const openTasks = linked
            .filter((row) => isTaskPending(row.data, today))
            .sort((a, b) => (a.data.due || "9999-12-31").localeCompare(b.data.due || "9999-12-31")
                || (b.data.priority ?? 0) - (a.data.priority ?? 0)
                || a.data.title.localeCompare(b.data.title));
        const tasksBox = el("div", "thb-project-tasks");
        const tasksHead = el("div", "thb-project-tasks__head");
        const collapsed = this.projectCollapsed.has(project.id);
        tasksHead.append(
            el("span", "thb-project-tasks__title", t("projectTasksTitle", "子任务")),
            el("span", "thb-project-tasks__count", String(openTasks.length)),
            el("span", "thb-project-tasks__hint", t("projectChildrenHint", "项目即父任务")),
        );
        if (openTasks.length > 0) {
            const toggle = el("button", "thb-project-tasks__toggle", collapsed
                ? `${fmt(t("projectExpandTasks", "展开全部 {n} 项"), {n: openTasks.length})} ▾`
                : `${t("projectCollapseTasks", "收起任务")} ▴`);
            toggle.type = "button";
            toggle.dataset.action = "project-tasks-toggle";
            toggle.dataset.projectId = project.id;
            toggle.setAttribute("aria-expanded", String(!collapsed));
            toggle.title = collapsed
                ? fmt(t("projectExpandTasks", "展开全部 {n} 项"), {n: openTasks.length})
                : t("projectCollapseTasks", "收起任务");
            tasksHead.append(toggle);
        }
        tasksBox.append(tasksHead);
        if (openTasks.length === 0) {
            tasksBox.append(el("div", "thb-project-tasks__empty", stats.done > 0
                ? t("projectAllTasksDone", "太棒了，项目里的待办任务已全部完成 🎉")
                : t("projectNoTasks", "还没有待办任务")));
        } else if (!collapsed) {
            const taskList = el("div", "thb-project-tasklist");
            for (const row of openTasks) {
                const data = row.data;
                const item = el("div", "thb-project-task");
                item.append(this.checkButton(row, t("markDone", "标记完成")));
                const title = el("button", "thb-project-task__title", data.title || t("unnamedTask", "未命名任务"));
                title.type = "button";
                title.dataset.action = "open";
                title.dataset.id = row.id;
                title.title = row.storage === "standalone"
                    ? t("standaloneTaskSourceHint", "仅保存在插件数据中，没有写入任何文档")
                    : t("openSource", "打开来源文档");
                item.append(title);
                if (data.due) {
                    const due = el("span", `thb-project-task__due${data.due < today ? " is-overdue" : data.due === today ? " is-today" : ""}`,
                        data.due < today ? `📅 ${dueText(data.due, today, t)}` : `📅 ${shortDate(data.due)}`);
                    item.append(due);
                }
                if (data.priority && data.priority > 0) {
                    item.append(badge(`thb-badge--priority is-p${data.priority}`, priorityText(data.priority, t)));
                }
                const focus = el("button", "thb-project-task__icon", "🍅");
                focus.type = "button";
                focus.dataset.action = "pomodoro-focus";
                focus.dataset.id = row.id;
                focus.title = t("pomodoroFocusHint", "用番茄钟专注这个任务");
                if (!inbox) {
                    const unlink = el("button", "thb-project-task__icon thb-project-task__icon--muted", "×");
                    unlink.type = "button";
                    unlink.dataset.action = "project-unlink-task";
                    unlink.dataset.id = row.id;
                    unlink.title = t("projectUnlinkTask", "移出项目");
                    item.append(focus, unlink);
                } else {
                    item.append(focus);
                }
                taskList.append(item);
            }
            tasksBox.append(taskList);
        }
        card.append(tasksBox);

        const quick = el("div", "thb-project-quick");
        const quickInput = document.createElement("input");
        quickInput.type = "text";
        quickInput.className = "b3-text-field thb-project-quick__input";
        quickInput.dataset.role = "project-quick-input";
        quickInput.dataset.projectId = project.id;
        quickInput.maxLength = 200;
        quickInput.autocomplete = "off";
        quickInput.placeholder = inbox
            ? t("inboxProjectQuickPlaceholder", "＋ 记一条任务到收件箱，回车添加…")
            : t("projectQuickPlaceholder", "＋ 在本项目新增任务，回车添加…");
        quickInput.setAttribute("aria-label", quickInput.placeholder);
        const quickBtn = el("button", "thb-project-quick__btn", t("add", "添加"));
        quickBtn.type = "button";
        quickBtn.dataset.action = "project-quick-add";
        quickBtn.dataset.projectId = project.id;
        quick.append(quickInput, quickBtn);
        card.append(quick);
        card.addEventListener("click", (event) => {
            const node = event.target as HTMLElement | null;
            if (!node || node.closest("button, input, select, textarea, a, [data-action]")) {
                return;
            }
            this.openProjectDetail(project.id);
        });
        return card;
    }

    private openProjectDetail(projectId: string): void {
        if (!projectId) {
            return;
        }
        const exists = projectId === INBOX_PROJECT_ID
            || this.deps.getSettings().projects.some((project) => project.id === projectId);
        if (!exists) {
            return;
        }
        this.projectDetailId = projectId;
        this.projectEditorId = null;
        this.projectConfirmDeleteId = null;
        if (this.listEl) {
            this.listEl.scrollTop = 0;
        }
        this.render();
        this.listEl?.scrollIntoView({block: "start", behavior: "smooth"});
    }

    private buildProjectDetail(project: ThProject, today: ISODate, inbox: boolean): HTMLElement {
        const t = this.t;
        const statsRows = inbox
            ? this.rows.map((row) => (row.data.kind === "task" && !row.data.projectId
                ? {id: row.id, data: {...row.data, projectId: project.id}}
                : row))
            : this.rows;
        const stats = projectStats(project.id, statsRows, today);
        const ms = milestoneProgress(project);
        const dueInfo = this.projectDueInfo(project, today);
        const linked = this.rows.filter((row) => row.data.kind === "task"
            && (inbox ? !row.data.projectId : row.data.projectId === project.id));
        const doingCount = linked.filter((row) => isTaskPending(row.data, today) && row.data.status === "doing").length;
        const todoCount = Math.max(0, stats.open - doingCount);

        type DetailEvent = {
            date: ISODate;
            op: ThLogOp;
            rowId: string;
            title: string;
            from?: string;
            to?: string;
            order: number;
        };
        const events: DetailEvent[] = [];
        let order = 0;
        for (const row of linked) {
            const data = row.data;
            const taskTitle = data.title || t("unnamedTask", "未命名任务");
            const log = data.log ?? [];
            let hasDoneLog = false;
            for (const entry of log) {
                if (entry.op === "complete" || entry.op === "checkin" || (entry.op === "status" && entry.to === "done")) {
                    hasDoneLog = true;
                }
                events.push({
                    date: entry.d,
                    op: entry.op,
                    rowId: row.id,
                    title: taskTitle,
                    from: entry.from,
                    to: entry.to,
                    order: order++,
                });
            }
            if (data.created && !log.some((entry) => entry.op === "create")) {
                events.push({date: data.created, op: "create", rowId: row.id, title: taskTitle, order: order++});
            }
            const finishedDone = data.status === "done" || (data.done && !data.repeat);
            if (finishedDone && data.doneAt && !hasDoneLog) {
                events.push({date: data.doneAt, op: "complete", rowId: row.id, title: taskTitle, order: order++});
            }
        }
        events.sort((a, b) => b.date.localeCompare(a.date) || b.order - a.order);

        const completionCounts = new Map<ISODate, number>();
        for (const event of events) {
            const isDoneEvent = event.op === "complete" || event.op === "checkin"
                || (event.op === "status" && event.to === "done");
            if (isDoneEvent) {
                completionCounts.set(event.date, (completionCounts.get(event.date) ?? 0) + 1);
            }
        }

        const detail = el("div", "thb-project-detail");
        const topbar = el("div", "thb-project-detail__topbar");
        const back = el("button", "thb-project-btn thb-project-detail__back", `← ${t("projectDetailBack", "返回项目列表")}`);
        back.type = "button";
        back.dataset.action = "project-detail-back";
        topbar.append(back);
        if (!inbox) {
            const edit = el("button", "thb-project-btn", `✎ ${t("projectDetailEdit", "编辑项目")}`);
            edit.type = "button";
            edit.dataset.action = "project-edit";
            edit.dataset.projectId = project.id;
            topbar.append(edit);
        }
        detail.append(topbar);

        const hero = el("section", `thb-project-detail__hero is-color-${project.color}`);
        const heroMain = el("div", "thb-project-detail__hero-main");
        const heroTitleLine = el("div", "thb-project-detail__titleline");
        heroTitleLine.append(el("h3", "thb-project-detail__title", inbox ? `📥 ${project.title}` : `📁 ${project.title}`));
        if (inbox) {
            heroTitleLine.append(
                el("span", "thb-project-pill is-default", t("inboxProjectDefaultBadge", "默认项目")),
                el("span", "thb-project-pill is-active", this.projectStatusText(project.status)),
            );
        } else {
            heroTitleLine.append(el("span", `thb-project-pill is-${project.status}`, this.projectStatusText(project.status)));
        }
        const description = inbox
            ? (project.description || t("inboxProjectDesc", "未归入其他项目的任务先放这里，可随时移入具体项目。"))
            : project.description;
        heroMain.append(heroTitleLine);
        if (description) {
            heroMain.append(el("p", "thb-project-detail__desc", description));
        }
        const facts = el("div", "thb-project-card__facts thb-project-detail__facts");
        if (inbox) {
            facts.append(el("span", "thb-project-fact", `📥 ${fmt(t("inboxProjectOpen", "{n} 项待整理"), {n: stats.open})}`));
        } else {
            facts.append(el("span", `thb-project-fact thb-project-fact--${dueInfo.tone}`, `📅 ${dueInfo.text}`));
            facts.append(el("span", "thb-project-fact", `🗓 ${fmt(t("projectDetailCreated", "创建于 {date}"), {date: shortDate(project.createdAt)})}`));
            if (ms.total > 0) {
                facts.append(el("span", "thb-project-fact", `◆ ${ms.done}/${ms.total} ${t("projectMilestoneUnit", "里程碑")}`));
            }
        }
        if (stats.focusMinutes > 0 || stats.pomodoros > 0) {
            const focus = stats.focusMinutes > 0 ? minutesText(stats.focusMinutes, t) : `${stats.pomodoros}`;
            facts.append(el("span", "thb-project-fact thb-project-fact--focus", `🍅 ${focus}`));
        }
        heroMain.append(facts);
        const progress = el("div", "thb-project-detail__progress");
        const pct = el("div", "thb-project-detail__percent");
        pct.append(
            el("strong", "", `${stats.percent}%`),
            el("span", "", t("projectProgressLabel", "任务完成进度")),
        );
        const bar = el("div", "thb-project-detail__bar");
        bar.setAttribute("role", "img");
        bar.setAttribute("aria-label", `${t("projectStatDone", "已完成")} ${stats.done} / ${t("projectStatTotal", "全部任务")} ${stats.total}`);
        const addBarSegment = (count: number, tone: string): void => {
            if (count <= 0) {
                return;
            }
            const segment = el("span", `thb-project-detail__bar-seg is-${tone}`);
            segment.style.flex = `${count} 1 0`;
            bar.append(segment);
        };
        addBarSegment(stats.done, "done");
        addBarSegment(doingCount, "doing");
        addBarSegment(todoCount, "todo");
        addBarSegment(stats.cancelled, "cancelled");
        if (!bar.childElementCount) {
            bar.append(el("span", "thb-project-detail__bar-seg is-empty"));
        }
        const breakdown = el("div", "thb-project-detail__breakdown");
        const addBreakItem = (tone: string, label: string, count: number): void => {
            const item = el("span", `thb-project-detail__breakdown-item is-${tone}`);
            item.append(el("i", "thb-project-detail__breakdown-dot"), document.createTextNode(`${label} ${count}`));
            breakdown.append(item);
        };
        addBreakItem("done", t("projectStatDone", "已完成"), stats.done);
        addBreakItem("doing", statusText("doing", t), doingCount);
        addBreakItem("todo", statusText("todo", t), todoCount);
        if (stats.cancelled > 0) {
            addBreakItem("cancelled", statusText("cancelled", t), stats.cancelled);
        }
        progress.append(pct, bar, breakdown);
        hero.append(heroMain, progress);
        detail.append(hero);

        const layout = el("div", "thb-project-detail__layout");

        // GitHub 风格近 12 周完成动态：月份、星期标识，格子随宽度均匀铺开
        const activityCard = el("section", "thb-project-panel thb-project-heatcard");
        const heatHead = el("div", "thb-project-panel__head");
        const heatMeta = el("div", "thb-project-heat-meta");
        const heatLegend = el("div", "thb-project-heatmap__legend");
        heatLegend.append(el("span", "", t("projectHeatmapLess", "少")));
        for (let level = 0; level <= 4; level++) {
            heatLegend.append(el("span", `thb-project-heatmap__cell is-level-${level}`));
        }
        heatLegend.append(el("span", "", t("projectHeatmapMore", "多")));
        heatMeta.append(el("span", "thb-project-panel__hint", t("projectHeatmapRange", "近 12 周")), heatLegend);
        heatHead.append(el("h4", "thb-project-panel__title", t("projectHeatmapTitle", "完成动态")), heatMeta);
        const heatWrap = el("div", "thb-project-heatmap");
        const heatMonths = el("div", "thb-project-heatmap__months");
        const heatGrid = el("div", "thb-project-heatmap__grid");
        const heatWeekdays = el("div", "thb-project-heatmap__weekdays");
        const weekdayNames = t("weekdaysShort", "一,二,三,四,五,六,日").split(",");
        for (let d = 0; d < 7; d++) {
            heatWeekdays.append(el("span", "", d === 0 || d === 2 || d === 4 ? (weekdayNames[d] ?? "").trim() : ""));
        }
        const heatWeeks = el("div", "thb-project-heatmap__weeks");
        const thisWeekStart = addDays(today, -(weekdayISO(today) - 1));
        const heatStart = addDays(thisWeekStart, -7 * 11);
        const maxCount = Math.max(1, ...Array.from(completionCounts.values()));
        const monthLabel = (date: ISODate): string => {
            const [year, month] = date.split("-").map(Number);
            try {
                return new Intl.DateTimeFormat(undefined, {month: "short"}).format(new Date(year, month - 1, 1));
            } catch {
                return `${month}月`;
            }
        };
        let lastMonth = "";
        for (let w = 0; w < 12; w++) {
            const weekStart = addDays(heatStart, w * 7);
            const monthKey = weekStart.slice(0, 7);
            heatMonths.append(el("span", "thb-project-heatmap__month", monthKey === lastMonth ? "" : monthLabel(weekStart)));
            lastMonth = monthKey;
            const col = el("div", "thb-project-heatmap__week");
            for (let d = 0; d < 7; d++) {
                const date = addDays(heatStart, w * 7 + d);
                const count = completionCounts.get(date) ?? 0;
                const level = count === 0 ? 0 : Math.max(1, Math.min(4, Math.ceil((count / maxCount) * 4)));
                const cell = el("span", `thb-project-heatmap__cell is-level-${level}${date > today ? " is-future" : ""}`);
                cell.title = `${date} · ${fmt(t("projectHeatmapCellTip", "完成 {n} 项任务"), {n: count})}`;
                col.append(cell);
            }
            heatWeeks.append(col);
        }
        heatGrid.append(heatWeekdays, heatWeeks);
        heatWrap.append(heatMonths, heatGrid);
        activityCard.append(heatHead, heatWrap);
        layout.append(activityCard);

        // 项目时间线：按日期分组展示任务完成、创建、延期、专注等动态
        const timelineCard = el("section", "thb-project-panel thb-project-timeline");
        const timelineHead = el("div", "thb-project-panel__head");
        timelineHead.append(
            el("h4", "thb-project-panel__title", t("projectTimelineTitle", "项目时间线")),
            el("span", "thb-project-panel__hint", fmt(t("projectTimelineCount", "{n} 条动态"), {n: events.length})),
        );
        const timelineBody = el("div", "thb-timeline");
        const maxShown = 120;
        const shownEvents = events.slice(0, maxShown);
        const grouped = new Map<ISODate, DetailEvent[]>();
        for (const event of shownEvents) {
            const list = grouped.get(event.date) ?? [];
            list.push(event);
            grouped.set(event.date, list);
        }
        const describe = (event: DetailEvent): {icon: string; tone: string; verb: string; detail?: string} => {
            const statusLabel = (value?: string): string => {
                if (value === "todo" || value === "doing" || value === "done" || value === "cancelled") {
                    return statusText(value, t);
                }
                return value ?? "";
            };
            if (event.op === "complete" || event.op === "checkin") {
                return {
                    icon: "✓",
                    tone: "done",
                    verb: t("timelineComplete", "完成了任务"),
                    detail: event.to && isValidISO(event.to) && event.to !== event.from
                        ? fmt(t("timelineNextDue", "下次：{date}"), {date: shortDate(event.to)})
                        : undefined,
                };
            }
            if (event.op === "uncomplete" || event.op === "uncheckin") {
                return {icon: "↺", tone: "muted", verb: t("timelineUncomplete", "取消了完成")};
            }
            if (event.op === "create") {
                return {icon: "✨", tone: "accent", verb: t("timelineCreate", "创建了任务")};
            }
            if (event.op === "postpone") {
                const detail = event.to
                    ? event.from && isValidISO(event.from)
                        ? `${shortDate(event.from)} → ${shortDate(event.to)}`
                        : fmt(t("timelinePostponeTo", "推迟到 {date}"), {date: shortDate(event.to)})
                    : undefined;
                return {icon: "⏰", tone: "warn", verb: t("timelinePostpone", "推迟了截止日期"), detail};
            }
            if (event.op === "focus") {
                return {
                    icon: "🍅",
                    tone: "focus",
                    verb: t("timelineFocus", "完成一次专注"),
                    detail: event.to ? fmt(t("timelineFocusMinutes", "{n} 分钟"), {n: event.to}) : undefined,
                };
            }
            if (event.op === "status") {
                return {
                    icon: "🚩",
                    tone: event.to === "done" ? "done" : event.to === "cancelled" ? "muted" : "accent",
                    verb: event.to === "done" ? t("timelineComplete", "完成了任务") : t("timelineStatus", "修改了任务状态"),
                    detail: event.to === "done" ? undefined : statusLabel(event.to),
                };
            }
            if (event.op === "progress") {
                return {
                    icon: "＋",
                    tone: "done",
                    verb: t("timelineProgress", "更新了进度"),
                    detail: event.from && event.to ? `${event.from} → ${event.to}` : event.to,
                };
            }
            if (event.op === "skip") {
                return {icon: "⏭", tone: "warn", verb: t("timelineSkip", "跳过了本次")};
            }
            if (event.op === "unskip") {
                return {icon: "⏮", tone: "muted", verb: t("timelineUnskip", "恢复了本次")};
            }
            if (event.op === "pause") {
                return {icon: "⏸", tone: "warn", verb: t("timelinePause", "暂停了任务")};
            }
            if (event.op === "resume") {
                return {icon: "▶", tone: "accent", verb: t("timelineResume", "恢复了任务")};
            }
            if (event.op === "edit") {
                return {icon: "✎", tone: "muted", verb: t("timelineEdit", "修改了任务设置")};
            }
            return {icon: "•", tone: "muted", verb: t("timelineUpdate", "更新了任务")};
        };
        if (shownEvents.length === 0) {
            timelineBody.append(el("div", "thb-timeline__empty", t("projectTimelineEmpty", "还没有项目动态。创建、完成任务或专注后，会按日期出现在这里。")));
        } else {
            for (const [date, dayEvents] of grouped) {
                const day = el("div", "thb-timeline__day");
                const dateHead = el("div", "thb-timeline__date");
                const label = date === today
                    ? t("today", "今天")
                    : date === addDays(today, -1)
                        ? t("yesterday", "昨天")
                        : shortDate(date);
                dateHead.append(el("span", "thb-timeline__date-dot"), el("strong", "", label), el("span", "thb-timeline__date-count", fmt(t("projectTimelineDayCount", "{n} 条"), {n: dayEvents.length})));
                day.append(dateHead);
                const listEl = el("div", "thb-timeline__events");
                for (const event of dayEvents) {
                    const meta = describe(event);
                    const item = el("div", "thb-timeline__item");
                    const icon = el("span", `thb-timeline__icon is-${meta.tone}`, meta.icon);
                    const content = el("div", "thb-timeline__content");
                    const line = el("div", "thb-timeline__line");
                    const taskBtn = el("button", "thb-timeline__task", event.title);
                    taskBtn.type = "button";
                    taskBtn.dataset.action = "open";
                    taskBtn.dataset.id = event.rowId;
                    line.append(el("span", "thb-timeline__verb", meta.verb), taskBtn);
                    content.append(line);
                    if (meta.detail) {
                        content.append(el("div", "thb-timeline__detail", meta.detail));
                    }
                    item.append(icon, content);
                    listEl.append(item);
                }
                day.append(listEl);
                timelineBody.append(day);
            }
            if (events.length > maxShown) {
                timelineBody.append(el("div", "thb-timeline__more", fmt(t("projectTimelineMore", "仅显示最近 {n} 条动态"), {n: maxShown})));
            }
        }
        timelineCard.append(timelineHead, timelineBody);
        layout.append(timelineCard);

        const side = el("aside", "thb-project-detail__side");
        if (project.milestones.length > 0) {
            const msPanel = el("section", "thb-project-panel");
            const head = el("div", "thb-project-panel__head");
            head.append(
                el("h4", "thb-project-panel__title", t("projectMilestonesLabel", "里程碑")),
                el("span", "thb-project-panel__hint", `${ms.done}/${ms.total}`),
            );
            const msList = el("div", "thb-project-detail__milestones");
            for (const item of project.milestones) {
                const row = el("div", `thb-project-detail__milestone${item.done ? " is-done" : ""}`);
                row.append(
                    el("span", "thb-project-detail__milestone-mark", item.done ? "✓" : "○"),
                    el("span", "thb-project-detail__milestone-title", item.title),
                );
                if (item.due) {
                    row.append(el("span", "thb-project-detail__milestone-due", shortDate(item.due)));
                }
                msList.append(row);
            }
            msPanel.append(head, msList);
            side.append(msPanel);
        }
        const openTasks = linked
            .filter((row) => isTaskPending(row.data, today))
            .sort((a, b) => (a.data.due || "9999-12-31").localeCompare(b.data.due || "9999-12-31")
                || (b.data.priority ?? 0) - (a.data.priority ?? 0)
                || a.data.title.localeCompare(b.data.title));
        const taskPanel = el("section", "thb-project-panel");
        const taskHead = el("div", "thb-project-panel__head");
        taskHead.append(
            el("h4", "thb-project-panel__title", t("projectDetailOpenTasks", "待办任务")),
            el("span", "thb-project-panel__hint", String(openTasks.length)),
        );
        taskPanel.append(taskHead);
        if (openTasks.length === 0) {
            taskPanel.append(el("div", "thb-project-detail__side-empty", t("projectNoTasks", "还没有待办任务")));
        } else {
            const taskList = el("div", "thb-project-detail__tasks");
            for (const row of openTasks) {
                const item = el("div", "thb-project-task");
                item.append(this.checkButton(row, t("markDone", "标记完成")));
                const title = el("button", "thb-project-task__title", row.data.title || t("unnamedTask", "未命名任务"));
                title.type = "button";
                title.dataset.action = "open";
                title.dataset.id = row.id;
                item.append(title);
                if (row.data.due) {
                    item.append(el("span", `thb-project-task__due${row.data.due < today ? " is-overdue" : row.data.due === today ? " is-today" : ""}`,
                        `📅 ${shortDate(row.data.due)}`));
                }
                taskList.append(item);
            }
            taskPanel.append(taskList);
        }
        side.append(taskPanel);
        layout.append(side);
        detail.append(layout);

        return detail;
    }

    private buildProjects(projects: ThProject[]): HTMLElement {
        const t = this.t;
        const today = todayISO();
        const wrap = el("div", "thb-projects");
        const inboxProject: ThProject = {
            id: INBOX_PROJECT_ID,
            title: t("inboxProjectTitle", "收件箱"),
            color: "slate",
            status: "active",
            createdAt: today,
            milestones: [],
        };
        if (this.projectDetailId) {
            const isInbox = this.projectDetailId === INBOX_PROJECT_ID;
            const detailProject = isInbox
                ? inboxProject
                : projects.find((item) => item.id === this.projectDetailId);
            if (detailProject) {
                wrap.append(this.buildProjectDetail(detailProject, today, isInbox));
                return wrap;
            }
            this.projectDetailId = null;
        }
        const hero = el("div", "thb-projects__hero");
        const heroText = el("div", "thb-projects__hero-text");
        heroText.append(
            el("div", "thb-projects__eyebrow", t("projectsEyebrow", "PROJECTS · 项目化管理")),
            el("h3", "thb-projects__title", t("projectsHeroTitle", "把目标拆成项目，一步步推进")),
            el("p", "thb-projects__sub", t("projectsHeroSub", "项目就是父任务，任务归入项目后自动成为子任务；用进度、里程碑与截止日期看清全局，同样支持番茄钟、子任务与提醒。")),
        );
        const newBtn = el("button", "thb-project-btn thb-project-btn--primary thb-projects__new", `＋ ${t("projectNew", "新建项目")}`);
        newBtn.type = "button";
        newBtn.dataset.action = "project-new";
        hero.append(heroText, newBtn);
        wrap.append(hero);

        const editing = this.projectEditorId
            ? projects.find((item) => item.id === this.projectEditorId)
            : undefined;
        if (this.projectEditorId) {
            wrap.append(this.buildProjectEditor(editing));
        }

        const order: Record<ProjectStatus, number> = {active: 0, paused: 1, done: 2};
        const sorted = [...projects].sort((a, b) => order[a.status] - order[b.status]
            || (a.due || "9999-12-31").localeCompare(b.due || "9999-12-31")
            || a.createdAt.localeCompare(b.createdAt));
        const grid = el("div", "thb-projects__grid");
        grid.append(this.buildProjectCard(inboxProject, today, true));
        for (const project of sorted) {
            grid.append(this.buildProjectCard(project, today));
        }
        wrap.append(grid);

        if (projects.length === 0) {
            const empty = el("div", "thb-projects__empty");
            empty.append(
                el("div", "thb-projects__empty-icon", "📁"),
                el("h4", "thb-projects__empty-title", t("projectsEmptyTitle", "还没有项目")),
                el("p", "thb-projects__empty-sub", t("projectsEmptySub", "新建一个项目，把相关任务归进来，就能看到整体进度、逾期风险和里程碑。")),
            );
            const start = el("button", "thb-project-btn thb-project-btn--primary", `＋ ${t("projectNew", "新建项目")}`);
            start.type = "button";
            start.dataset.action = "project-new";
            empty.append(start);
            wrap.append(empty);
        }
        return wrap;
    }

    private openProjectEditor(projectId: string | null): void {
        this.projectDetailId = null;
        this.projectConfirmDeleteId = null;
        if (projectId) {
            this.projectEditorId = projectId;
            this.projectNewId = "";
        } else {
            this.projectEditorId = "__new__";
            this.projectNewId = createProject({title: ""}, todayISO()).id;
        }
        if (this.listEl) {
            this.listEl.scrollTop = 0;
        }
        this.render();
        window.setTimeout(() => {
            const input = this.listEl?.querySelector<HTMLInputElement>('[data-project-editor] [data-project-field="title"]');
            input?.focus();
            input?.select();
        }, 0);
    }

    private async saveProjects(next: ThProject[], successText?: string): Promise<boolean> {
        try {
            await this.deps.updateSettings({projects: normalizeProjects(next, todayISO())});
            if (successText) {
                showMessage(successText, 2200, "info");
            }
            return true;
        } catch (error) {
            showMessage(this.errorText(error, this.t("saveFailed", "保存失败")), 4000, "error");
            return false;
        }
    }

    private async saveProjectFromEditor(): Promise<void> {
        const t = this.t;
        const editor = this.listEl?.querySelector<HTMLElement>("[data-project-editor]");
        if (!editor || !this.projectEditorId) {
            return;
        }
        const field = (name: string): string => {
            const control = editor.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(`[data-project-field="${name}"]`);
            return control?.value ?? "";
        };
        const title = field("title").trim();
        if (!title) {
            showMessage(t("projectNameRequired", "请填写项目名称"), 3000, "error");
            editor.querySelector<HTMLInputElement>('[data-project-field="title"]')?.focus();
            return;
        }
        const today = todayISO();
        const projects = this.deps.getSettings().projects;
        const isNew = this.projectEditorId === "__new__";
        const projectId = isNew ? this.projectNewId : this.projectEditorId;
        const existing = projects.find((item) => item.id === projectId);
        const milestones: ProjectMilestone[] = [];
        editor.querySelectorAll<HTMLElement>("[data-project-ms-row]").forEach((row) => {
            const milestoneTitle = row.querySelector<HTMLInputElement>("[data-ms-title]")?.value.trim() ?? "";
            if (!milestoneTitle) {
                return;
            }
            const milestone: ProjectMilestone = {
                id: row.dataset.milestoneId || `ms_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
                title: milestoneTitle.slice(0, 80),
                done: Boolean(row.querySelector<HTMLInputElement>("[data-ms-done]")?.checked),
            };
            const due = row.querySelector<HTMLInputElement>("[data-ms-due]")?.value ?? "";
            if (isValidISO(due)) {
                milestone.due = due;
            }
            milestones.push(milestone);
        });
        const desc = field("description").trim();
        const due = field("due").trim();
        const candidate: ThProject = {
            id: projectId,
            title,
            color: normalizeProjectColor(field("color")),
            status: normalizeProjectStatus(field("status")),
            createdAt: existing?.createdAt ?? today,
            milestones,
        };
        if (desc) {
            candidate.description = desc.slice(0, 500);
        }
        if (isValidISO(due)) {
            candidate.due = due;
        }
        const next = isNew
            ? [...projects, candidate]
            : projects.map((item) => (item.id === projectId ? candidate : item));
        const ok = await this.saveProjects(next, isNew
            ? t("projectCreated", "项目已创建")
            : t("projectSaved", "项目已保存"));
        if (!ok) {
            return;
        }
        this.projectEditorId = null;
        this.projectNewId = "";
        this.render();
    }

    private async toggleProjectStatus(projectId: string): Promise<void> {
        const projects = this.deps.getSettings().projects;
        const project = projects.find((item) => item.id === projectId);
        if (!project) {
            return;
        }
        const nextStatus: ProjectStatus = project.status === "active" ? "paused" : "active";
        const next = projects.map((item) => (item.id === projectId ? {...item, status: nextStatus} : item));
        const ok = await this.saveProjects(next, nextStatus === "paused"
            ? this.t("projectPausedToast", "项目已暂停")
            : this.t("projectResumedToast", "项目已恢复进行"));
        if (ok) {
            this.render();
        }
    }

    private async deleteProject(projectId: string): Promise<void> {
        if (!projectId) {
            return;
        }
        const t = this.t;
        const today = todayISO();
        const projects = this.deps.getSettings().projects;
        const target = projects.find((item) => item.id === projectId);
        if (!target) {
            this.projectConfirmDeleteId = null;
            this.render();
            return;
        }
        const linked = this.rows.filter((row) => row.data.kind === "task" && row.data.projectId === projectId);
        for (const row of linked) {
            const next = applyPatch(row.data, {projectId: null}, today);
            try {
                await this.deps.writeEntity(row, next);
                row.data = next;
            } catch {
                // 单个任务解绑失败不阻塞项目删除，任务仍保留在文档中
            }
        }
        const ok = await this.saveProjects(
            projects.filter((item) => item.id !== projectId),
            linked.length > 0
                ? fmt(t("projectDeletedWithTasks", "项目已删除，{n} 个任务已保留并移出项目"), {n: linked.length})
                : t("projectDeleted", "项目已删除"),
        );
        if (!ok) {
            return;
        }
        this.projectConfirmDeleteId = null;
        this.projectExpanded.delete(projectId);
        if (this.projectEditorId === projectId) {
            this.projectEditorId = null;
        }
        this.render();
    }

    private async submitProjectQuickAdd(projectId: string, raw: string): Promise<void> {
        const t = this.t;
        const title = selectionToTaskTitle(raw, 200);
        if (!title) {
            const input = this.listEl?.querySelector<HTMLInputElement>(
                `[data-role="project-quick-input"][data-project-id="${projectId}"]`,
            );
            input?.focus();
            return;
        }
        if (this.projectSubmitting.has(projectId)) {
            return;
        }
        this.projectSubmitting.add(projectId);
        const currentInput = this.listEl?.querySelector<HTMLInputElement>(
            `[data-role="project-quick-input"][data-project-id="${projectId}"]`,
        );
        if (currentInput) {
            currentInput.value = "";
            currentInput.focus();
        }
        try {
            const actualProjectId = projectId === INBOX_PROJECT_ID ? undefined : projectId;
            await this.deps.quickAdd({
                kind: "task",
                title,
                ...(actualProjectId ? {projectId: actualProjectId} : {}),
            });
            showMessage(projectId === INBOX_PROJECT_ID
                ? t("inboxTaskAdded", "已记入收件箱")
                : t("projectTaskAdded", "已在本项目新增任务"), 2200, "info");
            await this.refresh(false);
            const timer = window.setTimeout(() => {
                void this.refresh(false);
            }, 1200);
            this.delayedTimers.push(timer);
            const timer2 = window.setTimeout(() => {
                void this.refresh(false);
            }, 3000);
            this.delayedTimers.push(timer2);
        } catch (error) {
            showMessage(this.errorText(error, t("quickAddFailed", "添加失败")), 5000, "error");
            if (currentInput?.isConnected) {
                currentInput.value = raw;
                currentInput.focus();
            }
        } finally {
            this.projectSubmitting.delete(projectId);
        }
    }

    private buildHabitTools(row: DashboardRow): HTMLElement {
        const t = this.t;
        const today = todayISO();
        const data = row.data;
        const paused = isHabitPaused(data, today);
        const skippedToday = isSkippedOn(data, today);
        const wrap = el("div", "thb-dash__tools");
        if (!paused && isQuantityHabit(data)) {
            const dec = el("button", "thb-quick-btn thb-qty__btn", "−");
            dec.type = "button";
            dec.dataset.action = "qty-dec";
            dec.dataset.id = row.id;
            dec.title = t("qtyDec", "减少一次进度");
            const inc = el("button", "thb-quick-btn thb-qty__btn", "＋");
            inc.type = "button";
            inc.dataset.action = "qty-inc";
            inc.dataset.id = row.id;
            inc.title = t("qtyInc", "增加一次进度");
            wrap.append(dec, inc);
        }
        if (!paused) {
            const skip = el("button", `thb-quick-btn${skippedToday ? " is-active" : ""}`, skippedToday
                ? `↩ ${t("unskipToday", "取消跳过")}`
                : `⏭ ${t("skipToday", "跳过今日")}`);
            skip.type = "button";
            skip.dataset.action = "skip-today";
            skip.dataset.id = row.id;
            wrap.append(skip);
        }
        const pause = el("button", `thb-quick-btn${paused ? " is-active" : ""}`, paused
            ? `▶ ${t("resume", "恢复")}`
            : `⏸ ${t("pause", "暂停")}`);
        pause.type = "button";
        pause.dataset.action = "pause-toggle";
        pause.dataset.id = row.id;
        wrap.append(pause);
        const del = el("button", "thb-quick-btn thb-quick-btn--danger", `🗑 ${t("delete", "删除")}`);
        del.type = "button";
        del.dataset.action = "delete-row-open";
        del.dataset.id = row.id;
        del.title = t("deleteRowAriaHabit", "删除习惯");
        del.setAttribute("aria-label", t("deleteRowAriaHabit", "删除习惯"));
        wrap.append(del);
        return wrap;
    }

    private buildTaskRow(row: DashboardRow, options: {hideProject?: boolean} = {}): HTMLElement {
        const t = this.t;
        const today = todayISO();
        const data = row.data;
        const checked = isChecked(data, today);
        const pending = isTaskPending(data, today);
        const status = taskStatus(data);
        const cancelled = isTaskCancelled(data);
        const skippedToday = isSkippedOn(data, today);
        const overdue = pending && Boolean(data.due) && (data.due as string) < today;
        const root = el(
            "div",
            `thb-dash__row thb-dash__row--task${checked ? " is-done" : ""}${cancelled ? " is-cancelled" : ""}${overdue ? " is-overdue" : ""}`,
        );

        const select = document.createElement("input");
        select.type = "checkbox";
        select.className = "thb-bulk-check";
        select.dataset.role = "select-row";
        select.dataset.id = row.id;
        select.checked = this.selected.has(row.id);
        select.title = t("selectRow", "选择");

        const checkTitle = checked ? t("markUndone", "取消完成") : t("markDone", "标记完成");
        root.append(select, this.checkButton(row, checkTitle, cancelled && !checked));

        const main = el("div", "thb-dash__main");
        main.dataset.action = "open";
        main.dataset.id = row.id;
        main.title = row.storage === "standalone"
            ? t("standaloneTaskSourceHint", "仅保存在插件数据中，没有写入任何文档")
            : t("openSource", "打开来源文档");
        main.append(el("div", "thb-dash__name", data.title || t("unnamedTask", "未命名任务")));

        // 任务主体区：标题 + 子任务进度 / 所属项目 / 逾期子任务提示
        const bodyMeta = el("div", "thb-dash__meta thb-dash__meta--body");
        const parentProject = options.hideProject ? null : this.projectParentBadge(data);
        if (parentProject) {
            bodyMeta.append(parentProject);
        }
        const progress = subtaskProgress(data);
        if (progress.total > 0) {
            bodyMeta.append(badge("thb-badge--progress", `☑ ${fmt(t("subtaskProgress", "{done}/{total}"), {...progress})}`));
        }
        const overdueSubtasks = pending && !checked ? subtaskOverdueCount(data, today) : 0;
        if (overdueSubtasks > 0) {
            bodyMeta.append(badge(
                "thb-badge--subtask-overdue",
                `⚠ ${fmt(t("subtaskOverdueBadge", "{n} 项子任务逾期"), {n: overdueSubtasks})}`,
                t("subtaskOverdueTitle", "有子任务已超过各自的截止日期"),
            ));
        }
        if (bodyMeta.childElementCount > 0) {
            main.append(bodyMeta);
        }

        // 属性区：截止日期、重复、优先级、预估、番茄、标签等，固定在中间一列
        const meta = el("div", "thb-dash__meta thb-dash__attrs");
        if (data.due) {
            // 已完成 / 已取消的一次性任务不再提示「逾期 N 天」，只保留原截止日
            const donePlain = !data.repeat && (status === "done" || cancelled);
            const dueBadge = badge(
                donePlain ? "thb-badge--due thb-badge--muted" : "thb-badge--due",
                `📅 ${donePlain ? shortDate(data.due) : dueText(data.due, today, t)}`,
                data.due,
            );
            if (overdue) {
                dueBadge.classList.add("is-overdue");
            } else if (!donePlain && data.due === today) {
                dueBadge.classList.add("is-today");
            }
            meta.append(dueBadge);
        }
        if (data.repeat) {
            meta.append(badge("thb-badge--repeat", `🔁 ${repeatText(data.repeat, t)}`));
        }
        if (data.priority && data.priority > 0) {
            meta.append(badge(`thb-badge--priority is-p${data.priority}`, priorityText(data.priority, t)));
        }
        if (data.estimate && data.estimate > 0) {
            meta.append(badge("thb-badge--estimate", `⏱ ${minutesText(data.estimate, t)}`));
        }
        if (data.pomodoros && data.pomodoros > 0 || data.pomodoroPlan) {
            const done = data.pomodoros ?? 0;
            const plan = data.pomodoroPlan;
            const totalFocus = data.focusMinutes ?? done * (data.pomodoroFocusMinutes ?? 25);
            const focused = totalFocus > 0 ? minutesText(totalFocus, t) : t("pomoZeroMinutes", "0 分钟");
            meta.append(badge(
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
            meta.append(badge("thb-badge--tag", `#${tag}`));
        }
        if (data.repeat && checked && data.due) {
            meta.append(badge("thb-badge--done", `✓ ${fmt(t("nextDue", "下次 {date}"), {date: shortDate(data.due)})}`, data.due));
        }
        if (skippedToday && !checked) {
            meta.append(badge("thb-badge--skipped", `⏭ ${t("skippedBadge", "已跳过")}`));
        }
        if (meta.childElementCount > 0) {
            root.classList.add("has-attrs");
            root.append(main, meta);
        } else {
            root.append(main);
        }
        root.append(this.buildTaskTools(row));
        return root;
    }

    /* ------------------------------------------------------------------ */
    /* v0.15 多视图：列表 / 看板 / 四象限 / 日历 / 时间线 / 表格           */
    /* 所有视图共用 filteredTasks() 与 mutate()，无独立数据存储           */
    /* ------------------------------------------------------------------ */

    private async applyEnabledTaskViews(next: TaskViewMode[]): Promise<void> {
        const normalized = normalizeEnabledTaskViews(next);
        try {
            await this.deps.updateSettings({enabledTaskViews: normalized});
        } catch (error) {
            console.warn("[task-habit-block] save enabled task views failed", error);
        }
        this.syncTaskViews();
    }

    /** 保存所有任务视图共用的分类 / 排序 / 显示密度偏好；失败时回退旧值并提示。 */
    private async applyTaskViewPrefs(
        patch: Partial<Pick<PluginSettings, "taskGroupMode" | "taskSorts" | "taskDensity">>,
    ): Promise<void> {
        const current = this.deps.getSettings();
        const nextSorts = patch.taskSorts !== undefined ? normalizeTaskSorts(patch.taskSorts) : undefined;
        const nextDensity = patch.taskDensity !== undefined ? normalizeTaskDensity(patch.taskDensity) : undefined;
        const changed = (patch.taskGroupMode !== undefined && patch.taskGroupMode !== current.taskGroupMode)
            || (nextSorts !== undefined && JSON.stringify(nextSorts) !== JSON.stringify(normalizeTaskSorts(current.taskSorts)))
            || (nextDensity !== undefined && nextDensity !== normalizeTaskDensity(current.taskDensity));
        if (!changed) {
            return;
        }
        const payload: Partial<Pick<PluginSettings, "taskGroupMode" | "taskSorts" | "taskDensity">> = {...patch};
        if (nextSorts !== undefined) {
            payload.taskSorts = nextSorts;
        }
        if (nextDensity !== undefined) {
            payload.taskDensity = nextDensity;
        }
        try {
            await this.deps.updateSettings(payload);
        } catch (error) {
            showMessage(this.errorText(error, this.t("saveFailed", "保存失败")), 4000, "error");
        }
        this.render();
    }

    /** v0.24：当前是否完整满足「本周排期」预设；任何手动修改筛选 / 视图 / 分组 / 周偏移都会自动取消高亮。 */
    private isWeekPresetActiveNow(): boolean {
        return this.tab === "task" && isWeekPresetActive({
            status: this.filters.status,
            due: this.filters.due,
            taskView: this.taskView,
            groupMode: this.deps.getSettings().taskGroupMode,
            weekOffset: this.weekOffset,
        });
    }

    /** v0.24：一键应用「本周排期」：全部任务 · 未完成 · 本周（周一至周日）· 周视图 · 按天分组。 */
    private async applyWeekPreset(): Promise<void> {
        this.filters.status = "open";
        this.filters.due = "week";
        this.filters.query = "";
        this.weekOffset = 0;
        if (this.searchInput) {
            this.searchInput.value = "";
        }
        this.viewManageOpen = false;
        this.sortMenuOpen = false;
        this.viewSettingsOpen = false;
        try {
            if (!this.enabledTaskViews().includes("week")) {
                await this.deps.updateSettings({enabledTaskViews: normalizeEnabledTaskViews([...this.enabledTaskViews(), "week"])});
            }
        } catch (error) {
            console.warn("[task-habit-block] enable week view failed", error);
        }
        this.taskView = "week";
        if (this.embed) {
            this.embed.onChangeView?.("week");
        } else {
            this.persistTaskView("week");
        }
        await this.applyTaskViewPrefs({taskGroupMode: "day"});
        this.render();
    }

    private setTaskView(mode: TaskViewMode): void {
        if (!this.enabledTaskViews().includes(mode)) {
            this.ensureTaskViewEnabled();
            this.render();
            return;
        }
        if (this.taskView === mode) {
            return;
        }
        const leavingWeek = this.taskView === "week" && mode !== "week";
        this.taskView = mode;
        if (this.listEl) {
            this.listEl.scrollTop = 0;
        }
        if (mode === "calendar") {
            if (!isValidISO(this.calendarSelected)) {
                this.calendarSelected = todayISO();
            }
            this.calendarMonth = monthKeyOf(this.calendarSelected);
            this.calendarScrollPending = "auto";
        }
        if (this.embed) {
            this.embed.onChangeView?.(mode);
        } else {
            this.persistTaskView(mode);
        }
        this.render();
        // 周视图专属的「按天」分组在离开周视图时恢复默认，避免其它视图落在无意义的分组上
        if (leavingWeek && this.deps.getSettings().taskGroupMode === "day") {
            void this.applyTaskViewPrefs({taskGroupMode: DEFAULT_TASK_GROUP_MODE});
        }
    }

    /** 视图管理面板：逐个开关视图；两处（总览面板与文档内嵌入块）共用同一份启用设置。 */
    private buildViewManage(enabled: TaskViewMode[]): HTMLElement {
        const t = this.t;
        const panel = el("div", "thb-viewmanage");
        const head = el("div", "thb-viewmanage__head");
        const heading = el("div", "thb-viewmanage__heading");
        heading.append(
            el("span", "thb-viewmanage__title", t("taskViewManageTitle", "显示的视图")),
            el("span", "thb-viewmanage__sub", t("taskViewManageHint", "关闭后立即从切换条隐藏 · 至少保留 1 个")),
        );
        const reset = el("button", "thb-viewmanage__reset", t("taskViewManageReset", "恢复全部"));
        reset.type = "button";
        reset.dataset.action = "view-manage-reset";
        reset.disabled = enabled.length >= TASK_VIEW_MODES.length;
        head.append(heading, reset);
        panel.append(head);

        const grid = el("div", "thb-viewmanage__grid");
        for (const mode of TASK_VIEW_MODES) {
            const [key, fallback] = TASK_VIEW_LABELS[mode];
            const label = t(key, fallback);
            const on = enabled.includes(mode);
            const lastOne = on && enabled.length <= 1;
            const item = el("button", `thb-viewmanage__item${on ? " is-on" : " is-off"}`);
            item.type = "button";
            item.dataset.action = "view-manage-toggle-mode";
            item.dataset.view = mode;
            item.setAttribute("role", "switch");
            item.setAttribute("aria-checked", on ? "true" : "false");
            item.disabled = lastOne;
            item.title = lastOne
                ? t("taskViewManageLast", "至少保留一个视图")
                : `${label} · ${on ? t("taskViewManageHide", "点击隐藏") : t("taskViewManageShow", "点击显示")}`;
            const icon = el("span", "thb-viewmanage__icon");
            icon.innerHTML = TASK_VIEW_ICONS[mode];
            icon.setAttribute("aria-hidden", "true");
            const track = el("span", "thb-viewmanage__switch");
            track.setAttribute("aria-hidden", "true");
            item.append(icon, el("span", "thb-viewmanage__label", label), track);
            grid.append(item);
        }
        panel.append(grid);
        return panel;
    }

    /** 所有任务视图共用的「分类 / 排序」工具条。 */
    private buildTaskPrefsBar(): HTMLElement {
        const t = this.t;
        const settings = this.deps.getSettings();
        const group = settings.taskGroupMode;
        const wrap = el("div", "thb-taskprefs");

        const groupCtl = el("div", "thb-taskprefs__seg");
        groupCtl.setAttribute("role", "group");
        groupCtl.setAttribute("aria-label", t("taskGroupLabel", "分类"));
        const groupLead = el("span", "thb-taskprefs__lead");
        groupLead.innerHTML = TASK_VIEW_GROUP_ICON;
        groupLead.setAttribute("aria-hidden", "true");
        groupLead.title = t("taskGroupLabel", "分类");
        groupCtl.append(groupLead);
        // 周视图额外提供「按天」分组；普通视图只展示项目 / 不分组
        const groupModes: TaskGroupMode[] = this.taskView === "week" ? ["day", "project", "none"] : ["project", "none"];
        for (const mode of groupModes) {
            const button = el("button", `thb-taskprefs__chip${group === mode ? " is-active" : ""}`);
            button.type = "button";
            button.dataset.action = "task-group";
            button.dataset.groupMode = mode;
            button.setAttribute("aria-pressed", group === mode ? "true" : "false");
            button.title = mode === "project"
                ? t("taskGroupByProjectTitle", "按项目分类展示任务")
                : mode === "day"
                    ? t("taskGroupByDayTitle", "按天分组：周一至周日每天一列（周视图）")
                    : t("taskGroupNoneTitle", "不分组，平铺展示任务");
            button.textContent = mode === "project"
                ? t("taskGroupProject", "按项目")
                : mode === "day"
                    ? t("taskGroupDay", "按天")
                    : t("taskGroupNone", "不分组");
            groupCtl.append(button);
        }

        const criteria = normalizeTaskSorts(settings.taskSorts);
        const primary = criteria[0];
        const sortBtn = el("button", `thb-sortbtn${this.sortMenuOpen ? " is-open" : ""}${criteria.length > 1 ? " is-multi" : ""}`);
        sortBtn.type = "button";
        sortBtn.dataset.action = "task-sort-toggle";
        sortBtn.setAttribute("aria-expanded", this.sortMenuOpen ? "true" : "false");
        sortBtn.setAttribute("aria-haspopup", "menu");
        sortBtn.title = t("taskSortToggleTitle", "选择排序条件（可多选，按顺序依次比较）");
        const sortIcon = el("span", "thb-sortbtn__icon");
        sortIcon.innerHTML = TASK_VIEW_SORT_ICON;
        sortIcon.setAttribute("aria-hidden", "true");
        let sortLabel: string;
        if (criteria.length === 0 || !primary) {
            sortLabel = fmt(t("taskSortButton", "排序 · {name}"), {
                name: t(TASK_SORT_LABELS.smart[0], TASK_SORT_LABELS.smart[1]),
            });
        } else if (criteria.length === 1) {
            const def = TASK_SORT_LABELS[primary.key];
            sortLabel = fmt(t("taskSortButton", "排序 · {name}"), {name: t(def[0], def[1])});
        } else {
            sortLabel = fmt(t("taskSortButtonMulti", "排序 · {count} 个条件"), {count: String(criteria.length)});
        }
        const sortText = el("span", "thb-sortbtn__label", sortLabel);
        sortBtn.append(sortIcon, sortText);
        if (criteria.length > 1) {
            sortBtn.append(el("span", "thb-sortbtn__count", String(criteria.length)));
        }

        const dir = primary?.dir ?? "asc";
        const dirBtn = el("button", `thb-sortdir${criteria.length === 0 ? " is-disabled" : ""}`);
        dirBtn.type = "button";
        dirBtn.dataset.action = "task-sort-dir";
        dirBtn.disabled = criteria.length === 0;
        dirBtn.title = criteria.length === 0
            ? t("taskSortDirSmartHint", "智能排序无需切换方向，选择其它条件后可切换升序 / 降序")
            : fmt(t("taskSortDirTitle", "当前{dir}，点击切换"), {
                dir: dir === "asc" ? t("taskSortDirAsc", "升序") : t("taskSortDirDesc", "降序"),
            });
        dirBtn.setAttribute("aria-label", dirBtn.title);
        dirBtn.textContent = dir === "asc"
            ? `↑ ${t("taskSortDirAsc", "升序")}`
            : `↓ ${t("taskSortDirDesc", "降序")}`;

        const density = normalizeTaskDensity(settings.taskDensity);
        const densityCtl = el("div", "thb-density");
        densityCtl.setAttribute("role", "group");
        densityCtl.setAttribute("aria-label", t("taskDensityLabel", "显示密度"));
        const densityLabels: Record<TaskDensity, string> = {
            compact: t("taskDensityCompact", "紧凑"),
            standard: t("taskDensityStandard", "标准"),
            comfortable: t("taskDensityComfortable", "宽松"),
        };
        for (const key of TASK_DENSITIES) {
            const button = el("button", `thb-density__btn${density === key ? " is-active" : ""}`, densityLabels[key]);
            button.type = "button";
            button.dataset.action = "task-density";
            button.dataset.density = key;
            button.setAttribute("aria-pressed", density === key ? "true" : "false");
            button.title = key === "compact"
                ? t("taskDensityCompactHint", "更紧凑，一屏显示更多任务")
                : key === "comfortable"
                    ? t("taskDensityComfortableHint", "更宽松，行距和留白更大")
                    : t("taskDensityStandardHint", "标准密度，默认间距");
            densityCtl.append(button);
        }

        const groupLabel = group === "project"
            ? t("taskGroupProject", "按项目")
            : group === "day"
                ? t("taskGroupDay", "按天")
                : t("taskGroupNone", "不分组");
        let sortName: string;
        if (criteria.length === 0 || !primary) {
            sortName = t(TASK_SORT_LABELS.smart[0], TASK_SORT_LABELS.smart[1]);
        } else if (criteria.length === 1) {
            const def = TASK_SORT_LABELS[primary.key];
            sortName = t(def[0], def[1]);
        } else {
            sortName = fmt(t("viewSettingsMultiSummary", "{count} 个条件"), {count: String(criteria.length)});
        }
        const summaryValues = `${groupLabel} · ${sortName} · ${densityLabels[density]}`;

        const panelVisible = this.viewSettingsOpen && !this.sortMenuOpen;
        const toggle = el("button", `thb-vsetbtn${panelVisible ? " is-open" : ""}`);
        toggle.type = "button";
        toggle.dataset.action = "view-settings-toggle";
        toggle.setAttribute("aria-expanded", panelVisible ? "true" : "false");
        toggle.title = fmt(t("viewSettingsTitle", "视图设置：{summary}"), {summary: summaryValues});
        const toggleIcon = el("span", "thb-vsetbtn__icon");
        toggleIcon.innerHTML = TASK_VIEW_GROUP_ICON;
        toggleIcon.setAttribute("aria-hidden", "true");
        toggle.append(
            toggleIcon,
            el("span", "thb-vsetbtn__label", t("viewSettingsButton", "视图设置")),
            el("span", "thb-vsetbtn__summary", summaryValues),
            el("span", "thb-vsetbtn__chev", "▾"),
        );
        wrap.append(toggle);

        if (panelVisible) {
            const panel = el("div", "thb-vsetpanel");
            panel.setAttribute("role", "group");
            panel.setAttribute("aria-label", t("viewSettingsButton", "视图设置"));
            panel.append(groupCtl, sortBtn, dirBtn, densityCtl);
            if (group !== DEFAULT_TASK_GROUP_MODE || criteria.length > 0 || density !== DEFAULT_TASK_DENSITY) {
                const reset = el("button", "thb-taskprefs__reset", t("taskSortReset", "重置"));
                reset.type = "button";
                reset.dataset.action = "task-prefs-reset";
                reset.title = t("taskPrefsResetHint", "恢复默认：按项目分类 · 智能排序 · 标准密度");
                panel.append(reset);
            }
            wrap.append(panel);
        }
        return wrap;
    }

    private buildTaskSortMenu(): HTMLElement {
        const t = this.t;
        const settings = this.deps.getSettings();
        const criteria = normalizeTaskSorts(settings.taskSorts);
        const panel = el("div", "thb-sortmenu");
        panel.setAttribute("role", "menu");
        panel.setAttribute("aria-label", t("taskSortMenuTitle", "排序条件"));
        const head = el("div", "thb-sortmenu__head");
        const heading = el("div", "thb-sortmenu__heading");
        heading.append(
            el("span", "thb-sortmenu__title", t("taskSortMenuTitle", "排序条件")),
            el("span", "thb-sortmenu__sub", t("taskSortMenuHint", "所有任务视图共用同一排序 · 切换后立即生效")),
        );
        const close = el("button", "thb-sortmenu__close", "×");
        close.type = "button";
        close.dataset.action = "task-sort-toggle";
        close.title = t("close", "关闭");
        close.setAttribute("aria-label", t("close", "关闭"));
        head.append(heading, close);
        panel.append(head);

        if (criteria.length > 0) {
            const chain = el("div", "thb-sortmenu__chain");
            chain.setAttribute("role", "group");
            chain.setAttribute("aria-label", t("taskSortChainLabel", "已选排序顺序（依次比较）"));
            chain.append(el("span", "thb-sortmenu__chain-label", t("taskSortChainLabel", "已选排序顺序（依次比较）")));
            const chainList = el("div", "thb-sortmenu__chain-list");
            criteria.forEach((criterion, index) => {
                const def = TASK_SORT_LABELS[criterion.key];
                const row = el("div", "thb-sortmenu__chain-item");
                row.dataset.sortKey = criterion.key;
                row.append(
                    el("span", "thb-sortmenu__chain-order", String(index + 1)),
                    el("span", "thb-sortmenu__chain-name", t(def[0], def[1])),
                );
                const dirBtn = el("button", `thb-sortmenu__chain-btn thb-sortmenu__chain-dir is-${criterion.dir}`);
                dirBtn.type = "button";
                dirBtn.dataset.action = "task-sort-criterion-dir";
                dirBtn.dataset.sortKey = criterion.key;
                dirBtn.textContent = criterion.dir === "asc"
                    ? `↑ ${t("taskSortDirAsc", "升序")}`
                    : `↓ ${t("taskSortDirDesc", "降序")}`;
                dirBtn.title = fmt(t("taskSortDirTitle", "当前{dir}，点击切换"), {
                    dir: criterion.dir === "asc" ? t("taskSortDirAsc", "升序") : t("taskSortDirDesc", "降序"),
                });
                dirBtn.setAttribute("aria-label", dirBtn.title);

                const up = el("button", "thb-sortmenu__chain-btn thb-sortmenu__chain-move", "↑");
                up.type = "button";
                up.dataset.action = "task-sort-move";
                up.dataset.sortKey = criterion.key;
                up.dataset.delta = "-1";
                up.disabled = index === 0;
                up.title = t("taskSortMoveUp", "上移（优先比较）");
                up.setAttribute("aria-label", up.title);

                const down = el("button", "thb-sortmenu__chain-btn thb-sortmenu__chain-move", "↓");
                down.type = "button";
                down.dataset.action = "task-sort-move";
                down.dataset.sortKey = criterion.key;
                down.dataset.delta = "1";
                down.disabled = index === criteria.length - 1;
                down.title = t("taskSortMoveDown", "下移（后比较）");
                down.setAttribute("aria-label", down.title);

                const remove = el("button", "thb-sortmenu__chain-btn thb-sortmenu__chain-remove", "×");
                remove.type = "button";
                remove.dataset.action = "task-sort-remove";
                remove.dataset.sortKey = criterion.key;
                remove.title = t("taskSortRemove", "移除该排序条件");
                remove.setAttribute("aria-label", remove.title);

                row.append(dirBtn, up, down, remove);
                chainList.append(row);
            });
            chain.append(chainList);
            panel.append(chain);
        }

        const grid = el("div", "thb-sortmenu__grid");
        const activeKeys = criteria.map((criterion) => criterion.key);
        for (const key of TASK_SORT_KEYS) {
            const [labelKey, fallback, hintKey, hintFallback] = TASK_SORT_LABELS[key];
            const isSmart = key === "smart";
            const position = isSmart ? -1 : activeKeys.indexOf(key as TaskSortCriterionKey);
            const active = isSmart ? criteria.length === 0 : position >= 0;
            const item = el("button", `thb-sortmenu__item${active ? " is-active" : ""}${isSmart ? " is-smart" : ""}`);
            item.type = "button";
            item.dataset.action = isSmart ? "task-sort-smart" : "task-sort-key";
            item.dataset.sortKey = key;
            item.setAttribute("role", isSmart ? "menuitemradio" : "menuitemcheckbox");
            item.setAttribute("aria-checked", active ? "true" : "false");
            if (!isSmart && active) {
                item.title = fmt(t("taskSortSelectedOrder", "已选为第 {n} 个排序条件，点击取消"), {n: String(position + 1)});
            }
            const check = el("span", "thb-sortmenu__check", active ? (isSmart ? "✓" : String(position + 1)) : (isSmart ? "" : "＋"));
            const copy = el("span", "thb-sortmenu__copy");
            copy.append(
                el("span", "thb-sortmenu__name", t(labelKey, fallback)),
                el("span", "thb-sortmenu__hint", t(hintKey, hintFallback)),
            );
            item.append(check, copy);
            grid.append(item);
        }
        panel.append(grid);
        panel.append(el("div", "thb-sortmenu__foot", t(
            "taskSortMenuFoot",
            "可多选排序条件：按编号 1、2、3 依次比较，全部相同时按智能顺序排列；再次点击已选条件可取消。",
        )));
        return panel;
    }

    private renderViewBar(): void {
        if (!this.viewBarEl) {
            return;
        }
        if (this.tab !== "task") {
            this.viewBarEl.hidden = true;
            this.viewBarEl.replaceChildren();
            return;
        }
        const t = this.t;
        const enabled = this.enabledTaskViews();
        this.viewBarEl.hidden = false;
        this.viewBarEl.replaceChildren();
        const switcher = el("div", "thb-viewswitch");
        switcher.setAttribute("role", "tablist");
        switcher.setAttribute("aria-label", t("taskViewSwitcher", "任务视图"));
        for (const mode of enabled) {
            const [key, fallback] = TASK_VIEW_LABELS[mode];
            const button = el("button", `thb-viewswitch__btn${this.taskView === mode ? " is-active" : ""}`);
            button.type = "button";
            button.dataset.action = "view-mode";
            button.dataset.view = mode;
            button.setAttribute("role", "tab");
            button.setAttribute("aria-selected", this.taskView === mode ? "true" : "false");
            button.title = t(key, fallback);
            const icon = el("span", "thb-viewswitch__icon");
            icon.innerHTML = TASK_VIEW_ICONS[mode];
            icon.setAttribute("aria-hidden", "true");
            button.append(icon, el("span", "thb-viewswitch__label", t(key, fallback)));
            switcher.append(button);
        }
        const meta = el("div", "thb-viewbar__meta");
        const hint = el("span", "thb-viewbar__hint");
        hint.append(el("span", "thb-viewbar__dot"), document.createTextNode(t("taskViewSharedHint", "同一份任务数据 · 实时同步")));
        const manage = el("button", `thb-viewmanage__trigger${this.viewManageOpen ? " is-open" : ""}`);
        manage.type = "button";
        manage.dataset.action = "view-manage-toggle";
        manage.setAttribute("aria-expanded", this.viewManageOpen ? "true" : "false");
        manage.title = t("taskViewManage", "管理视图");
        const manageIcon = el("span", "thb-viewmanage__trigger-icon");
        manageIcon.innerHTML = TASK_VIEW_MANAGE_ICON;
        manageIcon.setAttribute("aria-hidden", "true");
        manage.append(manageIcon, el("span", "thb-viewmanage__trigger-label", t("taskViewManage", "管理视图")));
        meta.append(hint, manage);
        this.viewBarEl.append(switcher, this.buildTaskPrefsBar(), meta);
        if (this.viewManageOpen) {
            this.viewBarEl.append(this.buildViewManage(enabled));
        } else if (this.sortMenuOpen) {
            this.viewBarEl.append(this.buildTaskSortMenu());
        }
    }

    /** 将任务卡片/表格里的状态、优先级菜单浮到视口层，避免被滚动容器或相邻卡片裁切。 */
    private positionVctlMenu(menu: HTMLDetailsElement): void {
        const summary = menu.querySelector<HTMLElement>(":scope > summary");
        const panel = menu.querySelector<HTMLElement>(":scope > .thb-statusmenu__menu");
        if (!summary || !panel) {
            return;
        }
        const trigger = summary.getBoundingClientRect();
        const rect = panel.getBoundingClientRect();
        const width = rect.width || 120;
        const height = rect.height || 150;
        let left = trigger.right - width;
        if (left < 8) {
            left = 8;
        }
        if (left + width > window.innerWidth - 8) {
            left = Math.max(8, window.innerWidth - width - 8);
        }
        let top = trigger.bottom + 5;
        if (top + height > window.innerHeight - 8) {
            top = trigger.top - height - 5;
        }
        if (top < 8) {
            top = 8;
        }
        panel.style.position = "fixed";
        panel.style.left = `${Math.round(left)}px`;
        panel.style.top = `${Math.round(top)}px`;
        panel.style.right = "auto";
        panel.style.bottom = "auto";
        panel.style.zIndex = "1000";
    }

    private buildStatusControl(row: DashboardRow): HTMLElement {
        const t = this.t;
        const data = row.data;
        if (data.repeat) {
            return el("span", "thb-vctl thb-vctl--static", `🔁 ${repeatText(data.repeat, t)}`);
        }
        const status = taskStatus(data);
        const menu = el("details", `thb-statusmenu thb-vctlmenu thb-statusmenu--${status}`);
        menu.dataset.id = row.id;
        const summary = el("summary", "thb-statusmenu__btn");
        summary.title = t("statusLabel", "状态");
        summary.setAttribute("aria-label", t("statusLabel", "状态"));
        summary.append(statusText(status, t), el("span", "thb-statusmenu__caret", "▾"));
        const list = el("div", "thb-statusmenu__menu");
        for (const item of STATUSES) {
            const btn = el("button", `thb-statusmenu__item${item === status ? " is-active" : ""}`, statusText(item, t));
            btn.type = "button";
            btn.dataset.action = "row-status-set";
            btn.dataset.id = row.id;
            btn.dataset.status = item;
            list.append(btn);
        }
        menu.append(summary, list);
        return menu;
    }

    private buildPriorityControl(row: DashboardRow): HTMLElement {
        const t = this.t;
        const current = row.data.priority ?? 0;
        const menu = el("details", `thb-statusmenu thb-vctlmenu thb-prioritymenu thb-prioritymenu--p${current}`);
        menu.dataset.id = row.id;
        const summary = el("summary", "thb-statusmenu__btn");
        summary.title = t("priorityLabel", "优先级");
        summary.setAttribute("aria-label", t("priorityLabel", "优先级"));
        summary.append(priorityText(current, t), el("span", "thb-statusmenu__caret", "▾"));
        const list = el("div", "thb-statusmenu__menu");
        for (const value of [0, 1, 2, 3] as ThPriority[]) {
            const btn = el("button", `thb-statusmenu__item${value === current ? " is-active" : ""}`, priorityText(value, t));
            btn.type = "button";
            btn.dataset.action = "row-priority-set";
            btn.dataset.id = row.id;
            btn.dataset.priority = String(value);
            list.append(btn);
        }
        menu.append(summary, list);
        return menu;
    }

    private buildDueControl(row: DashboardRow): HTMLInputElement {
        const t = this.t;
        const input = document.createElement("input");
        input.type = "date";
        input.className = "b3-text-field thb-vctl thb-vctl--due";
        input.value = row.data.due ?? "";
        input.dataset.cardAction = "row-due";
        input.dataset.id = row.id;
        input.title = t("dueLabel", "截止日期");
        input.setAttribute("aria-label", t("dueLabel", "截止日期"));
        const due = row.data.due;
        if (due) {
            const today = todayISO();
            const pending = isTaskPending(row.data, today);
            const cancelled = isTaskCancelled(row.data);
            if (pending && due < today) {
                input.classList.add("is-overdue");
            } else if (pending && due === today) {
                input.classList.add("is-today");
            } else if (!pending || cancelled) {
                input.classList.add("is-muted");
            }
        }
        return input;
    }

    private buildRemindTimeControl(row: DashboardRow): HTMLInputElement {
        const t = this.t;
        const input = document.createElement("input");
        input.type = "time";
        input.className = "b3-text-field thb-vctl thb-vctl--remind";
        input.step = "60";
        input.value = row.data.remindTime ?? "";
        input.dataset.cardAction = "row-remind-time";
        input.dataset.id = row.id;
        input.title = t("taskRemindTimeHint", "留空沿用默认提醒时间");
        input.setAttribute("aria-label", t("taskRemindTimeLabel", "提醒时间"));
        return input;
    }

    private buildFocusButton(row: DashboardRow): HTMLButtonElement | null {
        const t = this.t;
        const today = todayISO();
        if (!isTaskPending(row.data, today)) {
            return null;
        }
        const customMinutes = row.data.pomodoroFocusMinutes;
        const focus = el("button", "thb-vfocus", customMinutes ? `🍅 ${customMinutes}′` : "🍅");
        focus.type = "button";
        focus.dataset.action = "pomodoro-focus";
        focus.dataset.id = row.id;
        focus.title = customMinutes
            ? fmt(t("pomodoroFocusHintCustom", "用番茄钟专注这个任务（单次 {n} 分钟）"), {n: customMinutes})
            : t("pomodoroFocusHint", "用番茄钟专注这个任务");
        focus.setAttribute("aria-label", focus.title);
        return focus;
    }

    /** 各视图共用的行内属性编辑条：状态、优先级、截止日期、番茄钟。 */
    private buildTaskEditBar(row: DashboardRow, options: {hideDue?: boolean} = {}): HTMLElement {
        const bar = el("div", "thb-tedit");
        bar.append(this.buildStatusControl(row), this.buildPriorityControl(row));
        const due = this.buildDueControl(row);
        if (options.hideDue) {
            // v0.24 周视图：日期框默认隐藏，仅在卡片 hover / 聚焦时出现；跨列拖拽即可改期
            due.classList.add("thb-wk__hoverdue");
            due.tabIndex = -1;
        }
        bar.append(due);
        bar.append(this.buildRemindTimeControl(row));
        const focus = this.buildFocusButton(row);
        if (focus) {
            bar.append(focus);
        }
        const del = el("button", "thb-quick-btn thb-quick-btn--danger thb-quick-btn--icon thb-delete-icon");
        del.type = "button";
        del.dataset.action = "delete-row-open";
        del.dataset.id = row.id;
        del.title = this.t("deleteRowAriaTask", "删除任务");
        del.setAttribute("aria-label", this.t("deleteRowAriaTask", "删除任务"));
        del.innerHTML = ICON_TRASH;
        bar.append(del);
        return bar;
    }

    private buildTaskBadges(row: DashboardRow, compact = false): HTMLElement {
        const t = this.t;
        const today = todayISO();
        const data = row.data;
        const checked = isChecked(data, today);
        const pending = isTaskPending(data, today);
        const meta = el("div", "thb-tcard__badges");
        const parentProject = this.projectParentBadge(data, {compact});
        if (parentProject) {
            meta.append(parentProject);
        }
        // v0.22：截止日期、重复规则、优先级已由下方可编辑控件承载，卡片不再重复展示只读徽标。
        if (data.estimate && data.estimate > 0) {
            meta.append(badge("thb-badge--estimate", `⏱ ${minutesText(data.estimate, t)}`));
        }
        if ((data.pomodoros && data.pomodoros > 0) || data.pomodoroPlan) {
            const done = data.pomodoros ?? 0;
            const plan = data.pomodoroPlan;
            meta.append(badge("thb-badge--pomodoro", plan ? `🍅 ${done}/${plan}` : `🍅 ${done}`, t("pomodoroBadgeTitle", "番茄专注")));
        }
        const tags = data.tags ?? [];
        const shownTags = compact ? tags.slice(0, 2) : tags;
        for (const tag of shownTags) {
            meta.append(badge("thb-badge--tag", `#${tag}`));
        }
        if (tags.length > shownTags.length) {
            meta.append(badge("thb-badge--tag", `+${tags.length - shownTags.length}`));
        }
        const progress = subtaskProgress(data);
        if (progress.total > 0) {
            meta.append(badge("thb-badge--progress", `☑ ${fmt(t("subtaskProgress", "{done}/{total}"), {...progress})}`));
        }
        const overdueSubtasks = pending && !checked ? subtaskOverdueCount(data, today) : 0;
        if (overdueSubtasks > 0) {
            meta.append(badge(
                "thb-badge--subtask-overdue",
                `⚠ ${fmt(t("subtaskOverdueBadge", "{n} 项子任务逾期"), {n: overdueSubtasks})}`,
                t("subtaskOverdueTitle", "有子任务已超过各自的截止日期"),
            ));
        }
        return meta;
    }

    private buildTaskCard(row: DashboardRow, options: {draggable?: boolean; weekMode?: boolean} = {}): HTMLElement {
        const t = this.t;
        const today = todayISO();
        const data = row.data;
        const checked = isChecked(data, today);
        const pending = isTaskPending(data, today);
        const cancelled = isTaskCancelled(data);
        const overdue = pending && Boolean(data.due) && (data.due as string) < today;
        const card = el(
            "article",
            `thb-tcard${options.weekMode ? " thb-wkcard" : ""}${checked ? " is-done" : ""}${cancelled ? " is-cancelled" : ""}${overdue ? " is-overdue" : ""}`,
        );
        card.dataset.id = row.id;
        if (options.draggable && !data.repeat) {
            card.draggable = true;
            card.classList.add("is-draggable");
        }
        const top = el("div", "thb-tcard__top");
        top.append(this.checkButton(row, checked ? t("markUndone", "取消完成") : t("markDone", "标记完成"), cancelled && !checked));
        const title = el("button", "thb-tcard__title", data.title || t("unnamedTask", "未命名任务"));
        title.type = "button";
        title.dataset.action = "open";
        title.dataset.id = row.id;
        title.title = row.storage === "standalone"
            ? this.t("standaloneTaskSourceHint", "仅保存在插件数据中，没有写入任何文档")
            : this.t("openSource", "打开来源文档");
        top.append(title);
        card.append(top);
        const badges = this.buildTaskBadges(row, true);
        if (badges.childElementCount > 0) {
            card.append(badges);
        }
        card.append(this.buildTaskEditBar(row, {hideDue: Boolean(options.weekMode)}));
        return card;
    }

    private buildKanban(rows: DashboardRow[]): HTMLElement {
        const t = this.t;
        const board = el("section", "thb-kb");
        const columns: {status: ThTaskStatus; emptyKey: string; emptyText: string}[] = [
            {status: "todo", emptyKey: "kanbanEmptyTodo", emptyText: "暂无待办任务"},
            {status: "doing", emptyKey: "kanbanEmptyDoing", emptyText: "暂无进行中的任务"},
            {status: "done", emptyKey: "kanbanEmptyDone", emptyText: "拖到这里标记完成"},
            {status: "cancelled", emptyKey: "kanbanEmptyCancelled", emptyText: "拖到这里取消任务"},
        ];
        for (const column of columns) {
            const items = rows.filter((row) => (row.data.repeat
                ? column.status === "todo"
                : taskStatus(row.data) === column.status));
            const col = el("div", `thb-kb__col thb-kb__col--${column.status}${items.length === 0 ? " is-empty" : ""}`);
            col.dataset.status = column.status;
            const head = el("div", "thb-kb__head");
            head.append(
                el("span", `thb-kb__dot thb-kb__dot--${column.status}`),
                el("span", "thb-kb__title", statusText(column.status, t)),
                el("span", "thb-kb__count", String(items.length)),
            );
            const body = el("div", "thb-kb__body");
            if (items.length === 0) {
                body.append(el("div", "thb-kb__empty", t(column.emptyKey, column.emptyText)));
            } else {
                const groups = this.taskProjectGroups(items);
                if (groups) {
                    for (const group of groups) {
                        const sub = el(
                            "div",
                            `thb-pgroup-mini${group.project ? ` is-color-${group.project.color}` : " is-ungrouped"}`,
                        );
                        sub.dataset.groupKey = group.key;
                        const stack = el("div", "thb-pgroup-mini__cards");
                        for (const row of group.rows) {
                            stack.append(this.buildTaskCard(row, {draggable: true}));
                        }
                        sub.append(this.buildProjectGroupHead(group, true), stack);
                        body.append(sub);
                    }
                } else {
                    for (const row of items) {
                        body.append(this.buildTaskCard(row, {draggable: true}));
                    }
                }
            }
            col.append(head, body);
            board.append(col);
        }
        return board;
    }

    /** v0.24 周视图（原「周计划」升级）：与全部任务共用数据，按天 7 列投影。 */
    private buildWeekView(): HTMLElement {
        const t = this.t;
        const today = todayISO();
        const data = this.weekViewData();
        const {range, buckets} = data;
        const names = weekdayNames(t);
        const wrap = el("section", "thb-wk");

        const head = el("div", "thb-wk__head");
        const nav = el("div", "thb-wk__nav");
        const prev = el("button", "thb-wk__navbtn", "‹");
        prev.type = "button";
        prev.dataset.action = "week-prev";
        prev.title = t("weekPrev", "上一周");
        prev.setAttribute("aria-label", t("weekPrev", "上一周"));
        const rangeLabel = el("span", "thb-wk__range", `${range.start.slice(5)} – ${range.end.slice(5)}`);
        rangeLabel.title = `${range.start} ~ ${range.end}`;
        const next = el("button", "thb-wk__navbtn", "›");
        next.type = "button";
        next.dataset.action = "week-next";
        next.title = t("weekNext", "下一周");
        next.setAttribute("aria-label", t("weekNext", "下一周"));
        nav.append(prev, rangeLabel, next);
        if (this.weekOffset !== 0) {
            const back = el("button", "thb-wk__back", t("weekToday", "回到本周"));
            back.type = "button";
            back.dataset.action = "week-today";
            nav.append(back);
        }

        const summary = el("div", "thb-wk__summary");
        const pendingBadge = el(
            "span",
            "thb-wk__stat thb-wk__stat--pending",
        );
        pendingBadge.append(
            el("span", "thb-wk__stat-dot"),
            el("span", "thb-wk__stat-text", fmt(t("weekPending", "待办 {n}"), {n: String(data.totalPending)})),
        );
        const minutesBadge = el(
            "span",
            "thb-wk__stat thb-wk__stat--minutes",
            `⏱ ${fmt(t("weekEstimate", "预计 {time}"), {time: minutesText(data.totalMinutes, t) || "0"})}`,
        );
        minutesBadge.title = t("weekEstimateTitle", "本周待办任务预计总耗时");
        const habitsSwitch = el(
            "button",
            `thb-wk__switch${this.weekShowHabits ? " is-active" : ""}`,
        );
        habitsSwitch.type = "button";
        habitsSwitch.dataset.action = "week-habits-global";
        habitsSwitch.setAttribute("aria-pressed", this.weekShowHabits ? "true" : "false");
        habitsSwitch.title = t("weekShowHabitsHint", "展开/收起各列全部习惯；关闭时仅显示紧凑胶囊，点击单日胶囊可展开当天习惯");
        habitsSwitch.append(el("span", "thb-wk__switch-dot"), el("span", "thb-wk__switch-label", t("weekShowHabits", "显示习惯")));
        summary.append(pendingBadge, minutesBadge, habitsSwitch);
        head.append(nav, summary);
        wrap.append(head);

        const grid = el("div", "thb-wk__grid");
        range.days.forEach((day, index) => {
            const bucket = buckets.get(day) ?? {pending: [], done: [], habits: [], habitDone: 0, habitTotal: 0};
            const isToday = day === today;
            const isPast = day < today;
            const col = el(
                "div",
                `thb-wk__col${isToday ? " is-today" : ""}${isPast ? " is-past" : ""}`,
            );
            col.dataset.date = day;
            const colHead = el("div", "thb-wk__colhead");
            const dayTitle = el("div", "thb-wk__daytitle");
            dayTitle.append(
                el("span", "thb-wk__wd", names[index] ?? ""),
                el("span", "thb-wk__date", day.slice(5)),
            );
            if (isToday) {
                dayTitle.append(el("span", "thb-wk__today", t("weekTodayBadge", "今天")));
            }
            const add = el("button", "thb-wk__add", "+");
            add.type = "button";
            add.dataset.action = "week-add";
            add.dataset.date = day;
            add.title = fmt(t("weekAddOn", "在 {date} 新增任务"), {date: day});
            add.setAttribute("aria-label", add.title);
            colHead.append(dayTitle, add);
            col.append(colHead);

            const dayMinutes = bucket.pending.reduce((sum, row) => sum + (row.data.estimate && row.data.estimate > 0 ? row.data.estimate : 0), 0);
            const colMeta = el("div", "thb-wk__colmeta");
            colMeta.append(el(
                "span",
                "thb-wk__colcount",
                fmt(t("weekDayCount", "{n} 项"), {n: String(bucket.pending.length)}),
            ));
            if (dayMinutes > 0) {
                colMeta.append(el("span", "thb-wk__colminutes", `⏱ ${minutesText(dayMinutes, t)}`));
            }
            col.append(colMeta);

            const body = el("div", "thb-wk__body");
            for (const row of bucket.pending) {
                body.append(this.buildTaskCard(row, {draggable: true, weekMode: true}));
            }

            // 习惯：默认只显示紧凑胶囊「习惯 完成/总数」，点击展开单日；全局开关可一次展开所有列
            const habitsVisible = bucket.habitTotal > 0 && (this.weekShowHabits || this.weekExpandedHabits.has(day));
            if (bucket.habitTotal > 0) {
                const pill = el(
                    "button",
                    `thb-wk__habits${habitsVisible ? " is-open" : ""}${bucket.habitDone >= bucket.habitTotal ? " is-all-done" : ""}`,
                );
                pill.type = "button";
                pill.dataset.action = "week-habits-toggle";
                pill.dataset.date = day;
                pill.setAttribute("aria-expanded", habitsVisible ? "true" : "false");
                pill.title = t("weekHabitsHint", "点击展开或收起当天习惯");
                pill.append(
                    el("span", "thb-wk__habits-icon", "🧘"),
                    el("span", "thb-wk__habits-label", `${t("weekHabitsPill", "习惯")} ${bucket.habitDone}/${bucket.habitTotal}`),
                    el("span", "thb-wk__habits-chev", "▾"),
                );
                body.append(pill);
                if (habitsVisible) {
                    const habitList = el("div", "thb-wk__habit-list");
                    for (const item of bucket.habits) {
                        const row = item.row;
                        const className = `thb-wk__habit${item.checked ? " is-checked" : ""}`;
                        if (isToday) {
                            const button = el("button", className);
                            button.type = "button";
                            button.dataset.action = "toggle";
                            button.dataset.id = row.id;
                            button.title = item.checked ? t("uncheckToday", "取消今日打卡") : t("checkToday", "今日打卡");
                            button.append(
                                el("span", "thb-wk__habit-dot"),
                                el("span", "thb-wk__habit-name", row.data.title || t("unnamedHabit", "未命名习惯")),
                            );
                            habitList.append(button);
                        } else {
                            const span = el("span", className);
                            span.title = row.data.title || t("unnamedHabit", "未命名习惯");
                            span.append(
                                el("span", "thb-wk__habit-dot"),
                                el("span", "thb-wk__habit-name", row.data.title || t("unnamedHabit", "未命名习惯")),
                            );
                            habitList.append(span);
                        }
                    }
                    body.append(habitList);
                }
            }

            // 已完成：默认折叠为「已完成 N 项」，点击展开，避免历史任务撑爆列
            if (bucket.done.length > 0) {
                const expanded = this.weekExpandedDone.has(day);
                const toggle = el("button", `thb-wk__done-toggle${expanded ? " is-open" : ""}`);
                toggle.type = "button";
                toggle.dataset.action = "week-done-toggle";
                toggle.dataset.date = day;
                toggle.setAttribute("aria-expanded", expanded ? "true" : "false");
                toggle.title = expanded ? t("weekDoneCollapse", "收起已完成任务") : t("weekDoneExpand", "展开已完成任务");
                toggle.append(
                    el("span", "thb-wk__done-chev", "▸"),
                    el("span", "thb-wk__done-label", fmt(t("weekDoneCount", "已完成 {n} 项"), {n: String(bucket.done.length)})),
                );
                body.append(toggle);
                if (expanded) {
                    const doneList = el("div", "thb-wk__done-list");
                    for (const row of bucket.done) {
                        doneList.append(this.buildTaskCard(row, {draggable: !row.data.repeat, weekMode: true}));
                    }
                    body.append(doneList);
                }
            }

            if (bucket.pending.length === 0 && bucket.done.length === 0 && bucket.habitTotal === 0) {
                body.append(el("div", "thb-wk__empty", t("weekDayEmpty", "暂无安排")));
            }
            col.append(body);
            grid.append(col);
        });
        wrap.append(grid);
        return wrap;
    }

    private buildMatrix(rows: DashboardRow[]): HTMLElement {
        const t = this.t;
        const today = todayISO();
        const groups: Record<QuadrantKey, DashboardRow[]> = {q1: [], q2: [], q3: [], q4: []};
        for (const row of rows) {
            groups[taskQuadrant(row.data, today)].push(row);
        }
        const defs: {key: QuadrantKey; label: string; hint: string}[] = [
            {key: "q1", label: t("quadrantQ1", "重要且紧急"), hint: t("quadrantQ1Hint", "立即处理")},
            {key: "q2", label: t("quadrantQ2", "重要不紧急"), hint: t("quadrantQ2Hint", "计划推进")},
            {key: "q3", label: t("quadrantQ3", "紧急不重要"), hint: t("quadrantQ3Hint", "尽快处理或委派")},
            {key: "q4", label: t("quadrantQ4", "不重要不紧急"), hint: t("quadrantQ4Hint", "有空再做")},
        ];
        const grid = el("section", "thb-mx");
        for (const def of defs) {
            const items = groups[def.key];
            const cell = el("div", `thb-mx__cell thb-mx__cell--${def.key}`);
            const head = el("div", "thb-mx__head");
            const titleWrap = el("div", "thb-mx__titles");
            titleWrap.append(
                el("span", "thb-mx__label", def.label),
                el("span", "thb-mx__hint", def.hint),
            );
            head.append(titleWrap, el("span", "thb-mx__count", String(items.length)));
            const body = el("div", "thb-mx__body");
            if (items.length === 0) {
                body.append(el("div", "thb-kb__empty", t("kanbanColumnEmpty", "暂无任务")));
            } else {
                const groups = this.taskProjectGroups(items);
                if (groups) {
                    for (const group of groups) {
                        const sub = el(
                            "div",
                            `thb-pgroup-mini${group.project ? ` is-color-${group.project.color}` : " is-ungrouped"}`,
                        );
                        sub.dataset.groupKey = group.key;
                        const stack = el("div", "thb-pgroup-mini__cards");
                        for (const row of group.rows) {
                            stack.append(this.buildTaskCard(row));
                        }
                        sub.append(this.buildProjectGroupHead(group, true), stack);
                        body.append(sub);
                    }
                } else {
                    for (const row of items) {
                        body.append(this.buildTaskCard(row));
                    }
                }
            }
            cell.append(head, body);
            grid.append(cell);
        }
        return grid;
    }

    private restoreCalendarScroll(cal: HTMLElement): void {
        const pending = this.calendarScrollPending;
        this.calendarScrollPending = null;
        const max = Math.max(0, cal.scrollHeight - cal.clientHeight);
        if (pending === "top") {
            this.calendarScrollTop = 0;
            cal.scrollTop = 0;
            return;
        }
        if (pending === "auto") {
            const panel = cal.querySelector<HTMLElement>(".thb-cal__panel");
            if (panel) {
                const panelTop = panel.getBoundingClientRect().top - cal.getBoundingClientRect().top + cal.scrollTop;
                const topAligned = panelTop - 10;
                const bottomAligned = panelTop + panel.offsetHeight + 12 - cal.clientHeight;
                const target = panel.offsetHeight + 20 <= cal.clientHeight ? bottomAligned : topAligned;
                this.calendarScrollTop = Math.max(0, Math.min(max, target));
            } else {
                this.calendarScrollTop = 0;
            }
        }
        cal.scrollTop = Math.max(0, Math.min(max, this.calendarScrollTop));
    }

    private buildCalendarView(rows: DashboardRow[]): HTMLElement {
        const t = this.t;
        const today = todayISO();
        const monthKey = /^\d{4}-\d{2}$/.test(this.calendarMonth) ? this.calendarMonth : monthKeyOf(today);
        const days = monthGridDays(monthKey);
        const wrap = el("section", "thb-cal");
        const byDate = new Map<string, DashboardRow[]>();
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

        let selected = isValidISO(this.calendarSelected) ? this.calendarSelected : today;
        if (monthKeyOf(selected) !== monthKey) {
            selected = monthKeyOf(today) === monthKey ? today : `${monthKey}-01`;
        }
        this.calendarSelected = selected;

        const toolbar = el("div", "thb-cal__bar");
        const heading = el("div", "thb-cal__heading");
        const year = Number(monthKey.slice(0, 4));
        const month = Number(monthKey.slice(5, 7));
        heading.append(
            el("span", "thb-cal__month", fmt(t("calendarMonthLabel", "{year} 年 {month} 月"), {year, month})),
            el("span", "thb-cal__month-count", fmt(t("weekDayCount", "{n} 项"), {
                n: days.reduce((sum, day) => sum + (monthKeyOf(day) === monthKey ? (byDate.get(day)?.length ?? 0) : 0), 0),
            })),
        );
        const nav = el("div", "thb-cal__nav");
        const prev = el("button", "thb-soft-btn thb-cal__nav-btn", "‹");
        prev.type = "button";
        prev.dataset.action = "calendar-prev";
        prev.title = t("calendarPrev", "上个月");
        prev.setAttribute("aria-label", prev.title);
        const next = el("button", "thb-soft-btn thb-cal__nav-btn", "›");
        next.type = "button";
        next.dataset.action = "calendar-next";
        next.title = t("calendarNext", "下个月");
        next.setAttribute("aria-label", next.title);
        const backToday = el("button", "thb-soft-btn thb-cal__today-btn", t("calendarToday", "回到本月"));
        backToday.type = "button";
        backToday.dataset.action = "calendar-today";
        nav.append(prev, backToday, next);
        const addAny = el("button", "thb-soft-btn thb-cal__add-btn", `＋ ${t("calendarAddTask", "新增任务")}`);
        addAny.type = "button";
        addAny.dataset.action = "quick-open";
        addAny.dataset.kind = "task";
        addAny.dataset.date = selected;
        addAny.title = fmt(t("weekAddOn", "在 {date} 新建任务"), {date: selected});
        toolbar.append(heading, nav, addAny);
        wrap.append(toolbar);

        const weekdays = el("div", "thb-cal__weekdays");
        const weekdayLabels = t("weekdaysShort", "一,二,三,四,五,六,日").split(",");
        for (let index = 0; index < 7; index += 1) {
            weekdays.append(el("div", `thb-cal__weekday${index >= 5 ? " is-weekend" : ""}`, weekdayLabels[index] ?? "一二三四五六日"[index]));
        }
        wrap.append(weekdays);

        const grid = el("div", "thb-cal__grid");
        for (let index = 0; index < days.length; index += 1) {
            const day = days[index];
            const dayTasks = byDate.get(day) ?? [];
            const isOutside = monthKeyOf(day) !== monthKey;
            const isToday = day === today;
            const isSelected = day === selected;
            const cellClass = `thb-cal__cell${isOutside ? " is-outside" : ""}${isToday ? " is-today" : ""}${isSelected ? " is-selected" : ""}${index % 7 >= 5 ? " is-weekend" : ""}`;
            const cell = el("div", cellClass);
            cell.dataset.action = "calendar-day";
            cell.dataset.date = day;
            cell.title = day;
            const head = el("div", "thb-cal__dayhead");
            head.append(el("span", "thb-cal__daynum", String(Number(day.slice(8, 10)))));
            const add = el("button", "thb-cal__add", "＋");
            add.type = "button";
            add.dataset.action = "quick-open";
            add.dataset.kind = "task";
            add.dataset.date = day;
            add.title = fmt(t("weekAddOn", "在 {date} 新建任务"), {date: day});
            add.setAttribute("aria-label", add.title);
            head.append(add);
            cell.append(head);
            if (dayTasks.length > 0) {
                const chips = el("div", "thb-cal__chips");
                for (const row of dayTasks.slice(0, 3)) {
                    const status = taskStatus(row.data);
                    const doneLike = status === "done" || status === "cancelled";
                    const overdue = row.data.due === day && day < today && !doneLike;
                    const chipProject = taskProject(row.data, this.deps.getSettings().projects);
                    chips.append(el(
                        "span",
                        `thb-cal__chip${doneLike ? " is-done" : ""}${overdue ? " is-overdue" : ""}${chipProject ? ` has-project is-color-${chipProject.color}` : ""}`,
                        row.data.title || t("unnamedTask", "未命名任务"),
                    ));
                }
                if (dayTasks.length > 3) {
                    chips.append(el("span", "thb-cal__more", `+${dayTasks.length - 3}`));
                }
                cell.append(chips);
            }
            grid.append(cell);
        }
        wrap.append(grid);

        const selectedTasks = byDate.get(selected) ?? [];
        const panel = el("div", "thb-cal__panel");
        const panelHead = el("div", "thb-cal__panel-head");
        const panelTitle = el("div", "thb-cal__panel-title");
        panelTitle.append(
            el("span", "thb-cal__panel-date", selected),
            el("span", "thb-badge thb-badge--muted", fmt(t("weekDayCount", "{n} 项"), {n: selectedTasks.length})),
        );
        const panelAdd = el("button", "thb-soft-btn thb-cal__panel-add", `＋ ${t("calendarAddOnDay", "在这一天新增")}`);
        panelAdd.type = "button";
        panelAdd.dataset.action = "quick-open";
        panelAdd.dataset.kind = "task";
        panelAdd.dataset.date = selected;
        panelHead.append(panelTitle, panelAdd);
        panel.append(panelHead);
        if (selectedTasks.length === 0) {
            const panelGrid = el("div", "thb-cal__panel-grid");
            panelGrid.append(el("div", "thb-cal__empty", t("calendarDayEmpty", "这一天还没有任务")));
            panel.append(panelGrid);
        } else {
            const selectedGroups = this.taskProjectGroups(selectedTasks);
            if (selectedGroups) {
                panel.classList.add("is-grouped");
                for (const group of selectedGroups) {
                    panel.append(this.buildProjectGroupHead(group, true));
                    const panelGrid = el("div", "thb-cal__panel-grid");
                    for (const row of group.rows) {
                        panelGrid.append(this.buildTaskCard(row));
                    }
                    panel.append(panelGrid);
                }
            } else {
                const panelGrid = el("div", "thb-cal__panel-grid");
                for (const row of selectedTasks) {
                    panelGrid.append(this.buildTaskCard(row));
                }
                panel.append(panelGrid);
            }
        }
        wrap.append(panel);

        const undated = rows.filter((row) => !row.data.due);
        if (undated.length > 0) {
            const section = el("div", "thb-cal__undated");
            const undatedHead = el("div", "thb-cal__panel-head");
            undatedHead.append(el("div", "thb-cal__panel-title", t("calendarNoDate", "无日期任务")));
            undatedHead.append(el("span", "thb-badge thb-badge--muted", String(undated.length)));
            section.append(undatedHead);
            const undatedGroups = this.taskProjectGroups(undated);
            if (undatedGroups) {
                section.classList.add("is-grouped");
                for (const group of undatedGroups) {
                    section.append(this.buildProjectGroupHead(group, true));
                    const undatedGrid = el("div", "thb-cal__panel-grid");
                    for (const row of group.rows) {
                        undatedGrid.append(this.buildTaskCard(row));
                    }
                    section.append(undatedGrid);
                }
            } else {
                const undatedGrid = el("div", "thb-cal__panel-grid");
                for (const row of undated) {
                    undatedGrid.append(this.buildTaskCard(row));
                }
                section.append(undatedGrid);
            }
            wrap.append(section);
        }
        return wrap;
    }

    private buildTimeline(rows: DashboardRow[], showCreate = false): HTMLElement {
        const t = this.t;
        const today = todayISO();
        if (rows.length === 0) {
            return this.buildEmptyState(t("emptyTasks", "没有符合条件的任务"), showCreate);
        }
        const groups: Record<TimelineBucket, DashboardRow[]> = {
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
        const wrap = el("section", "thb-tl");
        for (const key of TIMELINE_BUCKETS) {
            const items = groups[key];
            if (items.length === 0) {
                continue;
            }
            const group = el("div", `thb-tl__group thb-tl__group--${key}`);
            const head = el("div", "thb-tl__head");
            const [labelKey, fallback] = labels[key];
            head.append(
                el("span", `thb-tl__dot thb-tl__dot--${key}`),
                el("span", "thb-tl__label", t(labelKey, fallback)),
                el("span", "thb-tl__count", fmt(t("weekDayCount", "{n} 项"), {n: items.length})),
            );
            const projectGroups = this.taskProjectGroups(items);
            if (projectGroups) {
                const cards = el("div", "thb-tl__cards thb-tl__cards--grouped");
                for (const projectGroup of projectGroups) {
                    const sub = el(
                        "div",
                        `thb-tl__pgroup${projectGroup.project ? ` is-color-${projectGroup.project.color}` : " is-ungrouped"}`,
                    );
                    sub.dataset.groupKey = projectGroup.key;
                    const inner = el("div", "thb-tl__pcards");
                    for (const row of projectGroup.rows) {
                        inner.append(this.buildTaskCard(row));
                    }
                    sub.append(this.buildProjectGroupHead(projectGroup, true), inner);
                    cards.append(sub);
                }
                group.append(head, cards);
            } else {
                const cards = el("div", "thb-tl__cards");
                for (const row of items) {
                    cards.append(this.buildTaskCard(row));
                }
                group.append(head, cards);
            }
            wrap.append(group);
        }
        return wrap;
    }

    private buildTaskTable(
        rows: DashboardRow[],
        groups: TaskProjectGroup<DashboardRow>[] | null = null,
    ): HTMLElement {
        const t = this.t;
        const today = todayISO();
        const wrap = el("div", "thb-tablewrap");
        const table = el("table", "thb-ttable");
        const thead = document.createElement("thead");
        const headRow = document.createElement("tr");
        const headers: {label: string; className?: string}[] = [
            {label: "", className: "thb-ttable__th--check"},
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
        for (const header of headers) {
            const th = el("th", `thb-ttable__th${header.className ? ` ${header.className}` : ""}`, header.label);
            if (header.className === "thb-ttable__th--check") {
                th.textContent = "✓";
            }
            headRow.append(th);
        }
        thead.append(headRow);
        table.append(thead);

        const tbody = document.createElement("tbody");
        type TableEntry = {type: "group"; group: TaskProjectGroup<DashboardRow>} | {type: "row"; row: DashboardRow};
        const entries: TableEntry[] = [];
        if (groups) {
            for (const group of groups) {
                entries.push({type: "group", group});
                for (const row of group.rows) {
                    entries.push({type: "row", row});
                }
            }
        } else {
            for (const row of rows) {
                entries.push({type: "row", row});
            }
        }
        for (const entry of entries) {
            if (entry.type === "group") {
                const groupRow = el("tr", "thb-ttable__grouprow");
                groupRow.dataset.groupKey = entry.group.key;
                const groupCell = document.createElement("td");
                groupCell.className = "thb-ttable__groupcell";
                groupCell.colSpan = headers.length;
                groupCell.append(this.buildProjectGroupHead(entry.group, true));
                groupRow.append(groupCell);
                tbody.append(groupRow);
                continue;
            }
            const row = entry.row;
            const data = row.data;
            const checked = isChecked(data, today);
            const pending = isTaskPending(data, today);
            const cancelled = isTaskCancelled(data);
            const overdue = pending && Boolean(data.due) && (data.due as string) < today;
            const tr = el("tr", `thb-ttable__row${checked ? " is-done" : ""}${cancelled ? " is-cancelled" : ""}${overdue ? " is-overdue" : ""}`);
            tr.dataset.id = row.id;

            const checkCell = el("td", "thb-ttable__cell thb-ttable__cell--check");
            checkCell.append(this.checkButton(row, checked ? t("markUndone", "取消完成") : t("markDone", "标记完成"), cancelled && !checked));

            const titleCell = el("td", "thb-ttable__cell thb-ttable__cell--task");
            const title = el("button", "thb-ttable__title", data.title || t("unnamedTask", "未命名任务"));
            title.type = "button";
            title.dataset.action = "open";
            title.dataset.id = row.id;
            title.title = row.storage === "standalone"
                ? this.t("standaloneTaskSourceHint", "仅保存在插件数据中，没有写入任何文档")
                : this.t("openSource", "打开来源文档");
            titleCell.append(title);

            const statusCell = el("td", "thb-ttable__cell");
            statusCell.append(this.buildStatusControl(row));

            const priorityCell = el("td", "thb-ttable__cell");
            priorityCell.append(this.buildPriorityControl(row));

            const dueCell = el("td", "thb-ttable__cell");
            dueCell.append(this.buildDueControl(row));

            const remindCell = el("td", "thb-ttable__cell");
            remindCell.append(this.buildRemindTimeControl(row));

            const projectCell = el("td", "thb-ttable__cell thb-ttable__cell--project");
            const parentProject = this.projectParentBadge(data);
            if (parentProject) {
                projectCell.append(parentProject);
            } else {
                projectCell.append(el("span", "thb-ttable__muted", "—"));
            }

            const estimateCell = el("td", "thb-ttable__cell thb-ttable__cell--muted");
            estimateCell.textContent = data.estimate && data.estimate > 0 ? minutesText(data.estimate, t) : "—";

            const tagsCell = el("td", "thb-ttable__cell thb-ttable__cell--tags");
            tagsCell.textContent = data.tags && data.tags.length > 0 ? data.tags.map((tag) => `#${tag}`).join(" ") : "—";

            const sourceCell = el("td", "thb-ttable__cell thb-ttable__cell--source");
            sourceCell.append(this.sourceButton(row));

            tr.append(checkCell, titleCell, statusCell, priorityCell, dueCell, remindCell, projectCell, estimateCell, tagsCell, sourceCell);
            tbody.append(tr);
        }
        table.append(tbody);
        wrap.append(table);
        return wrap;
    }

    private onTaskDragStart(event: DragEvent): void {
        const target = event.target as HTMLElement | null;
        const card = target?.closest<HTMLElement>(".thb-tcard.is-draggable");
        if (!card || !card.dataset.id) {
            return;
        }
        const row = this.rows.find((item) => item.id === card.dataset.id);
        if (!row || row.data.repeat) {
            return;
        }
        this.draggingTaskId = row.id;
        card.classList.add("is-dragging");
        if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", row.id);
        }
    }

    private onTaskDragOver(event: DragEvent): void {
        if (!this.draggingTaskId) {
            return;
        }
        const target = event.target as HTMLElement | null;
        const column = target?.closest<HTMLElement>(".thb-kb__col, .thb-wk__col");
        if (!column) {
            return;
        }
        event.preventDefault();
        if (event.dataTransfer) {
            event.dataTransfer.dropEffect = "move";
        }
        this.listEl?.querySelectorAll(".thb-kb__col.is-drop-target, .thb-wk__col.is-drop-target").forEach((node) => {
            if (node !== column) {
                node.classList.remove("is-drop-target");
            }
        });
        column.classList.add("is-drop-target");
    }

    private onTaskDragLeave(event: DragEvent): void {
        const target = event.target as HTMLElement | null;
        const column = target?.closest<HTMLElement>(".thb-kb__col, .thb-wk__col");
        if (!column) {
            return;
        }
        const related = event.relatedTarget as Node | null;
        if (related && column.contains(related)) {
            return;
        }
        column.classList.remove("is-drop-target");
    }

    private onTaskDrop(event: DragEvent): void {
        const target = event.target as HTMLElement | null;
        const column = target?.closest<HTMLElement>(".thb-kb__col, .thb-wk__col");
        const id = this.draggingTaskId;
        this.clearTaskDrag();
        if (!column || !id) {
            return;
        }
        event.preventDefault();
        const row = this.rows.find((item) => item.id === id);
        if (!row || row.data.repeat) {
            return;
        }
        const today = todayISO();
        if (column.classList.contains("thb-wk__col")) {
            // v0.24 周视图：拖到其它日期列即改期，数据写回同一任务块
            const date = column.dataset.date ?? "";
            if (isValidISO(date) && row.data.due !== date) {
                void this.mutate(row, (data) => postponeTask(data, date, today));
            }
            return;
        }
        const status = column.dataset.status;
        if (status !== "todo" && status !== "doing" && status !== "done" && status !== "cancelled") {
            return;
        }
        void this.mutate(row, (data) => setTaskStatus(data, status, today));
    }

    private clearTaskDrag(): void {
        this.draggingTaskId = null;
        this.listEl?.querySelectorAll(".is-dragging, .is-drop-target").forEach((node) => {
            node.classList.remove("is-dragging", "is-drop-target");
        });
    }

    private buildHabitRow(row: DashboardRow): HTMLElement {
        const t = this.t;
        const today = todayISO();
        const data = row.data;
        if (!data.repeat) {
            return el("div", "thb-dash__row", data.title);
        }
        const rule = data.repeat;
        const checked = isChecked(data, today);
        const paused = isHabitPaused(data, today);
        const skippedToday = isSkippedOn(data, today);
        const anchor = anchorOf(data, today);
        const history = new Set(data.history ?? []);
        const ctx = {skips: data.skips ?? [], pauses: data.pauses ?? []};
        const root = el("div", `thb-dash__row thb-dash__row--habit${checked ? " is-done" : ""}${paused ? " is-paused" : ""}`);

        const checkTitle = paused
            ? t("pausedBadge", "已暂停")
            : checked ? t("uncheckToday", "取消今日打卡") : t("checkToday", "今日打卡");
        root.append(this.checkButton(row, checkTitle, paused && !checked));

        const main = el("div", "thb-dash__main");
        main.dataset.action = "open";
        main.dataset.id = row.id;
        main.title = row.storage === "standalone"
            ? this.t("standaloneTaskSourceHint", "仅保存在插件数据中，没有写入任何文档")
            : this.t("openSource", "打开来源文档");
        main.append(el("div", "thb-dash__name", data.title || t("unnamedHabit", "未命名习惯")));

        const streak = currentStreak(rule, anchor, history, today, ctx);
        const best = bestStreak(rule, anchor, history, today, ctx);
        const [monthStart, monthEnd] = monthRange(today);
        const month = rangeStats(rule, anchor, history, monthStart, monthEnd, ctx);
        const meta = el("div", "thb-dash__meta");
        meta.append(badge(streak > 0 ? "thb-badge--streak" : "thb-badge--muted", streak > 0 ? `🔥 ${streakText(rule, streak, t)}` : t("habitNone", "尚未开始")));
        meta.append(badge("", bestStreakText(rule, best, t)));
        meta.append(badge("", fmt(t("habitMonth", "本月 {done}/{total}"), {done: month.done, total: month.expected})));
        if (isQuantityHabit(data) && data.quantity) {
            const actual = data.values?.[today] ?? 0;
            meta.append(badge("thb-badge--quantity", `🎯 ${quantityText(data.quantity, actual)}`));
        }
        meta.append(badge("thb-badge--repeat", `🔁 ${repeatText(rule, t)}`));
        if (paused) {
            meta.append(badge("thb-badge--paused", `⏸ ${t("pausedBadge", "已暂停")}`));
        }
        if (skippedToday && !checked && !paused) {
            meta.append(badge("thb-badge--skipped", `⏭ ${t("skippedBadge", "已跳过")}`));
        }
        main.append(meta);

        const visual = el("div", "thb-dash__habit");
        visual.append(this.buildWeekDots(data, rule, anchor, history, today), this.buildHeatmap(data, rule, anchor, history, today));
        main.append(visual);

        root.append(main, this.buildHabitTools(row), this.sourceButton(row));
        return root;
    }

    private buildWeekDots(data: ThData, rule: ThData["repeat"] & object, anchor: string, history: Set<string>, today: string): HTMLElement {
        const t = this.t;
        const names = weekdayNames(t);
        const wrap = el("div", "thb-week thb-week--dash");
        const week = currentWeek(today);
        const skips = new Set(data.skips ?? []);
        for (let index = 0; index < 7; index++) {
            const date = week[index];
            const cell = el("div", "thb-week__cell");
            if (date === today) {
                cell.classList.add("is-today");
            }
            if (date > today) {
                cell.classList.add("is-future");
            }
            cell.append(el("span", "thb-week__wd", names[index] ?? ""));
            const dot = el("span", "thb-dot");
            if (history.has(date)) {
                dot.classList.add("is-done");
            } else if (isPausedOn(data.pauses, date)) {
                dot.classList.add("is-paused");
            } else if (skips.has(date)) {
                dot.classList.add("is-skipped");
            } else if (isScheduledOn(rule, date, anchor)) {
                dot.classList.add("is-scheduled");
            } else {
                dot.classList.add("is-off");
            }
            cell.title = date;
            cell.append(dot);
            wrap.append(cell);
        }
        return wrap;
    }

    private buildHeatmap(data: ThData, rule: ThData["repeat"] & object, anchor: string, history: Set<string>, today: string): HTMLElement {
        const wrap = el("div", "thb-heat");
        wrap.title = this.t("heatmapTitle", "最近 12 周");
        const columns = heatmapWeeks(today, 12);
        const skips = new Set(data.skips ?? []);
        for (const column of columns) {
            const col = el("div", "thb-heat__col");
            for (const cell of column) {
                const square = el("span", "thb-heat__cell");
                if (history.has(cell.date)) {
                    square.classList.add("is-done");
                } else if (isPausedOn(data.pauses, cell.date)) {
                    square.classList.add("is-paused");
                } else if (skips.has(cell.date)) {
                    square.classList.add("is-skipped");
                } else if (!cell.future && isScheduledOn(rule, cell.date, anchor)) {
                    square.classList.add("is-missed");
                } else if (cell.future && isScheduledOn(rule, cell.date, anchor)) {
                    square.classList.add("is-planned");
                } else {
                    square.classList.add("is-off");
                }
                if (cell.date === today) {
                    square.classList.add("is-today");
                }
                square.title = cell.date;
                col.append(square);
            }
            wrap.append(col);
        }
        return wrap;
    }

/* ------------------------------------------------------------------ */
    /* 今日重点                                                            */
    /* ------------------------------------------------------------------ */

    private autoFocusIds(): string[] {
        const today = todayISO();
        const score = (row: DashboardRow): number => {
            let value = (row.data.priority ?? 0) * 10;
            if (row.data.due) {
                if (row.data.due < today) {
                    value += 30;
                } else if (row.data.due === today) {
                    value += 20;
                } else {
                    value += 5;
                }
            }
            return value;
        };
        return this.taskRows()
            .filter((row) => isTaskPending(row.data, today))
            .sort((a, b) => score(b) - score(a))
            .slice(0, 3)
            .map((row) => row.id);
    }

    private currentFocusIds(): string[] {
        const settings = this.deps.getSettings();
        const today = todayISO();
        return settings.focusDate === today && settings.focusIds.length > 0
            ? settings.focusIds.slice(0, 3)
            : this.autoFocusIds();
    }

    private async addFocus(id: string): Promise<void> {
        const t = this.t;
        const existing = this.currentFocusIds();
        if (existing.includes(id)) {
            return;
        }
        if (existing.length >= 3) {
            showMessage(t("focusLimit", "今日重点最多选择 3 项"), 3000, "error");
            return;
        }
        try {
            await this.deps.updateSettings({focusDate: todayISO(), focusIds: [...existing, id].slice(0, 3)});
        } catch (error) {
            showMessage(this.errorText(error, t("saveFailed", "保存失败")), 4000, "error");
            return;
        }
        this.todayPickerOpen = false;
        this.render();
    }

    private async removeFocus(id: string): Promise<void> {
        const existing = this.currentFocusIds();
        const next = existing.filter((item) => item !== id);
        try {
            await this.deps.updateSettings({focusDate: todayISO(), focusIds: next});
        } catch (error) {
            showMessage(this.errorText(error, this.t("saveFailed", "保存失败")), 4000, "error");
            return;
        }
        if (next.length === 0) {
            showMessage(this.t("focusResetAuto", "已恢复自动推荐"), 2500, "info");
        }
        this.render();
    }

    private async resetFocus(): Promise<void> {
        try {
            await this.deps.updateSettings({focusIds: [], focusDate: undefined});
        } catch (error) {
            showMessage(this.errorText(error, this.t("saveFailed", "保存失败")), 4000, "error");
            return;
        }
        this.todayPickerOpen = false;
        this.render();
    }

    /* ------------------------------------------------------------------ */
    /* 快速新增                                                            */
    /* ------------------------------------------------------------------ */

    private openQuickAdd(kind: "task" | "habit", date?: string): void {
        this.quickAddKind = kind;
        this.quickAddOpen = true;
        this.quickEditRowId = undefined;
        this.quickPrefillDate = date && isValidISO(date) ? date : undefined;
        this.renderQuickAddModal();
    }

    /** 打开已有任务/习惯的编辑弹窗（复用快速新增表单，保持原有重复规则等高级字段不变）。 */
    private openEditRow(row: DashboardRow): void {
        this.quickAddKind = row.data.kind === "habit" ? "habit" : "task";
        this.quickAddOpen = true;
        this.quickPrefillDate = undefined;
        this.quickEditRowId = row.id;
        this.renderQuickAddModal();
    }

    /** 从标题中识别自然语言日期时间，并自动回填截止日期和提醒时间。 */
    private detectQuickAddDate(): void {
        const t = this.t;
        const modal = this.container.querySelector<HTMLElement>(".thb-quickadd");
        if (!modal) {
            return;
        }
        const titleInput = modal.querySelector<HTMLInputElement>('[data-qa-field="title"]');
        const dueInput = modal.querySelector<HTMLInputElement>('[data-qa-field="due"]');
        const remindInput = modal.querySelector<HTMLInputElement>('[data-qa-field="remindTime"]');
        const repeatPicker = modal.querySelector<HTMLElement>('[data-picker="repeat"]');
        const status = modal.querySelector<HTMLElement>("[data-qa-detect-status]");
        const raw = (titleInput?.value ?? "").trim();
        if (!raw) {
            if (status) {
                status.textContent = t("smartDateNeedTitle", "请先输入任务标题");
                status.className = "thb-detect-status is-error";
            }
            showMessage(t("smartDateNeedTitle", "请先输入任务标题"), 2500, "error");
            titleInput?.focus();
            return;
        }
        const result = parseNaturalDateTime(raw, todayISO());
        if (!result.date && !result.time) {
            if (status) {
                status.textContent = `❌ ${t("smartDateNotFound", "未识别到日期或时间")}`;
                status.className = "thb-detect-status is-error";
            }
            showMessage(t("smartDateNotFound", "未识别到日期或时间"), 2500, "error");
            return;
        }
        if (dueInput && result.date) {
            dueInput.value = result.date;
        }
        if (remindInput && result.time) {
            remindInput.value = result.time;
        }
        if (titleInput && result.cleanTitle) {
            titleInput.value = result.cleanTitle;
        }
        if (repeatPicker && result.repeat) {
            const repeatValue = encodeRepeatValue(result.repeat);
            setPickerValue(repeatPicker, repeatValue, repeatSelectLabel(repeatValue, t));
        }
        const parts: string[] = [];
        if (result.date) {
            parts.push(`📅 ${result.date}`);
        }
        if (result.time) {
            parts.push(`⏰ ${result.time}`);
        }
        if (result.repeat) {
            parts.push(`🔁 ${repeatSelectLabel(encodeRepeatValue(result.repeat), t)}`);
        }
        const summary = parts.join(" ");
        if (status) {
            status.textContent = `✓ ${summary}`;
            status.className = "thb-detect-status is-ok";
        }
        showMessage(fmt(t("smartDateApplied", "已识别并填好：{value}"), {value: summary}), 2500, "info");
    }

    private async loadMiscDocs(): Promise<void> {
        try {
            this.miscDocs = await this.deps.fetchDocs();
            this.miscDocsLoaded = true;
        } catch (error) {
            showMessage(this.errorText(error, this.t("loadDocsFailed", "加载文档列表失败")), 4000, "error");
        } finally {
            this.miscLoadingDocs = false;
            if (this.settingsOpen) {
                this.updateMiscDocResults();
            }
        }
    }

    private updateMiscDocResults(): void {
        const modal = this.container.querySelector<HTMLElement>(".thb-settings-modal");
        const results = modal?.querySelector<HTMLElement>("[data-misc-doc-results]");
        const status = modal?.querySelector<HTMLElement>("[data-misc-doc-status]");
        if (!modal || !results || !status) {
            return;
        }
        const t = this.t;
        const noDoc = this.deps.getSettings().quickAddWriteToDocument !== true;
        const search = modal.querySelector<HTMLInputElement>("[data-misc-doc-search]");
        if (search) {
            if (search.value !== this.miscDocSearch) {
                search.value = this.miscDocSearch;
            }
            search.disabled = noDoc || this.miscLoadingDocs;
        }
        results.replaceChildren();
        status.classList.remove("is-selected");
        if (this.miscLoadingDocs) {
            status.textContent = t("loading", "正在加载…");
            results.hidden = true;
            return;
        }
        const selectedDoc = this.miscSelectedDocId
            ? this.miscDocs.find((doc) => doc.id === this.miscSelectedDocId)
            : undefined;
        const term = this.miscDocSearch.trim().toLowerCase();
        if (selectedDoc) {
            status.textContent = fmt(t("quickAddDocSelected", "已选择：{path}"), {path: selectedDoc.hpath || selectedDoc.title});
            status.classList.add("is-selected");
        } else if (this.miscDocsLoaded && this.miscDocs.length === 0) {
            status.textContent = t("quickAddNoDocs", "还没有可选文档");
        } else {
            status.textContent = t("quickAddDocSearchHint", "输入关键词搜索文档");
        }
        const docs = term
            ? this.miscDocs.filter((doc) => `${doc.title} ${doc.hpath}`.toLowerCase().includes(term))
            : [];
        if (term && docs.length === 0) {
            results.append(el("div", "thb-form-hint thb-qa-doc__empty", t("quickAddNoMatchingDocs", "没有匹配的文档")));
            results.hidden = false;
        } else if (docs.length > 0) {
            for (const doc of docs) {
                const button = document.createElement("button");
                button.type = "button";
                button.className = `thb-qa-doc__item${doc.id === this.miscSelectedDocId ? " is-selected" : ""}`;
                button.dataset.action = "misc-doc-pick";
                button.dataset.id = doc.id;
                button.title = doc.hpath || doc.title;
                button.textContent = doc.hpath || doc.title;
                button.disabled = noDoc;
                results.append(button);
            }
            results.hidden = false;
        } else {
            results.hidden = true;
        }
    }

    private syncMiscSettingsUI(): void {
        const misc = this.container.querySelector<HTMLElement>('.thb-settings-modal [data-settings-section="misc"]');
        if (!misc) {
            return;
        }
        const settings = this.deps.getSettings();
        const noDoc = settings.quickAddWriteToDocument !== true;
        const box = misc.querySelector<HTMLInputElement>('[data-misc-field="noDoc"]');
        if (box) {
            box.checked = noDoc;
        }
        misc.querySelector<HTMLElement>("[data-misc-target]")?.classList.toggle("is-disabled", noDoc);
        misc.querySelectorAll<HTMLButtonElement>('[data-action="misc-target"]').forEach((button) => {
            button.classList.toggle("is-active", button.dataset.mode === settings.quickAddDocMode);
            button.disabled = noDoc;
        });
        misc.querySelectorAll<HTMLElement>("[data-misc-target-panel]").forEach((panel) => {
            panel.hidden = panel.dataset.miscTargetPanel !== settings.quickAddDocMode;
        });
        this.updateMiscDocResults();
    }

    private async saveMiscSettings(patch: Partial<PluginSettings>): Promise<void> {
        try {
            await this.deps.updateSettings(patch);
            if (this.settingsOpen) {
                this.syncMiscSettingsUI();
            }
        } catch (error) {
            showMessage(this.errorText(error, this.t("saveFailed", "保存失败")), 4000, "error");
        }
    }

    private renderQuickAddModal(): void {
        this.container.querySelectorAll(".thb-quickadd").forEach((node) => node.remove());
        if (!this.quickAddOpen) {
            return;
        }
        const modal = buildQuickAdd(this.extHost());
        modal.classList.add("thb-quickadd");
        this.container.append(modal);
        const titleInput = this.container.querySelector<HTMLInputElement>('[data-qa-field="title"]');
        window.setTimeout(() => titleInput?.focus(), 0);
    }

    private closeQuickAdd(): void {
        this.quickAddOpen = false;
        this.quickPrefillDate = undefined;
        this.quickEditRowId = undefined;
        this.quickSubmitting = false;
        this.container.querySelectorAll(".thb-quickadd").forEach((node) => node.remove());
    }

    private openDeleteConfirm(row: DashboardRow): void {
        this.deleteTargetId = row.id;
        this.deleteSubmitting = false;
        this.renderDeleteConfirm();
    }

    private closeDeleteConfirm(): void {
        this.deleteTargetId = null;
        this.deleteSubmitting = false;
        this.container.querySelectorAll(".thb-delete-confirm").forEach((node) => node.remove());
    }

    private renderDeleteConfirm(): void {
        this.container.querySelectorAll(".thb-delete-confirm").forEach((node) => node.remove());
        const row = this.rows.find((item) => item.id === this.deleteTargetId);
        if (!row) {
            return;
        }
        const t = this.t;
        const isHabit = row.data.kind === "habit";
        const overlay = el("div", "thb-modal thb-delete-confirm");
        const panel = el("div", "thb-modal__panel thb-delete-confirm__panel");
        panel.setAttribute("role", "dialog");
        panel.setAttribute("aria-modal", "true");
        const head = el("div", "thb-modal__head");
        const title = el("div", "thb-modal__title", isHabit
            ? `🗑 ${t("deleteRowTitleHabit", "删除习惯？")}`
            : `🗑 ${t("deleteRowTitleTask", "删除任务？")}`);
        const close = el("button", "thb-card__edit", "×");
        close.type = "button";
        close.dataset.action = "delete-row-cancel";
        close.title = t("close", "关闭");
        close.setAttribute("aria-label", t("close", "关闭"));
        head.append(title, close);
        const body = el("div", "thb-delete-confirm__body");
        const rowTitle = String(row.data.title || t("unnamed", "未命名"));
        const message = row.storage === "standalone"
            ? fmt(t("deleteRowBodyStandalone", "将删除「{title}」。它仅保存在插件数据中，不会影响思源文档。"), {title: rowTitle})
            : fmt(t("deleteRowBodyBlock", "将删除「{title}」以及它在思源中的块，删除后无法恢复。"), {title: rowTitle});
        body.append(el("div", "thb-delete-confirm__text", message));
        const actions = el("div", "thb-modal__actions");
        const cancel = el("button", "thb-btn", t("cancel", "取消"));
        cancel.type = "button";
        cancel.dataset.action = "delete-row-cancel";
        const confirm = el("button", "thb-btn thb-btn--danger", `🗑 ${t("deleteRowConfirm", "确认删除")}`);
        confirm.type = "button";
        confirm.dataset.action = "delete-row-confirm";
        actions.append(cancel, confirm);
        panel.append(head, body, actions);
        overlay.append(panel);
        this.container.append(overlay);
        window.setTimeout(() => cancel.focus(), 0);
    }

    private openBulkDeleteConfirm(): void {
        const ids = Array.from(this.selected).filter((id) => this.rows.some((row) => row.id === id && row.data.kind === "task"));
        if (ids.length === 0) {
            return;
        }
        this.bulkDeleteTargets = ids;
        this.bulkDeleteSubmitting = false;
        this.renderBulkDeleteConfirm();
    }

    private closeBulkDeleteConfirm(): void {
        this.bulkDeleteTargets = null;
        this.bulkDeleteSubmitting = false;
        this.container.querySelectorAll(".thb-bulk-delete-confirm").forEach((node) => node.remove());
    }

    private renderBulkDeleteConfirm(): void {
        this.container.querySelectorAll(".thb-bulk-delete-confirm").forEach((node) => node.remove());
        const ids = this.bulkDeleteTargets;
        if (!ids || ids.length === 0) {
            return;
        }
        const t = this.t;
        const rows = ids
            .map((id) => this.rows.find((row) => row.id === id))
            .filter((row): row is DashboardRow => Boolean(row));
        if (rows.length === 0) {
            this.bulkDeleteTargets = null;
            return;
        }
        const docCount = rows.filter((row) => row.storage !== "standalone").length;
        const overlay = el("div", "thb-modal thb-bulk-delete-confirm");
        const panel = el("div", "thb-modal__panel thb-delete-confirm__panel");
        panel.setAttribute("role", "dialog");
        panel.setAttribute("aria-modal", "true");
        const head = el("div", "thb-modal__head");
        const title = el("div", "thb-modal__title", fmt(t("bulkDeleteTitle", "删除所选的 {n} 项任务？"), {n: rows.length}));
        const close = el("button", "thb-card__edit", "×");
        close.type = "button";
        close.dataset.action = "bulk-delete-cancel";
        close.title = t("close", "关闭");
        close.setAttribute("aria-label", t("close", "关闭"));
        head.append(title, close);
        const body = el("div", "thb-delete-confirm__body");
        const message = docCount > 0
            ? fmt(t("bulkDeleteBody", "将删除所选的 {n} 项任务，其中 {doc} 项会同时删除思源文档中的块，删除后无法恢复。"), {n: rows.length, doc: docCount})
            : fmt(t("bulkDeleteBodyStandalone", "将删除所选的 {n} 项任务。它们仅保存在插件数据中，不会影响思源文档。"), {n: rows.length});
        body.append(el("div", "thb-delete-confirm__text", message));
        const actions = el("div", "thb-modal__actions");
        const cancel = el("button", "thb-btn", t("cancel", "取消"));
        cancel.type = "button";
        cancel.dataset.action = "bulk-delete-cancel";
        const confirm = el("button", "thb-btn thb-btn--danger", t("bulkDeleteConfirm", "确认删除所选"));
        confirm.type = "button";
        confirm.dataset.action = "bulk-delete-confirm";
        actions.append(cancel, confirm);
        panel.append(head, body, actions);
        overlay.append(panel);
        this.container.append(overlay);
        window.setTimeout(() => cancel.focus(), 0);
    }

    private async confirmBulkDelete(): Promise<void> {
        if (this.bulkDeleteSubmitting || !this.bulkDeleteTargets?.length) {
            return;
        }
        const ids = [...this.bulkDeleteTargets];
        this.bulkDeleteSubmitting = true;
        const confirmBtn = this.container.querySelector<HTMLButtonElement>('.thb-bulk-delete-confirm [data-action="bulk-delete-confirm"]');
        if (confirmBtn) {
            confirmBtn.disabled = true;
            confirmBtn.textContent = this.t("deleting", "删除中…");
        }
        let deleted = 0;
        const failed: string[] = [];
        for (const id of ids) {
            const row = this.rows.find((item) => item.id === id);
            if (!row) {
                this.selected.delete(id);
                continue;
            }
            try {
                await this.deps.deleteRow(row);
                deleted += 1;
                this.selected.delete(id);
                this.optimistic.delete(id);
                this.busy.delete(id);
            } catch (error) {
                failed.push(this.errorText(error, String(row.data.title || this.t("unnamed", "未命名"))));
            }
        }
        this.bulkDeleteSubmitting = false;
        this.closeBulkDeleteConfirm();
        if (deleted > 0) {
            showMessage(fmt(this.t("bulkDeleteDone", "已删除 {n} 项任务"), {n: deleted}), 2400, "info");
        }
        if (failed.length > 0) {
            showMessage(fmt(this.t("bulkDeleteFailed", "有 {n} 项删除失败：{detail}"), {n: failed.length, detail: failed.join("；")}), 5000, "error");
        }
        this.bulkMenu = null;
        await this.refresh(false);
    }

    private openPostponeCustom(targetValue: {rowId?: string; bulk?: boolean}): void {
        this.postponeCustomTarget = targetValue;
        this.renderPostponeCustom();
    }

    private closePostponeCustom(): void {
        this.postponeCustomTarget = null;
        this.container.querySelectorAll(".thb-postpone-modal").forEach((node) => node.remove());
    }

    private renderPostponeCustom(): void {
        this.container.querySelectorAll(".thb-postpone-modal").forEach((node) => node.remove());
        const state = this.postponeCustomTarget;
        if (!state) {
            return;
        }
        const t = this.t;
        const today = todayISO();
        const row = state.rowId ? this.rows.find((item) => item.id === state.rowId) : undefined;
        if (state.rowId && !row) {
            this.postponeCustomTarget = null;
            return;
        }
        const base = row?.data.due && row.data.due > today ? row.data.due : today;
        const defaultDate = addDays(base, 1);
        const pendingCount = state.bulk
            ? this.selectedTaskRows().filter((item) => isTaskPending(item.data, today)).length
            : 0;

        const overlay = el("div", "thb-modal thb-postpone-modal");
        const panel = el("div", "thb-modal__panel thb-postpone-modal__panel");
        panel.setAttribute("role", "dialog");
        panel.setAttribute("aria-modal", "true");
        const head = el("div", "thb-modal__head");
        const title = el("div", "thb-modal__title", `⏰ ${t("postponeCustomTitle", "推迟到哪天？")}`);
        const close = el("button", "thb-card__edit", "×");
        close.type = "button";
        close.title = t("close", "关闭");
        close.setAttribute("aria-label", t("close", "关闭"));
        head.append(title, close);

        const body = el("div", "thb-postpone-modal__body");
        const hintText = state.bulk
            ? fmt(t("postponeCustomBulkHint", "将把所选的 {n} 项待办任务改到下面这个日期"), {n: pendingCount})
            : fmt(t("postponeCustomRowHint", "「{title}」的新截止日期"), {title: String(row?.data.title || t("unnamed", "未命名"))});
        body.append(el("div", "thb-postpone-modal__hint", hintText));
        const field = el("label", "thb-form-row");
        field.append(el("span", "thb-form-row__label", t("postponeCustomDateLabel", "新的截止日期")));
        const input = document.createElement("input");
        input.type = "date";
        input.className = "b3-text-field thb-input thb-postpone-modal__date";
        input.value = defaultDate;
        input.dataset.postponeDate = "1";
        field.append(input);
        body.append(field);

        const actions = el("div", "thb-modal__actions");
        const cancel = el("button", "thb-btn thb-btn--cancel", t("cancel", "取消"));
        cancel.type = "button";
        const confirm = el("button", "thb-btn thb-btn--primary", `✓ ${t("postponeConfirm", "确认推迟")}`);
        confirm.type = "button";
        actions.append(cancel, confirm);

        const closeModal = (): void => this.closePostponeCustom();
        close.addEventListener("click", closeModal);
        cancel.addEventListener("click", closeModal);
        overlay.addEventListener("click", (event) => {
            if (event.target === overlay) {
                closeModal();
            }
        });
        const applyDate = async (): Promise<void> => {
            const nextDate = input.value;
            if (!isValidISO(nextDate)) {
                showMessage(t("postponeDateRequired", "请选择推迟日期"), 2500, "error");
                input.focus();
                return;
            }
            const current = this.postponeCustomTarget;
            if (!current) {
                return;
            }
            confirm.disabled = true;
            if (current.bulk) {
                this.closePostponeCustom();
                await this.bulkPostpone(nextDate as ISODate);
                return;
            }
            const targetRow = this.rows.find((item) => item.id === current.rowId);
            this.closePostponeCustom();
            if (!targetRow) {
                return;
            }
            await this.mutate(targetRow, (data) => postponeTask(data, nextDate as ISODate, todayISO()));
            showMessage(fmt(t("postponeDone", "已推迟到 {date}"), {date: nextDate}), 2200, "info");
        };
        confirm.addEventListener("click", () => {
            void applyDate();
        });
        input.addEventListener("keydown", (event) => {
            if (event.key === "Enter") {
                event.preventDefault();
                void applyDate();
            } else if (event.key === "Escape") {
                event.preventDefault();
                closeModal();
            }
        });

        panel.append(head, body, actions);
        overlay.append(panel);
        this.container.append(overlay);
        window.setTimeout(() => input.focus(), 0);
    }

    private async confirmDeleteRow(): Promise<void> {
        if (this.deleteSubmitting || !this.deleteTargetId) {
            return;
        }
        const id = this.deleteTargetId;
        const row = this.rows.find((item) => item.id === id);
        if (!row) {
            this.closeDeleteConfirm();
            return;
        }
        this.deleteSubmitting = true;
        const confirmBtn = this.container.querySelector<HTMLButtonElement>('.thb-delete-confirm [data-action="delete-row-confirm"]');
        if (confirmBtn) {
            confirmBtn.disabled = true;
            confirmBtn.textContent = this.t("deleting", "删除中…");
        }
        try {
            await this.deps.deleteRow(row);
            this.selected.delete(id);
            this.optimistic.delete(id);
            this.busy.delete(id);
            if (this.deleteTargetId === id) {
                this.closeDeleteConfirm();
            }
            showMessage(this.t("deleteRowDone", "已删除"), 2200, "info");
            await this.refresh(false);
        } catch (error) {
            this.deleteSubmitting = false;
            if (confirmBtn?.isConnected) {
                confirmBtn.disabled = false;
                confirmBtn.textContent = `🗑 ${this.t("deleteRowConfirm", "确认删除")}`;
            }
            showMessage(this.errorText(error, this.t("deleteFailed", "删除失败")), 4000, "error");
        }
    }

    private switchQuickKind(kind: "task" | "habit"): void {
        this.quickAddKind = kind;
        const modal = this.container.querySelector<HTMLElement>(".thb-quickadd");
        if (!modal) {
            return;
        }
        modal.querySelectorAll<HTMLElement>(".thb-modal__kind [data-kind]").forEach((button) => {
            button.classList.toggle("is-active", button.dataset.kind === kind);
        });
        modal.querySelectorAll<HTMLElement>("[data-qa-group]").forEach((group) => {
            group.hidden = group.dataset.qaGroup !== kind;
        });
    }

    private readQuickSubtasks(modal: HTMLElement, existing: ThSubtask[] = []): ThSubtask[] {
        const byId = new Map(existing.map((item) => [item.id, item]));
        const result: ThSubtask[] = [];
        modal.querySelectorAll<HTMLElement>("[data-quick-subtask-row]").forEach((row, index) => {
            const title = row.querySelector<HTMLInputElement>("[data-subtask-title]")?.value.trim() ?? "";
            if (!title) {
                return;
            }
            const id = row.dataset.subtaskId || `s${Date.now().toString(36)}${index}`;
            const done = Boolean(row.querySelector<HTMLInputElement>("[data-subtask-done]")?.checked);
            const previous = byId.get(id);
            result.push({
                ...(previous ?? {}),
                id,
                title: title.slice(0, 200),
                done,
            });
        });
        return result;
    }

    private async submitQuickAdd(): Promise<void> {
        if (this.quickSubmitting) {
            return;
        }
        const t = this.t;
        const modal = this.container.querySelector<HTMLElement>(".thb-quickadd");
        if (!modal) {
            return;
        }
        const getField = (name: string): HTMLInputElement | HTMLSelectElement | null =>
            modal.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-qa-field="${name}"]`);
        const activeKind = modal.querySelector<HTMLElement>(".thb-modal__kind .is-active")?.dataset.kind;
        const kind: "task" | "habit" = activeKind === "habit" ? "habit" : "task";
        const titleInput = getField("title") as HTMLInputElement | null;
        const title = (titleInput?.value ?? "").trim();
        if (!title) {
            showMessage(t("quickAddTitleRequired", "请输入任务或习惯标题"), 3000, "error");
            titleInput?.focus();
            return;
        }
        const editRow = this.quickEditRowId ? this.rows.find((row) => row.id === this.quickEditRowId) : undefined;
        if (editRow) {
            const submit = modal.querySelector<HTMLButtonElement>('[data-action="quick-submit"]');
            if (submit) {
                submit.disabled = true;
            }
            this.quickSubmitting = true;
            try {
                const editToday = todayISO();
                let next: ThData;
                if (editRow.data.kind === "task") {
                    const dueRaw = (getField("due")?.value ?? "").trim();
                    const due = dueRaw && isValidISO(dueRaw) ? dueRaw : null;
                    const remindRaw = (getField("remindTime")?.value ?? "").trim();
                    const remindTime = due && /^([01]\d|2[0-3]):[0-5]\d$/.test(remindRaw) ? remindRaw : null;
                    const priorityRaw = Number(getField("priority")?.value ?? "0");
                    const priority: ThPriority = priorityRaw === 1 || priorityRaw === 2 || priorityRaw === 3 ? priorityRaw : 0;
                    const estimateRaw = (getField("estimate")?.value ?? "").trim();
                    const estimateNum = Number(estimateRaw);
                    const estimate = estimateRaw && Number.isFinite(estimateNum) && estimateNum > 0
                        ? Math.min(1440, Math.round(estimateNum))
                        : null;
                    const repeatChoice = decodeRepeatSelectValue(getField("repeat")?.value ?? "", due ?? undefined);
                    const projectId = (getField("projectId")?.value ?? "").trim() || null;
                    const subtasks = this.readQuickSubtasks(modal, editRow.data.subtasks ?? []);
                    next = applyPatch(editRow.data, {
                        title,
                        due,
                        remindTime,
                        priority,
                        estimate,
                        tags: parseTagsInput(getField("tags")?.value ?? ""),
                        projectId,
                        subtasks,
                        ...(repeatChoice !== undefined ? {repeat: repeatChoice} : {}),
                    }, editToday);
                } else {
                    const targetRaw = (getField("target")?.value ?? "").trim();
                    const targetNum = Number(targetRaw);
                    const unit = (getField("unit")?.value ?? "").trim();
                    const step = editRow.data.quantity?.step;
                    const quantity = targetRaw && Number.isFinite(targetNum) && targetNum > 0
                        ? {target: targetNum, ...(unit ? {unit} : {}), ...(step ? {step} : {})}
                        : null;
                    next = applyPatch(editRow.data, {
                        title,
                        tags: parseTagsInput(getField("tags-habit")?.value ?? ""),
                        quantity,
                    }, editToday);
                }
                await this.deps.writeEntity(editRow, next);
                showMessage(t("editRowSaved", "已保存修改"), 2200, "info");
                this.closeQuickAdd();
                await this.refresh(false);
            } catch (error) {
                this.quickSubmitting = false;
                if (submit) {
                    submit.disabled = false;
                }
                showMessage(this.errorText(error, t("saveFailed", "保存失败")), 5000, "error");
            }
            return;
        }
        const input: QuickAddInput = {kind, title};
        const settings = this.deps.getSettings();
        if (!settings.quickAddWriteToDocument) {
            input.writeToDocument = false;
        } else {
            const mode: QuickAddDocMode = settings.quickAddDocMode === "daily" || settings.quickAddDocMode === "doc"
                ? settings.quickAddDocMode
                : "inbox";
            input.targetMode = mode;
            if (mode === "doc") {
                const docId = (settings.quickAddDocId ?? "").trim();
                if (!docId) {
                    showMessage(t("quickAddDocRequiredInSettings", "请先到「设置 → 杂项」搜索并选择要写入的文档"), 4000, "error");
                    return;
                }
                input.docId = docId;
            }
        }
        if (kind === "task") {
            const due = (getField("due")?.value ?? "").trim();
            if (due && isValidISO(due)) {
                input.due = due;
                const remindTime = (getField("remindTime")?.value ?? "").trim();
                if (/^([01]\d|2[0-3]):[0-5]\d$/.test(remindTime)) {
                    input.remindTime = remindTime;
                }
            }
            const priority = Number(getField("priority")?.value ?? "0");
            if (priority === 0 || priority === 1 || priority === 2 || priority === 3) {
                input.priority = priority as ThPriority;
            }
            const estimateRaw = (getField("estimate")?.value ?? "").trim();
            if (estimateRaw) {
                const estimate = Number(estimateRaw);
                if (Number.isFinite(estimate) && estimate > 0) {
                    input.estimate = Math.min(1440, Math.round(estimate));
                }
            }
            const tags = parseTagsInput(getField("tags")?.value ?? "");
            if (tags.length > 0) {
                input.tags = tags;
            }
            const repeatChoice = decodeRepeatSelectValue(getField("repeat")?.value ?? "", input.due);
            if (repeatChoice) {
                input.repeat = repeatChoice;
            }
            const projectId = (getField("projectId")?.value ?? "").trim();
            if (projectId) {
                input.projectId = projectId;
            }
            const subtasks = this.readQuickSubtasks(modal);
            if (subtasks.length > 0) {
                input.subtasks = subtasks;
            }
        } else {
            const tags = parseTagsInput(getField("tags-habit")?.value ?? "");
            if (tags.length > 0) {
                input.tags = tags;
            }
            const targetRaw = (getField("target")?.value ?? "").trim();
            if (targetRaw) {
                const target = Number(targetRaw);
                if (Number.isFinite(target) && target > 0) {
                    const unit = (getField("unit")?.value ?? "").trim();
                    input.quantity = {target, ...(unit ? {unit} : {})};
                }
            }
        }
        const submit = modal.querySelector<HTMLButtonElement>('[data-action="quick-submit"]');
        if (submit) {
            submit.disabled = true;
        }
        this.quickSubmitting = true;
        try {
            const result = await this.deps.quickAdd(input);
            showMessage(
                result.storage === "standalone"
                    ? t("quickAddedLocal", "已添加为本地任务（不写入文档）")
                    : fmt(t("quickAdded", "已添加到《{doc}》"), {doc: result.docTitle}),
                2500,
                "info",
            );
            this.closeQuickAdd();
            // SQL 索引可能稍慢，分两次刷新让新块尽快出现在面板中
            await this.refresh(false);
            const timer = window.setTimeout(() => {
                void this.refresh(false);
            }, 1200);
            this.delayedTimers.push(timer);
            const timer2 = window.setTimeout(() => {
                void this.refresh(false);
            }, 3000);
            this.delayedTimers.push(timer2);
        } catch (error) {
            this.quickSubmitting = false;
            if (submit) {
                submit.disabled = false;
            }
            showMessage(this.errorText(error, t("quickAddFailed", "添加失败")), 5000, "error");
        }
    }

    /* ------------------------------------------------------------------ */
    /* 保存筛选                                                            */
    /* ------------------------------------------------------------------ */

    private async saveCurrentFilter(): Promise<void> {
        const t = this.t;
        const input = this.savedFiltersEl?.querySelector<HTMLInputElement>(".thb-saved-form__input");
        const name = (input?.value ?? "").trim().slice(0, 40);
        if (!name) {
            showMessage(t("savedFilterNameRequired", "请给筛选起个名字"), 3000, "error");
            input?.focus();
            return;
        }
        const current = this.deps.getSettings().savedFilters;
        const filter = {
            id: `flt_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
            name,
            status: this.filters.status,
            due: this.filters.due,
            query: this.filters.query,
            ...(this.filters.due === "custom"
                ? {customFrom: this.filters.customFrom, customTo: this.filters.customTo}
                : {}),
        };
        try {
            await this.deps.updateSettings({savedFilters: [...current, filter]});
        } catch (error) {
            showMessage(this.errorText(error, t("saveFailed", "保存失败")), 4000, "error");
            return;
        }
        this.filterSaveOpen = false;
        this.render();
        showMessage(t("savedFilterSaved", "筛选已保存"), 2200, "info");
    }

    private applySavedFilter(id: string): void {
        const filter = this.deps.getSettings().savedFilters.find((item) => item.id === id);
        if (!filter) {
            return;
        }
        this.filters.status = filter.status;
        this.filters.due = filter.due;
        this.filters.query = filter.query;
        if (filter.due === "custom") {
            this.filters.customFrom = filter.customFrom;
            this.filters.customTo = filter.customTo;
        }
        if (this.searchInput) {
            this.searchInput.value = filter.query;
        }
        this.render();
    }

    private async deleteSavedFilter(id: string): Promise<void> {
        const current = this.deps.getSettings().savedFilters;
        try {
            await this.deps.updateSettings({savedFilters: current.filter((item) => item.id !== id)});
        } catch (error) {
            showMessage(this.errorText(error, this.t("saveFailed", "保存失败")), 4000, "error");
            return;
        }
        this.render();
    }

    /* ------------------------------------------------------------------ */
    /* 批量操作                                                            */
    /* ------------------------------------------------------------------ */

    private selectedTaskRows(): DashboardRow[] {
        return this.taskRows().filter((row) => this.selected.has(row.id));
    }

    private async bulkComplete(): Promise<void> {
        const t = this.t;
        const today = todayISO();
        const selected = this.selectedTaskRows();
        const targets = selected.filter((row) => isTaskPending(row.data, today));
        if (targets.length === 0) {
            showMessage(t("bulkNothingPending", "所选任务中没有待办项"), 2800, "info");
            return;
        }
        await Promise.all(targets.map((row) => this.mutate(row, (data) => {
            if (!isTaskPending(data, today)) {
                return data;
            }
            return data.repeat ? toggleCheck(data, today) : setTaskStatus(data, "done", today);
        })));
        this.selected.clear();
        this.render();
        showMessage(fmt(t("bulkCompleted", "已标记 {n} 项完成"), {n: targets.length}), 2200, "info");
    }

    private async bulkPostpone(choice: PostponeChoice | ISODate): Promise<void> {
        const t = this.t;
        const today = todayISO();
        const targets = this.selectedTaskRows().filter((row) => isTaskPending(row.data, today));
        if (targets.length === 0) {
            showMessage(t("bulkNothingPending", "所选任务中没有待办项"), 2800, "info");
            return;
        }
        await Promise.all(targets.map((row) => this.mutate(row, (data) => postponeTask(data, choice, today))));
        this.selected.clear();
        this.render();
        showMessage(fmt(t("bulkPostponed", "已推迟 {n} 项"), {n: targets.length}), 2200, "info");
    }

    private async bulkPriority(priority: ThPriority): Promise<void> {
        const t = this.t;
        const today = todayISO();
        const targets = this.selectedTaskRows();
        if (targets.length === 0) {
            return;
        }
        await Promise.all(targets.map((row) => this.mutate(row, (data) => {
            if ((data.priority ?? 0) === priority) {
                return data;
            }
            return applyPatch(data, {priority}, today);
        })));
        this.selected.clear();
        this.render();
        showMessage(fmt(t("bulkPrioritySet", "已调整 {n} 项优先级"), {n: targets.length}), 2200, "info");
    }

    /* ------------------------------------------------------------------ */
    /* 自定义报表                                                          */
    /* ------------------------------------------------------------------ */

    private reportEntities(): {id: string; data: ThData; docTitle: string}[] {
        return this.rows.map((row) => ({id: row.id, data: row.data, docTitle: row.sourceName}));
    }

    private async saveReportFromForm(): Promise<void> {
        const t = this.t;
        const builder = this.container.querySelector<HTMLElement>(".thb-report-builder");
        if (!builder) {
            return;
        }
        const nameInput = builder.querySelector<HTMLInputElement>('[data-report-field="name"]');
        const sourceSelect = builder.querySelector<HTMLSelectElement>('[data-report-field="source"]');
        const rangeSelect = builder.querySelector<HTMLSelectElement>('[data-report-field="rangeDays"]');
        const groupSelect = builder.querySelector<HTMLSelectElement>('[data-report-field="groupBy"]');
        const metrics = Array.from(new Set(
            Array.from(builder.querySelectorAll<HTMLInputElement>("[data-report-metric]"))
                .filter((input) => input.checked)
                .map((input) => input.dataset.reportMetric as ReportMetric)
                .filter((metric) => REPORT_METRICS.includes(metric)),
        ));
        if (metrics.length === 0) {
            showMessage(t("reportNoMetrics", "请至少勾选一个统计指标"), 3000, "error");
            return;
        }
        const sourceValue = sourceSelect?.value ?? "task";
        const source: ReportSource = sourceValue === "habit" || sourceValue === "all" ? sourceValue : "task";
        const rangeValue = Number(rangeSelect?.value ?? "30");
        const rangeDays = rangeValue === 0 || rangeValue === 7 || rangeValue === 90 ? rangeValue : 30;
        const groupValue = groupSelect?.value ?? "none";
        const groupBy: ReportGroup = groupValue === "tag" || groupValue === "priority" || groupValue === "source"
            ? groupValue
            : "none";
        const settings = this.deps.getSettings();
        const name = (nameInput?.value ?? "").trim().slice(0, 60)
            || fmt(t("reportDefaultName", "自定义报表 {n}"), {n: settings.reports.length + 1});
        const config: ReportConfig = {
            id: `rpt_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
            name,
            source,
            rangeDays,
            groupBy,
            metrics,
        };
        try {
            await this.deps.updateSettings({reports: [...settings.reports, config].slice(-30)});
        } catch (error) {
            showMessage(this.errorText(error, t("saveFailed", "保存失败")), 4000, "error");
            return;
        }
        this.activeReportId = config.id;
        this.render();
        showMessage(fmt(t("reportSaved", "报表《{name}》已保存"), {name}), 2200, "info");
    }

    private async deleteReport(id: string): Promise<void> {
        if (!id) {
            return;
        }
        const settings = this.deps.getSettings();
        const next = settings.reports.filter((item) => item.id !== id);
        try {
            await this.deps.updateSettings({reports: next});
        } catch (error) {
            showMessage(this.errorText(error, this.t("saveFailed", "保存失败")), 4000, "error");
            return;
        }
        if (this.activeReportId === id) {
            this.activeReportId = next[0]?.id;
        }
        this.render();
    }

    private async copyReport(id: string): Promise<void> {
        const settings = this.deps.getSettings();
        const targetId = id || this.activeReportId;
        const config = settings.reports.find((item) => item.id === targetId);
        if (!config) {
            return;
        }
        const result = buildReport(this.reportEntities(), config, todayISO());
        const markdown = reportToMarkdown(this.extHost(), config, result);
        await this.copyText(markdown, this.t("reportCopied", "已复制报表 Markdown"));
    }

    /* ------------------------------------------------------------------ */
    /* v0.29 飞书机器人推送设置                                            */
    /* ------------------------------------------------------------------ */

    /** 旧 ICS 状态回调（v0.29 起界面已不展示手机日历，保留空实现兼容后台旧代码）。 */
    public notifyIcsStatus(_status: unknown): void {
        // no-op
    }

    /** 切换面板页签（供插件命令、悬浮窗打开番茄钟等外部入口调用）。 */
    setTab(tab: TabKey): void {
        this.activateTab(tab);
    }

    /** 统一处理页签/子页签切换：记录分组位置、同步 ICS 状态并重绘。 */
    private activateTab(tab: TabKey): void {
        if (!TAB_KEYS.includes(tab)) {
            return;
        }
        if (tab === "inbox") {
            // 收件箱已并入项目页，作为第一个默认项目
            tab = "project";
        }
        if (tab === "project") {
            this.projectDetailId = null;
        }
        this.tab = tab;
        this.lastTabByGroup[TAB_GROUP[tab]] = tab;
        this.todayPickerOpen = false;
        this.sortMenuOpen = false;
        this.reminderSettingsOpen = false;
        if (this.listEl) {
            this.listEl.scrollTop = 0;
        }
        this.render();
    }

    /** 番茄钟控制器通知：tickOnly 只刷新专注弹窗里的时钟/圆环，不重建 DOM；结构变化只重建专注弹窗。 */
    notifyPomodoro(tickOnly: boolean, state?: PomodoroState, now?: number): void {
        if (tickOnly && state) {
            const modal = this.container.querySelector<HTMLElement>(".thb-focus-modal");
            if (modal) {
                updatePomodoroClock(modal, state, now);
            }
            return;
        }
        // 结构变化（开始/暂停/阶段切换/结束）：刷新今日摘要，并重建专注弹窗本身
        if (this.tab === "today") {
            this.render();
        }
        if (this.focusModalOpen) {
            this.renderFocusModal();
        }
    }

    private async savePomodoroSettings(): Promise<void> {
        const root = this.container.querySelector<HTMLElement>(".thb-settings-modal") ?? this.listEl;
        if (!root) {
            return;
        }
        const current = this.deps.getSettings().pomodoro;
        const field = (name: string): HTMLInputElement | null =>
            root.querySelector<HTMLInputElement>(`[data-pomo-field="${name}"]`);
        const num = (name: string, fallback: number, min: number, max: number): number => {
            const value = Number(field(name)?.value);
            return Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : fallback;
        };
        const next = normalizePomodoroSettings({
            ...current,
            focusMinutes: num("focusMinutes", current.focusMinutes, 1, 180),
            shortBreakMinutes: num("shortBreakMinutes", current.shortBreakMinutes, 1, 60),
            longBreakMinutes: num("longBreakMinutes", current.longBreakMinutes, 1, 120),
            longBreakEvery: num("longBreakEvery", current.longBreakEvery, 2, 12),
            dailyGoal: num("dailyGoal", current.dailyGoal, 1, 24),
            autoStartBreak: field("autoStartBreak")?.checked ?? current.autoStartBreak,
            autoStartFocus: field("autoStartFocus")?.checked ?? current.autoStartFocus,
            soundEnabled: field("soundEnabled")?.checked ?? current.soundEnabled,
            notifyEnabled: field("notifyEnabled")?.checked ?? current.notifyEnabled,
        });
        try {
            await this.deps.updateSettings({pomodoro: next});
            for (const [name, value] of [
                ["focusMinutes", next.focusMinutes],
                ["shortBreakMinutes", next.shortBreakMinutes],
                ["longBreakMinutes", next.longBreakMinutes],
                ["longBreakEvery", next.longBreakEvery],
                ["dailyGoal", next.dailyGoal],
            ] as const) {
                const input = field(name);
                if (input) {
                    input.value = String(value);
                }
            }
            for (const [name, value] of [
                ["autoStartBreak", next.autoStartBreak],
                ["autoStartFocus", next.autoStartFocus],
                ["soundEnabled", next.soundEnabled],
                ["notifyEnabled", next.notifyEnabled],
            ] as const) {
                const input = field(name);
                if (input) {
                    input.checked = value;
                }
            }
            showMessage(this.t("pomoSettingsSaved", "番茄钟设置已保存"), 2500, "info");
        } catch (error) {
            const message = (error as {msg?: string} | null)?.msg || this.t("saveFailed", "保存失败");
            showMessage(message, 4000, "error");
        }
    }

    /** 从设置弹窗读取飞书提醒表单（包含尚未保存的输入）。 */
    private readFeishuForm(current: FeishuSettings): FeishuSettings {
        const root = this.container.querySelector<HTMLElement>(".thb-settings-modal");
        const field = (name: string): HTMLInputElement | null =>
            root?.querySelector<HTMLInputElement>(`[data-feishu-field="${name}"]`) ?? null;
        const timeEl = field("reminderTime");
        const leadEl = field("leadMinutes");
        const rawLead = Number(leadEl?.value);
        const leadMinutes = Number.isFinite(rawLead)
            ? Math.max(0, Math.min(1440, Math.round(rawLead)))
            : current.leadMinutes;
        const redirect = (field("redirectUri")?.value ?? current.redirectUri).trim();
        return {
            ...current,
            enabled: field("enabled")?.checked ?? current.enabled,
            appId: (field("appId")?.value ?? current.appId).trim(),
            appSecret: (field("appSecret")?.value ?? current.appSecret).trim(),
            redirectUri: redirect || FEISHU_DEFAULT_REDIRECT_URI,
            reminderTime: /^([01]\d|2[0-3]):[0-5]\d$/.test(timeEl?.value ?? "")
                ? (timeEl?.value as string)
                : current.reminderTime,
            leadMinutes,
            includeTasks: field("includeTasks")?.checked ?? current.includeTasks,
            includeOverdue: field("includeOverdue")?.checked ?? current.includeOverdue,
            includeHabits: field("includeHabits")?.checked ?? current.includeHabits,
        };
    }

    /** 设置弹窗底部「保存设置」：校验并保存飞书提醒配置。 */
    private async saveFeishuConfig(): Promise<void> {
        const t = this.t;
        const current = this.deps.getSettings();
        const next = this.readFeishuForm(current.feishu);
        if (next.appId && !/^cli_[A-Za-z0-9_-]{6,}$/.test(next.appId)) {
            showMessage(t("feishuBadAppId", "App ID 格式不正确，应以 cli_ 开头"), 4000, "error");
            this.container.querySelector<HTMLInputElement>('[data-feishu-field="appId"]')?.focus();
            return;
        }
        if (next.enabled && (!next.appId || !next.appSecret)) {
            showMessage(t("feishuCredentialsRequired", "启用飞书提醒前，请先填写 App ID 与 App Secret"), 4000, "error");
            this.container.querySelector<HTMLInputElement>('[data-feishu-field="appId"]')?.focus();
            return;
        }
        try {
            await this.deps.updateSettings({feishu: next});
            showMessage(t("settingsSaved", "设置已保存"), 2500, "info");
        } catch (error) {
            showMessage(this.errorText(error, t("saveFailed", "保存失败")), 4000, "error");
        }
    }

    private setFeishuStatus(role: string, text: string, kind: "ok" | "error" | "" = ""): void {
        const statusEl = this.container.querySelector<HTMLElement>(`[data-role="${role}"]`);
        if (!statusEl) {
            return;
        }
        statusEl.textContent = text;
        statusEl.className = `thb-bot-test-status${kind === "ok" ? " is-ok" : kind === "error" ? " is-error" : ""}`;
    }

    /** 打开飞书 OAuth 授权页；授权回调页打不开属正常，用户复制地址栏链接或 code 回来即可。 */
    private async openFeishuAuthPage(target: HTMLElement): Promise<void> {
        const t = this.t;
        const current = this.deps.getSettings();
        const values = this.readFeishuForm(current.feishu);
        if (!/^cli_[A-Za-z0-9_-]{6,}$/.test(values.appId)) {
            showMessage(t("feishuBadAppId", "App ID 格式不正确，应以 cli_ 开头"), 4000, "error");
            this.container.querySelector<HTMLInputElement>('[data-feishu-field="appId"]')?.focus();
            return;
        }
        if (!values.appSecret) {
            showMessage(t("feishuCredentialsRequired", "启用飞书提醒前，请先填写 App ID 与 App Secret"), 4000, "error");
            this.container.querySelector<HTMLInputElement>('[data-feishu-field="appSecret"]')?.focus();
            return;
        }
        if (!this.deps.feishuBeginAuth) {
            showMessage(t("feishuUnavailable", "当前环境暂不支持飞书授权"), 4000, "error");
            return;
        }
        const button = target as HTMLButtonElement;
        const original = button.textContent ?? "";
        button.disabled = true;
        button.textContent = `⏳ ${t("feishuOpeningAuth", "正在准备授权…")}`;
        try {
            const url = await this.deps.feishuBeginAuth({
                appId: values.appId,
                appSecret: values.appSecret,
                redirectUri: values.redirectUri,
            });
            try {
                window.open(url, "_blank", "noopener,noreferrer");
            } catch {
                // 弹窗被拦时仍会复制链接
            }
            await this.copyText(url, t("feishuAuthLinkCopied", "授权链接已复制；若浏览器没有打开，可直接粘贴访问"));
            this.setFeishuStatus("feishu-auth-status", `⏳ ${t("feishuAuthOpened", "已打开授权页，完成授权后把回调链接或 code 粘贴到下方")}`);
        } catch (error) {
            const message = this.errorText(error, t("feishuAuthFailed", "打开飞书授权页失败"));
            showMessage(message, 4500, "error");
            this.setFeishuStatus("feishu-auth-status", message, "error");
        } finally {
            button.disabled = false;
            button.textContent = original;
        }
    }

    /** 粘贴授权码/回调链接后换取 token，并立即同步一次。 */
    private async completeFeishuAuth(target: HTMLElement): Promise<void> {
        const t = this.t;
        const current = this.deps.getSettings();
        const values = this.readFeishuForm(current.feishu);
        const codeEl = this.container.querySelector<HTMLInputElement>('[data-feishu-field="authCode"]');
        const code = (codeEl?.value ?? "").trim();
        if (!this.deps.feishuAuthorize) {
            this.setFeishuStatus("feishu-auth-status", t("feishuUnavailable", "当前环境暂不支持飞书授权"), "error");
            return;
        }
        if (!code) {
            const message = t("feishuCodeRequired", "请先粘贴飞书授权回调链接或授权码");
            showMessage(message, 4000, "error");
            this.setFeishuStatus("feishu-auth-status", message, "error");
            codeEl?.focus();
            return;
        }
        const button = target as HTMLButtonElement;
        const original = button.textContent ?? "";
        button.disabled = true;
        button.textContent = `⏳ ${t("feishuAuthorizing", "正在授权并同步…")}`;
        this.setFeishuStatus("feishu-auth-status", `⏳ ${t("feishuAuthorizing", "正在授权并同步…")}`);
        try {
            await this.deps.feishuAuthorize({
                appId: values.appId,
                appSecret: values.appSecret,
                redirectUri: values.redirectUri,
                code,
            });
            showMessage(t("feishuAuthorized", "飞书授权成功，任务/习惯已同步"), 3500, "info");
            this.renderSettingsModal();
        } catch (error) {
            const message = this.errorText(error, t("feishuAuthFailed", "飞书授权失败"));
            showMessage(message, 5000, "error");
            this.setFeishuStatus("feishu-auth-status", message, "error");
            button.disabled = false;
            button.textContent = original;
        }
    }

    private async syncFeishuManually(target: HTMLElement): Promise<void> {
        const t = this.t;
        if (!this.deps.feishuSyncNow) {
            this.setFeishuStatus("feishu-sync-status", t("feishuUnavailable", "当前环境暂不支持飞书授权"), "error");
            return;
        }
        const button = target as HTMLButtonElement;
        const original = button.textContent ?? "";
        button.disabled = true;
        button.textContent = `⏳ ${t("feishuSyncing", "同步中…")}`;
        this.setFeishuStatus("feishu-sync-status", `⏳ ${t("feishuSyncing", "同步中…")}`);
        try {
            await this.deps.feishuSyncNow();
            const status = this.deps.getFeishuStatus?.();
            const summary = status
                ? fmt(t("feishuSyncDone", "同步完成：{tasks} 个任务 / {events} 个日程"), {tasks: status.taskCount, events: status.eventCount})
                : t("feishuSyncDoneSimple", "同步完成");
            showMessage(summary, 3000, "info");
            this.renderSettingsModal();
        } catch (error) {
            const message = this.errorText(error, t("feishuSyncFailed", "飞书同步失败"));
            showMessage(message, 5000, "error");
            this.setFeishuStatus("feishu-sync-status", message, "error");
            button.disabled = false;
            button.textContent = original;
        }
    }

    private async clearFeishuManually(target: HTMLElement): Promise<void> {
        const t = this.t;
        if (!this.deps.feishuClear) {
            this.setFeishuStatus("feishu-sync-status", t("feishuUnavailable", "当前环境暂不支持飞书授权"), "error");
            return;
        }
        if (!window.confirm(t("feishuClearConfirm", "确定删除本插件在飞书创建的任务与日程吗？"))) {
            return;
        }
        const button = target as HTMLButtonElement;
        const original = button.textContent ?? "";
        button.disabled = true;
        button.textContent = `⏳ ${t("feishuClearing", "正在清理…")}`;
        this.setFeishuStatus("feishu-sync-status", `⏳ ${t("feishuClearing", "正在清理…")}`);
        try {
            await this.deps.feishuClear();
            showMessage(t("feishuCleared", "已清理本插件创建的飞书提醒"), 3000, "info");
            this.renderSettingsModal();
        } catch (error) {
            const message = this.errorText(error, t("feishuClearFailed", "清理飞书提醒失败"));
            showMessage(message, 5000, "error");
            this.setFeishuStatus("feishu-sync-status", message, "error");
            button.disabled = false;
            button.textContent = original;
        }
    }

    /* ------------------------------------------------------------------ */
    /* AI 配置、整理与复盘                                                 */
    /* ------------------------------------------------------------------ */

    private async saveAiConfig(): Promise<void> {
        const t = this.t;
        const current = this.deps.getSettings();
        const urlInput = this.container.querySelector<HTMLInputElement>('[data-ai-field="url"]');
        const modelInput = this.container.querySelector<HTMLInputElement>('[data-ai-field="model"]');
        const keyInput = this.container.querySelector<HTMLInputElement>('[data-ai-field="key"]');
        const url = (urlInput?.value ?? "").trim() || current.ai.url;
        const model = (modelInput?.value ?? "").trim() || current.ai.model;
        const apiKey = (keyInput?.value ?? "").trim() || current.ai.apiKey;
        if (url && !/^https?:\/\//i.test(url)) {
            showMessage(t("aiBadUrl", "AI 地址需要以 http:// 或 https:// 开头"), 3500, "error");
            return;
        }
        try {
            await this.deps.updateSettings({ai: {url, model, apiKey}});
        } catch (error) {
            showMessage(this.errorText(error, t("saveFailed", "保存失败")), 4000, "error");
            return;
        }
        this.render();
        showMessage(t("aiConfigSaved", "AI 配置已保存"), 2200, "info");
    }

    private async runAiTriage(): Promise<void> {
        if (this.aiState.busyKind) {
            return;
        }
        const t = this.t;
        const today = todayISO();
        const entities = this.reportEntities();
        this.aiState.busyKind = "triage";
        this.aiState.error = undefined;
        this.render();
        try {
            const settings = this.deps.getSettings();
            if (!settings.ai.apiKey) {
                this.aiState.suggestions = buildTaskTriage(entities, today);
                this.aiState.triageSource = "local";
                this.aiState.triageTitle = t("aiTriageLocal", "本地规则整理建议");
            } else {
                try {
                    const text = await this.deps.aiChat(buildTriageMessages(entities, today));
                    const parsed = parseTriageResponse(text, entities, today);
                    if (parsed.length === 0) {
                        throw new Error(t("aiTriageEmptyParse", "AI 返回内容中没有可应用的调整建议"));
                    }
                    this.aiState.suggestions = parsed;
                    this.aiState.triageSource = "ai";
                    this.aiState.triageTitle = t("aiTriageAI", "AI 整理建议");
                } catch (error) {
                    this.aiState.suggestions = buildTaskTriage(entities, today);
                    this.aiState.triageSource = "local";
                    this.aiState.triageTitle = t("aiTriageFallback", "本地规则整理建议（AI 调用失败）");
                    this.aiState.error = fmt(t("aiFallbackNotice", "AI 调用失败，已改用本地规则：{msg}"), {
                        msg: this.errorText(error, t("aiCallFailed", "调用失败")),
                    });
                }
            }
            if (this.aiState.suggestions.length === 0) {
                showMessage(t("aiTriageNoSuggestion", "当前任务安排很合理，没有需要调整的建议"), 3000, "info");
            }
        } finally {
            this.aiState.busyKind = undefined;
            this.render();
        }
    }

    private async runAiReview(): Promise<void> {
        if (this.aiState.busyKind) {
            return;
        }
        const t = this.t;
        const today = todayISO();
        const entities = this.reportEntities();
        const periodDays = this.aiState.reviewPeriodDays || 7;
        this.aiState.busyKind = "review";
        this.aiState.error = undefined;
        this.render();
        try {
            const localDraft = buildLocalReview(entities, today, periodDays);
            const settings = this.deps.getSettings();
            if (!settings.ai.apiKey) {
                this.aiState.review = localDraft;
                this.aiState.reviewSource = "local";
            } else {
                try {
                    const text = await this.deps.aiChat(buildReviewMessages(entities, today, periodDays, localDraft));
                    if (!text.trim()) {
                        throw new Error(t("aiReviewEmpty", "AI 返回了空内容"));
                    }
                    this.aiState.review = text.trim();
                    this.aiState.reviewSource = "ai";
                } catch (error) {
                    this.aiState.review = localDraft;
                    this.aiState.reviewSource = "fallback";
                    this.aiState.error = fmt(t("aiReviewFallback", "AI 调用失败，已生成本地复盘：{msg}"), {
                        msg: this.errorText(error, t("aiCallFailed", "调用失败")),
                    });
                }
            }
        } finally {
            this.aiState.busyKind = undefined;
            this.render();
        }
    }

    private async applyAiSuggestion(index: number): Promise<void> {
        const item = this.aiState.suggestions[index];
        if (!item) {
            return;
        }
        await this.applyAiSuggestions([item]);
    }

    private async applyAiSuggestions(list: TriageSuggestion[]): Promise<void> {
        const today = todayISO();
        const targets: {row: DashboardRow; updater: (data: ThData) => ThData}[] = [];
        for (const item of list) {
            if (item.field === "note") {
                continue;
            }
            const row = this.rows.find((candidate) => candidate.id === item.id);
            if (!row) {
                continue;
            }
            let updater: ((data: ThData) => ThData) | undefined;
            if (item.field === "priority") {
                const priority = Number(item.value);
                if (Number.isInteger(priority) && priority >= 1 && priority <= 3) {
                    const nextPriority = priority as ThPriority;
                    updater = (data) => (data.priority ?? 0) === nextPriority ? data : applyPatch(data, {priority: nextPriority}, today);
                }
            } else if (item.field === "due") {
                const due = String(item.value ?? "");
                if (isValidISO(due)) {
                    updater = (data) => data.due === due ? data : postponeTask(data, due, today);
                }
            } else if (item.field === "estimate") {
                const estimate = Math.round(Number(item.value));
                if (Number.isFinite(estimate) && estimate >= 1 && estimate <= 1440) {
                    updater = (data) => (data.estimate ?? 0) === estimate ? data : applyPatch(data, {estimate}, today);
                }
            }
            if (updater) {
                targets.push({row, updater});
            }
        }
        if (targets.length > 0) {
            await Promise.all(targets.map((target) => this.mutate(target.row, target.updater)));
            showMessage(fmt(this.t("aiApplied", "已应用 {n} 项建议"), {n: targets.length}), 2200, "info");
        }
        this.aiState.suggestions = this.aiState.suggestions.filter((item) => !list.includes(item));
        this.render();
    }

    /* ------------------------------------------------------------------ */
    /* 通用工具                                                            */
    /* ------------------------------------------------------------------ */

    private errorText(error: unknown, fallback: string): string {
        if (error && typeof error === "object") {
            const record = error as {msg?: unknown; message?: unknown};
            if (typeof record.msg === "string" && record.msg.trim()) {
                return record.msg;
            }
            if (typeof record.message === "string" && record.message.trim()) {
                return record.message;
            }
        }
        return typeof error === "string" && error.trim() ? error : fallback;
    }

    private async copyText(text: string, okMessage: string): Promise<void> {
        if (!text.trim()) {
            return;
        }
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(text);
            } else {
                throw new Error("clipboard unavailable");
            }
            showMessage(okMessage, 2200, "info");
        } catch {
            try {
                const area = document.createElement("textarea");
                area.value = text;
                area.style.position = "fixed";
                area.style.left = "-9999px";
                area.style.opacity = "0";
                document.body.append(area);
                area.select();
                const ok = document.execCommand("copy");
                area.remove();
                showMessage(ok ? okMessage : this.t("copyFailed", "复制失败"), 2500, ok ? "info" : "error");
            } catch {
                showMessage(this.t("copyFailed", "复制失败"), 2500, "error");
            }
        }
    }
}
