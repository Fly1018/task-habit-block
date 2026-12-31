<script lang="ts">
import {untrack} from "svelte";
import {
    formatPomodoroClock,
    pomodoroProgress,
    pomodoroRemaining,
    type PomodoroState,
} from "../../core/pomodoro";
import type {TFunc} from "../labels";
import {POMO_RING_C, POMO_RING_R, type PomodoroStudioView} from "./pomodoroStudioModels";

interface Props {
    t: TFunc;
    view: PomodoroStudioView;
    instant: boolean;
    onSelectTask?: (value: string) => void;
}

let {t, view, instant, onSelectTask}: Props = $props();
let remainingText = $state(untrack(() => view.remainingText));
let progress = $state(untrack(() => view.progress));
let pickerOpen = $state(false);

export function tick(state: PomodoroState, now: number = Date.now()): void {
    remainingText = formatPomodoroClock(pomodoroRemaining(state, now));
    progress = pomodoroProgress(state, now);
}

const selectedLabel = $derived(
    view.pickerOptions.find((item) => item.value === view.selectedValue)?.label ?? view.pickerOptions[0]?.label ?? "",
);

function choose(value: string): void {
    pickerOpen = false;
    onSelectTask?.(value);
}

function closePicker(event: MouseEvent): void {
    if (!(event.target as HTMLElement | null)?.closest(".thb-pomo-target__pick")) {
        pickerOpen = false;
    }
}
</script>

<svelte:window onclick={closePicker} />

<div class={`thb-modal thb-focus-modal${instant ? " thb-focus-modal--instant" : ""}`} data-role="focus-modal">
    <div class="thb-focus__panel">
        <div class="thb-focus__head">
            <div class="thb-focus__titles">
                <div class="thb-focus__title">🍅 {t("focusModalTitle", "专注")}</div>
                <div class="thb-focus__sub">{t("focusModalSub", "关闭弹窗后计时继续，右下角迷你胶囊可随时暂停或重新打开")}</div>
            </div>
            <button
                class="thb-focus__close"
                type="button"
                data-action="focus-close"
                title={t("focusClose", "关闭专注弹窗")}
                aria-label={t("focusClose", "关闭专注弹窗")}
            >×</button>
        </div>
        <div class="thb-focus__body">
            <section class={view.rootClass}>
                <span class="thb-pomo-studio__glow"></span>
                <div class="thb-pomo-studio__main">
                    <div class="thb-pomo-studio__eyebrow">{view.eyebrow}</div>
                    <div class="thb-pomo-studio__phase">
                        <span class={`thb-pomo-live${view.running ? " is-on" : ""}`}></span>{view.phaseText}
                    </div>
                    <div class="thb-pomo-ring">
                        <svg viewBox="0 0 220 220" aria-hidden="true" class="thb-pomo-ring__svg">
                            <circle cx="110" cy="110" r={POMO_RING_R} class="thb-pomo-ring__track" />
                            <circle
                                cx="110"
                                cy="110"
                                r={POMO_RING_R}
                                class="thb-pomo-ring__value"
                                stroke-dasharray={String(POMO_RING_C)}
                                stroke-dashoffset={String(POMO_RING_C * progress)}
                                data-pomo-ring="1"
                            />
                        </svg>
                        <div class="thb-pomo-ring__center">
                            <div class="thb-pomo-ring__clock" data-pomo-clock="1">{remainingText}</div>
                            <div class="thb-pomo-ring__caption">{view.caption}</div>
                        </div>
                    </div>
                    <div class="thb-pomo-cycle">
                        <div class="thb-pomo-cycle__dots">
                            {#each view.dots as dot}
                                <span class={dot.cls}></span>
                            {/each}
                        </div>
                        <span class="thb-pomo-cycle__text">{view.cycleText}</span>
                    </div>
                    <div class="thb-pomo-controls">
                        <button
                            class="thb-pomo-btn thb-pomo-btn--primary"
                            type="button"
                            data-action={view.primaryAction}
                        >{view.primaryLabel}</button>
                        {#if view.primaryAction !== "pomo-start"}
                            <button class="thb-pomo-btn" type="button" data-action="pomo-skip">{view.skipLabel}</button>
                            <button class="thb-pomo-btn thb-pomo-btn--ghost" type="button" data-action="pomo-stop">{view.stopLabel}</button>
                        {/if}
                    </div>
                </div>
                <div class="thb-pomo-studio__side">
                    <div class="thb-pomo-target">
                        <div class="thb-pomo-target__label">{view.targetLabel}</div>
                        {#if view.showSelect}
                            <div class={`thb-pomo-target__pick thb-pick${pickerOpen ? " is-open" : ""}`} title={t("pomoChooseTask", "选择要专注的任务")}>
                                <button
                                    class="thb-pick__btn"
                                    type="button"
                                    aria-haspopup="listbox"
                                    aria-expanded={pickerOpen ? "true" : "false"}
                                    onclick={() => {
                                        pickerOpen = !pickerOpen;
                                    }}
                                >
                                    <span class="thb-pick__label">{selectedLabel}</span>
                                    <span class="thb-pick__caret" aria-hidden="true">▾</span>
                                </button>
                                {#if pickerOpen}
                                    <div class="thb-pick__menu" role="listbox">
                                        {#each view.pickerOptions as option (option.value)}
                                            <button
                                                class={`thb-pick__item${option.value === view.selectedValue ? " is-active" : ""}`}
                                                type="button"
                                                role="option"
                                                aria-selected={option.value === view.selectedValue ? "true" : "false"}
                                                data-pick-value={option.value}
                                                onclick={() => choose(option.value)}
                                            >{option.label}</button>
                                        {/each}
                                    </div>
                                {/if}
                            </div>
                        {/if}
                        <div class="thb-pomo-target__card">
                            <span class="thb-pomo-target__icon">{view.targetIcon}</span>
                            <div class="thb-pomo-target__copy">
                                {#if view.hasBoundTitle}
                                    <div class="thb-pomo-target__name">{view.boundTitle}</div>
                                    {#if view.metaBadges.length > 0}
                                        <div class="thb-pomo-target__meta">
                                            {#each view.metaBadges as b}
                                                <span class={`thb-badge ${b.cls}`}>{b.text}</span>
                                            {/each}
                                        </div>
                                    {/if}
                                {:else}
                                    <div class="thb-pomo-target__name">{view.freeTitle}</div>
                                    <div class="thb-pomo-target__meta">{view.freeHint}</div>
                                {/if}
                            </div>
                            {#if view.quick}
                                <button
                                    class="thb-pomo-target__quick"
                                    type="button"
                                    data-action="pomo-start-task"
                                    data-id={view.quick.id}
                                    data-subtask-id={view.quick.subtaskId}
                                >{view.quickLabel}</button>
                            {/if}
                        </div>
                    </div>
                    <div class="thb-pomo-sidegoal">
                        <div class="thb-pomo-sidegoal__top">
                            <span>{view.todayGoalLabel}</span>
                            <strong>{view.goalValueLabel}</strong>
                        </div>
                        <div class="thb-pomo-goalbar">
                            <i style={`width:${view.goalPercent}%`}></i>
                        </div>
                        <div class="thb-pomo-sidegoal__meta">{view.todayMeta}</div>
                    </div>
                    <div class="thb-pomo-tip">{view.tip}</div>
                </div>
            </section>
        </div>
    </div>
</div>
