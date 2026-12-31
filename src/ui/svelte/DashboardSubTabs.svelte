<script lang="ts">
    import type { SubTabsProps } from "./types";

    let { tabs }: SubTabsProps = $props();
</script>

{#each tabs as tab (tab.key)}
    <button
        class="thb-dash__subtab{tab.active ? ' is-active' : ''}"
        type="button"
        data-tab={tab.key}
    >
        {tab.label}{#if tab.count !== undefined}<span class="thb-dash__subtab-count">{tab.count}</span>{/if}
    </button>
{/each}
