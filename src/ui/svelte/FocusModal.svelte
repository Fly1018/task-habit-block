<script lang="ts">
import type {TFunc} from "../labels";

interface Props {
    t: TFunc;
    studio: HTMLElement;
    instant: boolean;
}

let {t, studio, instant}: Props = $props();
let bodyEl: HTMLElement;

$effect(() => {
    if (bodyEl && studio) {
        bodyEl.append(studio);
    }
});
</script>

<div class={`thb-modal thb-focus-modal${instant ? " thb-focus-modal--instant" : ""}`} data-role="focus-modal">
    <div class="thb-focus__panel">
        <div class="thb-focus__head">
            <div class="thb-focus__titles">
                <div class="thb-focus__title">🍅 {t("focusModalTitle", "专注")}</div>
                <div class="thb-focus__sub">{t("focusModalSub", "关闭弹窗后计时继续，右下角迷你胶囊可随时暂停或重新打开")}</div>
            </div>
            <button
                class="thb-focus__close"
                type="button"
                data-action="focus-close"
                title={t("focusClose", "关闭专注弹窗")}
                aria-label={t("focusClose", "关闭专注弹窗")}
            >×</button>
        </div>
        <div class="thb-focus__body" bind:this={bodyEl}></div>
    </div>
</div>
