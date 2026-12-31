<script lang="ts">
import type {ProjectDetailViewModel} from "./projectModels";

interface Props {
    view: ProjectDetailViewModel;
}

let {view}: Props = $props();
</script>

<div class="thb-project-detail">
    <div class="thb-project-detail__topbar">
        <button class="thb-project-btn thb-project-detail__back" type="button" data-action="project-detail-back">{view.backLabel}</button>
        {#if view.showEdit}
            <button class="thb-project-btn" type="button" data-action="project-edit" data-project-id={view.projectId}>{view.editLabel}</button>
        {/if}
    </div>

    <section class={`thb-project-detail__hero is-color-${view.color}`}>
        <div class="thb-project-detail__hero-main">
            <div class="thb-project-detail__titleline">
                <h3 class="thb-project-detail__title">{view.titleText}</h3>
                {#if view.showDefaultPill}
                    <span class="thb-project-pill is-default">{view.defaultPillText}</span>
                {/if}
                <span class={view.statusPillClass}>{view.statusPillText}</span>
            </div>
            {#if view.description}
                <p class="thb-project-detail__desc">{view.description}</p>
            {/if}
            <div class="thb-project-card__facts thb-project-detail__facts">
                {#each view.facts as fact}
                    <span class={fact.className}>{fact.text}</span>
                {/each}
            </div>
        </div>

        <div class="thb-project-detail__progress">
            <div class="thb-project-detail__percent">
                <strong>{view.percentText}</strong>
                <span>{view.progressLabel}</span>
            </div>
            <div class="thb-project-detail__bar" role="img" aria-label={view.barAriaLabel}>
                {#each view.barSegments as segment}
                    <span class={segment.className} style:flex={segment.flex}></span>
                {/each}
            </div>
            <div class="thb-project-detail__breakdown">
                {#each view.breakdown as item}
                    <span class={item.className}>
                        <i class="thb-project-detail__breakdown-dot"></i>
                        {item.text}
                    </span>
                {/each}
            </div>
        </div>
    </section>

    <div class="thb-project-detail__layout">
        <section class="thb-project-panel thb-project-heatcard">
            <div class="thb-project-panel__head">
                <h4 class="thb-project-panel__title">{view.heatTitle}</h4>
                <div class="thb-project-heat-meta">
                    <span class="thb-project-panel__hint">{view.heatRange}</span>
                    <div class="thb-project-heatmap__legend">
                        <span>{view.heatLess}</span>
                        <span class="thb-project-heatmap__cell is-level-0"></span>
                        <span class="thb-project-heatmap__cell is-level-1"></span>
                        <span class="thb-project-heatmap__cell is-level-2"></span>
                        <span class="thb-project-heatmap__cell is-level-3"></span>
                        <span class="thb-project-heatmap__cell is-level-4"></span>
                        <span>{view.heatMore}</span>
                    </div>
                </div>
            </div>
            <div class="thb-project-heatmap">
                <div class="thb-project-heatmap__months">
                    {#each view.heatMonths as label}
                        <span class="thb-project-heatmap__month">{label}</span>
                    {/each}
                </div>
                <div class="thb-project-heatmap__grid">
                    <div class="thb-project-heatmap__weekdays">
                        {#each view.heatWeekdays as label}
                            <span>{label}</span>
                        {/each}
                    </div>
                    <div class="thb-project-heatmap__weeks">
                        {#each view.heatWeeks as week}
                            <div class="thb-project-heatmap__week">
                                {#each week.cells as cell}
                                    <span class={cell.className} title={cell.title}></span>
                                {/each}
                            </div>
                        {/each}
                    </div>
                </div>
            </div>
        </section>

        <section class="thb-project-panel thb-project-timeline">
            <div class="thb-project-panel__head">
                <h4 class="thb-project-panel__title">{view.timelineTitle}</h4>
                <span class="thb-project-panel__hint">{view.timelineCountText}</span>
            </div>
            <div class="thb-timeline">
                {#if view.timelineDays.length === 0}
                    <div class="thb-timeline__empty">{view.timelineEmpty}</div>
                {:else}
                    {#each view.timelineDays as day}
                        <div class="thb-timeline__day">
                            <div class="thb-timeline__date">
                                <span class="thb-timeline__date-dot"></span>
                                <strong>{day.label}</strong>
                                <span class="thb-timeline__date-count">{day.countText}</span>
                            </div>
                            <div class="thb-timeline__events">
                                {#each day.events as event}
                                    <div class="thb-timeline__item">
                                        <span class={`thb-timeline__icon is-${event.tone}`}>{event.icon}</span>
                                        <div class="thb-timeline__content">
                                            <div class="thb-timeline__line">
                                                <span class="thb-timeline__verb">{event.verb}</span>
                                                <button
                                                    class="thb-timeline__task"
                                                    type="button"
                                                    data-action="open"
                                                    data-id={event.rowId}
                                                >{event.title}</button>
                                            </div>
                                            {#if event.detail}
                                                <div class="thb-timeline__detail">{event.detail}</div>
                                            {/if}
                                        </div>
                                    </div>
                                {/each}
                            </div>
                        </div>
                    {/each}
                    {#if view.showTimelineMore}
                        <div class="thb-timeline__more">{view.timelineMoreText}</div>
                    {/if}
                {/if}
            </div>
        </section>

        <aside class="thb-project-detail__side">
            {#if view.milestones.length > 0}
                <section class="thb-project-panel">
                    <div class="thb-project-panel__head">
                        <h4 class="thb-project-panel__title">{view.milestonesLabel}</h4>
                        <span class="thb-project-panel__hint">{view.milestoneHint}</span>
                    </div>
                    <div class="thb-project-detail__milestones">
                        {#each view.milestones as item}
                            <div class={item.className}>
                                <span class="thb-project-detail__milestone-mark">{item.mark}</span>
                                <span class="thb-project-detail__milestone-title">{item.title}</span>
                                {#if item.dueText}
                                    <span class="thb-project-detail__milestone-due">{item.dueText}</span>
                                {/if}
                            </div>
                        {/each}
                    </div>
                </section>
            {/if}

            <section class="thb-project-panel">
                <div class="thb-project-panel__head">
                    <h4 class="thb-project-panel__title">{view.openTasksTitle}</h4>
                    <span class="thb-project-panel__hint">{view.openTasks.length}</span>
                </div>
                {#if view.showOpenTasksEmpty}
                    <div class="thb-project-detail__side-empty">{view.openTasksEmptyText}</div>
                {:else}
                    <div class="thb-project-detail__tasks">
                        {#each view.openTasks as task (task.row.id)}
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
                                >{task.title}</button>
                                {#if task.dueText}
                                    <span class={task.dueClass}>{task.dueText}</span>
                                {/if}
                            </div>
                        {/each}
                    </div>
                {/if}
            </section>
        </aside>
    </div>
</div>
