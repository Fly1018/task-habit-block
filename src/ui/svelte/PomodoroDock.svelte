<script lang="ts">
    import {
        formatPomodoroClock,
        phaseIsBreak,
        pomodoroRemaining,
        type PomodoroState,
    } from "../../core/pomodoro";
    import type {TFunc} from "../labels";

    interface Props {
        t: TFunc;
        onOpen: () => void;
        onToggle: () => void;
        onStop: () => void;
    }

    let {t, onOpen, onToggle, onStop}: Props = $props();

    let current = $state<PomodoroState | null>(null);
    let clock = $state("");

    export function update(next: PomodoroState, now: number): void {
        current = next;
        clock = formatPomodoroClock(pomodoroRemaining(next, now));
    }

    const active = $derived(Boolean(current && current.phase !== "idle"));
    const running = $derived(Boolean(current?.running));
    const targetText = $derived.by(() => {
        if (!current) {
            return "";
        }
        if (current.subtaskTitle) {
            return `${current.taskTitle ? `${current.taskTitle} › ` : ""}${current.subtaskTitle}`;
        }
        return current.taskTitle || t("pomoFreeFocus", "自由专注");
    });
    const taskLabel = $derived.by(() => {
        if (!current) {
            return "";
        }
        return `${phaseIsBreak(current.phase) ? "☕ " : "🍅 "}${targetText}`;
    });
</script>

<div
    class={`thb-pomo-dock thb-pomo-capsule thb-pomo-dock--${current?.phase ?? "idle"}${running ? " is-running" : " is-paused"}`}
    hidden={!active}
>
    <button
        type="button"
        class="thb-pomo-capsule__open"
        title={t("pomoOpenPanel", "打开专注弹窗")}
        onclick={onOpen}
    >
        <span class="thb-pomo-capsule__dot"></span>
        <span class="thb-pomo-capsule__clock">{clock}</span>
        <span class="thb-pomo-capsule__task">{taskLabel}</span>
    </button>
    <button
        type="button"
        class="thb-pomo-capsule__btn"
        title={running ? t("pomoPause", "暂停") : t("pomoResume", "继续")}
        onclick={onToggle}
    >{running ? "⏸" : "▶"}</button>
    <button
        type="button"
        class="thb-pomo-capsule__btn thb-pomo-capsule__btn--stop"
        title={t("pomoStop", "结束")}
        onclick={onStop}
    >⏹</button>
</div>
