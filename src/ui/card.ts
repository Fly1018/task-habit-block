import {showMessage} from "siyuan";
import {
    applyPatch,
    bumpHabitValue,
    formatTagsInput,
    isChecked,
    isHabitPaused,
    isSkippedOn,
    isTaskPending,
    logHabitValue,
    parseTagsInput,
    postponeTask,
    setKind,
    setTaskStatus,
    skipCurrent,
    subtaskProgress,
    taskStatus,
    toggleCheck,
    togglePause,
    toggleSkipToday,
    toggleSubtask,
    type DataPatch,
    type PostponeChoice,
} from "../core/actions";
import {dayOf, isValidISO, todayISO, weekdayISO, type ISODate} from "../core/date";
import {
    isCountBasedRule,
    isPausedOn,
    isQuantityHabit,
    normalizeRepeat,
    parseBlockContent,
    serializeData,
    SUBTASK_NOTES_MAX,
    type ThData,
    type ThKind,
    type ThPriority,
    type ThRepeat,
    type ThSubtask,
    type ThTaskStatus,
} from "../core/model";
import {isScheduledOn} from "../core/recurrence";
import {PROJECT_COLORS, type ProjectColor} from "../core/projects";
import {
    anchorOf,
    bestStreak,
    currentStreak,
    currentWeek,
    monthRange,
    rangeStats,
    type HabitContext,
} from "../core/stats";
import {ICON_CHECK, ICON_EDIT} from "./icons";
import {
    bestStreakText,
    dueText,
    fmt,
    logText,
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

export interface CardHost {
    t: TFunc;
    blockType: string;
    blockId: string;
    setContent: (content: string) => boolean;
    /** 可选的项目列表（v0.13）：用于任务卡直接选择/展示所属项目 */
    projects?: {id: string; title: string; color?: string}[];
    /** 动态读取项目列表（项目在面板里增删改后无需重新渲染卡片即可看到最新列表） */
    getProjects?: () => {id: string; title: string; color?: string}[];
    /** 以某个任务或子任务打开番茄钟专注（v0.8；v0.12 支持指定子任务与子任务专用专注时长） */
    onFocus?: (task: {
        title: string;
        focusMinutes?: number;
        subtaskId?: string;
        subtaskTitle?: string;
    }) => void;
}

const newId = (): string => Math.random().toString(36).slice(2, 10);

const STATUSES: ThTaskStatus[] = ["todo", "doing", "done", "cancelled"];

const makeBadge = (className: string, text: string, title = ""): HTMLSpanElement => {
    const badge = document.createElement("span");
    badge.className = className;
    badge.textContent = text;
    if (title) {
        badge.title = title;
    }
    return badge;
};

const habitContext = (data: ThData): HabitContext => ({
    skips: data.skips ?? [],
    pauses: data.pauses ?? [],
});

export const renderCard = (element: HTMLElement, content: string, host: CardHost): (() => void) => {
    const {t} = host;
    const today = todayISO();
    const projectList = (): {id: string; title: string; color?: string}[] =>
        host.getProjects ? host.getProjects() : (host.projects ?? []);
    const parsed = parseBlockContent(content, host.blockType, today);
    let data: ThData = parsed.data;
    let valid = parsed.valid;
    let editing = false;
    let showHistory = false;
    let editorKind: ThKind = data.kind;
    let editorData: ThData = data;
    /** v0.11 卡片内直接编辑：当前打开的属性气泡 / 子任务设置面板 */
    let inlineOpen: string | null = null;
    let inlineSubtaskId: string | null = null;
    let confirmRemoveSubtaskId: string | null = null;
    const controller = new AbortController();

    const commit = (next: ThData): boolean => {
        const ok = host.setContent(serializeData(next, today));
        if (!ok) {
            showMessage(t("saveFailed", "保存失败（只读或块已变更）"), 4000, "error");
            return false;
        }
        data = next;
        inlineOpen = null;
        inlineSubtaskId = null;
        paint();
        return true;
    };

    const makeCheck = (checked: boolean, title: string, disabled = false): HTMLButtonElement => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "thb-check";
        button.dataset.action = "check";
        button.setAttribute("role", "checkbox");
        button.setAttribute("aria-checked", checked ? "true" : "false");
        button.title = title;
        button.setAttribute("aria-label", title);
        button.innerHTML = ICON_CHECK;
        button.disabled = disabled;
        return button;
    };

    const makeEditButton = (): HTMLButtonElement => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "thb-card__edit";
        button.dataset.action = "edit";
        button.title = t("edit", "编辑");
        button.setAttribute("aria-label", t("edit", "编辑"));
        button.innerHTML = ICON_EDIT;
        return button;
    };

    /* ---------- v0.11 卡片内直接编辑 ---------- */

    const editableTitle = (base: string): string => {
        const hint = t("inlineEditHint", "点击直接编辑");
        return base ? `${base} · ${hint}` : hint;
    };

    const makeInlineButton = (className: string, text: string, key: string, title = ""): HTMLButtonElement => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = `${className} thb-inline-chip`;
        button.dataset.action = "open-inline";
        button.dataset.inline = key;
        button.textContent = text;
        button.title = editableTitle(title || text);
        button.setAttribute("aria-label", title || text);
        return button;
    };

    const makeAddChip = (key: string, label: string): HTMLButtonElement => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "thb-add-chip thb-inline-chip";
        button.dataset.action = "open-inline";
        button.dataset.inline = key;
        button.textContent = `＋ ${label}`;
        button.title = editableTitle(label);
        button.setAttribute("aria-label", fmt(t("inlineAddLabel", "添加{label}"), {label}));
        return button;
    };

    const inlineField = (labelText: string, control: HTMLElement, extraClass = ""): HTMLElement => {
        const field = document.createElement("label");
        field.className = `thb-inline-field${extraClass ? ` ${extraClass}` : ""}`;
        const label = document.createElement("span");
        label.className = "thb-inline-field__label";
        label.textContent = labelText;
        field.append(label, control);
        return field;
    };

    interface InlineInputOptions {
        min?: string;
        max?: string;
        step?: string;
        placeholder?: string;
        maxLength?: number;
    }

    const makeInlineInput = (
        field: string,
        type: string,
        value: string,
        options: InlineInputOptions = {},
    ): HTMLInputElement => {
        const input = document.createElement("input");
        input.type = type;
        input.className = "thb-inline-input";
        input.dataset.inlineField = field;
        input.value = value;
        if (options.min !== undefined) {
            input.min = options.min;
        }
        if (options.max !== undefined) {
            input.max = options.max;
        }
        if (options.step !== undefined) {
            input.step = options.step;
        }
        if (options.placeholder !== undefined) {
            input.placeholder = options.placeholder;
        }
        if (options.maxLength !== undefined) {
            input.maxLength = options.maxLength;
        }
        return input;
    };

    const makeInlineAction = (text: string, action: string, variant = "ghost"): HTMLButtonElement => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = `thb-inline-btn thb-inline-btn--${variant}`;
        button.dataset.action = action;
        button.textContent = text;
        return button;
    };

    const makeInlinePop = (key: string, titleText: string, content: HTMLElement, showActions = true): HTMLElement => {
        const pop = document.createElement("div");
        pop.className = `thb-inline-pop thb-inline-pop--${key}`;
        pop.dataset.inlinePanel = key;

        const head = document.createElement("div");
        head.className = "thb-inline-pop__head";
        const title = document.createElement("span");
        title.className = "thb-inline-pop__title";
        title.textContent = titleText;
        const close = document.createElement("button");
        close.type = "button";
        close.className = "thb-inline-pop__close";
        close.dataset.action = "close-inline";
        close.textContent = "×";
        close.title = t("cancel", "取消");
        close.setAttribute("aria-label", t("cancel", "取消"));
        head.append(title, close);

        const body = document.createElement("div");
        body.className = "thb-inline-pop__body";
        body.append(content);

        pop.append(head, body);
        if (showActions) {
            const actions = document.createElement("div");
            actions.className = "thb-inline-pop__actions";
            const cancel = makeInlineAction(t("cancel", "取消"), "close-inline");
            const save = makeInlineAction(t("save", "保存"), "save-inline", "primary");
            save.dataset.inlineSave = key;
            actions.append(cancel, save);
            pop.append(actions);
        }
        return pop;
    };

    const syncInlineRepeat = (panel: HTMLElement): void => {
        const freq = panel.querySelector<HTMLSelectElement>('[data-inline-field="repeat-freq"]')?.value ?? "none";
        const intervalInput = panel.querySelector<HTMLInputElement>('[data-inline-field="repeat-interval"]');
        if (intervalInput) {
            const value = Number(intervalInput.value);
            intervalInput.value = String(Number.isFinite(value) ? Math.min(999, Math.max(1, Math.trunc(value) || 1)) : 1);
        }
        const intervalVisible = ["daily", "weekly", "monthly"].includes(freq);
        panel.querySelectorAll<HTMLElement>("[data-inline-repeat-for]").forEach((node) => {
            const keys = (node.dataset.inlineRepeatFor ?? "").split(/\s+/);
            const visible = keys.includes("interval") ? intervalVisible : freq !== "none" && keys.includes(freq);
            node.hidden = !visible;
        });
        const unit = panel.querySelector<HTMLElement>('[data-inline-field="repeat-unit"]');
        if (unit) {
            unit.textContent = freq === "weekly"
                ? t("unitWeeks", "周")
                : freq === "monthly" ? t("unitMonths", "个月") : t("unitDays", "天");
        }
        if (freq === "weekly") {
            const pressed = panel.querySelectorAll('[data-action="weekday"][aria-pressed="true"]');
            if (pressed.length === 0) {
                const todayButton = panel.querySelector<HTMLButtonElement>(`[data-action="weekday"][data-weekday="${weekdayISO(today)}"]`);
                if (todayButton) {
                    todayButton.setAttribute("aria-pressed", "true");
                    todayButton.classList.add("is-active");
                }
            }
        }
        if (freq === "weeklyCount" || freq === "monthlyCount") {
            const prefix = panel.querySelector<HTMLElement>('[data-inline-field="repeat-count-prefix"]');
            if (prefix) {
                prefix.textContent = freq === "weeklyCount"
                    ? t("countPerWeek", "每周")
                    : t("countPerMonth", "每月");
            }
            const countInput = panel.querySelector<HTMLInputElement>('[data-inline-field="repeat-count"]');
            if (countInput) {
                const max = freq === "weeklyCount" ? 7 : 31;
                const fallback = freq === "weeklyCount" ? 3 : 10;
                const raw = Number(countInput.value);
                const value = Number.isFinite(raw) && countInput.value !== ""
                    ? Math.min(max, Math.max(1, Math.trunc(raw)))
                    : fallback;
                countInput.max = String(max);
                countInput.value = String(value);
            }
        }
    };

    const buildInlineRepeat = (): HTMLElement => {
        const wrap = document.createElement("div");
        wrap.className = "thb-inline-repeat";

        const freqSelect = document.createElement("select");
        freqSelect.className = "thb-inline-input thb-inline-input--select";
        freqSelect.dataset.inlineField = "repeat-freq";
        const freqOptions: [string, string][] = [];
        if (data.kind === "task") {
            freqOptions.push(["none", t("repeatNone", "不重复")], ["daily", t("repeatDaily", "每天")], ["weekly", t("repeatWeeklyDaysMode", "每周（指定周几）")], ["monthly", t("repeatMonthlyDayMode", "每月（指定日期）")]);
        } else {
            freqOptions.push(["daily", t("repeatDaily", "每天")], ["weekly", t("repeatWeeklyDaysMode", "每周（指定周几）")], ["weeklyCount", t("repeatWeeklyCountMode", "每周 N 次")], ["monthly", t("repeatMonthlyDayMode", "每月（指定日期）")], ["monthlyCount", t("repeatMonthlyCountMode", "每月 N 次")]);
        }
        for (const [value, labelText] of freqOptions) {
            const option = document.createElement("option");
            option.value = value;
            option.textContent = labelText;
            freqSelect.append(option);
        }
        freqSelect.value = data.repeat ? data.repeat.freq : (data.kind === "habit" ? "daily" : "none");
        wrap.append(freqSelect);

        const grid = document.createElement("div");
        grid.className = "thb-inline-repeat__grid";

        const intervalField = document.createElement("label");
        intervalField.className = "thb-inline-field";
        intervalField.dataset.inlineRepeatFor = "interval";
        const intervalLabel = document.createElement("span");
        intervalLabel.className = "thb-inline-field__label";
        intervalLabel.textContent = t("intervalLabel", "间隔");
        const intervalRow = document.createElement("span");
        intervalRow.className = "thb-inline-field__inline";
        const intervalInput = makeInlineInput("repeat-interval", "number", String(data.repeat?.interval ?? 1), {min: "1", max: "999", step: "1"});
        const unitLabel = document.createElement("span");
        unitLabel.className = "thb-inline-field__unit";
        unitLabel.dataset.inlineField = "repeat-unit";
        unitLabel.textContent = t("unitDays", "天");
        intervalRow.append(intervalInput, unitLabel);
        intervalField.append(intervalLabel, intervalRow);

        const weekdayField = document.createElement("div");
        weekdayField.className = "thb-inline-field thb-inline-field--weekdays";
        weekdayField.dataset.inlineRepeatFor = "weekly";
        const weekdayLabel = document.createElement("span");
        weekdayLabel.className = "thb-inline-field__label";
        weekdayLabel.textContent = t("weekdayLabel", "星期");
        const weekdayWrap = document.createElement("div");
        weekdayWrap.className = "thb-inline-repeat__weekdays";
        const weekNames = weekdayNames(t);
        for (let weekday = 1; weekday <= 7; weekday++) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "thb-weekday thb-weekday--sm";
            button.dataset.action = "weekday";
            button.dataset.weekday = String(weekday);
            const pressed = data.repeat?.freq === "weekly" && (data.repeat.weekdays ?? []).includes(weekday);
            button.setAttribute("aria-pressed", pressed ? "true" : "false");
            button.classList.toggle("is-active", pressed);
            button.textContent = weekNames[weekday - 1] ?? String(weekday);
            weekdayWrap.append(button);
        }
        weekdayField.append(weekdayLabel, weekdayWrap);

        const countField = document.createElement("label");
        countField.className = "thb-inline-field";
        countField.dataset.inlineRepeatFor = "weeklyCount monthlyCount";
        const countLabel = document.createElement("span");
        countLabel.className = "thb-inline-field__label";
        countLabel.textContent = t("countLabel", "次数");
        const countRow = document.createElement("span");
        countRow.className = "thb-inline-field__inline";
        const countPrefix = document.createElement("span");
        countPrefix.className = "thb-inline-field__unit";
        countPrefix.dataset.inlineField = "repeat-count-prefix";
        countPrefix.textContent = t("countPerWeek", "每周");
        const initialCount = isCountBasedRule(data.repeat) ? data.repeat?.count : undefined;
        const countInput = makeInlineInput("repeat-count", "number", String(initialCount ?? 3), {min: "1", max: "31", step: "1"});
        const countSuffix = document.createElement("span");
        countSuffix.className = "thb-inline-field__unit";
        countSuffix.textContent = t("countUnit", "次");
        countRow.append(countPrefix, countInput, countSuffix);
        countField.append(countLabel, countRow);

        const monthField = document.createElement("label");
        monthField.className = "thb-inline-field";
        monthField.dataset.inlineRepeatFor = "monthly";
        const monthLabel = document.createElement("span");
        monthLabel.className = "thb-inline-field__label";
        monthLabel.textContent = t("monthDayLabel", "每月几号");
        const dayInput = makeInlineInput(
            "repeat-day",
            "number",
            String(data.repeat?.freq === "monthly" ? (data.repeat.day ?? dayOf(today)) : dayOf(today)),
            {min: "1", max: "31", step: "1"},
        );
        monthField.append(monthLabel, dayInput);

        grid.append(intervalField, weekdayField, countField, monthField);
        wrap.append(grid);
        return wrap;
    };

    const buildInlinePopover = (key: string): HTMLElement | null => {
        if (key === "priority") {
            const wrap = document.createElement("div");
            wrap.className = "thb-priority-picker";
            const current = data.priority ?? 0;
            for (const value of [0, 1, 2, 3]) {
                const button = document.createElement("button");
                button.type = "button";
                button.className = `thb-priority-option${value > 0 ? ` is-p${value}` : " is-none"}${current === value ? " is-active" : ""}`;
                button.dataset.action = "set-priority";
                button.dataset.priority = String(value);
                button.setAttribute("aria-pressed", current === value ? "true" : "false");
                const dot = document.createElement("span");
                dot.className = "thb-priority-dot";
                const label = document.createElement("span");
                label.className = "thb-priority-option__label";
                label.textContent = value === 0 ? t("priorityNone", "无优先级") : priorityText(value, t);
                const check = document.createElement("span");
                check.className = "thb-priority-option__check";
                check.textContent = "✓";
                check.setAttribute("aria-hidden", "true");
                button.append(dot, label, check);
                wrap.append(button);
            }
            return makeInlinePop(key, t("priorityLabel", "优先级"), wrap, false);
        }
        if (key === "project") {
            const wrap = document.createElement("div");
            wrap.className = "thb-project-picker";
            const available = projectList();
            const appendOption = (projectId: string, titleText: string, color: ProjectColor): void => {
                const active = (data.projectId ?? "") === projectId;
                const button = document.createElement("button");
                button.type = "button";
                button.className = `thb-project-option${active ? " is-active" : ""}`;
                button.dataset.action = "set-project";
                button.dataset.projectId = projectId;
                button.setAttribute("aria-pressed", active ? "true" : "false");
                const dot = document.createElement("span");
                dot.className = projectId ? `thb-project-dot is-color-${color}` : "thb-project-dot is-none";
                const label = document.createElement("span");
                label.className = "thb-project-option__label";
                label.textContent = titleText;
                const check = document.createElement("span");
                check.className = "thb-project-option__check";
                check.textContent = "✓";
                check.setAttribute("aria-hidden", "true");
                button.append(dot, label, check);
                wrap.append(button);
            };
            appendOption("", `📥 ${t("inboxProjectTitle", "收件箱")}`, "slate");
            for (const project of available) {
                const color = PROJECT_COLORS.includes(project.color as ProjectColor)
                    ? project.color as ProjectColor
                    : "indigo";
                appendOption(project.id, project.title, color);
            }
            if (available.length === 0) {
                const empty = document.createElement("div");
                empty.className = "thb-project-picker__empty";
                empty.textContent = t("projectPickerEmptyCustom", "还没有自定义项目，可在总览面板「项目」页新建");
                wrap.append(empty);
            }
            return makeInlinePop(key, `📁 ${t("projectLabel", "项目")}`, wrap, false);
        }
        if (key === "due") {
            const row = document.createElement("div");
            row.className = "thb-inline-pop__row";
            row.append(makeInlineInput("due", "date", data.due ?? ""));
            if (data.due) {
                const clear = makeInlineAction(t("clearDate", "清除"), "clear-inline");
                clear.dataset.inlineClear = "due";
                row.append(clear);
            }
            return makeInlinePop(key, t("dueLabel", "截止日期"), row);
        }
        if (key === "estimate") {
            const row = document.createElement("div");
            row.className = "thb-inline-pop__row";
            row.append(makeInlineInput("estimate", "number", data.estimate ? String(data.estimate) : "", {min: "0", max: "1440", step: "5", placeholder: "0"}));
            row.append(Object.assign(document.createElement("span"), {className: "thb-inline-field__unit", textContent: t("minutesUnit", "分钟")}));
            if (data.estimate) {
                const clear = makeInlineAction(t("clearDate", "清除"), "clear-inline");
                clear.dataset.inlineClear = "estimate";
                row.append(clear);
            }
            return makeInlinePop(key, t("estimateLabel", "预计耗时"), row);
        }
        if (key === "tags") {
            const input = makeInlineInput("tags", "text", formatTagsInput(data.tags), {placeholder: t("tagsPlaceholder", "用逗号分隔：工作, 健康")});
            return makeInlinePop(key, t("tagsLabel", "标签"), input);
        }
        if (key === "pomodoro") {
            const wrap = document.createElement("div");
            wrap.className = "thb-inline-pop__grid";
            wrap.append(
                inlineField(
                    `🍅 ${t("pomodoroPlanLabel", "预计番茄数")}`,
                    makeInlineInput("pomodoro-plan", "number", data.pomodoroPlan ? String(data.pomodoroPlan) : "", {min: "1", max: "999", step: "1", placeholder: t("pomodoroPlanPlaceholder", "可选，如 3")}),
                ),
                inlineField(
                    `⏱ ${t("pomodoroFocusMinutesLabel", "单次专注")}`,
                    makeInlineInput("pomodoro-focus-minutes", "number", data.pomodoroFocusMinutes ? String(data.pomodoroFocusMinutes) : "", {min: "1", max: "180", step: "1", placeholder: t("pomodoroFocusMinutesPlaceholder", "跟随全局")}),
                ),
            );
            return makeInlinePop(key, `🍅 ${t("pomodoroBlockLabel", "番茄钟")}`, wrap);
        }
        if (key === "quantity") {
            const wrap = document.createElement("div");
            wrap.className = "thb-inline-pop__grid";
            wrap.append(
                inlineField(t("qtyTarget", "目标"), makeInlineInput("quantity-target", "number", data.quantity ? String(data.quantity.target) : "", {min: "0", step: "any", placeholder: t("qtyTargetPlaceholder", "如 2000")})),
                inlineField(t("qtyUnitLabel", "单位"), makeInlineInput("quantity-unit", "text", data.quantity?.unit ?? "", {maxLength: 12, placeholder: t("qtyUnitPlaceholder", "ml / 页")})),
                inlineField(t("qtyStepLabel", "每次 +"), makeInlineInput("quantity-step", "number", data.quantity?.step ? String(data.quantity.step) : "", {min: "0", step: "any", placeholder: t("qtyStepPlaceholder", "自动")})),
            );
            if (data.quantity) {
                const clear = makeInlineAction(`${t("clearDate", "清除")}${t("quantityLabel", "数量目标")}`, "clear-inline");
                clear.dataset.inlineClear = "quantity";
                wrap.append(clear);
            }
            return makeInlinePop(key, `🎯 ${t("quantityLabel", "数量目标")}`, wrap);
        }
        if (key === "repeat") {
            const pop = makeInlinePop(key, data.kind === "habit" ? t("habitFreqLabel", "打卡频率") : t("repeatLabel", "重复"), buildInlineRepeat());
            syncInlineRepeat(pop);
            return pop;
        }
        return null;
    };

    const buildSubtaskInlinePanel = (item: ThSubtask): HTMLElement => {
        const panel = document.createElement("div");
        panel.className = "thb-subtask-inline";
        panel.dataset.subtaskPanelId = item.id;

        const head = document.createElement("div");
        head.className = "thb-subtask-inline__head";
        const title = document.createElement("span");
        title.className = "thb-subtask-inline__title";
        title.textContent = `⚙ ${t("subtaskSettingsTitle", "子任务设置")}`;
        const close = document.createElement("button");
        close.type = "button";
        close.className = "thb-inline-pop__close";
        close.dataset.action = "toggle-subtask-settings";
        close.dataset.subtaskId = item.id;
        close.textContent = "×";
        close.title = t("cancel", "取消");
        close.setAttribute("aria-label", t("cancel", "取消"));
        const headMain = document.createElement("div");
        headMain.className = "thb-subtask-inline__head-main";
        headMain.append(title);
        if (item.pomodoros || item.focusMinutes) {
            const done = item.pomodoros ?? 0;
            const focused = item.focusMinutes
                ? minutesText(item.focusMinutes, t)
                : minutesText(done * (item.pomodoroFocusMinutes ?? data.pomodoroFocusMinutes ?? 25), t);
            const stat = document.createElement("span");
            stat.className = "thb-subtask-inline__pomo-stat";
            stat.textContent = `🍅 ${fmt(t("subtaskPomoStat", "已完成 {done} 个 · {m}"), {done, m: focused})}`;
            headMain.append(stat);
        }
        head.append(headMain, close);

        const grid = document.createElement("div");
        grid.className = "thb-subtask-inline__grid";
        const addField = (labelText: string, control: HTMLElement, extraClass = ""): void => {
            const field = document.createElement("label");
            field.className = `thb-subtask-inline__field${extraClass ? ` ${extraClass}` : ""}`;
            const label = document.createElement("span");
            label.className = "thb-subtask-inline__label";
            label.textContent = labelText;
            field.append(label, control);
            grid.append(field);
        };
        addField(
            `📅 ${t("dueLabel", "截止日期")}`,
            makeInlineInput("subtask-due", "date", item.due ?? ""),
        );
        const priority = document.createElement("select");
        priority.className = "thb-inline-input thb-inline-input--select";
        priority.dataset.inlineField = "subtask-priority";
        for (const value of [0, 1, 2, 3]) {
            const option = document.createElement("option");
            option.value = String(value);
            option.textContent = value === 0 ? t("priorityNone", "无优先级") : priorityText(value, t);
            priority.append(option);
        }
        priority.value = String(item.priority ?? 0);
        addField(t("priorityLabel", "优先级"), priority);
        addField(
            `⏱ ${t("estimateLabel", "预计耗时")}`,
            makeInlineInput("subtask-estimate", "number", item.estimate ? String(item.estimate) : "", {min: "0", max: "1440", step: "5", placeholder: t("minutesUnit", "分钟")}),
        );
        addField(
            `🍅 ${t("pomodoroPlanLabel", "预计番茄数")}`,
            makeInlineInput("subtask-pomodoro-plan", "number", item.pomodoroPlan ? String(item.pomodoroPlan) : "", {min: "1", max: "999", step: "1", placeholder: t("subtaskPomoPlanPlaceholder", "可选，如 2")}),
        );
        addField(
            `🍅 ${t("pomodoroFocusMinutesLabel", "单次专注")}`,
            makeInlineInput("subtask-pomodoro-focus-minutes", "number", item.pomodoroFocusMinutes ? String(item.pomodoroFocusMinutes) : "", {min: "1", max: "180", step: "1", placeholder: t("subtaskPomoFocusPlaceholder", "跟随任务 / 全局")}),
        );
        addField(
            `# ${t("tagsLabel", "标签")}`,
            makeInlineInput("subtask-tags", "text", formatTagsInput(item.tags), {placeholder: t("tagsPlaceholder", "用逗号分隔：工作, 健康")}),
        );
        addField(
            `📝 ${t("subtaskNotesLabel", "备注")}`,
            makeInlineInput("subtask-notes", "text", item.notes ?? "", {maxLength: SUBTASK_NOTES_MAX, placeholder: t("subtaskNotesPlaceholder", "可选备注")}),
            "thb-subtask-inline__field--notes",
        );

        const actions = document.createElement("div");
        actions.className = "thb-subtask-inline__actions";
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "thb-inline-btn thb-inline-btn--danger";
        remove.dataset.action = "remove-subtask-inline";
        remove.dataset.subtaskId = item.id;
        remove.textContent = `🗑 ${t("remove", "删除")}`;
        const right = document.createElement("div");
        right.className = "thb-subtask-inline__right";
        const cancel = document.createElement("button");
        cancel.type = "button";
        cancel.className = "thb-inline-btn thb-inline-btn--ghost";
        cancel.dataset.action = "toggle-subtask-settings";
        cancel.dataset.subtaskId = item.id;
        cancel.textContent = t("cancel", "取消");
        const save = document.createElement("button");
        save.type = "button";
        save.className = "thb-inline-btn thb-inline-btn--primary";
        save.dataset.action = "save-subtask-inline";
        save.dataset.subtaskId = item.id;
        save.textContent = t("save", "保存");
        right.append(cancel, save);
        actions.append(remove, right);

        panel.append(head, grid, actions);
        return panel;
    };

    const buildWeekDots = (rule: ThRepeat, anchor: ISODate, history: Set<string>): HTMLElement => {
        const wrap = document.createElement("div");
        wrap.className = "thb-week";
        const names = weekdayNames(t);
        const week = currentWeek(today);
        const skips = new Set(data.skips ?? []);
        for (let index = 0; index < 7; index++) {
            const date = week[index];
            const cell = document.createElement("div");
            cell.className = "thb-week__cell";
            if (date === today) {
                cell.classList.add("is-today");
            }
            if (date > today) {
                cell.classList.add("is-future");
            }
            const label = document.createElement("span");
            label.className = "thb-week__wd";
            label.textContent = names[index] ?? "";
            const dot = document.createElement("span");
            dot.className = "thb-dot";
            const scheduled = isScheduledOn(rule, date, anchor);
            if (history.has(date)) {
                dot.classList.add("is-done");
            } else if (isPausedOn(data.pauses, date)) {
                dot.classList.add("is-paused");
            } else if (skips.has(date)) {
                dot.classList.add("is-skipped");
            } else if (scheduled) {
                dot.classList.add("is-scheduled");
            } else {
                dot.classList.add("is-off");
            }
            cell.title = date;
            cell.append(label, dot);
            wrap.append(cell);
        }
        return wrap;
    };

    const makeStatusSelect = (value: ThTaskStatus): HTMLSelectElement => {
        const select = document.createElement("select");
        select.className = `thb-status thb-status--${value}`;
        select.dataset.role = "status-select";
        select.title = t("statusLabel", "状态");
        select.setAttribute("aria-label", t("statusLabel", "状态"));
        for (const status of STATUSES) {
            const option = document.createElement("option");
            option.value = status;
            option.textContent = statusText(status, t);
            select.append(option);
        }
        select.value = value;
        return select;
    };

    const buildViewTools = (): HTMLElement | null => {
        const wrap = document.createElement("div");
        wrap.className = "thb-card__tools";
        const paused = isHabitPaused(data, today);
        const skippedToday = isSkippedOn(data, today);
        if (data.kind === "task" && isTaskPending(data, today)) {
            if (host.onFocus) {
                const customMinutes = data.pomodoroFocusMinutes;
                const focus = document.createElement("button");
                focus.type = "button";
                focus.className = "thb-quick-btn thb-focus-btn";
                focus.dataset.action = "focus";
                focus.textContent = customMinutes
                    ? `🍅 ${t("pomodoroFocus", "专注")} ${customMinutes}′`
                    : `🍅 ${t("pomodoroFocus", "专注")}`;
                focus.title = customMinutes
                    ? fmt(t("pomodoroFocusHintCustom", "用番茄钟专注这个任务（单次 {n} 分钟）"), {n: customMinutes})
                    : t("pomodoroFocusHint", "用番茄钟专注这个任务");
                focus.setAttribute("aria-label", focus.title);
                wrap.append(focus);
            }
            const postpone = document.createElement("select");
            postpone.className = "thb-quick-select";
            postpone.dataset.cardAction = "postpone";
            postpone.title = t("postpone", "推迟");
            postpone.setAttribute("aria-label", t("postpone", "推迟"));
            const options: [string, string][] = [
                ["", `⏰ ${t("postpone", "推迟")}`],
                ["day", t("postponeDay", "推迟 1 天")],
                ["week", t("postponeWeek", "推迟 1 周")],
                ["month", t("postponeMonth", "推迟 1 个月")],
                ["custom", t("postponeCustom", "自定义日期…")],
            ];
            for (const [value, label] of options) {
                const option = document.createElement("option");
                option.value = value;
                option.textContent = label;
                postpone.append(option);
            }
            postpone.value = "";
            wrap.append(postpone);
            if (data.repeat) {
                const skip = document.createElement("button");
                skip.type = "button";
                skip.className = "thb-quick-btn";
                skip.dataset.action = "skip";
                skip.textContent = `⏭ ${t("skipOnce", "跳过本次")}`;
                wrap.append(skip);
            }
        }
        if (data.kind === "habit") {
            if (!paused) {
                const skip = document.createElement("button");
                skip.type = "button";
                skip.className = `thb-quick-btn${skippedToday ? " is-active" : ""}`;
                skip.dataset.action = "skip-today";
                skip.textContent = skippedToday
                    ? `↩ ${t("unskipToday", "取消跳过")}`
                    : `⏭ ${t("skipToday", "跳过今日")}`;
                wrap.append(skip);
            }
            const pause = document.createElement("button");
            pause.type = "button";
            pause.className = `thb-quick-btn${paused ? " is-active" : ""}`;
            pause.dataset.action = "pause-toggle";
            pause.textContent = paused
                ? `▶ ${t("resume", "恢复")}`
                : `⏸ ${t("pause", "暂停")}`;
            wrap.append(pause);
        }
        return wrap.childElementCount > 0 ? wrap : null;
    };

    const buildHistory = (): HTMLElement | null => {
        const entries = data.log ?? [];
        if (entries.length === 0) {
            return null;
        }
        const wrap = document.createElement("div");
        wrap.className = "thb-history";
        const toggle = document.createElement("button");
        toggle.type = "button";
        toggle.className = "thb-history__toggle";
        toggle.dataset.action = "toggle-history";
        toggle.textContent = `🕘 ${t("history", "历史")} ${entries.length}`;
        wrap.append(toggle);
        if (showHistory) {
            const list = document.createElement("div");
            list.className = "thb-history__list";
            if (entries.length === 0) {
                list.append(makeBadge("thb-badge--muted", t("historyEmpty", "还没有操作记录")));
            } else {
                for (const entry of entries.slice(-20).reverse()) {
                    const item = document.createElement("div");
                    item.className = "thb-history__item";
                    const date = document.createElement("span");
                    date.className = "thb-history__date";
                    date.textContent = entry.d;
                    const text = document.createElement("span");
                    text.className = "thb-history__text";
                    text.textContent = logText(entry, t);
                    item.append(date, text);
                    list.append(item);
                }
            }
            wrap.append(list);
        }
        return wrap;
    };

    const buildQuantityControls = (paused: boolean): HTMLElement => {
        const wrap = document.createElement("div");
        wrap.className = "thb-qty";
        const quantity = data.quantity;
        if (!quantity) {
            return wrap;
        }
        const actual = data.values?.[today] ?? 0;
        const checked = isChecked(data, today);
        const locked = paused && !checked;
        const controls = document.createElement("div");
        controls.className = "thb-qty__controls";
        const dec = document.createElement("button");
        dec.type = "button";
        dec.className = "thb-qty__btn";
        dec.dataset.action = "qty-dec";
        dec.textContent = "−";
        dec.title = t("qtyDecrease", "减少");
        dec.disabled = locked;
        const input = document.createElement("input");
        input.type = "number";
        input.className = "b3-text-field thb-input thb-qty__input";
        input.dataset.cardAction = "qty-input";
        input.min = "0";
        input.step = "any";
        input.value = actual > 0 ? String(actual) : "";
        input.placeholder = "0";
        input.title = t("qtyActualTitle", "今日实际值");
        input.disabled = locked;
        const target = document.createElement("span");
        target.className = "thb-qty__target";
        target.textContent = `/ ${quantityText(quantity)}`;
        const inc = document.createElement("button");
        inc.type = "button";
        inc.className = "thb-qty__btn";
        inc.dataset.action = "qty-inc";
        inc.textContent = "＋";
        inc.title = t("qtyIncrease", "增加");
        inc.disabled = locked;
        controls.append(dec, input, target, inc);
        const bar = document.createElement("div");
        bar.className = "thb-qty__bar";
        const fill = document.createElement("i");
        const ratio = quantity.target > 0 ? Math.max(0, Math.min(1, actual / quantity.target)) : 0;
        fill.style.width = `${Math.round(ratio * 100)}%`;
        bar.append(fill);
        wrap.classList.toggle("is-done", checked);
        wrap.append(controls, bar);
        return wrap;
    };

    const buildView = (): HTMLElement => {
        const root = document.createElement("div");
        root.className = `thb-card thb-card--${data.kind}`;
        const checked = isChecked(data, today);
        const repeating = data.kind === "task" && Boolean(data.repeat);
        const paused = isHabitPaused(data, today);
        const skippedToday = isSkippedOn(data, today);
        const status = data.kind === "task" ? taskStatus(data) : undefined;
        if (data.kind === "task") {
            root.classList.toggle("is-done", status === "done");
            root.classList.toggle("is-cancelled", status === "cancelled");
            root.classList.toggle("is-checked", checked);
            root.classList.toggle("is-overdue", isTaskPending(data, today) && Boolean(data.due) && (data.due as string) < today);
        } else {
            root.classList.toggle("is-checked", checked);
            root.classList.toggle("is-paused", paused);
        }

        const main = document.createElement("div");
        main.className = "thb-card__main";
        let checkTitle: string;
        if (data.kind === "habit") {
            checkTitle = paused
                ? t("pausedBadge", "已暂停")
                : checked ? t("uncheckToday", "取消今日打卡") : t("checkToday", "今日打卡");
        } else {
            checkTitle = checked ? t("markUndone", "取消完成") : t("markDone", "标记完成");
        }
        main.append(makeCheck(checked, checkTitle, data.kind === "habit" ? (paused && !checked) : status === "cancelled"));

        const body = document.createElement("div");
        body.className = "thb-card__body";

        const title = document.createElement("input");
        title.type = "text";
        title.className = "thb-card__title thb-card__title-input";
        title.dataset.cardField = "title";
        title.value = data.title;
        title.placeholder = t(
            data.kind === "habit" ? "unnamedHabit" : "unnamedTask",
            data.kind === "habit" ? "未命名习惯" : "未命名任务",
        );
        title.title = editableTitle(t("title", "标题"));
        title.setAttribute("aria-label", t("title", "标题"));
        body.append(title);

        const inlineAnchor = (key: string, trigger: HTMLElement): HTMLElement => {
            const anchor = document.createElement("span");
            anchor.className = "thb-inline-anchor";
            anchor.dataset.inlineAnchor = key;
            anchor.append(trigger);
            if (inlineOpen === key) {
                const pop = buildInlinePopover(key);
                if (pop) {
                    anchor.classList.add("is-open");
                    anchor.append(pop);
                }
            }
            return anchor;
        };

        const meta = document.createElement("div");
        meta.className = "thb-card__meta";
        if (data.kind === "task" && !repeating && status) {
            meta.append(makeStatusSelect(status));
        }
        if (data.kind === "task") {
            const project = data.projectId
                ? projectList().find((item) => item.id === data.projectId)
                : undefined;
            if (project) {
                const color = PROJECT_COLORS.includes(project.color as ProjectColor)
                    ? project.color as ProjectColor
                    : "indigo";
                meta.append(inlineAnchor(
                    "project",
                    makeInlineButton(
                        `thb-badge thb-badge--project thb-badge--parent is-color-${color}`,
                        `↳ ${t("fromProject", "来自项目")} · ${project.title}`,
                        "project",
                        t("projectFromBadgeTitle", "来自项目（点击更换）"),
                    ),
                ));
            } else {
                meta.append(inlineAnchor("project", makeAddChip("project", t("fromProject", "来自项目"))));
            }
        }
        if (data.kind === "task") {
            if (data.due) {
                // 已完成 / 已取消的一次性任务不再提示「逾期 N 天」，只保留原截止日
                const donePlain = !repeating && (status === "done" || status === "cancelled");
                const dueLabel = donePlain ? shortDate(data.due) : dueText(data.due, today, t);
                const badge = makeInlineButton("thb-badge thb-badge--due", `📅 ${dueLabel}`, "due", data.due);
                if (donePlain) {
                    badge.classList.add("thb-badge--muted");
                } else if (isTaskPending(data, today) && data.due < today) {
                    badge.classList.add("is-overdue");
                } else if (data.due === today) {
                    badge.classList.add("is-today");
                }
                meta.append(inlineAnchor("due", badge));
            } else {
                meta.append(inlineAnchor("due", makeAddChip("due", t("dueLabel", "截止日期"))));
            }
        }
        if (data.kind === "task" && repeating && checked && data.due) {
            meta.append(makeBadge(
                "thb-badge thb-badge--done",
                `✓ ${fmt(t("nextDue", "下次 {date}"), {date: shortDate(data.due)})}`,
                data.due,
            ));
        }
        if (data.repeat) {
            meta.append(inlineAnchor(
                "repeat",
                makeInlineButton("thb-badge thb-badge--repeat", `🔁 ${repeatText(data.repeat, t)}`, "repeat", repeatText(data.repeat, t)),
            ));
        } else {
            meta.append(inlineAnchor("repeat", makeAddChip("repeat", data.kind === "habit" ? t("habitFreqLabel", "打卡频率") : t("repeatLabel", "重复"))));
        }
        if (data.kind === "task") {
            if (data.priority && data.priority > 0) {
                const badge = makeInlineButton(
                    `thb-badge thb-badge--priority is-p${data.priority}`,
                    priorityText(data.priority, t),
                    "priority",
                    t("priorityLabel", "优先级"),
                );
                meta.append(inlineAnchor("priority", badge));
            } else {
                meta.append(inlineAnchor("priority", makeAddChip("priority", t("priorityLabel", "优先级"))));
            }
        }
        if (data.kind === "task") {
            if (data.estimate) {
                meta.append(inlineAnchor(
                    "estimate",
                    makeInlineButton("thb-badge thb-badge--estimate", `⏱ ${minutesText(data.estimate, t)}`, "estimate", t("estimateLabel", "预计耗时")),
                ));
            } else {
                meta.append(inlineAnchor("estimate", makeAddChip("estimate", t("estimateLabel", "预计耗时"))));
            }
        }
        if (data.kind === "task") {
            if (data.pomodoros || data.pomodoroPlan) {
                const done = data.pomodoros ?? 0;
                const plan = data.pomodoroPlan;
                const totalFocus = data.focusMinutes ?? done * (data.pomodoroFocusMinutes ?? 25);
                const focused = totalFocus > 0 ? minutesText(totalFocus, t) : t("pomoZeroMinutes", "0 分钟");
                const pomoTitle = plan
                    ? fmt(t("pomodoroPlanBadgeTitle", "预计 {plan} 个番茄 · 已完成 {done} 个 · 累计专注 {m}"), {
                        plan,
                        done,
                        m: focused,
                    })
                    : fmt(t("pomodoroCountTitle", "已完成 {n} 个番茄 · 累计专注 {m}"), {
                        n: done,
                        m: focused,
                    });
                meta.append(inlineAnchor(
                    "pomodoro",
                    makeInlineButton("thb-badge thb-badge--pomodoro", plan ? `🍅 ${done}/${plan}` : `🍅 ${done}`, "pomodoro", pomoTitle),
                ));
            } else {
                meta.append(inlineAnchor("pomodoro", makeAddChip("pomodoro", t("pomodoroBlockLabel", "番茄钟"))));
            }
        }
        if (data.kind === "habit") {
            if (data.quantity) {
                const actual = data.values?.[today] ?? 0;
                meta.append(inlineAnchor(
                    "quantity",
                    makeInlineButton(
                        `thb-badge thb-badge--quantity${checked ? " is-done" : ""}`,
                        `🎯 ${quantityText(data.quantity, actual)}`,
                        "quantity",
                        t("quantityLabel", "数量目标"),
                    ),
                ));
            } else {
                meta.append(inlineAnchor("quantity", makeAddChip("quantity", t("quantityLabel", "数量目标"))));
            }
        }
        if (paused) {
            meta.append(makeBadge("thb-badge thb-badge--paused", `⏸ ${t("pausedBadge", "已暂停")}`));
        }
        if (skippedToday && !checked && !paused) {
            meta.append(makeBadge("thb-badge thb-badge--skipped", `⏭ ${t("skippedBadge", "已跳过")}`));
        }
        for (const tag of data.tags ?? []) {
            meta.append(makeInlineButton("thb-badge thb-badge--tag", `#${tag}`, "tags", t("tagsLabel", "标签")));
        }
        meta.append(inlineAnchor("tags", makeAddChip("tags", t("tagsLabel", "标签"))));
        const progress = subtaskProgress(data);
        if (data.kind === "task" && progress.total > 0) {
            meta.append(makeBadge("thb-badge thb-badge--progress", `☑ ${fmt(t("subtaskProgress", "{done}/{total}"), {...progress})}`));
        }
        if (meta.childElementCount > 0) {
            body.append(meta);
        }

        if (data.kind === "habit" && isQuantityHabit(data)) {
            body.append(buildQuantityControls(paused));
        }

        if (data.kind === "habit" && data.repeat) {
            const rule = data.repeat;
            const anchor = anchorOf(data, today);
            const history = new Set(data.history ?? []);
            const ctx = habitContext(data);
            const streak = currentStreak(rule, anchor, history, today, ctx);
            const best = bestStreak(rule, anchor, history, today, ctx);
            const [monthStart, monthEnd] = monthRange(today);
            const month = rangeStats(rule, anchor, history, monthStart, monthEnd, ctx);
            const stats = document.createElement("div");
            stats.className = "thb-card__stats";
            stats.append(makeBadge(
                streak > 0 ? "thb-badge thb-badge--streak" : "thb-badge thb-badge--muted",
                streak > 0 ? `🔥 ${streakText(rule, streak, t)}` : t("habitNone", "尚未开始"),
            ));
            stats.append(makeBadge("thb-badge", bestStreakText(rule, best, t)));
            stats.append(makeBadge("thb-badge", fmt(t("habitMonth", "本月 {done}/{total}"), {done: month.done, total: month.expected})));
            body.append(stats);
            body.append(buildWeekDots(rule, anchor, history));
        }

        if (data.kind === "task") {
            const list = document.createElement("div");
            list.className = "thb-card__subtasks";
            for (const item of data.subtasks ?? []) {
                const overdue = !item.done && Boolean(item.due) && (item.due as string) < today;
                const dueToday = !item.done && item.due === today;
                const row = document.createElement("div");
                row.className = `thb-subtask${item.done ? " is-done" : ""}${overdue ? " is-overdue" : ""}`;
                row.dataset.cardSubtask = item.id;
                const input = document.createElement("input");
                input.type = "checkbox";
                input.className = "thb-subtask__check";
                input.checked = item.done;
                input.dataset.subtaskId = item.id;
                const subBody = document.createElement("span");
                subBody.className = "thb-subtask__body";
                const line = document.createElement("span");
                line.className = "thb-subtask__line";
                const textInput = document.createElement("input");
                textInput.type = "text";
                textInput.className = "thb-subtask__input";
                textInput.value = item.title;
                textInput.dataset.subtaskTitleInline = item.id;
                textInput.placeholder = t("subtaskPlaceholder", "添加子任务…");
                textInput.title = editableTitle(t("subtaskTitleLabel", "子任务标题"));
                textInput.setAttribute("aria-label", t("subtaskTitleLabel", "子任务标题"));
                line.append(textInput);
                const meta = document.createElement("span");
                meta.className = "thb-subtask__meta";
                const chip = (className: string, text: string, title: string): HTMLButtonElement => {
                    const button = document.createElement("button");
                    button.type = "button";
                    button.className = `${className} thb-inline-chip`;
                    button.dataset.action = "toggle-subtask-settings";
                    button.dataset.subtaskId = item.id;
                    button.textContent = text;
                    button.title = editableTitle(title);
                    return button;
                };
                if (item.due) {
                    const dueLabel = item.done ? shortDate(item.due) : dueText(item.due, today, t);
                    meta.append(chip(
                        `thb-subtask__chip thb-subtask__chip--due${overdue ? " is-overdue" : ""}${dueToday ? " is-today" : ""}`,
                        `📅 ${dueLabel}`,
                        `${t("dueLabel", "截止日期")}：${item.due}`,
                    ));
                }
                if (item.priority && item.priority > 0) {
                    meta.append(chip(
                        `thb-subtask__chip thb-subtask__chip--priority is-p${item.priority}`,
                        priorityText(item.priority, t),
                        t("priorityLabel", "优先级"),
                    ));
                }
                if (item.estimate) {
                    meta.append(chip(
                        "thb-subtask__chip thb-subtask__chip--estimate",
                        `⏱ ${minutesText(item.estimate, t)}`,
                        t("estimateLabel", "预计耗时"),
                    ));
                }
                if (item.pomodoros || item.pomodoroPlan) {
                    const done = item.pomodoros ?? 0;
                    const plan = item.pomodoroPlan;
                    const focused = minutesText(
                        item.focusMinutes ?? done * (item.pomodoroFocusMinutes ?? data.pomodoroFocusMinutes ?? 25),
                        t,
                    );
                    const pomoTitle = plan
                        ? fmt(t("pomodoroPlanBadgeTitle", "预计 {plan} 个番茄 · 已完成 {done} 个 · 累计专注 {m}"), {
                            plan,
                            done,
                            m: focused,
                        })
                        : fmt(t("pomodoroCountTitle", "已完成 {n} 个番茄 · 累计专注 {m}"), {
                            n: done,
                            m: focused,
                        });
                    meta.append(chip(
                        "thb-subtask__chip thb-subtask__chip--pomodoro",
                        plan ? `🍅 ${done}/${plan}` : `🍅 ${done}`,
                        pomoTitle,
                    ));
                }
                for (const tag of item.tags ?? []) {
                    meta.append(chip("thb-subtask__chip thb-subtask__chip--tag", `#${tag}`, t("tagsLabel", "标签")));
                }
                if (host.onFocus && !item.done && isTaskPending(data, today)) {
                    const effectiveMinutes = item.pomodoroFocusMinutes ?? data.pomodoroFocusMinutes;
                    const focus = document.createElement("button");
                    focus.type = "button";
                    focus.className = "thb-subtask__focus";
                    focus.dataset.action = "focus-subtask";
                    focus.dataset.subtaskId = item.id;
                    focus.textContent = "🍅";
                    focus.title = effectiveMinutes
                        ? fmt(t("subtaskFocusHintCustom", "用番茄钟专注这个子任务（单次 {n} 分钟）"), {n: effectiveMinutes})
                        : t("subtaskFocusHint", "用番茄钟专注这个子任务");
                    focus.setAttribute("aria-label", focus.title);
                    line.append(focus);
                }
                const settings = document.createElement("button");
                settings.type = "button";
                settings.className = "thb-subtask__settings";
                settings.dataset.action = "toggle-subtask-settings";
                settings.dataset.subtaskId = item.id;
                settings.title = editableTitle(t("subtaskSettingsTitle", "子任务设置"));
                settings.setAttribute("aria-label", t("subtaskSettingsTitle", "子任务设置"));
                settings.innerHTML = ICON_EDIT;
                if (inlineSubtaskId === item.id) {
                    settings.classList.add("is-active");
                }
                line.append(settings);
                subBody.append(line);
                if (meta.childElementCount > 0) {
                    subBody.append(meta);
                }
                if (item.notes) {
                    const note = document.createElement("span");
                    note.className = "thb-subtask__note";
                    note.textContent = item.notes;
                    note.title = item.notes;
                    subBody.append(note);
                }
                row.append(input, subBody);
                list.append(row);
                if (inlineSubtaskId === item.id) {
                    list.append(buildSubtaskInlinePanel(item));
                }
            }
            if (inlineOpen === "add-subtask") {
                const add = document.createElement("div");
                add.className = "thb-subtask-add";
                const addInput = makeInlineInput("new-subtask-title", "text", "", {placeholder: t("subtaskPlaceholder", "添加子任务…")});
                addInput.dataset.subtaskAddInput = "1";
                const save = document.createElement("button");
                save.type = "button";
                save.className = "thb-inline-btn thb-inline-btn--primary";
                save.dataset.action = "save-add-subtask";
                save.textContent = t("add", "添加");
                const cancel = document.createElement("button");
                cancel.type = "button";
                cancel.className = "thb-inline-btn thb-inline-btn--ghost";
                cancel.dataset.action = "close-inline";
                cancel.textContent = t("cancel", "取消");
                add.append(addInput, save, cancel);
                list.append(add);
            } else {
                const toggle = document.createElement("button");
                toggle.type = "button";
                toggle.className = "thb-subtask-add-toggle";
                toggle.dataset.action = "show-add-subtask";
                toggle.textContent = `＋ ${t("addSubtask", "添加子任务")}`;
                list.append(toggle);
            }
            body.append(list);
        }

        const tools = buildViewTools();
        if (tools) {
            body.append(tools);
        }
        const history = buildHistory();
        if (history) {
            body.append(history);
        }

        if (!valid) {
            const warn = document.createElement("div");
            warn.className = "thb-card__warn";
            warn.textContent = t("invalidData", "块内容无法解析，点编辑可重新填写");
            body.append(warn);
        }

        main.append(body, makeEditButton());
        root.append(main);
        return root;
    };

    const buildSubtaskRow = (item: ThSubtask): HTMLElement => {
        const row = document.createElement("div");
        row.className = `thb-editor__subtask${item.done ? " is-done" : ""}`;
        row.dataset.subtaskRow = "1";
        row.dataset.subtaskId = item.id;
        const head = document.createElement("div");
        head.className = "thb-editor__subtask-head";
        const done = document.createElement("input");
        done.type = "checkbox";
        done.checked = item.done;
        done.dataset.subtaskDone = "1";
        done.title = t("markDone", "标记完成");
        const input = document.createElement("input");
        input.type = "text";
        input.className = "b3-text-field thb-input thb-input--subtask";
        input.dataset.subtaskTitle = "1";
        input.value = item.title;
        input.placeholder = t("subtaskPlaceholder", "添加子任务…");
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "thb-editor__remove";
        remove.dataset.action = "remove-subtask";
        remove.title = t("remove", "删除");
        remove.setAttribute("aria-label", t("remove", "删除"));
        remove.textContent = "×";
        head.append(done, input, remove);

        const fields = document.createElement("div");
        fields.className = "thb-subtask-fields";
        const addField = (labelText: string, control: HTMLElement, extraClass = ""): void => {
            const wrap = document.createElement("label");
            wrap.className = `thb-subtask-field${extraClass ? ` ${extraClass}` : ""}`;
            const label = document.createElement("span");
            label.className = "thb-subtask-field__label";
            label.textContent = labelText;
            wrap.append(label, control);
            fields.append(wrap);
        };

        const due = document.createElement("input");
        due.type = "date";
        due.className = "thb-input thb-subtask-field__control";
        due.dataset.subtaskField = "due";
        due.value = item.due ?? "";
        addField(`📅 ${t("dueLabel", "截止日期")}`, due, "thb-subtask-field--due");

        const priority = document.createElement("select");
        priority.className = "b3-select thb-select thb-subtask-field__control";
        priority.dataset.subtaskField = "priority";
        for (const value of [0, 1, 2, 3]) {
            const option = document.createElement("option");
            option.value = String(value);
            option.textContent = value === 0 ? t("priorityNone", "无优先级") : priorityText(value, t);
            priority.append(option);
        }
        priority.value = String(item.priority ?? 0);
        addField(`🚩 ${t("priorityLabel", "优先级")}`, priority, "thb-subtask-field--priority");

        const estimate = document.createElement("input");
        estimate.type = "number";
        estimate.className = "b3-text-field thb-input thb-subtask-field__control";
        estimate.dataset.subtaskField = "estimate";
        estimate.min = "1";
        estimate.max = "1440";
        estimate.step = "5";
        estimate.value = item.estimate ? String(item.estimate) : "";
        estimate.placeholder = t("subtaskEstimatePlaceholder", "如 30");
        addField(`⏱ ${t("subtaskEstimateLabel", "预计（分钟）")}`, estimate, "thb-subtask-field--estimate");

        const tags = document.createElement("input");
        tags.type = "text";
        tags.className = "b3-text-field thb-input thb-subtask-field__control";
        tags.dataset.subtaskField = "tags";
        tags.value = formatTagsInput(item.tags);
        tags.placeholder = t("subtaskTagsPlaceholder", "工作, 汇报");
        addField(`# ${t("tagsLabel", "标签")}`, tags, "thb-subtask-field--tags");

        const subPlan = document.createElement("input");
        subPlan.type = "number";
        subPlan.className = "b3-text-field thb-input thb-subtask-field__control";
        subPlan.dataset.subtaskField = "pomodoro-plan";
        subPlan.min = "1";
        subPlan.max = "999";
        subPlan.step = "1";
        subPlan.value = item.pomodoroPlan ? String(item.pomodoroPlan) : "";
        subPlan.placeholder = t("subtaskPomoPlanPlaceholder", "可选，如 2");
        addField(`🍅 ${t("pomodoroPlanLabel", "预计番茄数")}`, subPlan, "thb-subtask-field--pomodoro");

        const subFocus = document.createElement("input");
        subFocus.type = "number";
        subFocus.className = "b3-text-field thb-input thb-subtask-field__control";
        subFocus.dataset.subtaskField = "pomodoro-focus-minutes";
        subFocus.min = "1";
        subFocus.max = "180";
        subFocus.step = "1";
        subFocus.value = item.pomodoroFocusMinutes ? String(item.pomodoroFocusMinutes) : "";
        subFocus.placeholder = t("subtaskPomoFocusPlaceholder", "跟随任务 / 全局");
        addField(`🍅 ${t("pomodoroFocusMinutesLabel", "单次专注")}`, subFocus, "thb-subtask-field--pomodoro");

        const notes = document.createElement("input");
        notes.type = "text";
        notes.className = "b3-text-field thb-input thb-subtask-field__control";
        notes.dataset.subtaskField = "notes";
        notes.maxLength = SUBTASK_NOTES_MAX;
        notes.value = item.notes ?? "";
        notes.placeholder = t("subtaskNotesPlaceholder", "补充说明（可选）");
        addField(`📝 ${t("subtaskNotesLabel", "备注")}`, notes, "thb-subtask-field--notes");

        row.append(head, fields);
        return row;
    };

    const buildEditor = (draft: ThData): HTMLElement => {
        const root = document.createElement("div");
        root.className = `thb-editor thb-editor--${draft.kind}`;

        const fieldRow = (labelText: string, className: string, ...controls: (HTMLElement | string)[]): HTMLElement => {
            const row = document.createElement("div");
            row.className = `thb-editor__row${className ? ` ${className}` : ""}`;
            const label = document.createElement("span");
            label.className = "thb-editor__label";
            label.textContent = labelText;
            const box = document.createElement("div");
            box.className = "thb-editor__controls";
            box.append(...controls);
            row.append(label, box);
            return row;
        };

        const head = document.createElement("div");
        head.className = "thb-editor__head";
        const titleInput = document.createElement("input");
        titleInput.type = "text";
        titleInput.className = "b3-text-field thb-input thb-input--title";
        titleInput.dataset.field = "title";
        titleInput.value = draft.title;
        titleInput.placeholder = draft.kind === "habit"
            ? t("habitTitlePlaceholder", "想坚持什么？")
            : t("titlePlaceholder", "要做什么？");
        const kindSeg = document.createElement("div");
        kindSeg.className = "thb-seg thb-seg--editor";
        for (const kind of ["task", "habit"] as ThKind[]) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = `thb-seg__btn${kind === draft.kind ? " is-active" : ""}`;
            button.dataset.action = "kind";
            button.dataset.kind = kind;
            button.textContent = kind === "habit" ? t("habit", "习惯") : t("task", "任务");
            kindSeg.append(button);
        }
        head.append(titleInput, kindSeg);

        const grid = document.createElement("div");
        grid.className = "thb-editor__grid";

        if (draft.kind === "task") {
            const due = document.createElement("input");
            due.type = "date";
            due.className = "thb-input thb-input--date";
            due.dataset.field = "due";
            due.value = draft.due || "";
            const clear = document.createElement("button");
            clear.type = "button";
            clear.className = "thb-btn thb-btn--soft";
            clear.dataset.action = "clear-due";
            clear.textContent = t("clearDate", "清除");
            grid.append(fieldRow(t("dueLabel", "截止日期"), "thb-editor__row--due", due, clear));

            const remind = document.createElement("input");
            remind.type = "time";
            remind.className = "thb-input thb-input--time";
            remind.dataset.field = "remindTime";
            remind.step = "60";
            remind.value = draft.remindTime || "";
            const remindHint = document.createElement("span");
            remindHint.className = "thb-editor__hint";
            remindHint.textContent = t("taskRemindTimeHint", "留空沿用默认提醒时间");
            grid.append(fieldRow(t("taskRemindTimeLabel", "提醒时间"), "thb-editor__row--remind", remind, remindHint));

            const priority = document.createElement("select");
            priority.className = "b3-select thb-select";
            priority.dataset.field = "priority";
            for (const value of [0, 1, 2, 3]) {
                const option = document.createElement("option");
                option.value = String(value);
                option.textContent = value === 0 ? t("priorityNone", "无优先级") : priorityText(value, t);
                priority.append(option);
            }
            priority.value = String(draft.priority ?? 0);
            grid.append(fieldRow(t("priorityLabel", "优先级"), "", priority));

            const estimateInput = document.createElement("input");
            estimateInput.type = "number";
            estimateInput.className = "b3-text-field thb-input thb-input--estimate";
            estimateInput.dataset.field = "estimate";
            estimateInput.min = "0";
            estimateInput.max = "1440";
            estimateInput.step = "5";
            estimateInput.value = draft.estimate ? String(draft.estimate) : "";
            estimateInput.placeholder = "0";
            const estimateUnit = document.createElement("span");
            estimateUnit.className = "thb-editor__hint";
            estimateUnit.textContent = t("minutesUnit", "分钟");
            grid.append(fieldRow(t("estimateLabel", "预计耗时"), "", estimateInput, estimateUnit));

            if (!draft.repeat) {
                const statusSelect = document.createElement("select");
                statusSelect.className = "b3-select thb-select";
                statusSelect.dataset.field = "status";
                for (const status of STATUSES) {
                    const option = document.createElement("option");
                    option.value = status;
                    option.textContent = statusText(status, t);
                    statusSelect.append(option);
                }
                statusSelect.value = taskStatus(draft);
                grid.append(fieldRow(t("statusLabel", "状态"), "", statusSelect));
            }
        }

        const freqSelect = document.createElement("select");
        freqSelect.className = "b3-select thb-select";
        freqSelect.dataset.field = "repeat-freq";
        const freqOptions: [string, string][] = [];
        if (draft.kind === "task") {
            freqOptions.push(["none", t("repeatNone", "不重复")]);
            freqOptions.push(
                ["daily", t("repeatDaily", "每天")],
                ["weekly", t("repeatWeeklyDaysMode", "每周（指定周几）")],
                ["monthly", t("repeatMonthlyDayMode", "每月（指定日期）")],
            );
        } else {
            freqOptions.push(
                ["daily", t("repeatDaily", "每天")],
                ["weekly", t("repeatWeeklyDaysMode", "每周（指定周几）")],
                ["weeklyCount", t("repeatWeeklyCountMode", "每周 N 次")],
                ["monthly", t("repeatMonthlyDayMode", "每月（指定日期）")],
                ["monthlyCount", t("repeatMonthlyCountMode", "每月 N 次")],
            );
        }
        for (const [value, labelText] of freqOptions) {
            const option = document.createElement("option");
            option.value = value;
            option.textContent = labelText;
            freqSelect.append(option);
        }
        freqSelect.value = draft.repeat ? draft.repeat.freq : "none";
        const repeatRow = fieldRow(
            draft.kind === "habit" ? t("habitFreqLabel", "打卡频率") : t("repeatLabel", "重复"),
            "thb-editor__row--wide thb-editor__row--repeat",
            freqSelect,
        );
        const repeatControls = repeatRow.querySelector<HTMLElement>(".thb-editor__controls") ?? repeatRow;

        const intervalWrap = document.createElement("span");
        intervalWrap.className = "thb-editor__inline";
        intervalWrap.dataset.repeatFor = "interval";
        const intervalLabel = document.createElement("span");
        intervalLabel.className = "thb-editor__hint";
        intervalLabel.textContent = t("intervalLabel", "间隔");
        const intervalInput = document.createElement("input");
        intervalInput.type = "number";
        intervalInput.className = "b3-text-field thb-input thb-input--num";
        intervalInput.min = "1";
        intervalInput.max = "999";
        intervalInput.dataset.field = "repeat-interval";
        intervalInput.value = String(draft.repeat?.interval ?? 1);
        const unitLabel = document.createElement("span");
        unitLabel.className = "thb-editor__hint";
        unitLabel.dataset.field = "repeat-unit";
        intervalWrap.append(intervalLabel, intervalInput, unitLabel);
        repeatControls.append(intervalWrap);

        const weekdayWrap = document.createElement("span");
        weekdayWrap.className = "thb-editor__weekdays";
        weekdayWrap.dataset.repeatFor = "weekly";
        const weekNames = weekdayNames(t);
        for (let weekday = 1; weekday <= 7; weekday++) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "thb-weekday";
            button.dataset.action = "weekday";
            button.dataset.weekday = String(weekday);
            const pressed = draft.repeat?.freq === "weekly" && (draft.repeat.weekdays ?? []).includes(weekday);
            button.setAttribute("aria-pressed", pressed ? "true" : "false");
            button.classList.toggle("is-active", pressed);
            button.textContent = weekNames[weekday - 1] ?? String(weekday);
            weekdayWrap.append(button);
        }
        repeatControls.append(weekdayWrap);

        // 每周 N 次 / 每月 N 次共用的次数输入
        const countWrap = document.createElement("span");
        countWrap.className = "thb-editor__inline";
        countWrap.dataset.repeatFor = "weeklyCount monthlyCount";
        const countPrefix = document.createElement("span");
        countPrefix.className = "thb-editor__hint";
        countPrefix.dataset.field = "repeat-count-prefix";
        const countInput = document.createElement("input");
        countInput.type = "number";
        countInput.className = "b3-text-field thb-input thb-input--num";
        countInput.min = "1";
        countInput.max = "7";
        countInput.dataset.field = "repeat-count";
        const initialCount = isCountBasedRule(draft.repeat) ? draft.repeat?.count : undefined;
        countInput.value = String(initialCount ?? 3);
        const countSuffix = document.createElement("span");
        countSuffix.className = "thb-editor__hint";
        countSuffix.textContent = t("countUnit", "次");
        countWrap.append(countPrefix, countInput, countSuffix);
        repeatControls.append(countWrap);

        const monthWrap = document.createElement("span");
        monthWrap.className = "thb-editor__inline";
        monthWrap.dataset.repeatFor = "monthly";
        const monthLabel = document.createElement("span");
        monthLabel.className = "thb-editor__hint";
        monthLabel.textContent = t("monthDayLabel", "每月几号");
        const dayInput = document.createElement("input");
        dayInput.type = "number";
        dayInput.className = "b3-text-field thb-input thb-input--num";
        dayInput.min = "1";
        dayInput.max = "31";
        dayInput.dataset.field = "repeat-day";
        dayInput.value = String(draft.repeat?.freq === "monthly" ? (draft.repeat.day ?? dayOf(today)) : dayOf(today));
        monthWrap.append(monthLabel, dayInput);
        repeatControls.append(monthWrap);
        grid.append(repeatRow);

        if (draft.kind === "task") {
            const pomoWrap = document.createElement("div");
            pomoWrap.className = "thb-editor__pomo";

            const buildField = (
                labelText: string,
                field: string,
                value: string,
                placeholder: string,
                min: number,
                max: number,
                unitText: string,
            ): HTMLElement => {
                const item = document.createElement("label");
                item.className = "thb-editor__pomo-field";
                const label = document.createElement("span");
                label.className = "thb-editor__pomo-label";
                label.textContent = labelText;
                const input = document.createElement("input");
                input.type = "number";
                input.className = "b3-text-field thb-input thb-input--pomo";
                input.dataset.field = field;
                input.min = String(min);
                input.max = String(max);
                input.step = "1";
                input.value = value;
                input.placeholder = placeholder;
                const unit = document.createElement("span");
                unit.className = "thb-editor__pomo-unit";
                unit.textContent = unitText;
                item.append(label, input, unit);
                return item;
            };

            pomoWrap.append(
                buildField(
                    `🍅 ${t("pomodoroPlanLabel", "预计番茄数")}`,
                    "pomodoro-plan",
                    draft.pomodoroPlan ? String(draft.pomodoroPlan) : "",
                    t("pomodoroPlanPlaceholder", "可选，如 3"),
                    1,
                    999,
                    t("pomodoroPlanUnit", "个番茄"),
                ),
                buildField(
                    `⏱ ${t("pomodoroFocusMinutesLabel", "单次专注")}`,
                    "pomodoro-focus-minutes",
                    draft.pomodoroFocusMinutes ? String(draft.pomodoroFocusMinutes) : "",
                    t("pomodoroFocusMinutesPlaceholder", "跟随全局"),
                    1,
                    180,
                    t("pomodoroMinutesPerSession", "分钟 / 番茄"),
                ),
            );
            const hint = document.createElement("div");
            hint.className = "thb-editor__pomo-hint";
            hint.textContent = t("pomodoroBlockHint", "留空则跟随面板里的番茄钟设置；保存后卡片上的「专注」会按这里的单次时长运行，并按计划番茄数显示完成进度");
            pomoWrap.append(hint);
            grid.append(fieldRow(
                `🍅 ${t("pomodoroBlockLabel", "番茄钟")}`,
                "thb-editor__row--wide thb-editor__row--pomodoro",
                pomoWrap,
            ));
        }

        if (draft.kind === "habit") {
            const qtyWrap = document.createElement("div");
            qtyWrap.className = "thb-editor__qty";
            const targetLabel = document.createElement("span");
            targetLabel.className = "thb-editor__hint";
            targetLabel.textContent = t("qtyTarget", "目标");
            const targetInput = document.createElement("input");
            targetInput.type = "number";
            targetInput.className = "b3-text-field thb-input thb-input--qty";
            targetInput.dataset.field = "quantity-target";
            targetInput.min = "0";
            targetInput.step = "any";
            targetInput.value = draft.quantity ? String(draft.quantity.target) : "";
            targetInput.placeholder = t("qtyTargetPlaceholder", "如 2000");
            const unitLabel = document.createElement("span");
            unitLabel.className = "thb-editor__hint";
            unitLabel.textContent = t("qtyUnitLabel", "单位");
            const unitInput = document.createElement("input");
            unitInput.type = "text";
            unitInput.className = "b3-text-field thb-input thb-input--unit";
            unitInput.dataset.field = "quantity-unit";
            unitInput.maxLength = 12;
            unitInput.value = draft.quantity?.unit ?? "";
            unitInput.placeholder = t("qtyUnitPlaceholder", "ml / 页");
            const stepLabel = document.createElement("span");
            stepLabel.className = "thb-editor__hint";
            stepLabel.textContent = t("qtyStepLabel", "每次 +");
            const stepInput = document.createElement("input");
            stepInput.type = "number";
            stepInput.className = "b3-text-field thb-input thb-input--qty";
            stepInput.dataset.field = "quantity-step";
            stepInput.min = "0";
            stepInput.step = "any";
            stepInput.value = draft.quantity?.step ? String(draft.quantity.step) : "";
            stepInput.placeholder = t("qtyStepPlaceholder", "自动");
            qtyWrap.append(targetLabel, targetInput, unitLabel, unitInput, stepLabel, stepInput);
            grid.append(fieldRow(t("quantityEditorLabel", "数量型目标（可选）"), "thb-editor__row--wide thb-editor__row--qty", qtyWrap));
        }

        const tagsInput = document.createElement("input");
        tagsInput.type = "text";
        tagsInput.className = "b3-text-field thb-input";
        tagsInput.dataset.field = "tags";
        tagsInput.value = formatTagsInput(draft.tags);
        tagsInput.placeholder = t("tagsPlaceholder", "用逗号分隔：工作, 健康");
        grid.append(fieldRow(t("tagsLabel", "标签"), "thb-editor__row--wide", tagsInput));

        if (draft.kind === "task") {
            const wrap = document.createElement("div");
            wrap.className = "thb-editor__row thb-editor__row--wide thb-editor__row--subtasks";
            const labelWrap = document.createElement("div");
            labelWrap.className = "thb-editor__subtask-label";
            const label = document.createElement("span");
            label.className = "thb-editor__label";
            label.textContent = t("subtasksLabel", "子任务");
            const hint = document.createElement("span");
            hint.className = "thb-editor__subtask-hint";
            hint.textContent = t("subtaskSettingsHint", "每个子任务都可以有自己的截止日期、优先级、预计耗时、标签和备注；全部子任务完成时，父任务会自动完成");
            labelWrap.append(label, hint);
            const box = document.createElement("div");
            box.className = "thb-editor__controls thb-editor__controls--stack";
            const list = document.createElement("div");
            list.className = "thb-editor__subtasks";
            list.dataset.role = "subtask-list";
            for (const item of draft.subtasks ?? []) {
                list.append(buildSubtaskRow(item));
            }
            const add = document.createElement("button");
            add.type = "button";
            add.className = "thb-btn thb-btn--soft thb-btn--add";
            add.dataset.action = "add-subtask";
            add.textContent = `＋ ${t("addSubtask", "添加子任务")}`;
            box.append(list, add);
            wrap.append(labelWrap, box);
            grid.append(wrap);
        }

        const actions = document.createElement("div");
        actions.className = "thb-editor__actions";
        const tip = document.createElement("span");
        tip.className = "thb-editor__tip";
        tip.textContent = "Ctrl / ⌘ + Enter";
        const cancel = document.createElement("button");
        cancel.type = "button";
        cancel.className = "thb-btn thb-btn--cancel";
        cancel.dataset.action = "cancel";
        cancel.textContent = t("cancel", "取消");
        const save = document.createElement("button");
        save.type = "button";
        save.className = "thb-btn thb-btn--primary";
        save.dataset.action = "save";
        save.textContent = t("save", "保存");
        actions.append(tip, cancel, save);
        root.append(head, grid, actions);
        return root;
    };

    const query = <T extends HTMLElement>(selector: string): T | null => element.querySelector<T>(selector);

    const syncRepeatControls = (): void => {
        const freq = query<HTMLSelectElement>('[data-field="repeat-freq"]')?.value ?? "none";
        const intervalInput = query<HTMLInputElement>('[data-field="repeat-interval"]');
        if (intervalInput) {
            const value = Number(intervalInput.value);
            intervalInput.value = String(Number.isFinite(value) ? Math.min(999, Math.max(1, Math.trunc(value) || 1)) : 1);
        }
        const intervalVisible = ["daily", "weekly", "monthly"].includes(freq);
        element.querySelectorAll<HTMLElement>("[data-repeat-for]").forEach((node) => {
            const keys = (node.dataset.repeatFor ?? "").split(/\s+/);
            let visible: boolean;
            if (keys.includes("interval")) {
                visible = intervalVisible;
            } else {
                visible = freq !== "none" && keys.includes(freq);
            }
            node.hidden = !visible;
        });
        const unit = query<HTMLElement>('[data-field="repeat-unit"]');
        if (unit) {
            unit.textContent = freq === "weekly"
                ? t("unitWeeks", "周")
                : freq === "monthly" ? t("unitMonths", "个月") : t("unitDays", "天");
        }
        if (freq === "weekly") {
            const pressed = element.querySelectorAll('[data-action="weekday"][aria-pressed="true"]');
            if (pressed.length === 0) {
                const todayButton = query<HTMLButtonElement>(`[data-action="weekday"][data-weekday="${weekdayISO(today)}"]`);
                if (todayButton) {
                    todayButton.setAttribute("aria-pressed", "true");
                    todayButton.classList.add("is-active");
                }
            }
        }
        if (freq === "weeklyCount" || freq === "monthlyCount") {
            const prefix = query<HTMLElement>('[data-field="repeat-count-prefix"]');
            if (prefix) {
                prefix.textContent = freq === "weeklyCount"
                    ? t("countPerWeek", "每周")
                    : t("countPerMonth", "每月");
            }
            const countInput = query<HTMLInputElement>('[data-field="repeat-count"]');
            if (countInput) {
                const max = freq === "weeklyCount" ? 7 : 31;
                countInput.max = String(max);
                const fallback = freq === "weeklyCount" ? 3 : 10;
                const raw = Number(countInput.value);
                const value = Number.isFinite(raw) && countInput.value !== ""
                    ? Math.min(max, Math.max(1, Math.trunc(raw)))
                    : fallback;
                countInput.value = String(value);
            }
        }
    };

    /** 读取编辑器内当前填写的值，按 base.kind 应用成数据。 */
    const collectEditor = (base: ThData): ThData => {
        const titleInput = query<HTMLInputElement>('[data-field="title"]');
        const dueInput = query<HTMLInputElement>('[data-field="due"]');
        const remindTimeInput = query<HTMLInputElement>('[data-field="remindTime"]');
        const prioritySelect = query<HTMLSelectElement>('[data-field="priority"]');
        const estimateInput = query<HTMLInputElement>('[data-field="estimate"]');
        const statusSelect = query<HTMLSelectElement>('[data-field="status"]');
        const tagsInput = query<HTMLInputElement>('[data-field="tags"]');
        const freqSelect = query<HTMLSelectElement>('[data-field="repeat-freq"]');
        const intervalInput = query<HTMLInputElement>('[data-field="repeat-interval"]');
        const dayInput = query<HTMLInputElement>('[data-field="repeat-day"]');
        const countInput = query<HTMLInputElement>('[data-field="repeat-count"]');
        const weekdays = Array.from(element.querySelectorAll<HTMLButtonElement>('[data-action="weekday"][aria-pressed="true"]'))
            .map((button) => Number(button.dataset.weekday))
            .filter((value) => Number.isInteger(value));
        const subtasks: ThSubtask[] = [];
        element.querySelectorAll<HTMLElement>("[data-subtask-row]").forEach((row) => {
            const text = row.querySelector<HTMLInputElement>("[data-subtask-title]")?.value.trim() ?? "";
            if (!text) {
                return;
            }
            const done = row.querySelector<HTMLInputElement>("[data-subtask-done]")?.checked ?? false;
            const id = row.dataset.subtaskId || newId();
            const subtask: ThSubtask = {id, title: text, done};
            const existingSubtask = (base.subtasks ?? []).find((entry) => entry.id === id);
            if (existingSubtask?.pomodoros) {
                subtask.pomodoros = existingSubtask.pomodoros;
            }
            if (existingSubtask?.focusMinutes) {
                subtask.focusMinutes = existingSubtask.focusMinutes;
            }
            const dueValue = row.querySelector<HTMLInputElement>('[data-subtask-field="due"]')?.value ?? "";
            if (dueValue && isValidISO(dueValue)) {
                subtask.due = dueValue;
            }
            const priorityRaw = Number(row.querySelector<HTMLSelectElement>('[data-subtask-field="priority"]')?.value ?? 0);
            if (Number.isInteger(priorityRaw) && priorityRaw >= 1 && priorityRaw <= 3) {
                subtask.priority = priorityRaw as ThPriority;
            }
            const estimateRaw = row.querySelector<HTMLInputElement>('[data-subtask-field="estimate"]')?.value.trim() ?? "";
            const estimate = Number(estimateRaw);
            if (estimateRaw !== "" && Number.isFinite(estimate) && estimate > 0) {
                subtask.estimate = Math.min(1440, Math.max(1, Math.round(estimate)));
            }
            const tags = parseTagsInput(row.querySelector<HTMLInputElement>('[data-subtask-field="tags"]')?.value ?? "");
            if (tags.length > 0) {
                subtask.tags = tags;
            }
            const subPlanRaw = row.querySelector<HTMLInputElement>('[data-subtask-field="pomodoro-plan"]')?.value.trim() ?? "";
            const subPlan = Number(subPlanRaw);
            if (subPlanRaw !== "" && Number.isFinite(subPlan) && subPlan > 0) {
                subtask.pomodoroPlan = Math.min(999, Math.max(1, Math.round(subPlan)));
            }
            const subFocusRaw = row.querySelector<HTMLInputElement>('[data-subtask-field="pomodoro-focus-minutes"]')?.value.trim() ?? "";
            const subFocus = Number(subFocusRaw);
            if (subFocusRaw !== "" && Number.isFinite(subFocus) && subFocus > 0) {
                subtask.pomodoroFocusMinutes = Math.min(180, Math.max(1, Math.round(subFocus)));
            }
            const notes = row.querySelector<HTMLInputElement>('[data-subtask-field="notes"]')?.value.trim() ?? "";
            if (notes) {
                subtask.notes = notes.slice(0, SUBTASK_NOTES_MAX);
            }
            subtasks.push(subtask);
        });

        const anchor = base.created || today;
        const freq = freqSelect?.value ?? "none";
        let repeat: ThRepeat | null = null;
        if (freq === "daily" || freq === "weekly" || freq === "monthly" || freq === "weeklyCount" || freq === "monthlyCount") {
            const rawInterval = Number(intervalInput?.value);
            const interval = Number.isFinite(rawInterval) ? Math.min(999, Math.max(1, Math.trunc(rawInterval) || 1)) : 1;
            if (freq === "weekly") {
                repeat = normalizeRepeat({freq, interval, weekdays}, anchor);
            } else if (freq === "monthly") {
                const rawDay = Number(dayInput?.value);
                repeat = normalizeRepeat({freq, interval, day: Number.isFinite(rawDay) ? rawDay : dayOf(today)}, anchor);
            } else if (freq === "weeklyCount" || freq === "monthlyCount") {
                const rawCount = Number(countInput?.value);
                const count = Number.isFinite(rawCount) ? rawCount : undefined;
                repeat = normalizeRepeat({freq, count}, anchor);
            } else {
                repeat = normalizeRepeat({freq, interval}, anchor);
            }
        }

        const patch: DataPatch = {
            title: titleInput?.value ?? "",
            tags: parseTagsInput(tagsInput?.value ?? ""),
            subtasks,
            repeat,
        };
        if (base.kind === "task") {
            patch.due = dueInput?.value || null;
            patch.remindTime = remindTimeInput?.value || null;
            const priority = Number(prioritySelect?.value);
            patch.priority = (priority === 1 || priority === 2 || priority === 3 ? priority : 0) as ThPriority;
            const estimateRaw = estimateInput?.value.trim() ?? "";
            patch.estimate = estimateRaw === "" ? null : Number(estimateRaw);
            const planInput = query<HTMLInputElement>('[data-field="pomodoro-plan"]');
            const planRaw = planInput?.value.trim() ?? "";
            const planNum = Number(planRaw);
            patch.pomodoroPlan = planRaw === "" || !Number.isFinite(planNum) || planNum <= 0
                ? null
                : Math.min(999, Math.max(1, Math.round(planNum)));
            const pomoMinutesInput = query<HTMLInputElement>('[data-field="pomodoro-focus-minutes"]');
            const pomoMinutesRaw = pomoMinutesInput?.value.trim() ?? "";
            const pomoMinutesNum = Number(pomoMinutesRaw);
            patch.pomodoroFocusMinutes = pomoMinutesRaw === "" || !Number.isFinite(pomoMinutesNum) || pomoMinutesNum <= 0
                ? null
                : Math.min(180, Math.max(1, Math.round(pomoMinutesNum)));
            if (statusSelect && !repeat) {
                const value = statusSelect.value;
                patch.status = (value === "doing" || value === "done" || value === "cancelled" ? value : "todo") as ThTaskStatus;
            }
        } else {
            const targetInput = query<HTMLInputElement>('[data-field="quantity-target"]');
            const unitInput = query<HTMLInputElement>('[data-field="quantity-unit"]');
            const stepInput = query<HTMLInputElement>('[data-field="quantity-step"]');
            const targetRaw = targetInput?.value.trim() ?? "";
            const target = Number(targetRaw);
            if (targetRaw !== "" && Number.isFinite(target) && target > 0) {
                const quantity: {target: number; unit?: string; step?: number} = {target};
                const unit = unitInput?.value.trim() ?? "";
                if (unit) {
                    quantity.unit = unit;
                }
                const step = Number(stepInput?.value);
                if (stepInput?.value.trim() && Number.isFinite(step) && step > 0) {
                    quantity.step = step;
                }
                patch.quantity = quantity;
            } else {
                patch.quantity = null;
            }
        }
        return applyPatch(base, patch, today);
    };

    /* ---------- v0.11 卡片内直接编辑：保存处理器 ---------- */

    const saveInline = (key: string): void => {
        const panel = element.querySelector<HTMLElement>(`.thb-inline-pop[data-inline-panel="${key}"]`);
        if (!panel) {
            return;
        }
        const fieldValue = (name: string): string => {
            const control = panel.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-inline-field="${name}"]`);
            return control?.value ?? "";
        };
        if (key === "due") {
            const raw = fieldValue("due");
            commit(applyPatch(data, {due: raw && isValidISO(raw) ? raw : null}, today));
            return;
        }
        if (key === "estimate") {
            const raw = fieldValue("estimate").trim();
            if (raw === "") {
                commit(applyPatch(data, {estimate: null}, today));
                return;
            }
            const value = Number(raw);
            if (!Number.isFinite(value) || value <= 0) {
                showMessage(t("inlineNumberInvalid", "请输入大于 0 的数字"), 3000, "info");
                return;
            }
            commit(applyPatch(data, {estimate: Math.min(1440, Math.max(1, Math.round(value)))}, today));
            return;
        }
        if (key === "tags") {
            commit(applyPatch(data, {tags: parseTagsInput(fieldValue("tags"))}, today));
            return;
        }
        if (key === "pomodoro") {
            const parseMinutes = (raw: string, min: number, max: number): number | null => {
                const trimmed = raw.trim();
                if (trimmed === "") {
                    return null;
                }
                const value = Number(trimmed);
                if (!Number.isFinite(value) || value <= 0) {
                    return Number.NaN;
                }
                return Math.min(max, Math.max(min, Math.round(value)));
            };
            const plan = parseMinutes(fieldValue("pomodoro-plan"), 1, 999);
            const focus = parseMinutes(fieldValue("pomodoro-focus-minutes"), 1, 180);
            if (Number.isNaN(plan) || Number.isNaN(focus)) {
                showMessage(t("inlineNumberInvalid", "请输入大于 0 的数字"), 3000, "info");
                return;
            }
            commit(applyPatch(data, {pomodoroPlan: plan, pomodoroFocusMinutes: focus}, today));
            return;
        }
        if (key === "quantity") {
            const targetRaw = fieldValue("quantity-target").trim();
            if (targetRaw === "") {
                commit(applyPatch(data, {quantity: null}, today));
                return;
            }
            const target = Number(targetRaw);
            if (!Number.isFinite(target) || target <= 0) {
                showMessage(t("inlineNumberInvalid", "请输入大于 0 的数字"), 3000, "info");
                return;
            }
            const quantity: {target: number; unit?: string; step?: number} = {target};
            const unit = fieldValue("quantity-unit").trim();
            if (unit) {
                quantity.unit = unit.slice(0, 12);
            }
            const stepRaw = fieldValue("quantity-step").trim();
            const step = Number(stepRaw);
            if (stepRaw !== "" && Number.isFinite(step) && step > 0) {
                quantity.step = step;
            }
            commit(applyPatch(data, {quantity}, today));
            return;
        }
        if (key === "repeat") {
            const freq = fieldValue("repeat-freq");
            const anchor = data.created || today;
            let repeat: ThRepeat | null = null;
            if (freq === "daily" || freq === "weekly" || freq === "monthly" || freq === "weeklyCount" || freq === "monthlyCount") {
                const rawInterval = Number(fieldValue("repeat-interval"));
                const interval = Number.isFinite(rawInterval) ? Math.min(999, Math.max(1, Math.trunc(rawInterval) || 1)) : 1;
                if (freq === "weekly") {
                    const weekdays = Array.from(panel.querySelectorAll<HTMLButtonElement>('[data-action="weekday"][aria-pressed="true"]'))
                        .map((button) => Number(button.dataset.weekday))
                        .filter((value) => Number.isInteger(value));
                    repeat = normalizeRepeat({freq, interval, weekdays}, anchor);
                } else if (freq === "monthly") {
                    const rawDay = Number(fieldValue("repeat-day"));
                    repeat = normalizeRepeat({freq, interval, day: Number.isFinite(rawDay) ? rawDay : dayOf(today)}, anchor);
                } else if (freq === "weeklyCount" || freq === "monthlyCount") {
                    const rawCount = Number(fieldValue("repeat-count"));
                    const count = Number.isFinite(rawCount) ? rawCount : undefined;
                    repeat = normalizeRepeat({freq, count}, anchor);
                } else {
                    repeat = normalizeRepeat({freq, interval}, anchor);
                }
            }
            commit(applyPatch(data, {repeat}, today));
        }
    };

    const saveSubtaskInline = (subtaskId: string): void => {
        const panel = Array.from(element.querySelectorAll<HTMLElement>(".thb-subtask-inline"))
            .find((node) => node.dataset.subtaskPanelId === subtaskId);
        const item = (data.subtasks ?? []).find((subtask) => subtask.id === subtaskId);
        if (!panel || !item) {
            return;
        }
        const value = (name: string): string => panel.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-inline-field="${name}"]`)?.value ?? "";
        const next: ThSubtask = {id: item.id, title: item.title, done: item.done};
        if (item.pomodoros) {
            next.pomodoros = item.pomodoros;
        }
        if (item.focusMinutes) {
            next.focusMinutes = item.focusMinutes;
        }
        const due = value("subtask-due");
        if (due && isValidISO(due)) {
            next.due = due;
        }
        const priorityRaw = Number(value("subtask-priority"));
        if (priorityRaw === 1 || priorityRaw === 2 || priorityRaw === 3) {
            next.priority = priorityRaw as ThPriority;
        }
        const estimateRaw = value("subtask-estimate").trim();
        const estimate = Number(estimateRaw);
        if (estimateRaw !== "" && Number.isFinite(estimate) && estimate > 0) {
            next.estimate = Math.min(1440, Math.max(1, Math.round(estimate)));
        }
        const tags = parseTagsInput(value("subtask-tags"));
        if (tags.length > 0) {
            next.tags = tags;
        }
        const subPlanRaw = value("subtask-pomodoro-plan").trim();
        const subPlan = Number(subPlanRaw);
        if (subPlanRaw !== "" && Number.isFinite(subPlan) && subPlan > 0) {
            next.pomodoroPlan = Math.min(999, Math.max(1, Math.round(subPlan)));
        }
        const subFocusRaw = value("subtask-pomodoro-focus-minutes").trim();
        const subFocus = Number(subFocusRaw);
        if (subFocusRaw !== "" && Number.isFinite(subFocus) && subFocus > 0) {
            next.pomodoroFocusMinutes = Math.min(180, Math.max(1, Math.round(subFocus)));
        }
        const notes = value("subtask-notes").trim();
        if (notes) {
            next.notes = notes.slice(0, SUBTASK_NOTES_MAX);
        }
        const subtasks = (data.subtasks ?? []).map((subtask) => subtask.id === subtaskId ? next : subtask);
        commit(applyPatch(data, {subtasks}, today));
    };

    const removeSubtaskInline = (subtaskId: string): void => {
        const subtasks = (data.subtasks ?? []).filter((subtask) => subtask.id !== subtaskId);
        commit(applyPatch(data, {subtasks}, today));
    };

    const saveAddSubtask = (): void => {
        const input = element.querySelector<HTMLInputElement>("[data-subtask-add-input]");
        const titleText = input?.value.trim() ?? "";
        if (!titleText) {
            inlineOpen = null;
            paint();
            return;
        }
        const subtasks = [...(data.subtasks ?? []), {id: newId(), title: titleText, done: false}];
        commit(applyPatch(data, {subtasks}, today));
    };

    const paint = (focusTitle = false): void => {
        confirmRemoveSubtaskId = null;
        element.replaceChildren();
        if (editing) {
            element.append(buildEditor(editorData));
            syncRepeatControls();
            if (focusTitle) {
                const titleInput = query<HTMLInputElement>('[data-field="title"]');
                titleInput?.focus();
                if (titleInput && typeof titleInput.setSelectionRange === "function") {
                    titleInput.setSelectionRange(titleInput.value.length, titleInput.value.length);
                }
            }
        } else {
            element.append(buildView());
            if (inlineOpen === "add-subtask") {
                element.querySelector<HTMLInputElement>("[data-subtask-add-input]")?.focus();
            } else if (inlineSubtaskId) {
                const panel = Array.from(element.querySelectorAll<HTMLElement>(".thb-subtask-inline"))
                    .find((node) => node.dataset.subtaskPanelId === inlineSubtaskId);
                panel?.querySelector<HTMLElement>("input, select")?.focus();
            } else if (inlineOpen) {
                const pop = element.querySelector<HTMLElement>(".thb-inline-pop");
                const first = pop?.querySelector<HTMLElement>(".thb-inline-pop__body input:not([type='checkbox']), .thb-inline-pop__body select");
                if (first instanceof HTMLInputElement && first.type !== "date") {
                    first.focus();
                    if (first.type === "text" && typeof first.setSelectionRange === "function") {
                        first.setSelectionRange(first.value.length, first.value.length);
                    }
                } else {
                    first?.focus();
                }
            }
        }
    };

    const handleAction = (action: string, target: HTMLElement): void => {
        switch (action) {
            case "focus": {
                host.onFocus?.({
                    title: data.title || t("unnamedTask", "未命名任务"),
                    focusMinutes: data.pomodoroFocusMinutes,
                });
                return;
            }
            case "focus-subtask": {
                const id = target.dataset.subtaskId ?? "";
                const subtask = (data.subtasks ?? []).find((item) => item.id === id);
                if (!subtask || subtask.done || !isTaskPending(data, today)) {
                    return;
                }
                host.onFocus?.({
                    title: data.title || t("unnamedTask", "未命名任务"),
                    focusMinutes: subtask.pomodoroFocusMinutes ?? data.pomodoroFocusMinutes,
                    subtaskId: subtask.id,
                    subtaskTitle: subtask.title,
                });
                return;
            }
            case "check": {
                commit(toggleCheck(data, today));
                return;
            }
            case "skip": {
                commit(skipCurrent(data, today));
                return;
            }
            case "skip-today": {
                commit(toggleSkipToday(data, today));
                return;
            }
            case "pause-toggle": {
                commit(togglePause(data, today));
                return;
            }
            case "qty-dec": {
                commit(bumpHabitValue(data, -1, today));
                return;
            }
            case "qty-inc": {
                commit(bumpHabitValue(data, 1, today));
                return;
            }
            case "toggle-history": {
                showHistory = !showHistory;
                paint();
                return;
            }
            case "edit": {
                inlineOpen = null;
                inlineSubtaskId = null;
                editing = true;
                editorKind = data.kind;
                editorData = data;
                paint(data.title === "");
                return;
            }
            case "cancel": {
                editing = false;
                paint();
                return;
            }
            case "save": {
                const next = collectEditor(editorData);
                editing = false;
                commit(next);
                return;
            }
            case "open-inline": {
                const key = target.dataset.inline ?? "";
                if (!key) {
                    return;
                }
                inlineSubtaskId = null;
                inlineOpen = inlineOpen === key ? null : key;
                paint();
                return;
            }
            case "close-inline": {
                inlineOpen = null;
                inlineSubtaskId = null;
                paint();
                return;
            }
            case "save-inline": {
                saveInline(target.dataset.inlineSave ?? "");
                return;
            }
            case "set-priority": {
                const raw = Number(target.dataset.priority);
                const priority = (raw === 1 || raw === 2 || raw === 3 ? raw : 0) as ThPriority;
                if (priority === (data.priority ?? 0)) {
                    inlineOpen = null;
                    paint();
                    return;
                }
                commit(applyPatch(data, {priority}, today));
                return;
            }
            case "set-project": {
                const nextId = target.dataset.projectId ?? "";
                if (nextId === (data.projectId ?? "")) {
                    inlineOpen = null;
                    paint();
                    return;
                }
                commit(applyPatch(data, {projectId: nextId || null}, today));
                return;
            }
            case "clear-inline": {
                const key = target.dataset.inlineClear ?? "";
                if (key === "due") {
                    commit(applyPatch(data, {due: null}, today));
                } else if (key === "estimate") {
                    commit(applyPatch(data, {estimate: null}, today));
                } else if (key === "quantity") {
                    commit(applyPatch(data, {quantity: null}, today));
                }
                return;
            }
            case "toggle-subtask-settings": {
                const id = target.dataset.subtaskId ?? "";
                if (!id) {
                    return;
                }
                inlineOpen = null;
                inlineSubtaskId = inlineSubtaskId === id ? null : id;
                paint();
                return;
            }
            case "save-subtask-inline": {
                saveSubtaskInline(target.dataset.subtaskId ?? "");
                return;
            }
            case "remove-subtask-inline": {
                const id = target.dataset.subtaskId ?? "";
                if (!id) {
                    return;
                }
                if (confirmRemoveSubtaskId !== id) {
                    confirmRemoveSubtaskId = id;
                    target.classList.add("is-confirming");
                    target.textContent = t("confirmRemove", "再点一次删除");
                    return;
                }
                confirmRemoveSubtaskId = null;
                removeSubtaskInline(id);
                return;
            }
            case "show-add-subtask": {
                inlineSubtaskId = null;
                inlineOpen = "add-subtask";
                paint();
                return;
            }
            case "save-add-subtask": {
                saveAddSubtask();
                return;
            }
            case "kind": {
                const kind = target.dataset.kind === "habit" ? "habit" : "task";
                if (kind === editorKind) {
                    return;
                }
                const base = editorKind === data.kind ? data : setKind(data, editorKind, today);
                const kept = collectEditor(base);
                editorKind = kind;
                editorData = setKind(kept, kind, today);
                paint(false);
                return;
            }
            case "clear-due": {
                const dueInput = query<HTMLInputElement>('[data-field="due"]');
                if (dueInput) {
                    dueInput.value = "";
                }
                const remindInput = query<HTMLInputElement>('[data-field="remindTime"]');
                if (remindInput) {
                    remindInput.value = "";
                }
                return;
            }
            case "add-subtask": {
                const list = query<HTMLElement>('[data-role="subtask-list"]');
                if (!list) {
                    return;
                }
                const row = buildSubtaskRow({id: newId(), title: "", done: false});
                list.append(row);
                row.querySelector<HTMLInputElement>("[data-subtask-title]")?.focus();
                return;
            }
            case "remove-subtask": {
                target.closest<HTMLElement>("[data-subtask-row]")?.remove();
                return;
            }
            case "weekday": {
                const pressed = target.getAttribute("aria-pressed") === "true";
                target.setAttribute("aria-pressed", pressed ? "false" : "true");
                target.classList.toggle("is-active", !pressed);
                return;
            }
            default:
        }
    };

    element.addEventListener("click", (event) => {
        const target = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-action]");
        if (!target || !element.contains(target)) {
            return;
        }
        handleAction(target.dataset.action ?? "", target);
    }, {signal: controller.signal});

    element.addEventListener("change", (event) => {
        const target = event.target as HTMLElement | null;
        if (!target) {
            return;
        }
        const cardAction = (target as HTMLElement).dataset?.cardAction;
        const inlineFieldName = (target as HTMLElement).dataset?.inlineField;
        if (inlineFieldName === "repeat-freq" || inlineFieldName === "repeat-interval" || inlineFieldName === "repeat-count") {
            const panel = target.closest<HTMLElement>(".thb-inline-pop");
            if (panel) {
                syncInlineRepeat(panel);
            }
            return;
        }
        if ((target as HTMLElement).dataset?.cardField === "title") {
            const input = target as HTMLInputElement;
            const titleText = input.value.trim();
            if (!titleText) {
                input.value = data.title;
                return;
            }
            if (titleText === data.title) {
                return;
            }
            commit(applyPatch(data, {title: titleText}, today));
            return;
        }
        const subtaskTitleId = (target as HTMLElement).dataset?.subtaskTitleInline;
        if (subtaskTitleId) {
            const input = target as HTMLInputElement;
            const titleText = input.value.trim();
            const current = (data.subtasks ?? []).find((item) => item.id === subtaskTitleId);
            if (!current) {
                return;
            }
            if (!titleText) {
                input.value = current.title;
                return;
            }
            if (titleText === current.title) {
                return;
            }
            const subtasks = (data.subtasks ?? []).map((item) => item.id === subtaskTitleId ? {...item, title: titleText} : item);
            commit(applyPatch(data, {subtasks}, today));
            return;
        }
        if (cardAction === "qty-input") {
            const raw = (target as HTMLInputElement).value.trim();
            commit(logHabitValue(data, raw === "" ? 0 : Number(raw), today));
            return;
        }
        if (cardAction === "postpone") {
            const value = (target as HTMLSelectElement).value;
            if (value === "custom") {
                editing = true;
                editorKind = data.kind;
                editorData = data;
                paint(false);
                const dueInput = query<HTMLInputElement>('[data-field="due"]');
                dueInput?.focus();
            } else if (value === "day" || value === "week" || value === "month") {
                commit(postponeTask(data, value as PostponeChoice, today));
            }
            return;
        }
        if ((target as HTMLElement).dataset?.role === "status-select") {
            const value = (target as HTMLSelectElement).value;
            const status: ThTaskStatus = value === "doing" || value === "done" || value === "cancelled" ? value : "todo";
            commit(setTaskStatus(data, status, today));
            return;
        }
        const subtaskId = (target as HTMLInputElement).dataset?.subtaskId;
        if (subtaskId) {
            commit(toggleSubtask(data, subtaskId, today));
            return;
        }
        if ((target as HTMLElement).dataset?.subtaskDone) {
            const row = target.closest<HTMLElement>("[data-subtask-row]");
            const checked = (target as HTMLInputElement).checked;
            row?.classList.toggle("is-done", checked);
            return;
        }
        if ((target as HTMLSelectElement).dataset?.field === "repeat-freq") {
            syncRepeatControls();
            return;
        }
        const field = (target as HTMLInputElement).dataset?.field;
        if (field === "repeat-count" || field === "repeat-interval") {
            syncRepeatControls();
        }
    }, {signal: controller.signal});

    document.addEventListener("pointerdown", (event) => {
        if (editing || (!inlineOpen && !inlineSubtaskId)) {
            return;
        }
        const target = event.target as Element | null;
        if (target && typeof target.closest === "function" && target.closest("input, button, select, textarea, label, .thb-inline-anchor, .thb-subtask-inline, .thb-subtask-add")) {
            return;
        }
        inlineOpen = null;
        inlineSubtaskId = null;
        paint();
    }, {capture: true, signal: controller.signal});

    element.addEventListener("keydown", (event) => {
        const target = event.target as HTMLElement | null;
        if (event.key === "Escape" && editing) {
            event.preventDefault();
            event.stopPropagation();
            editing = false;
            paint();
            return;
        }
        if (event.key === "Escape" && !editing && (inlineOpen || inlineSubtaskId)) {
            event.preventDefault();
            event.stopPropagation();
            inlineOpen = null;
            inlineSubtaskId = null;
            paint();
            return;
        }
        if (event.key === "Escape" && target && !editing) {
            if (target.matches("[data-card-field='title']")) {
                event.preventDefault();
                (target as HTMLInputElement).value = data.title;
                target.blur();
                return;
            }
            const subId = (target as HTMLElement).dataset?.subtaskTitleInline;
            if (subId) {
                event.preventDefault();
                const current = (data.subtasks ?? []).find((item) => item.id === subId);
                if (current) {
                    (target as HTMLInputElement).value = current.title;
                }
                target.blur();
                return;
            }
        }
        if (event.key === "Enter" && !editing && target) {
            if (target.matches("[data-card-field='title']") || target.matches("[data-subtask-title-inline]")) {
                event.preventDefault();
                target.blur();
                return;
            }
            if (target.matches("[data-subtask-add-input]")) {
                event.preventDefault();
                saveAddSubtask();
                return;
            }
            if (target instanceof HTMLInputElement && target.type !== "checkbox") {
                const inlinePop = target.closest<HTMLElement>(".thb-inline-pop");
                if (inlinePop) {
                    event.preventDefault();
                    inlinePop.querySelector<HTMLButtonElement>('[data-action="save-inline"]')?.click();
                    return;
                }
                const subtaskPanel = target.closest<HTMLElement>(".thb-subtask-inline");
                if (subtaskPanel) {
                    event.preventDefault();
                    subtaskPanel.querySelector<HTMLButtonElement>('[data-action="save-subtask-inline"]')?.click();
                    return;
                }
            }
        }
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && editing) {
            event.preventDefault();
            event.stopPropagation();
            const next = collectEditor(editorData);
            editing = false;
            commit(next);
        }
    }, {signal: controller.signal});

    paint();

    return () => {
        controller.abort();
    };
};