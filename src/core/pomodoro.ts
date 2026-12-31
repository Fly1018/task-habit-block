import {todayISO, type ISODate} from "./date";

export type PomodoroPhase = "idle" | "focus" | "shortBreak" | "longBreak";

/** 番茄钟偏好设置，保存在插件设置中。 */
export interface PomodoroSettings {
    /** 专注时长（分钟） 1..180 */
    focusMinutes: number;
    /** 短休息（分钟） 1..60 */
    shortBreakMinutes: number;
    /** 长休息（分钟） 1..120 */
    longBreakMinutes: number;
    /** 每完成多少个专注后进入长休息，2..12 */
    longBreakEvery: number;
    /** 每日专注目标（个） 1..24 */
    dailyGoal: number;
    /** 专注结束后自动开始休息 */
    autoStartBreak: boolean;
    /** 休息结束后自动开始下一轮专注 */
    autoStartFocus: boolean;
    /** 阶段完成时播放提示音 */
    soundEnabled: boolean;
    /** 阶段完成时发送提醒（应用内 / 浏览器通知） */
    notifyEnabled: boolean;
}

/** 正在运行的番茄钟状态（持久化到本地，刷新思源后可恢复）。 */
export interface PomodoroState {
    phase: PomodoroPhase;
    running: boolean;
    /** 当前阶段总时长（毫秒） */
    durationMs: number;
    /** 暂停 / 未运行时的剩余时长（毫秒） */
    remainingMs: number;
    /** 运行中时的结束时间戳（毫秒） */
    endsAt?: number;
    /** 当前阶段开始时间戳（毫秒） */
    startedAt?: number;
    /** 绑定的任务块 ID（可选；为空表示自由专注） */
    taskId?: string;
    taskTitle?: string;
    /** 绑定的子任务 ID / 标题（v0.12；为空表示专注整个任务） */
    subtaskId?: string;
    subtaskTitle?: string;
    /** 绑定任务的单次专注时长（分钟，v0.8.1 块内设置；子任务可单独覆盖）；未设置时跟随全局 focusMinutes */
    taskFocusMinutes?: number;
    /** 当前循环中已完成的专注数（长休息期间等于 longBreakEvery） */
    cycle: number;
    /** 每日统计所属日期 */
    dailyDate?: ISODate;
    dailyCount: number;
    dailyMinutes: number;
    /** 悬浮窗是否折叠成小胶囊 */
    collapsed?: boolean;
}

export interface PomodoroTaskRef {
    id?: string;
    title?: string;
    /** 指定要专注的子任务（v0.12）；不传则专注整个任务 */
    subtaskId?: string;
    subtaskTitle?: string;
    /** 这个任务/子任务的单次专注时长（分钟，1..180）；不传则使用全局 focusMinutes */
    focusMinutes?: number;
}

export interface PomodoroCompletion {
    state: PomodoroState;
    /** 本次推进是否完成了阶段（idle 时为 false） */
    completed: boolean;
    /** 刚结束的阶段 */
    phase: PomodoroPhase;
    /** 刚结束的专注时长（分钟）；休息阶段为 0 */
    minutes: number;
    taskId?: string;
    taskTitle?: string;
    subtaskId?: string;
    subtaskTitle?: string;
}

export const DEFAULT_POMODORO_SETTINGS: PomodoroSettings = {
    focusMinutes: 25,
    shortBreakMinutes: 5,
    longBreakMinutes: 15,
    longBreakEvery: 4,
    dailyGoal: 8,
    autoStartBreak: true,
    autoStartFocus: false,
    soundEnabled: true,
    notifyEnabled: true,
};

export const POMODORO_PHASES: PomodoroPhase[] = ["idle", "focus", "shortBreak", "longBreak"];

const clampInt = (input: unknown, min: number, max: number, fallback: number): number => {
    const value = Number(input);
    if (!Number.isFinite(value)) {
        return fallback;
    }
    return Math.min(max, Math.max(min, Math.round(value)));
};

const clampMs = (input: unknown, min: number, max: number, fallback: number): number => {
    const value = Number(input);
    if (!Number.isFinite(value)) {
        return fallback;
    }
    return Math.min(max, Math.max(min, Math.round(value)));
};

