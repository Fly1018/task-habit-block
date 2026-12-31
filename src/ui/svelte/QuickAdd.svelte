<script lang="ts">
import {tick, untrack} from "svelte";
import {fmt, priorityText, weekdayNames, type TFunc} from "../labels";
import {encodeRepeatValue, repeatSelectLabel} from "../dashboardExt";
import {dayOf, monthOf, weekdayISO} from "../../core/date";
import type {ThRepeat, ThSubtask} from "../../core/model";
import type {DependencyRow} from "../../core/dependencies";
import type {QuantityDetectionResult} from "../../core/quantityDetect";
import DependencyPicker from "./DependencyPicker.svelte";

export interface QuickAddEditData {
    kind: "task" | "habit";
    title: string;
    start?: string | null;
    due?: string | null;
    remindTime?: string | null;
    priority?: number;
    estimate?: number | null;
    tags?: string[];
    projectId?: string | null;
    repeat?: ThRepeat | null;
    subtasks?: ThSubtask[];
    dependsOn?: string[];
    quantity?: {target: number; unit?: string} | null;
}

export interface QuickAddProjectOption {
    id: string;
    title: string;
    status?: string;
}

interface Props {
    t: TFunc;
    kind: "task" | "habit";
    today: string;
    prefillDate?: string;
    editRow?: QuickAddEditData;
    projects: QuickAddProjectOption[];
    /** 可选的其它任务（用于选择前置任务） */
    dependencyTasks?: DependencyRow[];
    /** 编辑已有任务时的当前任务 ID */
    currentTaskId?: string;
    onKindChange?: (kind: "task" | "habit") => void;
}

let {t, kind: initialKind, today, prefillDate, editRow, projects, dependencyTasks = [], currentTaskId = "", onKindChange}: Props = $props();
const edit = untrack(() => editRow);
const editing = Boolean(edit);

let kind = $state<"task" | "habit">(untrack(() => initialKind));
let title = $state(edit?.title ?? "");
let start = $state(untrack(() => edit?.kind === "task" ? (edit.start ?? "") : ""));
let due = $state(untrack(() => edit?.kind === "task" ? (edit.due ?? "") : (prefillDate || today)));
let dependsOn = $state<string[]>(untrack(() => edit?.kind === "task" ? [...(edit.dependsOn ?? [])] : []));
let remindTime = $state(edit?.kind === "task" ? (edit.remindTime ?? "") : "");
let estimate = $state(edit?.kind === "task" && edit.estimate ? String(edit.estimate) : "");
let tags = $state(edit?.kind === "task" ? (edit.tags ?? []).join(", ") : "");
let repeatValue = $state(edit?.kind === "task" && edit.repeat ? encodeRepeatValue(edit.repeat) : "");
let skipHolidays = $state(edit?.kind === "task" && edit.repeat?.skipHolidays === true);
let priorityValue = $state(String(edit?.kind === "task" ? (edit.priority ?? 0) : 0));
let projectValue = $state(edit?.kind === "task" ? (edit.projectId ?? "") : "");
let target = $state(edit?.kind === "habit" && edit.quantity ? String(edit.quantity.target) : "");
let unit = $state(edit?.kind === "habit" ? (edit.quantity?.unit ?? "") : "");
let quantityCandidates = $state<string[]>([]);
let habitTags = $state(edit?.kind === "habit" ? (edit.tags ?? []).join(", ") : "");
let habitFreq = $state<string>(untrack(() => (edit?.kind === "habit" && edit.repeat ? edit.repeat.freq : "daily")));
let habitInterval = $state(untrack(() => (edit?.kind === "habit" && edit.repeat ? String(edit.repeat.interval || 1) : "1")));
let habitWeekdays = $state<number[]>(untrack(() => {
    if (edit?.kind === "habit" && edit.repeat?.freq === "weekly" && edit.repeat.weekdays?.length) {
        return [...edit.repeat.weekdays];
    }
    return [weekdayISO(today)];
}));
let habitMonth = $state(untrack(() => {
    if (edit?.kind === "habit" && edit.repeat?.freq === "yearly" && edit.repeat.month) {
        return String(edit.repeat.month);
    }
    return String(monthOf(today));
}));
let habitDay = $state(untrack(() => {
    if (edit?.kind === "habit" && edit.repeat && (edit.repeat.freq === "monthly" || edit.repeat.freq === "yearly") && edit.repeat.day) {
        return String(edit.repeat.day);
    }
    return String(dayOf(today));
}));
let habitCount = $state(untrack(() => {
    if (edit?.kind === "habit" && edit.repeat && (edit.repeat.freq === "weeklyCount" || edit.repeat.freq === "monthlyCount")) {
        return String(edit.repeat.count ?? (edit.repeat.freq === "weeklyCount" ? 3 : 10));
    }
    return "3";
}));
let habitSkipHolidays = $state(untrack(() => (edit?.kind === "habit" && edit.repeat?.skipHolidays === true)));
let openPicker = $state<string | null>(null);
let openPickerUp = $state(false);
let openPickerMaxHeight = $state(280);

