<script lang="ts">
import type {TFunc} from "../labels";

interface Props {
    text: string;
    showCreate: boolean;
    createKind: "task" | "habit";
    t: TFunc;
}

let {text, showCreate, createKind, t}: Props = $props();
</script>

<div class="thb-dash__empty">
    <div class="thb-dash__empty-text">{text}</div>
    {#if showCreate}
        <div class="thb-dash__empty-actions">
            <button class="thb-dash__empty-btn" type="button" data-action="quick-open" data-kind={createKind}>
                {createKind === "habit"
                    ? `＋ ${t("emptyCreateHabit", "创建习惯")}`
                    : `＋ ${t("emptyCreateTask", "创建任务")}`}
            </button>
        </div>
    {/if}
</div>