export const normalizePomodoroSettings = (input: unknown): PomodoroSettings => {
    const raw = input && typeof input === "object" && !Array.isArray(input)
        ? input as Record<string, unknown>
        : {};
    const base = DEFAULT_POMODORO_SETTINGS;
    return {
        focusMinutes: clampInt(raw.focusMinutes, 1, 180, base.focusMinutes),
        shortBreakMinutes: clampInt(raw.shortBreakMinutes, 1, 60, base.shortBreakMinutes),
        longBreakMinutes: clampInt(raw.longBreakMinutes, 1, 120, base.longBreakMinutes),
        longBreakEvery: clampInt(raw.longBreakEvery, 2, 12, base.longBreakEvery),
        dailyGoal: clampInt(raw.dailyGoal, 1, 24, base.dailyGoal),
        autoStartBreak: raw.autoStartBreak !== false,
        autoStartFocus: raw.autoStartFocus === true,
        soundEnabled: raw.soundEnabled !== false,
        notifyEnabled: raw.notifyEnabled !== false,
    };
};

const isPhase = (value: unknown): value is PomodoroPhase =>
    typeof value === "string" && POMODORO_PHASES.includes(value as PomodoroPhase);

/** 任务级单次专注时长：1..180 的整数分钟；空 / 非法返回 undefined（跟随全局）。 */
export const normalizePomodoroFocusMinutes = (input: unknown): number | undefined => {
    if (input === null || input === undefined || input === "") {
        return undefined;
    }
    const value = Number(input);
    if (!Number.isFinite(value) || value <= 0) {
        return undefined;
    }
    return Math.min(180, Math.max(1, Math.round(value)));
};

const focusDurationMs = (settings: PomodoroSettings, taskFocusMinutes?: number): number => {
    const normalized = normalizePomodoroSettings(settings);
    const override = normalizePomodoroFocusMinutes(taskFocusMinutes);
    return (override ?? normalized.focusMinutes) * 60_000;
};

export const pomodoroPhaseMs = (phase: PomodoroPhase, settings: PomodoroSettings): number => {
    if (phase === "shortBreak") {
        return settings.shortBreakMinutes * 60_000;
    }
    if (phase === "longBreak") {
        return settings.longBreakMinutes * 60_000;
    }
    return settings.focusMinutes * 60_000;
};

export const createPomodoroState = (now: number = Date.now()): PomodoroState => {
    const durationMs = DEFAULT_POMODORO_SETTINGS.focusMinutes * 60_000;
    return {
        phase: "idle",
        running: false,
        durationMs,
        remainingMs: durationMs,
        cycle: 0,
        dailyDate: todayISO(new Date(now)),
        dailyCount: 0,
        dailyMinutes: 0,
    };
};

const resetDailyIfNeeded = (state: PomodoroState, now: number): PomodoroState => {
    const today = todayISO(new Date(now));
    if (state.dailyDate === today) {
        return state;
    }
    return {...state, dailyDate: today, dailyCount: 0, dailyMinutes: 0};
};

