<script lang="ts">
import {untrack} from "svelte";
import type {DependencyRow} from "../../core/dependencies";
import {fmt, type TFunc} from "../labels";
import DependencyPicker from "./DependencyPicker.svelte";

interface Props {
    taskId: string;
    taskTitle: string;
    tasks: DependencyRow[];
    initialSelected: string[];
    t: TFunc;
    onClose: () => void;
    onSave: (ids: string[]) => Promise<boolean> | boolean;
}

let {taskId, taskTitle, tasks, initialSelected, t, onClose, onSave}: Props = $props();
let selected = $state<string[]>(untrack(() => [...initialSelected]));
let submitting = $state(false);

const save = async (): Promise<void> => {
    if (submitting) {
        return;
    }
    submitting = true;
    try {
        const ok = await onSave(selected);
        if (ok === false) {
            submitting = false;
        }
    } finally {
        submitting = false;
    }
};

const onKeydown = (event: KeyboardEvent): void => {
    if (event.key === "Escape") {
        event.preventDefault();
        onClose();
    }
};

const onOverlayClick = (event: MouseEvent): void => {
    if (event.target === event.currentTarget) {
        onClose();
    }
};
</script>

<svelte:window onkeydown={onKeydown} />

<div class="thb-modal thb-deps-modal" role="presentation" onclick={onOverlayClick}>
    <div class="thb-modal__panel thb-deps-modal__panel" role="dialog" aria-modal="true" aria-label={t("dependencyEditTitle", "设置前置任务")}>
        <div class="thb-modal__head">
            <div class="thb-modal__title">🔗 {t("dependencyEditTitle", "设置前置任务")}</div>
            <button
                class="thb-card__edit"
                type="button"
                title={t("close", "关闭")}
                aria-label={t("close", "关闭")}
                onclick={onClose}
            >×</button>
        </div>
        <div class="thb-deps-modal__body">
            <div class="thb-deps-modal__hint">
                {fmt(t("dependencyEditHint", "为「{title}」选择必须先完成的任务"), {title: taskTitle || t("unnamedTask", "未命名任务")})}
            </div>
            <DependencyPicker
                {tasks}
                currentId={taskId}
                {selected}
                {t}
                onChange={(ids) => {
                    selected = ids;
                }}
            />
        </div>
        <div class="thb-modal__actions">
            <button class="thb-btn thb-btn--cancel" type="button" onclick={onClose}>{t("cancel", "取消")}</button>
            <button
                class="thb-btn thb-btn--primary"
                type="button"
                disabled={submitting}
                onclick={() => { void save(); }}
            >✓ {t("dependencySave", "保存依赖")}</button>
        </div>
    </div>
</div>
