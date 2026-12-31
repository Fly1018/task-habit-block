<script lang="ts">
import {untrack} from "svelte";
import {showMessage} from "siyuan";
import {
    applyPatch,
    backfillHabit,
    bumpHabitValue,
    isBackfillableHabitDate,
    isChecked,
    isHabitPaused,
    isSkippedOn,
    isTaskPending,
    logHabitValue,
    parseTagsInput,
    postponeTask,
    recentBackfillableHabitDates,
    setTaskStatus,
    skipCurrent,
    subtaskProgress,
    taskStatus,
    toggleCheck,
    togglePause,
    toggleSkipToday,
    toggleSubtask,
    type PostponeChoice,
} from "../../core/actions";
import {addDays, isValidISO, type ISODate} from "../../core/date";
import {
    isQuantityHabit,
    serializeData,
    SUBTASK_NOTES_MAX,
    type ThData,
    type ThPriority,
    type ThSubtask,
    type ThTaskStatus,
} from "../../core/model";
import {
    anchorOf,
    bestStreak,
    currentStreak,
    monthRange,
    rangeStats,
    type HabitContext,
} from "../../core/stats";
import {ICON_CHECK, ICON_EDIT} from "../icons";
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
} from "../labels";
import CardEditor from "./CardEditor.svelte";
import CardInlinePopover from "./CardInlinePopover.svelte";
import CardSelect from "./CardSelect.svelte";
import CardSubtaskInline from "./CardSubtaskInline.svelte";
import {
    buildRepeatFromInline,
    buildWeekDots,
    CARD_STATUSES,
    newId,
    type CardHost,
    type InlinePayload,
    type SubtaskInlinePayload,
} from "./cardModels";

interface Props {
    initialData: ThData;
    initialValid: boolean;
    host: CardHost;
    today: ISODate;
}

let {initialData, initialValid, host, today}: Props = $props();

let data = $state<ThData>(untrack(() => initialData));
let valid = $state(untrack(() => initialValid));
let editing = $state(false);
let editorInitialFocus = $state<"title" | "due">("title");
let showHistory = $state(false);
let inlineOpen = $state<string | null>(null);
let inlineSubtaskId = $state<string | null>(null);
let addSubtaskTitle = $state("");
let backfillOpen = $state(false);
let backfillDate = $state(untrack(() => addDays(today, -1)));
let rootEl: HTMLDivElement | undefined = $state();
let addInputEl: HTMLInputElement | undefined = $state();

const t = $derived(host.t);
const projects = $derived(host.getProjects ? host.getProjects() : (host.projects ?? []));
const checked = $derived(isChecked(data, today));
const paused = $derived(isHabitPaused(data, today));
const skippedToday = $derived(isSkippedOn(data, today));
const backfillValid = $derived(isBackfillableHabitDate(data, backfillDate, today));
const backfillMin = $derived(data.created || anchorOf(data, today));
const backfillQuick = $derived(data.kind === "habit" ? recentBackfillableHabitDates(data, today, 8) : []);
const repeating = $derived(data.kind === "task" && Boolean(data.repeat));
const status = $derived(data.kind === "task" ? taskStatus(data) : undefined);
const pending = $derived(isTaskPending(data, today));
const isOverdue = $derived(pending && Boolean(data.due) && (data.due as string) < today);
const project = $derived(data.projectId ? projects.find((item) => item.id === data.projectId) : undefined);
const progress = $derived(subtaskProgress(data));
const rootClass = $derived.by(() => {
    const classes = ["thb-card", `thb-card--${data.kind}`];
    if (data.kind === "task") {
        if (status === "done") classes.push("is-done");
        if (status === "cancelled") classes.push("is-cancelled");
        if (checked) classes.push("is-checked");
        if (isOverdue) classes.push("is-overdue");
    } else {
        if (checked) classes.push("is-checked");
        if (paused) classes.push("is-paused");
    }
    return classes.join(" ");
});
const statusChoices = $derived(CARD_STATUSES.map((item) => ({value: item, label: statusText(item, t)})));
const postponeChoices = $derived([
    {value: "", label: `⏰ ${t("postpone", "推迟")}`},
    {value: "day", label: t("postponeDay", "推迟 1 天")},
    {value: "week", label: t("postponeWeek", "推迟 1 周")},
    {value: "month", label: t("postponeMonth", "推迟 1 个月")},
    {value: "custom", label: t("postponeCustom", "自定义日期…")},
]);
const habitContext = (value: ThData): HabitContext => ({
    skips: value.skips ?? [],
    pauses: value.pauses ?? [],
});
const habitStats = $derived.by(() => {
    if (data.kind !== "habit" || !data.repeat) {
        return null;
    }
    const rule = data.repeat;
    const anchor = anchorOf(data, today);
    const history = new Set(data.history ?? []);
    const ctx = habitContext(data);
    const streak = currentStreak(rule, anchor, history, today, ctx);
    const best = bestStreak(rule, anchor, history, today, ctx);
    const [monthStart, monthEnd] = monthRange(today);
    const month = rangeStats(rule, anchor, history, monthStart, monthEnd, ctx);
    return {
        streak,
        best,
        month,
        dots: buildWeekDots(data, rule, anchor, history, today, t),
    };
});
const historyEntries = $derived(data.log ?? []);
const actualToday = $derived(data.values?.[today] ?? 0);
const lockedByPause = $derived(paused && !checked);
const pomodoroMeta = $derived.by(() => {
    if (data.kind !== "task") {
        return null;
    }
    const done = data.pomodoros ?? 0;
    const plan = data.pomodoroPlan;
    if (!done && !plan) {
        return null;
    }
    const totalFocus = data.focusMinutes ?? done * (data.pomodoroFocusMinutes ?? 25);
    const focused = totalFocus > 0 ? minutesText(totalFocus, t) : t("pomoZeroMinutes", "0 分钟");
    if (plan) {
        return {
            text: `🍅 ${done}/${plan}`,
            title: fmt(t("pomodoroPlanBadgeTitle", "预计 {plan} 个番茄 · 已完成 {done} 个 · 累计专注 {m}"), {plan, done, m: focused}),
        };
    }
    return {
        text: `🍅 ${done}`,
        title: fmt(t("pomodoroCountTitle", "已完成 {n} 个番茄 · 累计专注 {m}"), {n: done, m: focused}),
    };
});
const quantityInfo = $derived.by(() => {
    if (data.kind !== "habit" || !isQuantityHabit(data) || !data.quantity) {
        return null;
    }
    const quantity = data.quantity;
    const ratio = quantity.target > 0 ? Math.max(0, Math.min(1, actualToday / quantity.target)) : 0;
    return {
        quantity,
        actual: actualToday,
        locked: lockedByPause,
        text: quantityText(quantity),
        width: `${Math.round(ratio * 100)}%`,
    };
});

