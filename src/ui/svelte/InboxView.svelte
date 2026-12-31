<script lang="ts">
import InboxRow from "./InboxRow.svelte";
import type {InboxViewModel} from "./inboxModels";

interface Props {
    view: InboxViewModel;
}

let {view}: Props = $props();
</script>

<div class="thb-inbox">
    <section class="thb-inbox__capture">
        <div class="thb-inbox__head">
            <div class="thb-inbox__eyebrow">{view.eyebrow}</div>
            <h3 class="thb-inbox__title">{view.title}</h3>
            <p class="thb-inbox__sub">{view.sub}</p>
        </div>
        <div class="thb-inbox__bar">
            <input
                type="text"
                class="b3-text-field thb-inbox__input"
                data-role="inbox-capture-input"
                placeholder={view.placeholder}
                aria-label={view.placeholder}
                maxlength="200"
                autocomplete="off"
                value={view.draft}
            />
            <label class="thb-checkchip thb-inbox__nodoc" title={view.noDocTitle}>
                <input type="checkbox" data-role="inbox-no-doc" checked={view.noDocChecked} />
                {view.noDocLabel}
            </label>
            <button class="thb-inbox__submit" type="button" data-action="inbox-add" disabled={view.submitDisabled}>{view.submitLabel}</button>
        </div>
        {#if view.selectedText}
            <div class="thb-inbox__selection">
                <div class="thb-inbox__selection-main">
                    <span class="thb-inbox__selection-label">{view.selectionLabel}</span>
                    <span class="thb-inbox__selection-text">{view.selectedText}</span>
                </div>
                <button class="thb-inbox__use" type="button" data-action="inbox-use-selection">{view.useSelectionLabel}</button>
            </div>
        {/if}
        <div class="thb-inbox__tip">{view.tip}</div>
    </section>

    {#if view.showEmpty}
        <div class="thb-inbox__empty">
            <div class="thb-inbox__empty-icon">{view.emptyIcon}</div>
            <div class="thb-inbox__empty-title">{view.emptyTitle}</div>
            <div class="thb-inbox__empty-sub">{view.emptySub}</div>
        </div>
    {:else}
        <div class="thb-inbox__list-head">
            <span class="thb-inbox__count">{view.countText}</span>
            <span class="thb-inbox__hint">{view.hint}</span>
        </div>
        <div class="thb-inbox__list">
            {#each view.rows as row (row.id)}
                <InboxRow view={row} />
            {/each}
        </div>
    {/if}
</div>
