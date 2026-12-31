import assert from "node:assert/strict";
import test from "node:test";
import {
    applyPomodoroSettings,
    completePomodoroPhase,
    createPomodoroState,
    DEFAULT_POMODORO_SETTINGS,
    formatPomodoroClock,
    normalizePomodoroSettings,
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
    type PomodoroSettings,
} from "../src/core/pomodoro";
import {normalizeData} from "../src/core/model";
import {applyPatch, recordFocusSession, setKind} from "../src/core/actions";
import {normalizeSettings} from "../src/core/settings";

const TODAY = "2026-12-28";
const T0 = Date.parse("2026-12-28T09:00:00+08:00");
const MIN = 60_000;

const settingsWith = (patch: Partial<PomodoroSettings>): PomodoroSettings =>
    normalizePomodoroSettings({...DEFAULT_POMODORO_SETTINGS, ...patch});

test("pomodoro settings: defaults, clamping and legacy plugin settings backfill", () => {
    assert.deepEqual(normalizePomodoroSettings({}), DEFAULT_POMODORO_SETTINGS);
    const clamped = normalizePomodoroSettings({
        focusMinutes: 999,
        shortBreakMinutes: 0,
        longBreakMinutes: -5,
        longBreakEvery: 1,
        dailyGoal: 100,
        autoStartBreak: false,
        autoStartFocus: true,
        soundEnabled: false,
        notifyEnabled: false,
    });
    assert.equal(clamped.focusMinutes, 180);
    assert.equal(clamped.shortBreakMinutes, 1);
    assert.equal(clamped.longBreakMinutes, 1);
    assert.equal(clamped.longBreakEvery, 2);
    assert.equal(clamped.dailyGoal, 24);
    assert.equal(clamped.autoStartBreak, false);
    assert.equal(clamped.autoStartFocus, true);
    assert.equal(clamped.soundEnabled, false);
    assert.equal(clamped.notifyEnabled, false);
    const plugin = normalizeSettings({});
    assert.equal(plugin.pomodoro.focusMinutes, 25);
    assert.equal(plugin.pomodoro.shortBreakMinutes, 5);
    assert.equal(plugin.pomodoro.longBreakMinutes, 15);
    assert.equal(plugin.pomodoro.longBreakEvery, 4);
    assert.equal(plugin.pomodoro.dailyGoal, 8);
});

test("pomodoro clock: start, pause, resume, progress and formatting", () => {
    const settings = settingsWith({focusMinutes: 25});
    let state = startFocus(createPomodoroState(T0), {id: "task-1", title: "写周报"}, settings, T0);
    assert.equal(state.phase, "focus");
    assert.equal(state.running, true);
    assert.equal(state.taskId, "task-1");
    assert.equal(state.taskTitle, "写周报");
    assert.equal(state.durationMs, 25 * MIN);
    assert.equal(pomodoroRemaining(state, T0 + 5 * MIN), 20 * MIN);
    assert.ok(Math.abs(pomodoroProgress(state, T0 + 5 * MIN) - 0.2) < 1e-9);
    assert.equal(formatPomodoroClock(pomodoroRemaining(state, T0 + 5 * MIN)), "20:00");
    assert.equal(formatPomodoroClock(59_001), "01:00");
    assert.equal(formatPomodoroClock(0), "00:00");

    const paused = pausePomodoro(state, T0 + 5 * MIN);
    assert.equal(paused.running, false);
    assert.equal(paused.taskId, "task-1");
    assert.equal(pomodoroRemaining(paused, T0 + 90 * MIN), 20 * MIN);
    assert.ok(Math.abs(pomodoroProgress(paused, T0 + 90 * MIN) - 0.2) < 1e-9);

    const resumed = resumePomodoro(paused, T0 + 10 * MIN);
    assert.equal(resumed.running, true);
    assert.equal(resumed.endsAt, T0 + 10 * MIN + 20 * MIN);
    assert.equal(pomodoroRemaining(resumed, T0 + 10 * MIN), 20 * MIN);
    state = resumed;
    assert.equal(phaseIsBreak(state.phase), false);
});