function subtaskOverdue(item: ThSubtask): boolean {
    return !item.done && Boolean(item.due) && (item.due as string) < today;
}

function subtaskDueToday(item: ThSubtask): boolean {
    return !item.done && item.due === today;
}

function effectiveSubtaskMinutes(item: ThSubtask): number | undefined {
    return item.pomodoroFocusMinutes ?? data.pomodoroFocusMinutes;
}

function subtaskPomoMeta(item: ThSubtask): {text: string; title: string} | null {
    if (!item.pomodoros && !item.pomodoroPlan) {
        return null;
    }
    const done = item.pomodoros ?? 0;
    const plan = item.pomodoroPlan;
    const focused = minutesText(item.focusMinutes ?? done * (item.pomodoroFocusMinutes ?? data.pomodoroFocusMinutes ?? 25), t);
    if (plan) {
        return {
            text: `🍅 ${done}/${plan}`,
            title: fmt(t("pomodoroPlanBadgeTitle", "预计 {plan} 个番茄 · 已完成 {done} 个 · 累计专注 {m}"), {plan, done, m: focused}),
        };
    }
    return {
        text: `🍅 ${done}`,
        title: fmt(t("pomodoroCountTitle", "已完成 {n} 个番茄 · 累计专注 {m}"), {n: done, m: focused}),
    };
}

function subtaskFocusHint(item: ThSubtask): string {
    const minutes = effectiveSubtaskMinutes(item);
    return minutes
        ? fmt(t("subtaskFocusHintCustom", "用番茄钟专注这个子任务（单次 {n} 分钟）"), {n: minutes})
        : t("subtaskFocusHint", "用番茄钟专注这个子任务");
}

$effect(() => {
    if (inlineOpen === "add-subtask" && addInputEl) {
        const input = addInputEl;
        queueMicrotask(() => input.focus());
    }
});

function editableTitle(base: string): string {
    const hint = t("inlineEditHint", "点击直接编辑");
    return base ? `${base} · ${hint}` : hint;
}

function toggleBackfill(): void {
    backfillOpen = !backfillOpen;
    backfillDate = recentBackfillableHabitDates(data, today, 8)[0] ?? addDays(today, -1);
}

function submitBackfill(): void {
    if (!backfillValid) {
        return;
    }
    const next = backfillHabit(data, backfillDate, today);
    if (next !== data && commit(next)) {
        backfillOpen = false;
    }
}

function commit(next: ThData): boolean {
    const ok = host.setContent(serializeData(next, today));
    if (!ok) {
        showMessage(t("saveFailed", "保存失败（只读或块已变更）"), 4000, "error");
        return false;
    }
    data = next;
    valid = true;
    inlineOpen = null;
    inlineSubtaskId = null;
    return true;
}

function openInline(key: string): void {
    inlineSubtaskId = null;
    inlineOpen = inlineOpen === key ? null : key;
}

function closePanels(): void {
    inlineOpen = null;
    inlineSubtaskId = null;
}

function handlePriority(value: number): void {
    const priority = (value === 1 || value === 2 || value === 3 ? value : 0) as ThPriority;
    if (priority === (data.priority ?? 0)) {
        closePanels();
        return;
    }
    commit(applyPatch(data, {priority}, today));
}

function handleProject(projectId: string): void {
    if (projectId === (data.projectId ?? "")) {
        closePanels();
        return;
    }
    commit(applyPatch(data, {projectId: projectId || null}, today));
}

