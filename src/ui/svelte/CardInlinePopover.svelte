<script lang="ts">
import {onMount, untrack} from "svelte";
import {formatTagsInput} from "../../core/actions";
import {dayOf, monthOf, weekdayISO, type ISODate} from "../../core/date";
import {isCountBasedRule, type ThData} from "../../core/model";
import {priorityText, weekdayNames, type TFunc} from "../labels";
import CardSelect from "./CardSelect.svelte";
import {normalizeCountForFreq, repeatFreqOptions, type InlinePayload} from "./cardModels";

interface ProjectLike {
    id: string;
    title: string;
    color?: string;
}

interface Props {
    panelKey: string;
    data: ThData;
    t: TFunc;
    today: ISODate;
    projectList: ProjectLike[];
    onClose: () => void;
    onSave: (payload: InlinePayload) => void;
    onPriority: (value: number) => void;
    onProject: (id: string) => void;
    onClear: (key: "due" | "estimate" | "quantity") => void;
}

let {panelKey, data, t, today, projectList, onClose, onSave, onPriority, onProject, onClear}: Props = $props();

let rootEl: HTMLDivElement | undefined = $state();
let due = $state(untrack(() => data.due ?? ""));
let estimate = $state(untrack(() => (data.estimate ? String(data.estimate) : "")));
let tags = $state(untrack(() => formatTagsInput(data.tags)));
let pomoPlan = $state(untrack(() => (data.pomodoroPlan ? String(data.pomodoroPlan) : "")));
let pomoFocus = $state(untrack(() => (data.pomodoroFocusMinutes ? String(data.pomodoroFocusMinutes) : "")));
let qtyTarget = $state(untrack(() => (data.quantity ? String(data.quantity.target) : "")));
let qtyUnit = $state(untrack(() => data.quantity?.unit ?? ""));
let qtyStep = $state(untrack(() => (data.quantity?.step ? String(data.quantity.step) : "")));
let repeatFreq = $state(untrack(() => (data.repeat ? data.repeat.freq : data.kind === "habit" ? "daily" : "none")));
let repeatInterval = $state(untrack(() => String(data.repeat?.interval ?? 1)));
let repeatDay = $state(untrack(() => String(data.repeat?.freq === "monthly" || data.repeat?.freq === "yearly" ? (data.repeat.day ?? dayOf(today)) : dayOf(today))));
let repeatMonth = $state(untrack(() => String(data.repeat?.freq === "yearly" ? (data.repeat.month ?? monthOf(today)) : monthOf(today))));
let repeatCount = $state(untrack(() => String(isCountBasedRule(data.repeat) ? (data.repeat?.count ?? 3) : 3)));
let weekdays = $state<number[]>(untrack(() => (data.repeat?.freq === "weekly" ? [...(data.repeat.weekdays ?? [])] : [])));
let skipHolidays = $state(untrack(() => data.repeat?.skipHolidays === true));

const titleText = $derived.by(() => {
    if (panelKey === "priority") return t("priorityLabel", "优先级");
    if (panelKey === "project") return `📁 ${t("projectLabel", "项目")}`;
    if (panelKey === "due") return t("dueLabel", "截止日期");
    if (panelKey === "estimate") return t("estimateLabel", "预计耗时");
    if (panelKey === "tags") return t("tagsLabel", "标签");
    if (panelKey === "pomodoro") return `🍅 ${t("pomodoroBlockLabel", "番茄钟")}`;
    if (panelKey === "quantity") return `🎯 ${t("quantityLabel", "数量目标")}`;
    if (panelKey === "repeat") return data.kind === "habit" ? t("habitFreqLabel", "打卡频率") : t("repeatLabel", "重复");
    return panelKey;
});
const showActions = $derived(!["priority", "project"].includes(panelKey));
const kindText = $derived(data.kind);
const freqOptions = $derived(repeatFreqOptions(kindText, t));
const weekNames = $derived(weekdayNames(t));
const intervalVisible = $derived(["daily", "weekly", "monthly", "yearly"].includes(repeatFreq));
const skipHolidaysVisible = $derived(["daily", "weekly", "monthly"].includes(repeatFreq));
const monthlyLastDay = $derived(repeatFreq === "monthly" && Number(repeatDay) === 31);
const unitText = $derived(repeatFreq === "weekly" ? t("unitWeeks", "周") : repeatFreq === "monthly" ? t("unitMonths", "个月") : repeatFreq === "yearly" ? t("unitYears", "年") : t("unitDays", "天"));
const countPrefix = $derived(repeatFreq === "weeklyCount" ? t("countPerWeek", "每周") : t("countPerMonth", "每月"));

