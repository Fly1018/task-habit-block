<script lang="ts">
import type {ThProject} from "../../core/projects";
import type {DependencyBadgeSummary} from "../../core/dependencies";
import {ICON_TRASH} from "../icons";
import type {TFunc} from "../labels";
import {buildTaskCardView, type RowLike} from "./rowModels";

interface Props {
    row: RowLike;
    today: string;
    busy: boolean;
    project: ThProject | null;
    draggable?: boolean;
    weekMode?: boolean;
    t: TFunc;
    depInfo?: DependencyBadgeSummary;
}

let {row, today, busy, project, draggable = false, weekMode = false, t, depInfo}: Props = $props();
const vm = $derived(buildTaskCardView(row, today, busy, project, draggable, weekMode, t, depInfo));
</script>

<article
    class={vm.rootClass}
    data-id={row.id}
    draggable={vm.draggable ? "true" : undefined}
>
    <div class="thb-tcard__top">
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
        <button
            class="thb-tcard__title"
            type="button"
            data-action="open"
            data-id={row.id}
            title={vm.mainHint}
        >{vm.mainTitle}</button>
    </div>

    {#if vm.projectBadge || vm.dependencyBadge || vm.badges.length > 0}
        <div class="thb-tcard__badges">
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
            {#each vm.badges as item}
                <span class={item.className} title={item.title || undefined}>{item.text}</span>
            {/each}
        </div>
    {/if}

    <div class="thb-tedit">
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
        {:else}
            <span class="thb-vctl thb-vctl--static">{vm.statusStaticText}</span>
        {/if}

        <details class={vm.priorityMenuClass} data-id={row.id}>
            <summary class="thb-statusmenu__btn" title={vm.prioritySummaryTitle} aria-label={vm.prioritySummaryTitle}>
                {vm.priorityLabel}<span class="thb-statusmenu__caret">▾</span>
            </summary>
            <div class="thb-statusmenu__menu">
                {#each vm.priorityItems as item}
                    <button
                        class={`thb-statusmenu__item${item.active ? " is-active" : ""}`}
                        type="button"
                        data-action="row-priority-set"
                        data-id={row.id}
                        data-priority={item.value}
                    >{item.label}</button>
                {/each}
            </div>
        </details>

        <input
            type="date"
            class={vm.dueClass}
            value={vm.dueValue}
            data-card-action="row-due"
            data-id={row.id}
            title={vm.dueHint}
            aria-label={vm.dueLabel}
            tabindex={weekMode ? -1 : undefined}
        />

        <input
            type="time"
            class={vm.remindClass}
            step="60"
            value={vm.remindValue}
            data-card-action="row-remind-time"
            data-id={row.id}
            title={vm.remindHint}
            aria-label={vm.remindLabel}
        />

        {#if vm.showFocus}
            <button
                class="thb-vfocus"
                type="button"
                data-action="pomodoro-focus"
                data-id={row.id}
                title={vm.focusTitle}
                aria-label={vm.focusTitle}
            >{vm.focusLabel}</button>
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
</article>
