import {showMessage} from "siyuan";
import {
    applyPomodoroSettings,
    completePomodoroPhase,
    formatPomodoroClock,
    normalizePomodoroState,
    pausePomodoro,
    phaseIsBreak,
    pomodoroPhaseMs,
    pomodoroProgress,
    pomodoroRemaining,
    resumePomodoro,
    skipPomodoro,
    startFocus,
    stopPomodoro,
    type PomodoroCompletion,
    type PomodoroSettings,
    type PomodoroState,
    type PomodoroTaskRef,
} from "../core/pomodoro";
import {fmt, type TFunc} from "./labels";

const STORAGE_KEY = "task-habit-block:pomodoro:v1";
const TICK_MS = 250;

export interface PomodoroControllerDeps {
    t: TFunc;
    getSettings: () => PomodoroSettings;
    /** 状态结构变化（开始 / 暂停 / 跳过 / 结束 / 阶段切换）时触发，面板整页重绘 */
    onStructureChange: () => void;
    /** 仅时间推进时触发，面板只做轻量局部更新 */
    onTick: (state: PomodoroState, now: number) => void;
    /** 一个专注阶段自然结束：调用方负责把番茄统计写回任务块 */
    onFocusComplete: (result: PomodoroCompletion) => void | Promise<void>;
    /** 在悬浮窗点击标题 / 时间时打开总览面板的番茄钟页 */
    onOpenDashboard: () => void;
}

/**
 * 番茄钟控制器：持有计时状态、本地持久化、悬浮计时窗、提示音与通知。
 * 纯计时逻辑都在 core/pomodoro.ts，这里只处理浏览器环境与 UI。
 */
export class PomodoroController {
    private readonly deps: PomodoroControllerDeps;
    private state: PomodoroState;
    private readonly dock: HTMLElement;
    private dockSignature = "";
    private tickTimer: number | null = null;
    private destroyed = false;
    private readonly onVisibility = (): void => {
        if (!document.hidden) {
            this.tick();
        }
    };

    constructor(deps: PomodoroControllerDeps) {
        this.deps = deps;
        this.state = normalizePomodoroState(this.readStored(), deps.getSettings());
        this.dock = document.createElement("div");
        this.dock.className = "thb-pomo-dock";
        this.dock.hidden = true;
        this.dock.addEventListener("click", (event) => this.onDockClick(event));
        document.body.append(this.dock);
        document.addEventListener("visibilitychange", this.onVisibility);
    }

    init(): void {
        this.renderDock();
        this.tick();
        if (this.tickTimer !== null) {
            window.clearInterval(this.tickTimer);
        }
        this.tickTimer = window.setInterval(() => this.tick(), TICK_MS);
    }

    destroy(): void {
        this.destroyed = true;
        if (this.tickTimer !== null) {
            window.clearInterval(this.tickTimer);
            this.tickTimer = null;
        }
        document.removeEventListener("visibilitychange", this.onVisibility);
        this.dock.remove();
    }

    getState(): PomodoroState {
        return this.state;
    }

    isIdle(): boolean {
        return this.state.phase === "idle";
    }

    getSettings(): PomodoroSettings {
        return this.deps.getSettings();
    }

    startFocus(task?: PomodoroTaskRef): void {
        this.state = startFocus(this.state, task, this.deps.getSettings(), Date.now());
        this.commit(true);
    }

    pause(): void {
        const next = pausePomodoro(this.state, Date.now());
        if (next !== this.state) {
            this.state = next;
            this.commit(true);
        }
    }

    resume(): void {
        const next = resumePomodoro(this.state, Date.now());
        if (next !== this.state) {
            this.state = next;
            this.commit(true);
        }
    }

    toggle(): void {
        if (this.state.phase === "idle") {
            return;
        }
        if (this.state.running) {
            this.pause();
        } else {
            this.resume();
        }
    }

    skip(): void {
        if (this.state.phase === "idle") {
            return;
        }
        this.state = skipPomodoro(this.state, this.deps.getSettings(), Date.now());
        this.commit(true);
    }

    stop(): void {
        if (this.state.phase === "idle") {
            return;
        }
        this.state = stopPomodoro(this.state, this.deps.getSettings(), Date.now());
        this.commit(true);
    }

