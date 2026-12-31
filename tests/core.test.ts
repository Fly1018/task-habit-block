import assert from "node:assert/strict";
import {describe, it} from "node:test";
import {
    addDays,
    addMonthsISO,
    daysInMonth,
    diffDays,
    isValidISO,
    maxISO,
    startOfWeek,
    todayISO,
    weekdayISO,
} from "../src/core/date";
import {
    extractPluginData,
    normalizeData,
    normalizeLog,
    normalizeRepeat,
    normalizeSubtasks,
    normalizeTags,
    parseBlockContent,
    serializeData,
    type ThData,
    type ThRepeat,
} from "../src/core/model";
import {isScheduledOn, nextOccurrence, occurrencesBetween, prevOccurrence} from "../src/core/recurrence";
import {bestStreak, currentStreak, currentWeek, heatmapWeeks, monthRange, rangeStats} from "../src/core/stats";
import {
    addSubtask,
    applyPatch,
    formatTagsInput,
    isChecked,
    isHabitPaused,
    isTaskCancelled,
    isTaskPending,
    parseTagsInput,
    pauseHabit,
    postponeTask,
    removeSubtask,
    resumeHabit,
    setKind,
    setTaskStatus,
    skipCurrent,
    subtaskOverdueCount,
    subtaskProgress,
    subtasksAllDone,
    taskStatus,
    toggleCheck,
    togglePause,
    toggleSkipToday,
    toggleSubtask,
} from "../src/core/actions";
import {
    blockTypeFromInfo,
    buildBlockMarkdown,
    buildTaskViewBlockMarkdown,
    decodeBlockInfo,
    encodeBlockInfo,
    rawBlockTypeFromInfo,
} from "../src/core/markdown";

const TODAY = "2026-12-28"; // 周一

describe("日期工具", () => {
    it("校验 ISO 日期", () => {
        assert.equal(isValidISO("2026-12-28"), true);
        assert.equal(isValidISO("2024-02-29"), true);
        assert.equal(isValidISO("2026-02-29"), false);
        assert.equal(isValidISO("2026-13-01"), false);
        assert.equal(isValidISO("2026-1-1"), false);
        assert.equal(isValidISO(20261228), false);
    });

    it("跨年加减与天数差", () => {
        assert.equal(addDays("2026-12-31", 1), "2027-01-01");
        assert.equal(addDays("2027-01-01", -1), "2026-12-31");
        assert.equal(diffDays("2027-01-04", "2026-12-28"), 7);
        assert.equal(diffDays("2026-12-28", "2027-01-04"), -7);
    });

    it("ISO 星期与所在周周一", () => {
        assert.equal(weekdayISO("2026-12-28"), 1);
        assert.equal(weekdayISO("2027-01-03"), 7);
        assert.equal(startOfWeek("2027-01-01"), "2026-12-28");
        assert.equal(startOfWeek("2026-12-28"), "2026-12-28");
    });

    it("每月天数与今天格式", () => {
        assert.equal(daysInMonth(2024, 2), 29);
        assert.equal(daysInMonth(2026, 2), 28);
        assert.equal(daysInMonth(2026, 12), 31);
        assert.match(todayISO(new Date(2026, 11, 28, 23, 59)), /^2026-12-28$/);
        assert.equal(maxISO("2026-12-01", "2026-12-28"), "2026-12-28");
    });
});

