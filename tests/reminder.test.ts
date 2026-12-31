import assert from "node:assert/strict";
import {describe, it} from "node:test";
import {normalizeData, type ThData} from "../src/core/model";
import {
    collectReminderCounts,
    DEFAULT_REMINDER_LEAD_DAYS,
    DEFAULT_REMINDER_TIME,
    hasReminderContent,
    normalizeReminderLeadDays,
    normalizeReminderTime,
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