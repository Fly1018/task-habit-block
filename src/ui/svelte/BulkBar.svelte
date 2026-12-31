<script lang="ts">
    import { ICON_TRASH } from "../icons";
    import { fmt, priorityText } from "../labels";
    import type { BulkProps } from "./types";

    let {
        visible,
        selectedCount,
        allSelected,
        someSelected,
        disabled,
        menu,
        t,
    }: BulkProps = $props();

    let allCheck: HTMLInputElement | undefined = $state();

    $effect(() => {
        if (allCheck) {
            allCheck.indeterminate = someSelected && !allSelected;
        }
    });
</script>

<div class="thb-bulk" hidden={!visible}>
    <label class="thb-bulk__all">
        <input
            bind:this={allCheck}
            type="checkbox"
            data-role="bulk-all"
            checked={allSelected}
            disabled={disabled}
        />
        <span>
            {selectedCount > 0
                ? fmt(t("bulkSelected", "已选 {n} 项"), { n: selectedCount })
                : t("selectAll", "全选")}
        </span>
    </label>

    {#if selectedCount > 0}
        <div class="thb-bulk__actions">
            <button class="thb-mini-btn" type="button" data-action="bulk-complete">
                ✓ {t("bulkComplete", "标记完成")}
            </button>

            <div class="thb-bulk__menu-wrap">
                <button
                    class="thb-mini-btn thb-bulk__trigger{menu === 'postpone' ? ' is-open' : ''}"
                    type="button"
                    data-action="bulk-menu-toggle"
                    data-menu="postpone"
                    aria-expanded={menu === "postpone" ? "true" : "false"}
                >
                    ⏰ {t("postpone", "推迟")} ▾
                </button>
                {#if menu === "postpone"}
                    <div class="thb-bulk__menu">
                        <div class="thb-bulk__menu-title">{t("postponeMenuTitle", "推迟到")}</div>
                        {#each [
                            ["day", t("postponeDay", "推迟 1 天")],
                            ["week", t("postponeWeek", "推迟 1 周")],
                            ["month", t("postponeMonth", "推迟 1 个月")],
                            ["custom", t("postponeCustom", "自定义日期")],
                        ] as [value, label] (value)}
                            <button
                                class="thb-bulk__menu-item"
                                type="button"
                                data-action="bulk-postpone-set"
                                data-postpone={value}
                            >
                                {label}
                            </button>
                        {/each}
                    </div>
                {/if}
            </div>

            <div class="thb-bulk__menu-wrap">
                <button
                    class="thb-mini-btn thb-bulk__trigger{menu === 'priority' ? ' is-open' : ''}"
                    type="button"
                    data-action="bulk-menu-toggle"
                    data-menu="priority"
                    aria-expanded={menu === "priority" ? "true" : "false"}
                >
                    ⚑ {t("priorityLabel", "优先级")} ▾
                </button>
                {#if menu === "priority"}
                    <div class="thb-bulk__menu">
                        <div class="thb-bulk__menu-title">{t("bulkPriorityMenuTitle", "设置为")}</div>
                        {#each [3, 2, 1, 0] as value (value)}
                            <button
                                class="thb-bulk__menu-item"
                                type="button"
                                data-action="bulk-priority-set"
                                data-priority={String(value)}
                            >
                                {value === 0 ? t("priorityNone", "无优先级") : priorityText(value, t)}
                            </button>
                        {/each}
                    </div>
                {/if}
            </div>

            <button
                class="thb-mini-btn thb-bulk__delete"
                type="button"
                data-action="bulk-delete-open"
                title={t("bulkDelete", "删除所选")}
            >
                {@html ICON_TRASH}<span>{t("bulkDelete", "删除所选")}</span>
            </button>
            <button class="thb-mini-btn thb-bulk__clear" type="button" data-action="bulk-clear">
                {t("bulkClear", "取消选择")}
            </button>
        </div>
    {/if}
</div>
