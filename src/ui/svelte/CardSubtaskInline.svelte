<script lang="ts">
import {onMount, untrack} from "svelte";
import {formatTagsInput} from "../../core/actions";
import {SUBTASK_NOTES_MAX, type ThSubtask} from "../../core/model";
import {fmt, minutesText, priorityText, type TFunc} from "../labels";
import CardSelect from "./CardSelect.svelte";
import {priorityOptions, type SubtaskInlinePayload} from "./cardModels";

interface Props {
    item: ThSubtask;
    parentFocusMinutes?: number;
    t: TFunc;
    onClose: () => void;
    onSave: (payload: SubtaskInlinePayload) => void;
    onRemove: () => void;
}

let {item, parentFocusMinutes, t, onClose, onSave, onRemove}: Props = $props();

let rootEl: HTMLDivElement | undefined = $state();
let due = $state(untrack(() => item.due ?? ""));
let priority = $state(untrack(() => String(item.priority ?? 0)));
let estimate = $state(untrack(() => (item.estimate ? String(item.estimate) : "")));
let pomodoroPlan = $state(untrack(() => (item.pomodoroPlan ? String(item.pomodoroPlan) : "")));
let pomodoroFocusMinutes = $state(untrack(() => (item.pomodoroFocusMinutes ? String(item.pomodoroFocusMinutes) : "")));
let tags = $state(untrack(() => formatTagsInput(item.tags)));
let notes = $state(untrack(() => item.notes ?? ""));
let confirming = $state(false);

const priorityChoices = $derived(priorityOptions(t, priorityText));
const showStat = $derived(Boolean(item.pomodoros || item.focusMinutes));
const statText = $derived.by(() => {
    const done = item.pomodoros ?? 0;
    const focused = item.focusMinutes
        ? minutesText(item.focusMinutes, t)
        : minutesText(done * (item.pomodoroFocusMinutes ?? parentFocusMinutes ?? 25), t);
    return `🍅 ${fmt(t("subtaskPomoStat", "已完成 {done} 个 · {m}"), {done, m: focused})}`;
});

onMount(() => {
    const input = rootEl?.querySelector<HTMLInputElement>("input");
    input?.focus();
});

function save(): void {
    onSave({
        due,
        priority,
        estimate,
        pomodoroPlan,
        pomodoroFocusMinutes,
        tags,
        notes,
    });
}

function handleKeydown(event: KeyboardEvent): void {
    if (event.key === "Enter" && (event.target as HTMLElement | null)?.tagName === "INPUT") {
        event.preventDefault();
        event.stopPropagation();
        save();
    }
}

function remove(): void {
    if (!confirming) {
        confirming = true;
        return;
    }
    onRemove();
}
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div bind:this={rootEl} class="thb-subtask-inline" data-subtask-panel-id={item.id} role="group" aria-label={t("subtaskSettingsTitle", "子任务设置")} onkeydown={handleKeydown}>
    <div class="thb-subtask-inline__head">
        <div class="thb-subtask-inline__head-main">
            <span class="thb-subtask-inline__title">⚙ {t("subtaskSettingsTitle", "子任务设置")}</span>
            {#if showStat}
                <span class="thb-subtask-inline__pomo-stat">{statText}</span>
            {/if}
        </div>
        <button type="button" class="thb-inline-pop__close" title={t("cancel", "取消")} aria-label={t("cancel", "取消")} onclick={onClose}>×</button>
    </div>
    <div class="thb-subtask-inline__grid">
        <label class="thb-subtask-inline__field">
            <span class="thb-subtask-inline__label">📅 {t("dueLabel", "截止日期")}</span>
            <input type="date" class="thb-inline-input" bind:value={due} />
        </label>
        <label class="thb-subtask-inline__field">
            <span class="thb-subtask-inline__label">{t("priorityLabel", "优先级")}</span>
            <CardSelect
                value={priority}
                options={priorityChoices}
                onChange={(next) => (priority = next)}
                buttonClass="thb-inline-input thb-inline-input--select"
                ariaLabel={t("priorityLabel", "优先级")}
            />
        </label>
        <label class="thb-subtask-inline__field">
            <span class="thb-subtask-inline__label">⏱ {t("estimateLabel", "预计耗时")}</span>
            <input type="number" class="thb-inline-input" min="0" max="1440" step="5" placeholder={t("minutesUnit", "分钟")} value={estimate} oninput={(event) => (estimate = event.currentTarget.value)} />
        </label>
        <label class="thb-subtask-inline__field">
            <span class="thb-subtask-inline__label">🍅 {t("pomodoroPlanLabel", "预计番茄数")}</span>
            <input type="number" class="thb-inline-input" min="1" max="999" step="1" placeholder={t("subtaskPomoPlanPlaceholder", "可选，如 2")} value={pomodoroPlan} oninput={(event) => (pomodoroPlan = event.currentTarget.value)} />
        </label>
        <label class="thb-subtask-inline__field">
            <span class="thb-subtask-inline__label">🍅 {t("pomodoroFocusMinutesLabel", "单次专注")}</span>
            <input type="number" class="thb-inline-input" min="1" max="180" step="1" placeholder={t("subtaskPomoFocusPlaceholder", "跟随任务 / 全局")} value={pomodoroFocusMinutes} oninput={(event) => (pomodoroFocusMinutes = event.currentTarget.value)} />
        </label>
        <label class="thb-subtask-inline__field">
            <span class="thb-subtask-inline__label"># {t("tagsLabel", "标签")}</span>
            <input type="text" class="thb-inline-input" placeholder={t("tagsPlaceholder", "用逗号分隔：工作, 健康")} bind:value={tags} />
        </label>
        <label class="thb-subtask-inline__field thb-subtask-inline__field--notes">
            <span class="thb-subtask-inline__label">📝 {t("subtaskNotesLabel", "备注")}</span>
            <input type="text" class="thb-inline-input" maxlength={SUBTASK_NOTES_MAX} placeholder={t("subtaskNotesPlaceholder", "可选备注")} bind:value={notes} />
        </label>
    </div>
    <div class="thb-subtask-inline__actions">
        <button type="button" class={`thb-inline-btn thb-inline-btn--danger${confirming ? " is-confirming" : ""}`} onclick={remove}>
            {confirming ? t("confirmRemove", "再点一次删除") : `🗑 ${t("remove", "删除")}`}
        </button>
        <div class="thb-subtask-inline__right">
            <button type="button" class="thb-inline-btn thb-inline-btn--ghost" onclick={onClose}>{t("cancel", "取消")}</button>
            <button type="button" class="thb-inline-btn thb-inline-btn--primary" onclick={save}>{t("save", "保存")}</button>
        </div>
    </div>
</div>