test("pomodoro completion: focus counts, enters short break and logs minutes", () => {
    const settings = settingsWith({autoStartBreak: true});
    const started = startFocus(createPomodoroState(T0), {id: "task-1", title: "写周报"}, settings, T0);
    const doneAt = T0 + 25 * MIN;
    const result = completePomodoroPhase(started, settings, doneAt);
    assert.equal(result.completed, true);
    assert.equal(result.phase, "focus");
    assert.equal(result.minutes, 25);
    assert.equal(result.taskId, "task-1");
    assert.equal(result.taskTitle, "写周报");
    assert.equal(result.state.phase, "shortBreak");
    assert.equal(result.state.running, true);
    assert.equal(result.state.endsAt, doneAt + 5 * MIN);
    assert.equal(result.state.dailyDate, TODAY);
    assert.equal(result.state.dailyCount, 1);
    assert.equal(result.state.dailyMinutes, 25);
    assert.equal(result.state.cycle, 1);
    assert.equal(pomodoroPhaseMs("shortBreak", settings), 5 * MIN);

    // 短休息结束：cycle 保留，进入下一轮专注（默认不自动开始）
    const breakDone = completePomodoroPhase(result.state, settings, doneAt + 5 * MIN);
    assert.equal(breakDone.completed, true);
    assert.equal(breakDone.phase, "shortBreak");
    assert.equal(breakDone.minutes, 0);
    assert.equal(breakDone.state.phase, "focus");
    assert.equal(breakDone.state.running, false);
    assert.equal(breakDone.state.cycle, 1);
    assert.equal(breakDone.state.dailyCount, 1);
    assert.equal(breakDone.state.taskId, "task-1");
});

test("pomodoro long break every 4 focuses and cycle reset", () => {
    const settings = settingsWith({longBreakEvery: 3, autoStartBreak: true, autoStartFocus: true});
    let state = createPomodoroState(T0);
    let now = T0;
    // 三轮专注 + 对应休息：前两轮短休息，第三轮长休息
    for (let round = 1; round <= 2; round++) {
        state = startFocus(state, {id: "t1", title: "任务"}, settings, now);
        now += 25 * MIN;
        const focusDone = completePomodoroPhase(state, settings, now);
        assert.equal(focusDone.state.phase, "shortBreak");
        assert.equal(focusDone.state.cycle, round);
        state = focusDone.state;
        now += 5 * MIN;
        const breakDone = completePomodoroPhase(state, settings, now);
        assert.equal(breakDone.state.phase, "focus");
        assert.equal(breakDone.state.running, true, "autoStartFocus starts the next focus automatically");
        assert.equal(breakDone.state.cycle, round);
        state = breakDone.state;
    }
    // 第三轮专注 → 长休息
    now += 25 * MIN;
    const third = completePomodoroPhase(state, settings, now);
    assert.equal(third.state.phase, "longBreak");
    assert.equal(third.state.cycle, 3);
    assert.equal(third.state.running, true);
    assert.equal(third.state.dailyCount, 3);
    assert.equal(third.state.dailyMinutes, 75);
    now += 15 * MIN;
    const longDone = completePomodoroPhase(third.state, settings, now);
    assert.equal(longDone.state.phase, "focus");
    assert.equal(longDone.state.cycle, 0, "long break resets the cycle");
    assert.equal(longDone.state.running, true);
    assert.equal(longDone.state.dailyCount, 3);
});

test("pomodoro manual skip and stop semantics", () => {
    const settings = settingsWith({autoStartBreak: true, autoStartFocus: false});
    const started = startFocus(createPomodoroState(T0), {id: "t1", title: "任务"}, settings, T0);
    // 跳过专注：不累计番茄，进入短休息
    const skipped = skipPomodoro(started, settings, T0 + MIN);
    assert.equal(skipped.phase, "shortBreak");
    assert.equal(skipped.running, true);
    assert.equal(skipped.dailyCount, 0);
    assert.equal(skipped.dailyMinutes, 0);
    assert.equal(skipped.cycle, 0);
    assert.equal(skipped.taskId, "t1");
    // 跳过休息：进入专注；autoStartFocus false → 暂停等待手动开始
    const afterBreak = skipPomodoro(skipped, settings, T0 + 2 * MIN);
    assert.equal(afterBreak.phase, "focus");
    assert.equal(afterBreak.running, false);
    assert.equal(afterBreak.remainingMs, 25 * MIN);

    // 跳过专注 -> 短休息 -> 完成一个番茄后长休息 -> 跳过长休息重置 cycle
    const longStats: typeof started = {...started, cycle: settings.longBreakEvery, phase: "longBreak", running: true, durationMs: 15 * MIN, remainingMs: 15 * MIN};
    const afterLong = skipPomodoro(longStats, settings, T0 + 3 * MIN);
    assert.equal(afterLong.phase, "focus");
    assert.equal(afterLong.cycle, 0);

    const stopped = stopPomodoro({...afterLong, dailyCount: 2, dailyMinutes: 50, running: true, remainingMs: 10 * MIN}, settings, T0 + 4 * MIN);
    assert.equal(stopped.phase, "idle");
    assert.equal(stopped.running, false);
    assert.equal(stopped.taskId, undefined);
    assert.equal(stopped.cycle, 0);
    assert.equal(stopped.dailyCount, 2);
    assert.equal(stopped.dailyMinutes, 50);
    assert.equal(stopped.durationMs, 25 * MIN);
    assert.equal(stopped.remainingMs, 25 * MIN);
});

