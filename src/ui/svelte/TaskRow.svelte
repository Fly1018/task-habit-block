<script lang="ts">
import type {ThProject} from "../../core/projects";
import type {DependencyBadgeSummary} from "../../core/dependencies";
import type {TFunc} from "../labels";
import {ICON_TRASH} from "../icons";
import {buildTaskRowView, type RowLike} from "./rowModels";

interface Props {
    row: RowLike;
    today: string;
    selected: boolean;
    busy: boolean;
    project: ThProject | null;
    hideProject: boolean;
    t: TFunc;
    depInfo?: DependencyBadgeSummary;
}

let {row, today, selected, busy, project, hideProject, t, depInfo}: Props = $props();
const vm = $derived(buildTaskRowView(row, today, selected, busy, project, hideProject, t, depInfo));
</script>

<div class={vm.rootClass}>
    <input
        type="checkbox"
        class="thb-bulk-check"
        data-role="select-row"
        data-id={row.id}
        checked={vm.selected}
        title={t("selectRow", "选择")}
    />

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
        {#if vm.projectBadge || vm.dependencyBadge || vm.bodyBadges.length > 0}
            <div class="thb-dash__meta thb-dash__meta--body">
                {#if vm.projectBadge}
                    <button
                        class={vm.projectBadge.className}
                        type="button"
                        data-action="open-project"
                        data-project-id={project?.id}
                        title={vm.projectBadge.title}
                    >{vm.projectBadge.text}</button>
                {/if}
                {#if vm.dependencyBadge}
                    <button
                        class={vm.dependencyBadge.className}
                        type="button"
                        data-action="deps-edit"
                        data-id={row.id}
                        title={vm.dependencyBadge.title}
                    >{vm.dependencyBadge.text}</button>
                {/if}
                {#each vm.bodyBadges as item}
                    <span class={item.className} title={item.title || undefined}>{item.text}</span>
                {/each}
            </div>
        {/if}
    </div>

    {#if vm.metaBadges.length > 0}
        <div class="thb-dash__meta thb-dash__attrs">
            {#each vm.metaBadges as item}
                <span class={item.className} title={item.title || undefined}>{item.text}</span>
            {/each}
        </div>
    {/if}

    <div class="thb-dash__tools">
        {#if vm.showStatusMenu}
            <details class={vm.statusMenuClass} data-id={row.id}>
                <summary class="thb-statusmenu__btn" title={vm.statusSummaryTitle} aria-label={vm.statusSummaryTitle}>
                    {vm.statusLabel}<span class="thb-statusmenu__caret">▾</span>
                </summary>
                <div class="thb-statusmenu__menu">
                    {#each vm.statusItems as item}
                        <button
                            class={`thb-statusmenu__item${item.active ? " is-active" : ""}`}
                            type="button"
                            data-action="row-status-set"
                            data-id={row.id}
                            data-status={item.value}
                        >{item.label}</button>
                    {/each}
                </div>
            </details>
        {/if}

        {#if vm.pending}
            <button
                class="thb-quick-btn thb-focus-btn"
                type="button"
                data-action="pomodoro-focus"
                data-id={row.id}
                title={vm.focusTitle}
            >{vm.focusLabel}</button>

            <details class="thb-actionmenu thb-postponemenu">
                <summary
                    class="thb-actionmenu__btn"
                    title={t("postpone", "推迟")}
                    aria-label={t("postpone", "推迟")}
                >⏰ {t("postpone", "推迟")}<span class="thb-actionmenu__caret">▾</span></summary>
                <div class="thb-actionmenu__menu">
                    {#each vm.postponeItems as item}
                        <button
                            class="thb-actionmenu__item"
                            type="button"
                            data-action="row-postpone-set"
                            data-id={row.id}
                            data-postpone={item.value}
                        >{item.label}</button>
                    {/each}
                </div>
            </details>
        {/if}

        <button
            class="thb-quick-btn thb-quick-btn--danger thb-quick-btn--icon thb-delete-icon"
            type="button"
            data-action="delete-row-open"
            data-id={row.id}
            title={vm.deleteTitle}
            aria-label={vm.deleteTitle}
        >{@html ICON_TRASH}</button>
    </div>
</div>
