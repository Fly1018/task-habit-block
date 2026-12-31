<script lang="ts">
import {untrack} from "svelte";
import type {ReportGroup, ReportMetric, ReportSource} from "../../core/report";
import type {InsightsViewModel, ReportDraftInput} from "./insightsModels";

interface Props {
    view: InsightsViewModel;
    onSave?: (input: ReportDraftInput) => void;
}

let {view, onSave}: Props = $props();
let builderOpen = $state(untrack(() => view.reportBuilderOpen));
let reportName = $state("");
let source = $state("task");
let rangeDays = $state("30");
let groupBy = $state("none");
let selectedMetrics = $state<ReportMetric[]>(untrack(() => [...view.defaultMetrics]));
let openMenu = $state<"" | "source" | "range" | "group">("");

const labelOf = (options: {value: string; label: string}[], value: string) =>
    options.find((item) => item.value === value)?.label ?? "";

function toggleMenu(which: "source" | "range" | "group"): void {
    openMenu = openMenu === which ? "" : which;
}

function pick(which: "source" | "range" | "group", value: string): void {
    if (which === "source") {
        source = value;
    } else if (which === "range") {
        rangeDays = value;
    } else {
        groupBy = value;
    }
    openMenu = "";
}

function toggleMetric(metric: ReportMetric): void {
    if (selectedMetrics.includes(metric)) {
        selectedMetrics = selectedMetrics.filter((item) => item !== metric);
    } else {
        selectedMetrics = [...selectedMetrics, metric];
    }
}

function submit(): void {
    onSave?.({
        name: reportName,
        source: source as ReportSource,
        rangeDays: Number(rangeDays),
        groupBy: groupBy as ReportGroup,
        metrics: [...selectedMetrics],
    });
}

function onWindowClick(event: MouseEvent): void {
    if (!(event.target as HTMLElement | null)?.closest(".thb-report-select")) {
        openMenu = "";
    }
}
</script>

<svelte:window onclick={onWindowClick} />