describe("数据模型归一化", () => {
    it("重复规则：间隔钳制、周几排序去重、缺省回落锚点", () => {
        assert.deepEqual(normalizeRepeat({freq: "daily", interval: 0}, TODAY), {freq: "daily", interval: 1});
        assert.deepEqual(normalizeRepeat({freq: "daily", interval: 5000}, TODAY), {freq: "daily", interval: 999});
        assert.deepEqual(normalizeRepeat({freq: "daily", interval: 2.9}, TODAY), {freq: "daily", interval: 2});
        assert.deepEqual(
            normalizeRepeat({freq: "weekly", interval: 1, weekdays: [5, 1, 3, 3, 9, "x"]}, TODAY),
            {freq: "weekly", interval: 1, weekdays: [1, 3, 5]},
        );
        assert.deepEqual(normalizeRepeat({freq: "weekly", interval: 1, weekdays: []}, "2026-12-30"), {
            freq: "weekly",
            interval: 1,
            weekdays: [3],
        });
        assert.deepEqual(normalizeRepeat({freq: "monthly", interval: 1}, "2026-12-05"), {
            freq: "monthly",
            interval: 1,
            day: 5,
        });
        assert.deepEqual(normalizeRepeat({freq: "monthly", interval: 1, day: 40}, "2026-12-05"), {
            freq: "monthly",
            interval: 1,
            day: 5,
        });
        assert.equal(normalizeRepeat({freq: "quarterly"}, TODAY), null);
        assert.equal(normalizeRepeat(null, TODAY), null);
    });

    it("标签清洗与去重", () => {
        assert.deepEqual(normalizeTags([" 工作 ", "#健康", "", "#", "工作", 3, "##运动#"]), ["工作", "健康", "运动#"]);
        assert.deepEqual(normalizeTags("工作"), []);
    });

    it("子任务清洗、去空标题、重复 id 重新生成", () => {
        let seq = 0;
        const makeId = () => `new${++seq}`;
        const list = normalizeSubtasks([
            {id: "a", title: " 甲 ", done: 1},
            {id: "a", title: "乙"},
            {title: "丙"},
            {id: "x", title: "   "},
            null,
        ], makeId);
        assert.deepEqual(list, [
            {id: "a", title: "甲", done: true},
            {id: "new1", title: "乙", done: false},
            {id: "new2", title: "丙", done: false},
        ]);
    });

    it("子任务独立设置：保留并清洗截止日期、优先级、预计耗时、标签与备注", () => {
        const list = normalizeSubtasks([
            {
                id: "a",
                title: " 设计首页 ",
                done: false,
                due: "2026-12-30",
                priority: 3,
                estimate: 45,
                tags: [" 工作 ", "#汇报", "工作", ""],
                notes: " 先对齐信息层级 ",
            },
            {
                id: "b",
                title: "异常值回退",
                done: true,
                due: "2026-02-30",
                priority: 9,
                estimate: -20,
                tags: "不是数组",
                notes: "   ",
            },
            {
                id: "c",
                title: "边界截断",
                due: "bad",
                priority: 0,
                estimate: 9999,
                tags: ["#"],
                notes: ` ${"长".repeat(1200)} `,
            },
        ]);
        assert.deepEqual(list[0], {
            id: "a",
            title: "设计首页",
            done: false,
            due: "2026-12-30",
            priority: 3,
            estimate: 45,
            tags: ["工作", "汇报"],
            notes: "先对齐信息层级",
        });
        assert.deepEqual(list[1], {id: "b", title: "异常值回退", done: true});
        assert.equal(list[2].estimate, 1440);
        assert.equal(list[2].notes?.length, 1000);
        assert.equal("due" in list[2], false);
        assert.equal("priority" in list[2], false);
        assert.equal("tags" in list[2], false);
    });

    it("习惯缺省为每天重复；任务保留 done 语义", () => {
        const habit = normalizeData({kind: "habit", title: "喝水"}, "habit", TODAY);
        assert.deepEqual(habit.repeat, {freq: "daily", interval: 1});
        assert.equal(habit.done, undefined);
        assert.equal(habit.priority, undefined);

        const task = normalizeData({kind: "task", title: " 写周报 ", done: true, doneAt: TODAY, priority: 9, due: "bad"}, "task", TODAY);
        assert.equal(task.title, "写周报");
        assert.equal(task.done, true);
        assert.equal(task.doneAt, TODAY);
        assert.equal(task.priority, 0);
        assert.equal(task.due, undefined);
        assert.equal(task.repeat, null);
    });

    it("重复任务始终 done=false，保留 prevDue / doneAt；历史去重排序", () => {
        const task = normalizeData({
            kind: "task",
            title: "周会",
            done: true,
            due: "2027-01-04",
            prevDue: "2026-12-28",
            doneAt: "2026-12-28",
            repeat: {freq: "weekly", interval: 1, weekdays: [1]},
            history: ["2026-12-28", "2026-12-21", "bad", "2026-12-28"],
            created: "2026-12-01",
        }, "task", TODAY);
        assert.equal(task.done, false);
        assert.equal(task.due, "2027-01-04");
        assert.equal(task.prevDue, "2026-12-28");
        assert.equal(task.doneAt, "2026-12-28");
        assert.deepEqual(task.history, ["2026-12-21", "2026-12-28"]);
        assert.equal(task.created, "2026-12-01");
    });

    it("解析块内容：空内容合法、非法 JSON 容错并截断标题", () => {
        const empty = parseBlockContent("", "habit", TODAY);
        assert.equal(empty.valid, true);
        assert.equal(empty.data.kind, "habit");
        assert.deepEqual(empty.data.repeat, {freq: "daily", interval: 1});

        const bad = parseBlockContent("{oops", "task", TODAY);
        assert.equal(bad.valid, false);
        assert.equal(bad.data.kind, "task");

        const longText = "x".repeat(80);
        const truncated = parseBlockContent(longText, "task", TODAY);
        assert.equal(truncated.valid, false);
        assert.equal(truncated.data.title.length, 61);

        const noKind = parseBlockContent('{"title":"缺 kind"}', "habit", TODAY);
        assert.equal(noKind.valid, false);
        assert.equal(noKind.data.kind, "habit");

        const arr = parseBlockContent("[1,2]", "task", TODAY);
        assert.equal(arr.valid, false);
    });

    it("从 SQL content 识别本插件数据", () => {
        const data = parseBlockContent("", "task", TODAY).data;
        const json = serializeData({...data, title: "写周报", due: TODAY}, TODAY);
        const extracted = extractPluginData(json, TODAY);
        assert.ok(extracted);
        assert.equal(extracted?.title, "写周报");
        assert.equal(extracted?.due, TODAY);

        assert.equal(extractPluginData('{"foo":1}', TODAY), null);
        assert.equal(extractPluginData("纯文本", TODAY), null);
        assert.equal(extractPluginData("", TODAY), null);
        assert.equal(extractPluginData("[1]", TODAY), null);
    });

    it("序列化结果为单行 JSON 且可往返", () => {
        const data = normalizeData({
            kind: "task",
            title: "多行\n标题",
            due: TODAY,
            tags: ["a", "b"],
            subtasks: [{id: "s1", title: "子项", done: false}],
            priority: 2,
            created: "2026-12-01",
        }, "task", TODAY);
        const text = serializeData(data, TODAY);
        assert.equal(text.includes("\n"), false);
        const back = parseBlockContent(text, "task", TODAY);
        assert.equal(back.valid, true);
        assert.deepEqual(back.data, data);
    });
});

describe("重复规则", () => {
    it("每 N 天：以锚点为相位，早于锚点不算", () => {
        const rule: ThRepeat = {freq: "daily", interval: 3};
        assert.equal(isScheduledOn(rule, "2026-11-30", "2026-12-01"), false);
        assert.equal(isScheduledOn(rule, "2026-12-01", "2026-12-01"), true);
        assert.equal(isScheduledOn(rule, "2026-12-03", "2026-12-01"), false);
        assert.equal(isScheduledOn(rule, "2026-12-04", "2026-12-01"), true);
        assert.equal(nextOccurrence({freq: "daily", interval: 2}, "2026-12-28", "2026-12-01"), "2026-12-29");
    });

    it("每周：指定周几 + 每 N 周相位", () => {
        const rule: ThRepeat = {freq: "weekly", interval: 1, weekdays: [1, 3, 5]};
        assert.equal(isScheduledOn(rule, "2026-12-28", TODAY), true);
        assert.equal(isScheduledOn(rule, "2026-12-29", TODAY), false);
        assert.equal(isScheduledOn(rule, "2026-12-30", TODAY), true);
        assert.equal(nextOccurrence(rule, "2026-12-28", TODAY), "2026-12-30");
        assert.equal(nextOccurrence(rule, "2027-01-01", TODAY), "2027-01-04");
        assert.equal(prevOccurrence(rule, "2026-12-29", TODAY), "2026-12-28");
        assert.equal(prevOccurrence(rule, "2026-12-28", TODAY), null);
        assert.equal(prevOccurrence(rule, "2026-12-01", TODAY), null);

        const biweekly: ThRepeat = {freq: "weekly", interval: 2, weekdays: [1]};
        assert.equal(isScheduledOn(biweekly, "2026-12-28", TODAY), true);
        assert.equal(isScheduledOn(biweekly, "2027-01-04", TODAY), false);
        assert.equal(isScheduledOn(biweekly, "2027-01-11", TODAY), true);
        assert.equal(isScheduledOn(biweekly, "2026-12-14", TODAY), false);
    });

    it("每月：小月压到当月最后一天，支持每 N 个月", () => {
        const rule: ThRepeat = {freq: "monthly", interval: 1, day: 31};
        assert.equal(isScheduledOn(rule, "2026-01-31", "2026-01-31"), true);
        assert.equal(isScheduledOn(rule, "2026-02-27", "2026-01-31"), false);
        assert.equal(isScheduledOn(rule, "2026-02-28", "2026-01-31"), true);
        assert.equal(isScheduledOn(rule, "2026-04-30", "2026-01-31"), true);
        assert.equal(nextOccurrence(rule, "2026-01-31", "2026-01-31"), "2026-02-28");
        assert.equal(nextOccurrence(rule, "2026-02-28", "2026-01-31"), "2026-03-31");
        assert.equal(prevOccurrence(rule, "2026-03-15", "2026-01-31"), "2026-02-28");
        assert.equal(prevOccurrence(rule, "2026-01-31", "2026-01-31"), null);

        const bimonthly: ThRepeat = {freq: "monthly", interval: 2, day: 31};
        assert.equal(isScheduledOn(bimonthly, "2026-02-28", "2026-01-31"), false);
        assert.equal(isScheduledOn(bimonthly, "2026-03-31", "2026-01-31"), true);
        assert.equal(isScheduledOn(bimonthly, "2026-04-30", "2026-01-31"), false);
        assert.equal(isScheduledOn(bimonthly, "2026-05-31", "2026-01-31"), true);
    });

    it("区间内全部日程日", () => {
        const rule: ThRepeat = {freq: "weekly", interval: 1, weekdays: [1, 3]};
        assert.deepEqual(occurrencesBetween(rule, TODAY, TODAY, "2027-01-10"), [
            "2026-12-28",
            "2026-12-30",
            "2027-01-04",
            "2027-01-06",
        ]);
        assert.deepEqual(occurrencesBetween(rule, "2027-01-01", "2026-12-28", "2026-12-31"), []);
        assert.deepEqual(occurrencesBetween({freq: "daily", interval: 1}, TODAY, "2026-12-27", "2026-12-29"), [
            "2026-12-28",
            "2026-12-29",
        ]);
    });
});

