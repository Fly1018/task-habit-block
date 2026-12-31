<script lang="ts">
interface Option {
    value: string;
    label: string;
}

interface Props {
    value: string;
    options: Option[];
    onChange: (value: string) => void;
    buttonClass?: string;
    buttonTitle?: string;
    ariaLabel?: string;
    menuClass?: string;
    disabled?: boolean;
    placeholderLabel?: string;
}

let {
    value,
    options,
    onChange,
    buttonClass = "",
    buttonTitle = "",
    ariaLabel = "",
    menuClass = "",
    disabled = false,
    placeholderLabel = "",
}: Props = $props();

let open = $state(false);
let rootEl: HTMLDivElement | undefined = $state();

const currentLabel = $derived(
    options.find((item) => item.value === value)?.label ?? placeholderLabel,
);

function toggle(): void {
    if (!disabled) {
        open = !open;
    }
}

function pick(next: string): void {
    open = false;
    if (next !== value) {
        onChange(next);
    }
}

function closeOnOutside(event: MouseEvent): void {
    const target = event.target as Node | null;
    if (!rootEl || !target || !rootEl.contains(target)) {
        open = false;
    }
}
</script>

<svelte:window onclick={closeOnOutside} />

<div bind:this={rootEl} class={`thb-cselect${open ? " is-open" : ""}${disabled ? " is-disabled" : ""}`}>
    <button
        type="button"
        class={buttonClass}
        title={buttonTitle || ariaLabel}
        aria-label={ariaLabel || buttonTitle}
        aria-haspopup="listbox"
        aria-expanded={open ? "true" : "false"}
        disabled={disabled}
        onclick={toggle}
    >{currentLabel}<span class="thb-cselect__caret" aria-hidden="true">▾</span></button>
    {#if open}
        <div class={`thb-cselect__menu${menuClass ? ` ${menuClass}` : ""}`} role="listbox">
            {#each options as option (option.value)}
                <button
                    type="button"
                    role="option"
                    class={`thb-cselect__item${option.value === value ? " is-active" : ""}`}
                    aria-selected={option.value === value ? "true" : "false"}
                    onclick={() => pick(option.value)}
                >{option.label}</button>
            {/each}
        </div>
    {/if}
</div>
