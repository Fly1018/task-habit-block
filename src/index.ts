import {fetchSyncPost, getFrontend, openTab, Plugin, showMessage} from "siyuan";
import {flushSync, mount, unmount} from "svelte";
import "./index.scss";
import {recordFocusSession, setTaskStatus, taskStatus} from "./core/actions";
import {
    appendBackupSnapshot,
    BACKUP_STORE_STORAGE,
    backupDateStamp,
    backupFileName,
    createBackupBundle,
    emptyBackupStore,
    formatBackupJson,
    makeBackupSnapshot,
    normalizeBackupStore,
    parseBackupBundle,
    type BackupReason,
    type BackupStore,
} from "./core/backup";
import {
    applyFeishuRemoteCompletion,
    applyFeishuRemoteTaskToLocal,
    buildFeishuSyncPlan,
    emptyFeishuSyncState,
    extractFeishuOAuthCode,
    feishuAuthorizeUrl,
    feishuEventAttendeesBody,
    feishuEventCreateBody,
    feishuJsonData,
    feishuLocalDoneTimestamp,
    feishuRemoteTasksDiffer,
    feishuResponseError,
    feishuSignatureReminder,
    feishuTaskCompleteBody,
    feishuTaskCreateBody,
    feishuTaskUpdateBody,
    feishuTenantTokenRequest,
    feishuTokenRequest,
    isValidFeishuAppId,
    isValidFeishuOpenId,
    normalizeFeishuSyncState,
    parseFeishuRemoteTask,
    parseFeishuTenantTokenResponse,
    parseFeishuTokenResponse,
    shouldClearFeishuLocally,
    type FeishuHttpResult,
    type FeishuRemoteTaskSnapshot,
    type FeishuSyncPlan,
    type FeishuSyncState,
} from "./core/feishu";
import {nowHHMM, todayISO} from "./core/date";
import {resolveChatUrl} from "./core/ai";
import {
    buildCloudObjectKey,
    cloudCredentialProblems,
    cloudErrorDetail,
    cloudPublicUrl,
    cloudUploadIdentity,
    isBuiltinS3Configured,
    isCloudCredentialReady,
    normalizeCloudBucket,
    normalizeCloudEndpoint,
    normalizeCloudRegion,
    publicIcsHeaderIssue,
    signCloudPut,
    type CloudCredential,
    type IcsCloudProvider,
} from "./core/cloud";
import {buildIcsCalendar, type BuiltinS3Summary, type IcsFeedStatus} from "./core/ics";
import {selectionToTaskTitle} from "./core/inbox";
import {mergeDocumentTaskList, parseDocTaskRow} from "./core/docTasks";
import {
    blockTypeFromInfo,
    buildBlockMarkdown,
    buildTaskViewBlockMarkdown,
    rawBlockTypeFromInfo,
    TASK_VIEW_BLOCK_TYPE,
} from "./core/markdown";
import {createData, extractPluginData, type ThData, type ThKind} from "./core/model";
import {
    clearStandaloneTasks,
    makeStandaloneId,
    normalizeStandaloneTasks,
    removeStandaloneTask,
    STANDALONE_TASKS_STORAGE,
    updateStandaloneTask,
    upsertStandaloneTask,
    type RowStorage,
    type StandaloneTasksFile,
} from "./core/standalone";
import type {PomodoroCompletion, PomodoroTaskRef} from "./core/pomodoro";
import {
    collectReminderCounts,
    collectTaskReminders,
    dailyReminderKey,
    emptyReminderRuntimeState,
    hasReminderContent,
    isQuietHours,
    isReminderReady,
    markReminderDelivered,
    normalizeReminderRuntimeState,
    pruneReminderRuntimeState,
    snoozeReminderState,
    type DesktopPermission,
    type ReminderCounts,
    type ReminderRuntimeState,
    type TaskReminderItem,
} from "./core/reminder";
import {isTaskViewMode, normalizeEnabledTaskViews, resolveTaskView, type TaskViewMode} from "./core/taskViews";
import {
    normalizeQuickAddInput,
    normalizeSettings,
    type AiMessage,
    type DocOption,
    type IcsCloudSettings,
    type PluginSettings,
    type QuickAddDocMode,
    type QuickAddInput,
} from "./core/settings";
import {renderCard} from "./ui/card";
import {DashboardView, type DashboardDeps, type DashboardRow} from "./ui/dashboard";
import MobileShell from "./ui/svelte/MobileShell.svelte";
import ReminderCenter from "./ui/svelte/ReminderCenter.svelte";
import type {ReminderNotice} from "./ui/svelte/reminderModels";
import {INBOX_SYMBOL, TOPBAR_SYMBOL} from "./ui/icons";
import {fmt} from "./ui/labels";
import {PomodoroController} from "./ui/pomodoro";

type DashboardTab = Parameters<DashboardView["setTab"]>[0];

const TAB_TYPE = "taskHabitDashboard";
const TOPBAR_ID = "task-habit-block-topbar";
const SETTINGS_STORAGE = "settings";
const REMINDER_RUNTIME_STORAGE = "task-habit-block:reminder-runtime";
const LEGACY_REMINDER_LOCAL_PREFIX = "task-habit-block:reminded:";
const REMINDER_SNAPSHOT_TTL_MS = 2 * 60_000;
const FEISHU_SYNC_STORAGE = "feishu-sync";
const FEISHU_SYNC_INTERVAL_MS = 5 * 60_000;
const FEISHU_ATTEMPT_STORAGE = "task-habit-block-feishu-last-attempt";
const MOBILE_OPEN_STORAGE = "task-habit-block-mobile-open";
const FEISHU_RETRY_DELAY_MS = 2 * 60_000;
/** v0.29：用户已放弃 ICS 手机日历订阅；旧 ICS 定时与上传代码仅保留兼容，不再运行。 */
const LEGACY_ICS_ENABLED = false;
const CUSTOM_BLOCK_SQL = `SELECT id, root_id, box, path, hpath, content, updated
FROM blocks
WHERE type = 'custom'
ORDER BY updated DESC
LIMIT 5000`;

/** 思源原生待办列表项（type='i' 且 markdown 带 [ ] / [x]）。 */
const DOC_TASK_LIST_SQL = `SELECT id, root_id, box, path, hpath, content, markdown, created, updated
FROM blocks
WHERE type = 'i'
  AND (markdown LIKE '%[ ]%' OR markdown LIKE '%[x]%' OR markdown LIKE '%[X]%')
ORDER BY updated DESC
LIMIT 3000`;

const responseHeaderValue = (headers: unknown, name: string): string => {
    if (!headers || typeof headers !== "object") {
        return "";
    }
    const target = name.toLowerCase();
    for (const [key, value] of Object.entries(headers as Record<string, unknown>)) {
        if (key.toLowerCase() !== target) {
            continue;
        }
        if (Array.isArray(value)) {
            return value.length > 0 ? String(value[0] ?? "") : "";
        }
        return String(value ?? "");
    }
    return "";
};

interface KernelResponse {
    code: number;
    msg?: string;
    data?: unknown;
    truncated?: boolean;
}

interface ProtyleLike {
    insert?: (html: string, isBlock?: boolean) => void;
    lute?: {Md2BlockDOM?: (markdown: string) => string};
    getInstance?: () => ProtyleLike;
    protyle?: ProtyleLike;
}

interface TabCustom {
    element?: HTMLElement;
    tab?: {parent?: {switchTab: (headElement: HTMLElement) => void}; headElement?: HTMLElement};
}

interface ReminderSnapshot {
    date: string;
    loadedAt: number;
    leadDays: number;
    tasks: TaskReminderItem[];
    counts: ReminderCounts;
}

const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
}[char] as string));

export default class TaskHabitBlockPlugin extends Plugin {
    private dashboard: DashboardView | null = null;
    /** 文档内嵌的任务视图块实例；与总览面板共用同一份任务数据。 */
    private readonly embeddedViews = new Set<DashboardView>();
    private pomodoro: PomodoroController | null = null;
    private pendingDashboardTab: "inbox" | "project" | undefined;
    /** v0.26：打开面板后是否自动弹开专注弹窗 */
    private pendingDashboardFocus = false;
    private pendingDashboardProjectId: string | undefined;
    /** 手机端（SiYuan Android / 手机浏览器）没有自定义页签 openTab，改用全屏覆盖层承载面板。 */
    private mobileShell: HTMLElement | null = null;
    private mobileShellInstance: Record<string, any> | null = null;
    /** 最近一次在思源文档编辑区选中的文字（用于收件箱的“从选区填入”）。 */
    private selectionText = "";
    private refreshTimer: number | null = null;
    private lateRefreshTimer: number | null = null;
    private docTaskScanTimer: number | null = null;
    private docTaskTimer: number | null = null;
    private docTaskScanning = false;
    private lastDocTaskScanAt = 0;
    private reminderTimer: number | null = null;
    private startupTimer: number | null = null;
    private icsTimer: number | null = null;
    private icsAutoTimer: number | null = null;
    private icsNextAutoUploadAt: number | undefined;
    private icsRefreshTimer: number | null = null;
    private icsLateRefreshTimer: number | null = null;
    private icsRefreshPromise: Promise<IcsFeedStatus> | null = null;
    private icsLastContent = "";
    /** 最近一次上传成功的目标指纹（统一使用 cloudUploadIdentity） */
    private icsUploadedTarget = "";
    /** 思源工作空间同步配置中的 S3 设置（运行时读取，不写入插件设置） */
    private siyuanS3: CloudCredential | null = null;
    private siyuanS3Loaded = false;
    private icsUpdatedAt: number | undefined;
    private icsEventCount = 0;
    private icsTaskCount = 0;
    private icsHabitCount = 0;
    private icsError: string | undefined;
    private settings: PluginSettings = normalizeSettings({});
    private reminderEnabled = true;
    private reminding = false;
    private reminderCenterInstance: Record<string, any> | null = null;
    private activeReminders: ReminderNotice[] = [];
    private reminderSnapshot: ReminderSnapshot | null = null;
    private feishuState: FeishuSyncState = emptyFeishuSyncState();
    private feishuSyncing = false;
    private feishuLastAttempt = 0;
    private feishuRetryAfter = 0;
    private feishuTenantToken = "";
    private feishuTenantTokenExpiresAt = 0;
    private feishuTenantTokenKey = "";
    private backupStore: BackupStore = emptyBackupStore();
    private backupRunning = false;

    private readonly onSelectionChange = (): void => {
        const live = this.liveEditorSelection();
        if (live) {
            this.selectionText = live;
        }
    };

