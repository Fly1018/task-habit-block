<script lang="ts">
import {taskProject, type ThProject} from "../../core/projects";
import type {DependencyBadgeSummary} from "../../core/dependencies";
import type {TFunc} from "../labels";
import ProjectGroupHead from "./ProjectGroupHead.svelte";
import TaskCard from "./TaskCard.svelte";
import type {CalendarViewModel} from "./viewModels";

interface Props {
    model: CalendarViewModel;
    projects: ThProject[];
    today: string;
    busyIds: string[];
    t: TFunc;
    depBadges?: Record<string, DependencyBadgeSummary>;
}

let {model, projects, today, busyIds, t, depBadges = {}}: Props = $props();
</script>

<section class="thb-cal">
    <div class="thb-cal__bar">
        <div class="thb-cal__heading">
            <span class="thb-cal__month">{model.monthLabel}</span>
            <span class="thb-cal__month-count">{model.monthCountText}</span>
        </div>
        <div class="thb-cal__nav">
            <button
                class="thb-soft-btn thb-cal__nav-btn"
                type="button"
                data-action="calendar-prev"
                title={model.prevTitle}
                aria-label={model.prevTitle}
            >‹</button>
            <button class="thb-soft-btn thb-cal__today-btn" type="button" data-action="calendar-today">{model.todayLabel}</button>
            <button
                class="thb-soft-btn thb-cal__nav-btn"
                type="button"
                data-action="calendar-next"
                title={model.nextTitle}
                aria-label={model.nextTitle}
            >›</button>
        </div>
        <button
            class="thb-soft-btn thb-cal__add-btn"
            type="button"
            data-action="quick-open"
            data-kind="task"
            data-date={model.selected}
            title={model.addAnyTitle}
        >{model.addTaskLabel}</button>
    </div>

    <div class="thb-cal__weekdays">
        {#each model.weekdays as item}
            <div class={item.className}>{item.label}</div>
        {/each}
    </div>

    <div class="thb-cal__grid">
        {#each model.days as day (day.day)}
            <div
                class={day.cellClass}
                data-action="calendar-day"
                data-date={day.day}
                title={day.day}
            >
                <div class="thb-cal__dayhead">
                    <span class="thb-cal__daynum">{day.dayNum}</span>
                    <button
                        class="thb-cal__add"
                        type="button"
                        data-action="quick-open"
                        data-kind="task"
                        data-date={day.day}
                        title={day.addTitle}
                        aria-label={day.addTitle}
                    >＋</button>
                </div>
                {#if day.chips.length > 0}
                    <div class="thb-cal__chips">
                        {#each day.chips as chip}
                            <span class={chip.className}>{chip.text}</span>
                        {/each}
                        {#if day.moreText}
                            <span class="thb-cal__more">{day.moreText}</span>
                        {/if}
                    </div>
                {/if}
            </div>
        {/each}
    </div>

    <div class={model.panelClassName}>
        <div class="thb-cal__panel-head">
            <div class="thb-cal__panel-title">
                <span class="thb-cal__panel-date">{model.selected}</span>
                <span class="thb-badge thb-badge--muted">{model.selectedCountText}</span>
            </div>
            <button
                class="thb-soft-btn thb-cal__panel-add"
                type="button"
                data-action="quick-open"
                data-kind="task"
                data-date={model.selected}
            >{model.panelAddLabel}</button>
        </div>

        {#if model.selectedEmpty}
            <div class="thb-cal__panel-grid">
                <div class="thb-cal__empty">{model.panelEmptyText}</div>
            </div>
        {:else if model.selectedGroups}
            {#each model.selectedGroups as group (group.key)}
                <ProjectGroupHead {group} />
                <div class="thb-cal__panel-grid">
                    {#each group.rows as row (row.id)}
                        <TaskCard
                            {row}
                            {today}
                            busy={busyIds.includes(row.id)}
                            project={taskProject(row.data, projects) ?? null}
                            depInfo={depBadges[row.id]}
                            {t}
                        />
                    {/each}
                </div>
            {/each}
        {:else}
            <div class="thb-cal__panel-grid">
                {#each model.selectedRows as row (row.id)}
                    <TaskCard
                        {row}
                        {today}
                        busy={busyIds.includes(row.id)}
                        project={taskProject(row.data, projects) ?? null}
                            depInfo={depBadges[row.id]}
                        {t}
                    />
                {/each}
            </div>
        {/if}
    </div>

    {#if model.undated}
        <div class={model.undated.className}>
            <div class="thb-cal__panel-head">
                <div class="thb-cal__panel-title">{t("calendarNoDate", "无日期任务")}</div>
                <span class="thb-badge thb-badge--muted">{model.undated.countText}</span>
            </div>
            {#if model.undated.groups}
                {#each model.undated.groups as group (group.key)}
                    <ProjectGroupHead {group} />
                    <div class="thb-cal__panel-grid">
                        {#each group.rows as row (row.id)}
                            <TaskCard
                                {row}
                                {today}
                                busy={busyIds.includes(row.id)}
                                project={taskProject(row.data, projects) ?? null}
                            depInfo={depBadges[row.id]}
                                {t}
                            />
                        {/each}
                    </div>
                {/each}
            {:else}
                <div class="thb-cal__panel-grid">
                    {#each model.undated.rows as row (row.id)}
                        <TaskCard
                            {row}
                            {today}
                            busy={busyIds.includes(row.id)}
                            project={taskProject(row.data, projects) ?? null}
                            depInfo={depBadges[row.id]}
                            {t}
                        />
                    {/each}
                </div>
            {/if}
        </div>
    {/if}
</section>
