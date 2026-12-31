<script lang="ts">
    import type {TFunc} from "../labels";
    import type {BulkProps, FiltersProps, SubTabsProps, SummaryProps, TabsProps} from "./types";
    import type {ViewBarView} from "./viewBarModels";
    import DashboardHeader from "./DashboardHeader.svelte";
    import DashboardSummary from "./DashboardSummary.svelte";
    import DashboardTabs from "./DashboardTabs.svelte";
    import DashboardSubTabs from "./DashboardSubTabs.svelte";
    import ViewBar from "./ViewBar.svelte";
    import DashboardFilters from "./DashboardFilters.svelte";
    import BulkBar from "./BulkBar.svelte";
    import FooterHint from "./FooterHint.svelte";

    interface Props {
        title: string;
        hintText: string;
        t: TFunc;
        onRefresh: () => void;
        summaryProps: SummaryProps;
        tabsProps: TabsProps;
        subTabsProps: SubTabsProps;
        viewBarProps: {view: ViewBarView};
        filtersProps: FiltersProps;
        bulkProps: BulkProps;
    }

    let {
        title,
        hintText,
        t,
        onRefresh,
        summaryProps,
        tabsProps,
        subTabsProps,
        viewBarProps,
        filtersProps,
        bulkProps,
    }: Props = $props();

    let summaryEl: HTMLElement;
    let tabsEl: HTMLElement;
    let subTabsEl: HTMLElement;
    let viewBarEl: HTMLElement;
    let listEl: HTMLElement;

    export function getRefs(): {
        summaryEl: HTMLElement;
        tabsEl: HTMLElement;
        subTabsEl: HTMLElement;
        viewBarEl: HTMLElement;
        listEl: HTMLElement;
    } {
        return {summaryEl, tabsEl, subTabsEl, viewBarEl, listEl};
    }
</script>

<DashboardHeader {title} {t} {onRefresh} />

<section class="thb-dash__summary" bind:this={summaryEl}>
    <DashboardSummary {...summaryProps} />
</section>

<nav class="thb-dash__tabs" bind:this={tabsEl}>
    <DashboardTabs {...tabsProps} />
</nav>

<div class="thb-taskbar">
    <nav class="thb-dash__subtabs" hidden bind:this={subTabsEl}>
        <DashboardSubTabs {...subTabsProps} />
    </nav>
    <div class="thb-viewbar" hidden bind:this={viewBarEl}>
        <ViewBar {...viewBarProps} />
    </div>
</div>

<DashboardFilters {...filtersProps} />
<BulkBar {...bulkProps} />

<div class="thb-dash__list" bind:this={listEl}></div>

<FooterHint text={hintText} />