function handleClearInline(key: "due" | "estimate" | "quantity"): void {
    if (key === "due") {
        commit(applyPatch(data, {due: null}, today));
    } else if (key === "estimate") {
        commit(applyPatch(data, {estimate: null}, today));
    } else if (key === "quantity") {
        commit(applyPatch(data, {quantity: null}, today));
    }
}

function parseOptionalPositive(raw: string, min: number, max: number): number | null | typeof Number.NaN {
    const trimmed = raw.trim();
    if (trimmed === "") {
        return null;
    }
    const value = Number(trimmed);
    if (!Number.isFinite(value) || value <= 0) {
        return Number.NaN;
    }
    return Math.min(max, Math.max(min, Math.round(value)));
}

function saveInline(payload: InlinePayload): void {
    if (!payload) {
        return;
    }
    if (payload.kind === "due") {
        const raw = payload.value;
        commit(applyPatch(data, {due: raw && isValidISO(raw) ? raw : null}, today));
        return;
    }
    if (payload.kind === "estimate") {
        const raw = payload.value.trim();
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
    if (payload.kind === "tags") {
        commit(applyPatch(data, {tags: parseTagsInput(payload.value)}, today));
        return;
    }
    if (payload.kind === "pomodoro") {
        const plan = parseOptionalPositive(payload.plan, 1, 999);
        const focus = parseOptionalPositive(payload.focus, 1, 180);
        if (Number.isNaN(plan) || Number.isNaN(focus)) {
            showMessage(t("inlineNumberInvalid", "请输入大于 0 的数字"), 3000, "info");
            return;
        }
        commit(applyPatch(data, {pomodoroPlan: plan, pomodoroFocusMinutes: focus}, today));
        return;
    }
    if (payload.kind === "quantity") {
        const targetRaw = payload.target.trim();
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
        const unit = payload.unit.trim();
        if (unit) {
            quantity.unit = unit.slice(0, 12);
        }
        const stepRaw = payload.step.trim();
        const step = Number(stepRaw);
        if (stepRaw !== "" && Number.isFinite(step) && step > 0) {
            quantity.step = step;
        }
        commit(applyPatch(data, {quantity}, today));
        return;
    }
    if (payload.kind === "repeat") {
        const repeat = buildRepeatFromInline(
            data,
            payload.freq,
            payload.interval,
            payload.day,
            payload.count,
            payload.weekdays,
            today,
            payload.skipHolidays,
            payload.month,
        );
        commit(applyPatch(data, {repeat}, today));
    }
}

function saveSubtaskInline(subtaskId: string, payload: SubtaskInlinePayload): void {
    const item = (data.subtasks ?? []).find((subtask) => subtask.id === subtaskId);
    if (!item) {
        return;
    }
    const next: ThSubtask = {id: item.id, title: item.title, done: item.done};
    if (item.pomodoros) {
        next.pomodoros = item.pomodoros;
    }
    if (item.focusMinutes) {
        next.focusMinutes = item.focusMinutes;
    }
    if (payload.due && isValidISO(payload.due)) {
        next.due = payload.due;
    }
    const priorityRaw = Number(payload.priority);
    if (priorityRaw === 1 || priorityRaw === 2 || priorityRaw === 3) {
        next.priority = priorityRaw as ThPriority;
    }
    const estimateRaw = payload.estimate.trim();
    const estimate = Number(estimateRaw);
    if (estimateRaw !== "" && Number.isFinite(estimate) && estimate > 0) {
        next.estimate = Math.min(1440, Math.max(1, Math.round(estimate)));
    }
    const tags = parseTagsInput(payload.tags);
    if (tags.length > 0) {
        next.tags = tags;
    }
    const subPlanRaw = payload.pomodoroPlan.trim();
    const subPlan = Number(subPlanRaw);
    if (subPlanRaw !== "" && Number.isFinite(subPlan) && subPlan > 0) {
        next.pomodoroPlan = Math.min(999, Math.max(1, Math.round(subPlan)));
    }
    const subFocusRaw = payload.pomodoroFocusMinutes.trim();
    const subFocus = Number(subFocusRaw);
    if (subFocusRaw !== "" && Number.isFinite(subFocus) && subFocus > 0) {
        next.pomodoroFocusMinutes = Math.min(180, Math.max(1, Math.round(subFocus)));
    }
    const notes = payload.notes.trim();
    if (notes) {
        next.notes = notes.slice(0, SUBTASK_NOTES_MAX);
    }
    const subtasks = (data.subtasks ?? []).map((subtask) => (subtask.id === subtaskId ? next : subtask));
    commit(applyPatch(data, {subtasks}, today));
}

function removeSubtaskInline(subtaskId: string): void {
    const subtasks = (data.subtasks ?? []).filter((subtask) => subtask.id !== subtaskId);
    commit(applyPatch(data, {subtasks}, today));
}

function toggleSubtaskSettings(subtaskId: string): void {
    inlineOpen = null;
    inlineSubtaskId = inlineSubtaskId === subtaskId ? null : subtaskId;
}

function showAddSubtask(): void {
    inlineSubtaskId = null;
    addSubtaskTitle = "";
    inlineOpen = "add-subtask";
}

function saveAddSubtask(): void {
    const title = addSubtaskTitle.trim();
    if (!title) {
        inlineOpen = null;
        return;
    }
    const subtasks = [...(data.subtasks ?? []), {id: newId(), title, done: false}];
    if (commit(applyPatch(data, {subtasks}, today))) {
        addSubtaskTitle = "";
    }
}

function focusSubtask(item: ThSubtask): void {
    if (!item || item.done || !pending) {
        return;
    }
    host.onFocus?.({
        title: data.title || t("unnamedTask", "未命名任务"),
        focusMinutes: item.pomodoroFocusMinutes ?? data.pomodoroFocusMinutes,
        subtaskId: item.id,
        subtaskTitle: item.title,
    });
}

function focusTask(): void {
    host.onFocus?.({
        title: data.title || t("unnamedTask", "未命名任务"),
        focusMinutes: data.pomodoroFocusMinutes,
    });
}

function startEdit(focusField: "title" | "due" = "title"): void {
    inlineOpen = null;
    inlineSubtaskId = null;
    editorInitialFocus = focusField;
    editing = true;
}

function cancelEdit(): void {
    editing = false;
}

function submitEditor(next: ThData): void {
    if (commit(next)) {
        editing = false;
    }
}

function handleStatusChange(value: string): void {
    const nextStatus: ThTaskStatus = value === "doing" || value === "done" || value === "cancelled" ? value : "todo";
    commit(setTaskStatus(data, nextStatus, today));
}

function handlePostpone(value: string): void {
    if (value === "custom") {
        startEdit("due");
    } else if (value === "day" || value === "week" || value === "month") {
        commit(postponeTask(data, value as PostponeChoice, today));
    }
}

function handleTitleChange(input: HTMLInputElement): void {
    const title = input.value.trim();
    if (!title) {
        input.value = data.title;
        return;
    }
    if (title === data.title) {
        return;
    }
    commit(applyPatch(data, {title}, today));
}

function handleSubtaskTitleChange(item: ThSubtask, input: HTMLInputElement): void {
    const title = input.value.trim();
    if (!title) {
        input.value = item.title;
        return;
    }
    if (title === item.title) {
        return;
    }
    const subtasks = (data.subtasks ?? []).map((entry) => (entry.id === item.id ? {...entry, title} : entry));
    commit(applyPatch(data, {subtasks}, today));
}

function handleSubtaskCheck(subtaskId: string): void {
    commit(toggleSubtask(data, subtaskId, today));
}

function handleQtyInput(input: HTMLInputElement): void {
    const raw = input.value.trim();
    commit(logHabitValue(data, raw === "" ? 0 : Number(raw), today));
}

function handleGlobalPointerDown(event: PointerEvent): void {
    if (editing || (!inlineOpen && !inlineSubtaskId)) {
        return;
    }
    const target = event.target as Element | null;
    if (target && typeof target.closest === "function" && target.closest("input, button, select, textarea, label, .thb-inline-anchor, .thb-inline-pop, .thb-subtask-inline, .thb-subtask-add, .thb-cselect")) {
        return;
    }
    closePanels();
}

function handleGlobalKeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape" || editing) {
        return;
    }
    const target = event.target as Node | null;
    if (rootEl && target && rootEl.contains(target) && (inlineOpen || inlineSubtaskId)) {
        event.preventDefault();
        event.stopPropagation();
        closePanels();
    }
}

function titleKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        const input = event.currentTarget as HTMLInputElement;
        input.value = data.title;
        input.blur();
    } else if (event.key === "Enter") {
        event.preventDefault();
        (event.currentTarget as HTMLInputElement).blur();
    }
}

function subtaskTitleKeydown(event: KeyboardEvent, item: ThSubtask): void {
    if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        const input = event.currentTarget as HTMLInputElement;
        input.value = item.title;
        input.blur();
    } else if (event.key === "Enter") {
        event.preventDefault();
        (event.currentTarget as HTMLInputElement).blur();
    }
}

function addSubtaskKeydown(event: KeyboardEvent): void {
    if (event.key === "Enter") {
        event.preventDefault();
        saveAddSubtask();
    }
}

</script>

<svelte:window onpointerdown={handleGlobalPointerDown} onkeydown={handleGlobalKeydown} />

{#snippet popFor(key: string)}
    {#if inlineOpen === key}
        <CardInlinePopover
            panelKey={key}
            {data}
            {t}
            {today}
            projectList={projects}
            onClose={closePanels}
            onSave={saveInline}
            onPriority={handlePriority}
            onProject={handleProject}
            onClear={handleClearInline}
        />
    {/if}
{/snippet}

{#snippet inlineBtn(key: string, className: string, text: string, title: string)}
    <span class={`thb-inline-anchor${inlineOpen === key ? " is-open" : ""}`} data-inline-anchor={key}>
        <button
            type="button"
            class={`${className} thb-inline-chip`}
            title={editableTitle(title || text)}
            aria-label={title || text}
            onclick={() => openInline(key)}
        >{text}</button>
        {@render popFor(key)}
    </span>
{/snippet}

{#snippet addChip(key: string, label: string)}
    <span class={`thb-inline-anchor${inlineOpen === key ? " is-open" : ""}`} data-inline-anchor={key}>
        <button
            type="button"
            class="thb-add-chip thb-inline-chip"
            title={editableTitle(label)}
            aria-label={fmt(t("inlineAddLabel", "添加{label}"), {label})}
            onclick={() => openInline(key)}
        >＋ {label}</button>
        {@render popFor(key)}
    </span>
{/snippet}

<div bind:this={rootEl} class={rootClass}>
    {#if editing}
        <CardEditor
            initialData={data}
            {t}
            {today}
            focusField={editorInitialFocus}
            onSubmit={submitEditor}
            onCancel={cancelEdit}
        />
    {:else}
        <div class="thb-card__main">
            <button
                type="button"
                class="thb-check"
                role="checkbox"
                aria-checked={checked ? "true" : "false"}
                title={data.kind === "habit"
                    ? paused ? t("pausedBadge", "已暂停") : checked ? t("uncheckToday", "取消今日打卡") : t("checkToday", "今日打卡")
                    : checked ? t("markUndone", "取消完成") : t("markDone", "标记完成")}
                aria-label={data.kind === "habit"
                    ? paused ? t("pausedBadge", "已暂停") : checked ? t("uncheckToday", "取消今日打卡") : t("checkToday", "今日打卡")
                    : checked ? t("markUndone", "取消完成") : t("markDone", "标记完成")}
                disabled={data.kind === "habit" ? (paused && !checked) : status === "cancelled"}
                onclick={() => commit(toggleCheck(data, today))}
            >{@html ICON_CHECK}</button>

            <div class="thb-card__body">
                <input
                    type="text"
                    class="thb-card__title thb-card__title-input"
                    data-card-field="title"
                    value={data.title}
                    placeholder={t(data.kind === "habit" ? "unnamedHabit" : "unnamedTask", data.kind === "habit" ? "未命名习惯" : "未命名任务")}
                    title={editableTitle(t("title", "标题"))}
                    aria-label={t("title", "标题")}
                    onchange={(event) => handleTitleChange(event.currentTarget)}
                    onkeydown={titleKeydown}
                />

                <div class="thb-card__meta">
                    {#if data.kind === "task" && !repeating && status}
                        <CardSelect
                            value={status}
                            options={statusChoices}
                            onChange={handleStatusChange}
                            buttonClass={`thb-status thb-status--${status}`}
                            ariaLabel={t("statusLabel", "状态")}
                        />
                    {/if}

                    {#if data.kind === "task"}
                        {#if project}
                            {@render inlineBtn("project", `thb-badge thb-badge--project thb-badge--parent is-color-${project.color ?? "indigo"}`, `↳ ${t("fromProject", "来自项目")} · ${project.title}`, t("projectFromBadgeTitle", "来自项目（点击更换）"))}
                        {:else}
                            {@render addChip("project", t("fromProject", "来自项目"))}
                        {/if}
                    {/if}

                    {#if data.kind === "task"}
                        {#if data.due}
                            {#if !repeating && (status === "done" || status === "cancelled")}
                                {@render inlineBtn("due", "thb-badge thb-badge--due thb-badge--muted", `📅 ${shortDate(data.due)}`, data.due)}
                            {:else if pending && (data.due as string) < today}
                                {@render inlineBtn("due", "thb-badge thb-badge--due is-overdue", `📅 ${dueText(data.due, today, t)}`, data.due)}
                            {:else if data.due === today}
                                {@render inlineBtn("due", "thb-badge thb-badge--due is-today", `📅 ${dueText(data.due, today, t)}`, data.due)}
                            {:else}
                                {@render inlineBtn("due", "thb-badge thb-badge--due", `📅 ${dueText(data.due, today, t)}`, data.due)}
                            {/if}
                        {:else}
                            {@render addChip("due", t("dueLabel", "截止日期"))}
                        {/if}
                    {/if}

                    {#if data.kind === "task" && repeating && checked && data.due}
                        <span class="thb-badge thb-badge--done" title={data.due}>✓ {fmt(t("nextDue", "下次 {date}"), {date: shortDate(data.due)})}</span>
                    {/if}

                    {#if data.repeat}
                        {@render inlineBtn("repeat", "thb-badge thb-badge--repeat", `🔁 ${repeatText(data.repeat, t)}`, repeatText(data.repeat, t))}
                    {:else}
                        {@render addChip("repeat", data.kind === "habit" ? t("habitFreqLabel", "打卡频率") : t("repeatLabel", "重复"))}
                    {/if}

                    {#if data.kind === "task"}
                        {#if data.priority && data.priority > 0}
                            {@render inlineBtn("priority", `thb-badge thb-badge--priority is-p${data.priority}`, priorityText(data.priority, t), t("priorityLabel", "优先级"))}
                        {:else}
                            {@render addChip("priority", t("priorityLabel", "优先级"))}
                        {/if}
                    {/if}

                    {#if data.kind === "task"}
                        {#if data.estimate}
                            {@render inlineBtn("estimate", "thb-badge thb-badge--estimate", `⏱ ${minutesText(data.estimate, t)}`, t("estimateLabel", "预计耗时"))}
                        {:else}
                            {@render addChip("estimate", t("estimateLabel", "预计耗时"))}
                        {/if}
                    {/if}

                    {#if pomodoroMeta}
                        {@render inlineBtn("pomodoro", "thb-badge thb-badge--pomodoro", pomodoroMeta.text, pomodoroMeta.title)}
                    {:else if data.kind === "task"}
                        {@render addChip("pomodoro", t("pomodoroBlockLabel", "番茄钟"))}
                    {/if}

                    {#if data.kind === "habit"}
                        {#if data.quantity}
                            {@render inlineBtn("quantity", `thb-badge thb-badge--quantity${checked ? " is-done" : ""}`, `🎯 ${quantityText(data.quantity, actualToday)}`, t("quantityLabel", "数量目标"))}
                        {:else}
                            {@render addChip("quantity", t("quantityLabel", "数量目标"))}
                        {/if}
                    {/if}

                    {#if paused}
                        <span class="thb-badge thb-badge--paused">⏸ {t("pausedBadge", "已暂停")}</span>
                    {/if}
                    {#if skippedToday && !checked && !paused}
                        <span class="thb-badge thb-badge--skipped">⏭ {t("skippedBadge", "已跳过")}</span>
                    {/if}
                    {#each data.tags ?? [] as tag (tag)}
                        {@render inlineBtn("tags", "thb-badge thb-badge--tag", `#${tag}`, t("tagsLabel", "标签"))}
                    {/each}
                    {@render addChip("tags", t("tagsLabel", "标签"))}
                    {#if data.kind === "task" && progress.total > 0}
                        <span class="thb-badge thb-badge--progress">☑ {fmt(t("subtaskProgress", "{done}/{total}"), {...progress})}</span>
                    {/if}
                </div>

                {#if quantityInfo}
                    <div class={`thb-qty${checked ? " is-done" : ""}`}>
                        <div class="thb-qty__controls">
                            <button type="button" class="thb-qty__btn" title={t("qtyDecrease", "减少")} disabled={quantityInfo.locked} onclick={() => commit(bumpHabitValue(data, -1, today))}>−</button>
                            <input
                                type="number"
                                class="b3-text-field thb-input thb-qty__input"
                                data-card-action="qty-input"
                                min="0"
                                step="any"
                                value={quantityInfo.actual > 0 ? String(quantityInfo.actual) : ""}
                                placeholder="0"
                                title={t("qtyActualTitle", "今日实际值")}
                                disabled={quantityInfo.locked}
                                onchange={(event) => handleQtyInput(event.currentTarget)}
                            />
                            <span class="thb-qty__target">/ {quantityInfo.text}</span>
                            <button type="button" class="thb-qty__btn" title={t("qtyIncrease", "增加")} disabled={quantityInfo.locked} onclick={() => commit(bumpHabitValue(data, 1, today))}>＋</button>
                        </div>
                        <div class="thb-qty__bar">
                            <i style:width={quantityInfo.width}></i>
                        </div>
                    </div>
                {/if}

                {#if habitStats && data.repeat}
                    <div class="thb-card__stats">
                        {#if habitStats.streak > 0}
                            <span class="thb-badge thb-badge--streak">🔥 {streakText(data.repeat, habitStats.streak, t)}</span>
                        {:else}
                            <span class="thb-badge thb-badge--muted">{t("habitNone", "尚未开始")}</span>
                        {/if}
                        <span class="thb-badge">{bestStreakText(data.repeat, habitStats.best, t)}</span>
                        <span class="thb-badge">{fmt(t("habitMonth", "本月 {done}/{total}"), {done: habitStats.month.done, total: habitStats.month.expected})}</span>
                    </div>
                    <div class="thb-week">
                        {#each habitStats.dots as cell (cell.date)}
                            <div class={`thb-week__cell${cell.isToday ? " is-today" : ""}${cell.isFuture ? " is-future" : ""}`} title={cell.date}>
                                <span class="thb-week__wd">{cell.weekday}</span>
                                <span class={cell.className}></span>
                            </div>
                        {/each}
                    </div>
                {/if}

                {#if data.kind === "task"}
                    <div class="thb-card__subtasks">
                        {#each data.subtasks ?? [] as item (item.id)}
                            <div class={`thb-subtask${item.done ? " is-done" : ""}${subtaskOverdue(item) ? " is-overdue" : ""}`} data-card-subtask={item.id}>
                                <input
                                    type="checkbox"
                                    class="thb-subtask__check"
                                    checked={item.done}
                                    onchange={() => handleSubtaskCheck(item.id)}
                                />
                                <span class="thb-subtask__body">
                                    <span class="thb-subtask__line">
                                        <input
                                            type="text"
                                            class="thb-subtask__input"
                                            value={item.title}
                                            placeholder={t("subtaskPlaceholder", "添加子任务…")}
                                            title={editableTitle(t("subtaskTitleLabel", "子任务标题"))}
                                            aria-label={t("subtaskTitleLabel", "子任务标题")}
                                            onchange={(event) => handleSubtaskTitleChange(item, event.currentTarget)}
                                            onkeydown={(event) => subtaskTitleKeydown(event, item)}
                                        />
                                        {#if host.onFocus && !item.done && pending}
                                            <button
                                                type="button"
                                                class="thb-subtask__focus"
                                                title={subtaskFocusHint(item)}
                                                aria-label={subtaskFocusHint(item)}
                                                onclick={() => focusSubtask(item)}
                                            >🍅</button>
                                        {/if}
                                        <button
                                            type="button"
                                            class={`thb-subtask__settings${inlineSubtaskId === item.id ? " is-active" : ""}`}
                                            title={editableTitle(t("subtaskSettingsTitle", "子任务设置"))}
                                            aria-label={t("subtaskSettingsTitle", "子任务设置")}
                                            onclick={() => toggleSubtaskSettings(item.id)}
                                        >{@html ICON_EDIT}</button>
                                    </span>
                                    {#if item.due || (item.priority && item.priority > 0) || item.estimate || item.pomodoros || item.pomodoroPlan || (item.tags && item.tags.length > 0)}
                                        <span class="thb-subtask__meta">
                                            {#if item.due}
                                                <button type="button" class={`thb-subtask__chip thb-inline-chip thb-subtask__chip--due${subtaskOverdue(item) ? " is-overdue" : ""}${subtaskDueToday(item) ? " is-today" : ""}`} title={editableTitle(`${t("dueLabel", "截止日期")}：${item.due}`)} onclick={() => toggleSubtaskSettings(item.id)}>📅 {item.done ? shortDate(item.due) : dueText(item.due, today, t)}</button>
                                            {/if}
                                            {#if item.priority && item.priority > 0}
                                                <button type="button" class={`thb-subtask__chip thb-inline-chip thb-subtask__chip--priority is-p${item.priority}`} title={editableTitle(t("priorityLabel", "优先级"))} onclick={() => toggleSubtaskSettings(item.id)}>{priorityText(item.priority, t)}</button>
                                            {/if}
                                            {#if item.estimate}
                                                <button type="button" class="thb-subtask__chip thb-inline-chip thb-subtask__chip--estimate" title={editableTitle(t("estimateLabel", "预计耗时"))} onclick={() => toggleSubtaskSettings(item.id)}>⏱ {minutesText(item.estimate, t)}</button>
                                            {/if}
                                            {#if subtaskPomoMeta(item)}
                                                <button
                                                    type="button"
                                                    class="thb-subtask__chip thb-inline-chip thb-subtask__chip--pomodoro"
                                                    title={subtaskPomoMeta(item)?.title}
                                                    onclick={() => toggleSubtaskSettings(item.id)}
                                                >{subtaskPomoMeta(item)?.text}</button>
                                            {/if}
                                            {#each item.tags ?? [] as tag (tag)}
                                                <button type="button" class="thb-subtask__chip thb-inline-chip thb-subtask__chip--tag" title={editableTitle(t("tagsLabel", "标签"))} onclick={() => toggleSubtaskSettings(item.id)}>#{tag}</button>
                                            {/each}
                                        </span>
                                    {/if}
                                    {#if item.notes}
                                        <span class="thb-subtask__note" title={item.notes}>{item.notes}</span>
                                    {/if}
                                </span>
                            </div>
                            {#if inlineSubtaskId === item.id}
                                <CardSubtaskInline
                                    item={item}
                                    parentFocusMinutes={data.pomodoroFocusMinutes}
                                    {t}
                                    onClose={() => (inlineSubtaskId = null)}
                                    onSave={(payload) => saveSubtaskInline(item.id, payload)}
                                    onRemove={() => removeSubtaskInline(item.id)}
                                />
                            {/if}
                        {/each}
                        {#if inlineOpen === "add-subtask"}
                            <div class="thb-subtask-add">
                                <input
                                    type="text"
                                    class="thb-inline-input"
                                    placeholder={t("subtaskPlaceholder", "添加子任务…")}
                                    data-subtask-add-input="1"
                                    bind:value={addSubtaskTitle}
                                    bind:this={addInputEl}
                                    onkeydown={addSubtaskKeydown}
                                />
                                <button type="button" class="thb-inline-btn thb-inline-btn--primary" onclick={saveAddSubtask}>{t("add", "添加")}</button>
                                <button type="button" class="thb-inline-btn thb-inline-btn--ghost" onclick={() => (inlineOpen = null)}>{t("cancel", "取消")}</button>
                            </div>
                        {:else}
                            <button type="button" class="thb-subtask-add-toggle" onclick={showAddSubtask}>＋ {t("addSubtask", "添加子任务")}</button>
                        {/if}
                    </div>
                {/if}

                {#if (data.kind === "task" && pending) || data.kind === "habit"}
                    <div class="thb-card__tools">
                        {#if data.kind === "task"}
                            {#if host.onFocus}
                                <button
                                    type="button"
                                    class="thb-quick-btn thb-focus-btn"
                                    title={data.pomodoroFocusMinutes
                                        ? fmt(t("pomodoroFocusHintCustom", "用番茄钟专注这个任务（单次 {n} 分钟）"), {n: data.pomodoroFocusMinutes})
                                        : t("pomodoroFocusHint", "用番茄钟专注这个任务")}
                                    aria-label={data.pomodoroFocusMinutes
                                        ? fmt(t("pomodoroFocusHintCustom", "用番茄钟专注这个任务（单次 {n} 分钟）"), {n: data.pomodoroFocusMinutes})
                                        : t("pomodoroFocusHint", "用番茄钟专注这个任务")}
                                    onclick={focusTask}
                                >{data.pomodoroFocusMinutes ? `🍅 ${t("pomodoroFocus", "专注")} ${data.pomodoroFocusMinutes}′` : `🍅 ${t("pomodoroFocus", "专注")}`}</button>
                            {/if}
                            <CardSelect
                                value=""
                                options={postponeChoices}
                                onChange={handlePostpone}
                                buttonClass="thb-quick-select"
                                ariaLabel={t("postpone", "推迟")}
                            />
                            {#if data.repeat}
                                <button type="button" class="thb-quick-btn" onclick={() => commit(skipCurrent(data, today))}>⏭ {t("skipOnce", "跳过本次")}</button>
                            {/if}
                        {:else}
                            {#if !paused}
                                <button type="button" class={`thb-quick-btn${skippedToday ? " is-active" : ""}`} onclick={() => commit(toggleSkipToday(data, today))}>
                                    {skippedToday ? `↩ ${t("unskipToday", "取消跳过")}` : `⏭ ${t("skipToday", "跳过今日")}`}
                                </button>
                            {/if}
                            <button type="button" class={`thb-quick-btn${paused ? " is-active" : ""}`} onclick={() => commit(togglePause(data, today))}>
                                {paused ? `▶ ${t("resume", "恢复")}` : `⏸ ${t("pause", "暂停")}`}
                            </button>
                            <button type="button" class={`thb-quick-btn${backfillOpen ? " is-active" : ""}`} onclick={toggleBackfill}>
                                🩹 {t("backfill", "补卡")}
                            </button>
                        {/if}
                    </div>
                    {#if data.kind === "habit" && backfillOpen}
                        <div class="thb-card__backfill">
                            {#if backfillQuick.length > 0}
                                <div class="thb-backfill__quick thb-backfill__quick--compact">
                                    {#each backfillQuick as date (date)}
                                        <button
                                            class={`thb-backfill__quick-item${backfillDate === date ? " is-active" : ""}`}
                                            type="button"
                                            data-backfill-quick={date}
                                            title={date}
                                            aria-pressed={backfillDate === date ? "true" : "false"}
                                            onclick={() => (backfillDate = date)}
                                        >
                                            <span class="thb-backfill__quick-date">{date.slice(5)}</span>
                                        </button>
                                    {/each}
                                </div>
                            {/if}
                            <input
                                type="date"
                                class="b3-text-field thb-input thb-backfill__date"
                                min={backfillMin}
                                max={addDays(today, -1)}
                                bind:value={backfillDate}
                                onkeydown={(event) => {
                                    if (event.key === "Enter") {
                                        event.preventDefault();
                                        submitBackfill();
                                    }
                                }}
                            />
                            <button type="button" class="thb-quick-btn" disabled={!backfillValid} onclick={submitBackfill}>
                                {t("backfillConfirm", "确认补卡")}
                            </button>
                            {#if !backfillValid}
                                <span class="thb-backfill__hint">{t("backfillInvalid", "请选择有安排且未打卡的过去日期")}</span>
                            {/if}
                        </div>
                    {/if}
                {/if}

                {#if historyEntries.length > 0}
                    <div class="thb-history">
                        <button type="button" class="thb-history__toggle" onclick={() => (showHistory = !showHistory)}>🕘 {t("history", "历史")} {historyEntries.length}</button>
                        {#if showHistory}
                            <div class="thb-history__list">
                                {#if historyEntries.length === 0}
                                    <span class="thb-badge thb-badge--muted">{t("historyEmpty", "还没有操作记录")}</span>
                                {:else}
                                    {#each historyEntries.slice(-20).reverse() as entry, index (index)}
                                        <div class="thb-history__item">
                                            <span class="thb-history__date">{entry.d}</span>
                                            <span class="thb-history__text">{logText(entry, t)}</span>
                                        </div>
                                    {/each}
                                {/if}
                            </div>
                        {/if}
                    </div>
                {/if}

                {#if !valid}
                    <div class="thb-card__warn">{t("invalidData", "块内容无法解析，点编辑可重新填写")}</div>
                {/if}
            </div>

            <button
                type="button"
                class="thb-card__edit"
                title={t("edit", "编辑")}
                aria-label={t("edit", "编辑")}
                onclick={() => startEdit("title")}
            >{@html ICON_EDIT}</button>
        </div>
    {/if}
</div>
