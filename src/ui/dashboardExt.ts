import type {ISODate} from "../core/date";
import {addDays, diffDays, startOfWeek, weekdayISO} from "../core/date";
import {
    isChecked,
    isHabitPaused,
    isSkippedOn,
    isTaskPending,
    isTaskFinished,
    taskStatus,
    isTaskCancelled,
} from "../core/actions";
import {isQuantityHabit, type ThData, type ThRepeat, type ThSubtask} from "../core/model";
import {
    anchorOf,
    currentStreak,
} from "../core/stats";
import {isScheduledOn} from "../core/recurrence";
import {
    habitTrendSummary,
    taskCompletionSeries,
    taskWorkload,
    type TriageSuggestion,
} from "../core/insights";
import {
    buildReport,
    type ReportConfig,
    type ReportMetric,
    type ReportResult,
} from "../core/report";
import {cloudEndpoint, isCloudCredentialReady, s3ObjectBase} from "../core/cloud";
import type {IcsCloudProvider, IcsStorageProvider} from "../core/cloud";
import type {IcsFeedStatus} from "../core/ics";
import {
    formatPomodoroClock,
    phaseIsBreak,
    pomodoroProgress,
    pomodoroRemaining,
    type PomodoroState,
} from "../core/pomodoro";
import {
    OPEN_ACTIONS,
    OPEN_ACTION_NAMES,
    type OpenAction,
    type OpenApiHealth,
} from "../core/openapi";
import {
    ICS_AUTO_UPLOAD_INTERVAL_OPTIONS,
    type PluginSettings,
} from "../core/settings";
import type {ThProject} from "../core/projects";
import type {DashboardRow} from "./dashboard";
import {
    dueText,
    fmt,
    minutesText,
    percentText,
    priorityText,
    quantityText,
    repeatText,
    shortDate,
    weekdayNames,
    type TFunc,
} from "./labels";
import {renderMarkdown} from "./markdown";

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
    checkButton(row: DashboardRow, title: string, disabled?: boolean): HTMLButtonElement;
    sourceButton(row: DashboardRow): HTMLElement;
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K];
export function el(tag: string, className?: string, text?: string): HTMLElement;
export function el(tag: string, className = "", text = ""): HTMLElement {
    const node = document.createElement(tag);
    if (className) {
        node.className = className;
    }
    if (text) {
        node.textContent = text;
    }
    return node;
}

export const badge = (extra: string, text: string, title = ""): HTMLSpanElement => {
    const node = document.createElement("span");
    node.className = `thb-badge${extra ? ` ${extra}` : ""}`;
    node.textContent = text;
    if (title) {
        node.title = title;
    }
    return node;
};

const priorityBadge = (data: ThData, t: TFunc): HTMLElement | null => {
    if (data.kind !== "task" || !data.priority) {
        return null;
    }
    return badge(`thb-badge--priority is-p${data.priority}`, priorityText(data.priority, t));
};

/** 「来自项目」父任务徽标：仅在已归入项目的任务上展示，点击可定位到父项目。 */
const projectParentBadge = (
    data: ThData,
    projects: readonly ThProject[] | undefined,
    t: TFunc,
    compact = false,
): HTMLButtonElement | null => {
    if (data.kind !== "task" || !data.projectId || !projects) {
        return null;
    }
    const project = projects.find((item) => item.id === data.projectId);
    if (!project) {
        return null;
    }
    const node = document.createElement("button");
    node.type = "button";
    node.className = `thb-badge thb-badge--project thb-badge--parent is-color-${project.color}${compact ? " is-compact" : ""}`;
    node.textContent = `↳ ${t("fromProject", "来自项目")} · ${project.title}`;
    node.title = fmt(t("projectParentBadgeTitle", "来自项目：{title}（点击查看父项目）"), {title: project.title});
    node.dataset.action = "open-project";
    node.dataset.projectId = project.id;
    return node;
};

