<script lang="ts">
    import { onDestroy, untrack } from "svelte";
    import type { FiltersProps } from "./types";

    let {
        visible,
        showTaskFilters,
        status,
        weekPresetActive,
        due,
        customVisible,
        customFrom,
        customTo,
        query,
        savedVisible,
        savedFilters,
        saveOpen,
        t,
        callbacks,
    }: FiltersProps = $props();

    const statusOptions = $derived([
        ["open", t("filterOpen", "未完成")],
        ["all", t("filterAll", "全部")],
        ["done", t("filterDone", "已完成")],
        ["cancelled", t("filterCancelled", "已取消")],
    ] as const);

    const dueOptions = $derived([
        ["all", t("dueFilterAll", "全部日期")],
        ["today", t("dueFilterToday", "今天到期")],
        ["overdue", t("dueFilterOverdue", "已逾期")],
        ["week", t("dueFilterWeek", "本周")],
        ["custom", t("dueFilterCustom", "自定义日期")],
    ] as const);

    const dueLabel = () => dueOptions.find(([value]) => value === due)?.[1] ?? dueOptions[0][1];

    let pickerEl: HTMLDetailsElement | undefined = $state();
    const initialQuery = untrack(() => query);
    let queryDraft = $state(initialQuery);
    let lastExternalQuery = $state(initialQuery);
    let lastEmittedQuery = "";
    let searchTimer: number | null = null;
    let saveInput: HTMLInputElement | undefined = $state();
    let wasSaveOpen = false;

    $effect(() => {
        if (query !== lastExternalQuery) {
            lastExternalQuery = query;
            if (query !== lastEmittedQuery) {
                queryDraft = query;
            }
        }
    });

    $effect(() => {
        if (saveOpen && !wasSaveOpen) {
            wasSaveOpen = true;
            queueMicrotask(() => saveInput?.focus());
        } else if (!saveOpen) {
            wasSaveOpen = false;
        }
    });

    onDestroy(() => {
        if (searchTimer !== null) {
            window.clearTimeout(searchTimer);
        }
    });

    function scheduleSearch(value: string): void {
        queryDraft = value;
        if (searchTimer !== null) {
            window.clearTimeout(searchTimer);
        }
        searchTimer = window.setTimeout(() => {
            searchTimer = null;
            const next = queryDraft.trim().toLocaleLowerCase();
            lastEmittedQuery = next;
            callbacks.onSearch(next);
        }, 120);
    }

    function selectDue(value: string): void {
        if (pickerEl) {
            pickerEl.open = false;
        }
        callbacks.onDue(value as "all" | "today" | "overdue" | "week" | "custom");
    }

    function closePickerOutside(event: MouseEvent): void {
        if (pickerEl?.open && !pickerEl.contains(event.target as Node)) {
            pickerEl.open = false;
        }
    }
</script>

<svelte:document onclick={closePickerOutside} />

<div class="thb-dash__filters" hidden={!visible}>
    <div class="thb-dash__seg" hidden={!showTaskFilters}>
        {#each statusOptions as [value, label] (value)}
            <button
                class="thb-dash__seg-btn{status === value ? ' is-active' : ''}"
                type="button"
                data-role="status"
                data-status={value}
                onclick={() => callbacks.onStatus(value)}
            >
                {label}
            </button>
        {/each}
    </div>

    <button
        class="thb-weekpreset{weekPresetActive ? ' is-active' : ''}"
        type="button"
        data-action="week-preset"
        hidden={!showTaskFilters}
        aria-pressed={weekPresetActive ? "true" : "false"}
        title={t("weekPresetHint", "一键查看本周排期：未完成 · 本周（周一至周日）· 周视图 · 按天")}
    >
        <span class="thb-weekpreset__icon">🗓</span>
        <span class="thb-weekpreset__label">{t("weekPreset", "本周排期")}</span>
    </button>

    <details
        bind:this={pickerEl}
        class="thb-pick thb-dash__duepick"
        data-picker="due"
        data-role="due"
        hidden={!showTaskFilters}
    >
        <summary class="thb-pick__btn">
            <span class="thb-pick__label">{dueLabel()}</span>
            <span class="thb-pick__caret">▾</span>
        </summary>
        <div class="thb-pick__menu">
            {#each dueOptions as [value, label] (value)}
                <button class="thb-pick__item" type="button" data-pick-value={value} onclick={() => selectDue(value)}>
                    {label}
                </button>
            {/each}
        </div>
        <input type="hidden" data-qa-field="due" value={due} />
    </details>

    <div class="thb-daterange" hidden={!customVisible}>
        <input
            class="b3-text-field thb-daterange__input"
            type="date"
            data-role="custom-from"
            title={t("dueFilterCustomFrom", "开始日期")}
            aria-label={t("dueFilterCustomFrom", "开始日期")}
            value={customFrom}
            onchange={(event) => callbacks.onCustomFrom(event.currentTarget.value)}
        />
        <span class="thb-daterange__sep">–</span>
        <input
            class="b3-text-field thb-daterange__input"
            type="date"
            data-role="custom-to"
            title={t("dueFilterCustomTo", "结束日期")}
            aria-label={t("dueFilterCustomTo", "结束日期")}
            value={customTo}
            onchange={(event) => callbacks.onCustomTo(event.currentTarget.value)}
        />
    </div>

    <input
        class="b3-text-field thb-dash__search"
        type="text"
        data-role="search"
        placeholder={t("searchPlaceholder", "搜索标题或标签…")}
        value={queryDraft}
        oninput={(event) => scheduleSearch(event.currentTarget.value)}
    />

    <div class="thb-saved-filters" hidden={!savedVisible}>
        {#if savedFilters.length > 0}
            <div class="thb-saved__chips">
                {#each savedFilters as filter (filter.id)}
                    <span class="thb-saved-chip">
                        <button
                            class="thb-saved-chip__name"
                            type="button"
                            data-action="saved-apply"
                            data-id={filter.id}
                            title={filter.title}
                        >
                            🔖 {filter.name}
                        </button>
                        <button
                            class="thb-saved-chip__del"
                            type="button"
                            data-action="saved-delete"
                            data-id={filter.id}
                            title={t("remove", "删除")}
                        >
                            ×
                        </button>
                    </span>
                {/each}
            </div>
        {/if}
        {#if saveOpen}
            <div class="thb-saved-form">
                <input
                    bind:this={saveInput}
                    class="b3-text-field thb-input thb-saved-form__input"
                    type="text"
                    placeholder={t("savedFilterName", "给当前筛选起个名字…")}
                    maxlength={40}
                />
                <button class="thb-mini-btn is-active" type="button" data-action="filter-save-confirm">
                    {t("save", "保存")}
                </button>
                <button class="thb-mini-btn" type="button" data-action="filter-save-cancel">
                    {t("cancel", "取消")}
                </button>
            </div>
        {:else}
            <button class="thb-mini-btn thb-saved-add" type="button" data-action="filter-save-open">
                ＋ {t("savedFilterAdd", "保存当前筛选")}
            </button>
        {/if}
    </div>
</div>
