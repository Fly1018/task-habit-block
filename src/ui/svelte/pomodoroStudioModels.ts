import type {ISODate} from "../../core/date";
import {isTaskPending} from "../../core/actions";
import {
    formatPomodoroClock,
    phaseIsBreak,
    pomodoroProgress,
    pomodoroRemaining,
    type PomodoroState,
} from "../../core/pomodoro";
import type {PluginSettings} from "../../core/settings";
import {fmt, minutesText, type TFunc} from "../labels";
import type {DashboardRow} from "../dashboard";

export const POMO_RING_R = 92;
export const POMO_RING_C = 2 * Math.PI * POMO_RING_R;

export interface PomoOption {
    value: string;
    label: string;
}

export interface PomoBadge {
    cls: string;
    text: string;
}

export interface PomodoroStudioView {
    rootClass: string;
    eyebrow: string;
    phaseText: string;
    running: boolean;
    remainingText: string;
    progress: number;
    caption: string;
    dots: {cls: string}[];
    cycleText: string;
    primaryAction: string;
    primaryLabel: string;
    isBreak: boolean;
    skipLabel: string;
    stopLabel: string;
    targetLabel: string;
    showSelect: boolean;
    pickerOptions: PomoOption[];
    selectedValue: string;
    targetIcon: string;
    boundTitle: string;
    hasBoundTitle: boolean;
    metaBadges: PomoBadge[];
    freeTitle: string;
    freeHint: string;
    quick: {id: string; subtaskId: string} | null;
    quickLabel: string;
    todayGoalLabel: string;
    goalValueLabel: string;
    goalPercent: number;
    todayMeta: string;
    tip: string;
}

export interface PomodoroStudioHostInput {
    t: TFunc;
    today: ISODate;
    rows: DashboardRow[];
    settings: PluginSettings;
    state: PomodoroState;
    selectedTaskId?: string;
    selectedSubtaskId?: string;
    now?: number;
}

const sortFocusCandidates = (rows: DashboardRow[], today: ISODate): DashboardRow[] =>
    [...rows]
        .filter((row) => row.data.kind === "task" && isTaskPending(row.data, today))
        .sort((a, b) => {
            const oa = a.data.due && a.data.due < today ? 1 : 0;
            const ob = b.data.due && b.data.due < today ? 1 : 0;
            if (ob !== oa) {
                return ob - oa;
            }
            const pa = a.data.priority ?? 0;
            const pb = b.data.priority ?? 0;
            if (pb !== pa) {
                return pb - pa;
            }
            const da = a.data.due || "9999-12-31";
            const db = b.data.due || "9999-12-31";
            return da.localeCompare(db);
        });

