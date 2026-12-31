<script lang="ts">
    import ProjectGroupHead from "./ProjectGroupHead.svelte";
    import type {TaskProjectGroup} from "../../core/taskViews";
    import type {DashboardRow} from "../dashboard";
    import type {TFunc} from "../labels";
    import {buildProjectGroupView} from "./viewModels";

    interface Props {
        group: TaskProjectGroup<DashboardRow>;
        t: TFunc;
    }

    let {group, t}: Props = $props();

    let bodyEl: HTMLDivElement;

    export function getBodyEl(): HTMLDivElement {
        return bodyEl;
    }

    const colorClass = $derived(group.project ? ` is-color-${group.project.color}` : " is-ungrouped");
</script>

<section class={`thb-pgroup${colorClass}`} data-group-key={group.key}>
    <ProjectGroupHead group={buildProjectGroupView(group as TaskProjectGroup<any>, t)} compact={false} />
    <div class="thb-pgroup__body" bind:this={bodyEl}></div>
</section>