/** 规整从本地存储恢复的状态：新的一天清零每日统计，运行中的计时按真实时间继续。 */
export const normalizePomodoroState = (
    input: unknown,
    settings: PomodoroSettings = DEFAULT_POMODORO_SETTINGS,
    now: number = Date.now(),
): PomodoroState => {
    const base = createPomodoroState(now);
    const normalizedSettings = normalizePomodoroSettings(settings);
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        return base;
    }
    const raw = input as Record<string, unknown>;
    const phase: PomodoroPhase = isPhase(raw.phase) ? raw.phase : "idle";
    const dailyDate = typeof raw.dailyDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.dailyDate)
        ? raw.dailyDate
        : todayISO(new Date(now));
    const dailyCount = clampInt(raw.dailyCount, 0, 999, 0);
    const dailyMinutes = clampInt(raw.dailyMinutes, 0, 100_000, 0);
    const cycle = phase === "idle"
        ? clampInt(raw.cycle, 0, normalizedSettings.longBreakEvery, 0)
        : clampInt(raw.cycle, 0, normalizedSettings.longBreakEvery, 0);
    if (phase === "idle") {
        const durationMs = pomodoroPhaseMs("focus", normalizedSettings);
        return {
            phase: "idle",
            running: false,
            durationMs,
            remainingMs: durationMs,
            cycle,
            dailyDate,
            dailyCount,
            dailyMinutes,
            ...(raw.collapsed === true ? {collapsed: true} : {}),
        };
    }
    const defaultDuration = pomodoroPhaseMs(phase, normalizedSettings);
    const durationMs = clampMs(raw.durationMs ?? defaultDuration, 1_000, 24 * 3_600_000, defaultDuration);
    const endsAtRaw = Number(raw.endsAt);
    const hasEndsAt = raw.endsAt !== undefined && raw.endsAt !== null && Number.isFinite(endsAtRaw) && endsAtRaw > 0;
    let running = raw.running === true && hasEndsAt;
    let remainingMs: number;
    let endsAt: number | undefined;
    if (running) {
        endsAt = endsAtRaw;
        remainingMs = Math.max(0, endsAt - now);
        if (remainingMs <= 0) {
            remainingMs = 0;
        }
    } else {
        running = false;
        remainingMs = clampMs(raw.remainingMs, 0, durationMs, durationMs);
    }
    const state: PomodoroState = {
        phase,
        running,
        durationMs,
        remainingMs,
        cycle,
        dailyDate,
        dailyCount,
        dailyMinutes,
    };
    if (endsAt !== undefined) {
        state.endsAt = endsAt;
    }
    const startedAt = Number(raw.startedAt);
    if (Number.isFinite(startedAt) && startedAt > 0) {
        state.startedAt = startedAt;
    }
    if (typeof raw.taskId === "string" && raw.taskId.trim()) {
        state.taskId = raw.taskId.trim();
        if (typeof raw.taskTitle === "string") {
            state.taskTitle = raw.taskTitle.trim().slice(0, 200);
        }
        if (typeof raw.subtaskId === "string" && raw.subtaskId.trim()) {
            state.subtaskId = raw.subtaskId.trim();
            if (typeof raw.subtaskTitle === "string") {
                state.subtaskTitle = raw.subtaskTitle.trim().slice(0, 200);
            }
        }
        const taskFocusMinutes = normalizePomodoroFocusMinutes(raw.taskFocusMinutes);
        if (taskFocusMinutes) {
            state.taskFocusMinutes = taskFocusMinutes;
        }
    }
    if (raw.collapsed === true) {
        state.collapsed = true;
    }
    return resetDailyIfNeeded(state, now);
};

export const pomodoroRemaining = (state: PomodoroState, now: number = Date.now()): number => {
    if (state.running && state.endsAt !== undefined) {
        return Math.max(0, state.endsAt - now);
    }
    return Math.max(0, Math.min(state.durationMs, state.remainingMs));
};

/** 当前阶段已过去的比例 0..1（idle 为 0）。 */
export const pomodoroProgress = (state: PomodoroState, now: number = Date.now()): number => {
    if (state.phase === "idle" || state.durationMs <= 0) {
        return 0;
    }
    const remaining = pomodoroRemaining(state, now);
    return Math.max(0, Math.min(1, 1 - remaining / state.durationMs));
};

/** 开始一轮新的专注；传入任务则绑定任务，不传为自由专注。 */
export const startFocus = (
    state: PomodoroState,
    task: PomodoroTaskRef | undefined,
    settings: PomodoroSettings,
    now: number = Date.now(),
): PomodoroState => {
    const base = resetDailyIfNeeded(normalizePomodoroState(state, settings, now), now);
    const hasTask = Boolean(task?.id && task.id.trim());
    const hasSubtask = hasTask && Boolean(task?.subtaskId && task.subtaskId.trim());
    const taskFocusMinutes = hasTask ? normalizePomodoroFocusMinutes(task?.focusMinutes) : undefined;
    const durationMs = focusDurationMs(settings, taskFocusMinutes);
    const next: PomodoroState = {
        phase: "focus",
        running: true,
        durationMs,
        remainingMs: durationMs,
        endsAt: now + durationMs,
        startedAt: now,
        cycle: base.cycle,
        dailyDate: base.dailyDate,
        dailyCount: base.dailyCount,
        dailyMinutes: base.dailyMinutes,
    };
    if (hasTask && task) {
        next.taskId = task.id!.trim();
        next.taskTitle = (task.title || "").trim().slice(0, 200);
        if (hasSubtask) {
            next.subtaskId = task.subtaskId!.trim();
            next.subtaskTitle = (task.subtaskTitle || "").trim().slice(0, 200);
        }
        if (taskFocusMinutes) {
            next.taskFocusMinutes = taskFocusMinutes;
        }
    }
    if (base.collapsed) {
        next.collapsed = true;
    }
    return next;
};

