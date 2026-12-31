<script lang="ts">
import type {ProjectGroupView} from "./viewModels";

interface Props {
    group: ProjectGroupView;
}

let {group}: Props = $props();
</script>

<div class={`thb-pgroup__head is-compact${group.project ? ` is-color-${group.project.color}` : " is-ungrouped"}`}>
    {#if group.project}
        <button
            class="thb-pgroup__main"
            type="button"
            data-action="open-project"
            data-project-id={group.project.id}
            title={group.parentTitle}
        >
            <span class="thb-pgroup__dot" aria-hidden="true"></span>
            <span class="thb-pgroup__name">{group.name}</span>
        </button>
    {:else}
        <div class="thb-pgroup__main">
            <span class="thb-pgroup__dot" aria-hidden="true"></span>
            <span class="thb-pgroup__name">{group.name}</span>
        </div>
    {/if}
    {#if group.project}
        <span class="thb-pgroup__pill">{group.pillText}</span>
    {/if}
    <span class="thb-pgroup__count">{group.countText}</span>
</div>
