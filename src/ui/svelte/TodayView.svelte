<script lang="ts">
import type {TodayBadge, TodayHabitItemView, TodayTaskItemView, TodayViewModel} from "./todayModels";

interface Props {
    view: TodayViewModel;
}

let {view}: Props = $props();
</script>

{#snippet badgeItem(b: TodayBadge)}
    {#if b.projectId}
        <button
            type="button"
            class={`thb-badge ${b.cls}`}
            title={b.title}
            data-action="open-project"
            data-project-id={b.projectId}
        >{b.text}</button>
    {:else}
        <span class={`thb-badge ${b.cls}`} title={b.title || undefined}>{b.text}</span>
    {/if}
{/snippet}

{#snippet taskItem(item: TodayTaskItemView, showRemove = false, focusIndex = 0, focusTotal = 0)}
    <div class={`thb-titem${item.extraClass ? ` ${item.extraClass}` : ""}${item.checked ? " is-done" : ""}${item.cancelled ? " is-cancelled" : ""}${item.overdue ? " is-overdue" : ""}`}>
        <button
            class="thb-check thb-check--dash"
            type="button"
            data-action="toggle"
            data-id={item.id}
            role="checkbox"
            aria-checked={item.checked ? "true" : "false"}
            title={item.checkTitle}
            aria-label={item.checkTitle}
            disabled={item.disabled}
        >
            <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M3.2 8.6l3 3 6.6-7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" /></svg>
        </button>
        <div class="thb-titem__main" data-action="open" data-id={item.id} title={item.sourceHint}>
            <div class="thb-titem__title">{item.title}</div>
            {#if item.badges.length > 0}
                <div class="thb-dash__meta">
                    {#each item.badges as b}
                        {@render badgeItem(b)}
                    {/each}
                </div>
            {/if}
        </div>
        {#if item.postpone || item.skip}
            <div class="thb-titem__actions">
                {#if item.postpone}
                    <button class="thb-mini-btn" type="button" data-action="row-postpone-day" data-id={item.id}>⏰ {view.t("postponeDay", "推迟 1 天")}</button>
                {/if}
                {#if item.skip}
                    <button class="thb-mini-btn" type="button" data-action="skip" data-id={item.id}>⏭ {view.t("skipOnce", "跳过本次")}</button>
                {/if}
            </div>
        {/if}
        {#if showRemove}
            <div class="thb-focus-controls">
                {#if focusTotal > 1}
                    <button
                        class="thb-icon-btn thb-focus-order"
                        type="button"
                        data-action="focus-move-up"
                        data-id={item.id}
                        disabled={focusIndex === 0}
                        title={view.t("focusMoveUp", "上移")}
                        aria-label={view.t("focusMoveUp", "上移")}
                    >↑</button>
                    <button
                        class="thb-icon-btn thb-focus-order"
                        type="button"
                        data-action="focus-move-down"
                        data-id={item.id}
                        disabled={focusIndex === focusTotal - 1}
                        title={view.t("focusMoveDown", "下移")}
                        aria-label={view.t("focusMoveDown", "下移")}
                    >↓</button>
                {/if}
                <button class="thb-icon-btn" type="button" data-action="focus-remove" data-id={item.id} title={view.t("focusRemove", "移出今日重点")} aria-label={view.t("focusRemove", "移出今日重点")}>×</button>
            </div>
        {/if}
    </div>
{/snippet}

{#snippet habitItem(item: TodayHabitItemView)}
    <div class={`thb-titem thb-titem--habit${item.checked ? " is-done" : ""}${item.paused ? " is-paused" : ""}`}>
        <button
            class="thb-check thb-check--dash"
            type="button"
            data-action="toggle"
            data-id={item.id}
            role="checkbox"
            aria-checked={item.checked ? "true" : "false"}
            title={item.checkTitle}
            aria-label={item.checkTitle}
            disabled={item.disabled}
        >
            <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M3.2 8.6l3 3 6.6-7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" /></svg>
        </button>
        <div class="thb-titem__main" data-action="open" data-id={item.id} title={item.sourceHint}>
            <div class="thb-titem__title">{item.title}</div>
            <div class="thb-dash__meta">
                {#each item.badges as b}
                    {@render badgeItem(b)}
                {/each}
            </div>
        </div>
        {#if item.quantity}
            <div class="thb-titem__actions thb-qty-mini">
                <button class="thb-qty__btn" type="button" data-action="qty-dec" data-id={item.id} title={view.t("qtyDecrease", "减少")}>−</button>
                <button class="thb-qty__btn" type="button" data-action="qty-inc" data-id={item.id} title={view.t("qtyIncrease", "增加")}>＋</button>
            </div>
        {/if}
    </div>
{/snippet}

<div class="thb-today">
    <div class="thb-today__hero">
        <div class="thb-today__hero-main">
            <div class="thb-today__hero-title">{view.heroTitle}</div>
            <div class="thb-today__hero-sub">{view.heroSub}</div>
        </div>
        <div class="thb-today__hero-stats">
            {#each view.heroBadges as b}
                {@render badgeItem(b)}
            {/each}
        </div>
        <div class="thb-progress thb-progress--hero"><i style={`width:${view.heroRate}%`}></i></div>
    </div>

    <section class="thb-focus-summary">
        <div class="thb-focus-summary__main">
            <div class="thb-focus-summary__title">{view.focusSummaryTitle}</div>
            <div class="thb-focus-summary__meta">
                {#each view.focusStats as stat}
                    <span class="thb-focus-summary__stat">{stat}</span>
                {/each}
                {#if view.focusLive}
                    <span class={`thb-focus-summary__live${view.focusLiveRunning ? " is-running" : ""}`}>{view.focusLive}</span>
                {/if}
            </div>
        </div>
        <button class="thb-focus-summary__btn" type="button" data-action="focus-open">{view.focusOpenLabel}</button>
    </section>

    <section class="thb-section thb-section--focus">
        <div class="thb-section__head">
            <div class="thb-section__title">
                {view.focusTitle}<span class="thb-section__count">{view.focusCount}</span>
            </div>
            <button class={`thb-soft-btn${view.focusBtnActive ? " is-active" : ""}`} type="button" data-action="focus-edit">{view.focusBtnLabel}</button>
        </div>
        <div class="thb-section__hint">{view.focusHint}</div>
        {#if !view.focusHasRows}
            <div class="thb-inline-empty">{view.focusEmpty}</div>
        {:else}
            <div class="thb-today__focus">
                {#each view.focusRows as item, index (item.id)}
                    {@render taskItem(item, view.focusManual, index, view.focusRows.length)}
                {/each}
            </div>
        {/if}
        {#if view.pickerOpen}
            <div class="thb-focus-picker">
                <div class="thb-focus-picker__head">
                    <span>{view.pickerHint}</span>
                    <button class="thb-mini-btn" type="button" data-action="focus-picker-close">{view.t("close", "关闭")}</button>
                </div>
                {#if view.pickerEmpty}
                    <div class="thb-inline-empty">{view.t("focusNoCandidates", "没有待办任务可选")}</div>
                {/if}
                {#each view.pickerRows as row (row.id)}
                    <div class={`thb-focus-picker__row${row.selected ? " is-selected" : ""}`}>
                        <span class="thb-focus-picker__title">{row.title}</span>
                        <span class="thb-focus-picker__meta">{row.meta}</span>
                        <button
                            class={`thb-mini-btn${row.selected ? " is-active" : ""}`}
                            type="button"
                            data-action={row.action}
                            data-id={row.id}
                            disabled={row.disabled}
                        >{row.selected ? `✓ ${view.t("focused", "已选")}` : `＋ ${view.t("focusAdd", "选为重点")}`}</button>
                    </div>
                {/each}
                {#if view.pickerAuto}
                    <button class="thb-mini-btn" type="button" data-action="focus-auto">{view.t("focusAuto", "恢复自动推荐")}</button>
                {/if}
            </div>
        {/if}
    </section>

    <section class="thb-section">
        <div class="thb-section__head">
            <div class="thb-section__title">
                {view.todayTitle}<span class="thb-section__count">{view.todayCount}</span>
            </div>
        </div>
        {#if view.todayRows.length === 0}
            <div class="thb-inline-empty">{view.todayEmpty}</div>
        {:else}
            <div class="thb-today__list">
                {#each view.todayRows as item (item.id)}
                    {@render taskItem(item)}
                {/each}
            </div>
        {/if}
    </section>

    {#if view.overdueCount > 0}
        <section class="thb-section thb-section--overdue">
            <div class="thb-section__head">
                <div class="thb-section__title">
                    {view.overdueTitle}<span class="thb-section__count">{view.overdueCount}</span>
                </div>
            </div>
            <div class="thb-today__list">
                {#each view.overdueRows as item (item.id)}
                    {@render taskItem(item)}
                {/each}
            </div>
        </section>
    {/if}

    <section class="thb-section">
        <div class="thb-section__head">
            <div class="thb-section__title">
                {view.habitTitle}<span class="thb-section__count">{view.habitCount}</span>
            </div>
            <button class="thb-soft-btn" type="button" data-action="quick-open" data-kind="habit">＋ {view.t("quickAddHabit", "新增习惯")}</button>
        </div>
        {#if view.habitRows.length === 0}
            <div class="thb-inline-empty">{view.habitEmpty}</div>
        {:else}
            <div class="thb-today__list thb-today__list--habits">
                {#each view.habitRows as item (item.id)}
                    {@render habitItem(item)}
                {/each}
            </div>
        {/if}
    </section>

    <section class="thb-section">
        <div class="thb-section__head">
            <div class="thb-section__title">
                {view.recentTitle}<span class="thb-section__count">{view.recentCount}</span>
                <span class="thb-section__hint">{view.recentRange}</span>
            </div>
        </div>
        {#if view.recentItems.length === 0}
            <div class="thb-inline-empty">{view.recentEmpty}</div>
        {:else}
            <div class="thb-recent">
                {#each view.recentItems as item (item.id + item.date)}
                    <button class="thb-recent__item" type="button" data-action="open" data-id={item.id} title={item.sourceHint}>
                        <span class="thb-recent__date">{item.date}</span>
                        <span class="thb-recent__icon">{item.icon}</span>
                        <span class="thb-recent__title">{item.title}</span>
                    </button>
                {/each}
            </div>
        {/if}
    </section>
</div>