export const pausePomodoro = (state: PomodoroState, now: number = Date.now()): PomodoroState => {
    if (state.phase === "idle" || !state.running) {
        return state;
    }
    const remainingMs = pomodoroRemaining(state, now);
    const next: PomodoroState = {...state, running: false, remainingMs};
    delete next.endsAt;
    return next;
};

export const resumePomodoro = (state: PomodoroState, now: number = Date.now()): PomodoroState => {
    if (state.phase === "idle" || state.running) {
        return state;
    }
    const remainingMs = Math.max(1_000, Math.min(state.durationMs, state.remainingMs || state.durationMs));
    return {
        ...state,
        running: true,
        remainingMs,
        endsAt: now + remainingMs,
        startedAt: state.startedAt ?? now,
    };
};

/**
 * 跳过当前阶段：专注被跳过不计入番茄数；休息被跳过进入下一轮专注。
 * 长休息结束后重置循环计数。
 */
export const skipPomodoro = (
    state: PomodoroState,
    settings: PomodoroSettings,
    now: number = Date.now(),
): PomodoroState => {
    if (state.phase === "idle") {
        return state;
    }
    const base = resetDailyIfNeeded(state, now);
    const normalizedSettings = normalizePomodoroSettings(settings);
    let nextPhase: PomodoroPhase;
    let cycle = base.cycle;
    if (base.phase === "focus") {
        // 跳过专注不累计番茄数，也不触发长休息
        nextPhase = "shortBreak";
    } else {
        if (base.phase === "longBreak" || base.cycle >= normalizedSettings.longBreakEvery) {
            cycle = 0;
        }
        nextPhase = "focus";
    }
    const durationMs = nextPhase === "focus"
        ? focusDurationMs(normalizedSettings, base.taskFocusMinutes)
        : pomodoroPhaseMs(nextPhase, normalizedSettings);
    const running = nextPhase === "focus" ? normalizedSettings.autoStartFocus : normalizedSettings.autoStartBreak;
    const next: PomodoroState = {
        phase: nextPhase,
        running,
        durationMs,
        remainingMs: durationMs,
        cycle,
        dailyDate: base.dailyDate,
        dailyCount: base.dailyCount,
        dailyMinutes: base.dailyMinutes,
    };
    if (running) {
        next.endsAt = now + durationMs;
        next.startedAt = now;
    }
    if (base.taskId) {
        next.taskId = base.taskId;
        next.taskTitle = base.taskTitle;
        if (base.subtaskId) {
            next.subtaskId = base.subtaskId;
            next.subtaskTitle = base.subtaskTitle;
        }
        if (base.taskFocusMinutes) {
            next.taskFocusMinutes = base.taskFocusMinutes;
        }
    }
    if (base.collapsed) {
        next.collapsed = true;
    }
    return next;
};

/**
 * 当前阶段自然结束：专注 → 记录一次番茄并进入休息；休息 → 进入下一轮专注（或等待手动开始）。
 * 返回新状态和本次完成的专注信息，便于调用方提示、播放声音并回写任务统计。
 */
