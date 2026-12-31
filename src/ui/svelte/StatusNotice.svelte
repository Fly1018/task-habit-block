<script lang="ts">
    interface Props {
        className: string;
        text: string;
    }

    let {className, text}: Props = $props();
</script>

<div class={className}>{text}</div>
