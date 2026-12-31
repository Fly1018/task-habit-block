<script lang="ts">
import type {ProjectCardView} from "./projectModels";

interface Props {
    view: ProjectCardView;
    onOpenDetail: (projectId: string) => void;
}

let {view, onOpenDetail}: Props = $props();

let cardElement: HTMLElement;

$effect(() => {
    const node = cardElement;
    if (!node) {
        return;
    }
    const handleCardClick = (event: MouseEvent): void => {
        const target = event.target as HTMLElement | null;
        if (!target || target.closest("button, input, select, textarea, a, [data-action]")) {
            return;
        }
        onOpenDetail(view.project.id);
    };
    node.addEventListener("click", handleCardClick);
    return () => node.removeEventListener("click", handleCardClick);
});
</script>

<article class={view.cardClass} data-project-card={view.project.id} bind:this={cardElement}>
    <div class="thb-project-card__head">
        <div
            class="thb-project-card__identity"
            data-action="project-open-detail"
            data-project-id={view.project.id}
            tabindex="0"
            role="button"
            title={view.identityTitle}
        >
            <div class="thb-project-card__icon">{view.icon}</div>
            <div class="thb-project-card__titlewrap">
                <div class="thb-project-card__titleline">
                    <h4 class="thb-project-card__title">{view.title}</h4>
                    {#if view.showDefaultPill}
                        <span class="thb-project-pill is-default" title={view.defaultPillTitle}>{view.defaultPillText}</span>
                    {/if}
                    {#if view.showParentTag}
                        <span class="thb-project-parent-pill" title={view.parentTagTitle}>{view.parentTagText}</span>
                    {/if}
                    <span class={view.statusPillClass}>{view.statusPillText}</span>
                </div>
                {#if view.description}
                    <p class="thb-project-card__desc">{view.description}</p>
                {/if}
            </div>
        </div>

        {#if view.showTools}
            <div class="thb-project-card__tools">
                <button class="thb-project-tool" type="button" data-action="project-status" data-project-id={view.project.id}>{view.statusActionLabel}</button>
                <button class="thb-project-tool" type="button" data-action="project-edit" data-project-id={view.project.id}>{view.editLabel}</button>
                <button
                    class="thb-project-tool thb-project-tool--danger"
                    type="button"
                    data-action="project-delete"
                    data-project-id={view.project.id}
                    title={view.deleteTitle}
                    aria-label={view.deleteTitle}
                >🗑</button>
            </div>
        {/if}
    </div>

    {#if view.showConfirm}
        <div class="thb-project-confirm">
            <span class="thb-project-confirm__text">{view.confirmText}</span>
            <button class="thb-project-btn thb-project-btn--danger" type="button" data-action="project-delete-confirm" data-project-id={view.project.id}>{view.confirmOkLabel}</button>
            <button class="thb-project-btn" type="button" data-action="project-delete-cancel" data-project-id={view.project.id}>{view.cancelLabel}</button>
        </div>
    {/if}

    <div class="thb-project-card__facts">
        {#each view.facts as fact}
            <span class={fact.className}>{fact.text}</span>
        {/each}
    </div>

    <div class="thb-project-progress">
        <div class="thb-project-progress__head">
            <span class="thb-project-progress__label">{view.progressLabel}</span>
            <strong class="thb-project-progress__percent">{view.percentText}</strong>
        </div>
        <div
            class="thb-project-progress__bar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={view.percent}
        >
            <div
                class="thb-project-progress__fill"
                style:width={`${Math.max(0, Math.min(100, view.percent))}%`}
            ></div>
        </div>
        <div class="thb-project-progress__meta">
            {#each view.progressMeta as item}
                <span class={item.className}>{item.text}</span>
            {/each}
        </div>
    </div>

    {#if view.milestones.length > 0}
        <div class="thb-project-card__milestones">
            {#each view.milestones as chip}
                <span class={chip.className} title={chip.title || undefined}>
                    {chip.text}
                    {#if chip.dueText}<em class="thb-project-ms-chip__due">{chip.dueText}</em>{/if}
                </span>
            {/each}
        </div>
    {/if}

    <div class="thb-project-tasks">
        <div class="thb-project-tasks__head">
            <span class="thb-project-tasks__title">{view.tasksTitle}</span>
            <span class="thb-project-tasks__count">{view.tasksCountText}</span>
            <span class="thb-project-tasks__hint">{view.tasksHint}</span>
            {#if view.showTasksToggle}
                <button
                    class="thb-project-tasks__toggle"
                    type="button"
                    data-action="project-tasks-toggle"
                    data-project-id={view.project.id}
                    aria-expanded={view.tasksExpanded ? "true" : "false"}
                    title={view.tasksToggleTitle}
                >{view.tasksToggleLabel}</button>
            {/if}
        </div>

        {#if view.tasksEmpty}
            <div class="thb-project-tasks__empty">{view.tasksEmptyText}</div>
        {:else if view.tasksExpanded}
            <div class="thb-project-tasklist">
                {#each view.tasks as task (task.row.id)}
                    <div class="thb-project-task">
                        <button
                            class="thb-check thb-check--dash"
                            type="button"
                            data-action="toggle"
                            data-id={task.row.id}
                            role="checkbox"
                            aria-checked="false"
                            title={task.checkTitle}
                            aria-label={task.checkTitle}
                            disabled={task.busy}
                        >
                            <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                                <path d="M3.2 8.6l3 3 6.6-7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
                            </svg>
                        </button>
                        <button
                            class="thb-project-task__title"
                            type="button"
                            data-action="open"
                            data-id={task.row.id}
                            title={task.titleHint}
                        >{task.title}</button>
                        {#if task.dueText}
                            <span class={task.dueClass}>{task.dueText}</span>
                        {/if}
                        {#if task.priorityBadge}
                            <span class={task.priorityBadge.className}>{task.priorityBadge.text}</span>
                        {/if}
                        <button
                            class="thb-project-task__icon"
                            type="button"
                            data-action="pomodoro-focus"
                            data-id={task.row.id}
                            title={task.focusTitle}
                        >🍅</button>
                        {#if task.showUnlink}
                            <button
                                class="thb-project-task__icon thb-project-task__icon--muted"
                                type="button"
                                data-action="project-unlink-task"
                                data-id={task.row.id}
                                title={task.unlinkTitle}
                            >×</button>
                        {/if}
                    </div>
                {/each}
            </div>
        {/if}
    </div>

    <div class="thb-project-quick">
        <input
            type="text"
            class="b3-text-field thb-project-quick__input"
            data-role="project-quick-input"
            data-project-id={view.project.id}
            maxlength="200"
            autocomplete="off"
            placeholder={view.quickPlaceholder}
            aria-label={view.quickPlaceholder}
        />
        <button
            class="thb-project-quick__btn"
            type="button"
            data-action="project-quick-add"
            data-project-id={view.project.id}
        >{view.addLabel}</button>
    </div>
</article>
