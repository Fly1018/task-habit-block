import {showMessage} from "siyuan";
import {flushSync, mount, unmount} from "svelte";
import {
    applyPatch,
    backfillHabit,
    bumpHabitValue,
    isBackfillableHabitDate,
    isChecked,
    isHabitPaused,
    isSkippedOn,
    isTaskCancelled,
    isTaskFinished,
    isTaskPending,
    parseTagsInput,
    postponeTask,
    recentBackfillableHabitDates,
    setTaskStatus,
    skipCurrent,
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
import {isValidISO, addDays, todayISO, weekdayISO, type ISODate} from "../core/date";
import {normalizePomodoroSettings, type PomodoroState} from "../core/pomodoro";
import {
    createProject,
    normalizeProjectColor,
    normalizeProjectStatus,
    normalizeProjects,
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
import {
    buildDependencyBadgeMap,
    removeDependencyReferences,
    resolveDependencyConflicts,
    taskDependencyIds,
    validateTaskDependencies,
    type DependencyBadgeSummary,
    type DependencyRow,
} from "../core/dependencies";
import {buildGanttModel} from "../core/gantt";
import {isInboxTask, selectionToTaskTitle} from "../core/inbox";
import {parseNaturalDateTime} from "../core/naturalDate";
import {parseHabitQuantity, type QuantityDetectionResult} from "../core/quantityDetect";
import {
    normalizeRepeat,
    type ThData,
    type ThPriority,
    type ThRepeat,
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
    monthKeyOf,
    moveTaskSortCriterion,
    normalizeEnabledTaskViews,
    normalizeTaskDensity,
    normalizeTaskSorts,
    resolveTaskView,
    shiftMonthKey,
    sortTaskRows,
    TASK_VIEW_MODES,
    toggleEnabledTaskView,
    toggleTaskSortCriterion,
    toggleTaskSortCriterionDir,
    type TaskProjectGroup,
    type TaskViewMode,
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
import {anchorOf, currentStreak} from "../core/stats";
import {
    dedupeRowsById,
    dedupeRowsByTitle,
    isWeekPresetActive,
    matchesDueFilter,
    weekRange,
    type DueFilter,
} from "../core/weekPlan";
import {
    defaultAIState,
    defaultIcsUiState,
    defaultOpenApiUiState,
    decodeRepeatSelectValue,
    encodeRepeatValue,
    repeatSelectLabel,
    reportToMarkdown,
    type AIState,
    type ExtHost,
    type IcsUiState,
    type OpenApiUiState,
} from "./dashboardExt";
import CalendarView from "./svelte/CalendarView.svelte";
import ClipboardFallback from "./svelte/ClipboardFallback.svelte";
import DashboardShell from "./svelte/DashboardShell.svelte";
import EmbedShell from "./svelte/EmbedShell.svelte";
import ProjectGroupSection from "./svelte/ProjectGroupSection.svelte";
import ProjectsHost from "./svelte/ProjectsHost.svelte";
import StatusNotice from "./svelte/StatusNotice.svelte";
import HabitRow from "./svelte/HabitRow.svelte";
import InboxView from "./svelte/InboxView.svelte";
import KanbanView from "./svelte/KanbanView.svelte";
import MatrixView from "./svelte/MatrixView.svelte";
import ProjectDetail from "./svelte/ProjectDetail.svelte";
import ProjectsView from "./svelte/ProjectsView.svelte";
import TableView from "./svelte/TableView.svelte";
import TimelineView from "./svelte/TimelineView.svelte";
import GanttView from "./svelte/GanttView.svelte";
import DependencyModal from "./svelte/DependencyModal.svelte";
import AiView from "./svelte/AiView.svelte";
import FocusModal from "./svelte/FocusModal.svelte";
import SettingsModal from "./svelte/SettingsModal.svelte";
import QuickAdd from "./svelte/QuickAdd.svelte";
import TodayView from "./svelte/TodayView.svelte";
import InsightsView from "./svelte/InsightsView.svelte";
import {buildPomodoroStudioView} from "./svelte/pomodoroStudioModels";
import EmbedHeader from "./svelte/EmbedHeader.svelte";
import {buildInsightsViewModel, type ReportDraftInput} from "./svelte/insightsModels";
import {buildTodayViewModel} from "./svelte/todayModels";
import {buildAiViewModel} from "./svelte/aiModels";
import ConfirmDeleteModal from "./svelte/ConfirmDeleteModal.svelte";
import EmptyState from "./svelte/EmptyState.svelte";
import PostponeCustom from "./svelte/PostponeCustom.svelte";
import BackfillModal from "./svelte/BackfillModal.svelte";
import TaskRow from "./svelte/TaskRow.svelte";
import WeekView from "./svelte/WeekView.svelte";
import {createReactiveProps} from "./svelte/reactiveProps.svelte";
import {buildInboxViewModel} from "./svelte/inboxModels";
import {buildViewBarView, TASK_VIEW_ICONS, type ViewBarView} from "./svelte/viewBarModels";
import {buildProjectCardView, buildProjectDetailView, buildProjectsView, linkedProjectTasks, type ProjectCardView} from "./svelte/projectModels";
import {buildCalendarViewModel, buildKanbanColumns, buildMatrixCells, buildTaskTableModel, buildTimelineViewModel, buildWeekViewModel} from "./svelte/viewModels";
import type {BackfillModalView, ConfirmDeleteView, PostponeCustomView} from "./svelte/modalModels";
import type {BulkProps, FiltersProps, MainTabItem, StatCard, SubTabItem, SummaryProps, SubTabsProps, TabsProps} from "./svelte/types";
import {
    fmt,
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
    feishuClear?: () => Promise<{remoteCleared?: boolean; warning?: string} | void>;
    getFeishuStatus?: () => {
        enabled: boolean;
        authorized: boolean;
        syncing: boolean;
        lastSyncAt: number;
        lastError: string;
        taskCount: number;
        eventCount: number;
    };
    /** 本地自动备份与导入导出 */
    getBackupStatus?: () => {autoEnabled: boolean; lastAt: number; count: number};
    backupNow?: () => Promise<{autoEnabled: boolean; lastAt: number; count: number}>;
    backupExport?: () => Promise<{filename: string; json: string}>;
    backupImport?: (json: string) => Promise<{autoEnabled: boolean; lastAt: number; count: number}>;
    backupRestoreLatest?: () => Promise<{autoEnabled: boolean; lastAt: number; count: number}>;
    /** 清空项目、任务与习惯数据，保留设置与备份。 */
    resetData?: () => Promise<{tasks: number; habits: number; projects: number; docBlocks: number}>;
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
    private todayPickerOpen = false;    private filterSaveOpen = false;
    private quickAddOpen = false;
    private quickAddKind: "task" | "habit" = "task";
    private miscDocs: DocOption[] = [];
    private miscDocsLoaded = false;
    private miscLoadingDocs = false;
    private miscDocSearch = "";
    private miscSelectedDocId = "";
    private miscProps: {
        noDoc: boolean;
        mode: string;
        docSearch: string;
        loadingDocs: boolean;
        docs: DocOption[];
        docsLoaded: boolean;
        selectedDocId: string;
        backupAutoEnabled: boolean;
        backupLastAt: number;
        backupCount: number;
        resetCounts: {
            tasks: number;
            habits: number;
            projects: number;
            docBlocks: number;
        };
    } | null = null;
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
    private backfillTargetId: string | null = null;
    private dependencyTargetId: string | null = null;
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
    private refreshing: Promise<void> | null = null;
    private destroyed = false;
    /**
     * 刚在面板里勾选过的行：内核的 SQL 索引比 writeEntity 返回略慢，
     * 期间收到的 ws-main 刷新可能读到旧内容，用本地新状态临时覆盖，稍后再对账。
     */
    private readonly optimistic = new Map<string, {data: ThData; until: number}>();
    private reconcileTimer: number | null = null;
    private reconcileAttempts = 0;

    private deleteProps: {view: ConfirmDeleteView; rootClass: string; cancelAction: string; confirmAction: string} | null = null;
    private deleteInstance: Record<string, any> | null = null;
    private bulkDeleteProps: {view: ConfirmDeleteView; rootClass: string; cancelAction: string; confirmAction: string} | null = null;
    private bulkDeleteInstance: Record<string, any> | null = null;
    private resetDataProps: {view: ConfirmDeleteView; rootClass: string; cancelAction: string; confirmAction: string} | null = null;
    private resetDataInstance: Record<string, any> | null = null;
    private resetDataOpen = false;
    private resetDataSubmitting = false;
    private resetDataTargetCounts: {tasks: number; habits: number; projects: number; docBlocks: number} | null = null;
    private postponeInstance: Record<string, any> | null = null;
    private backfillInstance: Record<string, any> | null = null;
    private dependencyInstance: Record<string, any> | null = null;
    private settingsExtraInstances: Record<string, any>[] = [];
    private focusModalInstance: Record<string, any> | null = null;
    private settingsModalInstance: Record<string, any> | null = null;
    private quickAddInstance: {
        applyDetected?: (result: {date?: string; time?: string; cleanTitle?: string; repeat?: any}) => void;
        applyQuantityDetected?: (result: QuantityDetectionResult) => void;
    } | null = null;
    private shellInstance: Record<string, any> | null = null;
    private embedShellInstance: Record<string, any> | null = null;
    private summaryEl: HTMLElement | null = null;
    private summaryProps: SummaryProps | null = null;
    private tabsEl: HTMLElement | null = null;
    private tabsProps: TabsProps | null = null;
    private subTabsEl: HTMLElement | null = null;
    private subTabsProps: SubTabsProps | null = null;
    private filtersProps: FiltersProps | null = null;
    private bulkProps: BulkProps | null = null;
    private rowInstances: Record<string, any>[] = [];
    private viewBarEl: HTMLElement | null = null;
    private viewBarProps: {view: ViewBarView} | null = null;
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
    private embedHeaderInstance: Record<string, any> | null = null;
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

        this.summaryProps = createReactiveProps<SummaryProps>({cards: []});
        this.tabsProps = createReactiveProps<TabsProps>({tabs: []});
        this.subTabsProps = createReactiveProps<SubTabsProps>({tabs: []});
        this.viewBarProps = createReactiveProps<{view: ViewBarView}>({view: buildViewBarView({
            enabled: ["list"],
            taskView: "list",
            group: DEFAULT_TASK_GROUP_MODE,
            criteria: [],
            density: DEFAULT_TASK_DENSITY,
            viewManageOpen: false,
            sortMenuOpen: false,
            viewSettingsOpen: false,
            t,
        })});

        const filtersProps = this.filtersProps = createReactiveProps<FiltersProps>({
            visible: false,
            showTaskFilters: true,
            status: this.filters.status,
            weekPresetActive: false,
            due: this.filters.due,
            customVisible: false,
            customFrom: "",
            customTo: "",
            query: this.filters.query,
            savedVisible: false,
            savedFilters: [],
            saveOpen: false,
            t,
            callbacks: {
                onStatus: (status) => {
                    this.filters.status = status;
                    this.render();
                },
                onDue: (due) => {
                    this.filters.due = due;
                    if (due === "week") {
                        this.weekOffset = 0;
                    } else if (due === "custom") {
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
                },
                onCustomFrom: (value) => {
                    if (isValidISO(value)) {
                        this.filters.customFrom = value;
                    }
                    if (isValidISO(this.filters.customFrom) && isValidISO(this.filters.customTo) && (this.filters.customFrom as string) > (this.filters.customTo as string)) {
                        this.filters.customTo = this.filters.customFrom;
                    }
                    this.render();
                },
                onCustomTo: (value) => {
                    if (isValidISO(value)) {
                        this.filters.customTo = value;
                    }
                    if (isValidISO(this.filters.customFrom) && isValidISO(this.filters.customTo) && (this.filters.customTo as string) < (this.filters.customFrom as string)) {
                        this.filters.customFrom = this.filters.customTo;
                    }
                    this.render();
                },
                onSearch: (value) => {
                    this.filters.query = value;
                    this.render();
                },
            },
        });
        const bulkProps = this.bulkProps = createReactiveProps<BulkProps>({
            visible: false,
            selectedCount: 0,
            allSelected: false,
            someSelected: false,
            disabled: true,
            menu: null,
            t,
        });

        const hintText = t("newHint", "在文档里输入 /任务 或 /习惯 插入新块，或用右上角「快速新增」直接写入文档，回到面板即可看到汇总。");
        const shellInstance = mount(DashboardShell, {
            target: this.container,
            props: {
                title: t("dashboardTitle", "任务与习惯"),
                hintText,
                t,
                onRefresh: () => {
                    void this.refresh(true);
                },
                summaryProps: this.summaryProps,
                tabsProps: this.tabsProps,
                subTabsProps: this.subTabsProps,
                viewBarProps: this.viewBarProps,
                filtersProps,
                bulkProps,
            },
        });
        this.shellInstance = shellInstance;
        flushSync();
        const refs = shellInstance.getRefs() as {
            summaryEl: HTMLElement;
            tabsEl: HTMLElement;
            subTabsEl: HTMLElement;
            viewBarEl: HTMLElement;
            listEl: HTMLDivElement;
        };
        const listEl = refs.listEl;
        this.summaryEl = refs.summaryEl;
        this.tabsEl = refs.tabsEl;
        this.subTabsEl = refs.subTabsEl;
        this.viewBarEl = refs.viewBarEl;
        this.listEl = listEl;
        listEl.addEventListener("dragstart", (event) => this.onTaskDragStart(event), {signal: this.controller.signal});
        listEl.addEventListener("dragover", (event) => this.onTaskDragOver(event), {signal: this.controller.signal});
        listEl.addEventListener("dragleave", (event) => this.onTaskDragLeave(event), {signal: this.controller.signal});
        listEl.addEventListener("drop", (event) => this.onTaskDrop(event), {signal: this.controller.signal});
        listEl.addEventListener("dragend", () => this.clearTaskDrag(), {signal: this.controller.signal});

        const {signal} = this.controller;
        this.container.addEventListener("click", (event) => this.onClick(event), {signal});
        this.container.addEventListener("change", (event) => this.onChange(event), {signal});
        // 点击浮层之外的任意位置时收起视图设置浮层
        document.addEventListener("click", (event) => {
            const target = event.target as HTMLElement | null;
            if (this.viewSettingsOpen && !target?.closest(".thb-taskprefs, .thb-sortmenu")) {
                this.viewSettingsOpen = false;
                this.sortMenuOpen = false;
                this.render();
            }
        }, {signal});
        refs.tabsEl.addEventListener("click", (event) => {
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
        refs.subTabsEl.addEventListener("click", (event) => {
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
        this.container.addEventListener("input", (event) => {
            const target = event.target as HTMLElement | null;
            if (target instanceof HTMLInputElement && target.dataset.role === "inbox-capture-input") {
                this.inboxDraft = target.value;
            } else if (target instanceof HTMLInputElement && target.dataset.miscDocSearch === "1") {
                this.miscDocSearch = target.value;
                this.syncMiscProps();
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
        }, {capture: true, signal});
        const closeVctlMenus = (): void => {
            this.container.querySelectorAll<HTMLDetailsElement>("details.thb-vctlmenu[open]").forEach((menu) => {
                menu.open = false;
            });
        };
        this.container.addEventListener("scroll", closeVctlMenus, {capture: true, signal});
        window.addEventListener("resize", closeVctlMenus, {signal});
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
        }
        if (!this.miscDocsLoaded && !this.miscLoadingDocs) {
            this.miscLoadingDocs = true;
            void this.loadMiscDocs();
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
        this.closeResetDataConfirm();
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
        if (this.focusModalInstance) {
            void unmount(this.focusModalInstance);
            this.focusModalInstance = null;
        }
        this.container.querySelectorAll(".thb-focus-modal").forEach((node) => node.remove());
        if (!this.focusModalOpen || this.embed) {
            return;
        }
        this.focusModalInstance = mount(FocusModal, {
            target: this.container,
            props: {
                t: this.t,
                view: buildPomodoroStudioView({
                    t: this.t,
                    today: todayISO(),
                    rows: this.rows,
                    settings: this.deps.getSettings(),
                    state: this.deps.getPomodoroState(),
                    selectedTaskId: this.pomodoroSelectedTaskId,
                    selectedSubtaskId: this.pomodoroSelectedSubtaskId,
                }),
                instant: hadModal,
                onSelectTask: (value: string) => {
                    const [taskId, subtaskId] = value.split("::");
                    this.pomodoroSelectedTaskId = taskId || undefined;
                    this.pomodoroSelectedSubtaskId = subtaskId || undefined;
                    this.renderFocusModal();
                },
            },
        });
    }

    private clearSettingsExtraInstances(): void {
        for (const instance of this.settingsExtraInstances) {
            void unmount(instance);
        }
        this.settingsExtraInstances = [];
    }

    private renderSettingsModal(): void {
        this.clearSettingsExtraInstances();
        const oldBody = this.container.querySelector<HTMLElement>(".thb-settings-modal .thb-settings__body");
        if (oldBody) {
            this.settingsScrollTop = oldBody.scrollTop;
        }
        if (this.settingsModalInstance) {
            void unmount(this.settingsModalInstance);
            this.settingsModalInstance = null;
        }
        this.miscProps = null;
        this.container.querySelectorAll(".thb-settings-modal").forEach((node) => node.remove());
        if (!this.settingsOpen || this.embed) {
            this.settingsJumpTarget = null;
            return;
        }
        const settings = this.deps.getSettings();
        const feishu = settings.feishu;
        const status = this.deps.getFeishuStatus?.() ?? {
            enabled: feishu.enabled,
            authorized: Boolean(feishu.appId && feishu.appSecret),
            syncing: false,
            lastSyncAt: 0,
            lastError: "",
            taskCount: 0,
            eventCount: 0,
        };
        const miscProps = this.miscProps = createReactiveProps({
            noDoc: settings.quickAddWriteToDocument !== true,
            mode: settings.quickAddDocMode,
            docSearch: this.miscDocSearch,
            loadingDocs: this.miscLoadingDocs,
            docs: this.miscDocs,
            docsLoaded: this.miscDocsLoaded,
            selectedDocId: this.miscSelectedDocId,
            backupAutoEnabled: this.deps.getBackupStatus?.().autoEnabled ?? settings.backup?.autoEnabled !== false,
            backupLastAt: this.deps.getBackupStatus?.().lastAt ?? 0,
            backupCount: this.deps.getBackupStatus?.().count ?? 0,
            resetCounts: this.resetDataCounts(),
        });
        this.settingsModalInstance = mount(SettingsModal, {
            target: this.container,
            props: {
                t: this.t,
                page: this.settingsPage,
                reminder: {
                    reminderEnabled: settings.reminderEnabled,
                    reminderTime: settings.reminderTime,
                    reminderLeadDays: settings.reminderLeadDays,
                    quietHoursEnabled: settings.quietHoursEnabled,
                    quietHoursStart: settings.quietHoursStart,
                    quietHoursEnd: settings.quietHoursEnd,
                },
                permission: this.deps.getDesktopPermission?.() ?? "unsupported",
                pomodoro: normalizePomodoroSettings(settings.pomodoro),
                misc: miscProps,
                feishu: {
                    enabled: feishu.enabled,
                    appId: feishu.appId,
                    appSecret: feishu.appSecret,
                    reminderTime: feishu.reminderTime,
                    leadMinutes: feishu.leadMinutes,
                    extraLeadMinutes: feishu.extraLeadMinutes ?? [],
                    includeTasks: feishu.includeTasks,
                    includeOverdue: feishu.includeOverdue,
                    includeHabits: feishu.includeHabits,
                    twoWaySync: feishu.twoWaySync !== false,
                },
                status: {
                    authorized: Boolean(status.authorized),
                    syncing: Boolean(status.syncing),
                    lastSyncAt: Number(status.lastSyncAt || 0),
                    lastError: String(status.lastError || ""),
                    taskCount: Number(status.taskCount || 0),
                    eventCount: Number(status.eventCount || 0),
                },
                onLeadChange: (days: number) => {
                    void this.deps.updateSettings({reminderLeadDays: days}).catch((error) => {
                        showMessage((error as {msg?: string})?.msg || this.t("saveFailed", "保存失败"), 4000, "error");
                    });
                },
            },
        });
        const body = this.container.querySelector<HTMLElement>(".thb-settings-modal .thb-settings__body");
        const sections = body?.querySelector<HTMLElement>(".thb-settings__sections");
        const tailSpacer = body?.querySelector<HTMLElement>(".thb-settings__tail-spacer");
        if (!body || !sections || !tailSpacer) {
            return;
        }
        body.addEventListener("scroll", () => {
            this.settingsScrollTop = body.scrollTop;
            if (this.settingsJumpHoldPage && performance.now() < this.settingsJumpHoldUntil) {
                this.setSettingsActive(body, this.settingsJumpHoldPage);
                return;
            }
            this.settingsJumpHoldPage = null;
            this.syncSettingsJumpActive(body);
        });
        this.syncMiscProps();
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

    /** 文档内嵌的任务视图块：只保留标题、状态筛选、六视图切换条和共享视图主体。 */
    private mountEmbedded(): void {
        const t = this.t;
        this.container.replaceChildren();
        this.container.classList.add("thb-dash", "thb-embed");

        const {signal} = this.controller;
        const statuses: {value: StatusFilter; label: string}[] = [
            {value: "open", label: t("filterOpen", "未完成")},
            {value: "all", label: t("filterAll", "全部")},
            {value: "done", label: t("filterDone", "已完成")},
            {value: "cancelled", label: t("filterCancelled", "已取消")},
        ];
        this.embedHeaderInstance = mount(EmbedHeader, {
            target: this.container,
            props: {
                t,
                iconSvg: TASK_VIEW_ICONS[this.taskView],
                status: this.filters.status,
                statuses,
                quickAddLabel: `＋ ${t("quickAddTitle", "快速新增")}`,
                refreshLabel: t("refresh", "刷新"),
                onStatusChange: (status: string) => {
                    this.filters.status = status === "all" || status === "done" || status === "cancelled"
                        ? status as StatusFilter
                        : "open";
                    this.render();
                },
                onRefresh: () => {
                    void this.refresh(true);
                },
            },
        });

        const embedShellInstance = mount(EmbedShell, {target: this.container});
        this.embedShellInstance = embedShellInstance;
        flushSync();
        const {viewBarEl, listEl} = embedShellInstance.getRefs() as {viewBarEl: HTMLElement; listEl: HTMLDivElement};
        this.viewBarEl = viewBarEl;
        this.listEl = listEl;
        listEl.addEventListener("dragstart", (event) => this.onTaskDragStart(event), {signal});
        listEl.addEventListener("dragover", (event) => this.onTaskDragOver(event), {signal});
        listEl.addEventListener("dragleave", (event) => this.onTaskDragLeave(event), {signal});
        listEl.addEventListener("drop", (event) => this.onTaskDrop(event), {signal});
        listEl.addEventListener("dragend", () => this.clearTaskDrag(), {signal});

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
            case "gantt-edit-task":
                if (row) {
                    this.openEditRow(row);
                }
                return;
            case "gantt-deps-open":
            case "deps-edit":
                if (row) {
                    this.openDependencyModal(row);
                }
                return;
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
                this.render();
                return;
            case "stat-jump": {
                const kind = target.dataset.kind;
                if (kind === "pending" || kind === "overdue") {
                    this.filters.status = "open";
                    this.filters.due = kind === "overdue" ? "overdue" : "all";
                    this.filters.query = "";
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
            case "quick-detect-quantity":
                this.detectQuickAddQuantity();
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
                    this.syncMiscProps();
                    void this.saveMiscSettings({quickAddDocId: id});
                }
                return;
            }
            case "backup-now":
                void this.runBackupNow();
                return;
            case "backup-export":
                void this.exportBackupFile();
                return;
            case "backup-import": {
                const input = this.container.querySelector<HTMLInputElement>('.thb-settings-modal [data-role="backup-file"]');
                input?.click();
                return;
            }
            case "backup-restore":
                void this.restoreLatestBackup();
                return;
            case "reset-data-open":
                this.openResetDataConfirm();
                return;
            case "reset-data-cancel":
                this.closeResetDataConfirm();
                return;
            case "reset-data-confirm":
                void this.confirmResetData();
                return;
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
            case "focus-picker-close":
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
            case "focus-move-up":
                if (id) {
                    void this.moveFocus(id, -1);
                }
                return;
            case "focus-move-down":
                if (id) {
                    void this.moveFocus(id, 1);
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
            case "backfill-open":
                if (row) {
                    this.openBackfill(row);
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
        if (remindField === "quietEnabled") {
            void this.deps.updateSettings({quietHoursEnabled: (target as HTMLInputElement).checked}).catch((error) => {
                showMessage((error as {msg?: string})?.msg || this.t("saveFailed", "保存失败"), 4000, "error");
            });
            return;
        }
        if (remindField === "quietStart" || remindField === "quietEnd") {
            const value = (target as HTMLInputElement).value;
            if (/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
                const patch = remindField === "quietStart" ? {quietHoursStart: value} : {quietHoursEnd: value};
                void this.deps.updateSettings(patch).catch((error) => {
                    showMessage((error as {msg?: string})?.msg || this.t("saveFailed", "保存失败"), 4000, "error");
                });
            }
            return;
        }
        const miscField = target.dataset?.miscField;
        if (miscField === "noDoc") {
            void this.saveMiscSettings({quickAddWriteToDocument: !(target as HTMLInputElement).checked});
            return;
        }
        if (target.dataset?.backupField === "autoEnabled") {
            const current = this.deps.getSettings().backup;
            void this.saveMiscSettings({backup: {...current, autoEnabled: (target as HTMLInputElement).checked}});
            return;
        }
        if (role === "backup-file" && target instanceof HTMLInputElement) {
            const file = target.files?.[0] ?? null;
            target.value = "";
            if (file) {
                void this.importBackupFile(file);
            }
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
            if (this.destroyed) {
                return;
            }
            const message = (error as {msg?: string} | null)?.msg || this.t("writeFailed", "写入块失败");
            showMessage(message, 5000, "error");
        } finally {
            this.busy.delete(row.id);
            this.render();
        }
    }

    /** 写入后延迟对账：等内核 SQL 索引追上，再以索引结果为准；未追上则保留本地状态并继续重试。 */
    private scheduleReconcile(delay: number): void {
        if (this.destroyed) {
            return;
        }
        if (this.reconcileTimer !== null) {
            window.clearTimeout(this.reconcileTimer);
        }
        this.reconcileTimer = window.setTimeout(() => {
            this.reconcileTimer = null;
            if (this.destroyed) {
                return;
            }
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
        if (this.destroyed) {
            return;
        }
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
                if (this.destroyed) {
                    return;
                }
                this.rows = this.applyOptimistic(result.rows);
                this.truncated = result.truncated;
                this.loaded = true;
            } catch (error) {
                if (this.destroyed) {
                    return;
                }
                const message = (error as {msg?: string} | null)?.msg || this.t("loadFailed", "加载任务习惯块失败");
                showMessage(message, 5000, "error");
            } finally {
                this.loading = false;
                this.refreshing = null;
                if (this.destroyed) {
                    return;
                }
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
        if (this.destroyed) {
            return;
        }
        this.destroyed = true;
        this.controller.abort();
        this.clearRowInstances();
        if (this.shellInstance) {
            void unmount(this.shellInstance);
            this.shellInstance = null;
        }
        if (this.embedShellInstance) {
            void unmount(this.embedShellInstance);
            this.embedShellInstance = null;
        }
        this.summaryEl = null;
        this.tabsEl = null;
        this.subTabsEl = null;
        this.viewBarEl = null;
        this.listEl = null;
        this.viewBarProps = null;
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
        this.closeBulkDeleteConfirm();
        this.closeResetDataConfirm();
        this.closePostponeCustom();
        this.closeBackfill();
        this.closeDependencyModal();
        this.clearSettingsExtraInstances();
        if (this.focusModalInstance) {
            void unmount(this.focusModalInstance);
            this.focusModalInstance = null;
        }
        if (this.settingsModalInstance) {
            void unmount(this.settingsModalInstance);
            this.settingsModalInstance = null;
        }
        this.miscProps = null;
        if (this.quickAddInstance) {
            void unmount(this.quickAddInstance as any);
            this.quickAddInstance = null;
        }
        if (this.embedHeaderInstance) {
            void unmount(this.embedHeaderInstance);
            this.embedHeaderInstance = null;
        }
        this.container.replaceChildren();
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

    private appendInbox(parent: HTMLElement, rows: DashboardRow[]): void {
        const today = todayISO();
        const view = buildInboxViewModel({
            rows,
            today,
            tomorrow: addDays(today, 1),
            draft: this.inboxDraft,
            submitting: this.inboxSubmitting,
            standalone: this.inboxStandalone,
            selectedText: this.deps.getSelectionText(),
            busyIds: Array.from(this.busy),
            t: this.t,
        });
        const instance = mount(InboxView, {target: parent, props: {view}});
        this.rowInstances.push(instance);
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

    private appendStatusNotice(parent: HTMLElement, className: string, text: string): void {
        const instance = mount(StatusNotice, {target: parent, props: {className, text}});
        this.rowInstances.push(instance);
    }

    /** 空状态：文案 + 可选的创建按钮（任务 / 习惯），点击打开快速新增弹窗并默认选中对应类型。 */
    private appendEmptyState(parent: HTMLElement, text: string, showCreate = false, createKind: "task" | "habit" = "task"): void {
        const instance = mount(EmptyState, {
            target: parent,
            props: {text, showCreate, createKind, t: this.t},
        });
        this.rowInstances.push(instance);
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
        const depBadges = this.dependencyBadgeMap();
        if (view === "calendar") {
            this.appendCalendarView(container, list);
        } else if (view === "kanban") {
            this.appendKanbanView(container, list);
        } else if (view === "matrix") {
            this.appendMatrixView(container, list);
        } else if (view === "week") {
            this.appendWeekView(container);
        } else if (view === "gantt") {
            this.appendGanttView(container, list, showCreate, emptyText);
        } else if (list.length === 0 && view !== "timeline") {
            this.appendEmptyState(container, emptyText, showCreate);
        } else if (view === "table") {
            this.appendTableView(container, list, groups);
        } else if (view === "timeline") {
            this.appendTimelineView(container, list, showCreate);
        } else if (groups) {
            for (const group of groups) {
                const sectionInstance = mount(ProjectGroupSection, {
                    target: container,
                    props: {group, t: this.t},
                });
                flushSync();
                const body = sectionInstance.getBodyEl();
                for (const row of group.rows) {
                    this.appendTaskRow(body, row, {hideProject: true, depInfo: depBadges[row.id]});
                }
                this.rowInstances.push(sectionInstance);
            }
        } else {
            for (const row of list) {
                this.appendTaskRow(container, row, {depInfo: depBadges[row.id]});
            }
        }
    }

    private renderEmbedded(): void {
        this.ensureTaskViewEnabled();
        if (!this.viewBarEl || !this.listEl) {
            return;
        }
        this.container.dataset.density = normalizeTaskDensity(this.deps.getSettings().taskDensity);
        this.embedHeaderInstance?.update?.(this.filters.status, TASK_VIEW_ICONS[this.taskView]);
        if (this.taskView === "calendar") {
            const existingCal = this.listEl.querySelector<HTMLElement>(".thb-cal");
            if (existingCal) {
                this.calendarScrollTop = existingCal.scrollTop;
            } else if (!this.calendarScrollPending) {
                this.calendarScrollPending = "auto";
            }
        }
        this.renderViewBar();
        const tasks = this.taskRows();
        this.clearRowInstances();
        this.listEl.replaceChildren();
        this.listEl.className = `thb-dash__list thb-dash__list--task thb-embed__body${this.taskView !== "list" ? ` is-view-${this.taskView}` : ""}`;
        if (this.loading && !this.loaded) {
            this.appendStatusNotice(this.listEl, "thb-dash__empty", this.t("loading", "正在加载…"));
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
            this.appendStatusNotice(this.listEl, "thb-dash__warn", this.t("truncated", "仅显示前 5000 个自定义块"));
        }
    }

    private render(): void {
        if (this.destroyed) {
            return;
        }
        if (this.embed) {
            this.renderEmbedded();
            return;
        }
        this.ensureTaskViewEnabled();
        if (!this.summaryEl || !this.tabsEl || !this.subTabsEl || !this.summaryProps || !this.tabsProps || !this.subTabsProps
            || !this.listEl || !this.filtersProps || !this.bulkProps) {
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
        const statCards: StatCard[] = [
            {
                kind: "pending",
                value: String(pending.length),
                label: t("statPending", "待办任务"),
                title: t("statJumpPending", "查看全部待办任务"),
            },
            {
                kind: "overdue",
                value: String(overdue.length),
                label: t("statOverdue", "已逾期"),
                title: t("statJumpOverdue", "只看已逾期任务"),
                alert: overdue.length > 0,
            },
            {
                kind: "habits",
                value: `${habitsDone}/${habitsActive.length}`,
                label: t("statHabitsToday", "今日习惯"),
                title: t("statJumpHabits", "查看今日习惯"),
            },
            {
                kind: "streak",
                value: bestCurrent > 0 ? `🔥 ${bestCurrent}` : "0",
                label: t("statBestStreak", "最长连续"),
                title: t("statJumpStreak", "查看习惯统计"),
            },
        ];
        this.summaryProps.cards = statCards;

        // tabs（v0.26：主 Tab 只保留 今日 / 任务 / 习惯 / 回顾）
        const activeGroup = TAB_GROUP[this.tab];
        const tabDefs: MainTabItem[] = [
            {key: "today", label: t("tabToday", "今日"), active: activeGroup === "today"},
            {key: "tasks", label: t("tabTasks", "任务"), count: tasks.length, active: activeGroup === "tasks"},
            {key: "habits", label: t("tabHabits", "习惯"), count: habits.length, active: activeGroup === "habits"},
            {key: "review", label: t("tabReview", "回顾"), active: activeGroup === "review"},
        ];
        this.tabsProps.tabs = tabDefs;

        const subTabDefs: SubTabItem[] = activeGroup === "tasks"
            ? [
                {key: "task", label: t("subtabAllTasks", "全部任务"), count: tasks.length, active: this.tab === "task"},
                {key: "project", label: t("tabProjects", "项目"), count: settings.projects.length + 1, active: this.tab === "project"},
            ]
            : activeGroup === "review"
                ? [
                    {key: "insights", label: t("tabInsights", "统计报表"), active: this.tab === "insights"},
                    {key: "ai", label: t("tabAI", "AI 复盘"), active: this.tab === "ai"},
                ]
                : [];
        this.subTabsEl.hidden = subTabDefs.length <= 1;
        this.subTabsProps.tabs = subTabDefs.length > 1 ? subTabDefs : [];

        // filters / saved filters / bulk
        this.renderViewBar();
        const showFilterBar = this.tab === "task" || this.tab === "habit";
        const showTaskFilters = this.tab === "task";
        this.filtersProps.visible = showFilterBar;
        this.filtersProps.showTaskFilters = showTaskFilters;
        this.filtersProps.status = this.filters.status;
        this.filtersProps.weekPresetActive = this.isWeekPresetActiveNow();
        this.filtersProps.due = this.filters.due;
        this.filtersProps.customVisible = showTaskFilters && this.filters.due === "custom";
        this.filtersProps.customFrom = isValidISO(this.filters.customFrom) ? this.filters.customFrom : "";
        this.filtersProps.customTo = isValidISO(this.filters.customTo) ? this.filters.customTo : "";
        this.filtersProps.query = this.filters.query;
        this.renderSavedFilters();
        this.renderBulk();

        // list
        const activeBefore = document.activeElement;
        const captureFocused = activeBefore instanceof HTMLInputElement
            && activeBefore.dataset.role === "inbox-capture-input"
            && this.container.contains(activeBefore);
        const captureCaret = captureFocused ? activeBefore.selectionStart : null;
        const hadInboxFocusPending = this.inboxFocusPending;
        this.clearRowInstances();
        this.listEl.replaceChildren();
        this.listEl.className = `thb-dash__list thb-dash__list--${this.tab}${this.tab === "task" && this.taskView !== "list" ? ` is-view-${this.taskView}` : ""}`;
        if (this.loading && !this.loaded) {
            this.appendStatusNotice(this.listEl, "thb-dash__empty", t("loading", "正在加载…"));
        } else if (this.tab === "inbox") {
            this.appendInbox(this.listEl, inbox);
        } else if (this.tab === "today") {
            const todayInstance = mount(TodayView, {
                target: this.listEl,
                props: {
                    view: buildTodayViewModel({
                        t: this.t,
                        today: todayISO(),
                        rows: this.rows,
                        settings,
                        pomodoroState: this.deps.getPomodoroState(),
                        todayPickerOpen: this.todayPickerOpen,
                        busy: this.busy,
                    }),
                },
            });
            this.rowInstances.push(todayInstance);
        } else if (this.tab === "project") {
            this.appendProjects(this.listEl, settings.projects);
        } else if (this.tab === "insights") {
            const insightsInstance = mount(InsightsView, {
                target: this.listEl,
                props: {
                    view: buildInsightsViewModel({
                        t: this.t,
                        today: todayISO(),
                        rows: this.rows,
                        settings,
                        activeReportId: this.activeReportId,
                    }),
                    onSave: (input: ReportDraftInput) => {
                        void this.saveReport(input);
                    },
                },
            });
            this.rowInstances.push(insightsInstance);
        } else if (this.tab === "ai") {
            const instance = mount(AiView, {
                target: this.listEl,
                props: {
                    view: buildAiViewModel(this.extHost()),
                    onPeriodChange: (days: number) => {
                        this.aiState.reviewPeriodDays = days === 30 || days === 90 ? days : 7;
                    },
                },
            });
            this.rowInstances.push(instance);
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
                    this.appendEmptyState(this.listEl, text, list.length === 0, "habit");
                } else {
                    for (const row of list) {
                        this.appendHabitRow(this.listEl, row);
                    }
                }
            }
        }
        if (this.truncated) {
            this.appendStatusNotice(this.listEl, "thb-dash__warn", t("truncated", "仅显示前 5000 个自定义块"));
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
        if (!this.filtersProps) {
            return;
        }
        if (this.tab !== "task") {
            this.filtersProps.savedVisible = false;
            this.filtersProps.savedFilters = [];
            this.filtersProps.saveOpen = false;
            return;
        }
        this.filtersProps.savedVisible = true;
        const saved = this.deps.getSettings().savedFilters;
        this.filtersProps.savedFilters = saved.map((filter) => ({
            id: filter.id,
            name: filter.name,
            title: `${filter.status} / ${filter.due}${filter.query ? ` / ${filter.query}` : ""}`,
        }));
        this.filtersProps.saveOpen = this.filterSaveOpen;
    }

    private renderBulk(): void {
        if (!this.bulkProps) {
            return;
        }
        if (this.tab !== "task" || this.taskView !== "list") {
            this.bulkMenu = null;
            this.bulkProps.visible = false;
            return;
        }
        const taskIds = new Set(this.taskRows().map((row) => row.id));
        for (const id of Array.from(this.selected)) {
            if (!taskIds.has(id)) {
                this.selected.delete(id);
            }
        }
        const visible = this.filteredTasks();
        const allSelected = visible.length > 0 && visible.every((row) => this.selected.has(row.id));
        const someSelected = visible.some((row) => this.selected.has(row.id));
        if (this.selected.size === 0) {
            this.bulkMenu = null;
        }
        this.bulkProps.visible = true;
        this.bulkProps.selectedCount = this.selected.size;
        this.bulkProps.allSelected = allSelected;
        this.bulkProps.someSelected = someSelected;
        this.bulkProps.disabled = visible.length === 0;
        this.bulkProps.menu = this.bulkMenu;
    }

    /**
     * 所有任务视图共用的「来自项目」父任务徽标。
     * 项目本身只存在于设置 projects 中，这里仅根据任务 projectId 关联展示，不复制数据。
     */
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

    /* ------------------------------------------------------------------ */
    /* v0.13 项目管理                                                      */
    /* ------------------------------------------------------------------ */

    private projectCardView(project: ThProject, today: ISODate, inbox = false): ProjectCardView {
        const statsRows = inbox
            ? this.rows.map((row) => (row.data.kind === "task" && !row.data.projectId
                ? {id: row.id, data: {...row.data, projectId: project.id}}
                : row))
            : this.rows;
        const stats = projectStats(project.id, statsRows, today);
        const openTasks = linkedProjectTasks(this.rows, project.id, inbox, today, isTaskPending);
        return buildProjectCardView({
            project,
            today,
            inbox,
            stats,
            openTasks,
            collapsed: this.projectCollapsed.has(project.id),
            confirmDelete: this.projectConfirmDeleteId === project.id,
            busyIds: Array.from(this.busy),
            t: this.t,
        });
    }

    private appendProjectDetail(parent: HTMLElement, project: ThProject, today: ISODate, inbox: boolean): void {
        const statsRows = inbox
            ? this.rows.map((row) => (row.data.kind === "task" && !row.data.projectId
                ? {id: row.id, data: {...row.data, projectId: project.id}}
                : row))
            : this.rows;
        const stats = projectStats(project.id, statsRows, today);
        const linked = this.rows.filter((row) => row.data.kind === "task"
            && (inbox ? !row.data.projectId : row.data.projectId === project.id));
        const view = buildProjectDetailView({
            project,
            today,
            inbox,
            stats,
            linked,
            busyIds: Array.from(this.busy),
            t: this.t,
        });
        const instance = mount(ProjectDetail, {target: parent, props: {view}});
        this.rowInstances.push(instance);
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

    private appendProjects(parent: HTMLElement, projects: ThProject[]): void {
        const t = this.t;
        const today = todayISO();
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
                const hostInstance = mount(ProjectsHost, {target: parent});
                flushSync();
                this.appendProjectDetail(hostInstance.getEl(), detailProject, today, isInbox);
                this.rowInstances.push(hostInstance);
                return;
            }
            this.projectDetailId = null;
        }

        const order: Record<ProjectStatus, number> = {active: 0, paused: 1, done: 2};
        const sorted = [...projects].sort((a, b) => order[a.status] - order[b.status]
            || (a.due || "9999-12-31").localeCompare(b.due || "9999-12-31")
            || a.createdAt.localeCompare(b.createdAt));
        const cards = [
            this.projectCardView(inboxProject, today, true),
            ...sorted.map((project) => this.projectCardView(project, today)),
        ];
        const editing = this.projectEditorId
            ? projects.find((item) => item.id === this.projectEditorId)
            : undefined;
        const view = buildProjectsView({
            projectsCount: projects.length,
            cards,
            editorProject: editing,
            hasEditor: Boolean(this.projectEditorId),
            newId: this.projectNewId,
            t,
        });
        const instance = mount(ProjectsView, {
            target: parent,
            props: {
                view,
                onOpenDetail: (projectId: string) => this.openProjectDetail(projectId),
            },
        });
        this.rowInstances.push(instance);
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

    private clearRowInstances(): void {
        for (const instance of this.rowInstances.splice(0)) {
            void unmount(instance);
        }
    }

    private appendTaskRow(
        parent: HTMLElement,
        row: DashboardRow,
        options: {hideProject?: boolean; depInfo?: DependencyBadgeSummary} = {},
    ): void {
        const project = taskProject(row.data, this.deps.getSettings().projects) ?? null;
        const instance = mount(TaskRow, {
            target: parent,
            props: {
                row,
                today: todayISO(),
                selected: this.selected.has(row.id),
                busy: this.busy.has(row.id),
                project,
                hideProject: Boolean(options.hideProject),
                t: this.t,
                depInfo: options.depInfo,
            },
        });
        this.rowInstances.push(instance);
    }

    private appendHabitRow(parent: HTMLElement, row: DashboardRow): void {
        const instance = mount(HabitRow, {
            target: parent,
            props: {
                row,
                today: todayISO(),
                busy: this.busy.has(row.id),
                t: this.t,
            },
        });
        this.rowInstances.push(instance);
    }

    private appendGanttView(parent: HTMLElement, rows: DashboardRow[], showCreate: boolean, emptyText: string): void {
        if (rows.length === 0) {
            this.appendEmptyState(parent, emptyText, showCreate);
            return;
        }
        const allRows: DependencyRow[] = this.rows
            .filter((row) => row.data.kind === "task")
            .map((row) => ({id: row.id, data: row.data}));
        const model = buildGanttModel({
            rows,
            allRows,
            today: todayISO(),
            projects: this.deps.getSettings().projects,
        });
        const instance = mount(GanttView, {
            target: parent,
            props: {
                model,
                t: this.t,
                onReschedule: (id: string, patch: {start?: ISODate; due?: ISODate}) => {
                    void this.rescheduleTaskFromGantt(id, patch);
                },
                onResolveConflicts: () => {
                    void this.resolveGanttConflicts();
                },
            },
        });
        this.rowInstances.push(instance);
    }

    private appendTimelineView(parent: HTMLElement, rows: DashboardRow[], showCreate: boolean): void {
        const today = todayISO();
        if (rows.length === 0) {
            this.appendEmptyState(parent, this.t("emptyTasks", "没有符合条件的任务"), showCreate);
            return;
        }
        const model = buildTimelineViewModel(
            rows,
            today,
            (items) => this.taskProjectGroups(items as DashboardRow[]),
            this.t,
        );
        const instance = mount(TimelineView, {
            target: parent,
            props: {
                model,
                projects: this.deps.getSettings().projects,
                today,
                busyIds: Array.from(this.busy),
                t: this.t,
                depBadges: this.dependencyBadgeMap(),
            },
        });
        this.rowInstances.push(instance);
    }

    private appendTableView(
        parent: HTMLElement,
        rows: DashboardRow[],
        groups: TaskProjectGroup<DashboardRow>[] | null,
    ): void {
        const model = buildTaskTableModel(
            rows,
            groups,
            todayISO(),
            this.deps.getSettings().projects,
            Array.from(this.busy),
            this.t,
            this.dependencyBadgeMap(),
        );
        const instance = mount(TableView, {
            target: parent,
            props: {
                model,
            },
        });
        this.rowInstances.push(instance);
    }

    private appendCalendarView(parent: HTMLElement, rows: DashboardRow[]): void {
        const t = this.t;
        const today = todayISO();
        const monthKey = /^\d{4}-\d{2}$/.test(this.calendarMonth) ? this.calendarMonth : monthKeyOf(today);
        let selected = isValidISO(this.calendarSelected) ? this.calendarSelected : today;
        if (monthKeyOf(selected) !== monthKey) {
            selected = monthKeyOf(today) === monthKey ? today : `${monthKey}-01`;
        }
        this.calendarSelected = selected;
        const projects = this.deps.getSettings().projects;
        const model = buildCalendarViewModel({
            rows,
            projects,
            groupRows: (items) => this.taskProjectGroups(items as DashboardRow[]),
            today,
            monthKey,
            selected,
            t,
        });
        const instance = mount(CalendarView, {
            target: parent,
            props: {
                model,
                projects,
                today,
                busyIds: Array.from(this.busy),
                t,
                depBadges: this.dependencyBadgeMap(),
            },
        });
        this.rowInstances.push(instance);
        const cal = parent.querySelector<HTMLElement>(".thb-cal");
        if (cal) {
            this.restoreCalendarScroll(cal);
        }
    }

    private appendWeekView(parent: HTMLElement): void {
        const today = todayISO();
        const data = this.weekViewData();
        const model = buildWeekViewModel({
            range: data.range,
            buckets: data.buckets,
            totalPending: data.totalPending,
            totalMinutes: data.totalMinutes,
            weekOffset: this.weekOffset,
            showHabits: this.weekShowHabits,
            expandedHabits: this.weekExpandedHabits,
            expandedDone: this.weekExpandedDone,
            today,
            weekdayNames: weekdayNames(this.t),
            t: this.t,
        });
        const instance = mount(WeekView, {
            target: parent,
            props: {
                model,
                projects: this.deps.getSettings().projects,
                today,
                busyIds: Array.from(this.busy),
                t: this.t,
                depBadges: this.dependencyBadgeMap(),
            },
        });
        this.rowInstances.push(instance);
    }

    private appendKanbanView(parent: HTMLElement, rows: DashboardRow[]): void {
        const columns = buildKanbanColumns(
            rows,
            (items) => this.taskProjectGroups(items as DashboardRow[]),
            this.t,
        );
        const instance = mount(KanbanView, {
            target: parent,
            props: {
                columns,
                projects: this.deps.getSettings().projects,
                today: todayISO(),
                busyIds: Array.from(this.busy),
                t: this.t,
                depBadges: this.dependencyBadgeMap(),
            },
        });
        this.rowInstances.push(instance);
    }

    private appendMatrixView(parent: HTMLElement, rows: DashboardRow[]): void {
        const today = todayISO();
        const cells = buildMatrixCells(
            rows,
            today,
            (items) => this.taskProjectGroups(items as DashboardRow[]),
            this.t,
        );
        const instance = mount(MatrixView, {
            target: parent,
            props: {
                cells,
                projects: this.deps.getSettings().projects,
                today,
                busyIds: Array.from(this.busy),
                t: this.t,
                depBadges: this.dependencyBadgeMap(),
            },
        });
        this.rowInstances.push(instance);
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

    private renderViewBar(): void {
        if (!this.viewBarEl || !this.viewBarProps) {
            return;
        }
        if (this.tab !== "task") {
            this.viewBarEl.hidden = true;
            return;
        }
        const settings = this.deps.getSettings();
        this.viewBarEl.hidden = false;
        this.viewBarProps.view = buildViewBarView({
            enabled: this.enabledTaskViews(),
            taskView: this.taskView,
            group: settings.taskGroupMode,
            criteria: normalizeTaskSorts(settings.taskSorts),
            density: normalizeTaskDensity(settings.taskDensity),
            viewManageOpen: this.viewManageOpen,
            sortMenuOpen: this.sortMenuOpen,
            viewSettingsOpen: this.viewSettingsOpen,
            t: this.t,
        });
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

    private async moveFocus(id: string, direction: -1 | 1): Promise<void> {
        const settings = this.deps.getSettings();
        const today = todayISO();
        if (settings.focusDate !== today || settings.focusIds.length <= 1) {
            return;
        }
        const existing = settings.focusIds.slice(0, 3);
        const index = existing.indexOf(id);
        const target = index + direction;
        if (index < 0 || target < 0 || target >= existing.length) {
            return;
        }
        const next = [...existing];
        [next[index], next[target]] = [next[target], next[index]];
        try {
            await this.deps.updateSettings({focusDate: today, focusIds: next});
        } catch (error) {
            showMessage(this.errorText(error, this.t("saveFailed", "保存失败")), 4000, "error");
            return;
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
        this.quickAddInstance?.applyDetected?.(result);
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

    /** 从习惯标题中识别目标数量和单位（如「喝水 2000ml」），无数量时按关键词推断单位。 */
    private detectQuickAddQuantity(): void {
        const t = this.t;
        const modal = this.container.querySelector<HTMLElement>(".thb-quickadd");
        if (!modal) {
            return;
        }
        const titleInput = modal.querySelector<HTMLInputElement>('[data-qa-field="title"]');
        const status = modal.querySelector<HTMLElement>("[data-qa-qty-status]");
        const raw = (titleInput?.value ?? "").trim();
        if (!raw) {
            if (status) {
                status.textContent = t("smartQtyNeedTitle", "请先输入习惯名称");
                status.className = "thb-detect-status is-error";
            }
            showMessage(t("smartQtyNeedTitle", "请先输入习惯名称"), 2500, "error");
            titleInput?.focus();
            return;
        }
        const result = parseHabitQuantity(raw);
        if (result.source === "none") {
            if (status) {
                status.textContent = `❌ ${t("smartQtyNotFound", "未识别到数量或单位，可试试：喝水 2000ml")}`;
                status.className = "thb-detect-status is-error";
            }
            showMessage(t("smartQtyNotFound", "未识别到数量或单位，可试试：喝水 2000ml"), 2800, "error");
            titleInput?.focus();
            return;
        }
        this.quickAddInstance?.applyQuantityDetected?.(result);
        if (result.source === "unit") {
            const units = result.units?.length ? result.units : (result.unit ? [result.unit] : []);
            const unitText = units.join(" / ");
            const summary = typeof result.target === "number" ? `${result.target} · ${unitText}` : unitText;
            if (status) {
                status.textContent = `✓ ${summary}`;
                status.className = "thb-detect-status is-ok";
            }
            const message = typeof result.target === "number"
                ? fmt(t("smartQtyCandidatesFound", "已识别数量 {target}，可选单位：{units}"), {target: result.target, units: unitText})
                : fmt(t("smartQtyUnitsOnly", "已识别可选单位：{units}，请选择并填写目标"), {units: unitText});
            showMessage(message, 3000, "info");
            return;
        }
        const parts: string[] = [];
        if (typeof result.target === "number" && result.unit) {
            parts.push(`${result.target} ${result.unit}`);
        } else if (result.unit) {
            parts.push(result.unit);
        }
        if (result.cleanTitle) {
            parts.push(fmt(t("smartQtyTitleCleaned", "标题改为「{title}」"), {title: result.cleanTitle}));
        }
        const summary = parts.join(" · ");
        if (status) {
            status.textContent = `✓ ${summary}`;
            status.className = "thb-detect-status is-ok";
        }
        showMessage(fmt(t("smartQtyApplied", "已识别并填好：{value}"), {value: summary}), 2600, "info");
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
                this.syncMiscProps();
            }
        }
    }

    private syncMiscProps(): void {
        if (!this.miscProps) {
            return;
        }
        const settings = this.deps.getSettings();
        this.miscProps.noDoc = settings.quickAddWriteToDocument !== true;
        this.miscProps.mode = settings.quickAddDocMode;
        this.miscProps.docSearch = this.miscDocSearch;
        this.miscProps.loadingDocs = this.miscLoadingDocs;
        this.miscProps.docs = this.miscDocs;
        this.miscProps.docsLoaded = this.miscDocsLoaded;
        this.miscProps.selectedDocId = this.miscSelectedDocId;
        const backup = this.deps.getBackupStatus?.();
        this.miscProps.backupAutoEnabled = backup?.autoEnabled ?? settings.backup?.autoEnabled !== false;
        this.miscProps.backupLastAt = backup?.lastAt ?? 0;
        this.miscProps.backupCount = backup?.count ?? 0;
        this.miscProps.resetCounts = this.resetDataCounts();
    }

    private resetDataCounts(): {tasks: number; habits: number; projects: number; docBlocks: number} {
        return {
            tasks: this.rows.filter((row) => row.data.kind === "task").length,
            habits: this.rows.filter((row) => row.data.kind === "habit").length,
            projects: (this.deps.getSettings().projects ?? []).length,
            docBlocks: this.rows.filter((row) => row.storage === "doc").length,
        };
    }

    private setResetDataStatus(text: string, kind: "ok" | "error" | "" = ""): void {
        const statusEl = this.container.querySelector<HTMLElement>('[data-role="reset-data-status"]');
        if (!statusEl) {
            return;
        }
        statusEl.textContent = text;
        statusEl.classList.toggle("is-error", kind === "error");
        statusEl.classList.toggle("is-ok", kind === "ok");
    }

    private async saveMiscSettings(patch: Partial<PluginSettings>): Promise<void> {
        try {
            await this.deps.updateSettings(patch);
            if (this.settingsOpen) {
                this.syncMiscProps();
            }
        } catch (error) {
            showMessage(this.errorText(error, this.t("saveFailed", "保存失败")), 4000, "error");
        }
    }

    private setBackupActionStatus(text: string, kind: "ok" | "error" | "" = ""): void {
        const statusEl = this.container.querySelector<HTMLElement>('[data-role="backup-action-status"]');
        if (!statusEl) {
            return;
        }
        statusEl.textContent = text;
        statusEl.classList.toggle("is-error", kind === "error");
        statusEl.classList.toggle("is-ok", kind === "ok");
    }

    private async runBackupNow(): Promise<void> {
        const t = this.t;
        if (!this.deps.backupNow) {
            this.setBackupActionStatus(t("backupUnavailable", "当前环境暂不支持备份"), "error");
            return;
        }
        this.setBackupActionStatus(t("backupWorking", "正在处理…"));
        try {
            await this.deps.backupNow();
            this.syncMiscProps();
            const message = t("backupNowDone", "已保存一份本地备份");
            this.setBackupActionStatus(message, "ok");
            showMessage(message, 2500, "info");
        } catch (error) {
            const message = this.errorText(error, t("backupFailed", "备份失败"));
            this.setBackupActionStatus(message, "error");
            showMessage(message, 4000, "error");
        }
    }

    private async exportBackupFile(): Promise<void> {
        const t = this.t;
        if (!this.deps.backupExport) {
            this.setBackupActionStatus(t("backupUnavailable", "当前环境暂不支持备份"), "error");
            return;
        }
        this.setBackupActionStatus(t("backupWorking", "正在处理…"));
        try {
            const {filename, json} = await this.deps.backupExport();
            const blob = new Blob([json], {type: "application/json;charset=utf-8"});
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement("a");
            anchor.href = url;
            anchor.download = filename;
            anchor.style.display = "none";
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            window.setTimeout(() => URL.revokeObjectURL(url), 2000);
            const message = t("backupExportDone", "备份文件已导出");
            this.setBackupActionStatus(message, "ok");
            showMessage(message, 2500, "info");
        } catch (error) {
            const message = this.errorText(error, t("backupFailed", "备份失败"));
            this.setBackupActionStatus(message, "error");
            showMessage(message, 4000, "error");
        }
    }

    private async importBackupFile(file: File): Promise<void> {
        const t = this.t;
        if (!this.deps.backupImport) {
            this.setBackupActionStatus(t("backupUnavailable", "当前环境暂不支持备份"), "error");
            return;
        }
        if (!window.confirm(t("backupImportConfirm", "导入会覆盖当前插件设置与本地任务/习惯（导入前会自动保留一份备份），确定继续吗？"))) {
            return;
        }
        this.setBackupActionStatus(t("backupWorking", "正在处理…"));
        try {
            const text = await file.text();
            await this.deps.backupImport(text);
            this.applyBackupResult(t("backupImportDone", "备份已导入；飞书同步记录已重置，稍后会自动重新同步"));
        } catch (error) {
            const message = this.errorText(error, t("backupImportFailed", "导入备份失败"));
            this.setBackupActionStatus(message, "error");
            showMessage(message, 4000, "error");
        }
    }

    private async restoreLatestBackup(): Promise<void> {
        const t = this.t;
        if (!this.deps.backupRestoreLatest) {
            this.setBackupActionStatus(t("backupUnavailable", "当前环境暂不支持备份"), "error");
            return;
        }
        if (!window.confirm(t("backupRestoreConfirm", "恢复最近备份会覆盖当前插件设置与本地任务/习惯（恢复前会自动保留一份备份），确定继续吗？"))) {
            return;
        }
        this.setBackupActionStatus(t("backupWorking", "正在处理…"));
        try {
            await this.deps.backupRestoreLatest();
            this.applyBackupResult(t("backupRestoreDone", "已恢复最近备份；飞书同步记录已重置，稍后会自动重新同步"));
        } catch (error) {
            const message = this.errorText(error, t("backupRestoreFailed", "恢复备份失败"));
            this.setBackupActionStatus(message, "error");
            showMessage(message, 4000, "error");
        }
    }

    private applyBackupResult(message: string): void {
        this.syncMiscProps();
        showMessage(message, 3500, "info");
    }

    private openResetDataConfirm(): void {
        this.resetDataTargetCounts = this.resetDataCounts();
        this.resetDataOpen = true;
        this.resetDataSubmitting = false;
        this.setResetDataStatus("");
        this.renderResetDataConfirm();
    }

    private closeResetDataConfirm(): void {
        this.resetDataOpen = false;
        this.resetDataSubmitting = false;
        this.resetDataTargetCounts = null;
        if (this.resetDataInstance) {
            void unmount(this.resetDataInstance);
            this.resetDataInstance = null;
        }
        this.resetDataProps = null;
    }

    private buildResetDataConfirmView(
        counts: {tasks: number; habits: number; projects: number; docBlocks: number},
        submitting: boolean,
    ): ConfirmDeleteView {
        const t = this.t;
        return {
            panelClass: "thb-reset-confirm__panel",
            title: `♻️ ${t("resetDataConfirmTitle", "重置任务与习惯数据？")}`,
            message: fmt(
                t("resetDataConfirmBody", "将清空当前 {tasks} 个任务（其中 {doc} 个会删除思源文档里的任务块）、{habits} 个习惯和 {projects} 个项目，并清除今日重点、提醒状态与飞书本地同步记录。设置与备份会保留，飞书端已创建的条目不会删除。此操作不可撤销，确定继续吗？"),
                {tasks: counts.tasks, doc: counts.docBlocks, habits: counts.habits, projects: counts.projects},
            ),
            closeTitle: t("close", "关闭"),
            cancelLabel: t("cancel", "取消"),
            confirmLabel: `♻️ ${t("resetDataConfirm", "确认重置数据")}`,
            submitting,
            submittingLabel: t("resetDataResetting", "正在重置…"),
        };
    }

    private renderResetDataConfirm(): void {
        if (!this.resetDataOpen || !this.resetDataTargetCounts) {
            return;
        }
        const view = this.buildResetDataConfirmView(this.resetDataTargetCounts, this.resetDataSubmitting);
        if (this.resetDataProps) {
            this.resetDataProps.view = view;
            return;
        }
        this.resetDataProps = createReactiveProps({
            view,
            rootClass: "thb-reset-data-confirm",
            cancelAction: "reset-data-cancel",
            confirmAction: "reset-data-confirm",
        });
        this.resetDataInstance = mount(ConfirmDeleteModal, {target: this.container, props: this.resetDataProps});
    }

    private async confirmResetData(): Promise<void> {
        if (!this.resetDataOpen || this.resetDataSubmitting) {
            return;
        }
        if (!this.deps.resetData) {
            showMessage(this.t("resetDataUnavailable", "当前环境暂不支持重置数据"), 4000, "error");
            return;
        }
        this.resetDataSubmitting = true;
        this.renderResetDataConfirm();
        try {
            const result = await this.deps.resetData();
            this.closeResetDataConfirm();
            await this.refresh(false);
            this.syncMiscProps();
            const message = fmt(
                this.t("resetDataDone", "已重置数据：清空 {tasks} 个任务、{habits} 个习惯、{projects} 个项目、{docBlocks} 个文档块"),
                result,
            );
            this.setResetDataStatus(message, "ok");
            showMessage(message, 3500, "info");
        } catch (error) {
            this.resetDataSubmitting = false;
            this.renderResetDataConfirm();
            const message = this.errorText(error, this.t("resetDataFailed", "重置数据失败"));
            this.setResetDataStatus(message, "error");
            showMessage(message, 5000, "error");
        }
    }

    private renderQuickAddModal(): void {
        if (this.quickAddInstance) {
            void unmount(this.quickAddInstance as any);
            this.quickAddInstance = null;
        }
        this.container.querySelectorAll(".thb-quickadd").forEach((node) => node.remove());
        if (!this.quickAddOpen) {
            return;
        }
        const editRow = this.quickEditRowId ? this.rows.find((row) => row.id === this.quickEditRowId) : undefined;
        const projects = this.deps.getSettings().projects ?? [];
        this.quickAddInstance = mount(QuickAdd, {
            target: this.container,
            props: {
                t: this.t,
                kind: this.quickAddKind,
                today: todayISO(),
                prefillDate: this.quickPrefillDate,
                editRow: editRow?.data,
                projects: projects.map((project) => ({id: project.id, title: project.title, status: project.status})),
                dependencyTasks: this.allTaskDependencyRows(),
                currentTaskId: editRow?.id ?? "",
                onKindChange: (kind: "task" | "habit") => {
                    this.quickAddKind = kind;
                },
            },
        }) as {
            applyDetected?: (result: {date?: string; time?: string; cleanTitle?: string; repeat?: any}) => void;
            applyQuantityDetected?: (result: QuantityDetectionResult) => void;
        };
        const titleInput = this.container.querySelector<HTMLInputElement>('[data-qa-field="title"]');
        window.setTimeout(() => titleInput?.focus(), 0);
    }

    private closeQuickAdd(): void {
        this.quickAddOpen = false;
        this.quickPrefillDate = undefined;
        this.quickEditRowId = undefined;
        this.quickSubmitting = false;
        if (this.quickAddInstance) {
            void unmount(this.quickAddInstance as any);
            this.quickAddInstance = null;
        }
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
        if (this.deleteInstance) {
            void unmount(this.deleteInstance);
            this.deleteInstance = null;
        }
        this.deleteProps = null;
    }

    private buildDeleteConfirmView(row: DashboardRow, submitting: boolean): ConfirmDeleteView {
        const t = this.t;
        const isHabit = row.data.kind === "habit";
        const rowTitle = String(row.data.title || t("unnamed", "未命名"));
        const message = row.storage === "standalone"
            ? fmt(t("deleteRowBodyStandalone", "将删除「{title}」。它仅保存在插件数据中，不会影响思源文档。"), {title: rowTitle})
            : fmt(t("deleteRowBodyBlock", "将删除「{title}」以及它在思源中的块，删除后无法恢复。"), {title: rowTitle});
        return {
            panelClass: "thb-delete-confirm__panel",
            title: isHabit ? `🗑 ${t("deleteRowTitleHabit", "删除习惯？")}` : `🗑 ${t("deleteRowTitleTask", "删除任务？")}`,
            message,
            closeTitle: t("close", "关闭"),
            cancelLabel: t("cancel", "取消"),
            confirmLabel: `🗑 ${t("deleteRowConfirm", "确认删除")}`,
            submitting,
            submittingLabel: t("deleting", "删除中…"),
        };
    }

    private renderDeleteConfirm(): void {
        const row = this.rows.find((item) => item.id === this.deleteTargetId);
        if (!row) {
            return;
        }
        const view = this.buildDeleteConfirmView(row, this.deleteSubmitting);
        if (this.deleteProps) {
            this.deleteProps.view = view;
            return;
        }
        const props = createReactiveProps({
            view,
            rootClass: "thb-delete-confirm",
            cancelAction: "delete-row-cancel",
            confirmAction: "delete-row-confirm",
        });
        this.deleteProps = props;
        this.deleteInstance = mount(ConfirmDeleteModal, {target: this.container, props});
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
        if (this.bulkDeleteInstance) {
            void unmount(this.bulkDeleteInstance);
            this.bulkDeleteInstance = null;
        }
        this.bulkDeleteProps = null;
    }

    private buildBulkDeleteView(rows: DashboardRow[], submitting: boolean): ConfirmDeleteView {
        const t = this.t;
        const docCount = rows.filter((row) => row.storage !== "standalone").length;
        const message = docCount > 0
            ? fmt(t("bulkDeleteBody", "将删除所选的 {n} 项任务，其中 {doc} 项会同时删除思源文档中的块，删除后无法恢复。"), {n: rows.length, doc: docCount})
            : fmt(t("bulkDeleteBodyStandalone", "将删除所选的 {n} 项任务。它们仅保存在插件数据中，不会影响思源文档。"), {n: rows.length});
        return {
            panelClass: "thb-delete-confirm__panel",
            title: fmt(t("bulkDeleteTitle", "删除所选的 {n} 项任务？"), {n: rows.length}),
            message,
            closeTitle: t("close", "关闭"),
            cancelLabel: t("cancel", "取消"),
            confirmLabel: t("bulkDeleteConfirm", "确认删除所选"),
            submitting,
            submittingLabel: t("deleting", "删除中…"),
        };
    }

    private renderBulkDeleteConfirm(): void {
        const ids = this.bulkDeleteTargets;
        if (!ids || ids.length === 0) {
            return;
        }
        const rows = ids
            .map((id) => this.rows.find((row) => row.id === id))
            .filter((row): row is DashboardRow => Boolean(row));
        if (rows.length === 0) {
            this.bulkDeleteTargets = null;
            return;
        }
        const view = this.buildBulkDeleteView(rows, this.bulkDeleteSubmitting);
        if (this.bulkDeleteProps) {
            this.bulkDeleteProps.view = view;
            return;
        }
        const props = createReactiveProps({
            view,
            rootClass: "thb-bulk-delete-confirm",
            cancelAction: "bulk-delete-cancel",
            confirmAction: "bulk-delete-confirm",
        });
        this.bulkDeleteProps = props;
        this.bulkDeleteInstance = mount(ConfirmDeleteModal, {target: this.container, props});
    }

    private async confirmBulkDelete(): Promise<void> {
        if (this.bulkDeleteSubmitting || !this.bulkDeleteTargets?.length) {
            return;
        }
        const ids = [...this.bulkDeleteTargets];
        this.bulkDeleteSubmitting = true;
        const submittingRows = ids
            .map((id) => this.rows.find((row) => row.id === id))
            .filter((row): row is DashboardRow => Boolean(row));
        if (this.bulkDeleteProps && submittingRows.length > 0) {
            this.bulkDeleteProps.view = this.buildBulkDeleteView(submittingRows, true);
        }
        let deleted = 0;
        const failed: string[] = [];
        const deletedIds: string[] = [];
        for (const id of ids) {
            const row = this.rows.find((item) => item.id === id);
            if (!row) {
                this.selected.delete(id);
                continue;
            }
            try {
                await this.deps.deleteRow(row);
                deleted += 1;
                deletedIds.push(id);
                this.selected.delete(id);
                this.optimistic.delete(id);
                this.busy.delete(id);
            } catch (error) {
                failed.push(this.errorText(error, String(row.data.title || this.t("unnamed", "未命名"))));
            }
        }
        if (deletedIds.length > 0) {
            await this.cleanupDependencyReferences(deletedIds);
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
        if (this.postponeInstance) {
            void unmount(this.postponeInstance);
            this.postponeInstance = null;
        }
    }

    private buildPostponeCustomView(state: {rowId?: string; bulk?: boolean}): PostponeCustomView | null {
        const t = this.t;
        const today = todayISO();
        const row = state.rowId ? this.rows.find((item) => item.id === state.rowId) : undefined;
        if (state.rowId && !row) {
            return null;
        }
        const base = row?.data.due && row.data.due > today ? row.data.due : today;
        const defaultDate = addDays(base, 1);
        const pendingCount = state.bulk
            ? this.selectedTaskRows().filter((item) => isTaskPending(item.data, today)).length
            : 0;
        const hint = state.bulk
            ? fmt(t("postponeCustomBulkHint", "将把所选的 {n} 项待办任务改到下面这个日期"), {n: pendingCount})
            : fmt(t("postponeCustomRowHint", "「{title}」的新截止日期"), {title: String(row?.data.title || t("unnamed", "未命名"))});
        return {
            title: `⏰ ${t("postponeCustomTitle", "推迟到哪天？")}`,
            hint,
            dateLabel: t("postponeCustomDateLabel", "新的截止日期"),
            dateValue: defaultDate,
            closeTitle: t("close", "关闭"),
            cancelLabel: t("cancel", "取消"),
            confirmLabel: `✓ ${t("postponeConfirm", "确认推迟")}`,
        };
    }

    private renderPostponeCustom(): void {
        if (this.postponeInstance) {
            void unmount(this.postponeInstance);
            this.postponeInstance = null;
        }
        const state = this.postponeCustomTarget;
        if (!state) {
            return;
        }
        const view = this.buildPostponeCustomView(state);
        if (!view) {
            this.postponeCustomTarget = null;
            return;
        }
        this.postponeInstance = mount(PostponeCustom, {
            target: this.container,
            props: {
                view,
                onClose: () => this.closePostponeCustom(),
                onConfirm: (date: string) => this.applyPostponeDate(date),
            },
        });
    }

    private openBackfill(row: DashboardRow): void {
        if (row.data.kind !== "habit" || !row.data.repeat) {
            return;
        }
        this.backfillTargetId = row.id;
        this.renderBackfill();
    }

    private allTaskDependencyRows(): DependencyRow[] {
        return this.rows
            .filter((row) => row.data.kind === "task")
            .map((row) => ({id: row.id, data: row.data}));
    }

    private dependencyBadgeMap(): Record<string, DependencyBadgeSummary> {
        return buildDependencyBadgeMap(this.allTaskDependencyRows());
    }

    private async rescheduleTaskFromGantt(id: string, patch: {start?: ISODate; due?: ISODate}): Promise<void> {
        const row = this.rows.find((item) => item.id === id);
        if (!row || row.data.kind !== "task") {
            return;
        }
        await this.mutate(row, (data) => applyPatch(data, patch, todayISO()));
    }

    private async resolveGanttConflicts(): Promise<void> {
        const updates = resolveDependencyConflicts(this.allTaskDependencyRows());
        if (updates.length === 0) {
            return;
        }
        for (const update of updates) {
            const row = this.rows.find((item) => item.id === update.id);
            if (!row || row.data.kind !== "task") {
                continue;
            }
            const patch: {start?: ISODate; due?: ISODate} = {};
            if (update.start !== undefined) {
                patch.start = update.start;
            }
            if (update.due !== undefined) {
                patch.due = update.due;
            }
            await this.mutate(row, (data) => applyPatch(data, patch, todayISO()));
        }
        showMessage(fmt(this.t("ganttConflictsResolved", "已顺延 {n} 个冲突任务"), {n: updates.length}), 2600, "info");
    }

    private async cleanupDependencyReferences(removedIds: string[]): Promise<void> {
        if (removedIds.length === 0) {
            return;
        }
        const removed = new Set(removedIds);
        const updates = removeDependencyReferences(this.allTaskDependencyRows(), removed);
        for (const update of updates) {
            const row = this.rows.find((item) => item.id === update.id);
            if (!row || row.data.kind !== "task") {
                continue;
            }
            const next = applyPatch(row.data, {dependsOn: update.dependsOn}, todayISO());
            try {
                await this.deps.writeEntity(row, next);
                row.data = next;
                this.optimistic.delete(row.id);
            } catch (error) {
                console.warn("[task-habit-block] cleanup dependency references failed", error);
            }
        }
    }

    private openDependencyModal(row: DashboardRow): void {
        if (row.data.kind !== "task") {
            return;
        }
        this.dependencyTargetId = row.id;
        this.renderDependencyModal();
    }

    private closeDependencyModal(): void {
        this.dependencyTargetId = null;
        if (this.dependencyInstance) {
            void unmount(this.dependencyInstance);
            this.dependencyInstance = null;
        }
    }

    private renderDependencyModal(): void {
        if (this.dependencyInstance) {
            void unmount(this.dependencyInstance);
            this.dependencyInstance = null;
        }
        const row = this.dependencyTargetId ? this.rows.find((item) => item.id === this.dependencyTargetId) : undefined;
        if (!row || row.data.kind !== "task") {
            this.dependencyTargetId = null;
            return;
        }
        const instance = mount(DependencyModal, {
            target: this.container,
            props: {
                taskId: row.id,
                taskTitle: row.data.title || this.t("unnamedTask", "未命名任务"),
                tasks: this.allTaskDependencyRows(),
                initialSelected: taskDependencyIds(row.data),
                t: this.t,
                onClose: () => this.closeDependencyModal(),
                onSave: (ids: string[]) => this.saveTaskDependencies(ids),
            },
        });
        this.dependencyInstance = instance;
    }

    private async saveTaskDependencies(ids: string[]): Promise<boolean> {
        const row = this.dependencyTargetId ? this.rows.find((item) => item.id === this.dependencyTargetId) : undefined;
        if (!row || row.data.kind !== "task") {
            this.closeDependencyModal();
            return false;
        }
        const {ids: clean, rejected} = validateTaskDependencies(this.allTaskDependencyRows(), row.id, ids);
        if (rejected.length > 0) {
            showMessage(this.t("dependencyRejected", "部分前置任务无效或会形成循环依赖，请检查后再试"), 3600, "error");
            return false;
        }
        const next = applyPatch(row.data, {dependsOn: clean}, todayISO());
        if (JSON.stringify(next.dependsOn ?? []) === JSON.stringify(row.data.dependsOn ?? [])) {
            this.closeDependencyModal();
            return true;
        }
        this.closeDependencyModal();
        await this.mutate(row, () => next);
        if (row.data === next) {
            showMessage(fmt(this.t("dependencySaved", "已更新「{title}」的前置任务"), {
                title: String(row.data.title || this.t("unnamedTask", "未命名任务")),
            }), 2400, "info");
            return true;
        }
        return false;
    }

    private closeBackfill(): void {
        this.backfillTargetId = null;
        if (this.backfillInstance) {
            void unmount(this.backfillInstance);
            this.backfillInstance = null;
        }
    }

    private buildBackfillView(row: DashboardRow): BackfillModalView | null {
        const t = this.t;
        if (row.data.kind !== "habit" || !row.data.repeat) {
            return null;
        }
        const today = todayISO();
        const yesterday = addDays(today, -1);
        const minDate = row.data.created || anchorOf(row.data, today);
        const names = weekdayNames(t);
        const quickDates = recentBackfillableHabitDates(row.data, today, 14).map((date) => ({
            date,
            dateShort: date.slice(5),
            weekday: names[weekdayISO(date) - 1] ?? "",
            title: fmt(t("backfillQuickTitle", "补卡 {date}"), {date}),
        }));
        const defaultDate = quickDates[0]?.date ?? yesterday;
        return {
            title: `🩹 ${t("backfillTitle", "补卡")}`,
            hint: fmt(t("backfillHint", "为「{title}」选择要补卡的日期；固定日程只能补有安排的日期，数量型习惯按目标值补满"), {
                title: String(row.data.title || t("unnamedHabit", "未命名习惯")),
            }),
            dateLabel: t("backfillDateLabel", "补卡日期"),
            dateValue: defaultDate,
            quickLabel: t("backfillQuickLabel", "最近可补"),
            quickEmpty: t("backfillQuickEmpty", "最近 60 天没有可补日期"),
            quickDates,
            minDate,
            maxDate: yesterday,
            rangeError: fmt(t("backfillRangeError", "请选择 {min} 至 {max} 之间且未打卡的日期"), {
                min: minDate,
                max: yesterday,
            }),
            closeTitle: t("close", "关闭"),
            cancelLabel: t("cancel", "取消"),
            confirmLabel: `✓ ${t("backfillConfirm", "确认补卡")}`,
        };
    }

    private renderBackfill(): void {
        if (this.backfillInstance) {
            void unmount(this.backfillInstance);
            this.backfillInstance = null;
        }
        const row = this.backfillTargetId ? this.rows.find((item) => item.id === this.backfillTargetId) : undefined;
        if (!row) {
            this.backfillTargetId = null;
            return;
        }
        const view = this.buildBackfillView(row);
        if (!view) {
            this.backfillTargetId = null;
            return;
        }
        this.backfillInstance = mount(BackfillModal, {
            target: this.container,
            props: {
                view,
                onClose: () => this.closeBackfill(),
                onConfirm: (date: string) => this.applyBackfillDate(date),
            },
        });
    }

    private async applyBackfillDate(date: string): Promise<boolean> {
        const t = this.t;
        const row = this.backfillTargetId ? this.rows.find((item) => item.id === this.backfillTargetId) : undefined;
        const today = todayISO();
        if (!row || !isBackfillableHabitDate(row.data, date, today)) {
            showMessage(t("backfillInvalidDate", "该日期不在习惯日程内、已打卡或不可补卡，请换一天"), 3200, "error");
            return false;
        }
        const next = backfillHabit(row.data, date, today);
        if (next === row.data) {
            return false;
        }
        this.closeBackfill();
        await this.mutate(row, () => next);
        showMessage(fmt(t("backfillDone", "已为「{title}」补卡 {date}"), {
            title: String(row.data.title || t("unnamedHabit", "未命名习惯")),
            date,
        }), 2400, "info");
        return true;
    }

    private async applyPostponeDate(nextDate: string): Promise<boolean> {
        const t = this.t;
        if (!isValidISO(nextDate)) {
            showMessage(t("postponeDateRequired", "请选择推迟日期"), 2500, "error");
            return false;
        }
        const current = this.postponeCustomTarget;
        if (!current) {
            return false;
        }
        if (current.bulk) {
            this.closePostponeCustom();
            await this.bulkPostpone(nextDate as ISODate);
            return true;
        }
        const targetRow = this.rows.find((item) => item.id === current.rowId);
        this.closePostponeCustom();
        if (!targetRow) {
            return true;
        }
        await this.mutate(targetRow, (data) => postponeTask(data, nextDate as ISODate, todayISO()));
        showMessage(fmt(t("postponeDone", "已推迟到 {date}"), {date: nextDate}), 2200, "info");
        return true;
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
        if (this.deleteProps) {
            this.deleteProps.view = this.buildDeleteConfirmView(row, true);
        }
        try {
            await this.deps.deleteRow(row);
            await this.cleanupDependencyReferences([id]);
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
            if (this.deleteProps && this.deleteTargetId === id) {
                this.deleteProps.view = this.buildDeleteConfirmView(row, false);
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
        const readHabitRepeat = (): ThRepeat => {
            const today = todayISO();
            const freq = (getField("habitFreq")?.value ?? "daily").trim() || "daily";
            const intervalRaw = Number(getField("habitInterval")?.value ?? "1");
            const interval = Number.isFinite(intervalRaw) ? Math.min(999, Math.max(1, Math.floor(intervalRaw))) : 1;
            const skipHolidays = (getField("habitSkipHolidays")?.value ?? "0") === "1";
            if (freq === "workday") {
                return {freq: "workday", interval: 1};
            }
            if (freq === "weekly") {
                const weekdays = (getField("habitWeekdays")?.value ?? "")
                    .split(",")
                    .map(Number)
                    .filter((day) => Number.isInteger(day) && day >= 1 && day <= 7);
                return normalizeRepeat({freq: "weekly", interval, weekdays, skipHolidays}, today) ?? {freq: "daily", interval: 1};
            }
            if (freq === "monthly") {
                const day = Number(getField("habitDay")?.value ?? "");
                return normalizeRepeat({freq: "monthly", interval, day: Number.isFinite(day) ? day : undefined, skipHolidays}, today)
                    ?? {freq: "daily", interval: 1};
            }
            if (freq === "yearly") {
                const month = Number(getField("habitMonth")?.value ?? "");
                const day = Number(getField("habitDay")?.value ?? "");
                return normalizeRepeat({
                    freq: "yearly",
                    interval,
                    month: Number.isFinite(month) ? month : undefined,
                    day: Number.isFinite(day) ? day : undefined,
                }, today) ?? {freq: "daily", interval: 1};
            }
            if (freq === "weeklyCount" || freq === "monthlyCount") {
                const count = Number(getField("habitCount")?.value ?? "");
                return normalizeRepeat({freq, count: Number.isFinite(count) ? count : undefined}, today)
                    ?? {freq: "daily", interval: 1};
            }
            return normalizeRepeat({freq: "daily", interval, skipHolidays}, today) ?? {freq: "daily", interval: 1};
        };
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
                    const startRaw = (getField("start")?.value ?? "").trim();
                    const start = startRaw && isValidISO(startRaw) ? startRaw : null;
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
                    const skipHolidays = (getField("skipHolidays") as HTMLInputElement | undefined)?.checked === true;
                    if (repeatChoice && repeatChoice.freq !== "workday" && !["weeklyCount", "monthlyCount"].includes(repeatChoice.freq)) {
                        repeatChoice.skipHolidays = skipHolidays;
                    }
                    const projectId = (getField("projectId")?.value ?? "").trim() || null;
                    const depsRaw = (getField("dependsOn")?.value ?? "").trim();
                    const depCheck = validateTaskDependencies(
                        this.allTaskDependencyRows(),
                        editRow.id,
                        depsRaw ? depsRaw.split(",") : [],
                    );
                    if (depCheck.rejected.length > 0) {
                        showMessage(t("dependencyRejected", "部分前置任务无效或会形成循环依赖，请检查后再试"), 3600, "error");
                        this.quickSubmitting = false;
                        if (submit) {
                            submit.disabled = false;
                        }
                        return;
                    }
                    const subtasks = this.readQuickSubtasks(modal, editRow.data.subtasks ?? []);
                    next = applyPatch(editRow.data, {
                        title,
                        start,
                        due,
                        remindTime,
                        priority,
                        estimate,
                        tags: parseTagsInput(getField("tags")?.value ?? ""),
                        projectId,
                        dependsOn: depCheck.ids,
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
                        repeat: readHabitRepeat(),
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
            const start = (getField("start")?.value ?? "").trim();
            if (start && isValidISO(start)) {
                input.start = start;
            }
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
                const skipHolidays = (getField("skipHolidays") as HTMLInputElement | undefined)?.checked === true;
                if (repeatChoice.freq !== "workday" && !["weeklyCount", "monthlyCount"].includes(repeatChoice.freq)) {
                    repeatChoice.skipHolidays = skipHolidays;
                }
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
            const depsRaw = (getField("dependsOn")?.value ?? "").trim();
            if (depsRaw) {
                const depCheck = validateTaskDependencies(this.allTaskDependencyRows(), "", depsRaw.split(","));
                if (depCheck.rejected.length > 0) {
                    showMessage(t("dependencyRejected", "部分前置任务无效或会形成循环依赖，请检查后再试"), 3600, "error");
                    return;
                }
                if (depCheck.ids.length > 0) {
                    input.dependsOn = depCheck.ids;
                }
            }
        } else {
            input.repeat = readHabitRepeat();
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
        const input = this.container.querySelector<HTMLInputElement>(".thb-saved-form__input");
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

    private async saveReport(input: ReportDraftInput): Promise<void> {
        const t = this.t;
        const metrics = Array.from(new Set(
            input.metrics.filter((metric) => REPORT_METRICS.includes(metric)),
        ));
        if (metrics.length === 0) {
            showMessage(t("reportNoMetrics", "请至少勾选一个统计指标"), 3000, "error");
            return;
        }
        const sourceValue = input.source;
        const source: ReportSource = sourceValue === "habit" || sourceValue === "all" ? sourceValue : "task";
        const rangeValue = Number(input.rangeDays);
        const rangeDays = rangeValue === 0 || rangeValue === 7 || rangeValue === 90 ? rangeValue : 30;
        const groupValue = input.groupBy;
        const groupBy: ReportGroup = groupValue === "tag" || groupValue === "priority" || groupValue === "source"
            ? groupValue
            : "none";
        const settings = this.deps.getSettings();
        const name = (input.name ?? "").trim().slice(0, 60)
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
        if (this.listEl) {
            this.listEl.scrollTop = 0;
        }
        this.render();
    }

    /** 番茄钟控制器通知：tickOnly 只刷新专注弹窗里的时钟/圆环，不重建 DOM；结构变化只重建专注弹窗。 */
    notifyPomodoro(tickOnly: boolean, state?: PomodoroState, now?: number): void {
        if (tickOnly && state) {
            this.focusModalInstance?.tick?.(state, now ?? Date.now());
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
        const extraLeadMinutes = Array.from(root?.querySelectorAll<HTMLInputElement>("[data-feishu-extra]:checked") ?? [])
            .map((el) => Number(el.value))
            .filter((value) => Number.isFinite(value) && value >= 1 && value <= 7 * 24 * 60)
            .sort((a, b) => b - a);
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
            extraLeadMinutes,
            includeTasks: field("includeTasks")?.checked ?? current.includeTasks,
            includeOverdue: field("includeOverdue")?.checked ?? current.includeOverdue,
            includeHabits: field("includeHabits")?.checked ?? current.includeHabits,
            twoWaySync: field("twoWaySync")?.checked ?? current.twoWaySync,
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
        if (!window.confirm(t("feishuClearConfirm", "确定删除本插件在飞书创建的任务与日程，并关闭飞书提醒吗？"))) {
            return;
        }
        const button = target as HTMLButtonElement;
        const original = button.textContent ?? "";
        button.disabled = true;
        button.textContent = `⏳ ${t("feishuClearing", "正在清理…")}`;
        this.setFeishuStatus("feishu-sync-status", `⏳ ${t("feishuClearing", "正在清理…")}`);
        try {
            const result = await this.deps.feishuClear();
            const warning = result && typeof result === "object" ? result.warning ?? "" : "";
            this.renderSettingsModal();
            if (warning) {
                showMessage(warning, 6500, "info");
                this.setFeishuStatus("feishu-sync-status", warning);
            } else {
                showMessage(t("feishuCleared", "已清理本插件创建的飞书提醒并关闭自动同步"), 3500, "info");
            }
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
                const holder = mount(ClipboardFallback, {target: document.body, props: {text}});
                flushSync();
                const area = holder.getTextarea();
                area.select();
                const ok = document.execCommand("copy");
                void unmount(holder);
                showMessage(ok ? okMessage : this.t("copyFailed", "复制失败"), 2500, ok ? "info" : "error");
            } catch {
                showMessage(this.t("copyFailed", "复制失败"), 2500, "error");
            }
        }
    }
}
