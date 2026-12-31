import assert from "node:assert/strict";
import {describe, it} from "node:test";
import {normalizeData, type ThData} from "../src/core/model";
import {
    collectReminderCounts,
    collectTaskReminders,
    DEFAULT_QUIET_HOURS_END,
    DEFAULT_QUIET_HOURS_START,
    DEFAULT_REMINDER_LEAD_DAYS,
    DEFAULT_REMINDER_TIME,
    emptyReminderRuntimeState,
    hasReminderContent,
    isQuietHours,
    isReminderReady,
    markReminderDelivered,
    normalizeReminderClock,
    normalizeReminderLeadDays,
    normalizeReminderRuntimeState,
    normalizeReminderTime,
    pruneReminderRuntimeState,
    snoozeReminderState,
} from "../src/core/reminder";
import {defaultSettings, normalizeSettings} from "../src/core/settings";

const TODAY = "2026-12-29";

const row = (kind: "task" | "habit", id: string, partial: Record<string, unknown> = {}): {data: ThData} => ({
    data: normalizeData({
        kind,
        title: id,
        created: "2026-12-01",
        ...(kind === "habit" ? {repeat: {freq: "daily", interval: 1}} : {}),
        ...partial,
    }, kind, TODAY),
});

describe("桌面提醒核心（v0.23）", () => {
    it("提醒时间归一化", () => {
        assert.equal(normalizeReminderTime("08:30"), "08:30");
        assert.equal(normalizeReminderTime(" 23:59 "), "23:59");
        assert.equal(normalizeReminderTime("24:00"), DEFAULT_REMINDER_TIME);
        assert.equal(normalizeReminderTime("9:00"), DEFAULT_REMINDER_TIME);
        assert.equal(normalizeReminderTime(""), DEFAULT_REMINDER_TIME);
        assert.equal(normalizeReminderTime(undefined), DEFAULT_REMINDER_TIME);
    });

    it("提前提醒天数归一化到 0-7", () => {
        assert.equal(normalizeReminderLeadDays(0), 0);
        assert.equal(normalizeReminderLeadDays("3"), 3);
        assert.equal(normalizeReminderLeadDays(2.6), 3);
        assert.equal(normalizeReminderLeadDays(-2), 0);
        assert.equal(normalizeReminderLeadDays(99), 7);
        assert.equal(normalizeReminderLeadDays("abc"), DEFAULT_REMINDER_LEAD_DAYS);
        assert.equal(normalizeReminderLeadDays(undefined), DEFAULT_REMINDER_LEAD_DAYS);
    });

    it("统计逾期 / 今日到期 / 提前 N 天到期任务", () => {
        const rows = [
            row("task", "逾期", {due: "2026-12-27"}),
            row("task", "今日", {due: TODAY}),
            row("task", "明天", {due: "2026-12-30"}),
            row("task", "三天后", {due: "2027-01-01"}),
            row("task", "八天后", {due: "2027-01-06"}),
            row("task", "无日期"),
            row("task", "已完成", {due: "2026-12-27", status: "done"}),
            row("task", "已取消", {due: "2026-12-27", status: "cancelled"}),
            row("task", "进行中今日", {due: TODAY, status: "doing"}),
        ];
        const base = collectReminderCounts(rows, TODAY);
        assert.deepEqual(base, {tasks: 3, overdue: 1, dueToday: 2, upcoming: 0, habits: 0});
        assert.equal(hasReminderContent(base), true);

        const withLead = collectReminderCounts(rows, TODAY, 3);
        assert.equal(withLead.tasks, 3);
        assert.equal(withLead.upcoming, 2, "明天与三天后计入提前提醒，八天后不计入");
        assert.equal(hasReminderContent(withLead), true);

        const onlyUpcoming = collectReminderCounts([row("task", "明天", {due: "2026-12-30"})], TODAY, 1);
        assert.deepEqual(onlyUpcoming, {tasks: 0, overdue: 0, dueToday: 0, upcoming: 1, habits: 0});
        assert.equal(hasReminderContent(onlyUpcoming), true);
    });

    it("统计未打卡活跃习惯，排除已打卡 / 暂停 / 跳过 / 已完成任务", () => {
        const rows = [
            row("habit", "未打卡"),
            row("habit", "已打卡", {history: [TODAY]}),
            row("habit", "暂停中", {pauses: [{start: TODAY, end: "2027-01-05"}]}),
            row("habit", "今天跳过", {skips: [TODAY]}),
            row("task", "已完成习惯式任务", {status: "done"}),
        ];
        const counts = collectReminderCounts(rows, TODAY, 2);
        assert.deepEqual(counts, {tasks: 0, overdue: 0, dueToday: 0, upcoming: 0, habits: 1});
        assert.equal(hasReminderContent(counts), true);
        assert.equal(hasReminderContent({tasks: 0, overdue: 0, dueToday: 0, upcoming: 0, habits: 0}), false);
    });

    it("设置默认值与归一化持久化", () => {
        const defaults = defaultSettings();
        assert.equal(defaults.reminderTime, "09:00");
        assert.equal(defaults.reminderLeadDays, 0);

        const normalized = normalizeSettings({reminderTime: "7:99", reminderLeadDays: 20} as never);
        assert.equal(normalized.reminderTime, "09:00");
        assert.equal(normalized.reminderLeadDays, 7);

        const kept = normalizeSettings({reminderEnabled: true, reminderTime: "21:15", reminderLeadDays: 2});
        assert.equal(kept.reminderEnabled, true);
        assert.equal(kept.reminderTime, "21:15");
        assert.equal(kept.reminderLeadDays, 2);
    });
});