describe("连续与统计", () => {
    const daily: ThRepeat = {freq: "daily", interval: 1};

    it("每天：今天已打卡 + 历史连续", () => {
        const history = new Set(["2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28"]);
        assert.equal(currentStreak(daily, "2026-12-01", history, "2026-12-28"), 4);
    });

    it("每天：今天还没打卡不算断", () => {
        const history = new Set(["2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28"]);
        assert.equal(currentStreak(daily, "2026-12-01", history, "2026-12-29"), 4);
    });

    it("每天：昨天也没打卡则断连", () => {
        const history = new Set(["2026-12-25", "2026-12-26", "2026-12-27"]);
        assert.equal(currentStreak(daily, "2026-12-01", history, "2026-12-29"), 0);
    });

    it("每周一三五：非日程日顺延到上一个日程日", () => {
        const rule: ThRepeat = {freq: "weekly", interval: 1, weekdays: [1, 3, 5]};
        const history = new Set(["2026-12-28", "2026-12-30", "2027-01-01"]);
        // 周四 12-31：最近一个日程日是周三 12-30（周五 01-01 还未到）
        assert.equal(currentStreak(rule, "2026-12-02", history, "2026-12-31"), 2);
        assert.equal(currentStreak(rule, "2026-12-02", history, "2026-12-30"), 2);
        assert.equal(currentStreak(rule, "2026-12-02", history, "2027-01-01"), 3);
        assert.equal(currentStreak(rule, "2026-12-02", history, "2027-01-02"), 3);
        // 2027-01-04 周一，今天还没打卡不算断 → 顺延到上周五
        assert.equal(currentStreak(rule, "2026-12-02", history, "2027-01-04"), 3);
        // 到了周二，周一缺卡 → 断
        assert.equal(currentStreak(rule, "2026-12-02", history, "2027-01-05"), 0);
        // 缺了周五 2027-01-01：周六看上周五 → 0
        assert.equal(currentStreak(rule, "2026-12-02", new Set(["2026-12-28", "2026-12-30"]), "2027-01-02"), 0);
    });

    it("最佳连续：今天未打卡不截断进行中的连续", () => {
        const history = new Set([
            "2026-12-01", "2026-12-02", "2026-12-03",
            "2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08",
            "2026-12-27",
        ]);
        assert.equal(bestStreak(daily, "2026-12-01", history, "2026-12-28"), 4);
        assert.equal(bestStreak(daily, "2026-12-01", new Set(), "2026-12-28"), 0);
    });

    it("范围统计与本月/本周", () => {
        const history = new Set(["2026-12-01", "2026-12-02", "2026-12-05"]);
        assert.deepEqual(rangeStats(daily, "2026-12-01", history, "2026-12-01", "2026-12-05"), {done: 3, expected: 5});
        // 每 2 天：日程为 12-01 / 12-03 / 12-05，其中 12-01、12-05 已打卡
        assert.deepEqual(rangeStats({freq: "daily", interval: 2}, "2026-12-01", history, "2026-12-01", "2026-12-05"), {
            done: 2,
            expected: 3,
        });
        assert.deepEqual(monthRange("2026-02-10"), ["2026-02-01", "2026-02-28"]);
        assert.deepEqual(monthRange("2024-02-10"), ["2024-02-01", "2024-02-29"]);
        assert.deepEqual(currentWeek("2026-12-31"), [
            "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31",
            "2027-01-01", "2027-01-02", "2027-01-03",
        ]);
    });

    it("热力图：12 列 × 7 格，末列周日结束，未来日标记", () => {
        const weeks = heatmapWeeks("2026-12-31", 12);
        assert.equal(weeks.length, 12);
        assert.ok(weeks.every((col) => col.length === 7));
        assert.equal(weeks[0][0].date, "2026-10-12");
        assert.equal(weeks[11][6].date, "2027-01-03");
        assert.equal(weeks[11][3].date, "2026-12-31");
        assert.equal(weeks[11][3].future, false);
        assert.equal(weeks[11][4].future, true);
        const flat = weeks.flat();
        assert.equal(flat.length, 84);
        assert.equal(flat.filter((cell) => cell.future).length, 3);
    });
});

