<script lang="ts">
import ProjectCard from "./ProjectCard.svelte";
import ProjectEditor from "./ProjectEditor.svelte";
import type {ProjectsViewModel} from "./projectModels";

interface Props {
    view: ProjectsViewModel;
    onOpenDetail: (projectId: string) => void;
}

let {view, onOpenDetail}: Props = $props();
</script>

<div class="thb-projects">
    {#if view.editor}
        <ProjectEditor view={view.editor} />
    {/if}

    <div class="thb-projects__grid">
        {#each view.cards as card (card.project.id)}
            <ProjectCard view={card} {onOpenDetail} />
        {/each}
        <button class="thb-projects__add" type="button" data-action="project-new">
            <span class="thb-projects__add-plus" aria-hidden="true">＋</span>
            <span class="thb-projects__add-title">{view.newLabel}</span>
            <span class="thb-projects__add-hint">{view.addHint}</span>
        </button>
    </div>
</div>