test("pomodoro state restore: running timer resumes by endsAt, stale date resets daily stats, legacy shapes normalize", () => {
    const settings = settingsWith({});
    const running = startFocus(createPomodoroState(T0), {id: "t1", title: "任务"}, settings, T0);
    const restored = normalizePomodoroState({...running, dailyCount: 3, dailyMinutes: 75}, settings, T0 + 10 * MIN);
    assert.equal(restored.phase, "focus");
    assert.equal(restored.running, true);
    assert.equal(pomodoroRemaining(restored, T0 + 10 * MIN), 15 * MIN);
    assert.equal(restored.taskId, "t1");
    assert.equal(restored.dailyCount, 3);

    const stale = normalizePomodoroState({
        phase: "focus",
        running: false,
        remainingMs: 12 * MIN,
        dailyDate: "2026-12-27",
        dailyCount: 5,
        dailyMinutes: 125,
    }, settings, T0);
    assert.equal(stale.dailyDate, TODAY);
    assert.equal(stale.dailyCount, 0);
    assert.equal(stale.dailyMinutes, 0);
    assert.equal(stale.running, false);
    assert.equal(stale.remainingMs, 12 * MIN);

    const idle = normalizePomodoroState({phase: "idle", cycle: 2, dailyCount: 1}, settings, T0);
    assert.equal(idle.phase, "idle");
    assert.equal(idle.durationMs, 25 * MIN);
    assert.equal(idle.remainingMs, 25 * MIN);
    assert.equal(idle.cycle, 2);

    const updated = applyPomodoroSettings(idle, settingsWith({focusMinutes: 50}), T0);
    assert.equal(updated.durationMs, 50 * MIN);
    assert.equal(updated.remainingMs, 50 * MIN);

    const runningRestored = startFocus(createPomodoroState(T0), undefined, settings, T0);
    const after = applyPomodoroSettings(runningRestored, settingsWith({focusMinutes: 50}), T0 + MIN);
    assert.equal(updated.phase, "idle");
    assert.equal(after.durationMs, 25 * MIN, "running phase keeps its duration when settings change");
    assert.equal(pomodoroRemaining(after, T0 + MIN), 24 * MIN);
});

test("task focus stats: recordFocusSession accumulates fields and logs, normalize keeps them, setKind clears on habit", () => {
    const base = normalizeData({kind: "task", title: "写周报", estimate: 50}, "task", TODAY);
    const once = recordFocusSession(base, 25, TODAY);
    assert.equal(once.pomodoros, 1);
    assert.equal(once.focusMinutes, 25);
    assert.ok(once.log?.some((entry) => entry.op === "focus" && entry.to === "25" && entry.d === TODAY));
    assert.equal(base.pomodoros, undefined, "original data is not mutated");

    const twice = recordFocusSession(once, 25, TODAY);
    assert.equal(twice.pomodoros, 2);
    assert.equal(twice.focusMinutes, 50);
    const logs = twice.log?.filter((entry) => entry.op === "focus") ?? [];
    assert.equal(logs.length, 2);

    const normalized = normalizeData({...twice, pomodoros: "7", focusMinutes: "175"}, "task", TODAY);
    assert.equal(normalized.pomodoros, 7);
    assert.equal(normalized.focusMinutes, 175);

    const habit = setKind(normalized, "habit", TODAY);
    assert.equal(habit.kind, "habit");
    assert.equal(habit.pomodoros, undefined);
    assert.equal(habit.focusMinutes, undefined);

    const habitInput = normalizeData({
        kind: "habit",
        title: "喝水",
        repeat: {freq: "daily", interval: 1},
        pomodoros: 4,
        focusMinutes: 100,
    }, "habit", TODAY);
    assert.equal(habitInput.pomodoros, undefined);
    assert.equal(habitInput.focusMinutes, undefined);
});
test("task pomodoro block settings: normalize, patch, clear and setKind cleanup", () => {
    const base = normalizeData({kind: "task", title: "写方案", pomodoroPlan: "4", pomodoroFocusMinutes: "300"}, "task", TODAY);
    assert.equal(base.pomodoroPlan, 4);
    assert.equal(base.pomodoroFocusMinutes, 180);
    const patched = applyPatch(base, {pomodoroPlan: 3, pomodoroFocusMinutes: 45}, TODAY);
    assert.equal(patched.pomodoroPlan, 3);
    assert.equal(patched.pomodoroFocusMinutes, 45);
    const cleared = applyPatch(patched, {pomodoroPlan: null, pomodoroFocusMinutes: null}, TODAY);
    assert.equal(cleared.pomodoroPlan, undefined);
    assert.equal(cleared.pomodoroFocusMinutes, undefined);
    const habit = setKind(patched, "habit", TODAY);
    assert.equal(habit.pomodoroPlan, undefined);
    assert.equal(habit.pomodoroFocusMinutes, undefined);
    const habitInput = normalizeData({kind: "habit", title: "喝水", pomodoroPlan: 2, pomodoroFocusMinutes: 30}, "habit", TODAY);
    assert.equal(habitInput.pomodoroPlan, undefined);
    assert.equal(habitInput.pomodoroFocusMinutes, undefined);
});

