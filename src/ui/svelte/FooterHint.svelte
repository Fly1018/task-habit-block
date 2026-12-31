<script lang="ts">
    interface Props {
        text: string;
    }

    let { text }: Props = $props();
</script>

<footer class="thb-dash__hint" title={text}>
    <span class="thb-dash__hint-icon" aria-hidden="true">?</span>
    <span class="thb-dash__hint-text">{text}</span>
</footer>
