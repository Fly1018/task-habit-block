<script lang="ts">
    let wrapEl: HTMLDivElement;

    export function getEl(): HTMLDivElement {
        return wrapEl;
    }
</script>

<div class="thb-projects" bind:this={wrapEl}></div>
