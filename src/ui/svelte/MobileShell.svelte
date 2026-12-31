<script lang="ts">
    interface Props {
        title: string;
        closeLabel: string;
        onClose: () => void;
        onNavClick: () => void;
    }

    let {title, closeLabel, onClose, onNavClick}: Props = $props();

    let rootEl: HTMLDivElement;
    let hostEl: HTMLDivElement;

    export function getRefs(): {root: HTMLDivElement; host: HTMLDivElement} {
        return {root: rootEl, host: hostEl};
    }

    function handleClick(event: MouseEvent): void {
        const target = event.target as HTMLElement | null;
        if (target?.closest(".thb-dash__tab, .thb-dash__subtab, .thb-dash__project")) {
            onNavClick();
        }
    }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
    bind:this={rootEl}
    class="thb-mobile-shell"
    data-role="mobile-dashboard"
    onclick={handleClick}
>
    <div class="thb-mobile-bar">
        <button
            type="button"
            class="thb-mobile-back"
            data-action="mobile-close"
            aria-label={closeLabel}
            onclick={onClose}
        >‹</button>
        <div class="thb-mobile-title">📋 {title}</div>
        <div class="thb-mobile-bar__spacer"></div>
    </div>
    <div class="thb-mobile-body">
        <div bind:this={hostEl} class="thb-dash-host thb-mobile-host"></div>
    </div>
</div>