export function buildPomodoroStudioView(host: PomodoroStudioHostInput): PomodoroStudioView {
    const {t, today, rows, settings, state} = host;
    const pomo = settings.pomodoro;
    const now = host.now ?? Date.now();
    const pending = sortFocusCandidates(rows, today);
    const dailyCount = state.dailyDate === today ? state.dailyCount : 0;
    const dailyMinutes = state.dailyDate === today ? state.dailyMinutes : 0;
    const isBreak = phaseIsBreak(state.phase);
    const showSelect = state.phase === "idle"
        || (state.phase === "focus" && !state.running && state.remainingMs >= state.durationMs);
    const selectedId = showSelect ? (host.selectedTaskId ?? "") : (state.taskId ?? "");
    const selectedSubtaskId = showSelect ? (host.selectedSubtaskId ?? "") : (state.subtaskId ?? "");
    const selectedRow = rows.find((row) => row.id === selectedId && row.data.kind === "task");
    const selectedSubtask = selectedRow && selectedSubtaskId
        ? (selectedRow.data.subtasks ?? []).find((item) => item.id === selectedSubtaskId && !item.done)
        : undefined;
    const boundTaskTitle = selectedRow?.data.title || state.taskTitle || "";
    const boundSubtaskTitle = selectedSubtask?.title || state.subtaskTitle || "";
    const boundTitle = boundSubtaskTitle || boundTaskTitle;
    const selectedValue = selectedSubtask && selectedRow
        ? `${selectedRow.id}::${selectedSubtask.id}`
        : (selectedRow?.id ?? "");
    const progress = pomodoroProgress(state, now);
    const remaining = pomodoroRemaining(state, now);

    const rootClass = `thb-pomo-studio${state.running ? " is-running" : " is-paused"}${state.phase === "focus" ? " is-focus" : ""}${isBreak ? " is-break" : ""}${state.phase === "idle" ? " is-idle" : ""}`;

    let phaseText: string;
    if (state.phase === "shortBreak") {
        phaseText = `☕ ${state.running ? t("pomoPhaseShortBreakRunning", "短休息中") : t("pomoPhaseShortBreak", "短休息")}`;
    } else if (state.phase === "longBreak") {
        phaseText = `🌿 ${state.running ? t("pomoPhaseLongBreakRunning", "长休息中") : t("pomoPhaseLongBreak", "长休息")}`;
    } else if (state.running) {
        phaseText = `🍅 ${t("pomoPhaseFocusing", "专注中")}`;
    } else if (state.phase === "focus") {
        phaseText = `🍅 ${t("pomoPhaseReady", "准备专注")}`;
    } else {
        phaseText = `🍅 ${t("pomoPhaseIdle", "准备开始")}`;
    }

    const caption = isBreak
        ? t("pomoBreakCaption", "放松一下，回来更专注")
        : (state.phase === "idle" ? t("pomoIdleCaption", "一次只做好一件事") : t("pomoFocusCaption", "保持专注 · 坚持到计时结束"));

    const totalDots = pomo.longBreakEvery;
    const doneDots = Math.max(0, Math.min(totalDots, state.cycle));
    const dots = Array.from({length: totalDots}, (_, index) => ({
        cls: `thb-pomo-dot${index < doneDots ? " is-done" : ""}${index === doneDots && state.phase === "focus" && state.running ? " is-current" : ""}`,
    }));
    const cycleText = fmt(t("pomoCycleText", "本轮 {n}/{total} · 每 {total} 个番茄后长休息"), {
        n: String(doneDots).padStart(2, "0"),
        total: totalDots,
    });

    let primaryAction: string;
    let primaryLabel: string;
    if (state.phase === "idle") {
        primaryAction = "pomo-start";
        primaryLabel = `▶ ${t("pomoStart", "开始专注")}`;
    } else if (state.running) {
        primaryAction = "pomo-toggle";
        primaryLabel = `⏸ ${t("pomoPause", "暂停")}`;
    } else {
        primaryAction = "pomo-toggle";
        primaryLabel = isBreak ? `▶ ${t("pomoStartBreak", "开始休息")}` : `▶ ${t("pomoResume", "继续")}`;
    }

    const options: PomoOption[] = [{value: "", label: `✨ ${t("pomoFreeFocus", "自由专注（不绑定任务）")}`}];
    const optionValues = new Set<string>([""]);
    const addOption = (value: string, label: string): void => {
        if (optionValues.has(value)) {
            return;
        }
        optionValues.add(value);
        options.push({value, label});
    };
    if (showSelect) {
        for (const row of pending) {
            addOption(row.id, row.data.title || t("unnamedTask", "未命名任务"));
            for (const subtask of row.data.subtasks ?? []) {
                if (subtask.done) {
                    continue;
                }
                const subtaskPomo = subtask.pomodoros || subtask.pomodoroPlan
                    ? ` · 🍅 ${subtask.pomodoros ?? 0}${subtask.pomodoroPlan ? `/${subtask.pomodoroPlan}` : ""}`
                    : "";
                addOption(`${row.id}::${subtask.id}`, `　└ ${subtask.title}${subtaskPomo}`);
            }
        }
        if (state.taskId && !pending.some((row) => row.id === state.taskId)) {
            addOption(state.taskId, state.taskTitle || t("unnamedTask", "未命名任务"));
            if (state.subtaskId) {
                addOption(`${state.taskId}::${state.subtaskId}`, `　└ ${state.subtaskTitle || t("subtaskSettingsTitle", "子任务设置")}`);
            }
        } else if (selectedRow && selectedSubtask && host.selectedSubtaskId && selectedValue) {
            addOption(selectedValue, `　└ ${selectedSubtask.title}`);
        }
        if (selectedValue && !optionValues.has(selectedValue)) {
            addOption(selectedValue, boundTitle || t("unnamedTask", "未命名任务"));
        }
    }

    const metaBadges: PomoBadge[] = [];
    if (boundTitle) {
        const pomoStatSource = selectedSubtask ?? selectedRow?.data;
        const targetEstimate = selectedSubtask ? selectedSubtask.estimate : selectedRow?.data.estimate;
        if (boundSubtaskTitle && boundTaskTitle) {
            metaBadges.push({cls: "thb-badge--muted", text: `📁 ${fmt(t("pomoSubtaskParent", "父任务：{title}"), {title: boundTaskTitle})}`});
        }
        if (targetEstimate) {
            metaBadges.push({cls: "thb-badge--estimate", text: `⏱ ${minutesText(targetEstimate, t)}`});
            const sessionMinutes = selectedSubtask?.pomodoroFocusMinutes
                ?? selectedRow?.data.pomodoroFocusMinutes
                ?? pomo.focusMinutes;
            const need = Math.max(1, Math.ceil(targetEstimate / sessionMinutes));
            metaBadges.push({cls: "thb-badge--muted", text: fmt(t("pomoNeedCount", "约需 {n} 个番茄"), {n: need})});
        }
        const sessionOverride = selectedSubtask?.pomodoroFocusMinutes ?? selectedRow?.data.pomodoroFocusMinutes;
        if (sessionOverride) {
            metaBadges.push({cls: "thb-badge--muted", text: fmt(t("pomoSessionLength", "单次 {n} 分钟"), {n: sessionOverride})});
        }
        if (pomoStatSource && (pomoStatSource.pomodoros || pomoStatSource.pomodoroPlan)) {
            const done = pomoStatSource.pomodoros ?? 0;
            metaBadges.push({
                cls: "thb-badge--pomodoro",
                text: pomoStatSource.pomodoroPlan ? `🍅 ${done}/${pomoStatSource.pomodoroPlan}` : `🍅 ${done}`,
            });
        }
    }

    return {
        rootClass,
        eyebrow: `🍅 ${t("pomoEyebrow", "番茄钟 · FOCUS TIMER")}`,
        phaseText,
        running: state.running,
        remainingText: formatPomodoroClock(remaining),
        progress,
        caption,
        dots,
        cycleText,
        primaryAction,
        primaryLabel,
        isBreak,
        skipLabel: `⏭ ${isBreak ? t("pomoSkipBreak", "跳过休息") : t("pomoSkipFocus", "跳过专注")}`,
        stopLabel: `⏹ ${t("pomoStop", "结束")}`,
        targetLabel: state.phase === "focus" && !showSelect
            ? t("pomoFocusingTask", "正在专注的任务")
            : isBreak ? t("pomoBackToTask", "休息结束后回到") : t("pomoChooseTask", "选择要专注的任务"),
        showSelect,
        pickerOptions: options,
        selectedValue: selectedValue && optionValues.has(selectedValue) ? selectedValue : "",
        targetIcon: isBreak ? "☕" : (boundSubtaskTitle ? "📌" : "🎯"),
        boundTitle,
        hasBoundTitle: Boolean(boundTitle),
        metaBadges,
        freeTitle: t("pomoFreeTitle", "自由专注"),
        freeHint: t("pomoFreeHint", "不绑定任务，计时结束后只记入今日统计"),
        quick: selectedRow && (state.phase === "idle" || showSelect)
            ? {id: selectedRow.id, subtaskId: selectedSubtask?.id ?? ""}
            : null,
        quickLabel: `🍅 ${t("pomoStartThis", "开始")}`,
        todayGoalLabel: t("pomoTodayGoal", "今日目标"),
        goalValueLabel: `${Math.min(dailyCount, pomo.dailyGoal)} / ${pomo.dailyGoal}`,
        goalPercent: Math.min(100, Math.round((dailyCount / Math.max(1, pomo.dailyGoal)) * 100)),
        todayMeta: fmt(t("pomoTodayMeta", "今日已专注 {m} · 完成 {n} 个番茄"), {
            m: minutesText(dailyMinutes, t) || t("pomoZeroMinutes", "0 分钟"),
            n: dailyCount,
        }),
        tip: t("pomoStudioTip", "专注结束会自动记录到绑定任务，并切换到休息。悬浮窗可随时暂停、跳过或结束。"),
    };
}
