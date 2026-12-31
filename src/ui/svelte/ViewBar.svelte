<script lang="ts">
import {TASK_VIEW_MANAGE_ICON, type ViewBarView} from "./viewBarModels";

interface Props {
    view: ViewBarView;
}

let {view}: Props = $props();
</script>

<div class="thb-viewswitch" role="tablist" aria-label={view.switcherLabel}>
    {#each view.tabs as tab (tab.mode)}
        <button
            class={tab.className}
            type="button"
            data-action="view-mode"
            data-view={tab.mode}
            role="tab"
            aria-selected={tab.active ? "true" : "false"}
            title={tab.title}
        >
            <span class="thb-viewswitch__icon" aria-hidden="true">{@html tab.icon}</span>
            <span class="thb-viewswitch__label">{tab.label}</span>
        </button>
    {/each}
</div>

<div class="thb-taskprefs">
    <button
        class={view.prefs.toggleClass}
        type="button"
        data-action="view-settings-toggle"
        aria-expanded={view.prefs.panelVisible ? "true" : "false"}
        title={view.prefs.toggleTitle}
    >
        <span class="thb-vsetbtn__icon" aria-hidden="true">{@html view.prefs.groupIcon}</span>
        <span class="thb-vsetbtn__label">{view.prefs.toggleLabel}</span>
        <span class="thb-vsetbtn__summary">{view.prefs.summary}</span>
        <span class="thb-vsetbtn__chev">▾</span>
    </button>

    {#if view.prefs.panelVisible}
        <div class="thb-vsetpanel" role="group" aria-label={view.prefs.toggleLabel}>
            <div class="thb-taskprefs__seg" role="group" aria-label={view.prefs.groupLabel}>
                <span class="thb-taskprefs__lead" aria-hidden="true" title={view.prefs.groupLabel}>{@html view.prefs.groupIcon}</span>
                {#each view.prefs.groupOptions as option (option.mode)}
                    <button
                        class={option.className}
                        type="button"
                        data-action="task-group"
                        data-group-mode={option.mode}
                        aria-pressed={option.active ? "true" : "false"}
                        title={option.title}
                    >{option.label}</button>
                {/each}
            </div>

            <button
                class={view.prefs.sortButtonClass}
                type="button"
                data-action="task-sort-toggle"
                aria-expanded={view.prefs.sortExpanded ? "true" : "false"}
                aria-haspopup="menu"
                title={view.prefs.sortTitle}
            >
                <span class="thb-sortbtn__icon" aria-hidden="true">{@html view.prefs.sortIcon}</span>
                <span class="thb-sortbtn__label">{view.prefs.sortLabel}</span>
                {#if view.prefs.sortCount}
                    <span class="thb-sortbtn__count">{view.prefs.sortCount}</span>
                {/if}
            </button>

            <button
                class={view.prefs.dirClass}
                type="button"
                data-action="task-sort-dir"
                disabled={view.prefs.dirDisabled}
                title={view.prefs.dirTitle}
                aria-label={view.prefs.dirTitle}
            >{view.prefs.dirLabel}</button>

            <div class="thb-density" role="group" aria-label={view.prefs.densityLabel}>
                {#each view.prefs.densityOptions as option (option.key)}
                    <button
                        class={option.className}
                        type="button"
                        data-action="task-density"
                        data-density={option.key}
                        aria-pressed={option.active ? "true" : "false"}
                        title={option.title}
                    >{option.label}</button>
                {/each}
            </div>

            {#if view.prefs.showReset}
                <button
                    class="thb-taskprefs__reset"
                    type="button"
                    data-action="task-prefs-reset"
                    title={view.prefs.resetTitle}
                >{view.prefs.resetLabel}</button>
            {/if}
        </div>
    {/if}
</div>

<div class="thb-viewbar__meta">
    <span class="thb-viewbar__hint">
        <span class="thb-viewbar__dot"></span>
        {view.sharedHint}
    </span>
    <button
        class={`thb-viewmanage__trigger${view.manageOpen ? " is-open" : ""}`}
        type="button"
        data-action="view-manage-toggle"
        aria-expanded={view.manageOpen ? "true" : "false"}
        title={view.manageLabel}
    >
        <span class="thb-viewmanage__trigger-icon" aria-hidden="true">{@html TASK_VIEW_MANAGE_ICON}</span>
        <span class="thb-viewmanage__trigger-label">{view.manageLabel}</span>
    </button>
</div>

{#if view.manageOpen}
    <div class="thb-viewmanage">
        <div class="thb-viewmanage__head">
            <div class="thb-viewmanage__heading">
                <span class="thb-viewmanage__title">{view.manage.title}</span>
                <span class="thb-viewmanage__sub">{view.manage.sub}</span>
            </div>
            <button
                class="thb-viewmanage__reset"
                type="button"
                data-action="view-manage-reset"
                disabled={view.manage.resetDisabled}
            >{view.manage.resetLabel}</button>
        </div>
        <div class="thb-viewmanage__grid">
            {#each view.manage.items as item (item.mode)}
                <button
                    class={item.className}
                    type="button"
                    data-action="view-manage-toggle-mode"
                    data-view={item.mode}
                    role="switch"
                    aria-checked={item.on ? "true" : "false"}
                    disabled={item.disabled}
                    title={item.title}
                >
                    <span class="thb-viewmanage__icon" aria-hidden="true">{@html item.icon}</span>
                    <span class="thb-viewmanage__label">{item.label}</span>
                    <span class="thb-viewmanage__switch" aria-hidden="true"></span>
                </button>
            {/each}
        </div>
    </div>
{:else if view.sortOpen}
    <div class="thb-sortmenu" role="menu" aria-label={view.sort.title}>
        <div class="thb-sortmenu__head">
            <div class="thb-sortmenu__heading">
                <span class="thb-sortmenu__title">{view.sort.title}</span>
                <span class="thb-sortmenu__sub">{view.sort.sub}</span>
            </div>
            <button
                class="thb-sortmenu__close"
                type="button"
                data-action="task-sort-toggle"
                title={view.sort.closeTitle}
                aria-label={view.sort.closeTitle}
            >×</button>
        </div>

        {#if view.sort.chain.length > 0}
            <div class="thb-sortmenu__chain" role="group" aria-label={view.sort.chainLabel}>
                <span class="thb-sortmenu__chain-label">{view.sort.chainLabel}</span>
                <div class="thb-sortmenu__chain-list">
                    {#each view.sort.chain as item (item.key)}
                        <div class="thb-sortmenu__chain-item" data-sort-key={item.key}>
                            <span class="thb-sortmenu__chain-order">{item.order}</span>
                            <span class="thb-sortmenu__chain-name">{item.name}</span>
                            <button
                                class={item.dirClass}
                                type="button"
                                data-action="task-sort-criterion-dir"
                                data-sort-key={item.key}
                                title={item.dirTitle}
                                aria-label={item.dirTitle}
                            >{item.dirLabel}</button>
                            <button
                                class="thb-sortmenu__chain-btn thb-sortmenu__chain-move"
                                type="button"
                                data-action="task-sort-move"
                                data-sort-key={item.key}
                                data-delta="-1"
                                disabled={item.upDisabled}
                                title={item.upTitle}
                                aria-label={item.upTitle}
                            >↑</button>
                            <button
                                class="thb-sortmenu__chain-btn thb-sortmenu__chain-move"
                                type="button"
                                data-action="task-sort-move"
                                data-sort-key={item.key}
                                data-delta="1"
                                disabled={item.downDisabled}
                                title={item.downTitle}
                                aria-label={item.downTitle}
                            >↓</button>
                            <button
                                class="thb-sortmenu__chain-btn thb-sortmenu__chain-remove"
                                type="button"
                                data-action="task-sort-remove"
                                data-sort-key={item.key}
                                title={item.removeTitle}
                                aria-label={item.removeTitle}
                            >×</button>
                        </div>
                    {/each}
                </div>
            </div>
        {/if}

        <div class="thb-sortmenu__grid">
            {#each view.sort.options as option (option.key)}
                <button
                    class={option.className}
                    type="button"
                    data-action={option.action}
                    data-sort-key={option.key}
                    role={option.role}
                    aria-checked={option.active ? "true" : "false"}
                    title={option.title || undefined}
                >
                    <span class="thb-sortmenu__check">{option.check}</span>
                    <span class="thb-sortmenu__copy">
                        <span class="thb-sortmenu__name">{option.label}</span>
                        <span class="thb-sortmenu__hint">{option.hint}</span>
                    </span>
                </button>
            {/each}
        </div>
        <div class="thb-sortmenu__foot">{view.sort.foot}</div>
    </div>
{/if}
