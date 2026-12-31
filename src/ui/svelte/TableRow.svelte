<script lang="ts">
import type {TaskTableRowView} from "./rowModels";

interface Props {
    view: TaskTableRowView;
}

let {view}: Props = $props();
</script>

<tr class={view.rootClass} data-id={view.row.id}>
    <td class="thb-ttable__cell thb-ttable__cell--check">
        <button
            class="thb-check thb-check--dash"
            type="button"
            data-action="toggle"
            data-id={view.row.id}
            role="checkbox"
            aria-checked={view.checked ? "true" : "false"}
            title={view.checkTitle}
            aria-label={view.checkTitle}
            disabled={view.checkDisabled || view.busy}
        >
            <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                <path d="M3.2 8.6l3 3 6.6-7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
        </button>
    </td>
    <td class="thb-ttable__cell thb-ttable__cell--task">
        <div class="thb-ttable__taskmain">
            <button
                class="thb-ttable__title"
                type="button"
                data-action="open"
                data-id={view.row.id}
                title={view.titleHint}
            >{view.title}</button>
            {#if view.dependencyBadge}
                <button
                    class={view.dependencyBadge.className}
                    type="button"
                    data-action="deps-edit"
                    data-id={view.row.id}
                    title={view.dependencyBadge.title}
                >{view.dependencyBadge.text}</button>
            {/if}
        </div>
    </td>
    <td class="thb-ttable__cell">
        {#if view.showStatusMenu}
            <details class={view.statusMenuClass} data-id={view.row.id}>
                <summary class="thb-statusmenu__btn" title={view.statusSummaryTitle} aria-label={view.statusSummaryTitle}>
                    {view.statusLabel}<span class="thb-statusmenu__caret">▾</span>
                </summary>
                <div class="thb-statusmenu__menu">
                    {#each view.statusItems as item}
                        <button
                            class={`thb-statusmenu__item${item.active ? " is-active" : ""}`}
                            type="button"
                            data-action="row-status-set"
                            data-id={view.row.id}
                            data-status={item.value}
                        >{item.label}</button>
                    {/each}
                </div>
            </details>
        {:else}
            <span class="thb-vctl thb-vctl--static">{view.statusStaticText}</span>
        {/if}
    </td>
    <td class="thb-ttable__cell">
        <details class={view.priorityMenuClass} data-id={view.row.id}>
            <summary class="thb-statusmenu__btn" title={view.prioritySummaryTitle} aria-label={view.prioritySummaryTitle}>
                {view.priorityLabel}<span class="thb-statusmenu__caret">▾</span>
            </summary>
            <div class="thb-statusmenu__menu">
                {#each view.priorityItems as item}
                    <button
                        class={`thb-statusmenu__item${item.active ? " is-active" : ""}`}
                        type="button"
                        data-action="row-priority-set"
                        data-id={view.row.id}
                        data-priority={item.value}
                    >{item.label}</button>
                {/each}
            </div>
        </details>
    </td>
    <td class="thb-ttable__cell">
        <input
            type="date"
            class={view.dueClass}
            value={view.dueValue}
            data-card-action="row-due"
            data-id={view.row.id}
            title={view.dueHint}
            aria-label={view.dueLabel}
        />
    </td>
    <td class="thb-ttable__cell">
        <input
            type="time"
            class={view.remindClass}
            step="60"
            value={view.remindValue}
            data-card-action="row-remind-time"
            data-id={view.row.id}
            title={view.remindHint}
            aria-label={view.remindLabel}
        />
    </td>
    <td class="thb-ttable__cell thb-ttable__cell--project">
        {#if view.projectBadge}
            <button
                class={view.projectBadge.className}
                type="button"
                data-action="open-project"
                data-project-id={view.projectBadge.projectId}
                title={view.projectBadge.title}
            >{view.projectBadge.text}</button>
        {:else}
            <span class="thb-ttable__muted">—</span>
        {/if}
    </td>
    <td class="thb-ttable__cell thb-ttable__cell--muted">{view.estimateText}</td>
    <td class="thb-ttable__cell thb-ttable__cell--tags">{view.tagsText}</td>
    <td class="thb-ttable__cell thb-ttable__cell--source">
        <button
            class={view.sourceClass}
            type="button"
            data-action="open"
            data-id={view.row.id}
            title={view.sourceTitle}
        >{view.sourceLabel}</button>
    </td>
</tr>