describe("打卡与编辑操作", () => {
    const make = (over: Partial<ThData>): ThData => normalizeData({
        v: 1,
        kind: "task",
        title: "样例",
        created: "2026-12-01",
        ...over,
    }, (over.kind as ThData["kind"]) ?? "task", TODAY);

    it("一次性任务：完成/取消并记录完成日", () => {
        const task = make({kind: "task", due: TODAY});
        assert.equal(isChecked(task, TODAY), false);
        assert.equal(isTaskPending(task, TODAY), true);
        const done = toggleCheck(task, TODAY);
        assert.equal(done.done, true);
        assert.equal(done.doneAt, TODAY);
        assert.equal(isChecked(done, TODAY), true);
        assert.equal(isTaskPending(done, TODAY), false);
        const undone = toggleCheck(done, TODAY);
        assert.equal(undone.done, false);
        assert.equal(undone.doneAt, undefined);
    });

    it("习惯：打卡与取消只改 history", () => {
        const habit = make({kind: "habit", repeat: {freq: "daily", interval: 1}});
        assert.equal(isChecked(habit, TODAY), false);
        assert.equal(isTaskPending(habit, TODAY), false);
        const checked = toggleCheck(habit, TODAY);
        assert.deepEqual(checked.history, [TODAY]);
        assert.equal(checked.done, undefined);
        assert.equal(isChecked(checked, TODAY), true);
        assert.equal(isChecked(checked, "2026-12-29"), false);
        const unchecked = toggleCheck(checked, TODAY);
        assert.equal(unchecked.history, undefined);
        assert.equal(isChecked(unchecked, TODAY), false);
    });

    it("重复任务：完成推进到下一次并记录 prevDue，取消可还原", () => {
        const task = make({
            kind: "task",
            due: TODAY,
            repeat: {freq: "weekly", interval: 1, weekdays: [1]},
        });
        const done = toggleCheck(task, TODAY);
        assert.deepEqual(done.history, [TODAY]);
        assert.equal(done.doneAt, TODAY);
        assert.equal(done.prevDue, TODAY);
        assert.equal(done.due, "2027-01-04");
        assert.equal(done.done, false);
        assert.equal(isChecked(done, TODAY), true);
        assert.equal(isTaskPending(done, TODAY), false);

        const undone = toggleCheck(done, TODAY);
        assert.equal(undone.history, undefined);
        assert.equal(undone.due, TODAY);
        assert.equal(undone.prevDue, undefined);
        assert.equal(undone.doneAt, undefined);
    });

    it("重复任务：逾期完成从今天起算下一次，prevDue 保留原到期日", () => {
        const task = make({
            kind: "task",
            due: "2026-12-21",
            repeat: {freq: "weekly", interval: 1, weekdays: [1]},
        });
        const done = toggleCheck(task, TODAY);
        assert.equal(done.prevDue, "2026-12-21");
        assert.equal(done.due, "2027-01-04");
    });

    it("重复任务：每 3 天从锚点保持相位", () => {
        const task = make({
            kind: "task",
            due: TODAY,
            repeat: {freq: "daily", interval: 3},
        });
        const done = toggleCheck(task, TODAY);
        assert.equal(done.due, "2026-12-31");
    });

    it("类型切换：任务→习惯清掉任务字段，习惯→任务保留重复规则", () => {
        const task = make({
            kind: "task",
            due: "2027-01-10",
            priority: 3,
            repeat: {freq: "weekly", interval: 1, weekdays: [1, 5]},
            history: [TODAY],
        });
        const habit = setKind(task, "habit", TODAY);
        assert.equal(habit.kind, "habit");
        assert.equal(habit.due, undefined);
        assert.equal(habit.priority, undefined);
        assert.equal(habit.done, undefined);
        assert.deepEqual(habit.repeat, {freq: "weekly", interval: 1, weekdays: [1, 5]});
        assert.deepEqual(habit.history, [TODAY]);

        const plainHabit = setKind(make({kind: "habit"}), "habit", TODAY);
        assert.equal(plainHabit.kind, "habit");

        const back = setKind(make({kind: "habit"}), "task", TODAY);
        assert.equal(back.kind, "task");
        assert.equal(back.done, false);
        assert.equal(back.priority, 0);
        assert.deepEqual(back.repeat, {freq: "daily", interval: 1});
        assert.equal(back.due, undefined);

        const plainTask = setKind({...make({kind: "habit"}), repeat: null} as ThData, "task", TODAY);
        assert.equal(plainTask.repeat, null);
        assert.equal(plainTask.due, undefined);
        assert.equal(plainTask.done, false);
    });

    it("applyPatch：标题/截止/优先级/标签/子任务", () => {
        const data = make({kind: "task", due: TODAY});
        const next = applyPatch(data, {
            title: "  新标题  ",
            due: "2027-01-15",
            priority: 2,
            tags: ["工作", "#生活", "工作"],
            subtasks: [{id: "s1", title: "甲", done: false}],
        }, TODAY);
        assert.equal(next.title, "新标题");
        assert.equal(next.due, "2027-01-15");
        assert.equal(next.priority, 2);
        assert.deepEqual(next.tags, ["工作", "生活"]);
        assert.equal(next.subtasks?.length, 1);

        const cleared = applyPatch(next, {due: null, tags: [], subtasks: []}, TODAY);
        assert.equal(cleared.due, undefined);
        assert.equal(cleared.tags, undefined);
        assert.equal(cleared.subtasks, undefined);

        const badDue = applyPatch(next, {due: "2027-02-30"}, TODAY);
        assert.equal(badDue.due, undefined);

        const habit = applyPatch(make({kind: "habit"}), {priority: 3, title: "x"}, TODAY);
        assert.equal(habit.priority, undefined);

        const timed = applyPatch(next, {remindTime: "9:05"}, TODAY);
        assert.equal(timed.remindTime, "09:05");
        const clearedTime = applyPatch(timed, {remindTime: null}, TODAY);
        assert.equal(clearedTime.remindTime, undefined);
        const clearedDue = applyPatch(timed, {due: null}, TODAY);
        assert.equal(clearedDue.remindTime, undefined);
        const badTime = applyPatch(next, {remindTime: "25:00"}, TODAY);
        assert.equal(badTime.remindTime, undefined);
    });

    it("applyPatch：给普通任务开启重复会重置 done，关闭重复按今日是否打卡回填", () => {
        const doneTask = make({kind: "task", done: true, doneAt: TODAY, due: undefined});
        const repeating = applyPatch(doneTask, {repeat: {freq: "daily", interval: 1}}, TODAY);
        assert.equal(repeating.done, false);
        assert.equal(repeating.doneAt, undefined);
        assert.equal(repeating.due, TODAY);
        assert.deepEqual(repeating.repeat, {freq: "daily", interval: 1});

        const completedToday = toggleCheck(repeating, TODAY);
        assert.equal(completedToday.due, "2026-12-29");
        const backToPlain = applyPatch(completedToday, {repeat: null}, TODAY);
        assert.equal(backToPlain.repeat, null);
        assert.equal(backToPlain.done, true);
        assert.equal(backToPlain.doneAt, TODAY);
        assert.equal(backToPlain.prevDue, undefined);
        assert.equal(backToPlain.due, "2026-12-29");

        const completedYesterday = applyPatch({...completedToday, history: ["2026-12-27"]}, {repeat: null}, TODAY);
        assert.equal(completedYesterday.done, false);
        assert.equal(completedYesterday.doneAt, undefined);
    });

    it("标签输入解析与回显", () => {
        assert.deepEqual(parseTagsInput("工作，健康; #运动\n工作；"), ["工作", "健康", "运动"]);
        assert.deepEqual(parseTagsInput("   "), []);
        assert.equal(formatTagsInput(["工作", "健康"]), "工作, 健康");
        assert.equal(formatTagsInput(undefined), "");
    });

    it("子任务增删勾选与进度", () => {
        const base = make({kind: "task"});
        assert.equal(addSubtask(base, "   ", "s0", TODAY), base);
        let data = addSubtask(base, "  整理数据 ", "s1", TODAY);
        data = addSubtask(data, "写结论", "s2", TODAY);
        assert.deepEqual(subtaskProgress(data), {done: 0, total: 2});
        data = toggleSubtask(data, "s1", TODAY);
        assert.deepEqual(subtaskProgress(data), {done: 1, total: 2});
        assert.equal(data.subtasks?.find((item) => item.id === "s1")?.done, true);
        data = removeSubtask(data, "s1", TODAY);
        assert.deepEqual(data.subtasks?.map((item) => item.id), ["s2"]);
    });

    it("子任务独立设置：添加、补丁保存与逾期统计", () => {
        const base = make({kind: "task"});
        const withSettings = addSubtask(base, "画原型", "s1", TODAY, {
            due: "2026-12-27",
            priority: 2,
            estimate: 40,
            tags: ["设计", "汇报"],
            notes: "先出线框图",
        });
        assert.deepEqual(withSettings.subtasks?.[0], {
            id: "s1",
            title: "画原型",
            done: false,
            due: "2026-12-27",
            priority: 2,
            estimate: 40,
            tags: ["设计", "汇报"],
            notes: "先出线框图",
        });
        assert.equal(subtaskOverdueCount(withSettings, TODAY), 1);
        assert.equal(subtaskOverdueCount(toggleSubtask(withSettings, "s1", TODAY), TODAY), 0);

        const viaPatch = applyPatch(withSettings, {
            subtasks: [
                {id: "s1", title: "画原型", done: false, due: "2026-12-29", priority: 1, estimate: 15, tags: ["精简"], notes: "改到下周"},
                {id: "s2", title: "评审", done: false, due: "2026-12-27"},
            ],
        }, TODAY);
        assert.deepEqual(viaPatch.subtasks?.[0], {
            id: "s1",
            title: "画原型",
            done: false,
            due: "2026-12-29",
            priority: 1,
            estimate: 15,
            tags: ["精简"],
            notes: "改到下周",
        });
        assert.equal(subtaskOverdueCount(viaPatch, TODAY), 1);

        const cleared = applyPatch(viaPatch, {
            subtasks: [{id: "s1", title: "画原型", done: false}],
        }, TODAY);
        assert.deepEqual(cleared.subtasks, [{id: "s1", title: "画原型", done: false}]);
        assert.equal(subtaskOverdueCount(cleared, TODAY), 0);
    });

    it("子任务全部完成时自动完成一次性父任务", () => {
        const base = make({kind: "task", due: TODAY});
        assert.equal(subtasksAllDone(base), false);
        let data = addSubtask(base, "整理数据", "s1", TODAY);
        data = addSubtask(data, "写结论", "s2", TODAY);
        data = toggleSubtask(data, "s1", TODAY);
        assert.equal(data.status, "todo");
        assert.equal(data.done, false);
        assert.equal(data.doneAt, undefined);
        assert.equal(subtasksAllDone(data), false);

        data = toggleSubtask(data, "s2", TODAY);
        assert.equal(subtasksAllDone(data), true);
        assert.equal(data.status, "done");
        assert.equal(data.done, true);
        assert.equal(data.doneAt, TODAY);
        assert.equal(data.log?.at(-1)?.op, "complete");

        // 取消勾选某条子任务时，不会反向把已完成的父任务改回待办
        const reopened = toggleSubtask(data, "s2", TODAY);
        assert.equal(reopened.status, "done");
        assert.equal(reopened.subtasks?.find((item) => item.id === "s2")?.done, false);

        // 未知子任务 id 不会触发自动完成；已取消的父任务也不会被重新激活
        assert.equal(toggleSubtask(base, "missing", TODAY), base);
        const cancelled = setTaskStatus(base, "cancelled", TODAY);
        const cancelledWithSub = addSubtask(cancelled, "整理数据", "s1", TODAY);
        const afterToggle = toggleSubtask(cancelledWithSub, "s1", TODAY);
        assert.equal(afterToggle.status, "cancelled");
        assert.equal(afterToggle.subtasks?.[0].done, true);
    });

    it("子任务全部完成时自动完成重复任务的今天这一期", () => {
        const base = make({
            kind: "task",
            due: TODAY,
            repeat: {freq: "weekly", interval: 1, weekdays: [1]},
            subtasks: [
                {id: "s1", title: "整理数据", done: false},
                {id: "s2", title: "写结论", done: true},
            ],
        });
        const done = toggleSubtask(base, "s1", TODAY);
        assert.equal(isChecked(done, TODAY), true);
        assert.equal(done.doneAt, TODAY);
        assert.equal(done.prevDue, TODAY);
        assert.equal(done.due, "2027-01-04");
        assert.deepEqual(done.history, [TODAY]);
        assert.equal(done.log?.at(-1)?.op, "complete");
    });

    it("编辑器保存补丁时全部子任务完成也会自动完成父任务", () => {
        const base = make({kind: "task", due: TODAY});
        const allDone = [{id: "s1", title: "整理数据", done: true}];
        const patched = applyPatch(base, {status: "todo", subtasks: allDone}, TODAY);
        assert.equal(patched.status, "done");
        assert.equal(patched.done, true);
        assert.equal(patched.doneAt, TODAY);
        assert.equal(patched.log?.at(-1)?.op, "complete");

        // 已取消状态不应被全部子任务完成覆盖
        const cancelled = applyPatch(base, {status: "cancelled", subtasks: allDone}, TODAY);
        assert.equal(cancelled.status, "cancelled");
        assert.equal(cancelled.done, false);
        assert.equal(cancelled.log?.at(-1)?.op, "status");

        // 清空子任务不会误触发自动完成
        const noSubtasks = applyPatch(base, {subtasks: []}, TODAY);
        assert.equal(noSubtasks.status, "todo");

        // 重复任务通过补丁完成今天这一期并推进到下一次
        const repeatBase = make({
            kind: "task",
            due: TODAY,
            repeat: {freq: "weekly", interval: 1, weekdays: [1]},
        });
        const repeatPatch = applyPatch(repeatBase, {
            repeat: {freq: "weekly", interval: 1, weekdays: [1]},
            subtasks: allDone,
        }, TODAY);
        assert.deepEqual(repeatPatch.history, [TODAY]);
        assert.equal(repeatPatch.doneAt, TODAY);
        assert.equal(repeatPatch.due, "2027-01-04");
        assert.equal(repeatPatch.log?.at(-1)?.op, "complete");
    });
});

