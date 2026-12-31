<script lang="ts">
    import type { SummaryProps } from "./types";

    let { cards }: SummaryProps = $props();
</script>

{#each cards as card (card.kind)}
    <button
        class="thb-stat thb-stat--{card.kind}{card.alert ? ' is-alert' : ''}"
        type="button"
        data-action="stat-jump"
        data-kind={card.kind}
        title={card.title}
        aria-label={`${card.label} ${card.value}`}
    >
        <div class="thb-stat__value">{card.value}</div>
        <div class="thb-stat__label">{card.label}</div>
        <span class="thb-stat__go">→</span>
    </button>
{/each}
