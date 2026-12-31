import assert from "node:assert/strict";
import test from "node:test";
import {normalizeSettings} from "../src/core/settings";
import {
    dedupeRowsById,
    dedupeRowsByTitle,
    isWeekPresetActive,
    matchesDueFilter,
    weekRange,
} from "../src/core/weekPlan";

const TODAY = "2026-12-29"; // 周二

test("周范围：周一至周日、跨年与周偏移", () => {
    const current = weekRange(TODAY);
    assert.equal(current.start, "2026-12-28");
    assert.equal(current.end, "2027-01-03");
    assert.equal(current.days.length, 7);
    assert.equal(current.days[0], "2026-12-28");
    assert.equal(current.days[6], "2027-01-03");

    const prev = weekRange(TODAY, -1);
    assert.equal(prev.start, "2026-12-21");
    assert.equal(prev.end, "2026-12-27");

    const next = weekRange(TODAY, 1);
    assert.equal(next.start, "2027-01-04");
    assert.equal(next.end, "2027-01-10");
    // 周日当天仍归属同一自然周
    assert.equal(weekRange("2027-01-03").start, "2026-12-28");
});

test("时间范围筛选：全部 / 今天 / 本周 / 已逾期 / 自定义日期", () => {
    const today = (due: "all" | "today" | "overdue" | "week" | "custom", customFrom?: string, customTo?: string) =>
        matchesDueFilter(TODAY, {due, customFrom, customTo}, TODAY, 0);
    const filter = {due: "week" as const};
    // 本周：周一到周日，周日前一天（上周日）和下周周一不在范围内
    assert.equal(matchesDueFilter("2026-12-28", filter, TODAY, 0), true);
    assert.equal(matchesDueFilter("2027-01-03", filter, TODAY, 0), true);
    assert.equal(matchesDueFilter("2026-12-27", filter, TODAY, 0), false);
    assert.equal(matchesDueFilter("2027-01-04", filter, TODAY, 0), false);
    assert.equal(matchesDueFilter(undefined, filter, TODAY, 0), false);
    // 翻到下一周：范围跟随 weekOffset，不保留上周残留
    assert.equal(matchesDueFilter("2026-12-31", filter, TODAY, 1), false);
    assert.equal(matchesDueFilter("2027-01-05", filter, TODAY, 1), true);

    // 今天 / 逾期
    assert.equal(today("today"), true);
    assert.equal(matchesDueFilter("2026-12-30", {due: "today"}, TODAY, 0), false);
    assert.equal(matchesDueFilter("2026-12-28", {due: "overdue"}, TODAY, 0), true);
    assert.equal(matchesDueFilter(TODAY, {due: "overdue"}, TODAY, 0), false);

    // 自定义：双端、单端、无日期、非法范围
    assert.equal(matchesDueFilter("2026-12-30", {due: "custom", customFrom: "2026-12-29", customTo: "2026-12-31"}, TODAY, 0), true);
    assert.equal(matchesDueFilter("2027-01-01", {due: "custom", customFrom: "2026-12-29", customTo: "2026-12-31"}, TODAY, 0), false);
    assert.equal(matchesDueFilter("2026-12-20", {due: "custom", customFrom: "2026-12-29"}, TODAY, 0), false);
    assert.equal(matchesDueFilter("2027-01-05", {due: "custom", customTo: "2026-12-31"}, TODAY, 0), false);
    assert.equal(matchesDueFilter("2026-12-31", {due: "custom"}, TODAY, 0), false);
    assert.equal(matchesDueFilter(undefined, {due: "custom", customFrom: "2026-12-29"}, TODAY, 0), false);
    // all 不过滤（含无日期）
    assert.equal(matchesDueFilter(undefined, {due: "all"}, TODAY, 0), true);
});

test("本周排期预设：仅完整满足时高亮，任一条件被手动修改即取消", () => {
    const base = {status: "open", due: "week", taskView: "week", groupMode: "day", weekOffset: 0};
    assert.equal(isWeekPresetActive(base), true);
    assert.equal(isWeekPresetActive({...base, status: "all"}), false);
    assert.equal(isWeekPresetActive({...base, due: "today"}), false);
    assert.equal(isWeekPresetActive({...base, taskView: "kanban"}), false);
    assert.equal(isWeekPresetActive({...base, groupMode: "project"}), false);
    assert.equal(isWeekPresetActive({...base, weekOffset: 1}), false);
});

test("去重：同一天同一习惯即使在原始行中重复也只保留一条", () => {
    const rows = [{id: "h1", title: "喝水"}, {id: "h1", title: "喝水"}, {id: "h2", title: "阅读"}];
    assert.deepEqual(dedupeRowsById(rows).map((row) => row.id), ["h1", "h2"]);
    // 不同 id 但同名（不同文档里重复建了「每日喝水」）在周视图只保留一条
    const sameTitle = [
        {id: "20261228132204-hs66tdp", title: "每日喝水"},
        {id: "20261228120838-lzln2ox", title: " 每日喝水 "},
        {id: "h3", title: "阅读"},
    ];
    assert.deepEqual(dedupeRowsByTitle(sameTitle, (row) => row.title).map((row) => row.id), ["20261228132204-hs66tdp", "h3"]);
});

test("设置迁移：旧版启用视图自动补入周视图与甘特图，新版本可自由关闭", () => {
    const legacy = normalizeSettings({enabledTaskViews: ["list", "kanban", "matrix", "calendar", "timeline", "table"]});
    assert.deepEqual(legacy.enabledTaskViews, ["list", "kanban", "matrix", "calendar", "timeline", "gantt", "table", "week"]);
    const beforeGantt = normalizeSettings({schemaVersion: 26, enabledTaskViews: ["list", "kanban"]});
    assert.deepEqual(beforeGantt.enabledTaskViews, ["list", "kanban", "gantt"]);
    const customized = normalizeSettings({schemaVersion: 27, enabledTaskViews: ["list", "kanban"], taskGroupMode: "day"});
    assert.deepEqual(customized.enabledTaskViews, ["list", "kanban"]);
    assert.equal(customized.taskGroupMode, "day");
    // 保存的自定义日期筛选保留起止日期
    const saved = normalizeSettings({savedFilters: [{id: "f1", name: "本周自定义", status: "all", due: "custom", query: "", customFrom: "2026-12-29", customTo: "2026-12-31"}]});
    assert.equal(saved.savedFilters[0].due, "custom");
    assert.equal(saved.savedFilters[0].customFrom, "2026-12-29");
    assert.equal(saved.savedFilters[0].customTo, "2026-12-31");
});