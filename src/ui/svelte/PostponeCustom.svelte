<script lang="ts">
import {untrack} from "svelte";
import type {PostponeCustomView} from "./modalModels";

interface Props {
    view: PostponeCustomView;
    onClose: () => void;
    onConfirm: (date: string) => boolean | Promise<boolean>;
}

let {view, onClose, onConfirm}: Props = $props();
let dateValue = $state(untrack(() => view.dateValue));
let submitting = $state(false);
let inputEl: HTMLInputElement;
let alive = $state(true);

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
    if (submitting) {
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
</script>

<div class="thb-modal thb-postpone-modal" role="presentation" onclick={onOverlayClick}>
    <div class="thb-modal__panel thb-postpone-modal__panel" role="dialog" aria-modal="true">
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
        <div class="thb-postpone-modal__body">
            <div class="thb-postpone-modal__hint">{view.hint}</div>
            <label class="thb-form-row">
                <span class="thb-form-row__label">{view.dateLabel}</span>
                <input
                    type="date"
                    class="b3-text-field thb-input thb-postpone-modal__date"
                    data-postpone-date="1"
                    bind:this={inputEl}
                    bind:value={dateValue}
                    onkeydown={onKeydown}
                />
            </label>
        </div>
        <div class="thb-modal__actions">
            <button class="thb-btn thb-btn--cancel" type="button" onclick={onClose}>{view.cancelLabel}</button>
            <button
                class="thb-btn thb-btn--primary"
                type="button"
                disabled={submitting}
                onclick={() => { void submit(); }}
            >{view.confirmLabel}</button>
        </div>
    </div>
</div>