export const completePomodoroPhase = (
    state: PomodoroState,
    settings: PomodoroSettings,
    now: number = Date.now(),
): PomodoroCompletion => {
    if (state.phase === "idle") {
        return {state, completed: false, phase: "idle", minutes: 0};
    }
    const base = resetDailyIfNeeded(state, now);
    const normalizedSettings = normalizePomodoroSettings(settings);
    const finishedPhase = base.phase;
    if (finishedPhase === "focus") {
        const minutes = Math.max(1, Math.round(base.durationMs / 60_000));
        const cycle = Math.min(normalizedSettings.longBreakEvery, base.cycle + 1);
        const nextPhase: PomodoroPhase = cycle >= normalizedSettings.longBreakEvery ? "longBreak" : "shortBreak";
        const durationMs = pomodoroPhaseMs(nextPhase, normalizedSettings);
        const running = normalizedSettings.autoStartBreak;
        const next: PomodoroState = {
            phase: nextPhase,
            running,
            durationMs,
            remainingMs: durationMs,
            cycle,
            dailyDate: base.dailyDate,
            dailyCount: base.dailyCount + 1,
            dailyMinutes: base.dailyMinutes + minutes,
        };
        if (running) {
            next.endsAt = now + durationMs;
            next.startedAt = now;
        }
        if (base.taskId) {
            next.taskId = base.taskId;
            next.taskTitle = base.taskTitle;
            if (base.subtaskId) {
                next.subtaskId = base.subtaskId;
                next.subtaskTitle = base.subtaskTitle;
            }
            if (base.taskFocusMinutes) {
                next.taskFocusMinutes = base.taskFocusMinutes;
            }
        }
        if (base.collapsed) {
            next.collapsed = true;
        }
        return {
            state: next,
            completed: true,
            phase: "focus",
            minutes,
            ...(base.taskId ? {taskId: base.taskId, taskTitle: base.taskTitle} : {}),
            ...(base.taskId && base.subtaskId ? {subtaskId: base.subtaskId, subtaskTitle: base.subtaskTitle} : {}),
        };
    }
    const cycle = finishedPhase === "longBreak" || base.cycle >= normalizedSettings.longBreakEvery ? 0 : base.cycle;
    const durationMs = focusDurationMs(normalizedSettings, base.taskFocusMinutes);
    const running = normalizedSettings.autoStartFocus;
    const next: PomodoroState = {
        phase: "focus",
        running,
        durationMs,
        remainingMs: durationMs,
        cycle,
        dailyDate: base.dailyDate,
        dailyCount: base.dailyCount,
        dailyMinutes: base.dailyMinutes,
    };
    if (running) {
        next.endsAt = now + durationMs;
        next.startedAt = now;
    }
    if (base.taskId) {
        next.taskId = base.taskId;
        next.taskTitle = base.taskTitle;
        if (base.subtaskId) {
            next.subtaskId = base.subtaskId;
            next.subtaskTitle = base.subtaskTitle;
        }
        if (base.taskFocusMinutes) {
            next.taskFocusMinutes = base.taskFocusMinutes;
        }
    }
    if (base.collapsed) {
        next.collapsed = true;
    }
    return {state: next, completed: true, phase: finishedPhase, minutes: 0};
};

/** 手动结束整个番茄钟流程，回到空闲；保留今日已完成统计。 */
export const stopPomodoro = (
    state: PomodoroState,
    settings: PomodoroSettings,
    now: number = Date.now(),
): PomodoroState => {
    const base = resetDailyIfNeeded(state, now);
    const durationMs = pomodoroPhaseMs("focus", normalizePomodoroSettings(settings));
    const next: PomodoroState = {
        phase: "idle",
        running: false,
        durationMs,
        remainingMs: durationMs,
        cycle: 0,
        dailyDate: base.dailyDate,
        dailyCount: base.dailyCount,
        dailyMinutes: base.dailyMinutes,
    };
    if (base.collapsed) {
        next.collapsed = true;
    }
    return next;
};

/** 设置变化后同步空闲状态的时长显示（运行中的当前阶段保持不变）。 */
export const applyPomodoroSettings = (
    state: PomodoroState,
    settings: PomodoroSettings,
    now: number = Date.now(),
): PomodoroState => {
    const normalizedSettings = normalizePomodoroSettings(settings);
    const base = resetDailyIfNeeded(state, now);
    if (base.phase !== "idle") {
        return {...base, cycle: Math.min(base.cycle, normalizedSettings.longBreakEvery)};
    }
    const durationMs = pomodoroPhaseMs("focus", normalizedSettings);
    return {...base, durationMs, remainingMs: durationMs, cycle: Math.min(base.cycle, normalizedSettings.longBreakEvery)};
};

/** 倒计时文本 mm:ss（向上取整到秒，开始时显示完整 25:00）。 */
export const formatPomodoroClock = (remainingMs: number): string => {
    const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
};

export const phaseIsBreak = (phase: PomodoroPhase): boolean => phase === "shortBreak" || phase === "longBreak";