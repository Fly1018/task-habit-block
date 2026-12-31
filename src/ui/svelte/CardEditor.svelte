<script lang="ts">
import {onMount, tick, untrack} from "svelte";
import {setKind} from "../../core/actions";
import {weekdayISO, type ISODate} from "../../core/date";
import {SUBTASK_NOTES_MAX, type ThData, type ThKind} from "../../core/model";
import {priorityText, statusText, weekdayNames, type TFunc} from "../labels";
import CardSelect from "./CardSelect.svelte";
import {
    collectEditorForm,
    CARD_STATUSES,
    initEditorForm,
    makeSubtaskFormRow,
    newId,
    normalizeCountForFreq,
    priorityOptions,
    repeatFreqOptions,
    type EditorForm,
    type SubtaskFormRow,
} from "./cardModels";

interface Props {
    initialData: ThData;
    t: TFunc;
    today: ISODate;
    focusField?: "title" | "due" | null;
    onSubmit: (next: ThData) => void;
    onCancel: () => void;
}

let {initialData, t, today, focusField = "title", onSubmit, onCancel}: Props = $props();

let draft = $state<ThData>(untrack(() => initialData));
let form = $state<EditorForm>(untrack(() => initEditorForm(initialData, today)));
let rows = $state<SubtaskFormRow[]>(untrack(() => (initialData.subtasks ?? []).map(makeSubtaskFormRow)));
let titleInput: HTMLInputElement | undefined = $state();
let dueInput: HTMLInputElement | undefined = $state();
let rootEl: HTMLDivElement | undefined = $state();

const kind = $derived(draft.kind);
const kindOptions: ThKind[] = ["task", "habit"];
const freqOptions = $derived(repeatFreqOptions(kind, t));
const priorityChoices = $derived(priorityOptions(t, priorityText));
const statusChoices = $derived(CARD_STATUSES.map((status) => ({value: status, label: statusText(status, t)})));
const weekNames = $derived(weekdayNames(t));
const hasRepeat = $derived(form.repeatFreq !== "none");
const intervalVisible = $derived(["daily", "weekly", "monthly", "yearly"].includes(form.repeatFreq));
const skipHolidaysVisible = $derived(["daily", "weekly", "monthly"].includes(form.repeatFreq));
const monthlyLastDay = $derived(form.repeatFreq === "monthly" && Number(form.repeatDay) === 31);
const intervalUnit = $derived(form.repeatFreq === "weekly" ? t("unitWeeks", "周") : form.repeatFreq === "monthly" ? t("unitMonths", "个月") : form.repeatFreq === "yearly" ? t("unitYears", "年") : t("unitDays", "天"));
const countPrefix = $derived(form.repeatFreq === "weeklyCount" ? t("countPerWeek", "每周") : t("countPerMonth", "每月"));
const countMax = $derived(form.repeatFreq === "weeklyCount" ? "7" : "31");

onMount(() => {
    if (focusField === "due") {
        dueInput?.focus();
        return;
    }
    if (focusField === "title" && draft.title === "") {
        titleInput?.focus();
        titleInput?.setSelectionRange(titleInput.value.length, titleInput.value.length);
    }
});

function setForm(key: keyof EditorForm, value: string): void {
    (form as unknown as Record<string, string>)[key] = value;
}

function handleFormInput(key: keyof EditorForm, event: Event): void {
    setForm(key, (event.currentTarget as HTMLInputElement).value);
}

function setRow(key: keyof Omit<SubtaskFormRow, "id" | "done">, index: number, value: string): void {
    rows[index][key] = value;
}

function handleRowInput(key: keyof Omit<SubtaskFormRow, "id" | "done">, index: number, event: Event): void {
    setRow(key, index, (event.currentTarget as HTMLInputElement).value);
}

function setRowPriority(index: number, value: string): void {
    rows[index].priority = value;
}

