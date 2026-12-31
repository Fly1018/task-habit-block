<script lang="ts">
import {taskProject, type ThProject} from "../../core/projects";
import type {DependencyBadgeSummary} from "../../core/dependencies";
import type {TFunc} from "../labels";
import TaskCard from "./TaskCard.svelte";
import type {WeekViewModel} from "./viewModels";

interface Props {
    model: WeekViewModel;
    projects: ThProject[];
    today: string;
    busyIds: string[];
    t: TFunc;
    depBadges?: Record<string, DependencyBadgeSummary>;
}

let {model, projects, today, busyIds, t, depBadges = {}}: Props = $props();
</script>

<section class="thb-wk">
    <div class="thb-wk__head">
        <div class="thb-wk__nav">
            <button
                class="thb-wk__navbtn"
                type="button"
                data-action="week-prev"
                title={model.weekPrevTitle}
                aria-label={model.weekPrevTitle}
            >‹</button>
            <span class="thb-wk__range" title={model.rangeTitle}>{model.rangeLabel}</span>
            <button
                class="thb-wk__navbtn"
                type="button"
                data-action="week-next"
                title={model.weekNextTitle}
                aria-label={model.weekNextTitle}
            >›</button>
            {#if model.weekOffset !== 0}
                <button class="thb-wk__back" type="button" data-action="week-today">{model.weekTodayLabel}</button>
            {/if}
        </div>
        <div class="thb-wk__summary">
            <span class="thb-wk__stat thb-wk__stat--pending">
                <span class="thb-wk__stat-dot"></span>
                <span class="thb-wk__stat-text">{model.totalPendingText}</span>
            </span>
            <span class="thb-wk__stat thb-wk__stat--minutes" title={model.estimateTitle}>{model.totalMinutesText}</span>
            <button
                class={model.habitsSwitchClass}
                type="button"
                data-action="week-habits-global"
                aria-pressed={model.showHabits ? "true" : "false"}
                title={model.habitsSwitchTitle}
            >
                <span class="thb-wk__switch-dot"></span>
                <span class="thb-wk__switch-label">{model.habitsSwitchLabel}</span>
            </button>
        </div>
    </div>

    <div class="thb-wk__grid">
        {#each model.days as day (day.day)}
            <div class={day.colClass} data-date={day.day}>
                <div class="thb-wk__colhead">
                    <div class="thb-wk__daytitle">
                        <span class="thb-wk__wd">{day.weekday}</span>
                        <span class="thb-wk__date">{day.dateShort}</span>
                        {#if day.showTodayBadge}
                            <span class="thb-wk__today">{t("weekTodayBadge", "今天")}</span>
                        {/if}
                    </div>
                    <button
                        class="thb-wk__add"
                        type="button"
                        data-action="week-add"
                        data-date={day.day}
                        title={day.addTitle}
                        aria-label={day.addTitle}
                    >+</button>
                </div>

                <div class="thb-wk__colmeta">
                    <span class="thb-wk__colcount">{day.countText}</span>
                    {#if day.minutesText}
                        <span class="thb-wk__colminutes">{day.minutesText}</span>
                    {/if}
                </div>

                <div class="thb-wk__body">
                    {#each day.pending as row (row.id)}
                        <TaskCard
                            {row}
                            {today}
                            busy={busyIds.includes(row.id)}
                            project={taskProject(row.data, projects) ?? null}
                            depInfo={depBadges[row.id]}
                            draggable={true}
                            weekMode={true}
                            {t}
                        />
                    {/each}

                    {#if day.showHabitsPill}
                        <button
                            class={day.pillClass}
                            type="button"
                            data-action="week-habits-toggle"
                            data-date={day.day}
                            aria-expanded={day.habitsVisible ? "true" : "false"}
                            title={model.habitsPillHint}
                        >
                            <span class="thb-wk__habits-icon">{model.habitsPillIcon}</span>
                            <span class="thb-wk__habits-label">{day.pillLabel}</span>
                            <span class="thb-wk__habits-chev">▾</span>
                        </button>
                        {#if day.habitsVisible}
                            <div class="thb-wk__habit-list">
                                {#each day.habits as item (item.row.id)}
                                    {#if day.isToday}
                                        <button
                                            class={item.className}
                                            type="button"
                                            data-action="toggle"
                                            data-id={item.row.id}
                                            title={item.title}
                                        >
                                            <span class="thb-wk__habit-dot"></span>
                                            <span class="thb-wk__habit-name">{item.name}</span>
                                        </button>
                                    {:else}
                                        <span class={item.className} title={item.title}>
                                            <span class="thb-wk__habit-dot"></span>
                                            <span class="thb-wk__habit-name">{item.name}</span>
                                        </span>
                                    {/if}
                                {/each}
                            </div>
                        {/if}
                    {/if}

                    {#if day.showDoneToggle}
                        <button
                            class={day.doneToggleClass}
                            type="button"
                            data-action="week-done-toggle"
                            data-date={day.day}
                            aria-expanded={day.doneExpanded ? "true" : "false"}
                            title={day.doneToggleTitle}
                        >
                            <span class="thb-wk__done-chev">▸</span>
                            <span class="thb-wk__done-label">{day.doneToggleLabel}</span>
                        </button>
                        {#if day.doneExpanded}
                            <div class="thb-wk__done-list">
                                {#each day.done as row (row.id)}
                                    <TaskCard
                                        {row}
                                        {today}
                                        busy={busyIds.includes(row.id)}
                                        project={taskProject(row.data, projects) ?? null}
                            depInfo={depBadges[row.id]}
                                        draggable={!row.data.repeat}
                                        weekMode={true}
                                        {t}
                                    />
                                {/each}
                            </div>
                        {/if}
                    {/if}

                    {#if day.empty}
                        <div class="thb-wk__empty">{model.dayEmptyText}</div>
                    {/if}
                </div>
            </div>
        {/each}
    </div>
</section>