interface SubtaskDraft {
    id: string;
    title: string;
    done: boolean;
}
let subtaskSeq = 0;
const nextSubtaskId = (): string => `s${Date.now().toString(36)}${(subtaskSeq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;
let subtasks = $state<SubtaskDraft[]>(untrack(() => (edit?.kind === "task" ? (edit.subtasks ?? []) : []).map((item) => ({
    id: item.id,
    title: item.title,
    done: Boolean(item.done),
}))));
let subtaskListEl: HTMLElement | undefined = $state();

const repeatOptions = $derived.by(() => {
    const values = ["", "workday", "daily", "weekly", "monthly", "monthly:last"];
    const options = values.map((value): [string, string] => [value, repeatSelectLabel(value, t)]);
    if (repeatValue && !values.includes(repeatValue)) {
        options.push([repeatValue, repeatSelectLabel(repeatValue, t)]);
    }
    return options;
});
const skipHolidaysVisible = $derived(repeatValue === "daily" || repeatValue === "weekly" || repeatValue.startsWith("weekly:") || repeatValue === "monthly" || repeatValue.startsWith("monthly:"));
const priorityOptions = $derived([0, 1, 2, 3].map((value): [string, string] => [
    String(value),
    value === 0 ? t("priorityNone", "无优先级") : priorityText(value, t),
]));
const projectOptions = $derived.by(() => {
    const options: [string, string][] = [["", t("inboxProjectTitle", "收件箱")]];
    for (const project of projects) {
        options.push([
            project.id,
            project.status === "done" ? `${project.title} ${t("projectStatusDoneOption", "（已完成）")}` : project.title,
        ]);
    }
    if (edit?.kind === "task" && edit.projectId && !projects.some((project) => project.id === edit.projectId)) {
        options.push([edit.projectId, t("projectDeleted", "项目已删除")]);
    }
    return options;
});
const repeatLabel = $derived(repeatOptions.find(([value]) => value === repeatValue)?.[1] ?? repeatValue);
const priorityLabel = $derived(priorityOptions.find(([value]) => value === priorityValue)?.[1] ?? priorityValue);
const projectLabel = $derived(projectOptions.find(([value]) => value === projectValue)?.[1] ?? projectValue);
const habitFreqOptions = $derived.by((): [string, string][] => [
    ["workday", t("repeatWorkday", "每个工作日")],
    ["daily", t("repeatDaily", "每天")],
    ["weekly", t("repeatWeeklyDaysMode", "每周（指定周几）")],
    ["weeklyCount", t("repeatWeeklyCountMode", "每周 N 次")],
    ["monthly", t("repeatMonthlyDayMode", "每月（指定日期）")],
    ["monthlyCount", t("repeatMonthlyCountMode", "每月 N 次")],
    ["yearly", t("repeatYearlyDayMode", "每年（指定月日）")],
]);
const habitFreqLabel = $derived(habitFreqOptions.find(([value]) => value === habitFreq)?.[1] ?? habitFreq);
const habitWeekdayNames = $derived(weekdayNames(t));
const habitIntervalVisible = $derived(["daily", "weekly", "monthly", "yearly"].includes(habitFreq));
const habitSkipHolidaysVisible = $derived(["daily", "weekly", "monthly"].includes(habitFreq));
const habitIntervalUnit = $derived(
    habitFreq === "weekly"
        ? t("unitWeeks", "周")
        : habitFreq === "monthly"
            ? t("unitMonths", "个月")
            : habitFreq === "yearly"
                ? t("unitYears", "年")
                : t("unitDays", "天"),
);
const habitCountPrefix = $derived(habitFreq === "weeklyCount" ? t("countPerWeek", "每周") : t("countPerMonth", "每月"));
const habitCountMax = $derived(habitFreq === "weeklyCount" ? "7" : "31");
const habitMonthlyLast = $derived(Number(habitDay) === 31);
const subtaskDone = $derived(subtasks.filter((item) => item.done).length);

const chooseKind = (next: "task" | "habit"): void => {
    kind = next;
    onKindChange?.(next);
};

const togglePicker = (name: string, event?: MouseEvent): void => {
    if (openPicker === name) {
        openPicker = null;
        return;
    }
    let up = false;
    let maxHeight = 280;
    const button = event?.currentTarget as HTMLElement | null;
    if (button) {
        const rect = button.getBoundingClientRect();
        const panel = button.closest(".thb-modal__panel") as HTMLElement | null;
        const boundary = panel?.getBoundingClientRect();
        const top = boundary ? boundary.top : 0;
        const bottom = boundary ? boundary.bottom : window.innerHeight;
        const spaceBelow = Math.max(0, bottom - rect.bottom - 8);
        const spaceAbove = Math.max(0, rect.top - top - 8);
        up = spaceBelow < 280 && spaceAbove > spaceBelow;
        maxHeight = Math.max(120, Math.min(280, up ? spaceAbove : spaceBelow));
    }
    openPicker = name;
    openPickerUp = up;
    openPickerMaxHeight = maxHeight;
};

const choosePicker = (name: string, value: string): void => {
    if (name === "repeat") {
        repeatValue = value;
    } else if (name === "habitFreq") {
        habitFreq = value;
        if (value === "weekly" && habitWeekdays.length === 0) {
            habitWeekdays = [weekdayISO(today)];
        }
        if (value === "weeklyCount" || value === "monthlyCount") {
            const max = value === "weeklyCount" ? 7 : 31;
            const fallback = value === "weeklyCount" ? 3 : 10;
            const current = Number(habitCount);
            habitCount = String(habitCount !== "" && Number.isFinite(current)
                ? Math.min(max, Math.max(1, Math.trunc(current)))
                : fallback);
        }
    } else if (name === "priority") {
        priorityValue = value;
    } else if (name === "projectId") {
        projectValue = value;
    }
    openPicker = null;
};

const toggleHabitWeekday = (day: number): void => {
    if (habitWeekdays.includes(day)) {
        if (habitWeekdays.length <= 1) {
            return;
        }
        habitWeekdays = habitWeekdays.filter((item) => item !== day);
    } else {
        habitWeekdays = [...habitWeekdays, day].sort((a, b) => a - b);
    }
};

const closeOutside = (event: MouseEvent): void => {
    if (!openPicker) {
        return;
    }
    const targetEl = event.target as Element | null;
    if (!targetEl || typeof targetEl.closest !== "function" || !targetEl.closest(".thb-pick")) {
        openPicker = null;
    }
};

const onKeydown = (event: KeyboardEvent): void => {
    if (event.key === "Escape") {
        openPicker = null;
    }
};

const addSubtask = async (): Promise<void> => {
    subtasks = [...subtasks, {id: nextSubtaskId(), title: "", done: false}];
    await tick();
    const rows = subtaskListEl?.querySelectorAll<HTMLElement>("[data-quick-subtask-row]");
    const last = rows?.[rows.length - 1];
    last?.querySelector<HTMLInputElement>("[data-subtask-title]")?.focus();
};

const removeSubtask = (id: string): void => {
    subtasks = subtasks.filter((item) => item.id !== id);
};

const toggleSubtask = (item: SubtaskDraft): void => {
    item.done = !item.done;
};

export function applyDetected(result: {date?: string; time?: string; cleanTitle?: string; repeat?: ThRepeat}): void {
    if (result.date) {
        due = result.date;
    }
    if (result.time) {
        remindTime = result.time;
    }
    if (result.cleanTitle) {
        title = result.cleanTitle;
    }
    if (result.repeat) {
        repeatValue = encodeRepeatValue(result.repeat);
    }
}

export function applyQuantityDetected(result: QuantityDetectionResult): void {
    if (typeof result.target === "number" && Number.isFinite(result.target) && result.target > 0) {
        target = String(result.target);
    }
    const candidates = result.units?.length ? [...result.units] : (result.unit ? [result.unit] : []);
    quantityCandidates = candidates;
    if (result.unit) {
        unit = result.unit;
    } else if (candidates.length > 0) {
        unit = candidates[0];
    }
    if (result.cleanTitle) {
        title = result.cleanTitle;
    }
}
</script>

<svelte:document onclick={closeOutside} />
<svelte:window onkeydown={onKeydown} />

<div class={`thb-modal thb-quickadd${edit ? " thb-quickadd--edit" : ""}`} data-action="quick-backdrop">
    <div class="thb-modal__panel" role="dialog" aria-modal="true">
        <div class="thb-modal__head">
            <div class="thb-modal__title">
                {edit
                    ? `✎ ${t("editRowTitle", "编辑{kind}").replace("{kind}", kind === "habit" ? t("habit", "习惯") : t("task", "任务"))}`
                    : `＋ ${t("quickAddTitle", "快速新增")}`}
            </div>
            <button class="thb-card__edit" type="button" data-action="quick-close" title={t("close", "关闭")}>×</button>
        </div>

        <div class="thb-seg thb-seg--editor thb-modal__kind" hidden={editing}>
            <button
                class={`thb-seg__btn${kind === "task" ? " is-active" : ""}`}
                type="button"
                data-action="quick-kind"
                data-kind="task"
                onclick={() => chooseKind("task")}
            >{t("task", "任务")}</button>
            <button
                class={`thb-seg__btn${kind === "habit" ? " is-active" : ""}`}
                type="button"
                data-action="quick-kind"
                data-kind="habit"
                onclick={() => chooseKind("habit")}
            >{t("habit", "习惯")}</button>
        </div>

        <div class="thb-modal__form">
            <label class="thb-form-row">
                <input
                    type="text"
                    class="b3-text-field thb-input thb-input--title"
                    data-qa-field="title"
                    placeholder={t("quickAddPlaceholder", "要做什么？")}
                    bind:value={title}
                    oninput={() => { quantityCandidates = []; }}
                />
            </label>

            <div class="thb-modal__group" data-qa-group="task" hidden={kind !== "task"}>
                <div class="thb-detect-bar">
                    <button
                        class="thb-detect-btn"
                        type="button"
                        data-action="quick-detect-date"
                        title={t("smartDateHint", "支持：明天9点、今晚8点、下个月第二个周五、周末、月底、每周一三五、每月15号等")}
                    >✨ {t("smartDateDetect", "智能识别日期")}</button>
                    <span class="thb-detect-status" data-qa-detect-status="1">{t("smartDateHintShort", "试试输入：明天下午3点开会")}</span>
                </div>

                <div class="thb-quickadd__card">
                    <div class="thb-quickadd__section-title">⚙ {t("quickAddTaskSettings", "任务设置")}</div>
                    <div class="thb-form-grid thb-quickadd__grid">
                        <label class="thb-form-row">
                            <span class="thb-form-row__label">{t("startDateLabel", "开始日期")}</span>
                            <input type="date" class="thb-input thb-input--date" data-qa-field="start" bind:value={start} />
                        </label>
                        <label class="thb-form-row">
                            <span class="thb-form-row__label">{t("dueLabel", "截止日期")}</span>
                            <input type="date" class="thb-input thb-input--date" data-qa-field="due" bind:value={due} />
                        </label>
                        <label class="thb-form-row">
                            <span class="thb-form-row__label">{t("taskRemindTimeOptional", "提醒时间（可选）")}</span>
                            <input
                                type="time"
                                class="thb-input thb-input--time"
                                data-qa-field="remindTime"
                                step="60"
                                title={t("taskRemindTimeHint", "留空按每天汇总提醒；设置后到点单独提醒")}
                                bind:value={remindTime}
                            />
                        </label>

                        <div class="thb-form-row">
                            <span class="thb-form-row__label">{t("repeatLabel", "重复")}</span>
                            <div class="thb-pick" data-picker="repeat">
                                <button class="thb-pick__btn" type="button" aria-haspopup="listbox" aria-expanded={openPicker === "repeat" ? "true" : "false"} onclick={(event) => togglePicker("repeat", event)}>
                                    <span class="thb-pick__label">{repeatLabel}</span><span class="thb-pick__caret">▾</span>
                                </button>
                                <input type="hidden" data-qa-field="repeat" value={repeatValue} />
                                {#if openPicker === "repeat"}
                                    <div class={`thb-pick__menu${openPickerUp ? " is-up" : ""}`} style={`max-height:${openPickerMaxHeight}px`} role="listbox">
                                        {#each repeatOptions as [value, label] (value)}
                                            <button type="button" class={`thb-pick__item${value === repeatValue ? " is-active" : ""}`} data-pick-value={value} onclick={() => choosePicker("repeat", value)}>{label}</button>
                                        {/each}
                                    </div>
                                {/if}
                            </div>
                        </div>

                        {#if skipHolidaysVisible}
                            <label class="thb-form-row thb-form-row--check">
                                <span class="thb-form-row__label">{t("skipHolidaysLabel", "跳过节假日")}</span>
                                <span class="thb-check-line">
                                    <input type="checkbox" data-qa-field="skipHolidays" bind:checked={skipHolidays} />
                                    <span>{t("skipHolidaysHint", "法定节假日不安排（内置 2024–2027 年安排）")}</span>
                                </span>
                            </label>
                        {/if}

                        <div class="thb-form-row">
                            <span class="thb-form-row__label">{t("projectAssignLabel", "所属项目")}</span>
                            <div class="thb-pick" data-picker="projectId">
                                <button class="thb-pick__btn" type="button" aria-haspopup="listbox" aria-expanded={openPicker === "projectId" ? "true" : "false"} onclick={(event) => togglePicker("projectId", event)}>
                                    <span class="thb-pick__label">{projectLabel}</span><span class="thb-pick__caret">▾</span>
                                </button>
                                <input type="hidden" data-qa-field="projectId" value={projectValue} />
                                {#if openPicker === "projectId"}
                                    <div class={`thb-pick__menu${openPickerUp ? " is-up" : ""}`} style={`max-height:${openPickerMaxHeight}px`} role="listbox">
                                        {#each projectOptions as [value, label] (value)}
                                            <button type="button" class={`thb-pick__item${value === projectValue ? " is-active" : ""}`} data-pick-value={value} onclick={() => choosePicker("projectId", value)}>{label}</button>
                                        {/each}
                                    </div>
                                {/if}
                            </div>
                        </div>

                        <div class="thb-form-row">
                            <span class="thb-form-row__label">{t("priorityLabel", "优先级")}</span>
                            <div class="thb-pick" data-picker="priority">
                                <button class="thb-pick__btn" type="button" aria-haspopup="listbox" aria-expanded={openPicker === "priority" ? "true" : "false"} onclick={(event) => togglePicker("priority", event)}>
                                    <span class="thb-pick__label">{priorityLabel}</span><span class="thb-pick__caret">▾</span>
                                </button>
                                <input type="hidden" data-qa-field="priority" value={priorityValue} />
                                {#if openPicker === "priority"}
                                    <div class={`thb-pick__menu${openPickerUp ? " is-up" : ""}`} style={`max-height:${openPickerMaxHeight}px`} role="listbox">
                                        {#each priorityOptions as [value, label] (value)}
                                            <button type="button" class={`thb-pick__item${value === priorityValue ? " is-active" : ""}`} data-pick-value={value} onclick={() => choosePicker("priority", value)}>{label}</button>
                                        {/each}
                                    </div>
                                {/if}
                            </div>
                        </div>

                        <label class="thb-form-row">
                            <span class="thb-form-row__label">{t("estimateLabel", "预计耗时")}</span>
                            <input
                                type="number"
                                class="b3-text-field thb-input"
                                data-qa-field="estimate"
                                min="0"
                                step="5"
                                placeholder={t("quickAddEstimatePlaceholder", "分钟，可留空")}
                                bind:value={estimate}
                            />
                        </label>
                        <label class="thb-form-row thb-form-row--wide">
                            <span class="thb-form-row__label">{t("tagsLabel", "标签")}</span>
                            <input
                                type="text"
                                class="b3-text-field thb-input"
                                data-qa-field="tags"
                                placeholder={t("tagsPlaceholder", "用逗号分隔：工作, 健康")}
                                bind:value={tags}
                            />
                        </label>
                    </div>
                    {#if projects.length === 0}
                        <div class="thb-quickadd__note">📁 {t("projectPickerEmptyCustom", "还没有自定义项目，可在总览面板「项目」页新建")}</div>
                    {/if}
                </div>

                <div class="thb-quickadd__card thb-quickadd__deps">
                    <div class="thb-quickadd__section-title">🔗 {t("dependenciesLabel", "前置任务")}</div>
                    <input type="hidden" data-qa-field="dependsOn" value={dependsOn.join(",")} />
                    <DependencyPicker
                        tasks={dependencyTasks}
                        currentId={currentTaskId}
                        selected={dependsOn}
                        {t}
                        onChange={(ids) => {
                            dependsOn = ids;
                        }}
                    />
                </div>

                <div class="thb-quickadd__card thb-quickadd__card--subtasks">
                    <div class="thb-quickadd__subtasks-head">
                        <div class="thb-quickadd__subtasks-titlewrap">
                            <div class="thb-quickadd__section-title">☑ {t("subtasksLabel", "子任务")}</div>
                            <span class="thb-quickadd__subtasks-count" hidden={subtasks.length === 0}>
                                {fmt(t("subtaskProgress", "{done}/{total}"), {done: subtaskDone, total: subtasks.length})}
                            </span>
                        </div>
                        <button class="thb-quickadd__subtasks-add" type="button" data-quick-subtask-add="1" onclick={() => { void addSubtask(); }}>＋ {t("addSubtask", "添加子任务")}</button>
                    </div>
                    <div class="thb-quick-subtasks__empty" hidden={subtasks.length > 0}>
                        {t("subtaskEmptyHint", "还没有子任务，点击「添加子任务」拆解这个任务")}
                    </div>
                    <div class="thb-quick-subtasks" data-quick-subtasks-list="1" hidden={subtasks.length === 0} bind:this={subtaskListEl}>
                        {#each subtasks as item (item.id)}
                            <div class="thb-quick-subtask-row" data-quick-subtask-row="1" data-subtask-id={item.id}>
                                <input
                                    type="checkbox"
                                    class="thb-quick-subtask__check"
                                    data-subtask-done="1"
                                    checked={item.done}
                                    title={item.done ? t("markUndone", "取消完成") : t("markDone", "标记完成")}
                                    aria-label={item.done ? t("markUndone", "取消完成") : t("markDone", "标记完成")}
                                    onchange={() => toggleSubtask(item)}
                                />
                                <input
                                    type="text"
                                    class="b3-text-field thb-quick-subtask__title"
                                    data-subtask-title="1"
                                    maxlength="200"
                                    placeholder={t("subtaskPlaceholder", "添加子任务…")}
                                    aria-label={t("subtaskTitleLabel", "子任务标题")}
                                    bind:value={item.title}
                                />
                                <button
                                    class="thb-quick-subtask__remove"
                                    type="button"
                                    data-quick-subtask-remove="1"
                                    title={t("remove", "删除")}
                                    aria-label={t("remove", "删除")}
                                    onclick={() => removeSubtask(item.id)}
                                >×</button>
                            </div>
                        {/each}
                    </div>
                    <div class="thb-quickadd__subtasks-hint" hidden={subtasks.length === 0}>
                        {t("quickSubtaskHint", "勾选可标记完成；更详细的截止日期、优先级、备注等可在卡片中子任务设置里修改")}
                    </div>
                </div>
            </div>

            <div class="thb-modal__group" data-qa-group="habit" hidden={kind !== "habit"}>
                <div class="thb-detect-bar thb-quickadd__qty-detect">
                    <button
                        class="thb-detect-btn"
                        type="button"
                        data-action="quick-detect-quantity"
                        title={t("smartQtyHint", "支持：喝水 2000ml、看书 30 页、跑步 5 公里、背单词 50 个；也可以只输入「喝水」「看书」等自动推断单位")}
                    >✨ {t("smartQtyDetect", "智能识别单位")}</button>
                    <span class="thb-detect-status" data-qa-qty-status="1">{t("smartQtyHintShort", "试试输入：喝水 2000ml、看书 30 页")}</span>
                </div>
                {#if quantityCandidates.length > 1}
                    <div class="thb-qty-candidates" data-qa-qty-candidates="1">
                        <span class="thb-qty-candidates__label">{t("smartQtyCandidatesLabel", "可选单位")}</span>
                        <div class="thb-qty-candidates__list" role="group" aria-label={t("smartQtyCandidatesLabel", "可选单位")}>
                            {#each quantityCandidates as candidate (candidate)}
                                <button
                                    class={`thb-qty-chip${unit === candidate ? " is-active" : ""}`}
                                    type="button"
                                    aria-pressed={unit === candidate ? "true" : "false"}
                                    data-qty-candidate={candidate}
                                    onclick={() => { unit = candidate; }}
                                >{candidate}</button>
                            {/each}
                        </div>
                    </div>
                {/if}
                <div class="thb-form-grid">
                    <label class="thb-form-row">
                        <span class="thb-form-row__label">{t("qtyTarget", "目标")}</span>
                        <input type="number" class="b3-text-field thb-input" data-qa-field="target" min="0" step="any" placeholder={t("qtyTargetPlaceholder", "如 2000")} bind:value={target} />
                    </label>
                    <label class="thb-form-row">
                        <span class="thb-form-row__label">{t("qtyUnitLabel", "单位")}</span>
                        <input type="text" class="b3-text-field thb-input" data-qa-field="unit" maxlength="12" placeholder={t("qtyUnitPlaceholder", "ml / 页")} bind:value={unit} />
                    </label>
                    <label class="thb-form-row">
                        <span class="thb-form-row__label">{t("tagsLabel", "标签")}</span>
                        <input type="text" class="b3-text-field thb-input" data-qa-field="tags-habit" placeholder={t("tagsPlaceholder", "用逗号分隔：工作, 健康")} bind:value={habitTags} />
                    </label>
                </div>
                <div class="thb-quickadd__card thb-quickadd__habit-schedule" data-qa-habit-schedule="1">
                    <div class="thb-quickadd__section-title">📅 {t("habitScheduleSection", "打卡时间")}</div>
                    <input type="hidden" data-qa-field="habitFreq" value={habitFreq} />
                    <input type="hidden" data-qa-field="habitInterval" value={habitInterval} />
                    <input type="hidden" data-qa-field="habitWeekdays" value={habitWeekdays.join(",")} />
                    <input type="hidden" data-qa-field="habitMonth" value={habitMonth} />
                    <input type="hidden" data-qa-field="habitDay" value={habitDay} />
                    <input type="hidden" data-qa-field="habitCount" value={habitCount} />
                    <input type="hidden" data-qa-field="habitSkipHolidays" value={habitSkipHolidays ? "1" : "0"} />
                    <div class="thb-form-grid">
                        <div class="thb-form-row">
                            <span class="thb-form-row__label">{t("habitFreqLabel", "打卡频率")}</span>
                            <div class="thb-pick" data-picker="habitFreq">
                                <button
                                    class="thb-pick__btn"
                                    type="button"
                                    aria-haspopup="listbox"
                                    aria-expanded={openPicker === "habitFreq" ? "true" : "false"}
                                    onclick={(event) => togglePicker("habitFreq", event)}
                                >
                                    <span class="thb-pick__label">{habitFreqLabel}</span><span class="thb-pick__caret">▾</span>
                                </button>
                                {#if openPicker === "habitFreq"}
                                    <div class={`thb-pick__menu${openPickerUp ? " is-up" : ""}`} style={`max-height:${openPickerMaxHeight}px`} role="listbox">
                                        {#each habitFreqOptions as [value, label] (value)}
                                            <button type="button" class={`thb-pick__item${value === habitFreq ? " is-active" : ""}`} data-pick-value={value} onclick={() => choosePicker("habitFreq", value)}>{label}</button>
                                        {/each}
                                    </div>
                                {/if}
                            </div>
                        </div>
                        {#if habitIntervalVisible}
                            <label class="thb-form-row">
                                <span class="thb-form-row__label">{t("intervalLabel", "间隔")}</span>
                                <span class="thb-quickadd__inline">
                                    <input type="number" class="b3-text-field thb-input" min="1" max="999" step="1" bind:value={habitInterval} />
                                    <span class="thb-quickadd__inline-unit">{habitIntervalUnit}</span>
                                </span>
                            </label>
                        {/if}
                        {#if habitFreq === "weekly"}
                            <div class="thb-form-row thb-form-row--wide">
                                <span class="thb-form-row__label">{t("weekdaysLabel", "打卡日")}</span>
                                <div class="thb-quickadd__weekdays" role="group" aria-label={t("weekdaysLabel", "打卡日")}>
                                    {#each [1, 2, 3, 4, 5, 6, 7] as day}
                                        <button
                                            type="button"
                                            class={`thb-weekday thb-weekday--sm${habitWeekdays.includes(day) ? " is-active" : ""}`}
                                            data-habit-weekday={day}
                                            aria-pressed={habitWeekdays.includes(day) ? "true" : "false"}
                                            onclick={() => toggleHabitWeekday(day)}
                                        >{habitWeekdayNames[day - 1] ?? day}</button>
                                    {/each}
                                </div>
                            </div>
                        {/if}
                        {#if habitFreq === "weeklyCount" || habitFreq === "monthlyCount"}
                            <label class="thb-form-row">
                                <span class="thb-form-row__label">{t("countLabel", "次数")}</span>
                                <span class="thb-quickadd__inline">
                                    <span class="thb-quickadd__inline-unit">{habitCountPrefix}</span>
                                    <input type="number" class="b3-text-field thb-input" min="1" max={habitCountMax} step="1" bind:value={habitCount} />
                                    <span class="thb-quickadd__inline-unit">{t("countUnit", "次")}</span>
                                </span>
                            </label>
                        {/if}
                        {#if habitFreq === "monthly"}
                            <div class="thb-form-row">
                                <span class="thb-form-row__label">{t("monthDayLabel", "每月几号")}</span>
                                <label class="thb-check-line">
                                    <input type="checkbox" checked={habitMonthlyLast} onchange={(event) => (habitDay = event.currentTarget.checked ? "31" : "1")} />
                                    <span>{t("repeatMonthlyLast", "每月最后一天")}</span>
                                </label>
                                {#if !habitMonthlyLast}
                                    <input type="number" class="b3-text-field thb-input" min="1" max="30" step="1" bind:value={habitDay} />
                                {/if}
                            </div>
                        {/if}
                        {#if habitFreq === "yearly"}
                            <div class="thb-form-row">
                                <span class="thb-form-row__label">{t("yearlyDateLabel", "每年日期")}</span>
                                <span class="thb-quickadd__inline">
                                    <input type="number" class="b3-text-field thb-input" min="1" max="12" step="1" aria-label={t("monthUnit", "月")} bind:value={habitMonth} />
                                    <span class="thb-quickadd__inline-unit">{t("monthUnit", "月")}</span>
                                    <input type="number" class="b3-text-field thb-input" min="1" max="31" step="1" aria-label={t("dayUnit", "日")} bind:value={habitDay} />
                                    <span class="thb-quickadd__inline-unit">{t("dayUnit", "日")}</span>
                                </span>
                            </div>
                        {/if}
                        {#if habitSkipHolidaysVisible}
                            <label class="thb-form-row thb-form-row--check thb-form-row--wide">
                                <span class="thb-check-line">
                                    <input type="checkbox" bind:checked={habitSkipHolidays} />
                                    <span>{t("skipHolidaysLabel", "跳过节假日")}</span>
                                </span>
                            </label>
                        {/if}
                    </div>
                </div>
                <div class="thb-form-hint">
                    {edit
                        ? t("quickEditHabitHint", "可修改标题、目标、单位、标签与打卡频率。")
                        : t("quickAddHabitHint", "新建习惯默认每天打卡；可设置每周几、每周/每月 N 次或每年一次，目标数量可留空。")}
                </div>
            </div>

            {#if edit && edit.kind === "task"}
                <div class="thb-form-hint thb-quickadd__footer-hint">
                    {t("quickEditTaskHint", "修改后点击「保存修改」即可生效。")}
                </div>
            {/if}
        </div>

        <div class="thb-modal__actions">
            <button class="thb-btn thb-btn--cancel" type="button" data-action="quick-close">{t("cancel", "取消")}</button>
            <button class="thb-btn thb-btn--primary" type="button" data-action="quick-submit">
                {edit ? `✓ ${t("saveChanges", "保存修改")}` : `＋ ${t("quickAddSubmit", "添加")}`}
            </button>
        </div>
    </div>
</div>