test("per-task focus length: startFocus uses task minutes, cycles keep it, stop clears, restore keeps", () => {
    const settings = settingsWith({focusMinutes: 25, autoStartBreak: true, autoStartFocus: true, longBreakEvery: 4});
    const started = startFocus(createPomodoroState(T0), {id: "t1", title: "写方案", focusMinutes: 45}, settings, T0);
    assert.equal(started.durationMs, 45 * MIN);
    assert.equal(started.taskFocusMinutes, 45);
    const focusDone = completePomodoroPhase(started, settings, T0 + 45 * MIN);
    assert.equal(focusDone.minutes, 45);
    assert.equal(focusDone.state.dailyMinutes, 45);
    assert.equal(focusDone.state.taskFocusMinutes, 45);
    const breakDone = completePomodoroPhase(focusDone.state, settings, T0 + 50 * MIN);
    assert.equal(breakDone.state.phase, "focus");
    assert.equal(breakDone.state.running, true);
    assert.equal(breakDone.state.durationMs, 45 * MIN, "next focus round keeps the task length");
    const restored = normalizePomodoroState({...breakDone.state, taskFocusMinutes: 30}, settings, T0 + 51 * MIN);
    assert.equal(restored.taskFocusMinutes, 30);
    const skipped = skipPomodoro(focusDone.state, settings, T0 + 51 * MIN);
    assert.equal(skipped.durationMs, 45 * MIN);

    const stopped = stopPomodoro(breakDone.state, settings, T0 + 52 * MIN);
    assert.equal(stopped.taskFocusMinutes, undefined);
    assert.equal(stopped.taskId, undefined);
    const free = startFocus(breakDone.state, undefined, settings, T0 + 52 * MIN);
    assert.equal(free.durationMs, 25 * MIN);
    assert.equal(free.taskFocusMinutes, undefined);
    const clamped = startFocus(createPomodoroState(T0), {id: "t2", title: "长任务", focusMinutes: 999}, settings, T0);
    assert.equal(clamped.durationMs, 180 * MIN);
    const fallback = startFocus(createPomodoroState(T0), {id: "t3", title: "默认", focusMinutes: 0}, settings, T0);
    assert.equal(fallback.durationMs, 25 * MIN);
    assert.equal(fallback.taskFocusMinutes, undefined);
});

