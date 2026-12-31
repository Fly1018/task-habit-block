<script lang="ts">
    interface Props {
        text: string;
    }

    let {text}: Props = $props();

    let areaEl: HTMLTextAreaElement;

    export function getTextarea(): HTMLTextAreaElement {
        return areaEl;
    }
</script>

<textarea
    bind:this={areaEl}
    class="thb-clipboard-fallback"
    value={text}
    tabindex="-1"
    aria-hidden="true"
    readonly
></textarea>