function chooseFreq(next: string): void {
    form.repeatFreq = next;
    if (next === "weekly" && form.weekdays.length === 0) {
        form.weekdays = [weekdayISO(today)];
    }
    if (next === "weeklyCount" || next === "monthlyCount") {
        form.repeatCount = normalizeCountForFreq(next, form.repeatCount);
    }
}

function toggleWeekday(day: number): void {
    if (form.weekdays.includes(day)) {
        form.weekdays = form.weekdays.filter((value) => value !== day);
    } else {
        form.weekdays = [...form.weekdays, day].sort((a, b) => a - b);
    }
}

function switchKind(next: ThKind): void {
    if (next === draft.kind) {
        return;
    }
    const collected = collectEditorForm(draft, form, rows, today);
    const switched = setKind(collected, next, today);
    draft = switched;
    form = initEditorForm(switched, today);
    rows = (switched.subtasks ?? []).map(makeSubtaskFormRow);
}

function clearDue(): void {
    form.due = "";
    form.remindTime = "";
}

async function addSubtask(): Promise<void> {
    const id = newId();
    rows = [...rows, makeSubtaskFormRow({id, title: "", done: false})];
    await tick();
    rootEl?.querySelector<HTMLInputElement>(`[data-subtask-id="${id}"] [data-subtask-title]`)?.focus();
}

function removeSubtask(index: number): void {
    rows = rows.filter((_, current) => current !== index);
}

function save(): void {
    onSubmit(collectEditorForm(draft, form, rows, today));
}

function cancel(): void {
    onCancel();
}

