<script lang="ts">
import type {ConfirmDeleteView} from "./modalModels";

interface Props {
    view: ConfirmDeleteView;
    rootClass: string;
    cancelAction: string;
    confirmAction: string;
}

let {view, rootClass, cancelAction, confirmAction}: Props = $props();
let cancelEl: HTMLButtonElement;

$effect(() => {
    const timer = window.setTimeout(() => cancelEl?.focus(), 0);
    return () => window.clearTimeout(timer);
});
</script>

<div class={`thb-modal ${rootClass}`}>
    <div class={`thb-modal__panel ${view.panelClass}`} role="dialog" aria-modal="true">
        <div class="thb-modal__head">
            <div class="thb-modal__title">{view.title}</div>
            <button
                class="thb-card__edit"
                type="button"
                data-action={cancelAction}
                title={view.closeTitle}
                aria-label={view.closeTitle}
            >×</button>
        </div>
        <div class="thb-delete-confirm__body">
            <div class="thb-delete-confirm__text">{view.message}</div>
        </div>
        <div class="thb-modal__actions">
            <button class="thb-btn" type="button" data-action={cancelAction} bind:this={cancelEl}>{view.cancelLabel}</button>
            <button
                class="thb-btn thb-btn--danger"
                type="button"
                data-action={confirmAction}
                disabled={view.submitting}
            >{view.submitting ? view.submittingLabel : view.confirmLabel}</button>
        </div>
    </div>
</div>
