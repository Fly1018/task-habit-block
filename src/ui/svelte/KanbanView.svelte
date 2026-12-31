<script lang="ts">
import {taskProject, type ThProject} from "../../core/projects";
import type {DependencyBadgeSummary} from "../../core/dependencies";
import type {TFunc} from "../labels";
import ProjectGroupHead from "./ProjectGroupHead.svelte";
import TaskCard from "./TaskCard.svelte";
import type {KanbanColumnView} from "./viewModels";

interface Props {
    columns: KanbanColumnView[];
    projects: ThProject[];
    today: string;
    busyIds: string[];
    t: TFunc;
    depBadges?: Record<string, DependencyBadgeSummary>;
}

let {columns, projects, today, busyIds, t, depBadges = {}}: Props = $props();
</script>

<section class="thb-kb">
    {#each columns as column (column.status)}
        <div class={column.colClass} data-status={column.status}>
            <div class="thb-kb__head">
                <span class={`thb-kb__dot thb-kb__dot--${column.status}`}></span>
                <span class="thb-kb__title">{column.label}</span>
                <span class="thb-kb__count">{column.rows.length}</span>
            </div>
            <div class="thb-kb__body">
                {#if column.empty}
                    <div class="thb-kb__empty">{column.emptyText}</div>
                {:else if column.groups}
                    {#each column.groups as group (group.key)}
                        <div
                            class={`thb-pgroup-mini${group.project ? ` is-color-${group.project.color}` : " is-ungrouped"}`}
                            data-group-key={group.key}
                        >
                            <ProjectGroupHead {group} />
                            <div class="thb-pgroup-mini__cards">
                                {#each group.rows as row (row.id)}
                                    <TaskCard
                                        {row}
                                        {today}
                                        busy={busyIds.includes(row.id)}
                                        project={taskProject(row.data, projects) ?? null}
                                        depInfo={depBadges[row.id]}
                                        draggable={true}
                                        {t}
                                    />
                                {/each}
                            </div>
                        </div>
                    {/each}
                {:else}
                    {#each column.rows as row (row.id)}
                        <TaskCard
                            {row}
                            {today}
                            busy={busyIds.includes(row.id)}
                            project={taskProject(row.data, projects) ?? null}
                                        depInfo={depBadges[row.id]}
                            draggable={true}
                            {t}
                        />
                    {/each}
                {/if}
            </div>
        </div>
    {/each}
</section>