onMount(() => {
    const inputs = Array.from(rootEl?.querySelectorAll<HTMLInputElement>(".thb-inline-pop__body input") ?? []);
    const target = inputs.find((input) => input.type !== "date" && input.offsetParent !== null) ?? inputs[0];
    if (target) {
        target.focus();
        if (target.type === "text" && typeof target.setSelectionRange === "function") {
            target.setSelectionRange(target.value.length, target.value.length);
        }
    }
});

function toggleWeekday(day: number): void {
    if (weekdays.includes(day)) {
        weekdays = weekdays.filter((item) => item !== day);
    } else {
        weekdays = [...weekdays, day].sort((a, b) => a - b);
    }
}

function chooseFreq(next: string): void {
    repeatFreq = next;
    if (next === "weekly" && weekdays.length === 0) {
        weekdays = [weekdayISO(today)];
    }
    if (next === "weeklyCount" || next === "monthlyCount") {
        repeatCount = normalizeCountForFreq(next, repeatCount);
    }
}

function save(): void {
    if (panelKey === "due") {
        onSave({kind: "due", value: due});
    } else if (panelKey === "estimate") {
        onSave({kind: "estimate", value: estimate});
    } else if (panelKey === "tags") {
        onSave({kind: "tags", value: tags});
    } else if (panelKey === "pomodoro") {
        onSave({kind: "pomodoro", plan: pomoPlan, focus: pomoFocus});
    } else if (panelKey === "quantity") {
        onSave({kind: "quantity", target: qtyTarget, unit: qtyUnit, step: qtyStep});
    } else if (panelKey === "repeat") {
        onSave({
            kind: "repeat",
            freq: repeatFreq,
            interval: repeatInterval,
            day: repeatDay,
            month: repeatMonth,
            count: repeatCount,
            weekdays: [...weekdays],
            skipHolidays,
        });
    }
}

function handleKeydown(event: KeyboardEvent): void {
    if (event.key === "Enter" && (event.target as HTMLElement | null)?.tagName === "INPUT") {
        event.preventDefault();
        event.stopPropagation();
        save();
    }
}

const priorityValue = $derived(String(data.priority ?? 0));
</script>

<div
    bind:this={rootEl}
    class={`thb-inline-pop thb-inline-pop--${panelKey}`}
    data-inline-panel={panelKey}
    role="dialog"
    aria-label={titleText}
    tabindex="-1"
    onkeydown={handleKeydown}
