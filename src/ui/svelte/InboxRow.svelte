<script lang="ts">
import type {InboxRowView} from "./inboxModels";

interface Props {
    view: InboxRowView;
}

let {view}: Props = $props();
</script>

<div class="thb-inbox__row">
    <button
        class="thb-check thb-check--dash"
        type="button"
        data-action="toggle"
        data-id={view.id}
        role="checkbox"
        aria-checked={view.checked ? "true" : "false"}
        title={view.checkTitle}
        aria-label={view.checkTitle}
        disabled={view.busy}
    >
        <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
            <path d="M3.2 8.6l3 3 6.6-7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
    </button>

    <div class="thb-inbox__main" data-action="open" data-id={view.id} title={view.titleHint}>
        <div class="thb-inbox__name">{view.title}</div>
        <div class="thb-inbox__meta">📥 {view.metaText}</div>
    </div>

    <div class="thb-inbox__assign">
        <button
            class="thb-inbox__chip"
            type="button"
            data-action="inbox-due-today"
            data-id={view.id}
            title={view.dueTodayTitle}
        >{view.dueTodayLabel}</button>
        <button
            class="thb-inbox__chip"
            type="button"
            data-action="inbox-due-tomorrow"
            data-id={view.id}
            title={view.dueTomorrowTitle}
        >{view.dueTomorrowLabel}</button>
        <input
            type="date"
            class="b3-text-field thb-inbox__date"
            data-card-action="inbox-date"
            data-id={view.id}
            title={view.dateTitle}
            aria-label={view.dateTitle}
        />
        <input
            type="text"
            class="b3-text-field thb-inbox__tags"
            data-role="inbox-tags-input"
            data-card-action="inbox-tags"
            data-id={view.id}
            placeholder={view.tagsPlaceholder}
            title={view.tagsTitle}
            aria-label={view.tagsTitle}
            maxlength="120"
            autocomplete="off"
        />
    </div>
</div>