const taskCompactBadges = (
    row: DashboardRow,
    t: TFunc,
    today: ISODate,
    compact = true,
    projects?: readonly ThProject[],
): HTMLElement => {
    const data = row.data;
    const meta = el("div", "thb-dash__meta");
    const pending = isTaskPending(data, today);
    const projectBadge = projectParentBadge(data, projects, t, compact);
    if (projectBadge) {
        meta.append(projectBadge);
    }
    if (data.due) {
        const overdue = pending && data.due < today;
        const donePlain = !data.repeat && (taskStatus(data) === "done" || isTaskCancelled(data));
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
    const pri = priorityBadge(data, t);
    if (pri) {
        meta.append(pri);
    }
    if (data.estimate) {
        meta.append(badge("thb-badge--estimate", `⏱ ${minutesText(data.estimate, t)}`));
    }
    if (!compact && data.repeat) {
        meta.append(badge("thb-badge--repeat", `🔁 ${repeatText(data.repeat, t)}`));
    }
    if (compact && data.repeat) {
        meta.append(badge("thb-badge--repeat", `🔁 ${repeatText(data.repeat, t)}`));
    }
    if (data.repeat && isChecked(data, today) && data.due) {
        meta.append(badge("thb-badge--done", `✓ ${fmt(t("nextDue", "下次 {date}"), {date: shortDate(data.due)})}`));
    }
    for (const tag of data.tags ?? []) {
        meta.append(badge("thb-badge--tag", `#${tag}`));
    }
    return meta;
};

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

const sectionHeader = (title: string, count?: number, extra?: HTMLElement): HTMLElement => {
    const head = el("div", "thb-section__head");
    const left = el("div", "thb-section__title");
    left.append(document.createTextNode(title));
    if (count !== undefined) {
        left.append(el("span", "thb-section__count", String(count)));
    }
    head.append(left);
    if (extra) {
        head.append(extra);
    }
    return head;
};

/* ------------------------------------------------------------------ */
/* 今日视图                                                            */
/* ------------------------------------------------------------------ */

const sortFocusCandidates = (rows: DashboardRow[], today: ISODate): DashboardRow[] =>
    [...rows]
        .filter((row) => row.data.kind === "task" && isTaskPending(row.data, today))
        .sort((a, b) => {
            const oa = a.data.due && a.data.due < today ? 1 : 0;
            const ob = b.data.due && b.data.due < today ? 1 : 0;
            if (ob !== oa) {
                return ob - oa;
            }
            const pa = a.data.priority ?? 0;
            const pb = b.data.priority ?? 0;
            if (pb !== pa) {
                return pb - pa;
            }
            const da = a.data.due || "9999-12-31";
            const db = b.data.due || "9999-12-31";
            return da.localeCompare(db);
        });

const buildTodayTaskItem = (host: ExtHost, row: DashboardRow, extraClass = ""): HTMLElement => {
    const {t, today} = host;
    const data = row.data;
    const checked = isChecked(data, today);
    const pending = isTaskPending(data, today);
    const cancelled = isTaskCancelled(data);
    const overdue = pending && Boolean(data.due) && (data.due as string) < today;
    const root = el(
        "div",
        `thb-titem${extraClass ? ` ${extraClass}` : ""}${checked ? " is-done" : ""}${cancelled ? " is-cancelled" : ""}${overdue ? " is-overdue" : ""}`,
    );
    const checkTitle = checked ? t("markUndone", "取消完成") : t("markDone", "标记完成");
    root.append(host.checkButton(row, checkTitle, cancelled && !checked));
    const main = el("div", "thb-titem__main");
    main.dataset.action = "open";
    main.dataset.id = row.id;
    main.title = row.storage === "standalone"
        ? t("standaloneTaskSourceHint", "仅保存在插件数据中，没有写入任何文档")
        : t("openSource", "打开来源文档");
    main.append(el("div", "thb-titem__title", data.title || t("unnamedTask", "未命名任务")));
    const meta = taskCompactBadges(row, t, today, true, host.settings.projects);
    if (meta.childElementCount > 0) {
        main.append(meta);
    }
    root.append(main);
    const actions = el("div", "thb-titem__actions");
    if (pending) {
        const tomorrow = el("button", "thb-mini-btn", `⏰ ${t("postponeDay", "推迟 1 天")}`);
        tomorrow.type = "button";
        tomorrow.dataset.action = "row-postpone-day";
        tomorrow.dataset.id = row.id;
        actions.append(tomorrow);
        if (data.repeat) {
            const skip = el("button", "thb-mini-btn", `⏭ ${t("skipOnce", "跳过本次")}`);
            skip.type = "button";
            skip.dataset.action = "skip";
            skip.dataset.id = row.id;
            actions.append(skip);
        }
    }
    if (actions.childElementCount > 0) {
        root.append(actions);
    }
    return root;
};

const buildTodayHabitItem = (host: ExtHost, row: DashboardRow): HTMLElement => {
    const {t, today} = host;
    const data = row.data;
    const rule = data.repeat ?? {freq: "daily" as const, interval: 1};
    const anchor = anchorOf(data, today);
    const history = new Set(data.history ?? []);
    const ctx = {skips: data.skips ?? [], pauses: data.pauses ?? []};
    const checked = isChecked(data, today);
    const paused = isHabitPaused(data, today);
    const skippedToday = isSkippedOn(data, today);
    const streak = currentStreak(rule, anchor, history, today, ctx);
    const root = el("div", `thb-titem thb-titem--habit${checked ? " is-done" : ""}${paused ? " is-paused" : ""}`);
    const checkTitle = paused ? t("pausedBadge", "已暂停") : checked ? t("uncheckToday", "取消今日打卡") : t("checkToday", "今日打卡");
    root.append(host.checkButton(row, checkTitle, paused && !checked));
    const main = el("div", "thb-titem__main");
    main.dataset.action = "open";
    main.dataset.id = row.id;
    main.title = row.storage === "standalone"
        ? t("standaloneTaskSourceHint", "仅保存在插件数据中，没有写入任何文档")
        : t("openSource", "打开来源文档");
    main.append(el("div", "thb-titem__title", data.title || t("unnamedHabit", "未命名习惯")));
    const meta = el("div", "thb-dash__meta");
    if (streak > 0) {
        meta.append(badge("thb-badge--streak", `🔥 ${streak}`));
    }
    if (isQuantityHabit(data) && data.quantity) {
        const actual = data.values?.[today] ?? 0;
        meta.append(badge(`thb-badge--quantity${checked ? " is-done" : ""}`, `🎯 ${quantityText(data.quantity, actual)}`));
    }
    if (skippedToday && !checked && !paused) {
        meta.append(badge("thb-badge--skipped", `⏭ ${t("skippedBadge", "已跳过")}`));
    }
    meta.append(badge("thb-badge--repeat", `🔁 ${repeatText(rule, t)}`));
    main.append(meta);
    root.append(main);
    if (isQuantityHabit(data) && data.quantity && !paused) {
        const actions = el("div", "thb-titem__actions thb-qty-mini");
        const dec = el("button", "thb-qty__btn", "−");
        dec.type = "button";
        dec.dataset.action = "qty-dec";
        dec.dataset.id = row.id;
        dec.title = t("qtyDecrease", "减少");
        const inc = el("button", "thb-qty__btn", "＋");
        inc.type = "button";
        inc.dataset.action = "qty-inc";
        inc.dataset.id = row.id;
        inc.title = t("qtyIncrease", "增加");
        actions.append(dec, inc);
        root.append(actions);
    }
    return root;
};

export const buildToday = (host: ExtHost): HTMLElement => {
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

    const wrap = el("div", "thb-today");

    // 今日进度
    const hero = el("div", "thb-today__hero");
    const heroMain = el("div", "thb-today__hero-main");
    const heroTitle = el("div", "thb-today__hero-title", t("todayTitle", "今日进度"));
    const heroSub = el(
        "div",
        "thb-today__hero-sub",
        fmt(t("todaySummary", "完成 {done}/{total} 项 · 预计投入 {minutes}"), {
            done: overallDone,
            total: overallTotal,
            minutes: minutesText(workload.todayMinutes, t) || "0",
        }),
    );
    heroMain.append(heroTitle, heroSub);
    const heroStats = el("div", "thb-today__hero-stats");
    heroStats.append(
        badge("thb-badge--due", `☑ ${fmt(t("todayTaskProgress", "任务 {done}/{total}"), {done: tasksDoneToday, total: totalTasks})}`),
        badge("thb-badge--repeat", `🔥 ${fmt(t("todayHabitProgress", "习惯 {done}/{total}"), {done: habitsDone, total: totalHabits})}`),
        badge("thb-badge--estimate", `⏱ ${minutesText(workload.todayMinutes, t) || "0"}`),
    );
    hero.append(heroMain, heroStats);
    const heroBar = el("div", "thb-progress thb-progress--hero");
    const heroFill = el("i");
    heroFill.style.width = `${Math.round(overallRate * 100)}%`;
    heroBar.append(heroFill);
    hero.append(heroBar);
    wrap.append(hero);

    // v0.26 今日专注摘要：统计保留在专注弹窗内，这里只展示轻量摘要与入口
    const pomoState = host.pomodoroState;
    const dailyCount = pomoState.dailyDate === today ? pomoState.dailyCount : 0;
    const dailyMinutes = pomoState.dailyDate === today ? pomoState.dailyMinutes : 0;
    const pomoSettings = settings.pomodoro;
    const focusSummary = el("section", "thb-focus-summary");
    const focusSummaryMain = el("div", "thb-focus-summary__main");
    focusSummaryMain.append(el("div", "thb-focus-summary__title", `🍅 ${t("todayFocusTitle", "今日专注")}`));
    const focusSummaryMeta = el("div", "thb-focus-summary__meta");
    focusSummaryMeta.append(
        el("span", "thb-focus-summary__stat", fmt(t("todayFocusCount", "{n} 个番茄"), {n: dailyCount})),
        el("span", "thb-focus-summary__stat", fmt(t("todayFocusMinutes", "专注 {m}"), {
            m: minutesText(dailyMinutes, t) || t("pomoZeroMinutes", "0 分钟"),
        })),
        el("span", "thb-focus-summary__stat", fmt(t("todayFocusGoal", "目标 {done}/{goal}"), {
            done: Math.min(dailyCount, pomoSettings.dailyGoal),
            goal: pomoSettings.dailyGoal,
        })),
    );
    if (pomoState.phase !== "idle") {
        focusSummaryMeta.append(el(
            "span",
            `thb-focus-summary__live${pomoState.running ? " is-running" : ""}`,
            pomoState.running ? t("todayFocusActive", "专注中 · 点击继续") : t("todayFocusPaused", "已暂停 · 点击继续"),
        ));
    }
    focusSummaryMain.append(focusSummaryMeta);
    const focusSummaryBtn = el("button", "thb-focus-summary__btn", `🍅 ${t("todayFocusOpen", "进入专注")}`);
    focusSummaryBtn.type = "button";
    focusSummaryBtn.dataset.action = "focus-open";
    focusSummary.append(focusSummaryMain, focusSummaryBtn);
    wrap.append(focusSummary);

    // 今日重点
    const manualActive = settings.focusDate === today && settings.focusIds.length > 0;
    const focusRows: DashboardRow[] = manualActive
        ? settings.focusIds
            .map((id) => tasks.find((row) => row.id === id))
            .filter((row): row is DashboardRow => Boolean(row && row.data.kind === "task" && !isTaskCancelled(row.data)))
        : sortFocusCandidates(rows, today).slice(0, 3);
    const focusSection = el("section", "thb-section thb-section--focus");
    const focusBtn = el(
        "button",
        `thb-soft-btn${host.todayPickerOpen ? " is-active" : ""}`,
        manualActive ? t("focusEdit", "调整重点") : t("focusChoose", "选择重点"),
    );
    focusBtn.type = "button";
    focusBtn.dataset.action = "focus-edit";
    focusSection.append(sectionHeader(`⭐ ${t("todayFocus", "今日重点")}`, focusRows.length, focusBtn));
    const focusHint = el("div", "thb-section__hint", manualActive
        ? t("focusManualHint", "已手动选择，最多 3 个；只对今天生效")
        : t("focusAutoHint", "自动推荐：逾期优先、优先级高优先；可手动挑选"));
    focusSection.append(focusHint);
    if (focusRows.length === 0) {
        focusSection.append(el("div", "thb-inline-empty", t("focusEmpty", "今天没有待办重点，享受轻松的一天。")));
    } else {
        const focusList = el("div", "thb-today__focus");
        for (const row of focusRows) {
            const item = buildTodayTaskItem(host, row);
            if (manualActive) {
                const remove = el("button", "thb-icon-btn", "×");
                remove.type = "button";
                remove.dataset.action = "focus-remove";
                remove.dataset.id = row.id;
                remove.title = t("focusRemove", "移出今日重点");
                remove.setAttribute("aria-label", t("focusRemove", "移出今日重点"));
                item.append(remove);
            }
            focusList.append(item);
        }
        focusSection.append(focusList);
    }
    if (host.todayPickerOpen) {
        const picker = el("div", "thb-focus-picker");
        const pickerHead = el("div", "thb-focus-picker__head");
        pickerHead.append(
            el("span", "", fmt(t("focusPickerHint", "选择今日重点（{n}/3）"), {n: focusRows.length})),
        );
        const close = el("button", "thb-mini-btn", t("close", "关闭"));
        close.type = "button";
        close.dataset.action = "focus-close";
        pickerHead.append(close);
        picker.append(pickerHead);
        const candidates = sortFocusCandidates(rows, today);
        if (candidates.length === 0) {
            picker.append(el("div", "thb-inline-empty", t("focusNoCandidates", "没有待办任务可选")));
        }
        for (const row of candidates) {
            const selected = focusRows.some((item) => item.id === row.id);
            const rowEl = el("div", `thb-focus-picker__row${selected ? " is-selected" : ""}`);
            const title = el("span", "thb-focus-picker__title", row.data.title || t("unnamedTask", "未命名任务"));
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
            const info = el("span", "thb-focus-picker__meta", metaBits.join(" · "));
            const toggle = el(
                "button",
                `thb-mini-btn${selected ? " is-active" : ""}`,
                selected ? `✓ ${t("focused", "已选")}` : `＋ ${t("focusAdd", "选为重点")}`,
            );
            toggle.type = "button";
            toggle.dataset.action = selected ? "focus-remove" : "focus-add";
            toggle.dataset.id = row.id;
            toggle.disabled = !selected && focusRows.length >= 3;
            rowEl.append(title, info, toggle);
            picker.append(rowEl);
        }
        if (manualActive) {
            const auto = el("button", "thb-mini-btn", t("focusAuto", "恢复自动推荐"));
            auto.type = "button";
            auto.dataset.action = "focus-auto";
            picker.append(auto);
        }
        focusSection.append(picker);
    }
    wrap.append(focusSection);

    // 今日任务 & 逾期任务
    const todaySection = el("section", "thb-section");
    todaySection.append(sectionHeader(`📅 ${t("todayTasks", "今日任务")}`, dueToday.length));
    if (dueToday.length === 0) {
        todaySection.append(el("div", "thb-inline-empty", t("todayTasksEmpty", "今天没有到期的待办任务")));
    } else {
        const list = el("div", "thb-today__list");
        for (const row of dueToday) {
            list.append(buildTodayTaskItem(host, row));
        }
        todaySection.append(list);
    }
    wrap.append(todaySection);

    if (overdue.length > 0) {
        const overdueSection = el("section", "thb-section thb-section--overdue");
        overdueSection.append(sectionHeader(`⚠️ ${t("overdueTasks", "逾期任务")}`, overdue.length));
        const list = el("div", "thb-today__list");
        for (const row of overdue) {
            list.append(buildTodayTaskItem(host, row, "thb-titem--overdue"));
        }
        overdueSection.append(list);
        wrap.append(overdueSection);
    }

    // 今日习惯
    const habitSection = el("section", "thb-section");
    const habitEdit = el("button", "thb-soft-btn", `＋ ${t("quickAddHabit", "新增习惯")}`);
    habitEdit.type = "button";
    habitEdit.dataset.action = "quick-open";
    habitEdit.dataset.kind = "habit";
    habitSection.append(sectionHeader(`🔥 ${t("todayHabits", "今日习惯")}`, habitsActive.length, habitEdit));
    if (habitsActive.length === 0) {
        habitSection.append(el("div", "thb-inline-empty", t("todayHabitsEmpty", "今天没有需要打卡的习惯")));
    } else {
        const list = el("div", "thb-today__list thb-today__list--habits");
        for (const row of habitsActive) {
            list.append(buildTodayHabitItem(host, row));
        }
        habitSection.append(list);
    }
    wrap.append(habitSection);

    // 最近完成（近 7 天）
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
    const recentSection = el("section", "thb-section");
    recentSection.append(sectionHeader(`✅ ${t("recentDone", "最近完成")}`, recent.length, el("span", "thb-section__hint", t("recentDoneRange", "近 7 天"))));
    if (recent.length === 0) {
        recentSection.append(el("div", "thb-inline-empty", t("recentEmpty", "最近 7 天还没有完成记录")));
    } else {
        const list = el("div", "thb-recent");
        for (const item of recent) {
            const chip = el("button", "thb-recent__item");
            chip.type = "button";
            chip.dataset.action = "open";
            chip.dataset.id = item.row.id;
            chip.title = item.row.storage === "standalone"
                ? t("standaloneTaskSourceHint", "仅保存在插件数据中，没有写入任何文档")
                : t("openSource", "打开来源文档");
            chip.append(
                el("span", "thb-recent__date", shortDate(item.date)),
                el("span", "thb-recent__icon", item.kind === "habit" ? "🔥" : "✓"),
                el("span", "thb-recent__title", item.title),
            );
            list.append(chip);
        }
        recentSection.append(list);
    }
    wrap.append(recentSection);

    return wrap;
};

/* ------------------------------------------------------------------ */
/* 周计划视图                                                          */
/* ------------------------------------------------------------------ */

export const buildWeek = (host: ExtHost): HTMLElement => {
    const {t, today, rows} = host;
    const weekOffset = host.weekOffset ?? 0;
    const monday = addDays(startOfWeek(today), weekOffset * 7);
    const days = Array.from({length: 7}, (_, index) => addDays(monday, index));
    const names = weekdayNames(t);
    const tasks = rows.filter((row) => row.data.kind === "task" && !isTaskCancelled(row.data));
    const habits = rows.filter((row) => row.data.kind === "habit" && row.data.repeat);
    const pendingInWeek = tasks.filter((row) => {
        const due = row.data.due;
        return Boolean(due && due >= monday && due <= addDays(monday, 6) && isTaskPending(row.data, today));
    });
    const weekMinutes = pendingInWeek.reduce((sum, row) => sum + (row.data.estimate ?? 0), 0);

    const wrap = el("div", "thb-weekplan");
    const bar = el("div", "thb-weekplan__bar");
    const nav = el("div", "thb-weekplan__nav");
    const prev = el("button", "thb-icon-btn", "‹");
    prev.type = "button";
    prev.dataset.action = "week-prev";
    prev.title = t("weekPrev", "上一周");
    const next = el("button", "thb-icon-btn", "›");
    next.type = "button";
    next.dataset.action = "week-next";
    next.title = t("weekNext", "下一周");
    const range = el(
        "div",
        "thb-weekplan__range",
        `${monday.slice(5)} – ${addDays(monday, 6).slice(5)}`,
    );
    nav.append(prev, range, next);
    const right = el("div", "thb-weekplan__summary");
    right.append(
        badge("thb-badge--due", `☐ ${fmt(t("weekPending", "{n} 项待办"), {n: pendingInWeek.length})}`),
        badge("thb-badge--estimate", `⏱ ${minutesText(weekMinutes, t) || "0"}`),
    );
    if (weekOffset !== 0) {
        const back = el("button", "thb-mini-btn", t("weekToday", "回到本周"));
        back.type = "button";
        back.dataset.action = "week-today";
        right.append(back);
    }
    bar.append(nav, right);
    wrap.append(bar);

    const grid = el("div", "thb-weekplan__grid");
    for (let index = 0; index < 7; index++) {
        const date = days[index];
        const dayTasks = sortTasks(tasks.filter((row) => row.data.due === date));
        const dayHabits = habits.filter((row) => {
            const rule = row.data.repeat;
            if (!rule) {
                return false;
            }
            return isScheduledDate(row.data, rule, date, today);
        });
        const pendingDay = dayTasks.filter((row) => isTaskPending(row.data, today));
        const minutes = pendingDay.reduce((sum, row) => sum + (row.data.estimate ?? 0), 0);
        const col = el("div", `thb-daycol${date === today ? " is-today" : ""}${date < today ? " is-past" : ""}`);
        const head = el("div", "thb-daycol__head");
        const headMain = el("div", "thb-daycol__title");
        headMain.append(
            document.createTextNode(names[index] ?? ""),
            el("span", "thb-daycol__date", date === today ? t("today", "今天") : shortDate(date)),
        );
        head.append(headMain);
        const add = el("button", "thb-daycol__add", "＋");
        add.type = "button";
        add.dataset.action = "week-add";
        add.dataset.date = date;
        add.title = fmt(t("weekAddOn", "在 {date} 新建任务"), {date: date});
        add.setAttribute("aria-label", add.title);
        head.append(add);
        col.append(head);
        const sub = el("div", "thb-daycol__sub");
        if (pendingDay.length > 0) {
            sub.append(el("span", "", fmt(t("weekDayCount", "{n} 项"), {n: pendingDay.length})));
        }
        if (minutes > 0) {
            sub.append(el("span", "thb-daycol__load", `⏱ ${minutesText(minutes, t)}`));
        }
        if (sub.childElementCount > 0) {
            col.append(sub);
        }
        if (dayTasks.length === 0 && dayHabits.length === 0) {
            col.append(el("div", "thb-daycol__empty", t("weekDayEmpty", "空闲")));
        }
        for (const row of dayTasks) {
            const data = row.data;
            const checked = isChecked(data, today);
            const pending = isTaskPending(data, today);
            const item = el("div", `thb-plan-task${checked ? " is-done" : ""}${pending && date < today ? " is-overdue" : ""}`);
            const checkTitle = checked ? t("markUndone", "取消完成") : t("markDone", "标记完成");
            item.append(host.checkButton(row, checkTitle));
            const main = el("div", "thb-plan-task__main");
            const name = el("button", "thb-plan-task__title", data.title || t("unnamedTask", "未命名任务"));
            name.type = "button";
            name.dataset.action = "open";
            name.dataset.id = row.id;
            name.title = row.storage === "standalone"
                ? t("standaloneTaskSourceHint", "仅保存在插件数据中，没有写入任何文档")
                : t("openSource", "打开来源文档");
            main.append(name);
            const bits: string[] = [];
            if (data.priority) {
                bits.push(`P${data.priority} ${priorityText(data.priority, t)}`);
            }
            if (data.estimate) {
                bits.push(`⏱ ${minutesText(data.estimate, t)}`);
            }
            if (data.repeat) {
                bits.push("🔁");
            }
            const metaEl = el("div", "thb-plan-task__meta");
            const weekProject = projectParentBadge(data, host.settings.projects, t, true);
            if (weekProject) {
                weekProject.classList.add("thb-plan-task__project");
                metaEl.append(weekProject);
            }
            if (bits.length > 0) {
                if (metaEl.childElementCount > 0) {
                    metaEl.append(document.createTextNode(" · "));
                }
                metaEl.append(document.createTextNode(bits.join(" · ")));
            }
            if (metaEl.childElementCount > 0) {
                main.append(metaEl);
            }
            item.append(main);
            const move = document.createElement("input");
            move.type = "date";
            move.className = "thb-plan-date";
            move.value = data.due ?? "";
            move.dataset.cardAction = "row-due";
            move.dataset.id = row.id;
            move.title = t("weekMoveDate", "调整日期");
            move.setAttribute("aria-label", t("weekMoveDate", "调整日期"));
            item.append(move);
            col.append(item);
        }
        if (dayHabits.length > 0) {
            const habitWrap = el("div", "thb-plan-habits");
            for (const row of dayHabits) {
                const data = row.data;
                const done = (data.history ?? []).includes(date);
                const skipped = (data.skips ?? []).includes(date);
                const paused = isHabitPaused(data, today) && date >= today;
                const cls = `thb-plan-habit${done ? " is-done" : ""}${skipped ? " is-skipped" : ""}${paused ? " is-paused" : ""}`;
                if (date === today) {
                    const button = el("button", cls, `${done ? "●" : "○"} ${data.title || t("unnamedHabit", "未命名习惯")}`);
                    button.type = "button";
                    button.dataset.action = "toggle";
                    button.dataset.id = row.id;
                    button.title = t("checkToday", "今日打卡");
                    habitWrap.append(button);
                } else {
                    const pill = el("span", cls, `${done ? "●" : "○"} ${data.title || t("unnamedHabit", "未命名习惯")}`);
                    pill.title = data.title || "";
                    habitWrap.append(pill);
                }
            }
            col.append(habitWrap);
        }
        grid.append(col);
    }
    wrap.append(grid);

    const unscheduled = sortTasks(tasks.filter((row) => !row.data.due && isTaskPending(row.data, today)));
    if (unscheduled.length > 0) {
        const section = el("section", "thb-section thb-weekplan__unscheduled");
        section.append(sectionHeader(`📥 ${t("weekUnscheduled", "无日期待办")}`, unscheduled.length));
        const list = el("div", "thb-today__list");
        for (const row of unscheduled) {
            const data = row.data;
            const item = el("div", "thb-plan-task thb-plan-task--wide");
            item.append(host.checkButton(row, t("markDone", "标记完成")));
            const main = el("div", "thb-plan-task__main");
            const name = el("button", "thb-plan-task__title", data.title || t("unnamedTask", "未命名任务"));
            name.type = "button";
            name.dataset.action = "open";
            name.dataset.id = row.id;
            main.append(name);
            const bits: string[] = [];
            if (data.priority) {
                bits.push(`P${data.priority} ${priorityText(data.priority, t)}`);
            }
            if (data.estimate) {
                bits.push(`⏱ ${minutesText(data.estimate, t)}`);
            }
            if (bits.length > 0) {
                main.append(el("div", "thb-plan-task__meta", bits.join(" · ")));
            }
            item.append(main);
            const move = document.createElement("input");
            move.type = "date";
            move.className = "thb-plan-date";
            move.value = "";
            move.dataset.cardAction = "row-due";
            move.dataset.id = row.id;
            move.title = t("weekSchedule", "安排日期");
            item.append(move);
            list.append(item);
        }
        section.append(list);
        wrap.append(section);
    }
    return wrap;
};

const isScheduledDate = (data: ThData, rule: NonNullable<ThData["repeat"]>, date: ISODate, today: ISODate): boolean => {
    if (data.kind !== "habit" || !rule) {
        return false;
    }
    if (data.pauses && data.pauses.length > 0) {
        for (const pause of data.pauses) {
            if (date >= pause.start && (!pause.end || date < pause.end)) {
                return false;
            }
        }
    }
    return isScheduledOn(rule, date, anchorOf(data, today));
};

/* ------------------------------------------------------------------ */
/* 统计 / 报告视图                                                     */
/* ------------------------------------------------------------------ */

const METRIC_LABEL: Record<ReportMetric, [string, string]> = {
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

const buildReportTable = (host: ExtHost, config: ReportConfig): {node: HTMLElement; result: ReportResult} => {
    const {t, rows, today} = host;
    const result = buildReport(rows.map((row) => ({id: row.id, data: row.data, docTitle: row.sourceName})), config, today);
    const wrap = el("div", "thb-report-result");
    const titleRow = el("div", "thb-report-result__head");
    titleRow.append(
        el("div", "thb-report-result__title", config.name || t("reportUntitled", "未命名报表")),
    );
    const copy = el("button", "thb-mini-btn", `📋 ${t("reportCopy", "复制 Markdown")}`);
    copy.type = "button";
    copy.dataset.action = "report-copy";
    copy.dataset.id = config.id;
    titleRow.append(copy);
    wrap.append(titleRow);
    if (result.rows.length === 0) {
        wrap.append(el("div", "thb-inline-empty", t("reportEmpty", "没有符合条件的数据")));
        return {node: wrap, result};
    }
    const tableWrap = el("div", "thb-table-wrap");
    const table = document.createElement("table");
    table.className = "thb-table";
    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");
    const firstTh = document.createElement("th");
    firstTh.textContent = t("reportGroupCol", "分组");
    headRow.append(firstTh);
    for (const metric of result.columns) {
        const th = document.createElement("th");
        const [key, fallback] = METRIC_LABEL[metric];
        th.textContent = t(key, fallback);
        th.dataset.metric = metric;
        headRow.append(th);
    }
    thead.append(headRow);
    table.append(thead);
    const tbody = document.createElement("tbody");
    for (const row of result.rows) {
        const tr = document.createElement("tr");
        const tdLabel = document.createElement("td");
        tdLabel.textContent = reportGroupLabel(row.label, config, t);
        tr.append(tdLabel);
        for (const metric of result.columns) {
            const td = document.createElement("td");
            td.textContent = metricText(t, metric, row.values[metric]);
            tr.append(td);
        }
        tbody.append(tr);
    }
    // 总计行（仅当分组不是全部 / 且配置允许时显示，保持对多标签不重复统计）
    if (config.groupBy !== "none" && result.rows.length > 1) {
        const tr = document.createElement("tr");
        tr.className = "is-total";
        const tdLabel = document.createElement("td");
        tdLabel.textContent = t("reportTotal", "总计（去重）");
        tr.append(tdLabel);
        for (const metric of result.columns) {
            const td = document.createElement("td");
            td.textContent = metricText(t, metric, result.totals[metric]);
            tr.append(td);
        }
        tbody.append(tr);
    }
    table.append(tbody);
    tableWrap.append(table);
    wrap.append(tableWrap);
    return {node: wrap, result};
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

const buildBars = (
    items: {label: string; value: number; display: string; sub?: string; className?: string; title?: string}[],
    maxValue: number,
): HTMLElement => {
    const chart = el("div", "thb-bars");
    const max = Math.max(1, maxValue);
    for (const item of items) {
        const col = el("div", `thb-bars__col${item.className ? ` ${item.className}` : ""}`);
        if (item.title) {
            col.title = item.title;
        }
        const value = el("span", "thb-bars__value", item.display);
        const track = el("div", "thb-bars__track");
        const bar = el("i", "thb-bars__bar");
        bar.style.height = `${item.value > 0 ? Math.max(5, Math.round((item.value / max) * 100)) : 2}%`;
        track.append(bar);
        col.append(value, track, el("span", "thb-bars__label", item.label));
        if (item.sub) {
            col.append(el("span", "thb-bars__sub", item.sub));
        }
        chart.append(col);
    }
    return chart;
};

export const buildInsights = (host: ExtHost): HTMLElement => {
    const {t, today, rows, settings} = host;
    const wrap = el("div", "thb-insights");

    // 工作量分析
    const workload = taskWorkload(rows, today, 7);
    const maxMinutes = Math.max(60, ...workload.days.map((day) => day.minutes));
    const names = weekdayNames(t);
    const workloadSection = el("section", "thb-section thb-insight-card");
    workloadSection.append(sectionHeader(`📊 ${t("workloadTitle", "工作量分析（未来 7 天）")}`));
    const workloadSummary = el("div", "thb-insight-kpis");
    workloadSummary.append(
        badge("thb-badge--estimate", fmt(t("workloadToday", "今日预计 {v}"), {v: minutesText(workload.todayMinutes, t) || "0"})),
        badge("thb-badge--due", fmt(t("workloadWeek", "7 天预计 {v}"), {v: minutesText(workload.weekMinutes, t) || "0"})),
        badge(workload.overdueCount > 0 ? "thb-badge--due is-overdue" : "thb-badge--muted", fmt(t("workloadOverdue", "逾期 {n} 项"), {n: workload.overdueCount})),
        badge("thb-badge--muted", fmt(t("workloadUnscheduled", "无日期 {n} 项"), {n: workload.unscheduledCount})),
    );
    workloadSection.append(workloadSummary);
    const workloadBars = buildBars(
        workload.days.map((day, index) => ({
            label: index === 0 ? t("today", "今天") : names[weekdayISO(day.date) - 1] ?? "",
            sub: shortDate(day.date),
            value: day.minutes,
            display: day.minutes > 0 ? minutesText(day.minutes, t) : "0",
            className: `${index === 0 ? "is-today" : ""}${day.minutes > 240 ? " is-overload" : ""}`,
            title: fmt(t("workloadDayTitle", "{date}：{count} 项待办，预计 {minutes}"), {
                date: day.date,
                count: day.count,
                minutes: minutesText(day.minutes, t) || "0",
            }),
        })),
        maxMinutes,
    );
    workloadSection.append(workloadBars);
    if (workload.days.some((day) => day.minutes > 240)) {
        workloadSection.append(el("div", "thb-insight-note thb-insight-note--warn", t("workloadWarn", "有单日预计超过 4 小时，建议把低优先级任务分散到其他日期，或使用 AI 整理建议。")));
    }
    wrap.append(workloadSection);

    // 任务完成趋势
    const series = taskCompletionSeries(rows, today, 14);
    const maxCount = Math.max(1, ...series.map((item) => item.count));
    const totalDone = series.reduce((sum, item) => sum + item.count, 0);
    const taskSection = el("section", "thb-section thb-insight-card");
    taskSection.append(sectionHeader(`📈 ${t("taskTrendTitle", "任务完成趋势（近 14 天）")}`, undefined, el("span", "thb-section__hint", fmt(t("taskTrendTotal", "共完成 {n} 次"), {n: totalDone}))));
    taskSection.append(buildBars(
        series.map((item, index) => ({
            label: index % 2 === 0 || index === series.length - 1 ? item.date.slice(8) : "",
            sub: index === series.length - 1 ? t("today", "今天") : item.date.slice(5, 7),
            value: item.count,
            display: item.count > 0 ? String(item.count) : "",
            className: index === series.length - 1 ? "is-today" : "",
            title: `${item.date} · ${fmt(t("taskTrendCount", "完成 {n} 次"), {n: item.count})}`,
        })),
        maxCount,
    ));
    wrap.append(taskSection);

    // 习惯趋势
    const habitRows = rows.filter((row) => row.data.kind === "habit");
    const habitSection = el("section", "thb-section thb-insight-card");
    habitSection.append(sectionHeader(`🔥 ${t("habitTrendTitle", "习惯趋势")}`, habitRows.length));
    if (habitRows.length === 0) {
        habitSection.append(el("div", "thb-inline-empty", t("habitTrendEmpty", "还没有习惯数据")));
    } else {
        const grid = el("div", "thb-trend-grid");
        for (const row of habitRows) {
            const summary = habitTrendSummary(row.data, today, 8, row.id);
            const card = el("div", "thb-trend-card");
            const cardHead = el("div", "thb-trend-card__head");
            cardHead.append(el("div", "thb-trend-card__title", row.data.title || t("unnamedHabit", "未命名习惯")));
            cardHead.append(
                badge(summary.current > 0 ? "thb-badge--streak" : "thb-badge--muted", `🔥 ${summary.current}`),
                badge("thb-badge--muted", fmt(t("habitBestShort", "最佳 {n}"), {n: summary.best})),
            );
            card.append(cardHead);
            const rates = el("div", "thb-trend-card__rates");
            const rateDefs: [string, string, number, string][] = [
                [t("trendWeek", "本周"), percentText(summary.rates.week.rate), summary.rates.week.rate, `${summary.rates.week.done}/${summary.rates.week.expected}`],
                [t("trendMonth", "本月"), percentText(summary.rates.month.rate), summary.rates.month.rate, `${summary.rates.month.done}/${summary.rates.month.expected}`],
                [t("trend90", "近 90 天"), percentText(summary.rates.last90.rate), summary.rates.last90.rate, `${summary.rates.last90.done}/${summary.rates.last90.expected}`],
            ];
            for (const [label, value, rate, detail] of rateDefs) {
                const cell = el("div", "thb-trend-rate");
                cell.title = detail;
                cell.append(el("strong", "", value), el("span", "", label));
                cell.style.setProperty("--rate", String(Math.round(rate * 100)));
                rates.append(cell);
            }
            card.append(rates);
            // 最近 8 周迷你柱
            const spark = el("div", "thb-spark");
            summary.weekly.forEach((week, index) => {
                const bar = el("i", `thb-spark__bar${index === summary.weekly.length - 1 ? " is-current" : ""}`);
                bar.style.height = `${Math.max(3, Math.round(week.rate * 100))}%`;
                bar.title = `${week.start} ~ ${week.end} · ${percentText(week.rate)}（${week.done}/${week.expected}）`;
                spark.append(bar);
            });
            card.append(spark);
            const footBits: string[] = [fmt(t("trendTotalDone", "累计完成 {n} 次"), {n: summary.totalDone})];
            if (summary.quantity) {
                footBits.push(fmt(t("trendQty30", "近 30 天累计 {v}{unit}"), {
                    v: summary.valuesTotal30,
                    unit: summary.quantity.unit ?? "",
                }));
            }
            card.append(el("div", "thb-trend-card__foot", footBits.join(" · ")));
            grid.append(card);
        }
        habitSection.append(grid);
    }
    wrap.append(habitSection);

    // 自定义报表
    const reportSection = el("section", "thb-section thb-insight-card thb-report");
    reportSection.append(sectionHeader(`🧾 ${t("reportTitle", "自定义统计报表")}`));

    const reports = settings.reports;
    const active = reports.find((item) => item.id === host.activeReportId) ?? reports[0];
    if (reports.length > 0) {
        const chips = el("div", "thb-report-chips");
        for (const item of reports) {
            const chipWrap = el("span", `thb-report-chip${active && item.id === active.id ? " is-active" : ""}`);
            const view = el("button", "thb-report-chip__name", item.name || t("reportUntitled", "未命名报表"));
            view.type = "button";
            view.dataset.action = "report-view";
            view.dataset.id = item.id;
            const del = el("button", "thb-report-chip__del", "×");
            del.type = "button";
            del.dataset.action = "report-delete";
            del.dataset.id = item.id;
            del.title = t("remove", "删除");
            chipWrap.append(view, del);
            chips.append(chipWrap);
        }
        reportSection.append(chips);
    }
    if (active) {
        const {node} = buildReportTable(host, active);
        reportSection.append(node);
    } else {
        reportSection.append(el("div", "thb-inline-empty", t("reportNone", "还没有保存的报表，在下方配置一个并点击「生成并保存」。")));
    }

    // 报表构建器
    const builder = el("details", "thb-report-builder");
    builder.open = reports.length === 0;
    const sum = document.createElement("summary");
    sum.textContent = `＋ ${t("reportBuilderTitle", "新建自定义报表")}`;
    builder.append(sum);
    const form = el("div", "thb-report-form");
    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "b3-text-field thb-input";
    nameInput.dataset.reportField = "name";
    nameInput.placeholder = t("reportNamePlaceholder", "报表名称，如：本周任务概览");
    const nameRow = el("label", "thb-form-row");
    nameRow.append(el("span", "thb-form-row__label", t("reportName", "名称")), nameInput);
    form.append(nameRow);

    const selects = el("div", "thb-form-grid");
    const makeSelect = (label: string, field: string, options: [string, string][], value: string): HTMLElement => {
        const row = el("label", "thb-form-row");
        const select = document.createElement("select");
        select.className = "b3-select thb-select";
        select.dataset.reportField = field;
        for (const [val, text] of options) {
            const option = document.createElement("option");
            option.value = val;
            option.textContent = text;
            select.append(option);
        }
        select.value = value;
        row.append(el("span", "thb-form-row__label", label), select);
        return row;
    };
    selects.append(
        makeSelect(t("reportSource", "数据范围"), "source", [
            ["task", t("task", "任务")],
            ["habit", t("habit", "习惯")],
            ["all", t("reportSourceAll", "全部")],
        ], "task"),
        makeSelect(t("reportRange", "时间范围"), "rangeDays", [
            ["7", t("range7", "近 7 天")],
            ["30", t("range30", "近 30 天")],
            ["90", t("range90", "近 90 天")],
            ["0", t("rangeAll", "全部时间")],
        ], "30"),
        makeSelect(t("reportGroup", "分组方式"), "groupBy", [
            ["none", t("groupNone", "不分组（汇总）")],
            ["tag", t("groupTag", "按标签")],
            ["priority", t("groupPriority", "按优先级")],
            ["source", t("groupSource", "按来源文档")],
        ], "none"),
    );
    form.append(selects);

    const metricRow = el("div", "thb-report-metrics");
    metricRow.append(el("div", "thb-form-row__label", t("reportMetrics", "指标")));
    const metricGrid = el("div", "thb-report-metrics__grid");
    const defaultMetrics: ReportMetric[] = ["count", "done", "pending", "overdue", "minutes"];
    for (const metric of Object.keys(METRIC_LABEL) as ReportMetric[]) {
        const label = el("label", "thb-checkchip");
        const input = document.createElement("input");
        input.type = "checkbox";
        input.dataset.reportMetric = metric;
        input.checked = defaultMetrics.includes(metric);
        const [key, fallback] = METRIC_LABEL[metric];
        label.append(input, el("span", "", t(key, fallback)));
        metricGrid.append(label);
    }
    metricRow.append(metricGrid);
    form.append(metricRow);
    form.append(el("div", "thb-form-hint", t("reportMetricHint", "任务建议：数量 / 已完成 / 待办 / 逾期 / 预计耗时；习惯建议：数量 / 打卡次数 / 完成率 / 最长连续。")));

    const saveBtn = el("button", "thb-btn thb-btn--primary", `＋ ${t("reportSave", "生成并保存报表")}`);
    saveBtn.type = "button";
    saveBtn.dataset.action = "report-save";
    form.append(saveBtn);
    builder.append(form);
    reportSection.append(builder);
    wrap.append(reportSection);

    return wrap;
};

/* ------------------------------------------------------------------ */
/* AI 视图                                                             */
/* ------------------------------------------------------------------ */

const triageChangeText = (item: TriageSuggestion, t: TFunc): string => {
    if (item.field === "priority") {
        const value = Number(item.value);
        const label = value === 3 ? t("priorityHigh", "高") : value === 2 ? t("priorityMedium", "中") : t("priorityLow", "低");
        return fmt(t("aiChangePriority", "优先级 → {value}"), {value: label});
    }
    if (item.field === "due") {
        return fmt(t("aiChangeDue", "截止日 → {value}"), {value: String(item.value ?? "")});
    }
    if (item.field === "estimate") {
        return fmt(t("aiChangeEstimate", "预计耗时 → {value}"), {value: minutesText(Number(item.value), t)});
    }
    return t("aiNoteLabel", "拆分建议");
};

export const buildAI = (host: ExtHost): HTMLElement => {
    const {t, settings} = host;
    const state = host.aiState;
    const wrap = el("div", "thb-ai");

    // 配置卡片
    const configCard = el("section", "thb-section thb-ai-card");
    configCard.append(sectionHeader(`🤖 ${t("aiTitle", "AI 任务整理与复盘")}`));
    configCard.append(el("div", "thb-section__hint", t("aiDesc", "可接入任意 OpenAI 兼容接口（OpenAI / DeepSeek / 硅基流动等）；未填写 API Key 时使用本地规则分析，不上传数据。")));
    const configForm = el("div", "thb-ai__config");
    const field = (label: string, input: HTMLElement): HTMLElement => {
        const row = el("label", "thb-form-row");
        row.append(el("span", "thb-form-row__label", label), input);
        return row;
    };
    const urlInput = document.createElement("input");
    urlInput.type = "text";
    urlInput.className = "b3-text-field thb-input";
    urlInput.dataset.aiField = "url";
    urlInput.value = settings.ai.url;
    urlInput.placeholder = "https://api.openai.com/v1/chat/completions";
    const modelInput = document.createElement("input");
    modelInput.type = "text";
    modelInput.className = "b3-text-field thb-input";
    modelInput.dataset.aiField = "model";
    modelInput.value = settings.ai.model;
    modelInput.placeholder = "gpt-4o-mini";
    const keyInput = document.createElement("input");
    keyInput.type = "password";
    keyInput.className = "b3-text-field thb-input";
    keyInput.dataset.aiField = "key";
    keyInput.value = "";
    keyInput.autocomplete = "off";
    keyInput.placeholder = settings.ai.apiKey
        ? t("aiKeySaved", "已保存（留空保持不变）")
        : t("aiKeyPlaceholder", "sk-...");
    configForm.append(field(t("aiUrl", "接口地址"), urlInput), field(t("aiModel", "模型"), modelInput), field(t("aiKey", "API Key"), keyInput));
    const configActions = el("div", "thb-ai__config-actions");
    const saveConfig = el("button", "thb-btn thb-btn--soft", `💾 ${t("aiSaveConfig", "保存配置")}`);
    saveConfig.type = "button";
    saveConfig.dataset.action = "ai-save-config";
    configActions.append(saveConfig, el("span", "thb-form-hint", t("aiKeyHint", "密钥仅保存在本地插件设置中")));
    configForm.append(configActions);
    configCard.append(configForm);
    wrap.append(configCard);

    // 操作卡片
    const actionCard = el("section", "thb-section thb-ai-card");
    const actionHead = el("div", "thb-ai__actions");
    const triageBtn = el("button", "thb-btn thb-btn--soft", `✨ ${t("aiTriage", "整理任务")}`);
    triageBtn.type = "button";
    triageBtn.dataset.action = "ai-triage";
    triageBtn.disabled = Boolean(state.busyKind);
    const reviewBtn = el("button", "thb-btn thb-btn--primary", `📝 ${t("aiReview", "生成复盘")}`);
    reviewBtn.type = "button";
    reviewBtn.dataset.action = "ai-review";
    reviewBtn.disabled = Boolean(state.busyKind);
    const periodSelect = document.createElement("select");
    periodSelect.className = "b3-select thb-select thb-ai__period";
    periodSelect.dataset.cardAction = "ai-period";
    for (const [days, label] of [[7, t("range7", "近 7 天")], [30, t("range30", "近 30 天")], [90, t("range90", "近 90 天")]] as [number, string][]) {
        const option = document.createElement("option");
        option.value = String(days);
        option.textContent = label;
        periodSelect.append(option);
    }
    periodSelect.value = String(state.reviewPeriodDays);
    actionHead.append(triageBtn, reviewBtn, periodSelect);
    actionCard.append(actionHead);
    if (state.busyKind) {
        const busy = el("div", "thb-ai__loading");
        busy.append(el("span", "thb-spinner"), document.createTextNode(
            state.busyKind === "triage" ? t("aiTriaging", "正在整理任务…") : t("aiReviewing", "正在生成复盘…"),
        ));
        actionCard.append(busy);
    }
    if (state.error) {
        actionCard.append(el("div", "thb-ai__error", `⚠️ ${state.error}`));
    }
    if (state.suggestions.length > 0) {
        const triageWrap = el("div", "thb-ai__triage");
        const triageHead = el("div", "thb-ai__result-head");
        const left = el("div", "thb-ai__result-title");
        left.append(document.createTextNode(`✨ ${state.triageTitle || t("aiTriageResult", "整理建议")}`));
        left.append(el("span", `thb-ai__source${state.triageSource === "ai" ? " is-ai" : ""}`, state.triageSource === "ai" ? "AI" : t("aiLocal", "本地规则")));
        triageHead.append(left);
        const applyAll = el("button", "thb-mini-btn", `✓ ${t("aiApplyAll", "全部应用")}`);
        applyAll.type = "button";
        applyAll.dataset.action = "ai-apply-all";
        triageHead.append(applyAll);
        triageWrap.append(triageHead);
        state.suggestions.forEach((item, index) => {
            const row = el("div", "thb-ai-suggestion");
            const info = el("div", "thb-ai-suggestion__info");
            info.append(el("div", "thb-ai-suggestion__title", item.title));
            info.append(el("div", "thb-ai-suggestion__reason", item.reason));
            row.append(info);
            const change = el("span", "thb-ai-suggestion__change", triageChangeText(item, t));
            row.append(change);
            if (item.field !== "note") {
                const apply = el("button", "thb-mini-btn", `✓ ${t("aiApply", "应用")}`);
                apply.type = "button";
                apply.dataset.action = "ai-apply";
                apply.dataset.index = String(index);
                row.append(apply);
            }
            triageWrap.append(row);
        });
        actionCard.append(triageWrap);
    }
    if (state.review) {
        const reviewWrap = el("div", "thb-ai__review");
        const reviewHead = el("div", "thb-ai__result-head");
        const left = el("div", "thb-ai__result-title");
        left.append(document.createTextNode(`📝 ${t("aiReviewResult", "复盘报告")}`));
        const sourceLabel = state.reviewSource === "ai"
            ? "AI"
            : state.reviewSource === "fallback" ? t("aiLocalFallback", "本地分析（AI 调用失败）") : t("aiLocal", "本地规则");
        left.append(el("span", `thb-ai__source${state.reviewSource === "ai" ? " is-ai" : ""}`, sourceLabel));
        reviewHead.append(left);
        const copy = el("button", "thb-mini-btn", `📋 ${t("copy", "复制")}`);
        copy.type = "button";
        copy.dataset.action = "ai-review-copy";
        reviewHead.append(copy);
        reviewWrap.append(reviewHead);
        reviewWrap.append(renderMarkdown(state.review));
        actionCard.append(reviewWrap);
    }
    if (!state.busyKind && state.suggestions.length === 0 && !state.review && !state.error) {
        actionCard.append(el("div", "thb-inline-empty", t("aiEmptyHint", "点击「整理任务」生成可一键应用的调整建议，或点击「生成复盘」输出一份阶段复盘。")));
    }
    wrap.append(actionCard);
    return wrap;
};

/* ------------------------------------------------------------------ */
/* ICS 手机日历订阅                                                    */
/* ------------------------------------------------------------------ */

const pad2 = (value: number): string => String(value).padStart(2, "0");

const formatIcsUpdatedAt = (ms: number | undefined, neverText: string): string => {
    if (!ms) {
        return neverText;
    }
    const date = new Date(ms);
    return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
};

export interface BuildIcsOptions {
    /** v0.26：放入统一设置弹窗时使用更紧凑的标题与可折叠说明 */
    compact?: boolean;
}

export const buildIcs = (host: ExtHost, options: BuildIcsOptions = {}): HTMLElement => {
    const {t, settings, icsState} = host;
    const compact = options.compact === true;
    const ics = settings.ics;
    const cloud = ics.cloud;
    const status = icsState.status;
    const wrap = el("div", `thb-ics${compact ? " thb-ics--compact" : ""}`);
    const activeMode = cloud.provider;
    const activeService = cloud.customService;
    const builtin = status?.builtinS3;
    const cloudReady = status
        ? status.cloudConfigured
        : activeMode === "builtin"
            ? Boolean(builtin?.configured)
            : isCloudCredentialReady(activeService, cloud[activeService]);
    const providerLabel = (mode: IcsStorageProvider, service: IcsCloudProvider): string => mode === "builtin"
        ? t("icsProviderBuiltin", "思源内置 S3")
        : service === "aliyun"
            ? t("icsProviderAliyun", "阿里云 OSS")
            : service === "tencent"
                ? t("icsProviderTencent", "腾讯云 COS")
                : t("icsProviderS3", "S3 兼容存储");

    // 顶部概览（保留摘要卡）
    const hero = el("section", "thb-section thb-ics-hero");
    const heroHead = el("div", "thb-ics-hero__head");
    const heroLeft = el("div", "thb-ics-hero__copy");
    heroLeft.append(el(
        "div",
        "thb-ics-hero__eyebrow",
        compact ? `☁️ ${t("icsSettingsEyebrow", "手机日历订阅（ICS）")}` : `☁️ ${t("icsEyebrow", "ICS 手机日历订阅 · 云存储")}`,
    ));
    heroLeft.append(el(
        "div",
        "thb-ics-hero__title",
        compact ? t("icsSettingsTitle", "手机日历订阅（ICS）") : t("icsTitle", "把任务与习惯装进手机日历"),
    ));
    heroLeft.append(el(
        "div",
        "thb-ics-hero__desc",
        compact
            ? t("icsSettingsDesc", "生成 .ics 并上传到思源内置 S3 或自定义云存储，手机在任意网络都能订阅；任务截止与习惯打卡都会带提前提醒。")
            : t("icsDesc", "生成标准 .ics 并上传到思源内置 S3（推荐）或自定义云存储，手机在任意网络都能订阅；任务截止与习惯打卡都会带提前提醒。"),
    ));
    const hasError = Boolean(icsState.error || status?.error);
    let badgeText: string;
    if (status?.link) {
        badgeText = cloudReady
            ? `☁️ ${fmt(t("icsCloudUploadedBadge", "已上传 · {provider}"), {provider: providerLabel(activeMode, activeService)})}`
            : t("icsLive", "订阅已生成");
    } else if (cloudReady) {
        badgeText = hasError ? t("icsCloudUploadFailedBadge", "上传失败") : t("icsCloudUploading", "等待上传…");
    } else {
        badgeText = activeMode === "builtin" ? t("icsBuiltinPending", "等待配置思源 S3") : t("icsCloudPending", "等待配置云存储");
    }
    const liveBadge = el("span", `thb-ics-hero__badge${status?.link ? " is-live" : ""}`, badgeText);
    heroHead.append(heroLeft, liveBadge);
    hero.append(heroHead);
    const facts = el("div", "thb-ics-facts");
    const fact = (label: string, value: string, extraClass = ""): HTMLElement => {
        const box = el("div", `thb-ics-fact${extraClass ? ` ${extraClass}` : ""}`);
        box.append(el("div", "thb-ics-fact__value", value), el("div", "thb-ics-fact__label", label));
        return box;
    };
    facts.append(
        fact(t("icsFactEvents", "事件总数"), String(status?.eventCount ?? 0)),
        fact(t("icsFactTasks", "任务提醒"), String(status?.taskCount ?? 0), "is-task"),
        fact(t("icsFactHabits", "习惯提醒"), String(status?.habitCount ?? 0), "is-habit"),
        fact(t("icsFactUpdated", "最近生成"), formatIcsUpdatedAt(status?.updatedAt, t("icsNever", "尚未生成"))),
    );
    hero.append(facts);
    wrap.append(hero);

    const field = (label: string, control: HTMLElement, hint = ""): HTMLElement => {
        const row = el("label", "thb-ics-field");
        row.append(el("span", "thb-ics-field__label", label), control);
        if (hint) {
            row.append(el("span", "thb-ics-field__hint", hint));
        }
        return row;
    };

    // 云存储上传
    const cloudCard = el("section", "thb-section thb-ics-card thb-ics-cloud-card");
    cloudCard.append(sectionHeader(`☁️ ${t("icsCloudTitle", "云存储上传")}`));
    cloudCard.append(el("div", "thb-section__hint", t("icsCloudDesc", "订阅文件通过思源内核上传到对象存储，生成公网 HTTPS 订阅链接；手机不在同一 Wi-Fi 也能订阅。")));

    const providerField = el("label", "thb-ics-field thb-ics-field--wide");
    providerField.append(el("span", "thb-ics-field__label", t("icsCloudProvider", "存储服务")));
    const providerSelect = document.createElement("select");
    providerSelect.className = "b3-select thb-select";
    providerSelect.dataset.icsField = "cloudProvider";
    const providerOptions: [IcsStorageProvider, string][] = [
        ["builtin", t("icsProviderOptionBuiltin", "思源内置 S3（推荐）")],
        ["custom", t("icsProviderOptionCustom", "自定义云存储")],
    ];
    for (const [value, label] of providerOptions) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = label;
        providerSelect.append(option);
    }
    providerSelect.value = activeMode;
    providerField.append(providerSelect);
    providerField.append(el("span", "thb-ics-field__hint", t("icsCloudProviderHint", "思源内置 S3 直接复用当前工作空间的 S3 同步配置，无需重复填写密钥；自定义云存储支持阿里云 OSS、腾讯云 COS 与 S3 兼容服务。")));
    cloudCard.append(providerField);

    /* ---------- 模式 A：思源内置 S3（只读脱敏摘要） ---------- */
    const builtinPanel = el("div", "thb-ics-cloud-panel thb-ics-builtin-panel");
    builtinPanel.dataset.cloudPanel = "builtin";
    if (!builtin || !builtin.loaded) {
        const loading = el("div", "thb-ics-s3-loading");
        loading.append(el("span", "thb-spinner"), document.createTextNode(t("icsBuiltinLoading", "正在读取思源 S3 配置…")));
        builtinPanel.append(loading);
    } else if (builtin.configured) {
        const box = el("div", "thb-ics-s3-summary");
        box.dataset.s3State = "ready";
        const boxHead = el("div", "thb-ics-s3-summary__head");
        const statusPill = el("span", "thb-ics-s3-status is-ready");
        statusPill.append(el("span", "thb-ics-s3-status__dot"), el("span", "", t("icsBuiltinStatusReady", "已读取思源 S3 配置")));
        boxHead.append(statusPill, el("span", "thb-ics-s3-readonly", t("icsBuiltinReadOnly", "只读摘要")));
        const grid = el("div", "thb-ics-s3-grid");
        const s3Row = (label: string, value: string): HTMLElement => {
            const row = el("div", "thb-ics-s3-row");
            row.append(el("span", "thb-ics-s3-row__label", label), el("span", "thb-ics-s3-row__value", value));
            return row;
        };
        const credText = builtin.accessKeyHint
            ? fmt(t("icsBuiltinCredValue", "AccessKey {key} · Secret 已隐藏"), {key: builtin.accessKeyHint})
            : t("icsBuiltinCredHidden", "AccessKey / Secret 已配置（已隐藏）");
        grid.append(
            s3Row(t("icsCloudBucket", "Bucket"), builtin.bucket || "—"),
            s3Row(t("icsCloudEndpoint", "Endpoint"), builtin.endpoint || "—"),
            s3Row(t("icsCloudRegion", "Region"), builtin.region || "—"),
            s3Row(t("icsBuiltinCredentials", "凭证"), credText),
        );
        box.append(boxHead, grid, el("div", "thb-ics-s3-note", t("icsBuiltinReuseNote", "直接复用当前工作空间的 S3 同步配置，插件不重复保存密钥；Secret 不会显示在界面上。修改思源 S3 配置后，点「立即刷新」即可重新读取。")));
        builtinPanel.append(box);
    } else {
        const warn = el("div", "thb-ics-s3-warning");
        warn.dataset.s3State = "missing";
        warn.append(
            el("div", "thb-ics-s3-warning__title", `⚠️ ${t("icsBuiltinStatusMissing", "尚未配置思源 S3 同步")}`),
            el("div", "thb-ics-s3-warning__text", t("icsBuiltinNotConfigured", "当前思源工作空间尚未配置 S3 同步。请到 思源 设置 → 云端同步 → 云端存储服务 选择 S3，填写 Endpoint、Bucket、Region、AccessKey、SecretKey 并保存；回到这里点下方按钮重新读取，再保存并上传订阅。")),
        );
        const actions = el("div", "thb-ics-s3-warning__actions");
        const reloadBtn = el("button", "thb-btn thb-btn--soft", `🔄 ${t("icsRefreshS3", "重新读取思源 S3 配置")}`);
        reloadBtn.type = "button";
        reloadBtn.dataset.action = "ics-reload-s3";
        reloadBtn.disabled = icsState.busy;
        actions.append(reloadBtn);
        warn.append(actions, el("div", "thb-ics-field__hint", t("icsBuiltinRefreshHint", "思源尚未配置 S3 时不会报错，也不会生成订阅链接；配置完成后重新读取即可生效。")));
        builtinPanel.append(warn);
    }
    cloudCard.append(builtinPanel);

    /* ---------- 模式 B：自定义云存储（阿里云 OSS / 腾讯云 COS / S3 兼容） ---------- */
    const customPanel = el("div", "thb-ics-cloud-panel thb-ics-custom-panel");
    customPanel.dataset.cloudPanel = "custom";
    const serviceField = el("label", "thb-ics-field thb-ics-field--wide");
    serviceField.append(el("span", "thb-ics-field__label", t("icsCloudService", "服务类型")));
    const serviceSelect = document.createElement("select");
    serviceSelect.className = "b3-select thb-select";
    serviceSelect.dataset.icsField = "cloudService";
    const serviceOptions: [IcsCloudProvider, string][] = [
        ["aliyun", t("icsCloudServiceAliyun", "阿里云 OSS")],
        ["tencent", t("icsCloudServiceTencent", "腾讯云 COS")],
        ["s3", t("icsCloudServiceS3", "S3 兼容（AWS S3 / R2 / MinIO 等）")],
    ];
    for (const [value, label] of serviceOptions) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = label;
        serviceSelect.append(option);
    }
    serviceSelect.value = activeService;
    const serviceHint = el("span", "thb-ics-field__hint", "");
    serviceField.append(serviceSelect, serviceHint);
    customPanel.append(serviceField);

    const credentialPanel = (provider: IcsCloudProvider): HTMLElement => {
        const panel = el("div", "thb-ics-cloud-panel thb-ics-service-panel");
        panel.dataset.cloudServicePanel = provider;
        const cred = cloud[provider];
        const prefix = provider === "aliyun" ? "Aliyun" : provider === "tencent" ? "Tencent" : "S3";
        const grid = el("div", "thb-ics-grid thb-ics-grid--creds");
        const keyId = document.createElement("input");
        keyId.type = "text";
        keyId.className = "b3-text-field thb-input";
        keyId.dataset.icsField = `cloud${prefix}KeyId`;
        keyId.value = cred.accessKeyId;
        keyId.placeholder = provider === "aliyun"
            ? "LTAI..."
            : provider === "tencent"
                ? "AKID..."
                : "AKIA... 或兼容服务 Access Key";
        keyId.autocomplete = "off";
        keyId.spellcheck = false;

        const secret = document.createElement("input");
        secret.type = "password";
        secret.className = "b3-text-field thb-input";
        secret.dataset.icsField = `cloud${prefix}Secret`;
        secret.value = "";
        secret.placeholder = cred.secretKey
            ? t("icsCloudSecretSaved", "已保存，留空保持不变")
            : t("icsCloudSecretPlaceholder", "仅保存在本机插件设置中");
        secret.autocomplete = "new-password";
        secret.spellcheck = false;

        const bucket = document.createElement("input");
        bucket.type = "text";
        bucket.className = "b3-text-field thb-input";
        bucket.dataset.icsField = `cloud${prefix}Bucket`;
        bucket.value = cred.bucket;
        bucket.placeholder = provider === "tencent" ? "examplebucket-1250000000" : "my-bucket";
        bucket.autocomplete = "off";
        bucket.spellcheck = false;

        const region = document.createElement("input");
        region.type = "text";
        region.className = "b3-text-field thb-input";
        region.dataset.icsField = `cloud${prefix}Region`;
        region.value = cred.region;
        region.placeholder = provider === "aliyun" ? "cn-hangzhou" : provider === "tencent" ? "ap-shanghai" : "us-east-1";
        region.autocomplete = "off";
        region.spellcheck = false;

        const fields: HTMLElement[] = [
            field(t("icsCloudKeyId", "AccessKey ID"), keyId),
            field(
                t("icsCloudSecret", "AccessKey Secret"),
                secret,
                t("icsCloudSecretHint", "仅保存在当前思源工作空间的插件设置中，不会写入笔记正文。"),
            ),
            field(
                t("icsCloudBucket", "Bucket"),
                bucket,
                provider === "aliyun"
                    ? t("icsCloudBucketHintAliyun", "存储桶名称，如 my-bucket")
                    : provider === "tencent"
                        ? t("icsCloudBucketHintTencent", "存储桶名称（含 APPID），如 examplebucket-1250000000")
                        : t("icsCloudBucketHintS3", "存储桶名称，如 my-bucket"),
            ),
            field(
                t("icsCloudRegion", "Region"),
                region,
                provider === "aliyun"
                    ? t("icsCloudRegionHintAliyun", "如 cn-hangzhou（自动拼 oss-cn-hangzhou.aliyuncs.com）")
                    : provider === "tencent"
                        ? t("icsCloudRegionHintTencent", "如 ap-shanghai（自动拼 cos.ap-shanghai.myqcloud.com）")
                        : t("icsCloudRegionHintS3", "如 us-east-1；部分 S3 兼容服务可用 auto"),
            ),
        ];
        if (provider === "s3") {
            const endpoint = document.createElement("input");
            endpoint.type = "text";
            endpoint.className = "b3-text-field thb-input";
            endpoint.dataset.icsField = "cloudS3Endpoint";
            endpoint.value = cred.endpoint ?? "";
            endpoint.placeholder = "https://s3.us-east-1.amazonaws.com";
            endpoint.autocomplete = "off";
            endpoint.spellcheck = false;
            const endpointField = field(
                t("icsCloudEndpoint", "Endpoint"),
                endpoint,
                t("icsCloudEndpointHint", "S3 兼容服务地址，如 https://s3.us-east-1.amazonaws.com、R2 或 MinIO 地址。"),
            );
            endpointField.classList.add("thb-ics-field--wide");
            fields.push(endpointField);
        }
        grid.append(...fields);
        panel.append(grid);
        const noteText = provider === "aliyun"
            ? t("icsCloudNoteAliyun", "建议使用只有目标 Bucket 写权限的 RAM 子账号；需要公共读时保持下方「上传时设为公共读」开启，若存储桶开启了「阻止公共访问」，请关闭该开关并改用存储桶策略或 CDN 提供公网读。")
            : provider === "tencent"
                ? t("icsCloudNoteTencent", "建议使用只有目标 Bucket 写权限的 CAM 子账号；需要公共读时保持下方「上传时设为公共读」开启，若存储桶禁止公共读 ACL，请关闭该开关并改用存储桶策略或 CDN 提供公网读。")
                : t("icsCloudNoteS3", "建议使用只有目标 Bucket 读写权限的 AccessKey；开启「上传时设为公共读」会在对象上写入 x-amz-acl: public-read，若服务不支持 ACL 或已通过存储桶策略公开读，可关闭该开关。");
        const securityText = `🛡️ ${t("icsCloudSecurityNote", "AccessKey / SecretKey 只保存在当前思源工作空间的插件设置，不会写入笔记正文；建议使用仅拥有该 Bucket 写权限的子账号，不要使用主账号密钥。")}`;
        const noteBody = el("div", "thb-ics-cloud-note");
        noteBody.append(el("p", "", noteText), el("p", "", securityText));
        if (compact) {
            const fold = el("details", "thb-settings-fold thb-settings-fold--note thb-ics-service-note");
            fold.append(el("summary", "", t("icsCloudNoteSummary", "密钥与权限说明")), noteBody);
            panel.append(fold);
        } else {
            panel.append(noteBody);
        }
        return panel;
    };

    const servicePanels: HTMLElement[] = [
        credentialPanel("aliyun"),
        credentialPanel("tencent"),
        credentialPanel("s3"),
    ];
    customPanel.append(...servicePanels);
    cloudCard.append(customPanel);

    // 共用项：前缀、自定义访问域名、公共读
    const cloudShared = el("div", "thb-ics-cloud-shared");
    const sharedGrid = el("div", "thb-ics-grid thb-ics-grid--two");
    const prefixInput = document.createElement("input");
    prefixInput.type = "text";
    prefixInput.className = "b3-text-field thb-input";
    prefixInput.dataset.icsField = "cloudPrefix";
    prefixInput.value = cloud.prefix || "ics";
    prefixInput.placeholder = "ics";
    prefixInput.autocomplete = "off";
    prefixInput.spellcheck = false;

    const publicBaseInput = document.createElement("input");
    publicBaseInput.type = "text";
    publicBaseInput.className = "b3-text-field thb-input";
    publicBaseInput.dataset.icsField = "cloudPublicBase";
    publicBaseInput.value = cloud.publicBaseUrl;
    const updatePublicBasePlaceholder = (): void => {
        const mode = providerSelect.value as IcsStorageProvider;
        let base = "";
        if (mode === "builtin") {
            if (builtin?.configured) {
                base = s3ObjectBase({bucket: builtin.bucket, endpoint: builtin.endpoint, pathStyle: builtin.pathStyle});
            }
        } else {
            const service = serviceSelect.value as IcsCloudProvider;
            const prefix = service === "aliyun" ? "Aliyun" : service === "tencent" ? "Tencent" : "S3";
            const bucket = (cloudCard.querySelector(`[data-ics-field="cloud${prefix}Bucket"]`) as HTMLInputElement | null)?.value ?? "";
            const region = (cloudCard.querySelector(`[data-ics-field="cloud${prefix}Region"]`) as HTMLInputElement | null)?.value ?? "";
            const endpoint = service === "s3"
                ? (cloudCard.querySelector('[data-ics-field="cloudS3Endpoint"]') as HTMLInputElement | null)?.value ?? ""
                : "";
            const cred = {accessKeyId: "preview", secretKey: "preview", bucket, region, endpoint};
            if (isCloudCredentialReady(service, cred)) {
                base = service === "s3" ? s3ObjectBase(cred) : cloudEndpoint(service, bucket, region);
            }
        }
        publicBaseInput.placeholder = base
            ? fmt(t("icsCloudPublicBasePlaceholderAuto", "留空自动使用：{base}"), {base})
            : t("icsCloudPublicBasePlaceholder", "留空使用对象存储默认域名，如 https://cdn.example.com");
    };
    updatePublicBasePlaceholder();
    publicBaseInput.autocomplete = "off";
    publicBaseInput.spellcheck = false;

    sharedGrid.append(
        field(
            t("icsCloudPrefix", "对象键前缀"),
            prefixInput,
            t("icsCloudPrefixHint", "默认 ics；实际对象键为 <前缀>/task-habit-<令牌>.ics。"),
        ),
        field(
            t("icsCloudPublicBase", "自定义访问域名（可选）"),
            publicBaseInput,
            t("icsCloudPublicBaseHint", "绑定到存储桶根目录的 CDN / 自定义域名；留空自动使用对象存储默认域名。"),
        ),
    );
    cloudShared.append(sharedGrid);

    const cloudToggles = el("div", "thb-ics-toggles thb-ics-toggles--single");
    const publicReadRow = el("label", "thb-ics-toggle");
    const publicReadBox = document.createElement("input");
    publicReadBox.type = "checkbox";
    publicReadBox.dataset.icsField = "cloudPublicRead";
    publicReadBox.checked = cloud.publicRead;
    const publicReadCopy = el("span", "thb-ics-toggle__copy");
    publicReadCopy.append(
        el("span", "thb-ics-toggle__label", t("icsCloudPublicRead", "上传时设为公共读（public-read）")),
        el("span", "thb-ics-toggle__desc", t("icsCloudPublicReadDesc", "存储桶为私有读时开启；若桶/CDN 已公开可读或开启了阻止公共访问，可关闭。")),
    );
    publicReadRow.append(publicReadBox, publicReadCopy);
    cloudToggles.append(publicReadRow);
    cloudShared.append(cloudToggles);
    cloudCard.append(cloudShared);

    const serviceHints: Record<IcsCloudProvider, string> = {
        aliyun: t("icsCloudServiceHintAliyun", "自动拼接 https://<bucket>.oss-<region>.aliyuncs.com"),
        tencent: t("icsCloudServiceHintTencent", "自动拼接 https://<bucket>.cos.<region>.myqcloud.com"),
        s3: t("icsCloudServiceHintS3", "填写 Endpoint 与 Region，兼容 AWS S3、Cloudflare R2、MinIO 等"),
    };
    const syncServicePanels = (): void => {
        const active = serviceSelect.value as IcsCloudProvider;
        for (const panel of servicePanels) {
            panel.hidden = panel.dataset.cloudServicePanel !== active;
        }
        serviceHint.textContent = serviceHints[active] ?? "";
        updatePublicBasePlaceholder();
    };
    const syncProviderPanels = (): void => {
        const active = providerSelect.value as IcsStorageProvider;
        builtinPanel.hidden = active !== "builtin";
        customPanel.hidden = active !== "custom";
        syncServicePanels();
    };
    serviceSelect.addEventListener("change", syncServicePanels);
    providerSelect.addEventListener("change", syncProviderPanels);
    for (const name of ["cloudAliyunBucket", "cloudAliyunRegion", "cloudTencentBucket", "cloudTencentRegion", "cloudS3Bucket", "cloudS3Region", "cloudS3Endpoint"]) {
        cloudCard.querySelector(`[data-ics-field="${name}"]`)?.addEventListener("input", updatePublicBasePlaceholder);
    }
    syncProviderPanels();
    wrap.append(cloudCard);

    // 提醒设置
    const configCard = el("section", "thb-section thb-ics-card");
    configCard.append(sectionHeader(`⚙️ ${t("icsConfigTitle", "提醒设置")}`));
    configCard.append(el("div", "thb-section__hint", t("icsConfigDesc", "修改后点弹窗底部的「保存并上传订阅」，插件会立刻重写并上传订阅文件。")));
    const grid = el("div", "thb-ics-grid");

    const timeInput = document.createElement("input");
    timeInput.type = "time";
    timeInput.className = "b3-text-field thb-input";
    timeInput.dataset.icsField = "reminderTime";
    timeInput.value = ics.reminderTime;

    const leadSelect = document.createElement("select");
    leadSelect.className = "b3-select thb-select";
    leadSelect.dataset.icsField = "leadMinutes";
    const leadOptions: [number, string][] = [
        [0, t("icsLead0", "准点提醒")],
        [5, t("icsLead5", "提前 5 分钟")],
        [15, t("icsLead15", "提前 15 分钟")],
        [30, t("icsLead30", "提前 30 分钟")],
        [60, t("icsLead60", "提前 1 小时")],
        [120, t("icsLead120", "提前 2 小时")],
    ];
    for (const [value, label] of leadOptions) {
        const option = document.createElement("option");
        option.value = String(value);
        option.textContent = label;
        leadSelect.append(option);
    }
    leadSelect.value = String(ics.leadMinutes);

    const horizonSelect = document.createElement("select");
    horizonSelect.className = "b3-select thb-select";
    horizonSelect.dataset.icsField = "habitHorizonDays";
    const horizonLabel = (days: number): string => fmt(t("icsHorizonOption", "未来 {days} 天"), {days});
    const horizonValues = Array.from(new Set([7, 14, 30, 60, ics.habitHorizonDays]))
        .filter((days) => days >= 1 && days <= 60)
        .sort((a, b) => a - b);
    for (const days of horizonValues) {
        const option = document.createElement("option");
        option.value = String(days);
        option.textContent = horizonLabel(days);
        horizonSelect.append(option);
    }
    horizonSelect.value = String(ics.habitHorizonDays);

    grid.append(
        field(t("icsReminderTime", "每天提醒时间"), timeInput),
        field(t("icsLead", "提前提醒"), leadSelect),
        field(t("icsHorizon", "习惯生成天数"), horizonSelect, t("icsHorizonHint", "只影响习惯打卡，任务截止提醒始终包含。")),
    );
    configCard.append(grid);

    const toggles = el("div", "thb-ics-toggles");
    const toggle = (key: "includeTasks" | "includeHabits" | "autoUploadEnabled", label: string, desc: string): HTMLElement => {
        const row = el("label", "thb-ics-toggle");
        const box = document.createElement("input");
        box.type = "checkbox";
        box.dataset.icsField = key;
        box.checked = ics[key];
        const copy = el("span", "thb-ics-toggle__copy");
        copy.append(el("span", "thb-ics-toggle__label", label), el("span", "thb-ics-toggle__desc", desc));
        row.append(box, copy);
        return row;
    };
    toggles.append(
        toggle("includeTasks", t("icsIncludeTasks", "任务截止提醒"), t("icsIncludeTasksDesc", "待办任务在截止日提醒，已逾期任务改为今天提醒。")),
        toggle("includeHabits", t("icsIncludeHabits", "习惯打卡提醒"), t("icsIncludeHabitsDesc", "只给需要打卡的日子生成提醒，已打卡、跳过或暂停的日期会自动排除。")),
    );
    configCard.append(toggles);

    // 定时自动上传（v0.28）
    const autoUploadBox = el("div", "thb-ics-auto");
    if (!ics.autoUploadEnabled) {
        autoUploadBox.classList.add("is-off");
    }
    const autoUploadToggle = toggle(
        "autoUploadEnabled",
        t("icsAutoUploadEnabled", "定时自动上传"),
        t("icsAutoUploadEnabledDesc", "按设定间隔自动重新生成并上传订阅文件，即使内容没有变化也会刷新公网链接。"),
    );
    const autoUploadCheckbox = autoUploadToggle.querySelector<HTMLInputElement>('input[type="checkbox"]') as HTMLInputElement;
    const intervalSelect = document.createElement("select");
    intervalSelect.className = "b3-select thb-select";
    intervalSelect.dataset.icsField = "autoUploadIntervalMinutes";
    const autoIntervalLabel = (minutes: number): string => {
        if (minutes === 15) return t("icsAutoEvery15", "每 15 分钟");
        if (minutes === 30) return t("icsAutoEvery30", "每 30 分钟");
        if (minutes === 60) return t("icsAutoEvery60", "每小时");
        if (minutes === 180) return t("icsAutoEvery180", "每 3 小时");
        if (minutes === 360) return t("icsAutoEvery360", "每 6 小时");
        if (minutes === 720) return t("icsAutoEvery720", "每 12 小时");
        if (minutes === 1440) return t("icsAutoEvery1440", "每天");
        return fmt(t("icsAutoEveryMinutes", "每 {minutes} 分钟"), {minutes: String(minutes)});
    };
    const autoIntervalValues = Array.from(new Set([...ICS_AUTO_UPLOAD_INTERVAL_OPTIONS, ics.autoUploadIntervalMinutes]))
        .filter((minutes) => Number.isFinite(minutes) && minutes >= 1)
        .sort((a, b) => a - b);
    for (const minutes of autoIntervalValues) {
        const option = document.createElement("option");
        option.value = String(minutes);
        option.textContent = autoIntervalLabel(minutes);
        intervalSelect.append(option);
    }
    intervalSelect.value = String(ics.autoUploadIntervalMinutes);
    intervalSelect.disabled = !ics.autoUploadEnabled;
    const autoUploadMeta = el("div", "thb-ics-auto__meta");
    const autoUploadMetaText = (enabled: boolean): string => {
        if (!enabled) {
            return t("icsAutoUploadOff", "已关闭定时自动上传");
        }
        if (!status?.nextAutoUploadAt) {
            return t("icsAutoUploadPending", "保存后按新的间隔重新计时");
        }
        return fmt(t("icsAutoUploadNext", "下次自动上传约 {time}"), {
            time: formatIcsUpdatedAt(status.nextAutoUploadAt, "—"),
        });
    };
    autoUploadMeta.textContent = autoUploadMetaText(ics.autoUploadEnabled);
    autoUploadCheckbox.addEventListener("change", () => {
        intervalSelect.disabled = !autoUploadCheckbox.checked;
        autoUploadBox.classList.toggle("is-off", !autoUploadCheckbox.checked);
        autoUploadMeta.textContent = autoUploadMetaText(autoUploadCheckbox.checked);
    });
    const autoUploadRow = el("div", "thb-ics-auto__row");
    autoUploadRow.append(
        field(t("icsAutoUploadInterval", "自动上传间隔"), intervalSelect),
        autoUploadMeta,
    );
    autoUploadBox.append(autoUploadToggle, autoUploadRow);
    configCard.append(autoUploadBox);

    const configActions = el("div", "thb-ics-actions");
    if (!compact) {
        const saveBtn = el("button", "thb-btn thb-btn--primary", `💾 ${t("icsSave", "保存并上传订阅")}`);
        saveBtn.type = "button";
        saveBtn.dataset.action = "ics-save";
        saveBtn.disabled = icsState.busy;
        configActions.append(saveBtn);
    }
    const refreshBtn = el("button", "thb-btn thb-btn--soft", `🔄 ${t("icsRefresh", "立即刷新")}`);
    refreshBtn.type = "button";
    refreshBtn.dataset.action = "ics-refresh";
    refreshBtn.disabled = icsState.busy;
    configActions.append(refreshBtn);
    if (icsState.busy) {
        const busy = el("span", "thb-ics-busy");
        busy.append(el("span", "thb-spinner"), document.createTextNode(t("icsGenerating", "正在生成并上传订阅文件…")));
        configActions.append(busy);
    } else {
        configActions.append(el("span", "thb-form-hint", t("icsRefreshHint", "任务或习惯变化后会自动重新上传；开启定时自动上传后会按间隔刷新链接。")));
    }
    configCard.append(configActions);
    const errorText = icsState.error || status?.error;
    if (errorText) {
        configCard.append(el("div", "thb-ics-error", `⚠️ ${errorText}`));
    }
    wrap.append(configCard);

    // 订阅链接
    const linkCard = el("section", "thb-section thb-ics-card thb-ics-link-card");
    const linkBadge = cloudReady && status?.link
        ? el("span", "thb-ics-link-badge", `☁️ ${providerLabel(activeMode, activeService)}`)
        : undefined;
    linkCard.append(sectionHeader(`🔗 ${t("icsLinkTitle", "公网订阅链接")}`, undefined, linkBadge));
    if (status?.link) {
        if (cloudReady) {
            const bucket = activeMode === "builtin" ? (builtin?.bucket ?? "") : cloud[activeService].bucket;
            linkCard.append(el(
                "div",
                "thb-ics-link-meta",
                fmt(t("icsCloudLinkMeta", "已上传到 {provider} · Bucket：{bucket}（对象键：{key}）"), {
                    provider: providerLabel(activeMode, activeService),
                    bucket: bucket || "—",
                    key: buildCloudPreviewKey(cloud.prefix, ics.token),
                }),
            ));
        }
        const linkBox = el("div", "thb-ics-linkbox");
        const linkInput = document.createElement("input");
        linkInput.type = "text";
        linkInput.readOnly = true;
        linkInput.className = "b3-text-field thb-input thb-ics-linkbox__input";
        linkInput.value = status.link;
        linkInput.spellcheck = false;
        linkInput.addEventListener("focus", () => linkInput.select());
        const copyBtn = el("button", "thb-mini-btn thb-ics-linkbox__copy", `📋 ${t("icsCopy", "复制链接")}`);
        copyBtn.type = "button";
        copyBtn.dataset.action = "ics-copy";
        const copyWebcalBtn = el("button", "thb-mini-btn thb-ics-linkbox__copy", `🍎 ${t("icsCopyWebcal", "复制 webcal")}`);
        copyWebcalBtn.type = "button";
        copyWebcalBtn.dataset.action = "ics-copy-webcal";
        linkBox.append(linkInput, copyBtn, copyWebcalBtn);
        linkCard.append(linkBox);

        const linkActions = el("div", "thb-ics-link-actions");
        const openLink = el("a", "thb-btn thb-btn--soft", `↗ ${t("icsOpen", "打开链接")}`) as HTMLAnchorElement;
        openLink.href = status.link;
        openLink.target = "_blank";
        openLink.rel = "noopener";
        const downloadLink = el("a", "thb-btn thb-btn--soft", `⬇ ${t("icsDownload", "下载 .ics 文件")}`) as HTMLAnchorElement;
        downloadLink.href = status.link;
        downloadLink.download = "task-habit.ics";
        linkActions.append(openLink, downloadLink);
        linkCard.append(linkActions);
    } else {
        const emptyText = cloudReady
            ? t("icsCloudNotUploaded", "尚未上传成功：请查看上方提示后点「保存并上传订阅」重试。")
            : activeMode === "builtin"
                ? t("icsBuiltinNoLink", "还没有生成公网订阅链接，请先在思源中配置 S3 同步并点「保存并上传订阅」。")
                : t("icsCloudNoLink", "还没有生成公网订阅链接，请先填写自定义云存储配置并点「保存并上传订阅」。");
        linkCard.append(el("div", "thb-inline-empty", emptyText));
    }
    wrap.append(linkCard);

    // 使用说明（设置弹窗内折叠，降低视觉噪音）
    const guide = el("section", "thb-section thb-ics-card thb-ics-guide");
    if (!compact) {
        guide.append(sectionHeader(`📱 ${t("icsGuideTitle", "手机怎么订阅")}`));
    }
    const steps: [string, string][] = [
        ["1", t("icsStep1", "思源内置 S3（推荐）：在 思源 设置 → 云端同步 → 云端存储服务 选择 S3 并保存，回到本插件点「保存并上传订阅」即可，无需重复填写密钥。自定义云存储：在阿里云 OSS / 腾讯云 COS / S3 兼容服务创建存储桶，填写 AccessKey、Bucket、Region（S3 还需 Endpoint）。")],
        ["2", t("icsStep2", "保存后插件会通过思源内核把 .ics 上传到对象存储，并生成公网 HTTPS 链接。复制链接到手机日历：iPhone 打开「日历 → 日历账户 → 添加日历账户 → 其他 → 添加已订阅的日历」；Android 选择「通过网址订阅」或下载 .ics 导入。")],
        ["3", t("icsStep3", "任务或习惯变化后插件会自动重新上传；手机按系统日历频率拉取。若使用 CDN 或自定义域名，请把映射到存储桶根目录的地址填到「自定义访问域名」。")],
    ];
    const stepList = el("ol", "thb-ics-steps");
    for (const [number, text] of steps) {
        const item = el("li", "thb-ics-step");
        item.append(el("span", "thb-ics-step__num", number), el("span", "thb-ics-step__text", text));
        stepList.append(item);
    }
    guide.append(stepList);
    guide.append(el("div", "thb-ics-privacy", `🔒 ${t("icsPrivacyNote", "订阅文件会公开托管在你的对象存储上（文件名带随机令牌），请勿公开分享链接；拿到链接的人可以查看事件标题、时间、标签与来源文档名等摘要信息，但看不到笔记正文。思源内置 S3 使用当前工作空间的 S3 同步配置，不复制密钥；自定义云存储的 AccessKey / SecretKey 只保存在当前思源工作空间的插件设置中。")}`));
    if (compact) {
        const fold = el("details", "thb-settings-fold thb-settings-guide");
        fold.append(
            el("summary", "", `📱 ${t("icsGuideFold", "手机怎么订阅（3 步）")}`),
            stepList,
            guide.querySelector(".thb-ics-privacy") as HTMLElement,
        );
        wrap.append(fold);
    } else {
        wrap.append(guide);
    }

    return wrap;
};

/* ------------------------------------------------------------------ */
/* 开放接口（MCP / JSON-RPC / HTTP）                                    */
/* ------------------------------------------------------------------ */

const OPEN_ACTION_DESC_KEYS: Record<OpenAction, [string, string]> = {
    overview: ["openApiActOverview", "概览：待办、逾期、今日习惯统计"],
    list: ["openApiActList", "筛选任务与习惯（kind / status / tag / query / limit）"],
    get: ["openApiActGet", "按块 ID 或唯一前缀读取单条记录"],
    create: ["openApiActCreate", "新建任务或习惯，可写入指定文档或收件箱"],
    update: ["openApiActUpdate", "修改标题、截止日、优先级、耗时、标签、子任务、重复与目标"],
    complete: ["openApiActComplete", "标记完成（一次性任务 / 重复任务今日 / 习惯打卡）"],
    uncomplete: ["openApiActUncomplete", "取消完成（任务恢复待办 / 撤销今日打卡）"],
    checkin: ["openApiActCheckin", "习惯打卡（等价于 complete，幂等）"],
    uncheckin: ["openApiActUncheckin", "取消今日习惯打卡"],
    set_status: ["openApiActSetStatus", "设置一次性任务状态：todo / doing / done / cancelled"],
    postpone: ["openApiActPostpone", "延期：day / week / month 或指定日期 YYYY-MM-DD"],
    skip: ["openApiActSkip", "跳过当前这一期（重复任务）或今日习惯"],
    unskip: ["openApiActUnskip", "取消跳过（习惯今日 / 重复任务最近一次）"],
    pause: ["openApiActPause", "暂停习惯：暂停期间不算缺卡、不破连续"],
    resume: ["openApiActResume", "恢复暂停的习惯"],
    set_value: ["openApiActSetValue", "设置数量型习惯今日实际值，达标自动打卡"],
    bump_value: ["openApiActBumpValue", "按步长增减数量型习惯今日进度（direction=1 / -1）"],
    delete: ["openApiActDelete", "删除任务/习惯块（破坏性操作，必须传 confirm:true）"],
};

export const buildOpenApi = (host: ExtHost): HTMLElement => {
    const {t, openApiState} = host;
    const state = openApiState.status;
    const wrap = el("div", "thb-openapi");
    const rawOrigin = typeof window !== "undefined" ? window.location.origin : "";
    const origin = /^https?:\/\//i.test(rawOrigin) ? rawOrigin : "http://127.0.0.1:6806";
    const mcpUrl = `${origin}/mcp`;
    const rpcUrl = `${origin}/api/plugin/rpc/task-habit-block`;
    const restBase = `${origin}/plugin/private/${"task-habit-block"}/api`;
    const tokenPlaceholder = t("openApiTokenPlaceholder", "<你的思源 API Token>");
    const toolName = state?.toolName || "plugin__task-habit-block__task_habit__<hash>";
    const mcpConfig = JSON.stringify({
        mcpServers: {
            "siyuan-task-habit": {
                type: "http",
                url: mcpUrl,
                headers: {Authorization: `Token ${tokenPlaceholder}`},
            },
        },
    }, null, 2);
    const rpcSample = [
        `curl -X POST "${rpcUrl}" \\`,
        `  -H "Content-Type: application/json" \\`,
        `  -H "Authorization: Token ${tokenPlaceholder}" \\`,
        `  -d '${JSON.stringify({jsonrpc: "2.0", id: 1, method: "taskHabit.operate", params: {action: "list", status: "today"}})}'`,
    ].join("\n");
    const restSample = [
        `curl -X POST "${restBase}/operate" \\`,
        `  -H "Authorization: Token ${tokenPlaceholder}" \\`,
        `  -H "Content-Type: application/json" \\`,
        `  -d '${JSON.stringify({action: "create", kind: "task", title: "整理周报", due: "2026-12-31", priority: 2, tags: ["工作"]})}'`,
    ].join("\n");

    const hiddenSources: HTMLTextAreaElement[] = [];
    const addSource = (key: string, value: string): void => {
        const source = document.createElement("textarea");
        source.className = "thb-openapi-copy-src";
        source.dataset.copyKey = key;
        source.hidden = true;
        source.value = value;
        hiddenSources.push(source);
    };
    addSource("mcp-url", mcpUrl);
    addSource("mcp-config", mcpConfig);
    addSource("tool", state?.toolName || "");
    addSource("rpc-url", rpcUrl);
    addSource("rpc-sample", rpcSample);
    addSource("rest-url", `${restBase}/operate`);
    addSource("curl", restSample);

    const copyButton = (
        key: string,
        label: string,
        copiedMessage: string,
        className = "thb-mini-btn thb-openapi-copy",
    ): HTMLButtonElement => {
        const button = el("button", className, `📋 ${label}`);
        button.type = "button";
        button.dataset.action = "openapi-copy";
        button.dataset.copyKey = key;
        button.dataset.copyMessage = copiedMessage;
        return button;
    };

    const endpointRow = (label: string, value: string, copyKey: string, copiedMessage: string, hint = ""): HTMLElement => {
        const row = el("div", "thb-openapi-endpoint");
        const head = el("div", "thb-openapi-endpoint__head");
        head.append(el("span", "thb-openapi-endpoint__label", label));
        if (copyKey) {
            head.append(copyButton(copyKey, t("openApiCopy", "复制"), copiedMessage));
        }
        const code = el("code", "thb-openapi-endpoint__value", value);
        row.append(head, code);
        if (hint) {
            row.append(el("div", "thb-openapi-endpoint__hint", hint));
        }
        return row;
    };

    const codeBox = (text: string, copyKey: string, copiedMessage: string): HTMLElement => {
        const box = el("div", "thb-openapi-codebox");
        box.append(el("pre", "thb-openapi-code", text));
        box.append(copyButton(copyKey, t("openApiCopy", "复制"), copiedMessage, "thb-mini-btn thb-openapi-codebox__copy"));
        return box;
    };

    // 顶部概览
    const hero = el("section", "thb-section thb-ics-hero thb-openapi-hero");
    const heroHead = el("div", "thb-ics-hero__head");
    const heroLeft = el("div", "thb-ics-hero__copy");
    heroLeft.append(el("div", "thb-ics-hero__eyebrow", `🔌 ${t("openApiEyebrow", "开放接口 · MCP / JSON-RPC / HTTP")}`));
    heroLeft.append(el("div", "thb-ics-hero__title", t("openApiTitle", "让思源 AI 与外部智能体直接操作任务与习惯")));
    heroLeft.append(el("div", "thb-ics-hero__desc", t("openApiDesc", "通过思源内核插件注册统一工具：思源内置智能体可直接调用；Zcode、Cursor、Cherry Studio 等支持 MCP 的客户端连接思源 /mcp 即可读取任务与习惯、创建、完成、打卡、延期、跳过、暂停与记录数量进度。")));
    const statusGroup = el("div", "thb-openapi-hero__status");
    let badgeText: string;
    let badgeClass = "";
    if (openApiState.loading) {
        badgeText = `⏳ ${t("openApiChecking", "正在检测内核接口…")}`;
        badgeClass = " is-checking";
    } else if (state?.running) {
        badgeText = `● ${t("openApiReady", "内核接口已就绪")}`;
        badgeClass = " is-live";
    } else {
        badgeText = `○ ${t("openApiNotLoaded", "内核接口未加载")}`;
        badgeClass = " is-offline";
    }
    const liveBadge = el("span", `thb-ics-hero__badge thb-openapi-badge${badgeClass}`, badgeText);
    const refreshBtn = el("button", "thb-mini-btn thb-openapi-refresh", `↻ ${t("openApiRefresh", "重新检测")}`);
    refreshBtn.type = "button";
    refreshBtn.dataset.action = "openapi-refresh";
    statusGroup.append(liveBadge, refreshBtn);
    heroHead.append(heroLeft, statusGroup);
    hero.append(heroHead);

    const facts = el("div", "thb-ics-facts");
    const fact = (label: string, value: string, extraClass = ""): HTMLElement => {
        const box = el("div", `thb-ics-fact${extraClass ? ` ${extraClass}` : ""}`);
        box.append(el("div", "thb-ics-fact__value", value), el("div", "thb-ics-fact__label", label));
        return box;
    };
    facts.append(
        fact(t("openApiFactTool", "智能体工具"), "1", "is-task"),
        fact(t("openApiFactActions", "可用动作"), String(OPEN_ACTION_NAMES.length), "is-habit"),
        fact(t("openApiFactRpc", "RPC 方法"), "4"),
        fact(t("openApiFactAuth", "鉴权方式"), t("openApiFactAuthValue", "思源 API Token")),
    );
    hero.append(facts);
    if (!openApiState.loading && !state?.running) {
        hero.append(el("div", "thb-openapi-offline-note", `⚠️ ${t("openApiOfflineHint", "内核接口尚未加载：请确认插件已启用，然后重启思源（或切换一次插件开关）使 kernel.js 生效。")}`));
    }
    wrap.append(hero);

    // MCP 接入
    const mcpCard = el("section", "thb-section thb-ics-card thb-openapi-card");
    mcpCard.append(sectionHeader(`🧠 ${t("openApiMcpTitle", "MCP 接入 · 思源智能体 / Zcode 等")}`));
    mcpCard.append(el("div", "thb-section__hint", t("openApiMcpHint", "思源内置智能体无需额外配置，会自动发现插件工具。外部 MCP 客户端（Zcode、Cursor、Cherry Studio、Claude Code 等）把下面的 Streamable HTTP 服务加入 mcpServers 即可。")));
    mcpCard.append(endpointRow(t("openApiMcpEndpoint", "MCP 服务地址"), mcpUrl, "mcp-url", t("openApiCopiedMcpUrl", "已复制 MCP 地址")));
    const toolHint = state?.running
        ? t("openApiToolNameHint", "当前已注册的完整工具名。不同客户端可能会在名称前加前缀，以 tools/list 返回为准。")
        : t("openApiToolNameUnknown", "接口就绪后会显示完整工具名；现在可先复制下方配置，重启思源后再回来查看。");
    const toolRow = endpointRow(t("openApiToolName", "工具名称"), toolName, state?.toolName ? "tool" : "", t("openApiCopiedTool", "已复制工具名"), toolHint);
    mcpCard.append(toolRow);
    mcpCard.append(codeBox(mcpConfig, "mcp-config", t("openApiCopiedMcpConfig", "已复制 MCP 配置")));
    mcpCard.append(el("div", "thb-openapi-note", `💡 ${t("openApiMcpNote", "本机访问且未开启锁屏密码时可省略 Authorization；开启访问授权或从其他设备访问时，请把占位符替换为思源 API Token（设置 → 关于 → API token）。不同客户端字段名可能是 type:\"http\" 或 transport:\"streamableHttp\"，核心是 URL 与 Authorization 请求头。")}`));
    wrap.append(mcpCard);

    // JSON-RPC
    const rpcCard = el("section", "thb-section thb-ics-card thb-openapi-card");
    rpcCard.append(sectionHeader(`🧩 ${t("openApiRpcTitle", "JSON-RPC 接口")}`));
    rpcCard.append(el("div", "thb-section__hint", t("openApiRpcHint", "思源插件 RPC 入口：适合脚本、自建 Agent，或用一条长连接调用多个动作的客户端。支持 HTTP POST 与 WebSocket /ws/plugin/rpc/task-habit-block。")));
    rpcCard.append(endpointRow(t("openApiRpcEndpoint", "RPC 地址"), rpcUrl, "rpc-url", t("openApiCopiedRpcUrl", "已复制 RPC 地址")));
    const methodChips = el("div", "thb-openapi-methods");
    for (const method of ["taskHabit.list", "taskHabit.get", "taskHabit.overview", "taskHabit.operate"]) {
        methodChips.append(el("code", "thb-openapi-chip", method));
    }
    rpcCard.append(methodChips);
    rpcCard.append(codeBox(rpcSample, "rpc-sample", t("openApiCopiedRpcSample", "已复制 RPC 示例")));
    wrap.append(rpcCard);

    // 私有 HTTP
    const restCard = el("section", "thb-section thb-ics-card thb-openapi-card");
    restCard.append(sectionHeader(`🌐 ${t("openApiRestTitle", "HTTP 接口")}`));
    restCard.append(el("div", "thb-section__hint", t("openApiRestHint", "私有插件端点，由思源内核校验登录态与管理员角色。请求体与 MCP 工具参数完全一致，适合快捷指令、Webhook、脚本或任意 HTTP 客户端。")));
    const restList = el("div", "thb-openapi-rest-list");
    restList.append(
        endpointRow("GET  /api/health", `${restBase}/health`, "", "", t("openApiRestHealthHint", "检测接口状态、插件版本、工具名与动作列表。")),
        endpointRow("GET  /api/catalog", `${restBase}/catalog`, "", "", t("openApiRestCatalogHint", "获取工具描述、完整 JSON Schema、动作清单与 RPC 方法。")),
        endpointRow("POST /api/operate", `${restBase}/operate`, "rest-url", t("openApiCopiedRestUrl", "已复制 HTTP 地址"), t("openApiRestOperateHint", "执行任意动作：请求体是 JSON 对象，至少包含 action 字段。")),
    );
    restCard.append(restList);
    restCard.append(codeBox(restSample, "curl", t("openApiCopiedCurl", "已复制 curl 示例")));
    wrap.append(restCard);

    // 动作清单
    const actionsCard = el("section", "thb-section thb-ics-card thb-openapi-card thb-openapi-actions-card");
    const actionBadge = el("span", "thb-openapi-count", String(OPEN_ACTION_NAMES.length));
    actionsCard.append(sectionHeader(`📚 ${t("openApiActionsTitle", "支持的动作")}`, undefined, actionBadge));
    const legend = el("div", "thb-openapi-legend");
    legend.append(
        el("span", "thb-openapi-legend__item is-read", t("openApiGroupRead", "只读")),
        el("span", "thb-openapi-legend__item is-write", t("openApiGroupWrite", "写入")),
        el("span", "thb-openapi-legend__item is-danger", t("openApiGroupDanger", "高风险 · 需确认")),
    );
    actionsCard.append(legend);
    const actionGrid = el("div", "thb-openapi-action-grid");
    const groupNames: Record<string, string> = {
        read: t("openApiGroupRead", "只读"),
        write: t("openApiGroupWrite", "写入"),
        danger: t("openApiGroupDanger", "高风险 · 需确认"),
    };
    for (const action of OPEN_ACTIONS) {
        const [key, fallback] = OPEN_ACTION_DESC_KEYS[action.name];
        const cell = el("div", `thb-openapi-action is-${action.group}`);
        const top = el("div", "thb-openapi-action__top");
        top.append(el("code", "thb-openapi-action__name", action.name));
        top.append(el("span", `thb-openapi-action__tag is-${action.group}`, groupNames[action.group]));
        cell.append(top, el("div", "thb-openapi-action__desc", t(key, fallback)));
        actionGrid.append(cell);
    }
    actionsCard.append(actionGrid);
    wrap.append(actionsCard);

    // 接入步骤与安全提示
    const guide = el("section", "thb-section thb-ics-card thb-openapi-card thb-openapi-guide");
    guide.append(sectionHeader(`🛟 ${t("openApiGuideTitle", "接入示例与安全提示")}`));
    const steps: [string, string][] = [
        ["1", t("openApiStep1", "思源智能体：直接在对话里说「看看今天有哪些任务和习惯要完成，把‘写周报’延期到明天」，智能体会自动发现并调用该工具，无需任何配置。")],
        ["2", t("openApiStep2", "Zcode / 外部 MCP 客户端：在 MCP 设置里添加 HTTP 服务 http://127.0.0.1:6806/mcp；如开启访问授权，在请求头加 Authorization: Token <你的思源 API Token>。")],
        ["3", t("openApiStep3", "脚本 / 自建 Agent：POST /plugin/private/task-habit-block/api/operate，JSON 请求体与 MCP 工具参数完全一致，例如 {\"action\":\"list\",\"status\":\"today\"}；也可以调用 JSON-RPC taskHabit.* 方法。")],
    ];
    const stepList = el("ol", "thb-ics-steps");
    for (const [number, text] of steps) {
        const item = el("li", "thb-ics-step");
        item.append(el("span", "thb-ics-step__num", number), el("span", "thb-ics-step__text", text));
        stepList.append(item);
    }
    guide.append(stepList);
    guide.append(el("div", "thb-ics-privacy", `🛡️ ${t("openApiSafety", "接口与总览面板共用同一批思源自定义块，写入会立即同步到面板与日历订阅。delete 需要显式传 confirm:true；API Token 只保存在你的思源设置与客户端配置中，请勿写进笔记或公开分享。")}`));
    wrap.append(guide);

    wrap.append(...hiddenSources);
    return wrap;
};

const buildCloudPreviewKey = (prefix: string, token: string): string => {
    const clean = (prefix || "ics").replace(/^\/+|\/+$/g, "") || "ics";
    return `${clean}/task-habit-${token || "<token>"}.ics`;
};

/* ------------------------------------------------------------------ */
/* 快速新增弹窗                                                        */
/* ------------------------------------------------------------------ */

const REPEAT_WEEKDAY_CN = ["一", "二", "三", "四", "五", "六", "日"];

/** 把重复规则编码成下拉框值，便于“智能识别日期”自动选中。 */
export const encodeRepeatValue = (rule: ThRepeat): string => {
    if (rule.freq === "daily") {
        return "daily";
    }
    if (rule.freq === "weekly") {
        const days = [...new Set(rule.weekdays ?? [])].filter((day) => day >= 1 && day <= 7).sort((a, b) => a - b);
        return days.length > 0 ? `weekly:${days.join(",")}` : "weekly";
    }
    if (rule.freq === "monthly") {
        return rule.day ? `monthly:${rule.day}` : "monthly";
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
    if (value === "monthly") {
        return t("repeatMonthly", "每月");
    }
    if (value.startsWith("monthly:")) {
        const day = Number(value.slice("monthly:".length));
        return day >= 1 && day <= 31
            ? `${t("repeatMonthly", "每月")}${day}${t("repeatDaySuffix", "号")}`
            : t("repeatMonthly", "每月");
    }
    return value;
};

export const setRepeatSelectValue = (select: HTMLSelectElement, rule: ThRepeat | null | undefined, t: TFunc): void => {
    const value = rule ? encodeRepeatValue(rule) : "";
    const existing = [...select.options].find((option) => option.value === value);
    if (!existing) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = repeatSelectLabel(value, t);
        select.append(option);
    }
    select.value = value;
};

/** 插件内统一的下拉选择控件（替代原生 select，避免思源 base-select 的蓝色描边和原生弹层）。 */
export const setPickerValue = (root: HTMLElement | null, value: string, label?: string): void => {
    if (!root) {
        return;
    }
    const input = root.querySelector<HTMLInputElement>('input[type="hidden"]');
    const menu = root.querySelector<HTMLElement>(".thb-pick__menu");
    if (!input || !menu) {
        return;
    }
    input.value = value;
    let target = Array.from(menu.querySelectorAll<HTMLButtonElement>("[data-pick-value]"))
        .find((item) => (item.dataset.pickValue ?? "") === value);
    if (!target) {
        const btn = el("button", "thb-pick__item", label ?? value);
        btn.type = "button";
        btn.dataset.pickValue = value;
        menu.append(btn);
        target = btn;
    }
    menu.querySelectorAll<HTMLElement>("[data-pick-value]").forEach((item) => {
        item.classList.toggle("is-active", item === target);
    });
    const labelEl = root.querySelector<HTMLElement>(".thb-pick__label");
    if (labelEl) {
        labelEl.textContent = target.textContent || label || value;
    }
};

/** 构建一个与弹窗风格一致的自定义下拉选择器，返回值通过隐藏 input[data-qa-field] 读取。 */
export const buildPicker = (field: string, options: [string, string][], initialValue: string = ""): HTMLElement => {
    const root = el("details", "thb-pick");
    root.dataset.picker = field;
    const summary = el("summary", "thb-pick__btn");
    summary.append(el("span", "thb-pick__label"), el("span", "thb-pick__caret", "▾"));
    const menu = el("div", "thb-pick__menu");
    const input = document.createElement("input");
    input.type = "hidden";
    input.dataset.qaField = field;
    input.value = initialValue;
    for (const [value, label] of options) {
        const item = el("button", "thb-pick__item", label);
        item.type = "button";
        item.dataset.pickValue = value;
        menu.append(item);
    }
    menu.addEventListener("click", (event) => {
        const item = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>("[data-pick-value]");
        if (!item) {
            return;
        }
        setPickerValue(root, item.dataset.pickValue ?? "");
        root.removeAttribute("open");
    });
    root.append(summary, menu, input);
    setPickerValue(root, initialValue);
    return root;
};

/** 把下拉框值还原成重复规则；返回 undefined 表示保持原规则不变（编辑高级重复规则时）。 */
export const decodeRepeatSelectValue = (value: string, due?: string): ThRepeat | null | undefined => {
    if (!value) {
        return null;
    }
    if (value === "keep") {
        return undefined;
    }
    if (value === "daily") {
        return {freq: "daily", interval: 1};
    }
    const dueDate = due && /^\d{4}-\d{2}-\d{2}$/.test(due) ? new Date(`${due}T00:00:00`) : new Date();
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
    if (value === "monthly" || value.startsWith("monthly:")) {
        const parsed = value.startsWith("monthly:") ? Number(value.slice("monthly:".length)) : dueDate.getDate();
        const day = Math.min(31, Math.max(1, Number.isFinite(parsed) ? parsed : dueDate.getDate()));
        return {freq: "monthly", interval: 1, day};
    }
    return null;
};

export const buildQuickAdd = (host: ExtHost): HTMLElement => {
    const {t} = host;
    const editRow = host.quickEditRow;
    const overlay = el("div", `thb-modal${editRow ? " thb-quickadd--edit" : ""}`);
    overlay.dataset.action = "quick-backdrop";
    const panel = el("div", "thb-modal__panel");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");

    const head = el("div", "thb-modal__head");
    const editKindText = host.quickAddKind === "habit" ? t("habit", "习惯") : t("task", "任务");
    const title = el("div", "thb-modal__title", editRow
        ? `✎ ${t("editRowTitle", "编辑{kind}").replace("{kind}", editKindText)}`
        : `＋ ${t("quickAddTitle", "快速新增")}`);
    const close = el("button", "thb-card__edit", "×");
    close.type = "button";
    close.dataset.action = "quick-close";
    close.title = t("close", "关闭");
    head.append(title, close);
    panel.append(head);

    const kindSeg = el("div", "thb-seg thb-seg--editor thb-modal__kind");
    kindSeg.hidden = Boolean(editRow);
    for (const kind of ["task", "habit"] as const) {
        const btn = el("button", `thb-seg__btn${kind === host.quickAddKind ? " is-active" : ""}`, kind === "habit" ? t("habit", "习惯") : t("task", "任务"));
        btn.type = "button";
        btn.dataset.action = "quick-kind";
        btn.dataset.kind = kind;
        kindSeg.append(btn);
    }
    panel.append(kindSeg);

    const form = el("div", "thb-modal__form");
    const titleRow = el("label", "thb-form-row");
    const titleInput = document.createElement("input");
    titleInput.type = "text";
    titleInput.className = "b3-text-field thb-input thb-input--title";
    titleInput.dataset.qaField = "title";
    titleInput.placeholder = t("quickAddPlaceholder", "要做什么？");
    titleRow.append(titleInput);
    form.append(titleRow);

    const taskGroup = el("div", "thb-modal__group");
    taskGroup.dataset.qaGroup = "task";
    taskGroup.hidden = host.quickAddKind !== "task";
    const taskGrid = el("div", "thb-form-grid thb-quickadd__grid");
    const dueRow = el("label", "thb-form-row");
    const dueInput = document.createElement("input");
    dueInput.type = "date";
    dueInput.className = "thb-input thb-input--date";
    dueInput.dataset.qaField = "due";
    dueInput.value = host.quickPrefillDate || host.today;
    dueRow.append(el("span", "thb-form-row__label", t("dueLabel", "截止日期")), dueInput);
    const remindRow = el("label", "thb-form-row");
    const remindInput = document.createElement("input");
    remindInput.type = "time";
    remindInput.className = "thb-input thb-input--time";
    remindInput.dataset.qaField = "remindTime";
    remindInput.step = "60";
    remindInput.title = t("taskRemindTimeHint", "留空沿用默认提醒时间");
    remindRow.append(el("span", "thb-form-row__label", t("taskRemindTimeOptional", "提醒时间（可选）")), remindInput);
    const repeatRow = el("div", "thb-form-row");
    const repeatPicker = buildPicker("repeat", ["", "daily", "weekly", "monthly"].map((value): [string, string] => [value, repeatSelectLabel(value, t)]), "");
    repeatRow.append(el("span", "thb-form-row__label", t("repeatLabel", "重复")), repeatPicker);
    const priRow = el("div", "thb-form-row");
    const priPicker = buildPicker("priority", [0, 1, 2, 3].map((value): [string, string] => [
        String(value),
        value === 0 ? t("priorityNone", "无优先级") : priorityText(value, t),
    ]), "0");
    priRow.append(el("span", "thb-form-row__label", t("priorityLabel", "优先级")), priPicker);
    const estRow = el("label", "thb-form-row");
    const estInput = document.createElement("input");
    estInput.type = "number";
    estInput.className = "b3-text-field thb-input";
    estInput.dataset.qaField = "estimate";
    estInput.min = "0";
    estInput.step = "5";
    estInput.placeholder = t("quickAddEstimatePlaceholder", "分钟，可留空");
    estRow.append(el("span", "thb-form-row__label", t("estimateLabel", "预计耗时")), estInput);
    const tagRow = el("label", "thb-form-row thb-form-row--wide");
    const tagInput = document.createElement("input");
    tagInput.type = "text";
    tagInput.className = "b3-text-field thb-input";
    tagInput.dataset.qaField = "tags";
    tagInput.placeholder = t("tagsPlaceholder", "用逗号分隔：工作, 健康");
    tagRow.append(el("span", "thb-form-row__label", t("tagsLabel", "标签")), tagInput);
    const projectRow = el("div", "thb-form-row");
    const projectOptions: [string, string][] = [["", t("inboxProjectTitle", "收件箱")]];
    const projectList = [...(host.settings.projects ?? [])];
    for (const project of projectList) {
        projectOptions.push([
            project.id,
            project.status === "done"
                ? `${project.title} ${t("projectStatusDoneOption", "（已完成）")}`
                : project.title,
        ]);
    }
    if (editRow?.data.kind === "task" && editRow.data.projectId && !projectList.some((project) => project.id === editRow.data.projectId)) {
        projectOptions.push([editRow.data.projectId, t("projectDeleted", "项目已删除")]);
    }
    const projectPicker = buildPicker("projectId", projectOptions, "");
    projectRow.append(el("span", "thb-form-row__label", t("projectAssignLabel", "所属项目")), projectPicker);
    taskGrid.append(dueRow, remindRow, repeatRow, projectRow, priRow, estRow, tagRow);
    const settingsCard = el("div", "thb-quickadd__card");
    settingsCard.append(
        el("div", "thb-quickadd__section-title", `⚙ ${t("quickAddTaskSettings", "任务设置")}`),
        taskGrid,
    );
    if (projectList.length === 0) {
        settingsCard.append(el("div", "thb-quickadd__note", `📁 ${t("projectPickerEmptyCustom", "还没有自定义项目，可在总览面板「项目」页新建")}`));
    }

    // 子任务：在编辑/快速新增弹窗里直接增删、勾选与改名，保留子任务原有其他设置
    const subtaskCard = el("div", "thb-quickadd__card thb-quickadd__card--subtasks");
    const subtaskHead = el("div", "thb-quickadd__subtasks-head");
    const subtaskTitleWrap = el("div", "thb-quickadd__subtasks-titlewrap");
    const subtaskCount = el("span", "thb-quickadd__subtasks-count");
    subtaskCount.hidden = true;
    subtaskTitleWrap.append(
        el("div", "thb-quickadd__section-title", `☑ ${t("subtasksLabel", "子任务")}`),
        subtaskCount,
    );
    const subtaskAdd = el("button", "thb-quickadd__subtasks-add", `＋ ${t("addSubtask", "添加子任务")}`);
    subtaskAdd.type = "button";
    subtaskAdd.dataset.quickSubtaskAdd = "1";
    subtaskHead.append(subtaskTitleWrap, subtaskAdd);
    const subtaskList = el("div", "thb-quick-subtasks");
    subtaskList.dataset.quickSubtasksList = "1";
    const subtaskEmpty = el("div", "thb-quick-subtasks__empty", t("subtaskEmptyHint", "还没有子任务，点击「添加子任务」拆解这个任务"));
    const subtaskHint = el("div", "thb-quickadd__subtasks-hint", t("quickSubtaskHint", "勾选可标记完成；更详细的截止日期、优先级、备注等可在卡片中子任务设置里修改"));
    let subtaskSeq = 0;
    const nextSubtaskId = (): string => `s${Date.now().toString(36)}${(subtaskSeq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;
    const makeSubtaskRow = (subtask?: ThSubtask): HTMLElement => {
        const row = el("div", "thb-quick-subtask-row");
        row.dataset.quickSubtaskRow = "1";
        row.dataset.subtaskId = subtask?.id ?? nextSubtaskId();
        const done = document.createElement("input");
        done.type = "checkbox";
        done.className = "thb-quick-subtask__check";
        done.dataset.subtaskDone = "1";
        done.checked = Boolean(subtask?.done);
        done.title = subtask?.done ? t("markUndone", "取消完成") : t("markDone", "标记完成");
        done.setAttribute("aria-label", subtask?.done ? t("markUndone", "取消完成") : t("markDone", "标记完成"));
        const title = document.createElement("input");
        title.type = "text";
        title.className = "b3-text-field thb-quick-subtask__title";
        title.dataset.subtaskTitle = "1";
        title.maxLength = 200;
        title.value = subtask?.title ?? "";
        title.placeholder = t("subtaskPlaceholder", "添加子任务…");
        title.setAttribute("aria-label", t("subtaskTitleLabel", "子任务标题"));
        const remove = el("button", "thb-quick-subtask__remove", "×");
        remove.type = "button";
        remove.dataset.quickSubtaskRemove = "1";
        remove.title = t("remove", "删除");
        remove.setAttribute("aria-label", t("remove", "删除"));
        row.append(done, title, remove);
        return row;
    };
    const updateSubtaskState = (): void => {
        const rows = Array.from(subtaskList.querySelectorAll<HTMLElement>("[data-quick-subtask-row]"));
        const total = rows.length;
        const done = rows.filter((row) => row.querySelector<HTMLInputElement>("[data-subtask-done]")?.checked).length;
        subtaskEmpty.hidden = total > 0;
        subtaskList.hidden = total === 0;
        subtaskHint.hidden = total === 0;
        subtaskCount.hidden = total === 0;
        subtaskCount.textContent = fmt(t("subtaskProgress", "{done}/{total}"), {done, total});
    };
    subtaskAdd.addEventListener("click", () => {
        const row = makeSubtaskRow();
        subtaskList.append(row);
        updateSubtaskState();
        row.querySelector<HTMLInputElement>("[data-subtask-title]")?.focus();
    });
    subtaskList.addEventListener("click", (event) => {
        const remove = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>("[data-quick-subtask-remove]");
        if (!remove) {
            return;
        }
        remove.closest<HTMLElement>("[data-quick-subtask-row]")?.remove();
        updateSubtaskState();
    });
    subtaskList.addEventListener("change", (event) => {
        const target = event.target as HTMLInputElement | null;
        if (target?.dataset.subtaskDone === "1") {
            target.title = target.checked ? t("markUndone", "取消完成") : t("markDone", "标记完成");
            target.setAttribute("aria-label", target.title);
            updateSubtaskState();
        }
    });
    subtaskCard.append(subtaskHead, subtaskEmpty, subtaskList, subtaskHint);
    updateSubtaskState();

    const detectBar = el("div", "thb-detect-bar");
    const detectBtn = el("button", "thb-detect-btn", `✨ ${t("smartDateDetect", "智能识别日期")}`);
    detectBtn.type = "button";
    detectBtn.dataset.action = "quick-detect-date";
    detectBtn.title = t("smartDateHint", "支持：明天9点、今晚8点、下个月第二个周五、周末、月底、每周一三五、每月15号等");
    const detectStatus = el("span", "thb-detect-status", t("smartDateHintShort", "试试输入：明天下午3点开会"));
    detectStatus.dataset.qaDetectStatus = "1";
    detectBar.append(detectBtn, detectStatus);
    taskGroup.append(detectBar, settingsCard, subtaskCard);
    form.append(taskGroup);

    const habitGroup = el("div", "thb-modal__group");
    habitGroup.dataset.qaGroup = "habit";
    habitGroup.hidden = host.quickAddKind !== "habit";
    const habitGrid = el("div", "thb-form-grid");
    const qtyTargetRow = el("label", "thb-form-row");
    const qtyTarget = document.createElement("input");
    qtyTarget.type = "number";
    qtyTarget.className = "b3-text-field thb-input";
    qtyTarget.dataset.qaField = "target";
    qtyTarget.min = "0";
    qtyTarget.step = "any";
    qtyTarget.placeholder = t("qtyTargetPlaceholder", "如 2000");
    qtyTargetRow.append(el("span", "thb-form-row__label", t("qtyTarget", "目标")), qtyTarget);
    const qtyUnitRow = el("label", "thb-form-row");
    const qtyUnit = document.createElement("input");
    qtyUnit.type = "text";
    qtyUnit.className = "b3-text-field thb-input";
    qtyUnit.dataset.qaField = "unit";
    qtyUnit.maxLength = 12;
    qtyUnit.placeholder = t("qtyUnitPlaceholder", "ml / 页");
    qtyUnitRow.append(el("span", "thb-form-row__label", t("qtyUnitLabel", "单位")), qtyUnit);
    const habitTagRow = el("label", "thb-form-row");
    const habitTagInput = document.createElement("input");
    habitTagInput.type = "text";
    habitTagInput.className = "b3-text-field thb-input";
    habitTagInput.dataset.qaField = "tags-habit";
    habitTagInput.placeholder = t("tagsPlaceholder", "用逗号分隔：工作, 健康");
    habitTagRow.append(el("span", "thb-form-row__label", t("tagsLabel", "标签")), habitTagInput);
    habitGrid.append(qtyTargetRow, qtyUnitRow, habitTagRow);
    habitGroup.append(habitGrid);
    habitGroup.append(el("div", "thb-form-hint", editRow
        ? t("quickEditHabitHint", "可修改标题、目标、单位与标签；打卡频率等高级设置请在文档块内修改。")
        : t("quickAddHabitHint", "新建习惯默认每天打卡；目标数量可留空，之后也能在块内编辑里修改频率与目标。")));
    form.append(habitGroup);
    if (editRow) {
        if (editRow.data.kind === "task") {
            titleInput.value = editRow.data.title ?? "";
            dueInput.value = editRow.data.due ?? "";
            remindInput.value = editRow.data.remindTime ?? "";
            const repeatValue = editRow.data.repeat ? encodeRepeatValue(editRow.data.repeat) : "";
            setPickerValue(repeatPicker, repeatValue, repeatSelectLabel(repeatValue, t));
            setPickerValue(priPicker, String(editRow.data.priority ?? 0));
            estInput.value = editRow.data.estimate ? String(editRow.data.estimate) : "";
            tagInput.value = (editRow.data.tags ?? []).join(", ");
            setPickerValue(projectPicker, editRow.data.projectId ?? "");
            for (const item of editRow.data.subtasks ?? []) {
                subtaskList.append(makeSubtaskRow(item));
            }
            updateSubtaskState();
        } else {
            titleInput.value = editRow.data.title ?? "";
            qtyTarget.value = editRow.data.quantity ? String(editRow.data.quantity.target) : "";
            qtyUnit.value = editRow.data.quantity?.unit ?? "";
            habitTagInput.value = (editRow.data.tags ?? []).join(", ");
        }
        form.append(el("div", "thb-form-hint thb-quickadd__footer-hint", editRow.data.kind === "task"
            ? t("quickEditTaskHint", "修改后点击「保存修改」即可生效。")
            : t("quickEditHabitHint", "可修改标题、目标、单位与标签；打卡频率等高级设置请在文档块内修改。")));
    }

    panel.append(form);

    const actions = el("div", "thb-modal__actions");
    const cancel = el("button", "thb-btn thb-btn--cancel", t("cancel", "取消"));
    cancel.type = "button";
    cancel.dataset.action = "quick-close";
    const submit = el("button", "thb-btn thb-btn--primary", editRow
        ? `✓ ${t("saveChanges", "保存修改")}`
        : `＋ ${t("quickAddSubmit", "添加")}`);
    submit.type = "button";
    submit.dataset.action = "quick-submit";
    actions.append(cancel, submit);
    panel.append(actions);
    overlay.append(panel);
    return overlay;
};
/* ------------------------------------------------------------------ */
/* 番茄钟专注（v0.8）                                                  */
/* ------------------------------------------------------------------ */

const POMO_RING_R = 92;
const POMO_RING_C = 2 * Math.PI * POMO_RING_R;

/** 轻量刷新计时文本、圆环与进度条（定时器每 250ms 调用，不重建 DOM）。 */
export const updatePomodoroClock = (root: ParentNode, state: PomodoroState, now: number = Date.now()): void => {
    const remaining = pomodoroRemaining(state, now);
    const progress = pomodoroProgress(state, now);
    root.querySelectorAll<HTMLElement>("[data-pomo-clock]").forEach((clock) => {
        clock.textContent = formatPomodoroClock(remaining);
    });
    root.querySelectorAll<SVGCircleElement>("[data-pomo-ring]").forEach((ring) => {
        ring.style.strokeDashoffset = String(POMO_RING_C * progress);
    });
    root.querySelectorAll<HTMLElement>("[data-pomo-ring-bar]").forEach((bar) => {
        bar.style.width = `${Math.round(progress * 100)}%`;
    });
};

const buildPomodoroStudio = (host: ExtHost): HTMLElement => {
    const {t, today, rows, settings} = host;
    const state = host.pomodoroState;
    const pomo = settings.pomodoro;
    const now = Date.now();
    const pending = sortFocusCandidates(rows, today);
    const dailyCount = state.dailyDate === today ? state.dailyCount : 0;
    const dailyMinutes = state.dailyDate === today ? state.dailyMinutes : 0;
    const isBreak = phaseIsBreak(state.phase);
    const showSelect = state.phase === "idle"
        || (state.phase === "focus" && !state.running && state.remainingMs >= state.durationMs);
    const selectedId = showSelect ? (host.pomodoroSelectedTaskId ?? "") : (state.taskId ?? "");
    const selectedSubtaskId = showSelect ? (host.pomodoroSelectedSubtaskId ?? "") : (state.subtaskId ?? "");
    const selectedRow = rows.find((row) => row.id === selectedId && row.data.kind === "task");
    const selectedSubtask = selectedRow && selectedSubtaskId
        ? (selectedRow.data.subtasks ?? []).find((item) => item.id === selectedSubtaskId && !item.done)
        : undefined;
    const boundTaskTitle = selectedRow?.data.title || state.taskTitle || "";
    const boundSubtaskTitle = selectedSubtask?.title || state.subtaskTitle || "";
    const boundTitle = boundSubtaskTitle || boundTaskTitle;
    const selectedValue = selectedSubtask && selectedRow
        ? `${selectedRow.id}::${selectedSubtask.id}`
        : (selectedRow?.id ?? "");
    const progress = pomodoroProgress(state, now);
    const remaining = pomodoroRemaining(state, now);

    const studio = el("section", `thb-pomo-studio${state.running ? " is-running" : " is-paused"}${state.phase === "focus" ? " is-focus" : ""}${isBreak ? " is-break" : ""}${state.phase === "idle" ? " is-idle" : ""}`);
    const glow = el("span", "thb-pomo-studio__glow");
    const main = el("div", "thb-pomo-studio__main");
    const eyebrow = el("div", "thb-pomo-studio__eyebrow", `🍅 ${t("pomoEyebrow", "番茄钟 · FOCUS TIMER")}`);
    let phaseText: string;
    if (state.phase === "shortBreak") {
        phaseText = `☕ ${state.running ? t("pomoPhaseShortBreakRunning", "短休息中") : t("pomoPhaseShortBreak", "短休息")}`;
    } else if (state.phase === "longBreak") {
        phaseText = `🌿 ${state.running ? t("pomoPhaseLongBreakRunning", "长休息中") : t("pomoPhaseLongBreak", "长休息")}`;
    } else if (state.running) {
        phaseText = `🍅 ${t("pomoPhaseFocusing", "专注中")}`;
    } else if (state.phase === "focus") {
        phaseText = `🍅 ${t("pomoPhaseReady", "准备专注")}`;
    } else {
        phaseText = `🍅 ${t("pomoPhaseIdle", "准备开始")}`;
    }
    const phaseLine = el("div", "thb-pomo-studio__phase");
    phaseLine.append(el("span", `thb-pomo-live${state.running ? " is-on" : ""}`), document.createTextNode(phaseText));

    const ring = el("div", "thb-pomo-ring");
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 220 220");
    svg.setAttribute("aria-hidden", "true");
    svg.classList.add("thb-pomo-ring__svg");
    const track = document.createElementNS(svgNS, "circle");
    track.setAttribute("cx", "110");
    track.setAttribute("cy", "110");
    track.setAttribute("r", String(POMO_RING_R));
    track.setAttribute("class", "thb-pomo-ring__track");
    const value = document.createElementNS(svgNS, "circle");
    value.setAttribute("cx", "110");
    value.setAttribute("cy", "110");
    value.setAttribute("r", String(POMO_RING_R));
    value.setAttribute("class", "thb-pomo-ring__value");
    value.setAttribute("stroke-dasharray", String(POMO_RING_C));
    value.setAttribute("stroke-dashoffset", String(POMO_RING_C * progress));
    value.setAttribute("data-pomo-ring", "1");
    svg.append(track, value);
    const ringCenter = el("div", "thb-pomo-ring__center");
    const clockEl = el("div", "thb-pomo-ring__clock", formatPomodoroClock(remaining));
    clockEl.dataset.pomoClock = "1";
    const caption = el("div", "thb-pomo-ring__caption", isBreak
        ? t("pomoBreakCaption", "放松一下，回来更专注")
        : (state.phase === "idle" ? t("pomoIdleCaption", "一次只做好一件事") : t("pomoFocusCaption", "保持专注 · 坚持到计时结束")));
    ringCenter.append(clockEl, caption);
    ring.append(svg, ringCenter);

    const totalDots = pomo.longBreakEvery;
    const doneDots = Math.max(0, Math.min(totalDots, state.cycle));
    const cycle = el("div", "thb-pomo-cycle");
    const dots = el("div", "thb-pomo-cycle__dots");
    for (let index = 0; index < totalDots; index++) {
        dots.append(el("span", `thb-pomo-dot${index < doneDots ? " is-done" : ""}${index === doneDots && state.phase === "focus" && state.running ? " is-current" : ""}`));
    }
    const cycleText = el("span", "thb-pomo-cycle__text", fmt(t("pomoCycleText", "本轮 {n}/{total} · 每 {total} 个番茄后长休息"), {
        n: String(doneDots).padStart(2, "0"),
        total: totalDots,
    }));
    cycle.append(dots, cycleText);

    const controls = el("div", "thb-pomo-controls");
    const primary = el("button", "thb-pomo-btn thb-pomo-btn--primary");
    primary.type = "button";
    if (state.phase === "idle") {
        primary.dataset.action = "pomo-start";
        primary.textContent = `▶ ${t("pomoStart", "开始专注")}`;
    } else if (state.running) {
        primary.dataset.action = "pomo-toggle";
        primary.textContent = `⏸ ${t("pomoPause", "暂停")}`;
    } else {
        primary.dataset.action = "pomo-toggle";
        primary.textContent = isBreak ? `▶ ${t("pomoStartBreak", "开始休息")}` : `▶ ${t("pomoResume", "继续")}`;
    }
    controls.append(primary);
    if (state.phase !== "idle") {
        const skip = el("button", "thb-pomo-btn", `⏭ ${isBreak ? t("pomoSkipBreak", "跳过休息") : t("pomoSkipFocus", "跳过专注")}`);
        skip.type = "button";
        skip.dataset.action = "pomo-skip";
        const stop = el("button", "thb-pomo-btn thb-pomo-btn--ghost", `⏹ ${t("pomoStop", "结束")}`);
        stop.type = "button";
        stop.dataset.action = "pomo-stop";
        controls.append(skip, stop);
    }
    main.append(eyebrow, phaseLine, ring, cycle, controls);

    const side = el("div", "thb-pomo-studio__side");
    const target = el("div", "thb-pomo-target");
    const targetLabel = el("div", "thb-pomo-target__label", state.phase === "focus" && !showSelect
        ? t("pomoFocusingTask", "正在专注的任务")
        : isBreak ? t("pomoBackToTask", "休息结束后回到") : t("pomoChooseTask", "选择要专注的任务"));
    target.append(targetLabel);
    if (showSelect) {
        const options: [string, string][] = [["", `✨ ${t("pomoFreeFocus", "自由专注（不绑定任务）")}`]];
        const optionValues = new Set<string>([""]);
        const addOption = (value: string, label: string): void => {
            if (optionValues.has(value)) {
                return;
            }
            optionValues.add(value);
            options.push([value, label]);
        };
        for (const row of pending) {
            addOption(row.id, row.data.title || t("unnamedTask", "未命名任务"));
            for (const subtask of row.data.subtasks ?? []) {
                if (subtask.done) {
                    continue;
                }
                const subtaskPomo = subtask.pomodoros || subtask.pomodoroPlan
                    ? ` · 🍅 ${subtask.pomodoros ?? 0}${subtask.pomodoroPlan ? `/${subtask.pomodoroPlan}` : ""}`
                    : "";
                addOption(`${row.id}::${subtask.id}`, `　└ ${subtask.title}${subtaskPomo}`);
            }
        }
        if (state.taskId && !pending.some((row) => row.id === state.taskId)) {
            addOption(state.taskId, state.taskTitle || t("unnamedTask", "未命名任务"));
            if (state.subtaskId) {
                addOption(`${state.taskId}::${state.subtaskId}`, `　└ ${state.subtaskTitle || t("subtaskSettingsTitle", "子任务设置")}`);
            }
        } else if (selectedRow && selectedSubtask && host.pomodoroSelectedSubtaskId && selectedValue) {
            // 已选中的子任务可能刚被勾选完成：补一个当前项，避免下拉回到父任务后误启动
            addOption(selectedValue, `　└ ${selectedSubtask.title}`);
        }
        if (selectedValue && !optionValues.has(selectedValue)) {
            addOption(selectedValue, boundTitle || t("unnamedTask", "未命名任务"));
        }
        const picker = buildPicker("pomo-task", options, selectedValue && optionValues.has(selectedValue) ? selectedValue : "");
        picker.classList.add("thb-pomo-target__pick");
        picker.title = t("pomoChooseTask", "选择要专注的任务");
        picker.querySelectorAll<HTMLButtonElement>("[data-pick-value]").forEach((item) => {
            item.dataset.action = "pomo-task-select";
        });
        target.append(picker);
    }
    const targetCard = el("div", "thb-pomo-target__card");
    const targetIcon = el("span", "thb-pomo-target__icon", isBreak ? "☕" : (boundSubtaskTitle ? "📌" : "🎯"));
    const targetCopy = el("div", "thb-pomo-target__copy");
    if (boundTitle) {
        targetCopy.append(el("div", "thb-pomo-target__name", boundTitle));
        const targetMeta = el("div", "thb-pomo-target__meta");
        const pomoStatSource = selectedSubtask ?? selectedRow?.data;
        const targetEstimate = selectedSubtask ? selectedSubtask.estimate : selectedRow?.data.estimate;
        if (boundSubtaskTitle && boundTaskTitle) {
            targetMeta.append(badge("thb-badge--muted", `📁 ${fmt(t("pomoSubtaskParent", "父任务：{title}"), {title: boundTaskTitle})}`));
        }
        if (targetEstimate) {
            targetMeta.append(badge("thb-badge--estimate", `⏱ ${minutesText(targetEstimate, t)}`));
            const sessionMinutes = selectedSubtask?.pomodoroFocusMinutes
                ?? selectedRow?.data.pomodoroFocusMinutes
                ?? pomo.focusMinutes;
            const need = Math.max(1, Math.ceil(targetEstimate / sessionMinutes));
            targetMeta.append(badge("thb-badge--muted", fmt(t("pomoNeedCount", "约需 {n} 个番茄"), {n: need})));
        }
        const sessionOverride = selectedSubtask?.pomodoroFocusMinutes ?? selectedRow?.data.pomodoroFocusMinutes;
        if (sessionOverride) {
            targetMeta.append(badge("thb-badge--muted", fmt(t("pomoSessionLength", "单次 {n} 分钟"), {n: sessionOverride})));
        }
        if (pomoStatSource && (pomoStatSource.pomodoros || pomoStatSource.pomodoroPlan)) {
            const done = pomoStatSource.pomodoros ?? 0;
            targetMeta.append(badge("thb-badge--pomodoro", pomoStatSource.pomodoroPlan
                ? `🍅 ${done}/${pomoStatSource.pomodoroPlan}`
                : `🍅 ${done}`));
        }
        if (targetMeta.childElementCount > 0) {
            targetCopy.append(targetMeta);
        }
    } else {
        targetCopy.append(
            el("div", "thb-pomo-target__name", t("pomoFreeTitle", "自由专注")),
            el("div", "thb-pomo-target__meta", t("pomoFreeHint", "不绑定任务，计时结束后只记入今日统计")),
        );
    }
    targetCard.append(targetIcon, targetCopy);
    if (selectedRow && (state.phase === "idle" || showSelect)) {
        const quick = el("button", "thb-pomo-target__quick", `🍅 ${t("pomoStartThis", "开始")}`);
        quick.type = "button";
        quick.dataset.action = "pomo-start-task";
        quick.dataset.id = selectedRow.id;
        if (selectedSubtask) {
            quick.dataset.subtaskId = selectedSubtask.id;
        }
        targetCard.append(quick);
    }
    target.append(targetCard);

    const sideGoal = el("div", "thb-pomo-sidegoal");
    const sideGoalTop = el("div", "thb-pomo-sidegoal__top");
    sideGoalTop.append(el("span", "", t("pomoTodayGoal", "今日目标")), el("strong", "", `${Math.min(dailyCount, pomo.dailyGoal)} / ${pomo.dailyGoal}`));
    const sideGoalBar = el("div", "thb-pomo-goalbar");
    const sideGoalFill = el("i");
    sideGoalFill.style.width = `${Math.min(100, Math.round((dailyCount / Math.max(1, pomo.dailyGoal)) * 100))}%`;
    sideGoalBar.append(sideGoalFill);
    sideGoal.append(sideGoalTop, sideGoalBar);
    sideGoal.append(el("div", "thb-pomo-sidegoal__meta", fmt(t("pomoTodayMeta", "今日已专注 {m} · 完成 {n} 个番茄"), {
        m: minutesText(dailyMinutes, t) || t("pomoZeroMinutes", "0 分钟"),
        n: dailyCount,
    })));
    const tip = el("div", "thb-pomo-tip", t("pomoStudioTip", "专注结束会自动记录到绑定任务，并切换到休息。悬浮窗可随时暂停、跳过或结束。"));
    side.append(target, sideGoal, tip);
    studio.append(glow, main, side);

/* v0.26 专注弹窗：只保留深色专注面板，设置已迁移到统一设置弹窗 */
    updatePomodoroClock(studio, state, now);
    return studio;
};

export const buildFocusModal = (host: ExtHost): HTMLElement => {
    const {t} = host;
    const wrap = el("div", "thb-modal thb-focus-modal");
    wrap.dataset.role = "focus-modal";
    const panel = el("div", "thb-focus__panel");
    const head = el("div", "thb-focus__head");
    const titles = el("div", "thb-focus__titles");
    titles.append(
        el("div", "thb-focus__title", `🍅 ${t("focusModalTitle", "专注")}`),
        el("div", "thb-focus__sub", t("focusModalSub", "关闭弹窗后计时继续，右下角迷你胶囊可随时暂停或重新打开")),
    );
    const close = el("button", "thb-focus__close", "×");
    close.type = "button";
    close.dataset.action = "focus-close";
    close.title = t("focusClose", "关闭专注弹窗");
    close.setAttribute("aria-label", t("focusClose", "关闭专注弹窗"));
    head.append(titles, close);
    const body = el("div", "thb-focus__body");
    body.append(buildPomodoroStudio(host));
    panel.append(head, body);
    wrap.append(panel);
    return wrap;
};

export const buildPomodoroSettings = (host: ExtHost): HTMLElement => {
    const {t, settings} = host;
    const pomo = settings.pomodoro;
    const settingsCard = el("section", "thb-section thb-pomo-card thb-pomo-settings");
    settingsCard.append(sectionHeader(`⚙️ ${t("pomoSettingsTitle", "番茄钟设置")}`));
    const form = el("div", "thb-pomo-form");
    const addNumber = (label: string, field: string, value: number, min: number, max: number, unit: string): void => {
        const row = el("label", "thb-pomo-field");
        row.append(el("span", "thb-pomo-field__label", label));
        const box = el("span", "thb-pomo-field__box");
        const input = document.createElement("input");
        input.type = "number";
        input.className = "b3-text-field thb-input thb-pomo-field__input";
        input.dataset.pomoField = field;
        input.min = String(min);
        input.max = String(max);
        input.step = "1";
        input.value = String(value);
        box.append(input, el("span", "thb-pomo-field__unit", unit));
        row.append(box);
        form.append(row);
    };
    addNumber(t("pomoFocusMinutes", "专注时长"), "focusMinutes", pomo.focusMinutes, 1, 180, t("minutesUnit", "分钟"));
    addNumber(t("pomoShortBreak", "短休息"), "shortBreakMinutes", pomo.shortBreakMinutes, 1, 60, t("minutesUnit", "分钟"));
    addNumber(t("pomoLongBreak", "长休息"), "longBreakMinutes", pomo.longBreakMinutes, 1, 120, t("minutesUnit", "分钟"));
    addNumber(t("pomoLongEvery", "长休息间隔"), "longBreakEvery", pomo.longBreakEvery, 2, 12, t("pomoUnitCount", "个番茄"));
    addNumber(t("pomoDailyGoal", "每日目标"), "dailyGoal", pomo.dailyGoal, 1, 24, t("pomoUnitCount", "个番茄"));
    settingsCard.append(form);
    const toggles = el("div", "thb-pomo-toggles");
    const addToggle = (label: string, field: string, checked: boolean): void => {
        const row = el("label", "thb-pomo-toggle");
        const input = document.createElement("input");
        input.type = "checkbox";
        input.dataset.pomoField = field;
        input.checked = checked;
        row.append(input, el("span", "", label));
        toggles.append(row);
    };
    addToggle(t("pomoAutoBreak", "专注结束后自动开始休息"), "autoStartBreak", pomo.autoStartBreak);
    addToggle(t("pomoAutoFocus", "休息结束后自动开始下一轮专注"), "autoStartFocus", pomo.autoStartFocus);
    addToggle(t("pomoSound", "阶段完成时播放提示音"), "soundEnabled", pomo.soundEnabled);
    addToggle(t("pomoNotify", "阶段完成时发送提醒"), "notifyEnabled", pomo.notifyEnabled);
    settingsCard.append(toggles);
    const saveRow = el("div", "thb-pomo-save-row");
    const save = el("button", "thb-mini-btn is-active thb-pomo-save", `💾 ${t("pomoSaveSettings", "保存设置")}`);
    save.type = "button";
    save.dataset.action = "pomo-save-settings";
    saveRow.append(save, el("span", "thb-pomo-note", t("pomoSettingsNote", "新设置从下一阶段生效，不影响正在进行的计时。")));
    settingsCard.append(saveRow);
    return settingsCard;
};
