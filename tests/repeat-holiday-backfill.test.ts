import assert from "node:assert/strict";
import {describe, it} from "node:test";
import {backfillHabit, isBackfillableHabitDate, recentBackfillableHabitDates} from "../src/core/actions";
import {isCNHoliday, isCNMakeupWorkday, isCNWorkday, hasCNHolidayData} from "../src/core/holidays";
import {logText, repeatText} from "../src/ui/labels";
import {normalizeData, normalizeRepeat, type ThData} from "../src/core/model";
import {isScheduledOn, nextOccurrence, occurrencesBetween, prevOccurrence} from "../src/core/recurrence";
import {rangeStats} from "../src/core/stats";

const TODAY = "2026-12-31";

const makeHabit = (partial: Record<string, unknown> = {}): ThData =>
    normalizeData({
        kind: "habit",
        title: "测试习惯",
        created: "2026-12-20",
        repeat: {freq: "daily", interval: 1},
        history: [],
        ...partial,
    }, "habit", TODAY);

describe("中国法定节假日与工作日", () => {
    it("内置 2024–2027 年节假日与调休上班日", () => {
        assert.equal(hasCNHolidayData(2026), true);
        assert.equal(hasCNHolidayData(2027), true);
        assert.equal(hasCNHolidayData(2030), false);

        // 2026 春节：2/15–2/23 放假，2/14（周六）、2/28（周六）调休上班
        assert.equal(isCNHoliday("2026-02-16"), true);
        assert.equal(isCNWorkday("2026-02-16"), false);
        assert.equal(isCNMakeupWorkday("2026-02-14"), true);
        assert.equal(isCNWorkday("2026-02-14"), true);
        assert.equal(isCNWorkday("2026-02-21"), false);
        assert.equal(isCNWorkday("2026-02-24"), true);
        assert.equal(isCNWorkday("2026-03-07"), false);

        // 2027 春节：2/5–2/13 放假，1/31（周日）、2/14（周日）调休上班
        assert.equal(isCNHoliday("2027-02-08"), true);
        assert.equal(isCNWorkday("2027-01-31"), true);
        assert.equal(isCNWorkday("2027-02-14"), true);
        assert.equal(isCNWorkday("2027-02-15"), true);
        assert.equal(isCNWorkday("2027-02-06"), false);

        // 2026 国庆：10/1–10/7 放假，10/10 调休上班
        assert.equal(isCNHoliday("2026-10-01"), true);
        assert.equal(isCNWorkday("2026-10-10"), true);
        assert.equal(isCNWorkday("2026-10-08"), true);
    });

    it("年度范围外的工作日回退为周一至周五，且不视作节假日", () => {
        assert.equal(isCNHoliday("2030-10-01"), false);
        assert.equal(isCNWorkday("2030-10-01"), true);
        assert.equal(isCNWorkday("2030-10-05"), false);
    });
});

