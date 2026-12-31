<script lang="ts">
import {taskProject, type ThProject} from "../../core/projects";
import type {DependencyBadgeSummary} from "../../core/dependencies";
import type {TFunc} from "../labels";
import ProjectGroupHead from "./ProjectGroupHead.svelte";
import TaskCard from "./TaskCard.svelte";
import type {MatrixCellView} from "./viewModels";

interface Props {
    cells: MatrixCellView[];
    projects: ThProject[];
    today: string;
    busyIds: string[];
    t: TFunc;
    depBadges?: Record<string, DependencyBadgeSummary>;
}

let {cells, projects, today, busyIds, t, depBadges = {}}: Props = $props();
</script>

<section class="thb-mx">
    {#each cells as cell (cell.key)}
        <div class={cell.cellClass}>
            <div class="thb-mx__head">
                <div class="thb-mx__titles">
                    <span class="thb-mx__label">{cell.label}</span>
                    <span class="thb-mx__hint">{cell.hint}</span>
                </div>
                <span class="thb-mx__count">{cell.countText}</span>
            </div>
            <div class="thb-mx__body">
                {#if cell.empty}
                    <div class="thb-kb__empty">{t("kanbanColumnEmpty", "暂无任务")}</div>
                {:else if cell.groups}
                    {#each cell.groups as group (group.key)}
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
                                        {t}
                                    />
                                {/each}
                            </div>
                        </div>
                    {/each}
                {:else}
                    {#each cell.rows as row (row.id)}
                        <TaskCard
                            {row}
                            {today}
                            busy={busyIds.includes(row.id)}
                            project={taskProject(row.data, projects) ?? null}
                                        depInfo={depBadges[row.id]}
                            {t}
                        />
                    {/each}
                {/if}
            </div>
        </div>
    {/each}
</section>
