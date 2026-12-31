<script lang="ts">
    let viewBarEl: HTMLDivElement;
    let listEl: HTMLDivElement;

    export function getRefs(): {viewBarEl: HTMLDivElement; listEl: HTMLDivElement} {
        return {viewBarEl, listEl};
    }
</script>

<div class="thb-viewbar thb-embed__viewbar" bind:this={viewBarEl}></div>
<div class="thb-dash__list thb-embed__body" bind:this={listEl}></div>