describe("工作日、跳过节假日与每月最后一天重复规则", () => {
    it("工作日按法定工作日安排，包含调休周末，跳过法定假日", () => {
        const rule = normalizeRepeat({freq: "workday", interval: 5}, "2026-02-10");
        assert.deepEqual(rule, {freq: "workday", interval: 1});
        if (!rule) return;

        assert.equal(isScheduledOn(rule, "2026-02-13", "2026-02-10"), true);
        assert.equal(isScheduledOn(rule, "2026-02-14", "2026-02-10"), true);
        assert.equal(isScheduledOn(rule, "2026-02-16", "2026-02-10"), false);
        assert.equal(isScheduledOn(rule, "2026-02-24", "2026-02-10"), true);
        assert.equal(isScheduledOn(rule, "2026-02-09", "2026-02-10"), false);
        assert.equal(nextOccurrence(rule, "2026-02-13", "2026-02-10"), "2026-02-14");
        assert.equal(nextOccurrence(rule, "2026-02-14", "2026-02-10"), "2026-02-24");
        assert.equal(prevOccurrence(rule, "2026-02-24", "2026-02-10"), "2026-02-14");
        assert.deepEqual(occurrencesBetween(rule, "2026-02-10", "2026-02-10", "2026-02-24"), [
            "2026-02-10", "2026-02-11", "2026-02-12", "2026-02-13", "2026-02-14", "2026-02-24",
        ]);
    });

    it("普通重复规则勾选跳过后跳过法定节假日", () => {
        const daily = normalizeRepeat({freq: "daily", interval: 1, skipHolidays: true}, "2026-02-14");
        assert.deepEqual(daily, {freq: "daily", interval: 1, skipHolidays: true});
        if (!daily) return;
        assert.equal(isScheduledOn(daily, "2026-02-14", "2026-02-14"), true);
        assert.equal(isScheduledOn(daily, "2026-02-15", "2026-02-14"), false);
        assert.equal(isScheduledOn(daily, "2026-02-23", "2026-02-14"), false);
        assert.equal(isScheduledOn(daily, "2026-02-24", "2026-02-14"), true);
        assert.equal(nextOccurrence(daily, "2026-02-14", "2026-02-14"), "2026-02-24");

        const weekly = normalizeRepeat({freq: "weekly", interval: 1, weekdays: [1, 2, 3, 4, 5], skipHolidays: true}, "2026-02-10");
        if (!weekly) return;
        assert.equal(isScheduledOn(weekly, "2026-02-16", "2026-02-10"), false);
        assert.equal(isScheduledOn(weekly, "2026-02-24", "2026-02-10"), true);
        // 每周规则不会自动把调休周末变成打卡日；要按法定工作日请选择 workday
        assert.equal(isScheduledOn(weekly, "2026-02-14", "2026-02-10"), false);

        const monthly = normalizeRepeat({freq: "monthly", interval: 1, day: 1, skipHolidays: true}, "2026-09-01");
        if (!monthly) return;
        assert.equal(isScheduledOn(monthly, "2026-10-01", "2026-09-01"), false);
        assert.equal(nextOccurrence(monthly, "2026-09-01", "2026-09-01"), "2026-11-01");
    });

    it("每月 31 日等价于每月最后一天，小月落到月末，支持每 N 个月", () => {
        const last = normalizeRepeat({freq: "monthly", interval: 1, day: 31}, "2026-01-31");
        assert.deepEqual(last, {freq: "monthly", interval: 1, day: 31});
        if (!last) return;
        assert.equal(nextOccurrence(last, "2027-01-31", "2026-01-31"), "2027-02-28");
        assert.equal(nextOccurrence(last, "2028-01-31", "2026-01-31"), "2028-02-29");
        assert.equal(isScheduledOn(last, "2027-04-30", "2026-01-31"), true);
        assert.equal(isScheduledOn(last, "2027-04-29", "2026-01-31"), false);
        const t = (_key: string, fallback: string) => fallback;
        assert.equal(repeatText(last, t), "每月最后一天");
        assert.equal(repeatText({freq: "monthly", interval: 2, day: 31}, t), "每 2 个月 · 最后一天");
        assert.equal(repeatText({freq: "daily", interval: 1, skipHolidays: true}, t), "每天 · 跳过节假日");
        assert.equal(repeatText({freq: "workday", interval: 1}, t), "每个工作日");
    });

    it("工作日与跳过节假日会影响统计的应打卡天数", () => {
        const workday = {freq: "workday" as const, interval: 1};
        const stat = rangeStats(workday, "2026-02-10", new Set(["2026-02-10", "2026-02-14"]), "2026-02-10", "2026-02-24");
        assert.deepEqual(stat, {done: 2, expected: 6});

        const dailySkip = {freq: "daily" as const, interval: 1, skipHolidays: true};
        const holidayStat = rangeStats(dailySkip, "2026-02-14", new Set(["2026-02-14"]), "2026-02-14", "2026-02-24");
        assert.deepEqual(holidayStat, {done: 1, expected: 2});
    });

    it("按次数规则忽略 skipHolidays，工作日不保留该字段", () => {
        assert.deepEqual(normalizeRepeat({freq: "weeklyCount", count: 3, skipHolidays: true}, "2026-12-20"), {
            freq: "weeklyCount",
            interval: 1,
            count: 3,
        });
        assert.deepEqual(normalizeRepeat({freq: "workday", skipHolidays: true}, "2026-12-20"), {
            freq: "workday",
            interval: 1,
        });
    });
});