{#snippet bars(items: InsightsViewModel["workloadBars"])}
    <div class="thb-bars">
        {#each items as item}
            <div class={`thb-bars__col${item.className ? ` ${item.className}` : ""}`} title={item.title}>
                <span class="thb-bars__value">{item.display}</span>
                <div class="thb-bars__track">
                    <i class="thb-bars__bar" style={`height:${item.value > 0 ? Math.max(5, Math.round((item.value / Math.max(1, item.max)) * 100)) : 2}%`}></i>
                </div>
                <span class="thb-bars__label">{item.label}</span>
                {#if item.sub}
                    <span class="thb-bars__sub">{item.sub}</span>
                {/if}
            </div>
        {/each}
    </div>
{/snippet}

{#snippet selectField(which: "source" | "range" | "group", label: string, options: {value: string; label: string}[], current: string)}
    <div class="thb-form-row">
        <span class="thb-form-row__label">{label}</span>
        <div class={`thb-report-select thb-quickadd-pick${openMenu === which ? " is-open" : ""}`}>
            <button
                class="thb-report-select__btn"
                type="button"
                aria-haspopup="listbox"
                aria-expanded={openMenu === which ? "true" : "false"}
                data-report-field={which}
                data-value={current}
                onclick={() => toggleMenu(which)}
            >
                <span class="thb-report-select__label">{labelOf(options, current)}</span>
                <span class="thb-report-select__caret" aria-hidden="true">▾</span>
            </button>
            {#if openMenu === which}
                <div class="thb-report-select__menu" role="listbox">
                    {#each options as option (option.value)}
                        <button
                            class={`thb-report-select__item${option.value === current ? " is-active" : ""}`}
                            type="button"
                            role="option"
                            aria-selected={option.value === current ? "true" : "false"}
                            data-value={option.value}
                            onclick={() => pick(which, option.value)}
                        >{option.label}</button>
                    {/each}
                </div>
            {/if}
        </div>
    </div>
{/snippet}

<div class="thb-insights">
    <section class="thb-section thb-insight-card">
        <div class="thb-section__head">
            <div class="thb-section__title">{view.workloadTitle}</div>
        </div>
        <div class="thb-insight-kpis">
            {#each view.workloadBadges as b}
                <span class={`thb-badge ${b.cls}`}>{b.text}</span>
            {/each}
        </div>
        {@render bars(view.workloadBars)}
        {#if view.workloadWarn}
            <div class="thb-insight-note thb-insight-note--warn">{view.workloadWarn}</div>
        {/if}
    </section>

    <section class="thb-section thb-insight-card">
        <div class="thb-section__head">
            <div class="thb-section__title">{view.taskTitle}</div>
            <span class="thb-section__hint">{view.taskTotalHint}</span>
        </div>
        {@render bars(view.taskBars)}
    </section>

    <section class="thb-section thb-insight-card">
        <div class="thb-section__head">
            <div class="thb-section__title">
                {view.habitTitle}<span class="thb-section__count">{view.habitCount}</span>
            </div>
        </div>
        {#if view.habitCards.length === 0}
            <div class="thb-inline-empty">{view.habitEmpty}</div>
        {:else}
            <div class="thb-trend-grid">
                {#each view.habitCards as card (card.id)}
                    <div class="thb-trend-card">
                        <div class="thb-trend-card__head">
                            <div class="thb-trend-card__title">{card.title}</div>
                            <span class={`thb-badge ${card.currentCls}`}>{`🔥 ${card.current}`}</span>
                            <span class="thb-badge thb-badge--muted">{view.t("habitBestShort", "最佳 {n}").replace("{n}", String(card.best))}</span>
                        </div>
                        <div class="thb-trend-card__rates">
                            {#each card.rates as rate}
                                <div class="thb-trend-rate" title={rate.detail} style={`--rate:${rate.percent}`}>
                                    <strong>{rate.value}</strong>
                                    <span>{rate.label}</span>
                                </div>
                            {/each}
                        </div>
                        <div class="thb-spark">
                            {#each card.spark as bar}
                                <i class={`thb-spark__bar${bar.current ? " is-current" : ""}`} style={`height:${bar.height}`} title={bar.title}></i>
                            {/each}
                        </div>
                        <div class="thb-trend-card__foot">{card.foot}</div>
                    </div>
                {/each}
            </div>
        {/if}
    </section>

    <section class="thb-section thb-insight-card thb-report">
        <div class="thb-section__head">
            <div class="thb-section__title">{view.reportTitle}</div>
        </div>
        {#if view.reportChips.length > 0}
            <div class="thb-report-chips">
                {#each view.reportChips as chip (chip.id)}
                    <span class={`thb-report-chip${chip.active ? " is-active" : ""}`}>
                        <button
                            class="thb-report-chip__name"
                            type="button"
                            data-action="report-view"
                            data-id={chip.id}
                        >{chip.name}</button>
                        <button
                            class="thb-report-chip__del"
                            type="button"
                            data-action="report-delete"
                            data-id={chip.id}
                            title={view.t("remove", "删除")}
                        >×</button>
                    </span>
                {/each}
            </div>
        {/if}
        {#if view.reportTable}
            <div class="thb-report-result">
                <div class="thb-report-result__head">
                    <div class="thb-report-result__title">{view.reportTable.name}</div>
                    <button
                        class="thb-mini-btn"
                        type="button"
                        data-action="report-copy"
                        data-id={view.reportTable.id}
                    >{view.reportTable.copyLabel}</button>
                </div>
                {#if view.reportTable.empty}
                    <div class="thb-inline-empty">{view.reportTable.emptyText}</div>
                {:else}
                    <div class="thb-table-wrap">
                        <table class="thb-table">
                            <thead>
                                <tr>
                                    <th>{view.reportTable.groupCol}</th>
                                    {#each view.reportTable.headers as header}
                                        <th data-metric={header.metric}>{header.label}</th>
                                    {/each}
                                </tr>
                            </thead>
                            <tbody>
                                {#each view.reportTable.rows as row}
                                    <tr>
                                        <td>{row.label}</td>
                                        {#each row.cells as cell}
                                            <td>{cell}</td>
                                        {/each}
                                    </tr>
                                {/each}
                                {#if view.reportTable.total}
                                    <tr class="is-total">
                                        <td>{view.reportTable.total.label}</td>
                                        {#each view.reportTable.total.cells as cell}
                                            <td>{cell}</td>
                                        {/each}
                                    </tr>
                                {/if}
                            </tbody>
                        </table>
                    </div>
                {/if}
            </div>
        {:else}
            <div class="thb-inline-empty">{view.reportNone}</div>
        {/if}

        <div class={`thb-report-builder${builderOpen ? " is-open" : ""}`}>
            <button
                class="thb-report-builder__toggle"
                type="button"
                aria-expanded={builderOpen ? "true" : "false"}
                onclick={() => {
                    builderOpen = !builderOpen;
                    openMenu = "";
                }}
            >{view.builderTitle}</button>
            {#if builderOpen}
                <div class="thb-report-form">
                    <label class="thb-form-row">
                        <span class="thb-form-row__label">{view.labels.name}</span>
                        <input
                            type="text"
                            class="b3-text-field thb-input"
                            data-report-field="name"
                            placeholder={view.labels.namePlaceholder}
                            bind:value={reportName}
                        />
                    </label>
                    <div class="thb-form-grid">
                        {@render selectField("source", view.labels.source, view.sourceOptions, source)}
                        {@render selectField("range", view.labels.range, view.rangeOptions, rangeDays)}
                        {@render selectField("group", view.labels.group, view.groupOptions, groupBy)}
                    </div>
                    <div class="thb-report-metrics">
                        <div class="thb-form-row__label">{view.labels.metrics}</div>
                        <div class="thb-report-metrics__grid">
                            {#each view.metricOptions as option (option.metric)}
                                <label class="thb-checkchip">
                                    <input
                                        type="checkbox"
                                        data-report-metric={option.metric}
                                        checked={selectedMetrics.includes(option.metric)}
                                        onchange={() => toggleMetric(option.metric)}
                                    />
                                    <span>{option.label}</span>
                                </label>
                            {/each}
                        </div>
                    </div>
                    <div class="thb-form-hint">{view.labels.hint}</div>
                    <button class="thb-btn thb-btn--primary" type="button" onclick={submit}>{view.labels.save}</button>
                </div>
            {/if}
        </div>
    </section>
</div>