    /** 仅当选区位于思源编辑区（.protyle-wysiwyg）内时，把它规范成任务标题。 */
    private liveEditorSelection(): string {
        try {
            const selection = window.getSelection();
            if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
                return "";
            }
            const anchor = selection.anchorNode;
            const element = anchor instanceof Element ? anchor : anchor?.parentElement;
            if (!element?.closest(".protyle-wysiwyg")) {
                return "";
            }
            return selectionToTaskTitle(selection.toString());
        } catch (error) {
            console.warn("[task-habit-block] read selection failed", error);
            return "";
        }
    }

    private scheduleDocTaskScan(delay = 1500): void {
        if (this.docTaskScanTimer !== null) {
            window.clearTimeout(this.docTaskScanTimer);
        }
        const since = Date.now() - this.lastDocTaskScanAt;
        const wait = Math.max(delay, since < 10_000 ? 10_000 - since : 0);
        this.docTaskScanTimer = window.setTimeout(() => {
            this.docTaskScanTimer = null;
            void this.scanDocumentTaskLists();
        }, wait);
    }

    /**
     * 扫描工作空间里的原生待办列表（`- [ ]` / `- [x]`），自动收录进插件任务数据。
     * 只有数据真的变化才写 tasks.json，避免触发思源重载循环。
     */
    private async scanDocumentTaskLists(): Promise<void> {
        if (this.docTaskScanning) {
            return;
        }
        if ((window as unknown as {siyuan?: {config?: {readonly?: boolean}}}).siyuan?.config?.readonly) {
            return;
        }
        this.docTaskScanning = true;
        this.lastDocTaskScanAt = Date.now();
        try {
            const response = await fetchSyncPost("/api/query/sql", {
                stmt: DOC_TASK_LIST_SQL,
                mode: "readonly",
            }) as KernelResponse;
            if (response.code !== 0) {
                return;
            }
            const today = todayISO();
            const rows = Array.isArray(response.data) ? response.data as Record<string, unknown>[] : [];
            const items = rows
                .map((row) => parseDocTaskRow(row, today))
                .filter((item): item is NonNullable<typeof item> => item !== null);
            const file = await this.loadStandaloneTaskFile();
            const result = mergeDocumentTaskList(file, items, today);
            if (!result.changed) {
                return;
            }
            await this.saveStandaloneTaskFile(result.file);
            console.info("[task-habit-block] doc task list synced", {
                added: result.added,
                updated: result.updated,
                removed: result.removed,
            });
            const hasViews = Boolean(this.dashboard) || this.embeddedViews.size > 0;
            if (hasViews) {
                this.refreshAllViews();
            }
        } catch (error) {
            console.warn("[task-habit-block] scan document task lists failed", error);
        } finally {
            this.docTaskScanning = false;
        }
    }

    private readonly onWsMain = (event: Event): void => {
        const cmd = (event as CustomEvent<{cmd?: string}>).detail?.cmd ?? "";
        if (!cmd || !["transactions", "mount", "closeBox", "removeBox"].includes(cmd)) {
            return;
        }
        // 文档里的任务/习惯一有变化就重建订阅文件，手机日历下次拉取即可看到最新状态
        this.scheduleIcsRefresh(2200);
        this.reminderSnapshot = null;
        // 文档里新增/修改原生待办列表时，自动收录到插件任务数据
        this.scheduleDocTaskScan(1600);
        if (!this.dashboard && this.embeddedViews.size === 0) {
            return;
        }
        if (this.refreshTimer !== null) {
            window.clearTimeout(this.refreshTimer);
        }
        this.refreshTimer = window.setTimeout(() => {
            this.refreshTimer = null;
            this.refreshAllViews();
            // 内核的 SQL 索引偶尔比事务广播晚一两秒，补一次延迟刷新避免面板停在旧数据
            if (this.lateRefreshTimer !== null) {
                window.clearTimeout(this.lateRefreshTimer);
            }
            this.lateRefreshTimer = window.setTimeout(() => {
                this.lateRefreshTimer = null;
                this.refreshAllViews();
            }, 2200);
        }, 600);
    };

    /** 刷新总览面板与文档内所有任务视图块；它们读的是同一批任务块。 */
    private refreshAllViews(): void {
        if (this.dashboard) {
            void this.dashboard.refresh(false);
        }
        for (const view of this.embeddedViews) {
            void view.refresh(false);
        }
    }

    private async refreshAllViewsNow(): Promise<void> {
        const waiting: Promise<void>[] = [];
        if (this.dashboard) {
            waiting.push(this.dashboard.refresh(false));
        }
        for (const view of this.embeddedViews) {
            waiting.push(view.refresh(false));
        }
        await Promise.all(waiting);
    }

    /** 面板与文档内任务视图块共用的一组装配依赖。 */
    private dashboardDeps(): DashboardDeps {
        return {
            t: (key, fallback) => this.t(key, fallback),
            fetchRows: () => this.fetchRows(),
            writeEntity: (row, next) => this.writeEntity(row, next),
            deleteRow: (row) => this.deleteEntity(row),
            openRow: (row) => this.openRow(row),
            getSettings: () => this.settings,
            updateSettings: (patch) => this.updateSettings(patch),
            quickAdd: (input) => this.quickAdd(input),
            fetchDocs: () => this.fetchDocs(),
            aiChat: (messages) => this.aiChat(messages),
            feishuBeginAuth: (input) => this.beginFeishuAuth(input),
            feishuAuthorize: (input) => this.authorizeFeishu(input),
            feishuSyncNow: () => this.syncFeishuNow(),
            feishuClear: () => this.clearFeishuSynced(),
            getFeishuStatus: () => this.feishuStatus(),
            getBackupStatus: () => this.backupStatus(),
            backupNow: () => this.createManualBackup(),
            backupExport: () => this.exportBackup(),
            backupImport: (json) => this.importBackup(json),
            backupRestoreLatest: () => this.restoreLatestBackup(),
            resetData: () => this.resetTaskData(),
            getPomodoroState: () => this.pomodoro?.getState() ?? {
                phase: "idle",
                running: false,
                durationMs: this.settings.pomodoro.focusMinutes * 60_000,
                remainingMs: this.settings.pomodoro.focusMinutes * 60_000,
                cycle: 0,
                dailyCount: 0,
                dailyMinutes: 0,
            },
            startPomodoro: (task) => this.startPomodoro(task),
            pomodoroAction: (action) => this.handlePomodoroAction(action),
            getSelectionText: () => this.selectionText,
            openProject: (projectId) => this.openDashboard("project", projectId),
            getDesktopPermission: () => this.desktopPermission(),
            requestDesktopPermission: () => this.requestDesktopPermission(),
            testDesktopNotification: () => this.testDesktopNotification(),
        };
    }

    async onload(): Promise<void> {
        try {
            this.settings = normalizeSettings(await this.loadData(SETTINGS_STORAGE));
            this.reminderEnabled = this.settings.reminderEnabled;
        } catch (error) {
            console.warn("[task-habit-block] load settings failed", error);
        }
        this.addIcons(TOPBAR_SYMBOL + INBOX_SYMBOL);
        this.customBlockRenders["task"] = {render: this.renderBlock};
        this.customBlockRenders["habit"] = {render: this.renderBlock};
        this.customBlockRenders[TASK_VIEW_BLOCK_TYPE] = {render: this.renderBlock};

        // 番茄钟控制器：悬浮计时窗常驻，跨页签与文档卡片共用同一份计时状态
        this.pomodoro = new PomodoroController({
            t: (key, fallback) => this.t(key, fallback),
            getSettings: () => this.settings.pomodoro,
            onStructureChange: () => this.dashboard?.notifyPomodoro(false),
            onTick: (state, now) => this.dashboard?.notifyPomodoro(true, state, now),
            onFocusComplete: (result) => this.recordPomodoroCompletion(result),
            // v0.26：点击右下角迷你计时胶囊重新展开专注弹窗
            onOpenDashboard: () => this.openFocusSession(),
        });
        this.pomodoro.init();

        try {
            this.feishuState = normalizeFeishuSyncState(await this.loadData(FEISHU_SYNC_STORAGE));
            const lastAttempt = Number(window.localStorage.getItem(FEISHU_ATTEMPT_STORAGE) || 0);
            this.feishuLastAttempt = Math.max(Number.isFinite(lastAttempt) ? lastAttempt : 0, this.feishuState.lastSyncAt || 0);
        } catch (error) {
            console.warn("[task-habit-block] load feishu sync state failed", error);
            this.feishuState = emptyFeishuSyncState();
        }
        try {
            this.backupStore = normalizeBackupStore(await this.loadData(BACKUP_STORE_STORAGE));
        } catch (error) {
            console.warn("[task-habit-block] load backup store failed", error);
            this.backupStore = emptyBackupStore();
        }

        this.addTab({
            type: TAB_TYPE,
            init: (custom) => {
                const view = custom as unknown as TabCustom;
                if (!view || !view.element) {
                    return;
                }
                view.element.classList.add("thb-dash-host");
                this.dashboard = new DashboardView(view.element, this.dashboardDeps());
                if (this.pendingDashboardTab) {
                    this.dashboard.setTab(this.pendingDashboardTab);
                    this.pendingDashboardTab = undefined;
                }
                if (this.pendingDashboardProjectId) {
                    const projectId = this.pendingDashboardProjectId;
                    this.pendingDashboardProjectId = undefined;
                    this.dashboard.focusProject(projectId);
                }
                const dash = this.dashboard;
                const focusPending = this.pendingDashboardFocus;
                this.pendingDashboardFocus = false;
                void dash.refresh(true).then(() => {
                    if (focusPending) {
                        dash.openFocusModal();
                    }
                });
            },
            update: () => {
                void this.dashboard?.refresh(false);
            },
            destroy: () => {
                this.dashboard?.destroy();
                this.dashboard = null;
            },
        });

        this.addTopBar({
            id: TOPBAR_ID,
            icon: "iconTaskHabitBlock",
            title: this.t("openDashboard", "打开任务习惯面板"),
            position: "right",
            callback: () => this.openDashboard(),
        });
        this.addCommand({
            langKey: "openDashboard",
            callback: () => this.openDashboard(),
        });
        this.addCommand({
            langKey: "openInbox",
            callback: () => this.openDashboard("inbox"),
        });
        this.addCommand({
            langKey: "openPomodoro",
            callback: () => this.openFocusSession(),
        });
        this.addCommand({
            langKey: "insertTaskBlock",
            editorCallback: (protyle) => this.insertBlock(protyle, "task"),
        });
        this.addCommand({
            langKey: "insertHabitBlock",
            editorCallback: (protyle) => this.insertBlock(protyle, "habit"),
        });
        this.addCommand({
            langKey: "insertTaskViewBlock",
            editorCallback: (protyle) => this.insertBlock(protyle, TASK_VIEW_BLOCK_TYPE),
        });

        this.protyleSlash = [
            {
                filter: ["任务卡", "任务块", "待办卡", "task block", "task card", "thb task"],
                html: `<div class="b3-list-item__first"><span class="b3-list-item__text">${escapeHtml(this.t("insertTaskBlock", "插入任务块"))}</span><span class="b3-list-item__meta">${escapeHtml(this.t("slashTaskDesc", "任务 · 截止/优先级/重复"))}</span></div>`,
                id: "thb-insert-task",
                callback: (protyle) => this.insertBlock(protyle, "task"),
            },
            {
                filter: ["习惯卡", "习惯块", "打卡", "habit block", "habit card", "thb habit"],
                html: `<div class="b3-list-item__first"><span class="b3-list-item__text">${escapeHtml(this.t("insertHabitBlock", "插入习惯块"))}</span><span class="b3-list-item__meta">${escapeHtml(this.t("slashHabitDesc", "习惯 · 打卡/连续天数"))}</span></div>`,
                id: "thb-insert-habit",
                callback: (protyle) => this.insertBlock(protyle, "habit"),
            },
            {
                filter: ["任务视图", "视图块", "看板", "四象限", "task view", "view block", "thb view"],
                html: `<div class="b3-list-item__first"><span class="b3-list-item__text">${escapeHtml(this.t("insertTaskViewBlock", "插入任务视图块"))}</span><span class="b3-list-item__meta">${escapeHtml(this.t("slashTaskViewDesc", "六种视图 · 共享任务数据"))}</span></div>`,
                id: "thb-insert-task-view",
                callback: (protyle) => this.insertBlock(protyle, TASK_VIEW_BLOCK_TYPE),
            },
        ];

        this.eventBus.on("ws-main", this.onWsMain);
        document.addEventListener("selectionchange", this.onSelectionChange);

        this.reminderTimer = window.setInterval(() => {
            void this.checkReminder();
            this.checkFeishuSync();
            void this.checkAutoBackup();
        }, 60_000);
        this.startupTimer = window.setTimeout(() => {
            this.startupTimer = null;
            void this.checkReminder();
            this.checkFeishuSync();
            void this.checkAutoBackup();
        }, 8000);
        // 启动后扫描文档里的原生待办列表，自动收录到插件任务数据
        this.scheduleDocTaskScan(2500);
        // 定期补扫：文档被删除、批量导入或错过事务广播时也能对齐
        this.docTaskTimer = window.setInterval(() => {
            void this.scanDocumentTaskLists();
        }, 60_000);

        if (LEGACY_ICS_ENABLED) {
            // 旧 ICS 订阅链路已停用，仅在兼容开关打开时才会启动
            void this.initIcsFeed().then(() => {
                if (this.icsTimer !== null) {
                    this.resetIcsAutoUploadTimer();
                }
            });
            this.icsTimer = window.setInterval(() => {
                void this.refreshIcs(false);
            }, 10 * 60_000);
        }

        this.restoreMobileDashboard();

        // 插件热重载时思源不会再次调用已打开标签页的 init，这里主动接管遗留的宿主节点。
        if (!this.dashboard) {
            const existingDashboardHost = document.querySelector<HTMLElement>(".thb-dash-host:not(.thb-mobile-host)");
            if (existingDashboardHost) {
                this.dashboard = new DashboardView(existingDashboardHost, this.dashboardDeps());
                void this.dashboard.refresh(true);
            }
        }
    }

    onunload(): void {
        this.saveMobileOpenFromDom();
        this.eventBus.off("ws-main", this.onWsMain);
        document.removeEventListener("selectionchange", this.onSelectionChange);
        if (this.icsTimer !== null) {
            window.clearInterval(this.icsTimer);
            this.icsTimer = null;
        }
        if (this.icsAutoTimer !== null) {
            window.clearTimeout(this.icsAutoTimer);
            this.icsAutoTimer = null;
        }
        this.icsNextAutoUploadAt = undefined;
        if (this.icsRefreshTimer !== null) {
            window.clearTimeout(this.icsRefreshTimer);
            this.icsRefreshTimer = null;
        }
        if (this.icsLateRefreshTimer !== null) {
            window.clearTimeout(this.icsLateRefreshTimer);
            this.icsLateRefreshTimer = null;
        }
        if (this.refreshTimer !== null) {
            window.clearTimeout(this.refreshTimer);
            this.refreshTimer = null;
        }
        if (this.lateRefreshTimer !== null) {
            window.clearTimeout(this.lateRefreshTimer);
            this.lateRefreshTimer = null;
        }
        if (this.docTaskScanTimer !== null) {
            window.clearTimeout(this.docTaskScanTimer);
            this.docTaskScanTimer = null;
        }
        if (this.docTaskTimer !== null) {
            window.clearInterval(this.docTaskTimer);
            this.docTaskTimer = null;
        }
        if (this.reminderTimer !== null) {
            window.clearInterval(this.reminderTimer);
            this.reminderTimer = null;
        }
        if (this.startupTimer !== null) {
            window.clearTimeout(this.startupTimer);
            this.startupTimer = null;
        }
        this.removeTopBar(TOPBAR_ID);
        this.pomodoro?.destroy();
        this.pomodoro = null;
        for (const view of this.embeddedViews) {
            view.destroy();
        }
        this.embeddedViews.clear();
        this.dashboard?.destroy();
        this.dashboard = null;
        this.teardownReminderCenter();
        if (this.mobileShellInstance) {
            void unmount(this.mobileShellInstance);
            this.mobileShellInstance = null;
        }
        this.mobileShell = null;
        document.body.classList.remove("thb-mobile-open");
    }

    private t(key: string, fallback: string): string {
        const value = (this.i18n as Record<string, unknown> | undefined)?.[key];
        return typeof value === "string" && value ? value : fallback;
    }

    /** 自定义块渲染入口：同一份渲染器同时服务 task / habit / taskview 三种块类型。 */
    private readonly renderBlock = (options: {
        element: HTMLElement;
        content: string;
        setContent: (content: string) => boolean;
    }): (() => void) => {
        const {element, content, setContent} = options;
        const root = element.closest<HTMLElement>('[data-type="NodeCustomBlock"]');
        const info = root?.getAttribute("data-info") || "";
        const blockId = root?.getAttribute("data-node-id") || "";
        const rawType = rawBlockTypeFromInfo(info, this.name);
        if (rawType === TASK_VIEW_BLOCK_TYPE) {
            return this.renderTaskViewBlock(element, content, blockId, root);
        }
        const blockType = blockTypeFromInfo(info, this.name) || "task";
        let cleaned = false;
        const cleanup = renderCard(element, content, {
            t: (key: string, fallback: string) => this.t(key, fallback),
            blockType,
            blockId,
            setContent,
            getProjects: () => this.settings.projects.map((project) => ({
                id: project.id,
                title: project.title,
                color: project.color,
            })),
            onFocus: blockType === "task" && blockId
                ? (task) => this.startPomodoro({
                    id: blockId,
                    title: task.title,
                    focusMinutes: task.focusMinutes,
                    subtaskId: task.subtaskId,
                    subtaskTitle: task.subtaskTitle,
                })
                : undefined,
        });
        return () => {
            if (cleaned) {
                return;
            }
            cleaned = true;
            cleanup?.();
        };
    };

    /** 文档内任务视图块：六种任务视图共用同一批任务块，只把视图偏好写回当前块的属性。 */
    private renderTaskViewBlock(
        element: HTMLElement,
        content: string,
        blockId: string,
        root: HTMLElement | null,
    ): () => void {
        let contentView: TaskViewMode | undefined;
        try {
            const parsed = JSON.parse(content.trim()) as {view?: unknown};
            if (isTaskViewMode(parsed?.view)) {
                contentView = parsed.view;
            }
        } catch {
            // 旧版或纯文本内容：退回列表视图
        }
        const attrRaw = root?.getAttribute("custom-thb-task-view")
            || root?.getAttribute("data-custom-thb-task-view")
            || root?.getAttribute("thb-task-view");
        const requestedView: TaskViewMode = isTaskViewMode(attrRaw) ? attrRaw : contentView ?? "list";
        const initialView = resolveTaskView(requestedView, normalizeEnabledTaskViews(this.settings.enabledTaskViews));
        const persistView = (mode: TaskViewMode): void => {
            root?.setAttribute("custom-thb-task-view", mode);
            if (!blockId) {
                return;
            }
            void fetchSyncPost("/api/attr/setBlockAttrs", {
                id: blockId,
                attrs: {"custom-thb-task-view": mode},
            }).then((response) => {
                const result = response as KernelResponse | undefined;
                if (result && result.code !== 0) {
                    console.warn("[task-habit-block] save task view attr failed", result.msg);
                }
            }).catch((error) => {
                console.warn("[task-habit-block] save task view attr failed", error);
            });
        };
        if (initialView !== requestedView) {
            // 该块原来记住的视图已被关闭：立即写回为仍启用的第一个视图
            persistView(initialView);
        }
        const view = new DashboardView(element, this.dashboardDeps(), {
            view: initialView,
            onChangeView: persistView,
        });
        this.embeddedViews.add(view);
        void view.refresh(true);
        let cleaned = false;
        return () => {
            if (cleaned) {
                return;
            }
            cleaned = true;
            this.embeddedViews.delete(view);
            view.destroy();
            element.replaceChildren();
            element.classList.remove("thb-dash", "thb-embed");
        };
    }

    /** 手机端没有自定义页签，插件必须在自己的全屏层里渲染面板。 */
    private isMobileFrontend(): boolean {
        try {
            const frontend = getFrontend();
            return frontend === "mobile" || frontend === "browser-mobile";
        } catch {
            return Boolean(document.getElementById("sidebar"));
        }
    }

    private openMobileDashboard(targetTab?: DashboardTab, projectId?: string, focus = false): void {
        if (this.mobileShell && this.dashboard) {
            this.mobileShell.hidden = false;
            if (targetTab) {
                this.dashboard.setTab(targetTab);
            }
            if (projectId) {
                this.dashboard.focusProject(projectId);
            }
            if (focus) {
                this.dashboard.openFocusModal();
            } else if (!targetTab && !projectId) {
                this.refreshAllViews();
            }
            window.setTimeout(() => this.saveMobileOpenFromDom(), 60);
            return;
        }
        const rememberState = this.readMobileOpenState();
        const initialTab = targetTab ?? (projectId ? undefined : rememberState?.tab);
        const initialProjectId = projectId ?? (initialTab === "project" ? rememberState?.projectId : undefined);
        const shellInstance = mount(MobileShell, {
            target: document.body,
            props: {
                title: this.t("dashboardTitle", "任务与习惯"),
                closeLabel: this.t("closeDashboard", "关闭任务与习惯"),
                onClose: () => this.closeMobileDashboard(),
                onNavClick: () => window.setTimeout(() => this.saveMobileOpenFromDom(), 60),
            },
        });
        flushSync();
        const {root: shell, host} = shellInstance.getRefs();
        document.body.classList.add("thb-mobile-open");
        this.mobileShell = shell;
        this.mobileShellInstance = shellInstance;
        const dash = new DashboardView(host, this.dashboardDeps());
        this.dashboard = dash;
        if (initialTab) {
            dash.setTab(initialTab);
        }
        if (initialProjectId) {
            dash.focusProject(initialProjectId);
        }
        this.writeMobileOpenState({open: true, tab: initialTab, projectId: initialProjectId});
        void dash.refresh(true).then(() => {
            if (focus && this.dashboard === dash) {
                dash.openFocusModal();
            }
            if (this.mobileShell === shell) {
                this.saveMobileOpenFromDom();
            }
        });
    }

    private readMobileOpenState(): {open: boolean; tab?: DashboardTab; projectId?: string} | null {
        try {
            const raw = window.sessionStorage.getItem(MOBILE_OPEN_STORAGE);
            if (!raw) {
                return null;
            }
            const parsed = JSON.parse(raw) as {open?: boolean; tab?: DashboardTab; projectId?: string};
            return parsed && parsed.open ? {open: true, tab: parsed.tab, projectId: parsed.projectId} : null;
        } catch {
            return null;
        }
    }

    private writeMobileOpenState(state: {open: boolean; tab?: DashboardTab; projectId?: string}): void {
        try {
            if (!state.open) {
                window.sessionStorage.removeItem(MOBILE_OPEN_STORAGE);
                return;
            }
            window.sessionStorage.setItem(MOBILE_OPEN_STORAGE, JSON.stringify(state));
        } catch {
            // sessionStorage 在部分 WebView 隐私模式下不可用，忽略即可
        }
    }

    /** 插件因数据变更被思源重载时，记住当前手机面板与页签，重载后自动恢复。 */
    private saveMobileOpenFromDom(): void {
        if (!this.mobileShell) {
            return;
        }
        const previous = this.readMobileOpenState();
        const activeGroup = this.mobileShell.querySelector<HTMLElement>(".thb-dash__tab.is-active")?.dataset.group;
        const activeSubTab = this.mobileShell.querySelector<HTMLElement>(".thb-dash__subtab.is-active")?.dataset.tab;
        const tab = (activeSubTab || activeGroup || "today") as DashboardTab;
        this.writeMobileOpenState({
            open: true,
            tab,
            projectId: tab === "project" ? (previous?.projectId ?? this.pendingDashboardProjectId) : undefined,
        });
    }

    private restoreMobileDashboard(): void {
        if (!this.isMobileFrontend()) {
            return;
        }
        const saved = this.readMobileOpenState();
        if (!saved) {
            return;
        }
        window.setTimeout(() => {
            if (this.isMobileFrontend() && !this.mobileShell) {
                this.openMobileDashboard(saved.tab, saved.projectId);
            }
        }, 80);
    }

    private closeMobileDashboard(): void {
        const instance = this.mobileShellInstance;
        this.mobileShellInstance = null;
        this.mobileShell = null;
        this.writeMobileOpenState({open: false});
        document.body.classList.remove("thb-mobile-open");
        this.dashboard?.destroy();
        this.dashboard = null;
        if (instance) {
            void unmount(instance);
        }
    }

    private openDashboard(targetTab?: "inbox" | "project", projectId?: string, focus = false): void {
        this.scheduleDocTaskScan(200);
        try {
            if (this.isMobileFrontend()) {
                this.openMobileDashboard(targetTab, projectId, focus);
                return;
            }
            const opened = this.getOpenedTab();
            const existing = opened && opened[TAB_TYPE] ? opened[TAB_TYPE][0] as unknown as TabCustom : undefined;
            if (existing && existing.tab && existing.tab.parent && existing.tab.headElement) {
                existing.tab.parent.switchTab(existing.tab.headElement);
                if (targetTab) {
                    this.dashboard?.setTab(targetTab);
                } else if (!focus) {
                    // 切回面板时刷新一次：顺带把刚在文档里选中的文字带到收件箱页的选区卡片
                    this.refreshAllViews();
                }
                if (projectId) {
                    this.dashboard?.focusProject(projectId);
                }
                if (focus) {
                    this.dashboard?.openFocusModal();
                }
                return;
            }
            this.pendingDashboardTab = targetTab ?? (projectId ? "project" : undefined);
            this.pendingDashboardProjectId = projectId;
            this.pendingDashboardFocus = focus;
            void openTab({
                app: this.app,
                custom: {
                    id: this.name + TAB_TYPE,
                    title: this.t("dashboardTitle", "任务与习惯"),
                    icon: "iconTaskHabitBlock",
                },
                openNewTab: false,
            });
        } catch (error) {
            showMessage((error as {msg?: string})?.msg || this.t("openDashboard", "打开任务习惯面板"), 5000, "error");
        }
    }

    /** v0.26：从命令 / 快捷入口 / 迷你胶囊打开专注弹窗。 */
    private openFocusSession(): void {
        this.openDashboard(undefined, undefined, true);
    }

    /** 在当前编辑器光标处插入一个任务 / 习惯 / 任务视图自定义块。 */
    private insertBlock(protyle: unknown, kind: ThKind | typeof TASK_VIEW_BLOCK_TYPE): void {
        try {
            const today = todayISO();
            let markdown: string;
            if (kind === TASK_VIEW_BLOCK_TYPE) {
                markdown = buildTaskViewBlockMarkdown(this.name);
            } else {
                const title = kind === "habit"
                    ? this.t("defaultHabitTitle", "新习惯")
                    : this.t("defaultTaskTitle", "新任务");
                const data = createData(kind, title, today, kind === "task" ? {due: today} : {});
                markdown = buildBlockMarkdown(this.name, kind, data);
            }

            let current: ProtyleLike | null = protyle as ProtyleLike | null;
            let target: ProtyleLike | null = null;
            for (let depth = 0; current && depth < 4; depth++) {
                const hasLute = typeof current.lute?.Md2BlockDOM === "function";
                if (hasLute && typeof current.getInstance === "function") {
                    target = current;
                    break;
                }
                if (hasLute && typeof current.insert === "function") {
                    target = current;
                    break;
                }
                current = current.protyle ?? null;
            }
            if (!target || typeof target.lute?.Md2BlockDOM !== "function") {
                throw {msg: this.t("insertFailed", "没有找到可用的编辑器光标")};
            }
            const dom = target.lute.Md2BlockDOM(markdown);
            if (!dom || !dom.includes("NodeCustomBlock")) {
                throw {msg: this.t("insertFailed", "插入任务块失败")};
            }
            if (typeof target.getInstance === "function") {
                target.getInstance().insert?.(dom, true);
            } else {
                target.insert?.(dom, true);
            }
        } catch (error) {
            showMessage((error as {msg?: string})?.msg || this.t("insertFailed", "插入任务块失败"), 5000, "error");
        }
    }

    /* -------------------------- 任务行读取 -------------------------- */

    private async fetchRows(): Promise<{rows: DashboardRow[]; truncated: boolean}> {
        const response = await fetchSyncPost("/api/query/sql", {
            stmt: CUSTOM_BLOCK_SQL,
            mode: "readonly",
        }) as KernelResponse;
        if (response.code !== 0) {
            throw {msg: response.msg || this.t("loadFailed", "加载任务习惯块失败")};
        }
        const today = todayISO();
        const rows: DashboardRow[] = [];
        const data = Array.isArray(response.data) ? response.data as Record<string, unknown>[] : [];
        for (const item of data) {
            const entity = extractPluginData(String(item.content ?? ""), today);
            if (!entity) {
                continue;
            }
            const hpath = String(item.hpath ?? "");
            const sourceName = hpath.split("/").filter(Boolean).pop() || String(item.id ?? "");
            rows.push({
                id: String(item.id ?? ""),
                rootID: String(item.root_id ?? ""),
                box: String(item.box ?? ""),
                path: String(item.path ?? ""),
                hpath,
                data: entity,
                sourceName,
                updated: String(item.updated ?? ""),
                storage: "doc",
            });
        }
        // v0.25：合并插件私有 tasks.json 中的本地任务（不写入任何文档）
        try {
            const file = await this.loadStandaloneTaskFile();
            for (const record of file.tasks) {
                const imported = record.source === "doc-task-list";
                const docHpath = record.sourceHpath || "";
                const sourceName = imported
                    ? (docHpath.split("/").filter(Boolean).pop() || this.t("docTaskListSource", "文档任务"))
                    : this.t("standaloneTaskSource", "本地任务");
                rows.push({
                    id: record.id,
                    rootID: imported ? (record.sourceRootId || "") : "",
                    box: "",
                    path: "",
                    hpath: docHpath,
                    data: record.data,
                    sourceName,
                    updated: record.updated || record.createdAt || "",
                    storage: "standalone",
                });
            }
        } catch (error) {
            console.warn("[task-habit-block] load standalone tasks failed", error);
        }
        return {rows, truncated: Boolean(response.truncated)};
    }

    private async loadStandaloneTaskFile(): Promise<StandaloneTasksFile> {
        const holder = this as unknown as {data?: Record<string, unknown>};
        if (holder.data && Object.prototype.hasOwnProperty.call(holder.data, STANDALONE_TASKS_STORAGE)) {
            delete holder.data[STANDALONE_TASKS_STORAGE];
        }
        try {
            const raw = await this.loadData(STANDALONE_TASKS_STORAGE);
            return normalizeStandaloneTasks(raw);
        } catch (error) {
            console.warn("[task-habit-block] read standalone tasks failed", error);
            return normalizeStandaloneTasks(null);
        }
    }

    private async saveStandaloneTaskFile(file: StandaloneTasksFile): Promise<void> {
        const response = await this.saveData(STANDALONE_TASKS_STORAGE, file) as {code?: number; msg?: string} | undefined;
        if (response && typeof response === "object" && typeof response.code === "number" && response.code !== 0) {
            throw {msg: response.msg || this.t("writeFailed", "写入块失败")};
        }
    }

    /* -------------------------- 本地备份与导入导出 -------------------------- */

    private backupStatus(): {autoEnabled: boolean; lastAt: number; count: number} {
        return {
            autoEnabled: this.settings.backup?.autoEnabled !== false,
            lastAt: this.backupStore.items[0]?.createdAt ?? 0,
            count: this.backupStore.items.length,
        };
    }

    /** 每天首次打开思源时自动保存一份本地快照（最多保留 7 份）。 */
    private async checkAutoBackup(): Promise<void> {
        if (this.backupRunning || this.settings.backup?.autoEnabled === false) {
            return;
        }
        const now = Date.now();
        const today = backupDateStamp(now);
        if (this.backupStore.autoLastDate === today) {
            return;
        }
        this.backupRunning = true;
        try {
            const tasks = await this.loadStandaloneTaskFile();
            const snapshot = makeBackupSnapshot(this.settings, tasks, "auto", now);
            const nextStore = {...appendBackupSnapshot(this.backupStore, snapshot), autoLastDate: today};
            await this.saveData(BACKUP_STORE_STORAGE, nextStore);
            this.backupStore = nextStore;
        } catch (error) {
            console.warn("[task-habit-block] auto backup failed", error);
        } finally {
            this.backupRunning = false;
        }
    }

    private async createManualBackup(): Promise<{autoEnabled: boolean; lastAt: number; count: number}> {
        if (this.backupRunning) {
            throw {msg: this.t("backupBusy", "正在备份，请稍后再试")};
        }
        this.backupRunning = true;
        try {
            const tasks = await this.loadStandaloneTaskFile();
            const snapshot = makeBackupSnapshot(this.settings, tasks, "manual", Date.now());
            const nextStore = appendBackupSnapshot(this.backupStore, snapshot);
            await this.saveData(BACKUP_STORE_STORAGE, nextStore);
            this.backupStore = nextStore;
            return this.backupStatus();
        } finally {
            this.backupRunning = false;
        }
    }

    private async exportBackup(): Promise<{filename: string; json: string}> {
        const tasks = await this.loadStandaloneTaskFile();
        const now = Date.now();
        return {
            filename: backupFileName(now),
            json: formatBackupJson(createBackupBundle(this.settings, tasks, now)),
        };
    }

    private async importBackup(json: string): Promise<{autoEnabled: boolean; lastAt: number; count: number}> {
        const parsed = parseBackupBundle(json);
        if (!parsed.ok) {
            throw {msg: parsed.error};
        }
        return this.applyBackupData(parsed.data.settings, parsed.data.tasks, "before-import");
    }

    private async restoreLatestBackup(): Promise<{autoEnabled: boolean; lastAt: number; count: number}> {
        const latest = this.backupStore.items.find((item) => item.reason === "auto" || item.reason === "manual")
            ?? this.backupStore.items[0];
        if (!latest) {
            throw {msg: this.t("backupNoSnapshot", "还没有可恢复的备份")};
        }
        return this.applyBackupData(latest.settings, latest.tasks, "before-restore");
    }

    /** 覆盖当前数据前先保留一份安全快照，并重置飞书同步记录以便按新数据重新对齐远端。 */
    private async applyBackupData(
        settings: PluginSettings,
        tasks: StandaloneTasksFile,
        safetyReason: BackupReason,
    ): Promise<{autoEnabled: boolean; lastAt: number; count: number}> {
        if (this.backupRunning) {
            throw {msg: this.t("backupBusy", "正在备份，请稍后再试")};
        }
        this.backupRunning = true;
        try {
            const previousTasks = await this.loadStandaloneTaskFile();
            const safety = makeBackupSnapshot(this.settings, previousTasks, safetyReason, Date.now());
            const nextStore = appendBackupSnapshot(this.backupStore, safety);
            await this.saveData(BACKUP_STORE_STORAGE, nextStore);
            this.backupStore = nextStore;

            this.settings = normalizeSettings(settings);
            this.reminderEnabled = this.settings.reminderEnabled;
            this.feishuState = emptyFeishuSyncState();
            this.feishuLastAttempt = 0;
            this.feishuRetryAfter = 0;
            this.feishuTenantToken = "";
            this.feishuTenantTokenExpiresAt = 0;
            this.feishuTenantTokenKey = "";
            this.pomodoro?.updateSettings(this.settings.pomodoro);

            await this.saveData(SETTINGS_STORAGE, this.settings);
            await this.saveStandaloneTaskFile(normalizeStandaloneTasks(tasks));
            await this.saveData(FEISHU_SYNC_STORAGE, this.feishuState);
            window.setTimeout(() => this.checkFeishuSync(), 120);
            this.refreshAllViews();
            return this.backupStatus();
        } finally {
            this.backupRunning = false;
        }
    }

    /** 清空项目、任务与习惯数据：文档任务/习惯块、本地任务、今日重点、飞书本地映射和提醒状态；保留设置与备份。 */
    private async resetTaskData(): Promise<{tasks: number; habits: number; projects: number; docBlocks: number}> {
        const {rows} = await this.fetchRows();
        const tasks = rows.filter((row) => row.data.kind === "task").length;
        const habits = rows.filter((row) => row.data.kind === "habit").length;
        const projects = this.settings.projects.length;
        const docRows = rows.filter((row) => row.storage === "doc");
        // 重置前保留一份本地安全备份（设置 + 本地任务；文档里的任务块不在此备份中）
        await this.createManualBackup();
        for (const row of docRows) {
            await this.deleteEntity(row);
        }
        const file = await this.loadStandaloneTaskFile();
        await this.saveStandaloneTaskFile(clearStandaloneTasks(file));
        await this.updateSettings({projects: [], focusIds: [], focusDate: undefined});
        this.feishuState = {tasks: {}, events: {}, lastSyncAt: Date.now()};
        await this.saveFeishuState();
        try {
            window.localStorage.removeItem(REMINDER_RUNTIME_STORAGE);
            window.localStorage.removeItem(LEGACY_REMINDER_LOCAL_PREFIX + todayISO());
        } catch {
            // localStorage 不可用时不阻断重置
        }
        this.activeReminders = [];
        this.renderReminderCenter();
        this.reminderSnapshot = null;
        this.refreshAllViews();
        return {tasks, habits, projects, docBlocks: docRows.length};
    }

    private async writeEntity(row: DashboardRow, next: ThData): Promise<void> {
        if (row.storage === "standalone") {
            const file = await this.loadStandaloneTaskFile();
            const updated = updateStandaloneTask(file, row.id, next, new Date().toISOString());
            if (!updated) {
                throw {msg: this.t("standaloneMissing", "本地任务不存在或已被删除")};
            }
            await this.saveStandaloneTaskFile(updated);
            this.reminderSnapshot = null;
            this.scheduleIcsRefresh(1200);
            return;
        }
        const markdown = buildBlockMarkdown(this.name, next.kind, next);
        const response = await fetchSyncPost("/api/block/updateBlock", {
            id: row.id,
            dataType: "markdown",
            data: markdown,
        }) as KernelResponse;
        if (response.code !== 0) {
            throw {msg: response.msg || this.t("writeFailed", "写入块失败")};
        }
        this.reminderSnapshot = null;
        this.scheduleIcsRefresh(1200);
    }

    private async deleteEntity(row: DashboardRow): Promise<void> {
        if (row.storage === "standalone") {
            const file = await this.loadStandaloneTaskFile();
            await this.saveStandaloneTaskFile(removeStandaloneTask(file, row.id));
            this.reminderSnapshot = null;
            this.scheduleIcsRefresh(1200);
            return;
        }
        const response = await fetchSyncPost("/api/block/deleteBlock", {id: row.id}) as KernelResponse;
        if (response.code !== 0) {
            throw {msg: response.msg || this.t("deleteFailed", "删除失败")};
        }
        this.reminderSnapshot = null;
        this.scheduleIcsRefresh(1200);
    }

    private openRow(row: DashboardRow): void {
        if (row.storage === "standalone" && !row.rootID) {
            showMessage(this.t("standaloneRowOpenHint", "该任务仅保存在插件数据中，没有写入任何文档"), 3200, "info");
            return;
        }
        try {
            void openTab({
                app: this.app,
                doc: {
                    id: row.storage === "standalone" ? row.rootID : row.id,
                    action: ["cb-get-focus"],
                },
            });
        } catch (error) {
            showMessage((error as {msg?: string})?.msg || this.t("openFailed", "打开失败"), 5000, "error");
        }
    }

    private async updateSettings(patch: Partial<PluginSettings>): Promise<void> {
        this.settings = normalizeSettings({...this.settings, ...patch});
        this.reminderEnabled = this.settings.reminderEnabled;
        if (patch.reminderEnabled === true) {
            // 在用户点击开关的手势栈内请求系统通知权限
            void this.requestDesktopPermission();
        }
        await this.saveData(SETTINGS_STORAGE, this.settings);
        if (patch.pomodoro) {
            this.pomodoro?.updateSettings(this.settings.pomodoro);
        }
        if (LEGACY_ICS_ENABLED) {
            if (patch.ics) {
                // 旧订阅配置变化（含定时自动上传开关 / 间隔）后重新计时
                this.resetIcsAutoUploadTimer();
            }
            // 旧订阅配置或其它偏好变化后，延迟重建订阅文件
            this.scheduleIcsRefresh(600);
        }
        if (patch.feishu) {
            // 飞书配置变化后尽快重新对齐任务/日程（关闭时由同步流程清理已创建项）
            this.feishuLastAttempt = 0;
            this.feishuRetryAfter = 0;
            window.setTimeout(() => this.checkFeishuSync(), 50);
        }
        if ("enabledTaskViews" in patch || "taskGroupMode" in patch || "taskSorts" in patch || "taskDensity" in patch) {
            // 总览面板和所有文档内任务视图块共享同一份视图开关 / 分类排序偏好，立即同步
            this.dashboard?.syncTaskViews();
            for (const view of this.embeddedViews) {
                view.syncTaskViews();
            }
        }
        if ("reminderLeadDays" in patch) {
            this.reminderSnapshot = null;
        }
        if (patch.reminderEnabled === false) {
            this.activeReminders = [];
            this.renderReminderCenter();
        } else if (
            patch.reminderEnabled === true
            || "reminderTime" in patch
            || "quietHoursEnabled" in patch
            || "quietHoursStart" in patch
            || "quietHoursEnd" in patch
        ) {
            window.setTimeout(() => { void this.checkReminder(); }, 150);
        }
    }

    /* -------------------------- 番茄钟专注 -------------------------- */

    private startPomodoro(task?: PomodoroTaskRef): void {
        if (!this.pomodoro) {
            showMessage(this.t("pomoUnavailable", "番茄钟尚未就绪，请稍后重试"), 4000, "error");
            return;
        }
        this.pomodoro.startFocus(task);
        if (task?.id) {
            void this.markTaskDoing(task.id);
        }
    }

    private handlePomodoroAction(action: "toggle" | "pause" | "resume" | "skip" | "stop"): void {
        const controller = this.pomodoro;
        if (!controller) {
            return;
        }
        if (action === "toggle") {
            controller.toggle();
        } else if (action === "pause") {
            controller.pause();
        } else if (action === "resume") {
            controller.resume();
        } else if (action === "skip") {
            controller.skip();
        } else if (action === "stop") {
            controller.stop();
        }
    }

    /** 从任务开始专注时，把未完成的非重复任务自动切到「进行中」。 */
    private async markTaskDoing(id: string): Promise<void> {
        try {
            const {rows} = await this.fetchRows();
            const row = rows.find((item) => item.id === id);
            if (!row || row.data.kind !== "task" || row.data.repeat) {
                return;
            }
            if (taskStatus(row.data) === "todo") {
                await this.writeEntity(row, setTaskStatus(row.data, "doing", todayISO()));
                this.refreshAllViews();
            }
        } catch (error) {
            console.warn("[task-habit-block] mark task doing failed", error);
        }
    }

    /** 一个番茄钟自然结束：把番茄数和专注分钟写回绑定的任务块。 */
    private async recordPomodoroCompletion(result: PomodoroCompletion): Promise<void> {
        if (!result.taskId) {
            return;
        }
        try {
            const {rows} = await this.fetchRows();
            const row = rows.find((item) => item.id === result.taskId);
            if (!row || row.data.kind !== "task") {
                showMessage(this.t("pomoTaskMissing", "绑定的任务已不存在，本次专注只记入今日统计"), 5000, "info");
                return;
            }
            const boundSubtask = result.subtaskId
                ? (row.data.subtasks ?? []).find((item) => item.id === result.subtaskId)
                : undefined;
            const next = recordFocusSession(row.data, result.minutes, todayISO(), boundSubtask?.id);
            await this.writeEntity(row, next);
            const taskTitle = row.data.title || this.t("unnamedTask", "未命名任务");
            showMessage(
                boundSubtask
                    ? fmt(this.t("pomoLoggedSubtaskToast", "🍅 已记录到子任务「{title}」：+1 个番茄 · {n} 分钟"), {
                        title: boundSubtask.title,
                        n: result.minutes,
                    })
                    : fmt(this.t("pomoLoggedToast", "🍅 已记录到任务「{title}」：+1 个番茄 · {n} 分钟"), {
                        title: taskTitle,
                        n: result.minutes,
                    }),
                5000,
                "info",
            );
            await this.refreshAllViewsNow();
        } catch (error) {
            console.warn("[task-habit-block] record focus session failed", error);
            showMessage(this.t("pomoLogFailed", "记录番茄钟到任务失败，已保留今日统计"), 5000, "error");
        }
    }

    /* -------------------------- ICS 日历订阅 -------------------------- */

    private async ensureIcsToken(): Promise<string> {
        const existing = this.settings.ics.token;
        if (existing) {
            return existing;
        }
        const bytes = new Uint8Array(8);
        if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
            crypto.getRandomValues(bytes);
        } else {
            for (let index = 0; index < bytes.length; index++) {
                bytes[index] = Math.floor(Math.random() * 256);
            }
        }
        const token = `thb${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
        this.settings = normalizeSettings({...this.settings, ics: {...this.settings.ics, token}});
        await this.saveData(SETTINGS_STORAGE, this.settings);
        return token;
    }

    private cloudTarget(cloud: PluginSettings["ics"]["cloud"]): {
        provider: IcsCloudProvider;
        cred: CloudCredential | undefined;
        configured: boolean;
    } {
        if (cloud.provider === "builtin") {
            const configured = isBuiltinS3Configured(this.siyuanS3);
            const cred = this.siyuanS3
                ? {...this.siyuanS3, pathStyle: this.siyuanS3.pathStyle !== false}
                : undefined;
            return {provider: "s3", cred, configured};
        }
        const cred = cloud[cloud.customService];
        return {
            provider: cloud.customService,
            cred,
            configured: isCloudCredentialReady(cloud.customService, cred),
        };
    }

    private maskAccessKey(value: string): string {
        const clean = value.trim();
        if (!clean) {
            return "";
        }
        if (clean.length <= 6) {
            return `${clean.slice(0, 2)}••••`;
        }
        return `${clean.slice(0, 4)}••••${clean.slice(-2)}`;
    }

    private builtinS3Summary(): BuiltinS3Summary {
        const cred = this.siyuanS3;
        const accessKeyId = cred?.accessKeyId ?? "";
        return {
            loaded: this.siyuanS3Loaded,
            configured: isBuiltinS3Configured(cred),
            bucket: cred?.bucket ?? "",
            endpoint: cred?.endpoint ?? "",
            region: cred?.region ?? "",
            pathStyle: cred?.pathStyle !== false,
            accessKeyHint: this.maskAccessKey(accessKeyId),
            secretConfigured: Boolean((cred?.secretKey ?? "").trim()),
        };
    }

    private getIcsStatus(): IcsFeedStatus {
        const ics = this.settings.ics;
        const cloud = ics.cloud;
        const target = this.cloudTarget(cloud);
        const identity = target.configured && target.cred
            ? cloudUploadIdentity(target.provider, target.cred, ics.token, cloud.prefix, cloud.publicBaseUrl, cloud.publicRead)
            : "";
        // 只有当前配置对应的最新一次上传成功，才展示公网链接，避免链接可点但文件并未写入
        const uploaded = Boolean(identity) && this.icsUploadedTarget === identity;
        const link = uploaded && target.cred
            ? cloudPublicUrl(target.provider, target.cred, ics.token, cloud.prefix, cloud.publicBaseUrl)
            : "";
        return {
            link,
            webcalLink: link ? link.replace(/^https?:\/\//i, "webcal://") : "",
            storage: cloud.provider,
            cloudConfigured: target.configured,
            builtinS3: this.builtinS3Summary(),
            updatedAt: this.icsUpdatedAt,
            nextAutoUploadAt: this.icsNextAutoUploadAt,
            eventCount: this.icsEventCount,
            taskCount: this.icsTaskCount,
            habitCount: this.icsHabitCount,
            error: this.icsError,
        };
    }

    private cloudProblemMessage(provider: IcsCloudProvider, problems: string[]): string {
        const providerName = provider === "aliyun"
            ? this.t("icsProviderAliyun", "阿里云 OSS")
            : provider === "tencent"
                ? this.t("icsProviderTencent", "腾讯云 COS")
                : this.t("icsProviderS3", "S3 兼容存储");
        const fieldNames: Record<string, string> = {
            missingKeyId: "AccessKey ID",
            missingSecret: "AccessKey Secret",
            missingBucket: this.t("icsCloudFieldBucket", "Bucket"),
            badBucket: provider === "aliyun"
                ? this.t("icsCloudFieldBucketAliyun", "Bucket 格式（如 my-bucket）")
                : provider === "tencent"
                    ? this.t("icsCloudFieldBucketTencent", "Bucket 格式（如 examplebucket-1250000000）")
                    : this.t("icsCloudFieldBucketS3", "Bucket 格式（小写字母、数字、点或短横线）"),
            missingRegion: this.t("icsCloudFieldRegion", "Region"),
            badRegion: provider === "aliyun"
                ? this.t("icsCloudFieldRegionAliyun", "Region 格式（如 cn-hangzhou）")
                : provider === "tencent"
                    ? this.t("icsCloudFieldRegionTencent", "Region 格式（如 ap-shanghai）")
                    : this.t("icsCloudFieldRegionS3", "Region 格式（如 us-east-1）"),
            missingEndpoint: this.t("icsCloudFieldEndpoint", "Endpoint"),
            badEndpoint: this.t("icsCloudFieldEndpointBad", "Endpoint 格式（如 https://s3.us-east-1.amazonaws.com）"),
        };
        const labels = problems.map((problem) => fieldNames[problem] ?? problem);
        return fmt(this.t("icsCloudIncomplete", "请先补全 {provider} 配置：{fields}"), {
            provider: providerName,
            fields: labels.join("、"),
        });
    }

    /** 读取思源当前工作空间的 S3 同步配置（只读，不写入插件设置）。 */
    private async loadSiYuanS3Config(): Promise<void> {
        try {
            const response = await fetchSyncPost("/api/system/getConf", {}) as KernelResponse;
            if (response.code === 0 && response.data && typeof response.data === "object") {
                const data = response.data as Record<string, unknown>;
                const conf = (data.conf && typeof data.conf === "object" ? data.conf : data) as Record<string, unknown>;
                const sync = conf.sync && typeof conf.sync === "object" ? conf.sync as Record<string, unknown> : {};
                const s3 = sync.s3 && typeof sync.s3 === "object" ? sync.s3 as Record<string, unknown> : {};
                const rawEndpoint = typeof s3.endpoint === "string" ? s3.endpoint.trim() : "";
                this.siyuanS3 = {
                    endpoint: rawEndpoint ? normalizeCloudEndpoint(rawEndpoint) : "",
                    accessKeyId: typeof s3.accessKey === "string" ? s3.accessKey.trim() : "",
                    secretKey: typeof s3.secretKey === "string" ? s3.secretKey.trim() : "",
                    bucket: typeof s3.bucket === "string" ? normalizeCloudBucket("s3", s3.bucket) : "",
                    region: typeof s3.region === "string" ? normalizeCloudRegion("s3", s3.region) : "",
                    pathStyle: s3.pathStyle !== false,
                };
                this.siyuanS3Loaded = true;
                return;
            }
        } catch (error) {
            console.warn("[task-habit-block] read siyuan s3 conf failed", error);
        }
        this.siyuanS3 = null;
        this.siyuanS3Loaded = true;
    }

    private async initIcsFeed(): Promise<void> {
        await this.loadSiYuanS3Config();
        await this.refreshIcs(false);
    }

    /** 重新安排下一次定时自动上传（关闭时清空计时与下次时间）。 */
    private resetIcsAutoUploadTimer(): void {
        if (this.icsAutoTimer !== null) {
            window.clearTimeout(this.icsAutoTimer);
            this.icsAutoTimer = null;
        }
        const ics = this.settings.ics;
        if (!ics.autoUploadEnabled) {
            this.icsNextAutoUploadAt = undefined;
            this.dashboard?.notifyIcsStatus(this.getIcsStatus());
            return;
        }
        const intervalMs = Math.max(1, Math.round(ics.autoUploadIntervalMinutes)) * 60_000;
        this.icsNextAutoUploadAt = Date.now() + intervalMs;
        this.icsAutoTimer = window.setTimeout(() => {
            this.icsAutoTimer = null;
            void this.runIcsAutoUpload();
        }, intervalMs);
        this.dashboard?.notifyIcsStatus(this.getIcsStatus());
    }

    /** 到点后强制执行一次完整上传（即使内容未变化也会重写对象并刷新链接）。 */
    private async runIcsAutoUpload(): Promise<void> {
        try {
            await this.refreshIcs(true);
        } catch (error) {
            console.warn("[task-habit-block] scheduled ics upload failed", error);
        } finally {
            if (this.icsTimer !== null) {
                this.resetIcsAutoUploadTimer();
            }
        }
    }

    private scheduleIcsRefresh(delay = 1200): void {
        if (!LEGACY_ICS_ENABLED) {
            return;
        }
        if (this.icsRefreshTimer !== null) {
            window.clearTimeout(this.icsRefreshTimer);
        }
        if (this.icsLateRefreshTimer !== null) {
            window.clearTimeout(this.icsLateRefreshTimer);
            this.icsLateRefreshTimer = null;
        }
        this.icsRefreshTimer = window.setTimeout(() => {
            this.icsRefreshTimer = null;
            void this.refreshIcs(false).then(() => {
                // 内核 SQL 索引偶尔比事务广播晚几秒，延迟再扫一次，避免新任务/打卡漏进订阅
                if (this.icsLateRefreshTimer !== null) {
                    window.clearTimeout(this.icsLateRefreshTimer);
                }
                this.icsLateRefreshTimer = window.setTimeout(() => {
                    this.icsLateRefreshTimer = null;
                    void this.refreshIcs(false);
                }, 4500);
            });
        }, delay);
    }

    private refreshIcs(force = false): Promise<IcsFeedStatus> {
        if (this.icsRefreshPromise) {
            if (!force) {
                return this.icsRefreshPromise;
            }
            // 手动保存/刷新时若正好有后台刷新在跑，等它结束后再按最新配置强制执行一次，避免新配置被旧任务吞掉
            return this.icsRefreshPromise.then(() => this.refreshIcs(true));
        }
        this.icsRefreshPromise = (async () => {
            try {
                if (window.siyuan?.config?.readonly) {
                    throw {msg: this.t("icsReadonly", "当前工作空间为只读，无法生成日历订阅")};
                }
                const icsSettings = this.settings.ics;
                const cloud = icsSettings.cloud;
                if (force || (cloud.provider === "builtin" && !this.siyuanS3Loaded)) {
                    // 手动保存/刷新时重新读取思源工作空间的 S3 同步配置，无需重启插件
                    await this.loadSiYuanS3Config();
                }
                const target = this.cloudTarget(cloud);
                if (cloud.provider === "builtin") {
                    if (!target.configured || !target.cred) {
                        this.icsError = undefined;
                        return this.getIcsStatus();
                    }
                } else if (!target.configured || !target.cred) {
                    const problems = cloudCredentialProblems(cloud.customService, cloud[cloud.customService]);
                    this.icsError = this.cloudProblemMessage(cloud.customService, problems);
                    return this.getIcsStatus();
                }
                const token = await this.ensureIcsToken();
                const {rows} = await this.fetchRows();
                const timezone = (() => {
                    try {
                        return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai";
                    } catch {
                        return "Asia/Shanghai";
                    }
                })();
                const built = buildIcsCalendar(rows, todayISO(), {
                    calendarName: this.t("icsCalendarName", "任务与习惯 · 思源"),
                    timezone,
                    reminderTime: icsSettings.reminderTime,
                    leadMinutes: icsSettings.leadMinutes,
                    horizonDays: icsSettings.habitHorizonDays,
                    includeTasks: icsSettings.includeTasks,
                    includeHabits: icsSettings.includeHabits,
                });
                const uploadTarget = cloudUploadIdentity(
                    target.provider,
                    target.cred,
                    token,
                    cloud.prefix,
                    cloud.publicBaseUrl,
                    cloud.publicRead,
                );
                if (force || built.ics !== this.icsLastContent || uploadTarget !== this.icsUploadedTarget) {
                    await this.uploadIcsCloud(target.provider, target.cred, cloud, token, built.ics);
                    this.icsLastContent = built.ics;
                    this.icsUploadedTarget = uploadTarget;
                }
                this.icsUpdatedAt = Date.now();
                this.icsEventCount = built.eventCount;
                this.icsTaskCount = built.taskCount;
                this.icsHabitCount = built.habitCount;
                this.icsError = undefined;
            } catch (error) {
                this.icsError = (error as {msg?: string})?.msg || (error as Error)?.message || String(error);
                console.warn("[task-habit-block] refresh ics failed", error);
            }
            return this.getIcsStatus();
        })().then((status) => {
            this.dashboard?.notifyIcsStatus(status);
            return status;
        }).finally(() => {
            this.icsRefreshPromise = null;
        });
        return this.icsRefreshPromise;
    }

    private async uploadIcsCloud(
        provider: IcsCloudProvider,
        cred: CloudCredential,
        cloud: IcsCloudSettings,
        token: string,
        content: string,
    ): Promise<void> {
        const objectKey = buildCloudObjectKey(token, cloud.prefix);
        const signed = signCloudPut({
            provider,
            ...cred,
            prefix: cloud.prefix,
            publicBaseUrl: cloud.publicBaseUrl,
            publicRead: cloud.publicRead,
        }, objectKey, new Date(), content);
        const headers = Object.entries(signed.headers).map(([name, value]) => ({[name]: value}));
        const response = await fetchSyncPost("/api/network/forwardProxy", {
            url: signed.url,
            method: signed.method,
            timeout: 30_000,
            contentType: signed.contentType,
            headers: headers as never,
            // forwardProxy 的 json 编码对字符串会原样发送（text 编码反而是空 body）
            payload: content as never,
            payloadEncoding: "json",
            responseEncoding: "text",
        }) as KernelResponse;
        if (response.code !== 0) {
            throw {msg: `${this.t("icsCloudUploadFailed", "上传到对象存储失败")}：${response.msg || "forwardProxy failed"}`};
        }
        const data = (response.data && typeof response.data === "object" ? response.data : {}) as {status?: unknown; body?: unknown};
        const status = Number(data.status ?? 0);
        if (status < 200 || status >= 300) {
            const detail = cloudErrorDetail(typeof data.body === "string" ? data.body : "");
            throw {msg: `${this.t("icsCloudUploadFailed", "上传到对象存储失败")}（HTTP ${status || "?"}）${detail ? `：${detail}` : ""}`};
        }
        // 上传完成后从公网地址回探一次：手机日历订阅要求 HTTPS 可达、text/calendar，且不能被当作附件下载。
        const publicUrl = cloudPublicUrl(provider, cred, token, cloud.prefix, cloud.publicBaseUrl);
        if (!publicUrl) {
            throw {msg: this.t("icsLinkEmpty", "文件已上传，但无法生成公网订阅链接，请检查存储配置")};
        }
        const probe = await fetchSyncPost("/api/network/forwardProxy", {
            url: publicUrl,
            method: "HEAD",
            timeout: 30_000,
            responseEncoding: "text",
        }) as KernelResponse;
        if (probe.code !== 0) {
            const detail = this.publicLinkProbeDetail(probe.msg || "forwardProxy failed");
            throw {msg: fmt(this.t("icsLinkVerifyFailed", "文件已上传，但公网订阅链接校验失败：{detail}"), {detail})};
        }
        const probeData = (probe.data && typeof probe.data === "object" ? probe.data : {}) as {status?: unknown; contentType?: unknown; headers?: unknown};
        const probeStatus = Number(probeData.status ?? 0);
        if (probeStatus < 200 || probeStatus >= 300) {
            const detail = fmt(this.t("icsLinkHttpStatus", "公开访问返回 HTTP {status}"), {status: probeStatus || "?"});
            throw {msg: fmt(this.t("icsLinkVerifyFailed", "文件已上传，但公网订阅链接校验失败：{detail}"), {detail})};
        }
        const probeContentType = String(probeData.contentType ?? "") || responseHeaderValue(probeData.headers, "content-type");
        const probeDisposition = responseHeaderValue(probeData.headers, "content-disposition");
        const probeForceDownload = /^(true|1|yes)$/i.test(responseHeaderValue(probeData.headers, "x-oss-force-download").trim());
        const headerIssue = publicIcsHeaderIssue(probeContentType, probeDisposition, probeForceDownload);
        if (headerIssue === "contentType") {
            const detail = fmt(this.t("icsLinkContentType", "响应 Content-Type 为 {value}，需要 text/calendar; charset=utf-8（使用自定义域名或 CDN 时请刷新缓存）"), {value: probeContentType || "空"});
            throw {msg: fmt(this.t("icsLinkVerifyFailed", "文件已上传，但公网订阅链接校验失败：{detail}"), {detail})};
        }
        if (headerIssue === "forceDownload") {
            const detail = this.t("icsLinkForceDownload", "响应带 x-oss-force-download: true 与 Content-Disposition: attachment：OSS 默认域名会强制下载，手机日历无法订阅。请在 OSS 绑定已配置有效 HTTPS 证书的自定义域名或 CDN 域名，并填入「自定义访问域名」");
            throw {msg: fmt(this.t("icsLinkVerifyFailed", "文件已上传，但公网订阅链接校验失败：{detail}"), {detail})};
        }
        if (headerIssue === "attachment") {
            const detail = this.t("icsLinkAttachment", "响应仍带 Content-Disposition: attachment（使用自定义域名或 CDN 时请刷新缓存后重试）");
            throw {msg: fmt(this.t("icsLinkVerifyFailed", "文件已上传，但公网订阅链接校验失败：{detail}"), {detail})};
        }
    }

    private publicLinkProbeDetail(message: string): string {
        const raw = (message ?? "").trim();
        if (/certificate|tls|x509|ssl|eof/i.test(raw)) {
            return this.t("icsLinkCertInvalid", "HTTPS 连接失败：证书无效或已过期（或网络不可达）。请续期自定义域名证书，或留空「自定义访问域名」改用对象存储默认 HTTPS 地址");
        }
        return raw ? raw.slice(0, 240) : this.t("icsLinkNetworkError", "网络不可达");
    }

    private async fetchDocs(): Promise<DocOption[]> {
        const response = await fetchSyncPost("/api/query/sql", {
            stmt: "SELECT id, box, content, hpath, updated FROM blocks WHERE type = 'd' ORDER BY updated DESC LIMIT 120",
            mode: "readonly",
        }) as KernelResponse;
        if (response.code !== 0) {
            throw {msg: response.msg || this.t("loadDocsFailed", "加载文档列表失败")};
        }
        const data = Array.isArray(response.data) ? response.data as Record<string, unknown>[] : [];
        const seen = new Set<string>();
        const docs: DocOption[] = [];
        for (const item of data) {
            const id = String(item.id ?? "");
            if (!id || seen.has(id)) {
                continue;
            }
            seen.add(id);
            const hpath = String(item.hpath ?? "");
            docs.push({
                id,
                box: String(item.box ?? ""),
                hpath,
                title: String(item.content ?? "").trim() || hpath.split("/").filter(Boolean).pop() || id,
            });
        }
        return docs;
    }

    private async ensureInboxDoc(): Promise<{id: string; title: string}> {
        const inboxTitle = this.t("inboxDocTitle", "任务与习惯收件箱");
        const existing = await fetchSyncPost("/api/query/sql", {
            stmt: `SELECT id, content FROM blocks WHERE type = 'd' AND content = '${inboxTitle.replace(/'/g, "''")}' LIMIT 1`,
            mode: "readonly",
        }) as KernelResponse;
        if (existing.code === 0 && Array.isArray(existing.data) && existing.data.length > 0) {
            const first = existing.data[0] as Record<string, unknown>;
            return {id: String(first.id), title: String(first.content || inboxTitle)};
        }
        const notebooksRes = await fetchSyncPost("/api/notebook/lsNotebooks", {}) as KernelResponse;
        if (notebooksRes.code !== 0) {
            throw {msg: notebooksRes.msg || this.t("noNotebook", "没有可用的笔记本")};
        }
        const raw = notebooksRes.data as {notebooks?: Record<string, unknown>[]} | Record<string, unknown>[] | undefined;
        const notebooks = Array.isArray(raw) ? raw : Array.isArray(raw?.notebooks) ? raw.notebooks : [];
        const notebook = notebooks.find((item) => !item.closed) ?? notebooks[0];
        if (!notebook || !notebook.id) {
            throw {msg: this.t("noNotebook", "没有可用的笔记本")};
        }
        const created = await fetchSyncPost("/api/filetree/createDocWithMd", {
            notebook: String(notebook.id),
            path: `/${inboxTitle}`,
            markdown: "",
        }) as KernelResponse;
        if (created.code !== 0 || typeof created.data !== "string") {
            throw {msg: created.msg || this.t("createInboxFailed", "创建收件箱文档失败")};
        }
        return {id: created.data, title: inboxTitle};
    }

    private async resolveDailyNotebook(): Promise<string> {
        const response = await fetchSyncPost("/api/notebook/lsNotebooks", {}) as KernelResponse;
        if (response.code !== 0) {
            throw {msg: response.msg || this.t("noNotebook", "没有可用的笔记本")};
        }
        const data = response.data as {notebooks?: Record<string, unknown>[]} | Record<string, unknown>[] | undefined;
        const notebooks = Array.isArray(data) ? data : Array.isArray(data?.notebooks) ? data.notebooks : [];
        let savedId = "";
        const storage = (window as unknown as {siyuan?: {storage?: Record<string, unknown>}}).siyuan?.storage;
        const stored = storage?.["local-dailynoteid"];
        if (typeof stored === "string") {
            savedId = stored.trim();
        }
        if (!savedId) {
            try {
                const local = await fetchSyncPost("/api/storage/getLocalStorage", {}) as KernelResponse;
                const localMap = local.code === 0 && local.data && typeof local.data === "object"
                    ? local.data as Record<string, unknown>
                    : {};
                if (typeof localMap["local-dailynoteid"] === "string") {
                    savedId = String(localMap["local-dailynoteid"]).trim();
                }
            } catch {
                // 旧内核可能没有该接口，继续按日记笔记本名称查找
            }
        }
        const saved = savedId ? notebooks.find((item) => String(item.id) === savedId && !item.closed) : undefined;
        if (saved?.id) {
            return String(saved.id);
        }
        const named = notebooks.find((item) => !item.closed && /日记|daily/i.test(String(item.name ?? "")));
        if (named?.id) {
            return String(named.id);
        }
        throw {msg: this.t("quickAddNoDailyNotebook", "找不到日记笔记本，请先在思源设置 → 日记 中指定日记笔记本")};
    }

    private async ensureDailyNote(): Promise<{id: string; title: string}> {
        const notebook = await this.resolveDailyNotebook();
        const created = await fetchSyncPost("/api/filetree/createDailyNote", {
            notebook,
            app: this.name,
        }) as KernelResponse;
        if (created.code !== 0) {
            throw {msg: created.msg || this.t("quickAddDailyNoteFailed", "打开或创建今日日记失败")};
        }
        const raw = created.data as unknown;
        let id = "";
        if (typeof raw === "string") {
            id = raw.trim();
        } else if (raw && typeof raw === "object") {
            const record = raw as Record<string, unknown>;
            id = String(record.id ?? "").trim();
        }
        if (!id) {
            throw {msg: this.t("quickAddDailyNoteFailed", "打开或创建今日日记失败")};
        }
        let title = "";
        const info = await fetchSyncPost("/api/query/sql", {
            stmt: `SELECT content FROM blocks WHERE id = '${id.replace(/'/g, "''")}' AND type = 'd' LIMIT 1`,
            mode: "readonly",
        }) as KernelResponse;
        if (info.code === 0 && Array.isArray(info.data) && info.data.length > 0) {
            const row = info.data[0] as Record<string, unknown>;
            title = String(row.content ?? "").trim();
        }
        return {id, title: title || todayISO()};
    }

    private async quickAdd(input: QuickAddInput): Promise<{docId: string; docTitle: string; storage?: RowStorage}> {
        const payload = normalizeQuickAddInput(input);
        if (!payload) {
            throw {msg: this.t("quickAddTitleRequired", "请输入任务或习惯标题")};
        }
        const today = todayISO();
        const init: Partial<ThData> = {};
        if (payload.tags?.length) {
            init.tags = payload.tags;
        }
        if (payload.kind === "task") {
            if (payload.due) {
                init.due = payload.due;
            }
            if (payload.start) {
                init.start = payload.start;
            }
            if (payload.dependsOn?.length) {
                init.dependsOn = payload.dependsOn;
            }
            if (payload.remindTime) {
                init.remindTime = payload.remindTime;
            }
            if (payload.projectId) {
                init.projectId = payload.projectId;
            }
            if (payload.priority) {
                init.priority = payload.priority;
            }
            if (payload.estimate) {
                init.estimate = payload.estimate;
            }
            if (payload.subtasks?.length) {
                init.subtasks = payload.subtasks;
            }
            init.repeat = payload.repeat ?? null;
        } else {
            init.repeat = payload.repeat ?? {freq: "daily", interval: 1};
            if (payload.quantity) {
                init.quantity = payload.quantity;
            }
        }
        const data = createData(payload.kind, payload.title, today, init);

        // v0.25：不写入文档，仅保存在插件私有数据 tasks.json
        if (payload.writeToDocument === false) {
            const file = await this.loadStandaloneTaskFile();
            const now = new Date().toISOString();
            const record = {id: makeStandaloneId(), data, createdAt: now, updated: now};
            await this.saveStandaloneTaskFile(upsertStandaloneTask(file, record));
            this.reminderSnapshot = null;
            this.scheduleIcsRefresh(1200);
            return {docId: "", docTitle: this.t("standaloneTaskSource", "本地任务"), storage: "standalone"};
        }

        let docId = "";
        let docTitle = "";
        let resolvedMode: QuickAddDocMode;
        const targetMode: QuickAddDocMode = payload.targetMode
            ?? (payload.docId ? "doc" : this.settings.quickAddDocMode);
        if (targetMode === "daily") {
            const daily = await this.ensureDailyNote();
            docId = daily.id;
            docTitle = daily.title;
            resolvedMode = "daily";
        } else if (targetMode === "doc") {
            docId = payload.docId?.trim() || this.settings.quickAddDocId?.trim() || "";
            if (!docId) {
                throw {msg: this.t("quickAddDocRequired", "请选择要添加到的文档")};
            }
            const info = await fetchSyncPost("/api/query/sql", {
                stmt: `SELECT content FROM blocks WHERE id = '${docId.replace(/'/g, "''")}' AND type = 'd' LIMIT 1`,
                mode: "readonly",
            }) as KernelResponse;
            const row = info.code === 0 && Array.isArray(info.data) && info.data.length > 0
                ? info.data[0] as Record<string, unknown>
                : undefined;
            if (!row) {
                throw {msg: this.t("quickAddDocMissing", "目标文档不存在或已删除，请重新选择")};
            }
            docTitle = String(row.content ?? "");
            resolvedMode = "doc";
        } else {
            const inbox = await this.ensureInboxDoc();
            docId = inbox.id;
            docTitle = inbox.title;
            resolvedMode = "inbox";
        }
        const markdown = buildBlockMarkdown(this.name, payload.kind, data);
        const response = await fetchSyncPost("/api/block/appendBlock", {
            dataType: "markdown",
            data: markdown,
            parentID: docId,
        }) as KernelResponse;
        if (response.code !== 0) {
            throw {msg: response.msg || this.t("quickAddFailed", "快速新增失败")};
        }
        const settingsPatch: Partial<PluginSettings> = {};
        if (this.settings.quickAddDocMode !== resolvedMode) {
            settingsPatch.quickAddDocMode = resolvedMode;
        }
        if ((resolvedMode === "doc" || resolvedMode === "inbox") && this.settings.quickAddDocId !== docId) {
            settingsPatch.quickAddDocId = docId;
        }
        if (Object.keys(settingsPatch).length > 0) {
            await this.updateSettings(settingsPatch);
        }
        this.reminderSnapshot = null;
        return {docId, docTitle: docTitle || this.t("inboxDocTitle", "任务与习惯收件箱"), storage: "doc"};
    }

    private async aiChat(messages: AiMessage[]): Promise<string> {
        const ai = this.settings.ai;
        if (!ai.apiKey) {
            throw {msg: this.t("aiNoKey", "请先在 AI 标签页配置 API Key")};
        }
        const url = resolveChatUrl(ai.url);
        if (!/^https?:\/\//i.test(url)) {
            throw {msg: this.t("aiBadUrl", "AI 地址需要以 http:// 或 https:// 开头")};
        }
        const payload = {
            model: ai.model || "gpt-4o-mini",
            messages,
            temperature: 0.3,
            stream: false,
        };
        let status = 0;
        let body = "";
        let proxyMessage = "";
        try {
            const proxy = await fetchSyncPost("/api/network/forwardProxy", {
                url,
                method: "POST",
                timeout: 60_000,
                contentType: "application/json",
                headers: [{Authorization: `Bearer ${ai.apiKey}`}],
                payload: payload as never,
                payloadEncoding: "text",
                responseEncoding: "text",
            }) as KernelResponse;
            if (proxy.code === 0 && proxy.data && typeof proxy.data === "object") {
                const data = proxy.data as {body?: unknown; status?: unknown};
                status = Number(data.status ?? 0);
                body = typeof data.body === "string" ? data.body : JSON.stringify(data.body ?? "");
            } else {
                proxyMessage = proxy.msg || "forwardProxy failed";
            }
        } catch (error) {
            proxyMessage = (error as {msg?: string})?.msg || String(error);
        }
        if (!body) {
            // 代理不可用时退回浏览器直连（部分兼容接口允许跨域）
            try {
                const response = await fetch(url, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: `Bearer ${ai.apiKey}`,
                    },
                    body: JSON.stringify(payload),
                });
                status = response.status;
                body = await response.text();
            } catch (error) {
                throw {msg: `${this.t("aiFailed", "AI 调用失败")}：${proxyMessage || (error as Error).message || error}`};
            }
        }
        if (status >= 400 || !body) {
            throw {msg: `${this.t("aiHttpError", "AI 接口返回错误")}（${status || "?"}）：${body.slice(0, 220)}`};
        }
        let json: Record<string, unknown>;
        try {
            json = JSON.parse(body) as Record<string, unknown>;
        } catch {
            throw {msg: `${this.t("aiBadResponse", "AI 返回格式无法解析")}：${body.slice(0, 160)}`};
        }
        const choices = Array.isArray(json.choices) ? json.choices as Record<string, unknown>[] : [];
        const message = (choices[0]?.message ?? {}) as Record<string, unknown>;
        const content = typeof message.content === "string"
            ? message.content
            : typeof choices[0]?.text === "string"
                ? choices[0].text as string
                : typeof json.output_text === "string"
                    ? json.output_text
                    : "";
        if (!content.trim()) {
            throw {msg: this.t("aiEmpty", "AI 没有返回内容")};
        }
        return content.trim();
    }

    /** 当前环境的系统通知权限状态。 */
    private desktopPermission(): DesktopPermission {
        try {
            if (typeof Notification === "undefined") {
                return "unsupported";
            }
            const permission = Notification.permission;
            return permission === "granted" || permission === "denied" || permission === "default"
                ? permission
                : "unsupported";
        } catch {
            return "unsupported";
        }
    }

    /** 仅在 default 状态发起权限请求；Electron 下通常已默认授予。 */
    private async requestDesktopPermission(): Promise<DesktopPermission> {
        const current = this.desktopPermission();
        if (current !== "default") {
            return current;
        }
        try {
            const asked = Notification.requestPermission();
            const result = typeof asked === "string" ? asked : await asked;
            if (result === "granted" || result === "denied") {
                return result;
            }
        } catch (error) {
            console.warn("[task-habit-block] request notification permission failed", error);
        }
        return this.desktopPermission();
    }

    /** 发送一条操作系统桌面通知；不可用或无权限时返回 false，由调用方退回思源内提示。 */
    private showDesktopNotification(title: string, body: string, tag: string): boolean {
        if (this.desktopPermission() !== "granted") {
            return false;
        }
        try {
            const notification = new Notification(title, {body, tag});
            notification.onclick = () => {
                try {
                    window.focus();
                } catch {
                    // 部分环境不允许脚本聚焦窗口，忽略，仍打开面板
                }
                this.openDashboard();
                try {
                    notification.close();
                } catch {
                    // 忽略关闭异常
                }
            };
            return true;
        } catch (error) {
            console.warn("[task-habit-block] desktop notification failed", error);
            return false;
        }
    }

    private reminderBody(counts: ReminderCounts): string {
        const t = (key: string, fallback: string) => this.t(key, fallback);
        if (counts.upcoming > 0) {
            return fmt(
                t(
                    "reminderMessageLead",
                    "今天有 {tasks} 项任务到期或逾期，未来 {days} 天内还有 {upcoming} 项到期，{habits} 个习惯还没打卡。",
                ),
                {
                    tasks: counts.tasks,
                    days: this.settings.reminderLeadDays,
                    upcoming: counts.upcoming,
                    habits: counts.habits,
                },
            );
        }
        return fmt(
            t("reminderMessage", "今天有 {tasks} 项任务到期或逾期，{habits} 个习惯还没打卡。"),
            {tasks: counts.tasks, habits: counts.habits},
        );
    }

    /** 设置浮层里的「发送测试通知」：优先系统通知，失败时退回思源内提示。 */
    private async testDesktopNotification(): Promise<void> {
        const t = (key: string, fallback: string) => this.t(key, fallback);
        const permission = await this.requestDesktopPermission();
        const body = t("reminderTestBody", "这是一条测试通知：桌面提醒已连接系统通知。");
        if (
            permission === "granted"
            && this.showDesktopNotification(t("desktopNotifyTitle", "任务与习惯提醒"), body, "task-habit-block-test")
        ) {
            showMessage(t("reminderTestSent", "已发送测试通知，请查看系统通知"), 3200, "info");
        } else {
            showMessage(t("reminderTestFallback", "系统通知不可用或未授权，已改用思源内提示。"), 4200, "info");
        }
    }

    /** 每天到点提醒到期 / 逾期 / 提前 N 天任务与未打卡习惯；单任务按 remindTime 单独到点提醒。 */
    private async checkReminder(): Promise<void> {
        if (!this.reminderEnabled || this.reminding || window.siyuan?.config?.readonly) {
            return;
        }
        const now = new Date();
        const time = nowHHMM(now);
        if (
            this.settings.quietHoursEnabled
            && isQuietHours(time, this.settings.quietHoursStart, this.settings.quietHoursEnd)
        ) {
            return;
        }
        const today = todayISO(now);
        const nowMs = now.getTime();
        this.reminding = true;
        try {
            const snapshot = await this.loadReminderSnapshot(today);
            let state = this.readReminderRuntimeState(nowMs);
            let changed = false;
            const dailyKey = dailyReminderKey(today);
            const dailyReady = time >= this.settings.reminderTime
                && isReminderReady(state, dailyKey, nowMs)
                && hasReminderContent(snapshot.counts);
            const dueTasks = snapshot.tasks.filter((item) =>
                item.remindTime <= time && isReminderReady(state, item.key, nowMs));

            if (dailyReady) {
                state = markReminderDelivered(state, dailyKey, nowMs);
                changed = true;
                const body = this.reminderBody(snapshot.counts);
                const title = this.t("desktopNotifyTitle", "任务与习惯提醒");
                this.pushReminderNotice({key: dailyKey, kind: "daily", title, body});
                this.showDesktopNotification(title, body, "task-habit-block-daily");
            }

            for (const task of dueTasks) {
                state = markReminderDelivered(state, task.key, nowMs);
                changed = true;
                const title = this.t("reminderTaskTitle", "任务提醒");
                const body = fmt(
                    this.t("reminderTaskBody", "{title} 今天 {time} 截止，记得处理。"),
                    {title: task.title || this.t("unnamedTask", "未命名任务"), time: task.remindTime},
                );
                this.pushReminderNotice({key: task.key, kind: "task", title, body});
                this.showDesktopNotification(title, body, `task-habit-block-task-${task.id}-${task.due}`);
            }

            if (changed) {
                this.writeReminderRuntimeState(state, nowMs);
            }
        } catch (error) {
            console.warn("[task-habit-block] reminder failed", error);
        } finally {
            this.reminding = false;
        }
    }

    private async loadReminderSnapshot(today: string): Promise<ReminderSnapshot> {
        const now = Date.now();
        const lead = this.settings.reminderLeadDays;
        const cached = this.reminderSnapshot;
        if (cached && cached.date === today && cached.leadDays === lead && now - cached.loadedAt < REMINDER_SNAPSHOT_TTL_MS) {
            return cached;
        }
        const {rows} = await this.fetchRows();
        const snapshot = {
            date: today,
            loadedAt: now,
            leadDays: lead,
            tasks: collectTaskReminders(rows, today),
            counts: collectReminderCounts(rows, today, lead),
        };
        this.reminderSnapshot = snapshot;
        return snapshot;
    }

    private readReminderRuntimeState(nowMs: number): ReminderRuntimeState {
        try {
            const raw = window.localStorage.getItem(REMINDER_RUNTIME_STORAGE);
            const parsed = raw ? JSON.parse(raw) : null;
            const state = pruneReminderRuntimeState(normalizeReminderRuntimeState(parsed), nowMs);
            const today = todayISO(new Date(nowMs));
            const dailyKey = dailyReminderKey(today);
            if (typeof state.delivered[dailyKey] !== "number" && window.localStorage.getItem(LEGACY_REMINDER_LOCAL_PREFIX + today)) {
                state.delivered[dailyKey] = nowMs;
            }
            return state;
        } catch {
            return emptyReminderRuntimeState();
        }
    }

    private writeReminderRuntimeState(state: ReminderRuntimeState, nowMs: number): ReminderRuntimeState {
        const pruned = pruneReminderRuntimeState(state, nowMs);
        try {
            window.localStorage.setItem(REMINDER_RUNTIME_STORAGE, JSON.stringify(pruned));
        } catch {
            // localStorage 不可用时只在本次会话生效
        }
        return pruned;
    }

    private pushReminderNotice(notice: ReminderNotice): void {
        this.activeReminders = [
            ...this.activeReminders.filter((item) => item.key !== notice.key),
            notice,
        ].slice(-4);
        this.renderReminderCenter();
    }

    private renderReminderCenter(): void {
        try {
            if (this.reminderCenterInstance) {
                void unmount(this.reminderCenterInstance);
                this.reminderCenterInstance = null;
            }
            if (this.activeReminders.length === 0) {
                return;
            }
            this.reminderCenterInstance = mount(ReminderCenter, {
                target: document.body,
                props: {
                    items: [...this.activeReminders],
                    t: (key: string, fallback: string) => this.t(key, fallback),
                    onSnooze: (key: string, minutes: number) => this.snoozeActiveReminder(key, minutes),
                    onDismiss: (key: string) => this.dismissActiveReminder(key),
                    onOpen: (key: string) => this.openReminderNotice(key),
                },
            });
        } catch (error) {
            console.warn("[task-habit-block] render reminder center failed", error);
        }
    }

    private dismissActiveReminder(key: string): void {
        this.activeReminders = this.activeReminders.filter((item) => item.key !== key);
        this.renderReminderCenter();
    }

    private snoozeActiveReminder(key: string, minutes: number): void {
        const nowMs = Date.now();
        const next = snoozeReminderState(this.readReminderRuntimeState(nowMs), key, minutes, nowMs);
        this.writeReminderRuntimeState(next, nowMs);
        this.activeReminders = this.activeReminders.filter((item) => item.key !== key);
        this.renderReminderCenter();
        const message = minutes >= 60
            ? this.t("reminderSnoozedHour", "已稍后提醒 1 小时")
            : fmt(this.t("reminderSnoozed", "已稍后提醒 {n} 分钟"), {n: minutes});
        showMessage(message, 2600, "info");
    }

    private openReminderNotice(key: string): void {
        this.activeReminders = this.activeReminders.filter((item) => item.key !== key);
        this.renderReminderCenter();
        this.openDashboard();
    }

    private teardownReminderCenter(): void {
        if (this.reminderCenterInstance) {
            void unmount(this.reminderCenterInstance);
            this.reminderCenterInstance = null;
        }
        this.activeReminders = [];
    }

    /* -------------------------- 飞书任务 / 日程同步 -------------------------- */

    /** 走思源内核 forwardProxy 调飞书开放接口，避免渲染进程跨域与系统代理差异。 */
    private async feishuTransport(
        method: string,
        url: string,
        headers: Record<string, string>,
        body?: string,
    ): Promise<FeishuHttpResult> {
        const response = await fetchSyncPost("/api/network/forwardProxy", {
            url,
            method,
            timeout: 20_000,
            contentType: "application/json",
            headers: Object.entries(headers).map(([key, value]) => ({[key]: value})) as never,
            ...(body !== undefined ? {payload: body as never, payloadEncoding: "json"} : {}),
            responseEncoding: "text",
        }) as KernelResponse;
        if (response.code !== 0) {
            throw {msg: `请求飞书失败：${response.msg || "forwardProxy failed"}`};
        }
        const data = (response.data && typeof response.data === "object" ? response.data : {}) as {status?: unknown; body?: unknown};
        const status = Number(data.status ?? 0);
        let text = "";
        if (typeof data.body === "string") {
            text = data.body;
        } else if (data.body !== undefined) {
            try {
                text = JSON.stringify(data.body);
            } catch {
                text = String(data.body);
            }
        }
        return {status, body: text};
    }

    private async feishuApi(
        method: string,
        path: string,
        body: string | undefined,
        accessToken: string,
    ): Promise<Record<string, unknown>> {
        const url = `https://open.feishu.cn${path}`;
        const result = await this.feishuTransport(method, url, {
            "Authorization": `Bearer ${accessToken}`,
            "Content-Type": "application/json; charset=utf-8",
        }, body);
        const error = feishuResponseError(result);
        if (error) {
            throw {
                msg: error.msg,
                ...(error.code !== undefined ? {code: error.code} : {}),
                ...(error.authRequired ? {authRequired: true} : {}),
            };
        }
        return feishuJsonData(result);
    }

    private async saveFeishuState(state: FeishuSyncState = this.feishuState): Promise<void> {
        this.feishuState = state;
        try {
            await this.saveData(FEISHU_SYNC_STORAGE, state);
        } catch (error) {
            console.warn("[task-habit-block] save feishu sync state failed", error);
        }
    }

    private async persistFeishuSettings(next: PluginSettings["feishu"]): Promise<void> {
        this.settings = normalizeSettings({...this.settings, feishu: next});
        await this.saveData(SETTINGS_STORAGE, this.settings);
    }

    private async ensureFeishuAccessToken(): Promise<string> {
        const feishu = this.settings.feishu;
        if (!feishu.appId || !feishu.appSecret) {
            throw {msg: "请先填写飞书 App ID 与 App Secret", authRequired: true};
        }
        // 应用身份 tenant_access_token：不依赖用户 OAuth，豆包账号 / 个人版也可用。
        const key = `${feishu.appId}:${feishu.appSecret.slice(-6)}`;
        if (this.feishuTenantToken && this.feishuTenantTokenKey === key && this.feishuTenantTokenExpiresAt > Date.now() + 60_000) {
            return this.feishuTenantToken;
        }
        const req = feishuTenantTokenRequest(feishu);
        const result = await this.feishuTransport("POST", req.url, {"Content-Type": "application/json; charset=utf-8"}, req.body);
        try {
            const token = parseFeishuTenantTokenResponse(result);
            this.feishuTenantToken = token.token;
            this.feishuTenantTokenExpiresAt = token.expiresAt;
            this.feishuTenantTokenKey = key;
            return token.token;
        } catch (error) {
            const err = error as {msg?: string; authRequired?: boolean};
            throw {...(error && typeof error === "object" ? error as Record<string, unknown> : {}), msg: err.msg || "获取飞书应用令牌失败", authRequired: true};
        }
    }

    /** 应用身份查询可用范围内的用户，取第一个作为提醒接收人；结果缓存到设置里。 */
    private async ensureFeishuOpenId(accessToken: string): Promise<string> {
        const feishu = this.settings.feishu;
        if (isValidFeishuOpenId(feishu.openId)) {
            return feishu.openId;
        }
        const data = await this.feishuApi(
            "GET",
            "/open-apis/contact/v3/users/find_by_department?department_id=0&page_size=50&user_id_type=open_id",
            undefined,
            accessToken,
        );
        const items = Array.isArray(data.items) ? data.items as Array<{open_id?: unknown}> : [];
        const openId = items.map((item) => (typeof item.open_id === "string" ? item.open_id.trim() : "")).find((id) => isValidFeishuOpenId(id)) ?? "";
        if (!openId) {
            throw {msg: "未找到飞书用户：请确认应用的可用范围包含你自己，并开通通讯录基础权限"};
        }
        await this.persistFeishuSettings({...this.settings.feishu, openId});
        return openId;
    }

    /** 设置弹窗第一步：保存 App ID/Secret/回调地址并返回授权链接。 */
    private async beginFeishuAuth(input: {appId: string; appSecret: string; redirectUri: string}): Promise<string> {
        const appId = input.appId.trim();
        const appSecret = input.appSecret.trim();
        const redirectUri = input.redirectUri.trim() || this.settings.feishu.redirectUri;
        if (!isValidFeishuAppId(appId)) {
            throw {msg: "App ID 格式不正确，应以 cli_ 开头"};
        }
        if (!appSecret) {
            throw {msg: "请填写飞书应用 App Secret"};
        }
        await this.persistFeishuSettings({
            ...this.settings.feishu,
            appId,
            appSecret,
            redirectUri,
        });
        return feishuAuthorizeUrl(appId, redirectUri);
    }

    /** 设置弹窗第二步：用授权码换 token，随后立即做一次同步。 */
    private async authorizeFeishu(input: {
        appId: string;
        appSecret: string;
        redirectUri: string;
        code: string;
    }): Promise<void> {
        const appId = input.appId.trim();
        const appSecret = input.appSecret.trim();
        const redirectUri = input.redirectUri.trim() || this.settings.feishu.redirectUri;
        const code = extractFeishuOAuthCode(input.code);
        if (!isValidFeishuAppId(appId)) {
            throw {msg: "App ID 格式不正确，应以 cli_ 开头"};
        }
        if (!appSecret) {
            throw {msg: "请填写飞书应用 App Secret"};
        }
        if (!code) {
            throw {msg: "请粘贴飞书授权回调地址或授权码"};
        }
        const current = this.settings.feishu;
        await this.persistFeishuSettings({...current, appId, appSecret, redirectUri});
        const req = feishuTokenRequest({...this.settings.feishu, appId, appSecret, redirectUri}, code);
        const result = await this.feishuTransport("POST", req.url, {"Content-Type": "application/json; charset=utf-8"}, req.body);
        const tokens = parseFeishuTokenResponse(result);
        await this.persistFeishuSettings({
            ...this.settings.feishu,
            ...tokens,
            authorizedAt: Date.now(),
            redirectUri,
        });
        this.feishuRetryAfter = 0;
        this.feishuLastAttempt = 0;
        if (this.settings.feishu.enabled) {
            await this.syncFeishu();
        }
    }

    private hasFeishuAuth(): boolean {
        const f = this.settings.feishu;
        // 应用身份模式：App ID + App Secret 即可调用 tenant_access_token。
        return Boolean(f.appId && f.appSecret);
    }

    private hasFeishuSyncedItems(): boolean {
        return Object.keys(this.feishuState.tasks).length > 0 || Object.keys(this.feishuState.events).length > 0;
    }

    private feishuStatus(): {
        enabled: boolean;
        authorized: boolean;
        syncing: boolean;
        lastSyncAt: number;
        lastError: string;
        taskCount: number;
        eventCount: number;
    } {
        return {
            enabled: this.settings.feishu.enabled,
            authorized: this.hasFeishuAuth(),
            syncing: this.feishuSyncing,
            lastSyncAt: this.feishuState.lastSyncAt ?? 0,
            lastError: this.feishuState.lastError ?? "",
            taskCount: Object.keys(this.feishuState.tasks).length,
            eventCount: Object.keys(this.feishuState.events).length,
        };
    }

    private async ensureFeishuCalendarId(accessToken: string): Promise<string> {
        if (this.feishuState.calendarId) {
            return this.feishuState.calendarId;
        }
        const data = await this.feishuApi("POST", "/open-apis/calendar/v4/calendars/primary?user_id_type=open_id", "{}", accessToken);
        const calendars = Array.isArray(data.calendars) ? data.calendars : [];
        const first = calendars[0] as {calendar?: {calendar_id?: unknown}} | undefined;
        const calendarId = typeof first?.calendar?.calendar_id === "string" ? first.calendar.calendar_id : "";
        if (!calendarId) {
            throw {msg: "未找到飞书主日历，请确认已授权日历权限并重新授权"};
        }
        this.feishuState.calendarId = calendarId;
        return calendarId;
    }

    private isFeishuNotFound(error: unknown): boolean {
        const err = error as {code?: number; msg?: string} | null;
        if (!err) {
            return false;
        }
        if (err.code === 1470404 || err.code === 190407 || err.code === 191000 || err.code === 190004) {
            return true;
        }
        return /HTTP 404|not found|不存在|已删除/i.test(err.msg ?? "");
    }

    private async createFeishuTask(accessToken: string, plan: FeishuSyncPlan["tasks"][number], openId: string): Promise<string> {
        const clientToken = `thb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
        const data = await this.feishuApi("POST", "/open-apis/task/v2/tasks?user_id_type=open_id", JSON.stringify(feishuTaskCreateBody(plan, clientToken, openId)), accessToken);
        const task = data.task as {guid?: unknown} | undefined;
        const guid = typeof task?.guid === "string" ? task.guid : "";
        if (!guid) {
            throw {msg: "飞书未返回任务 GUID"};
        }
        return guid;
    }

    private async deleteFeishuTask(accessToken: string, guid: string): Promise<void> {
        try {
            await this.feishuApi("DELETE", `/open-apis/task/v2/tasks/${encodeURIComponent(guid)}`, undefined, accessToken);
        } catch (error) {
            if (!this.isFeishuNotFound(error)) {
                throw error;
            }
        }
    }

    private async fetchFeishuTask(accessToken: string, guid: string): Promise<FeishuRemoteTaskSnapshot | null> {
        try {
            const data = await this.feishuApi("GET", `/open-apis/task/v2/tasks/${encodeURIComponent(guid)}?user_id_type=open_id`, undefined, accessToken);
            return parseFeishuRemoteTask(data.task);
        } catch (error) {
            if (this.isFeishuNotFound(error)) {
                return null;
            }
            throw error;
        }
    }

    private async patchFeishuTask(accessToken: string, guid: string, body: unknown): Promise<void> {
        await this.feishuApi("PATCH", `/open-apis/task/v2/tasks/${encodeURIComponent(guid)}?user_id_type=open_id`, JSON.stringify(body), accessToken);
    }

    private async updateFeishuTask(accessToken: string, guid: string, item: FeishuSyncPlan["tasks"][number]): Promise<void> {
        await this.patchFeishuTask(accessToken, guid, feishuTaskUpdateBody(item));
    }

    private async completeFeishuTask(accessToken: string, guid: string, completedAtMs: number): Promise<void> {
        try {
            await this.patchFeishuTask(accessToken, guid, feishuTaskCompleteBody(completedAtMs, true));
        } catch (error) {
            const err = error as {code?: number; msg?: string} | null;
            // 飞书对已完成任务重复设置完成时间会返回该错误码，视为已达成目标
            if (err?.code === 1470400 && /completed task/i.test(err.msg ?? "")) {
                return;
            }
            throw error;
        }
    }

    private async createFeishuEvent(accessToken: string, calendarId: string, plan: FeishuSyncPlan["events"][number], openId: string): Promise<string> {
        const data = await this.feishuApi(
            "POST",
            `/open-apis/calendar/v4/calendars/${encodeURIComponent(calendarId)}/events?user_id_type=open_id`,
            JSON.stringify(feishuEventCreateBody(plan)),
            accessToken,
        );
        const event = data.event as {event_id?: unknown} | undefined;
        const eventId = typeof event?.event_id === "string" ? event.event_id : "";
        if (!eventId) {
            throw {msg: "飞书未返回日程 ID"};
        }
        try {
            await this.feishuApi(
                "POST",
                `/open-apis/calendar/v4/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}/attendees?user_id_type=open_id`,
                JSON.stringify(feishuEventAttendeesBody(openId)),
                accessToken,
            );
        } catch (error) {
            // 参与人添加失败时回滚日程，避免留下用户看不到的孤儿事件
            await this.deleteFeishuEvent(accessToken, calendarId, eventId).catch(() => undefined);
            throw error;
        }
        return eventId;
    }

    private async deleteFeishuEvent(accessToken: string, calendarId: string, eventId: string): Promise<void> {
        try {
            await this.feishuApi(
                "DELETE",
                `/open-apis/calendar/v4/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
                undefined,
                accessToken,
            );
        } catch (error) {
            if (!this.isFeishuNotFound(error)) {
                throw error;
            }
        }
    }

    /**
     * 双向同步第一阶段：读取已映射飞书任务的最新状态。
     * - 飞书端已完成：本地标记完成并移除映射（飞书端已完成任务保留）
     * - 飞书端改了标题/截止时间且本地未改：拉回本地
     * - 飞书端被删除：移除映射，本地保留（仍在待办的后续会重建远端任务）
     * 返回可能已根据拉回结果重建的同步计划。
     */
    private async pullFeishuTaskChanges(
        accessToken: string,
        plan: FeishuSyncPlan,
        rows: DashboardRow[],
    ): Promise<FeishuSyncPlan> {
        const state = this.feishuState;
        const rowById = new Map(rows.map((row) => [row.id, row]));
        const planByKey = new Map(plan.tasks.map((item) => [item.key, item]));
        const today = todayISO();
        let localTouched = false;
        const pulledKeys = new Set<string>();

        for (const [key, existing] of Object.entries({...state.tasks})) {
            if (!key.startsWith("task:")) {
                continue;
            }
            const row = rowById.get(key.slice("task:".length));
            const remote = await this.fetchFeishuTask(accessToken, existing.guid);
            if (!remote) {
                delete state.tasks[key];
                continue;
            }
            if (remote.completedAt > 0) {
                if (row && row.data.kind === "task") {
                    const next = applyFeishuRemoteCompletion(row.data, today, remote.completedAt);
                    if (next !== row.data) {
                        await this.writeEntity(row, next);
                        localTouched = true;
                    }
                }
                delete state.tasks[key];
                // 本地可能刚被标记完成，必须重算计划，避免同一轮又把旧计划里的任务重建到飞书
                pulledKeys.add(key);
                continue;
            }
            const planItem = planByKey.get(key);
            const localChanged = !planItem || existing.signature !== planItem.signature;
            const remoteChanged = existing.remote
                ? feishuRemoteTasksDiffer(existing.remote, remote)
                : Boolean(planItem && (remote.summary !== planItem.summary || Math.abs(remote.dueMs - planItem.dueMs) > 60_000));
            if (!localChanged && remoteChanged && row && row.data.kind === "task") {
                const result = applyFeishuRemoteTaskToLocal(row.data, remote, today);
                if (result.changed) {
                    await this.writeEntity(row, result.data);
                    localTouched = true;
                    pulledKeys.add(key);
                }
                // 飞书端清空了截止时间：本地已随之清空，不再保留映射
                if (remote.dueMs <= 0) {
                    delete state.tasks[key];
                    continue;
                }
            }
            existing.remote = remote;
        }

        if (localTouched) {
            this.refreshAllViews();
        }
        if (pulledKeys.size === 0) {
            return plan;
        }
        // 拉回后的本地内容作为新基线：重算计划并更新签名，避免同一轮再把旧内容推回飞书
        const {rows: freshRows} = await this.fetchRows();
        const freshPlan = buildFeishuSyncPlan(freshRows, this.settings.feishu, today, this.settings.projects);
        for (const item of freshPlan.tasks) {
            const existing = state.tasks[item.key];
            if (existing && pulledKeys.has(item.key)) {
                existing.signature = item.signature;
            }
        }
        return freshPlan;
    }

    /** 对齐飞书任务/日程：只增删改有差异的条目，未变化的不重复创建。 */
    private async syncFeishuContent(
        accessToken: string,
        plan: FeishuSyncPlan,
        openId = this.settings.feishu.openId,
        rows: DashboardRow[] = [],
        twoWaySync = false,
    ): Promise<void> {
        const state = this.feishuState;
        const desiredTaskKeys = new Set(plan.tasks.map((item) => item.key));
        const desiredEventKeys = new Set(plan.events.map((item) => item.key));
        const rowById = new Map(rows.map((row) => [row.id, row]));
        const nowMs = Date.now();

        for (const [key, existing] of Object.entries({...state.tasks})) {
            if (desiredTaskKeys.has(key)) {
                continue;
            }
            const row = rowById.get(key.slice("task:".length));
            if (twoWaySync && row && row.data.kind === "task" && !row.data.repeat && taskStatus(row.data) === "done") {
                // 本地完成一次性任务：把飞书任务标记完成并保留在飞书，而不是删除
                await this.completeFeishuTask(accessToken, existing.guid, feishuLocalDoneTimestamp(row.data.doneAt, nowMs));
            } else {
                await this.deleteFeishuTask(accessToken, existing.guid);
            }
            delete state.tasks[key];
        }
        for (const [key, existing] of Object.entries({...state.events})) {
            if (!desiredEventKeys.has(key)) {
                await this.deleteFeishuEvent(accessToken, existing.calendarId, existing.eventId);
                delete state.events[key];
            }
        }

        for (const item of plan.tasks) {
            const existing = state.tasks[item.key];
            if (existing && existing.signature === item.signature) {
                continue;
            }
            if (existing) {
                const oldReminder = feishuSignatureReminder(existing.signature);
                const newReminder = item.reminderMinutes && item.reminderMinutes > 0 ? item.reminderMinutes : null;
                if (twoWaySync && oldReminder === newReminder) {
                    // 仅内容变化（标题 / 描述 / 截止时间）：PATCH 保留 GUID 与提醒
                    await this.updateFeishuTask(accessToken, existing.guid, item);
                    existing.signature = item.signature;
                    existing.remote = {
                        summary: item.summary,
                        dueMs: item.dueMs,
                        isAllDay: false,
                        completedAt: 0,
                    };
                    continue;
                }
                await this.deleteFeishuTask(accessToken, existing.guid);
                delete state.tasks[item.key];
            }
            const guid = await this.createFeishuTask(accessToken, item, openId);
            state.tasks[item.key] = {
                guid,
                signature: item.signature,
                remote: {
                    summary: item.summary,
                    dueMs: item.dueMs,
                    isAllDay: false,
                    completedAt: 0,
                },
            };
        }

        if (plan.events.length > 0) {
            const calendarId = await this.ensureFeishuCalendarId(accessToken);
            for (const item of plan.events) {
                const existing = state.events[item.key];
                if (existing && existing.signature === item.signature && existing.calendarId === calendarId) {
                    continue;
                }
                if (existing) {
                    await this.deleteFeishuEvent(accessToken, existing.calendarId, existing.eventId);
                    delete state.events[item.key];
                }
                const eventId = await this.createFeishuEvent(accessToken, calendarId, item, openId);
                state.events[item.key] = {eventId, calendarId, signature: item.signature};
            }
        }
    }

    private markFeishuAttempt(timestamp = Date.now()): void {
        this.feishuLastAttempt = timestamp;
        try {
            window.localStorage.setItem(FEISHU_ATTEMPT_STORAGE, String(timestamp));
        } catch {
            // localStorage 不可用时仅使用内存节流
        }
    }

    private async syncFeishu(): Promise<void> {
        if (this.feishuSyncing) {
            throw {msg: "飞书同步进行中，请稍候"};
        }
        const feishu = this.settings.feishu;
        if (!this.hasFeishuAuth()) {
            throw {msg: "尚未完成飞书授权，请先完成授权", authRequired: true};
        }
        const stateSnapshot = () => JSON.stringify({
            tasks: this.feishuState.tasks,
            events: this.feishuState.events,
            calendarId: this.feishuState.calendarId ?? "",
            lastError: this.feishuState.lastError ?? "",
        });
        const beforeSync = stateSnapshot();
        this.feishuSyncing = true;
        this.markFeishuAttempt();
        try {
            const accessToken = await this.ensureFeishuAccessToken();
            if (!feishu.enabled) {
                await this.syncFeishuContent(accessToken, {tasks: [], events: []});
            } else {
                const {rows} = await this.fetchRows();
                let plan = buildFeishuSyncPlan(rows, feishu, todayISO(), this.settings.projects);
                const twoWaySync = feishu.twoWaySync !== false;
                if (twoWaySync && Object.keys(this.feishuState.tasks).length > 0) {
                    plan = await this.pullFeishuTaskChanges(accessToken, plan, rows);
                }
                const openId = plan.tasks.length > 0 || plan.events.length > 0 ? await this.ensureFeishuOpenId(accessToken) : feishu.openId;
                await this.syncFeishuContent(accessToken, plan, openId, rows, twoWaySync);
            }
            this.feishuState.lastSyncAt = Date.now();
            delete this.feishuState.lastError;
            // 仅当同步内容或错误状态真的变化时才写文件：saveData 会让思源重载插件，
            // 若每次都写 lastSyncAt 会形成「保存 → 重载 → 立即同步 → 保存」死循环。
            if (stateSnapshot() !== beforeSync) {
                await this.saveFeishuState();
            }
            this.feishuRetryAfter = 0;
        } catch (error) {
            const err = error as {msg?: string};
            this.feishuState.lastError = err.msg || "飞书同步失败";
            if (stateSnapshot() !== beforeSync) {
                await this.saveFeishuState();
            }
            this.feishuRetryAfter = Date.now() + FEISHU_RETRY_DELAY_MS;
            throw error;
        } finally {
            this.feishuSyncing = false;
        }
    }

    private checkFeishuSync(): void {
        if (window.siyuan?.config?.readonly) {
            return;
        }
        const feishu = this.settings.feishu;
        if (!feishu.enabled && !this.hasFeishuSyncedItems()) {
            return;
        }
        if (!this.hasFeishuAuth()) {
            return;
        }
        if (this.feishuSyncing || Date.now() < this.feishuRetryAfter) {
            return;
        }
        if (Date.now() - this.feishuLastAttempt < FEISHU_SYNC_INTERVAL_MS) {
            return;
        }
        this.markFeishuAttempt();
        void this.syncFeishu().catch((error) => {
            const err = error as {msg?: string};
            console.warn("[task-habit-block] feishu sync failed", error);
            const previousError = this.feishuState.lastError;
            this.feishuState.lastError = err.msg || "飞书同步失败";
            if (previousError !== this.feishuState.lastError) {
                void this.saveFeishuState();
            }
        });
    }

    /** 设置弹窗「立即同步」：手动触发一次同步并返回状态。 */
    private async syncFeishuNow(): Promise<void> {
        if (!this.settings.feishu.enabled) {
            throw {msg: "请先启用飞书提醒"};
        }
        this.feishuRetryAfter = 0;
        await this.syncFeishu();
    }

    private async disableFeishuAfterClear(): Promise<void> {
        if (this.settings.feishu.enabled) {
            await this.persistFeishuSettings({...this.settings.feishu, enabled: false});
        }
    }

    /** 清理成功后重置本地状态，并关闭自动同步，避免下次定时同步又把提醒建回来。 */
    private async resetFeishuLocalState(): Promise<void> {
        this.feishuState = {tasks: {}, events: {}, lastSyncAt: Date.now()};
        this.feishuTenantToken = "";
        this.feishuTenantTokenExpiresAt = 0;
        this.feishuTenantTokenKey = "";
        await this.saveFeishuState();
        await this.disableFeishuAfterClear();
    }

    /** 清理本插件在飞书创建过的任务与日程；平台拒绝访问时退回清理本地记录。 */
    private async clearFeishuSynced(): Promise<{remoteCleared: boolean; warning?: string}> {
        if (this.feishuSyncing) {
            throw {msg: "飞书同步进行中，请稍候"};
        }
        const remoteCount = Object.keys(this.feishuState.tasks).length + Object.keys(this.feishuState.events).length;
        if (remoteCount === 0) {
            await this.resetFeishuLocalState();
            return {remoteCleared: true};
        }
        this.feishuSyncing = true;
        try {
            if (!this.hasFeishuAuth()) {
                throw {msg: "尚未配置飞书应用凭证", authRequired: true};
            }
            const accessToken = await this.ensureFeishuAccessToken();
            await this.syncFeishuContent(accessToken, {tasks: [], events: []});
            await this.resetFeishuLocalState();
            this.feishuRetryAfter = 0;
            return {remoteCleared: true};
        } catch (error) {
            if (shouldClearFeishuLocally(error)) {
                const remaining = Object.keys(this.feishuState.tasks).length + Object.keys(this.feishuState.events).length;
                const warning = fmt(
                    this.t("feishuClearLocalOnly", "飞书拒绝访问（平台策略或授权失效），未能删除飞书里的 {n} 个条目；已清除本地同步记录并关闭飞书提醒，可在飞书 App 中手动删除残留条目。"),
                    {n: remaining || remoteCount},
                );
                await this.resetFeishuLocalState();
                this.feishuRetryAfter = 0;
                return {remoteCleared: false, warning};
            }
            const err = error as {msg?: string};
            this.feishuState.lastError = err.msg || "清理飞书提醒失败";
            await this.saveFeishuState();
            throw error;
        } finally {
            this.feishuSyncing = false;
        }
    }
}