    setCollapsed(collapsed: boolean): void {
        if (this.state.phase === "idle" || Boolean(this.state.collapsed) === collapsed) {
            return;
        }
        this.state = collapsed ? {...this.state, collapsed: true} : (({collapsed: _drop, ...rest}) => rest)(this.state);
        this.persist();
        this.renderDock();
    }

    updateSettings(settings: PomodoroSettings): void {
        const wasIdle = this.state.phase === "idle";
        this.state = applyPomodoroSettings(this.state, settings, Date.now());
        this.persist();
        if (wasIdle) {
            this.renderDock();
        }
        if (this.deps.onStructureChange) {
            this.deps.onStructureChange();
        }
    }

    private commit(structural: boolean): void {
        this.persist();
        this.renderDock();
        if (structural) {
            this.deps.onStructureChange();
        }
        this.deps.onTick(this.state, Date.now());
    }

    private tick(): void {
        if (this.destroyed) {
            return;
        }
        const now = Date.now();
        const settings = this.deps.getSettings();
        if (this.state.running && this.state.endsAt !== undefined && now >= this.state.endsAt) {
            const result = completePomodoroPhase(this.state, settings, now);
            if (result.completed) {
                this.state = result.state;
                this.persist();
                this.announce(result);
                this.renderDock();
                if (result.phase === "focus") {
                    try {
                        const pending = this.deps.onFocusComplete(result);
                        if (pending && typeof (pending as Promise<void>).catch === "function") {
                            void (pending as Promise<void>).catch((error) => {
                                console.warn("[task-habit-block] record focus session failed", error);
                            });
                        }
                    } catch (error) {
                        console.warn("[task-habit-block] record focus session failed", error);
                    }
                }
                this.deps.onStructureChange();
                return;
            }
        }
        this.updateDockClock(now);
        this.deps.onTick(this.state, now);
    }

    private announce(result: PomodoroCompletion): void {
        const t = this.deps.t;
        const settings = this.deps.getSettings();
        const nextIsBreak = phaseIsBreak(result.state.phase);
        let message: string;
        if (result.phase === "focus") {
            message = nextIsBreak && result.state.phase === "longBreak"
                ? fmt(t("pomoLongBreakToast", "🍅 专注完成！已完成 {n} 个番茄，来一次长休息吧"), {n: this.state.dailyCount})
                : fmt(t("pomoFocusDoneToast", "🍅 专注完成！已完成 {n} 个番茄，休息一下吧"), {n: this.state.dailyCount});
        } else {
            message = t("pomoBreakDoneToast", "☕ 休息结束，准备开始下一轮专注");
        }
        if (settings.notifyEnabled) {
            try {
                showMessage(message, 6000, "info");
            } catch {
                // 通知失败不影响计时
            }
            try {
                if (typeof Notification !== "undefined" && Notification.permission === "granted" && document.hidden) {
                    new Notification(t("pomoNotifyTitle", "任务与习惯 · 番茄钟"), {body: message});
                }
            } catch {
                // 忽略浏览器通知异常
            }
        }
        if (settings.soundEnabled) {
            this.playChime();
        }
    }

    private playChime(): void {
        try {
            const win = window as typeof window & {webkitAudioContext?: typeof AudioContext};
            const Ctor = window.AudioContext ?? win.webkitAudioContext;
            if (!Ctor) {
                return;
            }
            const ctx = new Ctor();
            const start = ctx.currentTime + 0.02;
            const tones = resultToneFrequencies();
            tones.forEach((freq, index) => {
                const oscillator = ctx.createOscillator();
                const gain = ctx.createGain();
                oscillator.type = "sine";
                oscillator.frequency.value = freq;
                const at = start + index * 0.18;
                gain.gain.setValueAtTime(0.0001, at);
                gain.gain.exponentialRampToValueAtTime(0.16, at + 0.025);
                gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);
                oscillator.connect(gain);
                gain.connect(ctx.destination);
                oscillator.start(at);
                oscillator.stop(at + 0.55);
            });
            window.setTimeout(() => {
                void ctx.close().catch(() => undefined);
            }, 1600);
        } catch {
            // 浏览器禁止自动播放时静默忽略
        }
    }

    private readStored(): unknown {
        try {
            const raw = window.localStorage.getItem(STORAGE_KEY);
            return raw ? JSON.parse(raw) : undefined;
        } catch {
            return undefined;
        }
    }

    private persist(): void {
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
        } catch {
            // 本地存储不可用时仅保留内存状态
        }
    }

    private onDockClick(event: MouseEvent): void {
        const target = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-pomo-act]");
        if (!target) {
            return;
        }
        const act = target.dataset.pomoAct;
        if (act === "toggle") {
            this.toggle();
        } else if (act === "skip") {
            this.skip();
        } else if (act === "stop") {
            this.stop();
        } else if (act === "collapse") {
            this.setCollapsed(true);
        } else if (act === "expand") {
            this.setCollapsed(false);
        } else if (act === "open") {
            this.deps.onOpenDashboard();
        }
    }

