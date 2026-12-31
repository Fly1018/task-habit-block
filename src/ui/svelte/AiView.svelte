<script lang="ts">
import {untrack} from "svelte";
import type {AiViewModel} from "./aiModels";

interface Props {
    view: AiViewModel;
    onPeriodChange: (days: number) => void;
}

let {view, onPeriodChange}: Props = $props();
let periodOpen = $state(false);
let periodDays = $state(untrack(() => view.periodDays));
let wrapEl: HTMLElement;
let listEl: HTMLElement | undefined = $state();

const selectedPeriod = $derived(
    view.periodOptions.find((option) => option.days === periodDays)?.label ?? view.periodLabel,
);

const togglePeriod = (event: MouseEvent): void => {
    event.stopPropagation();
    periodOpen = !periodOpen;
};

const choosePeriod = (days: number): void => {
    periodDays = days;
    periodOpen = false;
    onPeriodChange(days);
};

const closeOutside = (event: MouseEvent): void => {
    if (!periodOpen) {
        return;
    }
    const target = event.target as Node | null;
    if (!target || !wrapEl?.contains(target)) {
        periodOpen = false;
    }
};

const onKeydown = (event: KeyboardEvent): void => {
    if (event.key === "Escape") {
        periodOpen = false;
    }
};

$effect(() => {
    if (periodOpen && listEl) {
        listEl.querySelector<HTMLButtonElement>(".is-active, button")?.focus();
    }
});
</script>

<svelte:document onclick={closeOutside} />
<svelte:window onkeydown={onKeydown} />

<div class="thb-ai" bind:this={wrapEl}>
    <section class="thb-section thb-ai-card">
        <div class="thb-section__head">
            <div class="thb-section__title">{view.title}</div>
        </div>
        <div class="thb-section__hint">{view.desc}</div>
        <div class="thb-ai__config">
            <label class="thb-form-row">
                <span class="thb-form-row__label">{view.urlLabel}</span>
                <input
                    type="text"
                    class="b3-text-field thb-input"
                    data-ai-field="url"
                    value={view.urlValue}
                    placeholder="https://api.openai.com/v1/chat/completions"
                />
            </label>
            <label class="thb-form-row">
                <span class="thb-form-row__label">{view.modelLabel}</span>
                <input
                    type="text"
                    class="b3-text-field thb-input"
                    data-ai-field="model"
                    value={view.modelValue}
                    placeholder="gpt-4o-mini"
                />
            </label>
            <label class="thb-form-row">
                <span class="thb-form-row__label">{view.keyLabel}</span>
                <input
                    type="password"
                    class="b3-text-field thb-input"
                    data-ai-field="key"
                    value={view.keyValue}
                    autocomplete="off"
                    placeholder={view.keyPlaceholder}
                />
            </label>
            <div class="thb-ai__config-actions">
                <button class="thb-btn thb-btn--soft" type="button" data-action="ai-save-config">{view.saveConfigLabel}</button>
                <span class="thb-form-hint">{view.keyHint}</span>
            </div>
        </div>
    </section>

    <section class="thb-section thb-ai-card">
        <div class="thb-ai__actions">
            <button class="thb-btn thb-btn--soft" type="button" data-action="ai-triage" disabled={view.busy}>{view.triageLabel}</button>
            <button class="thb-btn thb-btn--primary" type="button" data-action="ai-review" disabled={view.busy}>{view.reviewLabel}</button>
            <div class="thb-ai__period-wrap">
                <button
                    class="b3-select thb-select thb-ai__period"
                    type="button"
                    aria-haspopup="listbox"
                    aria-expanded={periodOpen ? "true" : "false"}
                    title={selectedPeriod}
                    onclick={togglePeriod}
                >
                    <span>{selectedPeriod}</span>
                    <span class="thb-ai__period-caret" aria-hidden="true">▾</span>
                </button>
                {#if periodOpen}
                    <div class="thb-ai__period-menu" role="listbox" aria-label={selectedPeriod} bind:this={listEl}>
                        {#each view.periodOptions as option (option.days)}
                            <button
                                class={option.className}
                                type="button"
                                role="option"
                                aria-selected={option.days === periodDays ? "true" : "false"}
                                onclick={(event) => { event.stopPropagation(); choosePeriod(option.days); }}
                            >{option.label}</button>
                        {/each}
                    </div>
                {/if}
            </div>
        </div>

        {#if view.busy}
            <div class="thb-ai__loading">
                <span class="thb-spinner"></span>{view.busyText}
            </div>
        {/if}
        {#if view.showError}
            <div class="thb-ai__error">{view.errorText}</div>
        {/if}
        {#if view.showTriage}
            <div class="thb-ai__triage">
                <div class="thb-ai__result-head">
                    <div class="thb-ai__result-title">
                        {view.triageTitle}
                        <span class={`thb-ai__source${view.triageSourceAi ? " is-ai" : ""}`}>{view.triageSourceLabel}</span>
                    </div>
                    <button class="thb-mini-btn" type="button" data-action="ai-apply-all">{view.applyAllLabel}</button>
                </div>
                {#each view.suggestions as item (item.index)}
                    <div class="thb-ai-suggestion">
                        <div class="thb-ai-suggestion__info">
                            <div class="thb-ai-suggestion__title">{item.title}</div>
                            <div class="thb-ai-suggestion__reason">{item.reason}</div>
                        </div>
                        <span class="thb-ai-suggestion__change">{item.change}</span>
                        {#if item.showApply}
                            <button
                                class="thb-mini-btn"
                                type="button"
                                data-action="ai-apply"
                                data-index={String(item.index)}
                            >{view.applyLabel}</button>
                        {/if}
                    </div>
                {/each}
            </div>
        {/if}
        {#if view.showReview}
            <div class="thb-ai__review">
                <div class="thb-ai__result-head">
                    <div class="thb-ai__result-title">
                        {view.reviewTitle}
                        <span class={`thb-ai__source${view.reviewSourceAi ? " is-ai" : ""}`}>{view.reviewSourceLabel}</span>
                    </div>
                    <button class="thb-mini-btn" type="button" data-action="ai-review-copy">{view.copyLabel}</button>
                </div>
                {@html view.reviewHtml}
            </div>
        {/if}
        {#if view.showEmpty}
            <div class="thb-inline-empty">{view.emptyText}</div>
        {/if}
    </section>
</div>