test("subtask pomodoro: focus binds subtask, cycles keep it, completion reports it, stop clears", () => {
    const settings = settingsWith({focusMinutes: 25, autoStartBreak: true, autoStartFocus: true, longBreakEvery: 4});
    const started = startFocus(createPomodoroState(T0), {
        id: "task-1",
        title: "写周报",
        subtaskId: "sub-2",
        subtaskTitle: "撰写初稿",
        focusMinutes: 30,
    }, settings, T0);
    assert.equal(started.taskId, "task-1");
    assert.equal(started.taskTitle, "写周报");
    assert.equal(started.subtaskId, "sub-2");
    assert.equal(started.subtaskTitle, "撰写初稿");
    assert.equal(started.durationMs, 30 * MIN);
    assert.equal(started.taskFocusMinutes, 30);

    const focusDone = completePomodoroPhase(started, settings, T0 + 30 * MIN);
    assert.equal(focusDone.minutes, 30);
    assert.equal(focusDone.taskId, "task-1");
    assert.equal(focusDone.subtaskId, "sub-2");
    assert.equal(focusDone.subtaskTitle, "撰写初稿");
    assert.equal(focusDone.state.subtaskId, "sub-2", "break keeps the bound subtask");
    const breakDone = completePomodoroPhase(focusDone.state, settings, T0 + 35 * MIN);
    assert.equal(breakDone.state.phase, "focus");
    assert.equal(breakDone.state.subtaskId, "sub-2");
    assert.equal(breakDone.state.subtaskTitle, "撰写初稿");
    assert.equal(breakDone.state.durationMs, 30 * MIN);

    const restored = normalizePomodoroState(breakDone.state, settings, T0 + 36 * MIN);
    assert.equal(restored.subtaskId, "sub-2");
    assert.equal(restored.subtaskTitle, "撰写初稿");
    const skipped = skipPomodoro(started, settings, T0 + MIN);
    assert.equal(skipped.subtaskId, "sub-2");
    assert.equal(skipped.subtaskTitle, "撰写初稿");
    const stopped = stopPomodoro(breakDone.state, settings, T0 + 37 * MIN);
    assert.equal(stopped.taskId, undefined);
    assert.equal(stopped.subtaskId, undefined);
    assert.equal(stopped.subtaskTitle, undefined);

    const blankSubtask = startFocus(createPomodoroState(T0), {
        id: "task-1",
        title: "写周报",
        subtaskId: "   ",
        subtaskTitle: "无",
    }, settings, T0);
    assert.equal(blankSubtask.subtaskId, undefined);
});

test("subtask pomodoro: recordFocusSession updates subtask and parent together without losing settings", () => {
    const base = normalizeData({
        kind: "task",
        title: "写周报",
        subtasks: [
            {id: "sub-1", title: "整理数据", done: false, pomodoroPlan: 2, pomodoroFocusMinutes: 30, pomodoros: 1, focusMinutes: 30, tags: ["数据"]},
            {id: "sub-2", title: "撰写初稿", done: false, pomodoroPlan: 3, tags: ["写作"]},
        ],
    }, "task", TODAY);
    const once = recordFocusSession(base, 30, TODAY, "sub-2");
    assert.equal(once.pomodoros, 1, "parent counts the subtask pomodoro");
    assert.equal(once.focusMinutes, 30);
    const sub1 = once.subtasks?.[0];
    const sub2 = once.subtasks?.[1];
    assert.equal(sub1?.pomodoros, 1);
    assert.equal(sub1?.focusMinutes, 30);
    assert.equal(sub1?.pomodoroPlan, 2);
    assert.equal(sub1?.pomodoroFocusMinutes, 30);
    assert.deepEqual(sub1?.tags, ["数据"]);
    assert.equal(sub2?.pomodoros, 1);
    assert.equal(sub2?.focusMinutes, 30);
    assert.equal(sub2?.pomodoroPlan, 3);
    assert.deepEqual(sub2?.tags, ["写作"]);
    assert.equal(base.subtasks?.[1].pomodoros, undefined, "original subtask is not mutated");

    const twice = recordFocusSession(once, 25, TODAY, "sub-2");
    assert.equal(twice.pomodoros, 2);
    assert.equal(twice.focusMinutes, 55);
    assert.equal(twice.subtasks?.[1].pomodoros, 2);
    assert.equal(twice.subtasks?.[1].focusMinutes, 55);
    assert.equal(twice.subtasks?.[0].pomodoros, 1, "other subtasks untouched");

    const missing = recordFocusSession(twice, 25, TODAY, "sub-x");
    assert.equal(missing.pomodoros, 3, "unknown subtask still counts on the parent");
    assert.equal(missing.subtasks?.[1].pomodoros, 2);

    const normalized = normalizeData({
        kind: "task",
        title: "校验",
        subtasks: [{id: "s1", title: "子任务", done: false, pomodoros: "4", focusMinutes: "999999999", pomodoroPlan: "2000", pomodoroFocusMinutes: "300"}],
    }, "task", TODAY);
    const sub = normalized.subtasks?.[0];
    assert.equal(sub?.pomodoros, 4);
    assert.equal(sub?.focusMinutes, 10_000_000);
    assert.equal(sub?.pomodoroPlan, 999);
    assert.equal(sub?.pomodoroFocusMinutes, 180);
});