private renderDock(): void {
        const state = this.state;
        if (state.phase === "idle") {
            this.dock.hidden = true;
            this.dock.replaceChildren();
            this.dockSignature = "";
            return;
        }
        const t = this.deps.t;
        const signature = [state.phase, state.running ? "run" : "pause", state.taskId ?? "", state.taskTitle ?? "", state.subtaskId ?? "", state.subtaskTitle ?? ""].join("|");
        this.dock.hidden = false;
        // v0.26：右下角迷你计时胶囊（剩余时间 + 暂停/结束），点击时间区域重新展开专注弹窗
        this.dock.className = `thb-pomo-dock thb-pomo-capsule thb-pomo-dock--${state.phase}${state.running ? " is-running" : " is-paused"}`;
        if (signature !== this.dockSignature) {
            this.dockSignature = signature;
            this.dock.replaceChildren();
            const open = document.createElement("button");
            open.type = "button";
            open.className = "thb-pomo-capsule__open";
            open.dataset.pomoAct = "open";
            open.title = t("pomoOpenPanel", "打开专注弹窗");
            const dot = document.createElement("span");
            dot.className = "thb-pomo-capsule__dot";
            const clock = document.createElement("span");
            clock.className = "thb-pomo-capsule__clock";
            clock.dataset.pomoClock = "1";
            clock.textContent = formatPomodoroClock(pomodoroRemaining(state, Date.now()));
            const targetText = state.subtaskTitle
                ? `${state.taskTitle ? `${state.taskTitle} › ` : ""}${state.subtaskTitle}`
                : (state.taskTitle || t("pomoFreeFocus", "自由专注"));
            const label = document.createElement("span");
            label.className = "thb-pomo-capsule__task";
            label.textContent = `${phaseIsBreak(state.phase) ? "☕ " : "🍅 "}${targetText}`;
            open.append(dot, clock, label);
            const toggle = document.createElement("button");
            toggle.type = "button";
            toggle.className = "thb-pomo-capsule__btn";
            toggle.dataset.pomoAct = "toggle";
            toggle.title = state.running ? t("pomoPause", "暂停") : t("pomoResume", "继续");
            toggle.textContent = state.running ? "⏸" : "▶";
            const stop = document.createElement("button");
            stop.type = "button";
            stop.className = "thb-pomo-capsule__btn thb-pomo-capsule__btn--stop";
            stop.dataset.pomoAct = "stop";
            stop.title = t("pomoStop", "结束");
            stop.textContent = "⏹";
            this.dock.append(open, toggle, stop);
        }
        this.updateDockClock(Date.now());
    }

    private updateDockClock(now: number): void {
        if (this.state.phase === "idle") {
            return;
        }
        const clock = this.dock.querySelector<HTMLElement>("[data-pomo-clock]");
        if (clock) {
            clock.textContent = formatPomodoroClock(pomodoroRemaining(this.state, now));
        }
        const bar = this.dock.querySelector<HTMLElement>("[data-pomo-bar]");
        if (bar) {
            bar.style.width = `${Math.round(pomodoroProgress(this.state, now) * 100)}%`;
        }
    }
}

const resultToneFrequencies = (): number[] => [880, 1174.66, 1567.98];

/** 供面板显示当前阶段总时长。 */
export const pomodoroCurrentDurationMs = (state: PomodoroState, settings: PomodoroSettings): number =>
    state.phase === "idle" ? pomodoroPhaseMs("focus", settings) : state.durationMs;