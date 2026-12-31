<script lang="ts">
import {taskProject, type ThProject} from "../../core/projects";
import type {TFunc} from "../labels";
import ProjectGroupHead from "./ProjectGroupHead.svelte";
import TaskCard from "./TaskCard.svelte";
import type {TimelineViewModel} from "./viewModels";

interface Props {
    model: TimelineViewModel;
    projects: ThProject[];
    today: string;
    busyIds: string[];
    t: TFunc;
}

let {model, projects, today, busyIds, t}: Props = $props();
</script>

<section class="thb-tl">
    {#each model.groups as group (group.key)}
        <div class={group.groupClass}>
            <div class="thb-tl__head">
                <span class={group.dotClass}></span>
                <span class="thb-tl__label">{group.label}</span>
                <span class="thb-tl__count">{group.countText}</span>
            </div>
            {#if group.groups}
                <div class="thb-tl__cards thb-tl__cards--grouped">
                    {#each group.groups as projectGroup (projectGroup.key)}
                        <div
                            class={`thb-tl__pgroup${projectGroup.project ? ` is-color-${projectGroup.project.color}` : " is-ungrouped"}`}
                            data-group-key={projectGroup.key}
                        >
                            <ProjectGroupHead group={projectGroup} />
                            <div class="thb-tl__pcards">
                                {#each projectGroup.rows as row (row.id)}
                                    <TaskCard
                                        {row}
                                        {today}
                                        busy={busyIds.includes(row.id)}
                                        project={taskProject(row.data, projects) ?? null}
                                        {t}
                                    />
                                {/each}
                            </div>
                        </div>
                    {/each}
                </div>
            {:else}
                <div class="thb-tl__cards">
                    {#each group.rows as row (row.id)}
                        <TaskCard
                            {row}
                            {today}
                            busy={busyIds.includes(row.id)}
                            project={taskProject(row.data, projects) ?? null}
                            {t}
                        />
                    {/each}
                </div>
            {/if}
        </div>
    {/each}
</section>