function handleKeydown(event: KeyboardEvent): void {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        event.stopPropagation();
        save();
    }
}
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div bind:this={rootEl} class={`thb-editor thb-editor--${kind}`} role="group" aria-label={kind === "habit" ? t("habit", "习惯") : t("task", "任务")} onkeydown={handleKeydown}>
    <div class="thb-editor__head">
        <input
            bind:this={titleInput}
            type="text"
            class="b3-text-field thb-input thb-input--title"
            data-field="title"
            placeholder={kind === "habit" ? t("habitTitlePlaceholder", "想坚持什么？") : t("titlePlaceholder", "要做什么？")}
            value={form.title}
            oninput={(event) => handleFormInput("title", event)}
        />
        <div class="thb-seg thb-seg--editor">
            {#each kindOptions as item (item)}
                <button
                    type="button"
                    class={`thb-seg__btn${item === kind ? " is-active" : ""}`}
                    data-action="kind"
                    data-kind={item}
                    onclick={() => switchKind(item)}
                >{item === "habit" ? t("habit", "习惯") : t("task", "任务")}</button>
            {/each}
        </div>
    </div>

    <div class="thb-editor__grid">
        {#if kind === "task"}
            <div class="thb-editor__row thb-editor__row--start">
                <span class="thb-editor__label">{t("startDateLabel", "开始日期")}</span>
                <div class="thb-editor__controls">
                    <input type="date" class="thb-input thb-input--date" data-field="start" value={form.start} oninput={(event) => handleFormInput("start", event)} />
                    <span class="thb-editor__hint">{t("startDateHint", "甘特图排期起点，可留空")}</span>
                </div>
            </div>
            <div class="thb-editor__row thb-editor__row--due">
                <span class="thb-editor__label">{t("dueLabel", "截止日期")}</span>
                <div class="thb-editor__controls">
                    <input bind:this={dueInput} type="date" class="thb-input thb-input--date" data-field="due" value={form.due} oninput={(event) => handleFormInput("due", event)} />
                    <button type="button" class="thb-btn thb-btn--soft" data-action="clear-due" onclick={clearDue}>{t("clearDate", "清除")}</button>
                </div>
            </div>
            <div class="thb-editor__row thb-editor__row--remind">
                <span class="thb-editor__label">{t("taskRemindTimeLabel", "提醒时间")}</span>
                <div class="thb-editor__controls">
                    <input type="time" class="thb-input thb-input--time" data-field="remindTime" step="60" value={form.remindTime} oninput={(event) => handleFormInput("remindTime", event)} />
                    <span class="thb-editor__hint">{t("taskRemindTimeHint", "留空按每天汇总提醒；设置后到点单独提醒")}</span>
                </div>
            </div>
            <div class="thb-editor__row">
                <span class="thb-editor__label">{t("priorityLabel", "优先级")}</span>
                <div class="thb-editor__controls">
                    <CardSelect
                        value={form.priority}
                        options={priorityChoices}
                        onChange={(next) => (form.priority = next)}
                        buttonClass="b3-select thb-select"
                        ariaLabel={t("priorityLabel", "优先级")}
                    />
                </div>
            </div>
            <div class="thb-editor__row">
                <span class="thb-editor__label">{t("estimateLabel", "预计耗时")}</span>
                <div class="thb-editor__controls">
                    <input type="number" class="b3-text-field thb-input thb-input--estimate" data-field="estimate" min="0" max="1440" step="5" placeholder="0" value={form.estimate} oninput={(event) => handleFormInput("estimate", event)} />
                    <span class="thb-editor__hint">{t("minutesUnit", "分钟")}</span>
                </div>
            </div>
            {#if !hasRepeat}
                <div class="thb-editor__row">
                    <span class="thb-editor__label">{t("statusLabel", "状态")}</span>
                    <div class="thb-editor__controls">
                        <CardSelect
                            value={form.status}
                            options={statusChoices}
                            onChange={(next) => (form.status = next)}
                            buttonClass="b3-select thb-select"
                            ariaLabel={t("statusLabel", "状态")}
                        />
                    </div>
                </div>
            {/if}
        {/if}

        <div class="thb-editor__row thb-editor__row--wide thb-editor__row--repeat">
            <span class="thb-editor__label">{kind === "habit" ? t("habitFreqLabel", "打卡频率") : t("repeatLabel", "重复")}</span>
            <div class="thb-editor__controls">
                <CardSelect
                    value={form.repeatFreq}
                    options={freqOptions}
                    onChange={chooseFreq}
                    buttonClass="b3-select thb-select"
                    ariaLabel={kind === "habit" ? t("habitFreqLabel", "打卡频率") : t("repeatLabel", "重复")}
                />
                {#if intervalVisible}
                    <span class="thb-editor__inline" data-repeat-for="interval">
                        <span class="thb-editor__hint">{t("intervalLabel", "间隔")}</span>
                        <input type="number" class="b3-text-field thb-input thb-input--num" min="1" max="999" data-field="repeat-interval" value={form.repeatInterval} oninput={(event) => handleFormInput("repeatInterval", event)} />
                        <span class="thb-editor__hint" data-field="repeat-unit">{intervalUnit}</span>
                    </span>
                {/if}
                {#if form.repeatFreq === "weekly"}
                    <span class="thb-editor__weekdays" data-repeat-for="weekly">
                        {#each [1, 2, 3, 4, 5, 6, 7] as day}
                            <button
                                type="button"
                                class={`thb-weekday${form.weekdays.includes(day) ? " is-active" : ""}`}
                                data-action="weekday"
                                data-weekday={String(day)}
                                aria-pressed={form.weekdays.includes(day) ? "true" : "false"}
                                onclick={() => toggleWeekday(day)}
                            >{weekNames[day - 1] ?? day}</button>
                        {/each}
                    </span>
                {/if}
                {#if form.repeatFreq === "weeklyCount" || form.repeatFreq === "monthlyCount"}
                    <span class="thb-editor__inline" data-repeat-for="weeklyCount monthlyCount">
                        <span class="thb-editor__hint" data-field="repeat-count-prefix">{countPrefix}</span>
                        <input type="number" class="b3-text-field thb-input thb-input--num" min="1" max={countMax} data-field="repeat-count" value={form.repeatCount} oninput={(event) => handleFormInput("repeatCount", event)} />
                        <span class="thb-editor__hint">{t("countUnit", "次")}</span>
                    </span>
                {/if}
                {#if form.repeatFreq === "monthly"}
                    <span class="thb-editor__inline" data-repeat-for="monthly">
                        <span class="thb-editor__hint">{t("monthDayLabel", "每月几号")}</span>
                        <label class="thb-check-line">
                            <input
                                type="checkbox"
                                data-field="repeat-last-day"
                                checked={monthlyLastDay}
                                onchange={(event) => setForm("repeatDay", event.currentTarget.checked ? "31" : "1")}
                            />
                            <span>{t("repeatMonthlyLast", "每月最后一天")}</span>
                        </label>
                        {#if !monthlyLastDay}
                            <input type="number" class="b3-text-field thb-input thb-input--num" min="1" max="30" data-field="repeat-day" value={form.repeatDay} oninput={(event) => handleFormInput("repeatDay", event)} />
                        {/if}
                    </span>
                {/if}
                {#if form.repeatFreq === "yearly"}
                    <span class="thb-editor__inline" data-repeat-for="yearly">
                        <span class="thb-editor__hint">{t("yearlyDateLabel", "每年日期")}</span>
                        <input type="number" class="b3-text-field thb-input thb-input--num" min="1" max="12" data-field="repeat-month" value={form.repeatMonth} oninput={(event) => handleFormInput("repeatMonth", event)} />
                        <span class="thb-editor__hint">{t("monthUnit", "月")}</span>
                        <input type="number" class="b3-text-field thb-input thb-input--num" min="1" max="31" data-field="repeat-day" value={form.repeatDay} oninput={(event) => handleFormInput("repeatDay", event)} />
                        <span class="thb-editor__hint">{t("dayUnit", "日")}</span>
                    </span>
                {/if}
                {#if skipHolidaysVisible}
                    <label class="thb-editor__inline thb-check-line" data-repeat-for="skip-holidays">
                        <input
                            type="checkbox"
                            data-field="repeat-skip-holidays"
                            checked={form.repeatSkipHolidays}
                            onchange={(event) => (form.repeatSkipHolidays = event.currentTarget.checked)}
                        />
                        <span>{t("skipHolidaysLabel", "跳过节假日")}</span>
                    </label>
                {/if}
            </div>
        </div>

        {#if kind === "task"}
            <div class="thb-editor__row thb-editor__row--wide thb-editor__row--pomodoro">
                <span class="thb-editor__label">🍅 {t("pomodoroBlockLabel", "番茄钟")}</span>
                <div class="thb-editor__controls">
                    <div class="thb-editor__pomo">
                        <label class="thb-editor__pomo-field">
                            <span class="thb-editor__pomo-label">🍅 {t("pomodoroPlanLabel", "预计番茄数")}</span>
                            <input type="number" class="b3-text-field thb-input thb-input--pomo" data-field="pomodoro-plan" min="1" max="999" step="1" placeholder={t("pomodoroPlanPlaceholder", "可选，如 3")} value={form.pomodoroPlan} oninput={(event) => handleFormInput("pomodoroPlan", event)} />
                            <span class="thb-editor__pomo-unit">{t("pomodoroPlanUnit", "个番茄")}</span>
                        </label>
                        <label class="thb-editor__pomo-field">
                            <span class="thb-editor__pomo-label">⏱ {t("pomodoroFocusMinutesLabel", "单次专注")}</span>
                            <input type="number" class="b3-text-field thb-input thb-input--pomo" data-field="pomodoro-focus-minutes" min="1" max="180" step="1" placeholder={t("pomodoroFocusMinutesPlaceholder", "跟随全局")} value={form.pomodoroFocusMinutes} oninput={(event) => handleFormInput("pomodoroFocusMinutes", event)} />
                            <span class="thb-editor__pomo-unit">{t("pomodoroMinutesPerSession", "分钟 / 番茄")}</span>
                        </label>
                        <div class="thb-editor__pomo-hint">{t("pomodoroBlockHint", "留空则跟随面板里的番茄钟设置；保存后卡片上的「专注」会按这里的单次时长运行，并按计划番茄数显示完成进度")}</div>
                    </div>
                </div>
            </div>
        {/if}

        {#if kind === "habit"}
            <div class="thb-editor__row thb-editor__row--wide thb-editor__row--qty">
                <span class="thb-editor__label">{t("quantityEditorLabel", "数量型目标（可选）")}</span>
                <div class="thb-editor__controls">
                    <div class="thb-editor__qty">
                        <span class="thb-editor__hint">{t("qtyTarget", "目标")}</span>
                        <input type="number" class="b3-text-field thb-input thb-input--qty" data-field="quantity-target" min="0" step="any" placeholder={t("qtyTargetPlaceholder", "如 2000")} value={form.quantityTarget} oninput={(event) => handleFormInput("quantityTarget", event)} />
                        <span class="thb-editor__hint">{t("qtyUnitLabel", "单位")}</span>
                        <input type="text" class="b3-text-field thb-input thb-input--unit" data-field="quantity-unit" maxlength="12" placeholder={t("qtyUnitPlaceholder", "ml / 页")} value={form.quantityUnit} oninput={(event) => handleFormInput("quantityUnit", event)} />
                        <span class="thb-editor__hint">{t("qtyStepLabel", "每次 +")}</span>
                        <input type="number" class="b3-text-field thb-input thb-input--qty" data-field="quantity-step" min="0" step="any" placeholder={t("qtyStepPlaceholder", "自动")} value={form.quantityStep} oninput={(event) => handleFormInput("quantityStep", event)} />
                    </div>
                </div>
            </div>
        {/if}

        <div class="thb-editor__row thb-editor__row--wide">
            <span class="thb-editor__label">{t("tagsLabel", "标签")}</span>
            <div class="thb-editor__controls">
                <input type="text" class="b3-text-field thb-input" data-field="tags" placeholder={t("tagsPlaceholder", "用逗号分隔：工作, 健康")} value={form.tags} oninput={(event) => handleFormInput("tags", event)} />
            </div>
        </div>

        {#if kind === "task"}
            <div class="thb-editor__row thb-editor__row--wide thb-editor__row--subtasks">
                <div class="thb-editor__subtask-label">
                    <span class="thb-editor__label">{t("subtasksLabel", "子任务")}</span>
                    <span class="thb-editor__subtask-hint">{t("subtaskSettingsHint", "每个子任务都可以有自己的截止日期、优先级、预计耗时、标签和备注；全部子任务完成时，父任务会自动完成")}</span>
                </div>
                <div class="thb-editor__controls thb-editor__controls--stack">
                    <div class="thb-editor__subtasks" data-role="subtask-list">
                        {#each rows as row, index (row.id)}
                            <div class={`thb-editor__subtask${row.done ? " is-done" : ""}`} data-subtask-row="1" data-subtask-id={row.id}>
                                <div class="thb-editor__subtask-head">
                                    <input type="checkbox" checked={row.done} data-subtask-done="1" title={t("markDone", "标记完成")} onchange={(event) => (rows[index].done = event.currentTarget.checked)} />
                                    <input type="text" class="b3-text-field thb-input thb-input--subtask" data-subtask-title="1" placeholder={t("subtaskPlaceholder", "添加子任务…")} value={row.title} oninput={(event) => handleRowInput("title", index, event)} />
                                    <button type="button" class="thb-editor__remove" title={t("remove", "删除")} aria-label={t("remove", "删除")} onclick={() => removeSubtask(index)}>×</button>
                                </div>
                                <div class="thb-subtask-fields">
                                    <label class="thb-subtask-field thb-subtask-field--due">
                                        <span class="thb-subtask-field__label">📅 {t("dueLabel", "截止日期")}</span>
                                        <input type="date" class="thb-input thb-subtask-field__control" data-subtask-field="due" value={row.due} oninput={(event) => handleRowInput("due", index, event)} />
                                    </label>
                                    <label class="thb-subtask-field thb-subtask-field--priority">
                                        <span class="thb-subtask-field__label">🚩 {t("priorityLabel", "优先级")}</span>
                                        <CardSelect
                                            value={row.priority}
                                            options={priorityChoices}
                                            onChange={(next) => setRowPriority(index, next)}
                                            buttonClass="b3-select thb-select thb-subtask-field__control"
                                            ariaLabel={t("priorityLabel", "优先级")}
                                        />
                                    </label>
                                    <label class="thb-subtask-field thb-subtask-field--estimate">
                                        <span class="thb-subtask-field__label">⏱ {t("subtaskEstimateLabel", "预计（分钟）")}</span>
                                        <input type="number" class="b3-text-field thb-input thb-subtask-field__control" data-subtask-field="estimate" min="1" max="1440" step="5" placeholder={t("subtaskEstimatePlaceholder", "如 30")} value={row.estimate} oninput={(event) => handleRowInput("estimate", index, event)} />
                                    </label>
                                    <label class="thb-subtask-field thb-subtask-field--tags">
                                        <span class="thb-subtask-field__label"># {t("tagsLabel", "标签")}</span>
                                        <input type="text" class="b3-text-field thb-input thb-subtask-field__control" data-subtask-field="tags" placeholder={t("subtaskTagsPlaceholder", "工作, 汇报")} value={row.tags} oninput={(event) => handleRowInput("tags", index, event)} />
                                    </label>
                                    <label class="thb-subtask-field thb-subtask-field--pomodoro">
                                        <span class="thb-subtask-field__label">🍅 {t("pomodoroPlanLabel", "预计番茄数")}</span>
                                        <input type="number" class="b3-text-field thb-input thb-subtask-field__control" data-subtask-field="pomodoro-plan" min="1" max="999" step="1" placeholder={t("subtaskPomoPlanPlaceholder", "可选，如 2")} value={row.pomodoroPlan} oninput={(event) => handleRowInput("pomodoroPlan", index, event)} />
                                    </label>
                                    <label class="thb-subtask-field thb-subtask-field--pomodoro">
                                        <span class="thb-subtask-field__label">🍅 {t("pomodoroFocusMinutesLabel", "单次专注")}</span>
                                        <input type="number" class="b3-text-field thb-input thb-subtask-field__control" data-subtask-field="pomodoro-focus-minutes" min="1" max="180" step="1" placeholder={t("subtaskPomoFocusPlaceholder", "跟随任务 / 全局")} value={row.pomodoroFocusMinutes} oninput={(event) => handleRowInput("pomodoroFocusMinutes", index, event)} />
                                    </label>
                                    <label class="thb-subtask-field thb-subtask-field--notes">
                                        <span class="thb-subtask-field__label">📝 {t("subtaskNotesLabel", "备注")}</span>
                                        <input type="text" class="b3-text-field thb-input thb-subtask-field__control" data-subtask-field="notes" maxlength={SUBTASK_NOTES_MAX} placeholder={t("subtaskNotesPlaceholder", "补充说明（可选）")} value={row.notes} oninput={(event) => handleRowInput("notes", index, event)} />
                                    </label>
                                </div>
                            </div>
                        {/each}
                    </div>
                    <button type="button" class="thb-btn thb-btn--soft thb-btn--add" data-action="add-subtask" onclick={addSubtask}>＋ {t("addSubtask", "添加子任务")}</button>
                </div>
            </div>
        {/if}
    </div>

    <div class="thb-editor__actions">
        <span class="thb-editor__tip">Ctrl / ⌘ + Enter</span>
        <button type="button" class="thb-btn thb-btn--cancel" data-action="cancel" onclick={cancel}>{t("cancel", "取消")}</button>
        <button type="button" class="thb-btn thb-btn--primary" data-action="save" onclick={save}>{t("save", "保存")}</button>
    </div>
</div>