describe("习惯补卡", () => {
    it("给过去的日程日补卡，写入 history 与 backfill 日志", () => {
        const habit = makeHabit();
        assert.equal(isBackfillableHabitDate(habit, "2026-12-30", TODAY), true);
        const next = backfillHabit(habit, "2026-12-30", TODAY);
        assert.notEqual(next, habit);
        assert.deepEqual(next.history, ["2026-12-30"]);
        assert.equal(next.log?.at(-1)?.op, "backfill");
        assert.equal(next.log?.at(-1)?.d, TODAY);
        assert.equal(next.log?.at(-1)?.from, "2026-12-30");
        assert.equal(logText(next.log!.at(-1)!, (_key, fallback) => fallback), "补卡 12-30");
        assert.equal(habit.history?.length ?? 0, 0, "不修改原对象");
    });

    it("拒绝今天、未来、创建前、已打卡与非日程日期", () => {
        const daily = makeHabit();
        assert.equal(isBackfillableHabitDate(daily, TODAY, TODAY), false);
        assert.equal(isBackfillableHabitDate(daily, "2027-01-01", TODAY), false);
        assert.equal(isBackfillableHabitDate(daily, "2026-12-19", TODAY), false);
        assert.equal(backfillHabit(daily, "2026-12-19", TODAY), daily);
        const checked = makeHabit({history: ["2026-12-30"]});
        assert.equal(isBackfillableHabitDate(checked, "2026-12-30", TODAY), false);
        assert.equal(backfillHabit(checked, "2026-12-30", TODAY), checked);

        const weekly = makeHabit({repeat: {freq: "weekly", interval: 1, weekdays: [1, 3]}});
        // 2026-12-29 周二不在周一/周三日程内；2026-12-28 周一可以补
        assert.equal(isBackfillableHabitDate(weekly, "2026-12-29", TODAY), false);
        assert.equal(isBackfillableHabitDate(weekly, "2026-12-28", TODAY), true);
    });

    it("跳过节假日与工作日规则下，只允许补有安排的法定工作日", () => {
        const skipDaily = makeHabit({created: "2026-09-01", repeat: {freq: "daily", interval: 1, skipHolidays: true}});
        assert.equal(isBackfillableHabitDate(skipDaily, "2026-10-01", "2026-10-10"), false);
        assert.equal(isBackfillableHabitDate(skipDaily, "2026-10-08", "2026-10-10"), true);

        const workdayHabit = makeHabit({created: "2026-02-10", repeat: {freq: "workday", interval: 1}});
        assert.equal(isBackfillableHabitDate(workdayHabit, "2026-02-14", "2026-02-25"), true);
        assert.equal(isBackfillableHabitDate(workdayHabit, "2026-02-16", "2026-02-25"), false);
        assert.equal(isBackfillableHabitDate(workdayHabit, "2026-02-21", "2026-02-25"), false);
        assert.equal(isBackfillableHabitDate(workdayHabit, "2026-02-24", "2026-02-25"), true);
    });

    it("暂停日不可补卡；跳过日补卡会同时移除跳过标记", () => {
        const paused = makeHabit({pauses: [{start: "2026-12-25", end: "2026-12-28"}]});
        assert.equal(isBackfillableHabitDate(paused, "2026-12-26", TODAY), false);
        const skipped = makeHabit({skips: ["2026-12-30"]});
        const next = backfillHabit(skipped, "2026-12-30", TODAY);
        assert.deepEqual(next.history, ["2026-12-30"]);
        assert.equal(next.skips?.includes("2026-12-30") ?? false, false);
    });

    it("数量型习惯补卡按目标值补满并记录数值", () => {
        const habit = makeHabit({quantity: {target: 8, unit: "杯"}});
        const next = backfillHabit(habit, "2026-12-30", TODAY);
        assert.deepEqual(next.history, ["2026-12-30"]);
        assert.equal(next.values?.["2026-12-30"], 8);
        assert.equal(next.log?.at(-1)?.op, "backfill");
        assert.equal(next.log?.at(-1)?.to, "8");
        assert.equal(logText(next.log!.at(-1)!, (_key, fallback) => fallback), "补卡 12-30：8");
    });

    it("按次数习惯（每周 N 次）可在任意过去非暂停日补卡", () => {
        const habit = makeHabit({repeat: {freq: "weeklyCount", interval: 1, count: 3}});
        assert.equal(isBackfillableHabitDate(habit, "2026-12-29", TODAY), true);
        const next = backfillHabit(habit, "2026-12-29", TODAY);
        assert.deepEqual(next.history, ["2026-12-29"]);
    });

    it("最近可补日期按由近到远返回，跳过已打卡与非日程日", () => {
        const checked = makeHabit({history: ["2026-12-30", "2026-12-29"]});
        assert.deepEqual(recentBackfillableHabitDates(checked, TODAY, 3), [
            "2026-12-28",
            "2026-12-27",
            "2026-12-26",
        ]);
        const weekly = makeHabit({created: "2026-12-01", repeat: {freq: "weekly", interval: 1, weekdays: [1, 3]}});
        assert.deepEqual(recentBackfillableHabitDates(weekly, TODAY, 2), [
            "2026-12-30",
            "2026-12-28",
        ]);
        const task = normalizeData({kind: "task", title: "任务", created: "2026-12-20"}, "task", TODAY);
        assert.deepEqual(recentBackfillableHabitDates(task, TODAY, 3), []);
    });

    it("普通任务不支持补卡", () => {
        const task = normalizeData({kind: "task", title: "任务", created: "2026-12-20"}, "task", TODAY);
        assert.equal(isBackfillableHabitDate(task, "2026-12-30", TODAY), false);
        assert.equal(backfillHabit(task, "2026-12-30", TODAY), task);
    });
});