>
    <div class="thb-inline-pop__head">
        <span class="thb-inline-pop__title">{titleText}</span>
        <button type="button" class="thb-inline-pop__close" title={t("cancel", "取消")} aria-label={t("cancel", "取消")} onclick={onClose}>×</button>
    </div>
    <div class="thb-inline-pop__body">
        {#if panelKey === "priority"}
            <div class="thb-priority-picker">
                {#each [0, 1, 2, 3] as value}
                    <button
                        type="button"
                        class={`thb-priority-option${value > 0 ? ` is-p${value}` : " is-none"}${priorityValue === String(value) ? " is-active" : ""}`}
                        aria-pressed={priorityValue === String(value) ? "true" : "false"}
                        onclick={() => onPriority(value)}
                    >
                        <span class="thb-priority-dot"></span>
                        <span class="thb-priority-option__label">{value === 0 ? t("priorityNone", "无优先级") : priorityText(value, t)}</span>
                        <span class="thb-priority-option__check" aria-hidden="true">✓</span>
                    </button>
                {/each}
            </div>
        {:else if panelKey === "project"}
            <div class="thb-project-picker">
                <button
                    type="button"
                    class={`thb-project-option${(data.projectId ?? "") === "" ? " is-active" : ""}`}
                    aria-pressed={(data.projectId ?? "") === "" ? "true" : "false"}
                    onclick={() => onProject("")}
                >
                    <span class="thb-project-dot is-none"></span>
                    <span class="thb-project-option__label">📥 {t("inboxProjectTitle", "收件箱")}</span>
                    <span class="thb-project-option__check" aria-hidden="true">✓</span>
                </button>
                {#each projectList as project (project.id)}
                    <button
                        type="button"
                        class={`thb-project-option${data.projectId === project.id ? " is-active" : ""}`}
                        aria-pressed={data.projectId === project.id ? "true" : "false"}
                        onclick={() => onProject(project.id)}
                    >
                        <span class={`thb-project-dot is-color-${project.color ?? "indigo"}`}></span>
                        <span class="thb-project-option__label">{project.title}</span>
                        <span class="thb-project-option__check" aria-hidden="true">✓</span>
                    </button>
                {/each}
                {#if projectList.length === 0}
                    <div class="thb-project-picker__empty">{t("projectPickerEmptyCustom", "还没有自定义项目，可在总览面板「项目」页新建")}</div>
                {/if}
            </div>
        {:else if panelKey === "due"}
            <div class="thb-inline-pop__row">
                <input type="date" class="thb-inline-input" bind:value={due} />
                {#if data.due}
                    <button type="button" class="thb-inline-btn thb-inline-btn--ghost" onclick={() => onClear("due")}>{t("clearDate", "清除")}</button>
                {/if}
            </div>
        {:else if panelKey === "estimate"}
            <div class="thb-inline-pop__row">
                <input type="number" class="thb-inline-input" min="0" max="1440" step="5" placeholder="0" value={estimate} oninput={(event) => (estimate = event.currentTarget.value)} />
                <span class="thb-inline-field__unit">{t("minutesUnit", "分钟")}</span>
                {#if data.estimate}
                    <button type="button" class="thb-inline-btn thb-inline-btn--ghost" onclick={() => onClear("estimate")}>{t("clearDate", "清除")}</button>
                {/if}
            </div>
        {:else if panelKey === "tags"}
            <input type="text" class="thb-inline-input" placeholder={t("tagsPlaceholder", "用逗号分隔：工作, 健康")} bind:value={tags} />
        {:else if panelKey === "pomodoro"}
            <div class="thb-inline-pop__grid">
                <label class="thb-inline-field">
                    <span class="thb-inline-field__label">🍅 {t("pomodoroPlanLabel", "预计番茄数")}</span>
                    <input type="number" class="thb-inline-input" min="1" max="999" step="1" placeholder={t("pomodoroPlanPlaceholder", "可选，如 3")} value={pomoPlan} oninput={(event) => (pomoPlan = event.currentTarget.value)} />
                </label>
                <label class="thb-inline-field">
                    <span class="thb-inline-field__label">⏱ {t("pomodoroFocusMinutesLabel", "单次专注")}</span>
                    <input type="number" class="thb-inline-input" min="1" max="180" step="1" placeholder={t("pomodoroFocusMinutesPlaceholder", "跟随全局")} value={pomoFocus} oninput={(event) => (pomoFocus = event.currentTarget.value)} />
                </label>
            </div>
        {:else if panelKey === "quantity"}
            <div class="thb-inline-pop__grid">
                <label class="thb-inline-field">
                    <span class="thb-inline-field__label">{t("qtyTarget", "目标")}</span>
                    <input type="number" class="thb-inline-input" min="0" step="any" placeholder={t("qtyTargetPlaceholder", "如 2000")} value={qtyTarget} oninput={(event) => (qtyTarget = event.currentTarget.value)} />
                </label>
                <label class="thb-inline-field">
                    <span class="thb-inline-field__label">{t("qtyUnitLabel", "单位")}</span>
                    <input type="text" class="thb-inline-input" maxlength="12" placeholder={t("qtyUnitPlaceholder", "ml / 页")} bind:value={qtyUnit} />
                </label>
                <label class="thb-inline-field">
                    <span class="thb-inline-field__label">{t("qtyStepLabel", "每次 +")}</span>
                    <input type="number" class="thb-inline-input" min="0" step="any" placeholder={t("qtyStepPlaceholder", "自动")} value={qtyStep} oninput={(event) => (qtyStep = event.currentTarget.value)} />
                </label>
                {#if data.quantity}
                    <button type="button" class="thb-inline-btn thb-inline-btn--ghost" onclick={() => onClear("quantity")}>{t("clearDate", "清除")}{t("quantityLabel", "数量目标")}</button>
                {/if}
            </div>
        {:else if panelKey === "repeat"}
            <div class="thb-inline-repeat">
                <CardSelect
                    value={repeatFreq}
                    options={freqOptions}
                    onChange={chooseFreq}
                    buttonClass="thb-inline-input thb-inline-input--select"
                    ariaLabel={t("repeatLabel", "重复")}
                />
                <div class="thb-inline-repeat__grid">
                    {#if intervalVisible}
                        <label class="thb-inline-field">
                            <span class="thb-inline-field__label">{t("intervalLabel", "间隔")}</span>
                            <span class="thb-inline-field__inline">
                                <input type="number" class="thb-inline-input" min="1" max="999" step="1" value={repeatInterval} oninput={(event) => (repeatInterval = event.currentTarget.value)} />
                                <span class="thb-inline-field__unit">{unitText}</span>
                            </span>
                        </label>
                    {/if}
                    {#if repeatFreq === "weekly"}
                        <div class="thb-inline-field thb-inline-field--weekdays">
                            <span class="thb-inline-field__label">{t("weekdayLabel", "星期")}</span>
                            <div class="thb-inline-repeat__weekdays">
                                {#each [1, 2, 3, 4, 5, 6, 7] as day}
                                    <button
                                        type="button"
                                        class={`thb-weekday thb-weekday--sm${weekdays.includes(day) ? " is-active" : ""}`}
                                        aria-pressed={weekdays.includes(day) ? "true" : "false"}
                                        onclick={() => toggleWeekday(day)}
                                    >{weekNames[day - 1] ?? day}</button>
                                {/each}
                            </div>
                        </div>
                    {/if}
                    {#if repeatFreq === "weeklyCount" || repeatFreq === "monthlyCount"}
                        <label class="thb-inline-field">
                            <span class="thb-inline-field__label">{t("countLabel", "次数")}</span>
                            <span class="thb-inline-field__inline">
                                <span class="thb-inline-field__unit">{countPrefix}</span>
                                <input type="number" class="thb-inline-input" min="1" max={repeatFreq === "weeklyCount" ? "7" : "31"} step="1" value={repeatCount} oninput={(event) => (repeatCount = event.currentTarget.value)} />
                                <span class="thb-inline-field__unit">{t("countUnit", "次")}</span>
                            </span>
                        </label>
                    {/if}
                    {#if repeatFreq === "monthly"}
                        <div class="thb-inline-field">
                            <span class="thb-inline-field__label">{t("monthDayLabel", "每月几号")}</span>
                            <label class="thb-check-line">
                                <input type="checkbox" checked={monthlyLastDay} onchange={(event) => (repeatDay = event.currentTarget.checked ? "31" : "1")} />
                                <span>{t("repeatMonthlyLast", "每月最后一天")}</span>
                            </label>
                            {#if !monthlyLastDay}
                                <input type="number" class="thb-inline-input" min="1" max="30" step="1" value={repeatDay} oninput={(event) => (repeatDay = event.currentTarget.value)} />
                            {/if}
                        </div>
                    {/if}
                    {#if repeatFreq === "yearly"}
                        <div class="thb-inline-field">
                            <span class="thb-inline-field__label">{t("yearlyDateLabel", "每年日期")}</span>
                            <span class="thb-inline-field__inline">
                                <input type="number" class="thb-inline-input" min="1" max="12" step="1" value={repeatMonth} oninput={(event) => (repeatMonth = event.currentTarget.value)} />
                                <span class="thb-inline-field__unit">{t("monthUnit", "月")}</span>
                                <input type="number" class="thb-inline-input" min="1" max="31" step="1" value={repeatDay} oninput={(event) => (repeatDay = event.currentTarget.value)} />
                                <span class="thb-inline-field__unit">{t("dayUnit", "日")}</span>
                            </span>
                        </div>
                    {/if}
                    {#if skipHolidaysVisible}
                        <label class="thb-inline-field thb-check-line">
                            <input type="checkbox" bind:checked={skipHolidays} />
                            <span>{t("skipHolidaysLabel", "跳过节假日")}</span>
                        </label>
                    {/if}
                </div>
            </div>
        {/if}
    </div>
    {#if showActions}
        <div class="thb-inline-pop__actions">
            <button type="button" class="thb-inline-btn thb-inline-btn--ghost" onclick={onClose}>{t("cancel", "取消")}</button>
            <button type="button" class="thb-inline-btn thb-inline-btn--primary" onclick={save}>{t("save", "保存")}</button>
        </div>
    {/if}
</div>

