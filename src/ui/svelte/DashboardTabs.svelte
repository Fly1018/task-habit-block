<script lang="ts">
    import type { TabsProps } from "./types";

    let { tabs }: TabsProps = $props();
</script>

{#each tabs as tab (tab.key)}
    <button
        class="thb-dash__tab{tab.active ? ' is-active' : ''}"
        type="button"
        data-group={tab.key}
    >
        {tab.label}{#if tab.count !== undefined}<span class="thb-dash__tab-count">{tab.count}</span>{/if}
    </button>
{/each}
