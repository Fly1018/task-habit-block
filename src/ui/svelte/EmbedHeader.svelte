<script lang="ts">
import {untrack} from "svelte";
import type {TFunc} from "../labels";

export interface EmbedHeaderStatusItem {
    value: string;
    label: string;
}

interface Props {
    t: TFunc;
    iconSvg: string;
    status: string;
    statuses: EmbedHeaderStatusItem[];
    quickAddLabel: string;
    refreshLabel: string;
    onStatusChange: (status: string) => void;
    onRefresh: () => void;
}

let {t, iconSvg, status, statuses, quickAddLabel, refreshLabel, onStatusChange, onRefresh}: Props = $props();
let currentStatus = $state(untrack(() => status));
let currentIcon = $state(untrack(() => iconSvg));

export function update(nextStatus: string, nextIcon: string): void {
    currentStatus = nextStatus;
    currentIcon = nextIcon;
}
</script>

<header class="thb-embed__head">
    <div class="thb-embed__heading">
        <span class="thb-embed__icon" aria-hidden="true">{@html currentIcon}</span>
        <span class="thb-embed__title">{t("taskViewBlockTitle", "任务视图")}</span>
    </div>
    <div class="thb-dash__seg thb-embed__seg">
        {#each statuses as item (item.value)}
            <button
                class={`thb-dash__seg-btn${currentStatus === item.value ? " is-active" : ""}`}
                type="button"
                data-role="status"
                data-status={item.value}
                onclick={() => onStatusChange(item.value)}
            >{item.label}</button>
        {/each}
    </div>
    <div class="thb-embed__actions">
        <button
            class="thb-embed__iconbtn"
            type="button"
            data-role="refresh"
            title={refreshLabel}
            aria-label={refreshLabel}
            onclick={onRefresh}
        >
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.6v2.8h-2.8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" /></svg>
        </button>
        <button
            class="thb-dash__quick-add thb-embed__quick-add"
            type="button"
            data-action="quick-open"
            data-kind="task"
        >{quickAddLabel}</button>
    </div>
</header>
