<script lang="ts">
import type {TFunc} from "../labels";
import {buildHabitRowView, type RowLike} from "./rowModels";

interface Props {
    row: RowLike;
    today: string;
    busy: boolean;
    t: TFunc;
}

let {row, today, busy, t}: Props = $props();
const vm = $derived(buildHabitRowView(row, today, busy, t));
</script>

{#if vm}
    <div class={vm.rootClass}>
        <button
            class="thb-check thb-check--dash"
            type="button"
            data-action="toggle"
            data-id={row.id}
            role="checkbox"
            aria-checked={vm.checked ? "true" : "false"}
            title={vm.checkTitle}
            aria-label={vm.checkTitle}
            disabled={vm.checkDisabled || vm.busy}
        >
            <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                <path d="M3.2 8.6l3 3 6.6-7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
        </button>

        <div class="thb-dash__main" data-action="open" data-id={row.id} title={vm.mainHint}>
            <div class="thb-dash__name">{vm.mainTitle}</div>
            <div class="thb-dash__meta">
                {#each vm.metaBadges as item}
                    <span class={item.className} title={item.title || undefined}>{item.text}</span>
                {/each}
            </div>
            <div class="thb-dash__habit">
                <div class="thb-week thb-week--dash">
                    {#each vm.weekCells as cell}
                        <div class={cell.className} title={cell.title}>
                            <span class="thb-week__wd">{cell.weekday}</span>
                            <span class={cell.dotClass}></span>
                        </div>
                    {/each}
                </div>
                <div class="thb-heat" title={vm.heatTitle}>
                    {#each vm.heatColumns as column}
                        <div class="thb-heat__col">
                            {#each column as square}
                                <span class={square.className} title={square.title}></span>
                            {/each}
                        </div>
                    {/each}
                </div>
            </div>
        </div>

        <div class="thb-dash__tools">
            {#if !vm.tools.paused && vm.tools.quantity}
                <button class="thb-quick-btn thb-qty__btn" type="button" data-action="qty-dec" data-id={row.id} title={t("qtyDec", "减少一次进度")}>−</button>
                <button class="thb-quick-btn thb-qty__btn" type="button" data-action="qty-inc" data-id={row.id} title={t("qtyInc", "增加一次进度")}>＋</button>
            {/if}
            {#if !vm.tools.paused}
                <button
                    class={`thb-quick-btn${vm.tools.skippedToday ? " is-active" : ""}`}
                    type="button"
                    data-action="skip-today"
                    data-id={row.id}
                >{vm.tools.skipLabel}</button>
            {/if}
            <button
                class={`thb-quick-btn${vm.tools.paused ? " is-active" : ""}`}
                type="button"
                data-action="pause-toggle"
                data-id={row.id}
            >{vm.tools.pauseLabel}</button>
            <button
                class="thb-quick-btn"
                type="button"
                data-action="backfill-open"
                data-id={row.id}
            >🩹 {t("backfill", "补卡")}</button>
            <button
                class="thb-quick-btn thb-quick-btn--danger"
                type="button"
                data-action="delete-row-open"
                data-id={row.id}
                title={vm.tools.deleteTitle}
                aria-label={vm.tools.deleteTitle}
            >🗑 {t("delete", "删除")}</button>
        </div>

        <button
            class={vm.sourceClass}
            type="button"
            data-action="open"
            data-id={row.id}
            title={vm.sourceTitle}
        >{vm.sourceLabel}</button>
    </div>
{/if}
