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
    <div class="thb-projects__hero">
        <div class="thb-projects__hero-text">
            <div class="thb-projects__eyebrow">{view.heroEyebrow}</div>
            <h3 class="thb-projects__title">{view.heroTitle}</h3>
            <p class="thb-projects__sub">{view.heroSub}</p>
        </div>
        <button class="thb-project-btn thb-project-btn--primary thb-projects__new" type="button" data-action="project-new">{view.newLabel}</button>
    </div>

    {#if view.editor}
        <ProjectEditor view={view.editor} />
    {/if}

    <div class="thb-projects__grid">
        {#each view.cards as card (card.project.id)}
            <ProjectCard view={card} {onOpenDetail} />
        {/each}
    </div>

    {#if view.showEmpty}
        <div class="thb-projects__empty">
            <div class="thb-projects__empty-icon">{view.emptyIcon}</div>
            <h4 class="thb-projects__empty-title">{view.emptyTitle}</h4>
            <p class="thb-projects__empty-sub">{view.emptySub}</p>
            <button class="thb-project-btn thb-project-btn--primary" type="button" data-action="project-new">{view.newLabel}</button>
        </div>
    {/if}
</div>