describe("桌面提醒增强：单任务到点、稍后提醒与免打扰", () => {
    it("时钟归一化与免打扰时段（含跨午夜与同时间关闭）", () => {
        assert.equal(normalizeReminderClock(" 07:30 ", "22:00"), "07:30");
        assert.equal(normalizeReminderClock("25:00", "22:00"), "22:00");
        assert.equal(normalizeReminderClock(undefined, "08:00"), "08:00");

        assert.equal(isQuietHours("23:30", "22:00", "08:00"), true);
        assert.equal(isQuietHours("07:59", "22:00", "08:00"), true);
        assert.equal(isQuietHours("08:00", "22:00", "08:00"), false);
        assert.equal(isQuietHours("12:00", "22:00", "08:00"), false);
        assert.equal(isQuietHours("13:00", "12:00", "14:00"), true);
        assert.equal(isQuietHours("14:00", "12:00", "14:00"), false);
        assert.equal(isQuietHours("09:00", "09:00", "09:00"), false, "开始与结束相同视为不生效");
        assert.equal(isQuietHours("bad", "22:00", "08:00"), false);
    });

    it("只收集今天到期且设置了提醒时间的待办任务，并按时间排序", () => {
        const rows = [
            {id: "late", data: row("task", "晚上任务", {due: TODAY, remindTime: "18:00"}).data},
            {id: "early", data: row("task", "上午任务", {due: TODAY, remindTime: "09:30"}).data},
            {id: "tomorrow", data: row("task", "明天任务", {due: "2026-12-30", remindTime: "09:00"}).data},
            {id: "done", data: row("task", "已完成", {due: TODAY, remindTime: "09:00", status: "done"}).data},
            {id: "notime", data: row("task", "无单独时间", {due: TODAY}).data},
            {id: "habit", data: row("habit", "习惯", {remindTime: "09:00"}).data},
            {id: "repeat-done", data: row("task", "今天已完成的重复任务", {due: TODAY, remindTime: "10:00", repeat: {freq: "daily", interval: 1}, history: [TODAY]}).data},
        ];
        const all = collectTaskReminders(rows, TODAY);
        assert.deepEqual(all.map((item) => item.id), ["early", "late"]);
        assert.equal(all[0].key, `task:early:${TODAY}:09:30`);
        assert.equal(all[0].title, "上午任务");

        const beforeNoon = collectTaskReminders(rows, TODAY, "12:00");
        assert.deepEqual(beforeNoon.map((item) => item.id), ["early"]);
        const atLate = collectTaskReminders(rows, TODAY, "18:00");
        assert.deepEqual(atLate.map((item) => item.id), ["early", "late"]);
    });

    it("投递状态：发送成功后不再重复，稍后提醒到期后重新可发", () => {
        const key = `task:a:${TODAY}:09:30`;
        let state = emptyReminderRuntimeState();
        assert.equal(isReminderReady(state, key, 1_000), true);

        state = markReminderDelivered(state, key, 1_000);
        assert.equal(isReminderReady(state, key, 1_000), false);
        assert.equal(isReminderReady(state, key, 60_000), false);

        state = snoozeReminderState(state, key, 10, 60_000);
        assert.equal(state.delivered[key], undefined);
        assert.equal(state.snoozes[key], 60_000 + 10 * 60_000);
        assert.equal(isReminderReady(state, key, 60_000 + 9 * 60_000), false);
        assert.equal(isReminderReady(state, key, 60_000 + 10 * 60_000), true);

        state = markReminderDelivered(state, key, 60_000 + 10 * 60_000);
        assert.equal(state.snoozes[key], undefined, "重新提醒成功后清理稍后状态");
        assert.equal(isReminderReady(state, key, 60_000 + 11 * 60_000), false);
    });

    it("运行状态归一化与旧记录清理", () => {
        const normalized = normalizeReminderRuntimeState({
            delivered: {a: 1000, bad: "x", neg: -1},
            snoozes: {b: 5000},
        });
        assert.deepEqual(normalized, {delivered: {a: 1000}, snoozes: {b: 5000}});
        const pruned = pruneReminderRuntimeState(normalized, 20 * 24 * 60 * 60 * 1000, 14 * 24 * 60 * 60 * 1000);
        assert.deepEqual(pruned.delivered, {});
        assert.deepEqual(pruned.snoozes, {});
    });

    it("免打扰设置默认值与归一化", () => {
        const defaults = defaultSettings();
        assert.equal(defaults.quietHoursEnabled, false);
        assert.equal(defaults.quietHoursStart, DEFAULT_QUIET_HOURS_START);
        assert.equal(defaults.quietHoursEnd, DEFAULT_QUIET_HOURS_END);

        const normalized = normalizeSettings({
            quietHoursEnabled: true,
            quietHoursStart: "23:15",
            quietHoursEnd: "6:70",
        });
        assert.equal(normalized.quietHoursEnabled, true);
        assert.equal(normalized.quietHoursStart, "23:15");
        assert.equal(normalized.quietHoursEnd, DEFAULT_QUIET_HOURS_END, "非法结束时间回退默认");
    });
});