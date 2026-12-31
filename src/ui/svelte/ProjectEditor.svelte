<script lang="ts">
import {tick, untrack} from "svelte";
import {newMilestoneId, type ProjectEditorMilestoneView, type ProjectEditorViewModel} from "./projectModels";

interface Props {
    view: ProjectEditorViewModel;
}

let {view}: Props = $props();

let titleValue = $state(untrack(() => view.nameValue));
let dueValue = $state(untrack(() => view.dueValue));
let statusValue = $state(untrack(() => view.statusValue));
let colorValue = $state(untrack(() => view.colorValue));
let descValue = $state(untrack(() => view.descValue));
let milestones = $state<ProjectEditorMilestoneView[]>(untrack(() => view.milestones.map((item) => ({...item}))));
let msListEl: HTMLElement;

const addMilestone = async (): Promise<void> => {
    milestones = [...milestones, {id: newMilestoneId(), title: "", due: "", done: false}];
    await tick();
    const inputs = msListEl?.querySelectorAll<HTMLInputElement>("[data-ms-title]");
    inputs?.[inputs.length - 1]?.focus();
};

const removeMilestone = (id: string): void => {
    milestones = milestones.filter((item) => item.id !== id);
};
</script>

<section class="thb-project-editor" data-project-editor="1">
    <div class="thb-project-editor__head">
        <div class="thb-project-editor__heading">
            <div class="thb-project-editor__eyebrow">{view.eyebrow}</div>
            <h3 class="thb-project-editor__title">{view.title}</h3>
        </div>
        <button
            class="thb-project-editor__close"
            type="button"
            data-action="project-cancel-edit"
            title={view.closeTitle}
            aria-label={view.closeTitle}
        >×</button>
    </div>

    <div class="thb-project-editor__grid">
        <label class="thb-project-field thb-project-field--wide">
            <span class="thb-project-field__label">{view.nameLabel}</span>
            <input
                type="text"
                class="b3-text-field thb-project-field__input"
                data-project-field="title"
                maxlength="80"
                placeholder={view.namePlaceholder}
                autocomplete="off"
                bind:value={titleValue}
            />
        </label>

        <label class="thb-project-field">
            <span class="thb-project-field__label">{view.dueLabel}</span>
            <input
                type="date"
                class="b3-text-field thb-project-field__input"
                data-project-field="due"
                bind:value={dueValue}
            />
        </label>

        <div class="thb-project-field">
            <span class="thb-project-field__label">{view.statusLabel}</span>
            <div class="thb-project-statuses" role="group" aria-label={view.statusLabel}>
                <input type="hidden" data-project-field="status" value={statusValue} />
                {#each view.statusOptions as option}
                    <button
                        class={`thb-project-statusopt is-status-${option.value}${statusValue === option.value ? " is-active" : ""}`}
                        type="button"
                        aria-pressed={statusValue === option.value ? "true" : "false"}
                        onclick={() => { statusValue = option.value; }}
                    >{option.label}</button>
                {/each}
            </div>
        </div>

        <div class="thb-project-field thb-project-field--wide">
            <span class="thb-project-field__label">{view.colorLabel}</span>
            <input type="hidden" data-project-field="color" value={colorValue} />
            <div class="thb-project-colors">
                {#each view.colors as color}
                    <button
                        class={`thb-project-swatch is-color-${color.value}${colorValue === color.value ? " is-active" : ""}`}
                        type="button"
                        aria-pressed={colorValue === color.value ? "true" : "false"}
                        title={color.label}
                        aria-label={color.label}
                        onclick={() => { colorValue = color.value; }}
                    ></button>
                {/each}
            </div>
        </div>

        <label class="thb-project-field thb-project-field--wide">
            <span class="thb-project-field__label">{view.descLabel}</span>
            <textarea
                class="b3-text-field thb-project-field__textarea"
                data-project-field="description"
                rows="2"
                maxlength="500"
                placeholder={view.descPlaceholder}
                bind:value={descValue}
            ></textarea>
        </label>
    </div>

    <div class="thb-project-editor__ms">
        <div class="thb-project-ms-head">
            <div class="thb-project-ms-head__title">
                <span class="thb-project-field__label">{view.milestonesLabel}</span>
                <span class="thb-project-ms-head__hint">{view.milestonesHint}</span>
            </div>
            <button class="thb-project-ms-add" type="button" onclick={addMilestone}>{view.milestoneAddLabel}</button>
        </div>
        <div class="thb-project-ms-list" data-project-ms-list="1" bind:this={msListEl}>
            {#each milestones as milestone (milestone.id)}
                <div class="thb-project-ms-row" data-project-ms-row="1" data-milestone-id={milestone.id}>
                    <input
                        type="checkbox"
                        class="thb-project-ms-row__check"
                        data-ms-done="1"
                        title={view.milestoneDoneTitle}
                        bind:checked={milestone.done}
                    />
                    <input
                        type="text"
                        class="b3-text-field thb-project-ms-row__title"
                        data-ms-title="1"
                        maxlength="80"
                        placeholder={view.milestonePlaceholder}
                        bind:value={milestone.title}
                    />
                    <input
                        type="date"
                        class="b3-text-field thb-project-ms-row__due"
                        data-ms-due="1"
                        title={view.milestoneDueTitle}
                        bind:value={milestone.due}
                    />
                    <button
                        class="thb-project-ms-row__remove"
                        type="button"
                        title={view.milestoneRemoveTitle}
                        aria-label={view.milestoneRemoveTitle}
                        onclick={() => removeMilestone(milestone.id)}
                    >×</button>
                </div>
            {/each}
        </div>
    </div>

    <div class="thb-project-editor__actions">
        <button class="thb-project-btn" type="button" data-action="project-cancel-edit">{view.cancelLabel}</button>
        <button class="thb-project-btn thb-project-btn--primary" type="button" data-action="project-save">{view.saveLabel}</button>
    </div>
</section>
