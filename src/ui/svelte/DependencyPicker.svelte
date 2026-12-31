<script lang="ts">
import {canAddDependency, taskDateRange, type DependencyRejectReason, type DependencyRow} from "../../core/dependencies";
import type {ThData, ThTaskStatus} from "../../core/model";
import {fmt, statusText, type TFunc} from "../labels";

interface Props {
    tasks: DependencyRow[];
    currentId?: string;
    selected: string[];
    t: TFunc;
    onChange: (ids: string[]) => void;
}

let {tasks, currentId = "", selected, t, onChange}: Props = $props();
let query = $state("");

const statusOf = (data: ThData): ThTaskStatus => data.repeat ? "todo" : (data.status ?? (data.done ? "done" : "todo"));

const reasonText = (reason: DependencyRejectReason): string => {
    if (reason === "cycle") {
        return t("dependencyCycle", "会形成循环依赖，不能选择");
    }
    if (reason === "self") {
        return t("dependencySelf", "不能把任务设为自己的前置");
    }
    if (reason === "limit") {
        return fmt(t("dependencyLimit", "最多选择 {n} 个前置任务"), {n: 20});
    }
    return t("dependencyUnavailable", "该任务不可作为前置");
};

const options = $derived.by(() => {
    const keyword = query.trim().toLowerCase();
    return tasks
        .filter((item) => item.data.kind === "task" && item.id !== currentId)
        .filter((item) => !keyword || (item.data.title || "").toLowerCase().includes(keyword))
        .map((item) => {
            const checked = selected.includes(item.id);
            let disabled = false;
            let reason = "";
            if (!checked) {
                const check = canAddDependency(tasks, currentId, selected, item.id);
                if (!check.ok) {
                    disabled = true;
                    reason = reasonText(check.reason);
                }
            }
            const range = taskDateRange(item.data);
            const parts = [statusText(statusOf(item.data), t)];
            if (range) {
                parts.push(range.start === range.end ? range.end : `${range.start} → ${range.end}`);
            }
            return {
                id: item.id,
                title: item.data.title || t("unnamedTask", "未命名任务"),
                meta: parts.join(" · "),
                checked,
                disabled,
                reason,
            };
        });
});

const toggle = (id: string, checked: boolean, disabled: boolean): void => {
    if (disabled) {
        return;
    }
    if (checked) {
        onChange(selected.filter((item) => item !== id));
    } else {
        onChange([...selected, id]);
    }
};
</script>

<div class="thb-deppick">
    <div class="thb-deppick__top">
        <input
            type="search"
            class="b3-text-field thb-input thb-deppick__search"
            data-dep-search="1"
            placeholder={t("dependenciesSearchPlaceholder", "搜索任务标题…")}
            aria-label={t("dependenciesSearchPlaceholder", "搜索任务标题…")}
            bind:value={query}
        />
        <span class="thb-deppick__count">{fmt(t("dependencySelected", "已选 {n} 个前置任务"), {n: selected.length})}</span>
    </div>
    <div class="thb-deppick__list" role="group" aria-label={t("dependenciesLabel", "前置任务")}>
        {#each options as option (option.id)}
            <button
                class={`thb-deppick__item${option.checked ? " is-checked" : ""}${option.disabled ? " is-disabled" : ""}`}
                type="button"
                data-dep-id={option.id}
                aria-pressed={option.checked ? "true" : "false"}
                aria-disabled={option.disabled ? "true" : "false"}
                title={option.reason || option.title}
                onclick={() => toggle(option.id, option.checked, option.disabled)}
            >
                <span class="thb-deppick__box" aria-hidden="true">{option.checked ? "✓" : ""}</span>
                <span class="thb-deppick__body">
                    <span class="thb-deppick__title">{option.title}</span>
                    <span class="thb-deppick__meta">{option.meta}</span>
                </span>
                {#if option.disabled}
                    <span class="thb-deppick__reason">{option.reason}</span>
                {/if}
            </button>
        {:else}
            <div class="thb-deppick__empty">
                {query.trim()
                    ? t("dependenciesNoMatch", "没有匹配的任务")
                    : t("dependenciesEmpty", "还没有其他任务可作为前置任务")}
            </div>
        {/each}
    </div>
</div>
