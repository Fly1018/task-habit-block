<script lang="ts">
    import {untrack} from "svelte";
    import type {BackfillModalView} from "./modalModels";

    interface Props {
        view: BackfillModalView;
        onClose: () => void;
        onConfirm: (date: string) => boolean | Promise<boolean>;
    }

    let {view, onClose, onConfirm}: Props = $props();
    let dateValue = $state(untrack(() => view.dateValue));
    let submitting = $state(false);
    let inputEl: HTMLInputElement;
    let alive = $state(true);

    const inRange = $derived(Boolean(dateValue) && dateValue >= view.minDate && dateValue <= view.maxDate);

    $effect(() => {
        const timer = window.setTimeout(() => {
            if (alive) {
                inputEl?.focus();
            }
        }, 0);
        return () => {
            alive = false;
            window.clearTimeout(timer);
        };
    });

    const submit = async (): Promise<void> => {
        if (submitting || !inRange) {
            return;
        }
        submitting = true;
        try {
            const accepted = await onConfirm(dateValue);
            if (accepted === false) {
                submitting = false;
                inputEl?.focus();
            }
        } finally {
            if (!alive) {
                submitting = false;
            }
        }
    };

    const onKeydown = (event: KeyboardEvent): void => {
        if (event.key === "Enter") {
            event.preventDefault();
            void submit();
        } else if (event.key === "Escape") {
            event.preventDefault();
            onClose();
        }
    };

    const onOverlayClick = (event: MouseEvent): void => {
        if (event.target === event.currentTarget) {
            onClose();
        }
    };

    const chooseQuickDate = (date: string): void => {
        if (submitting) {
            return;
        }
        dateValue = date;
        inputEl?.focus();
    };
</script>

<div class="thb-modal thb-backfill-modal" role="presentation" onclick={onOverlayClick}>
    <div class="thb-modal__panel thb-backfill-modal__panel" role="dialog" aria-modal="true" aria-label={view.title}>
        <div class="thb-modal__head">
            <div class="thb-modal__title">{view.title}</div>
            <button
                class="thb-card__edit"
                type="button"
                title={view.closeTitle}
                aria-label={view.closeTitle}
                onclick={onClose}
            >×</button>
        </div>
        <div class="thb-backfill-modal__body">
            <div class="thb-backfill-modal__hint">{view.hint}</div>
            <div class="thb-backfill-modal__quick">
                <div class="thb-form-row__label">{view.quickLabel}</div>
                {#if view.quickDates.length === 0}
                    <div class="thb-backfill-modal__quick-empty">{view.quickEmpty}</div>
                {:else}
                    <div class="thb-backfill__quick">
                        {#each view.quickDates as item (item.date)}
                            <button
                                class={`thb-backfill__quick-item${dateValue === item.date ? " is-active" : ""}`}
                                type="button"
                                data-backfill-quick={item.date}
                                title={item.title}
                                aria-pressed={dateValue === item.date ? "true" : "false"}
                                onclick={() => chooseQuickDate(item.date)}
                            >
                                <span class="thb-backfill__quick-weekday">{item.weekday}</span>
                                <span class="thb-backfill__quick-date">{item.dateShort}</span>
                            </button>
                        {/each}
                    </div>
                {/if}
            </div>
            <label class="thb-form-row">
                <span class="thb-form-row__label">{view.dateLabel}</span>
                <input
                    type="date"
                    class="b3-text-field thb-input thb-backfill-modal__date"
                    data-backfill-date="1"
                    min={view.minDate}
                    max={view.maxDate}
                    bind:this={inputEl}
                    bind:value={dateValue}
                    onkeydown={onKeydown}
                />
            </label>
            {#if !inRange}
                <div class="thb-backfill-modal__error">{view.rangeError}</div>
            {/if}
        </div>
        <div class="thb-modal__actions">
            <button class="thb-btn thb-btn--cancel" type="button" onclick={onClose}>{view.cancelLabel}</button>
            <button
                class="thb-btn thb-btn--primary"
                type="button"
                disabled={submitting || !inRange}
                onclick={() => { void submit(); }}
            >{view.confirmLabel}</button>
        </div>
    </div>
</div>