describe("P0：任务状态、延期、跳过、暂停、灵活周期与历史记录", () => {
    const make = (over: Partial<ThData>): ThData => normalizeData({
        v: 1,
        kind: "task",
        title: "样例",
        created: "2026-12-01",
        ...over,
    }, (over.kind as ThData["kind"]) ?? "task", TODAY);

    it("月份加减：小月自动压到月末", () => {
        assert.equal(addMonthsISO("2026-12-28", 1), "2027-01-28");
        assert.equal(addMonthsISO("2027-01-31", 1), "2027-02-28");
        assert.equal(addMonthsISO("2024-01-31", 1), "2024-02-29");
        assert.equal(addMonthsISO("2026-03-31", -1), "2026-02-28");
        assert.equal(addMonthsISO("2026-12-15", 2), "2027-02-15");
    });

    it("任务状态：待办/进行中/已完成/已取消，兼容旧 done 字段", () => {
        const base = make({kind: "task", due: TODAY});
        assert.equal(taskStatus(base), "todo");
        assert.equal(isChecked(base, TODAY), false);
        assert.equal(isTaskPending(base, TODAY), true);

        const doing = setTaskStatus(base, "doing", TODAY);
        assert.equal(doing.status, "doing");
        assert.equal(doing.done, false);
        assert.equal(isTaskPending(doing, TODAY), true);
        assert.equal(isChecked(doing, TODAY), false);
        assert.equal(doing.log?.at(-1)?.op, "status");
        assert.deepEqual([doing.log?.at(-1)?.from, doing.log?.at(-1)?.to], ["todo", "doing"]);

        assert.equal(setTaskStatus(doing, "doing", TODAY).log?.length, doing.log?.length);
        assert.equal(setTaskStatus(doing, "todo", TODAY).status, "todo");

        const cancelled = setTaskStatus(base, "cancelled", TODAY);
        assert.equal(cancelled.status, "cancelled");
        assert.equal(isTaskPending(cancelled, TODAY), false);
        assert.equal(isChecked(cancelled, TODAY), false);
        assert.equal(isTaskCancelled(cancelled), true);

        // 旧数据没有 status：按 done 推导，并在归一化时补上 status
        const legacy = normalizeData({kind: "task", title: "旧任务", done: true, doneAt: TODAY}, "task", TODAY);
        assert.equal(legacy.status, "done");
        assert.equal(legacy.done, true);
        assert.equal(legacy.doneAt, TODAY);

        // 勾选框把待办/进行中/已取消都切到已完成；再次点击回到待办
        const doneFromDoing = toggleCheck(doing, TODAY);
        assert.equal(doneFromDoing.status, "done");
        assert.equal(doneFromDoing.done, true);
        assert.equal(doneFromDoing.doneAt, TODAY);
        assert.equal(doneFromDoing.log?.at(-1)?.op, "complete");
        assert.equal(doneFromDoing.log?.at(-1)?.from, "doing");
        const reopened = toggleCheck(doneFromDoing, TODAY);
        assert.equal(reopened.status, "todo");
        assert.equal(reopened.done, false);
        assert.equal(reopened.doneAt, undefined);
        assert.equal(reopened.log?.at(-1)?.op, "uncomplete");
    });

    it("延期：逾期从今天起算，未来从原截止日起算，支持自定义日期并写日志", () => {
        const overdue = make({kind: "task", due: "2026-12-24"});
        const nextDay = postponeTask(overdue, "day", TODAY);
        assert.equal(nextDay.due, "2026-12-29");
        assert.deepEqual(nextDay.log?.at(-1), {d: TODAY, op: "postpone", from: "2026-12-24", to: "2026-12-29"});

        assert.equal(postponeTask(overdue, "week", TODAY).due, "2027-01-04");
        assert.equal(postponeTask(overdue, "month", TODAY).due, "2027-01-28");
        assert.equal(postponeTask(overdue, "2027-02-15", TODAY).due, "2027-02-15");

        const future = make({kind: "task", due: "2027-01-31"});
        assert.equal(postponeTask(future, "month", TODAY).due, "2027-02-28");

        const noDue = make({kind: "task"});
        assert.equal(postponeTask(noDue, "day", TODAY).due, "2026-12-29");

        const habit = make({kind: "habit", repeat: {freq: "daily", interval: 1}});
        assert.equal(postponeTask(habit, "day", TODAY), habit);

        const repeat = make({kind: "task", due: TODAY, repeat: {freq: "weekly", interval: 1, weekdays: [1, 4]}});
        const moved = postponeTask(repeat, "day", TODAY);
        assert.equal(moved.due, "2026-12-29");
        assert.deepEqual(moved.repeat, repeat.repeat);
        assert.equal(moved.prevDue, undefined);
    });

    it("重复任务跳过本次：不记打卡、到期日推进、写入 skips 与日志", () => {
        const repeat = make({kind: "task", due: TODAY, repeat: {freq: "weekly", interval: 1, weekdays: [1, 4]}});
        const skipped = skipCurrent(repeat, TODAY);
        assert.equal(skipped.due, "2026-12-31");
        assert.deepEqual(skipped.history, undefined);
        assert.deepEqual(skipped.skips, [TODAY]);
        assert.equal(isTaskPending(skipped, TODAY), true);
        assert.equal(isChecked(skipped, TODAY), false);
        assert.deepEqual(skipped.log?.at(-1), {d: TODAY, op: "skip", from: TODAY, to: "2026-12-31"});
        // 再点一次「跳过本次」会跳过下一期（12-31 → 2027-01-04）
        const skippedAgain = skipCurrent(skipped, TODAY);
        assert.equal(skippedAgain.due, "2027-01-04");
        assert.deepEqual(skippedAgain.skips, [TODAY, "2026-12-31"]);

        // 跳过之后今天仍可手动完成：移除当天的跳过记录并记入 history
        const done = toggleCheck(skipped, TODAY);
        assert.equal(done.history?.includes(TODAY), true);
        assert.equal(done.due, "2027-01-04");
        assert.equal(done.skips, undefined);
    });

    it("习惯跳过今日：可跳过/取消跳过并写日志", () => {
        const habit = make({kind: "habit", repeat: {freq: "daily", interval: 1}, history: [TODAY]});
        const skipped = toggleSkipToday(habit, TODAY);
        assert.deepEqual(skipped.skips, [TODAY]);
        assert.equal(skipped.history, undefined);
        assert.equal(skipped.log?.at(-1)?.op, "skip");
        const unskipped = toggleSkipToday(skipped, TODAY);
        assert.equal(unskipped.skips, undefined);
        assert.equal(unskipped.log?.at(-1)?.op, "unskip");
    });

    it("习惯连续/最佳/范围统计：跳过与暂停不算缺卡", () => {
        const daily: ThRepeat = {freq: "daily", interval: 1};
        const history = new Set(["2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27"]);
        // 12-28 跳过，12-29 还没打卡：不算断，连续 4 天
        assert.equal(currentStreak(daily, "2026-12-01", history, "2026-12-29"), 0);
        assert.equal(currentStreak(daily, "2026-12-01", history, "2026-12-29", {skips: ["2026-12-28"]}), 4);
        assert.equal(bestStreak(daily, "2026-12-01", history, "2026-12-29", {skips: ["2026-12-28"]}), 4);

        // 12-25 ~ 12-28 暂停，12-29 恢复
        const pauses = [{start: "2026-12-25", end: "2026-12-29"}];
        const h2 = new Set(["2026-12-22", "2026-12-23", "2026-12-24"]);
        assert.equal(currentStreak(daily, "2026-12-01", h2, "2026-12-29", {pauses}), 3);
        assert.equal(bestStreak(daily, "2026-12-01", h2, "2026-12-29", {pauses}), 3);
        assert.deepEqual(
            rangeStats(daily, "2026-12-01", h2, "2026-12-22", "2026-12-29", {pauses}),
            {done: 3, expected: 4},
        );
        assert.deepEqual(
            rangeStats(daily, "2026-12-01", history, "2026-12-24", "2026-12-29", {skips: ["2026-12-28"]}),
            {done: 4, expected: 5},
        );
    });

    it("习惯暂停/恢复：暂停中不可打卡，恢复当天起可打卡并记录日志", () => {
        const habit = make({kind: "habit", repeat: {freq: "daily", interval: 1}});
        const paused = pauseHabit(habit, TODAY);
        assert.equal(isHabitPaused(paused, TODAY), true);
        assert.equal(isHabitPaused(paused, "2026-12-29"), true);
        assert.deepEqual(paused.pauses, [{start: TODAY}]);
        assert.equal(paused.log?.at(-1)?.op, "pause");
        // 暂停中点击打卡不生效
        assert.deepEqual(toggleCheck(paused, TODAY), paused);
        // 重复暂停不新增区间
        assert.deepEqual(pauseHabit(paused, TODAY), paused);

        const resumed = togglePause(paused, TODAY);
        assert.equal(isHabitPaused(resumed, TODAY), false);
        assert.deepEqual(resumed.pauses, [{start: TODAY, end: TODAY}]);
        assert.equal(resumed.log?.at(-1)?.op, "resume");
        const checked = toggleCheck(resumed, TODAY);
        assert.equal(checked.history?.includes(TODAY), true);
        // 恢复后再暂停产生第二段区间
        const pausedAgain = resumeHabit(paused, "2026-12-30");
        assert.equal(isHabitPaused(pausedAgain, "2026-12-30"), false);
        assert.equal(isHabitPaused(pausedAgain, "2026-12-29"), true);
    });

    it("灵活周期：每周 N 次 / 每月 N 次 normalize 与校验", () => {
        assert.deepEqual(normalizeRepeat({freq: "weeklyCount", count: 3}, TODAY), {freq: "weeklyCount", interval: 1, count: 3});
        assert.deepEqual(normalizeRepeat({freq: "weeklyCount", count: 99}, TODAY), {freq: "weeklyCount", interval: 1, count: 7});
        assert.deepEqual(normalizeRepeat({freq: "weeklyCount", count: 0}, TODAY), {freq: "weeklyCount", interval: 1, count: 1});
        assert.deepEqual(normalizeRepeat({freq: "weeklyCount"}, TODAY), {freq: "weeklyCount", interval: 1, count: 3});
        assert.deepEqual(normalizeRepeat({freq: "monthlyCount", count: 10}, TODAY), {freq: "monthlyCount", interval: 1, count: 10});
        assert.deepEqual(normalizeRepeat({freq: "monthlyCount", count: 99}, TODAY), {freq: "monthlyCount", interval: 1, count: 31});
        assert.deepEqual(normalizeRepeat({freq: "monthlyCount"}, TODAY), {freq: "monthlyCount", interval: 1, count: 10});
        // 任务不支持按次数周期，归一化时回退为固定日程
        const task = normalizeData({
            kind: "task",
            title: "任务",
            created: "2026-12-28",
            repeat: {freq: "weeklyCount", count: 3},
        }, "task", TODAY);
        assert.deepEqual(task.repeat, {freq: "weekly", interval: 1, weekdays: [1]});
        const habit = normalizeData({
            kind: "habit",
            title: "运动",
            created: "2026-12-01",
            repeat: {freq: "weeklyCount", count: 3},
        }, "habit", TODAY);
        assert.deepEqual(habit.repeat, {freq: "weeklyCount", interval: 1, count: 3});
    });

    it("每周 N 次：按周统计、达标才续连续、当前周未达标不算断", () => {
        const rule: ThRepeat = {freq: "weeklyCount", interval: 1, count: 3};
        const anchor = "2026-12-01";
        // 12-07 周 3 次；12-14 周 3 次；12-21 周 2 次；12-28 周 3 次（12-30 周三）
        const history = new Set([
            "2026-12-08", "2026-12-10", "2026-12-12",
            "2026-12-15", "2026-12-16", "2026-12-17",
            "2026-12-22", "2026-12-23",
            "2026-12-28", "2026-12-29", "2026-12-30",
        ]);
        assert.equal(isScheduledOn(rule, "2026-12-28", anchor), false);
        assert.equal(currentStreak(rule, anchor, history, "2026-12-30"), 1);
        assert.equal(bestStreak(rule, anchor, history, "2026-12-30"), 2);
        assert.deepEqual(rangeStats(rule, anchor, history, "2026-12-28", "2027-01-03"), {done: 3, expected: 3});
        // 12-29 只有 2 次：当前周未达标不打断，看上一周（12-21 周也未达标）→ 0
        const partial = new Set([...history].filter((day) => day <= "2026-12-29"));
        assert.equal(currentStreak(rule, anchor, partial, "2026-12-29"), 0);
        assert.equal(bestStreak(rule, anchor, partial, "2026-12-29"), 2);
        // 当前周只做 1 次，上一周达标 3 次 → 连续 1 周
        const prevOnly = new Set([
            "2026-12-21", "2026-12-22", "2026-12-23",
            "2026-12-29",
        ]);
        assert.equal(currentStreak(rule, anchor, prevOnly, "2026-12-29"), 1);
        // 超出目标次数按目标封顶
        const extra = new Set(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01"]);
        assert.deepEqual(rangeStats(rule, anchor, extra, "2026-12-28", "2027-01-03"), {done: 3, expected: 3});
        // 整周暂停的目标次数不计入
        assert.deepEqual(
            rangeStats(rule, anchor, extra, "2026-12-28", "2027-01-03", {pauses: [{start: "2026-12-28", end: "2027-01-04"}]}),
            {done: 0, expected: 0},
        );
        // 主动跳过 4 天（12-28 ~ 12-31），只剩 01-01 一次完成 → 1/3
        assert.deepEqual(
            rangeStats(rule, anchor, extra, "2026-12-28", "2027-01-03", {
                skips: ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"],
            }),
            {done: 1, expected: 3},
        );
    });

    it("每月 N 次：按月统计与连续月", () => {
        const rule: ThRepeat = {freq: "monthlyCount", interval: 1, count: 2};
        const anchor = "2026-11-01";
        const history = new Set(["2026-12-01", "2026-12-15"]);
        assert.deepEqual(rangeStats(rule, anchor, history, "2026-12-01", "2026-12-31"), {done: 2, expected: 2});
        assert.equal(currentStreak(rule, anchor, history, "2026-12-28"), 1);
        assert.equal(bestStreak(rule, anchor, history, "2026-12-28"), 1);
        // 11 月一次没做，12 月达标；今天 12-05 只做 1 次（未达标不算断，11 月断）→ 0
        assert.equal(currentStreak(rule, anchor, new Set(["2026-12-01"]), "2026-12-05"), 0);
        assert.equal(currentStreak(rule, anchor, new Set(["2026-11-05", "2026-11-20", "2026-12-01"]), "2026-12-05"), 1);
    });

    it("操作日志：修改保存记 edit、无变化不记、上限截断与归一化", () => {
        const task = make({kind: "task", title: "原标题", due: TODAY});
        const edited = applyPatch(task, {title: "新标题"}, TODAY);
        assert.equal(edited.title, "新标题");
        assert.deepEqual(edited.log?.at(-1), {d: TODAY, op: "edit"});
        const unchanged = applyPatch(edited, {title: "新标题"}, TODAY);
        assert.equal(unchanged.log?.length, edited.log?.length);

        const withStatus = applyPatch(task, {title: "新标题", status: "doing"}, TODAY);
        assert.equal(withStatus.log?.at(-1)?.op, "status");
        assert.equal(withStatus.log?.filter((entry) => entry.op === "edit").length, 0);

        const many = Array.from({length: 520}, () => ({d: TODAY, op: "checkin" as const}));
        assert.equal(normalizeLog(many).length, 500);
        assert.equal(normalizeLog([{d: "bad", op: "checkin"}, {d: TODAY, op: "unknown"}, {d: TODAY, op: "skip", from: "x"}]).length, 1);
    });

    it("状态与重复规则切换的联动", () => {
        const done = make({kind: "task", done: true, doneAt: TODAY, status: "done"});
        const repeating = applyPatch(done, {repeat: {freq: "daily", interval: 1}}, TODAY);
        assert.equal(repeating.status, undefined);
        assert.equal(repeating.done, false);
        const back = applyPatch(repeating, {repeat: null}, TODAY);
        assert.equal(back.status, "todo");
        assert.equal(back.done, false);
        // 设置状态为已完成后转成习惯：状态字段被清掉
        const cancelled = setTaskStatus(make({kind: "task", due: TODAY}), "cancelled", TODAY);
        const habit = setKind(cancelled, "habit", TODAY);
        assert.equal(habit.status, undefined);
        assert.equal(habit.due, undefined);
        assert.equal(habit.repeat?.freq, "daily");
    });
});

describe("自定义块 Markdown 编解码", () => {
    it("块信息编码/解码与插件名校验", () => {
        assert.equal(encodeBlockInfo("task-habit-block", "habit"), "task-habit-block/habit");
        assert.deepEqual(decodeBlockInfo("task-habit-block/habit"), {pluginName: "task-habit-block", blockType: "habit"});
        const encoded = encodeBlockInfo("任务 块", "task");
        assert.deepEqual(decodeBlockInfo(encoded), {pluginName: "任务 块", blockType: "task"});
        assert.equal(decodeBlockInfo("no-slash"), undefined);
        assert.equal(decodeBlockInfo("a/b/c"), undefined);
        assert.equal(decodeBlockInfo("/task"), undefined);
        assert.equal(decodeBlockInfo("plug/"), undefined);
        assert.equal(decodeBlockInfo("%E0%A4%A/task"), undefined);
        assert.equal(blockTypeFromInfo("task-habit-block/habit", "task-habit-block"), "habit");
        assert.equal(blockTypeFromInfo("task-habit-block/other", "task-habit-block"), null);
        assert.equal(blockTypeFromInfo("other-plugin/task", "task-habit-block"), null);
        assert.equal(blockTypeFromInfo("", "task-habit-block"), null);
    });

    it("三行围栏拼装后可被解析回来", () => {
        const data = normalizeData({
            kind: "habit",
            title: "早起",
            created: "2026-12-01",
            repeat: {freq: "daily", interval: 1},
            history: ["2026-12-27", "2026-12-28"],
        }, "habit", TODAY);
        const markdown = buildBlockMarkdown("task-habit-block", "habit", data);
        const lines = markdown.split("\n");
        assert.equal(lines.length, 3);
        assert.equal(lines[0], ";;;task-habit-block/habit");
        assert.equal(lines[2], ";;;");
        const parsed = parseBlockContent(lines[1], "habit", TODAY);
        assert.equal(parsed.valid, true);
        assert.deepEqual(parsed.data, data);
    });

    it("任务视图块：只写展示偏好，不被识别为任务或习惯数据", () => {
        const markdown = buildTaskViewBlockMarkdown("task-habit-block", "matrix");
        const lines = markdown.split("\n");
        assert.equal(lines.length, 3);
        assert.equal(lines[0], ";;;task-habit-block/taskview");
        assert.deepEqual(JSON.parse(lines[1]), {view: "matrix"});
        assert.equal(lines[2], ";;;");
        assert.equal(rawBlockTypeFromInfo("task-habit-block/taskview", "task-habit-block"), "taskview");
        assert.equal(rawBlockTypeFromInfo("other-plugin/taskview", "task-habit-block"), null);
        assert.equal(blockTypeFromInfo("task-habit-block/taskview", "task-habit-block"), null);
        assert.equal(extractPluginData(lines[1], TODAY), null);
    });
});