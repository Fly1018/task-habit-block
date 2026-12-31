import assert from "node:assert/strict";
import {describe, it} from "node:test";
import {applyPatch} from "../src/core/actions";
import {
    blockingDependencies,
    buildDependencyBadgeMap,
    canAddDependency,
    dependencyScheduleConflicts,
    isDependencySatisfied,
    removeDependencyReferences,
    resolveDependencyConflicts,
    taskDateRange,
    taskDependencyIds,
    validateTaskDependencies,
    type DependencyRow,
} from "../src/core/dependencies";
import {buildGanttModel, GANTT_ROW_HEIGHT} from "../src/core/gantt";
import {normalizeData} from "../src/core/model";

const TODAY = "2026-12-31";

const makeTask = (id: string, partial: Record<string, unknown> = {}): DependencyRow => ({
    id,
    data: normalizeData({
        kind: "task",
        title: `任务 ${id}`,
        created: "2026-12-20",
        ...partial,
    }, "task", TODAY),
});

const makeHabit = (id: string): DependencyRow => ({
    id,
    data: normalizeData({
        kind: "habit",
        title: `习惯 ${id}`,
        created: "2026-12-20",
        repeat: {freq: "daily", interval: 1},
        history: [],
    }, "habit", TODAY),
});

describe("任务开始日期与依赖数据", () => {
    it("normalizeData 保留任务的 start 与 dependsOn", () => {
        const task = makeTask("a", {start: "2026-12-21", dependsOn: ["b", "b", " c ", ""]});
        assert.equal(task.data.start, "2026-12-21");
        assert.deepEqual(task.data.dependsOn, ["b", "c"]);
        assert.equal(taskDateRange(task.data)?.start, "2026-12-21");
    });

    it("normalizeData 忽略非法日期，习惯不保留任务依赖字段", () => {
        const invalid = makeTask("a", {start: "2026-13-40", dependsOn: ["b"]});
        assert.equal(invalid.data.start, undefined);
        assert.deepEqual(invalid.data.dependsOn, ["b"]);

        const habit = normalizeData({
            kind: "habit",
            title: "习惯",
            created: "2026-12-20",
            repeat: {freq: "daily", interval: 1},
            start: "2026-12-21",
            dependsOn: ["a"],
        }, "habit", TODAY);
        assert.equal(habit.start, undefined);
        assert.equal(habit.dependsOn, undefined);
        assert.deepEqual(taskDependencyIds(habit), []);
    });

    it("applyPatch 可以设置和清空 start / dependsOn", () => {
        const base = makeTask("a", {due: "2027-01-10"}).data;
        const added = applyPatch(base, {start: "2027-01-02", dependsOn: ["b", "c", "b"]}, TODAY);
        assert.equal(added.start, "2027-01-02");
        assert.deepEqual(added.dependsOn, ["b", "c"]);

        const cleared = applyPatch(added, {start: null, dependsOn: []}, TODAY);
        assert.equal(cleared.start, undefined);
        assert.equal(cleared.dependsOn, undefined);
    });
});

describe("任务日期范围", () => {
    it("有开始和截止时按闭区间计算", () => {
        assert.deepEqual(taskDateRange(makeTask("a", {start: "2027-01-03", due: "2027-01-08"}).data), {
            start: "2027-01-03",
            end: "2027-01-08",
        });
    });

    it("只有截止或只有开始时显示为单日任务，两者都没有则未排期", () => {
        assert.deepEqual(taskDateRange(makeTask("a", {due: "2027-01-08"}).data), {start: "2027-01-08", end: "2027-01-08"});
        assert.deepEqual(taskDateRange(makeTask("b", {start: "2027-01-03"}).data), {start: "2027-01-03", end: "2027-01-03"});
        assert.equal(taskDateRange(makeTask("c").data), null);
    });

    it("开始日期晚于截止日期时压到截止当天", () => {
        assert.deepEqual(taskDateRange(makeTask("a", {start: "2027-01-10", due: "2027-01-08"}).data), {
            start: "2027-01-08",
            end: "2027-01-08",
        });
    });
});

describe("依赖校验与循环检测", () => {
    it("过滤自己、不存在、非任务与重复 ID", () => {
        const rows = [makeTask("a"), makeTask("b"), makeHabit("h")];
        const result = validateTaskDependencies(rows, "a", ["a", "missing", "h", "b", "b"]);
        assert.deepEqual(result.ids, ["b"]);
        assert.deepEqual(result.rejected.map((item) => [item.id, item.reason]), [
            ["a", "self"],
            ["missing", "missing"],
            ["h", "notTask"],
        ]);
    });

    it("阻止直接与间接循环依赖", () => {
        const rows = [
            makeTask("a", {dependsOn: ["b"]}),
            makeTask("b", {dependsOn: ["c"]}),
            makeTask("c"),
            makeTask("d"),
        ];
        // a -> b -> c；再让 c 依赖 a 会构成三角循环
        const indirect = validateTaskDependencies(rows, "c", ["a"]);
        assert.deepEqual(indirect.ids, []);
        assert.equal(indirect.rejected[0]?.reason, "cycle");

        // b 已经是 a 的直接前置，再让 b 依赖 a 会构成双向循环
        const direct = validateTaskDependencies(rows, "b", ["a"]);
        assert.deepEqual(direct.ids, []);
        assert.equal(direct.rejected[0]?.reason, "cycle");

        const fine = validateTaskDependencies(rows, "a", ["d"]);
        assert.deepEqual(fine.ids, ["d"]);
        assert.equal(fine.rejected.length, 0);
    });

    it("选择器禁用已会成环的候选任务", () => {
        const rows = [
            makeTask("a", {dependsOn: ["b"]}),
            makeTask("b"),
            makeTask("c"),
        ];
        assert.deepEqual(canAddDependency(rows, "b", [], "a"), {ok: false, reason: "cycle"});
        assert.deepEqual(canAddDependency(rows, "b", [], "c"), {ok: true});
        assert.deepEqual(canAddDependency(rows, "b", ["c"], "c"), {ok: true});
        assert.deepEqual(canAddDependency(rows, "b", [], "b"), {ok: false, reason: "self"});
        assert.deepEqual(canAddDependency(rows, "b", [], "missing"), {ok: false, reason: "missing"});
    });

    it("新建任务时也能校验前置任务是否存在且为任务", () => {
        const rows = [makeTask("a"), makeHabit("h")];
        assert.deepEqual(validateTaskDependencies(rows, "", ["a"]).ids, ["a"]);
        assert.equal(validateTaskDependencies(rows, "", ["h"]).rejected[0]?.reason, "notTask");
        assert.deepEqual(canAddDependency(rows, "", [], "a"), {ok: true});
    });
});

describe("前置任务完成状态与排期冲突", () => {
    it("完成/已取消/重复任务视为不阻塞，待办与进行中阻塞", () => {
        assert.equal(isDependencySatisfied(makeTask("a", {status: "done"}).data), true);
        assert.equal(isDependencySatisfied(makeTask("a", {done: true}).data), true);
        assert.equal(isDependencySatisfied(makeTask("a", {status: "cancelled"}).data), true);
        assert.equal(isDependencySatisfied(makeTask("a", {status: "todo"}).data), false);
        assert.equal(isDependencySatisfied(makeTask("a", {status: "doing"}).data), false);
        assert.equal(isDependencySatisfied(makeTask("a", {repeat: {freq: "daily", interval: 1}}).data), true);

        const rows = [
            makeTask("pre", {status: "doing"}),
            makeTask("done", {status: "done"}),
            makeTask("next", {dependsOn: ["pre", "done", "missing"]}),
        ];
        assert.deepEqual(blockingDependencies(rows[2], rows), ["pre"]);
    });

    it("后续任务开始早于前置任务结束才算排期冲突，同一天交接不算", () => {
        const rows = [
            makeTask("pre", {start: "2027-01-01", due: "2027-01-05"}),
            makeTask("next", {start: "2027-01-04", due: "2027-01-08", dependsOn: ["pre"]}),
            makeTask("ok", {start: "2027-01-05", due: "2027-01-09", dependsOn: ["pre"]}),
            makeTask("later", {start: "2027-01-06", due: "2027-01-10", dependsOn: ["pre"]}),
        ];
        assert.deepEqual(dependencyScheduleConflicts(rows), [{fromId: "pre", toId: "next"}]);
    });
});

describe("依赖摘要、删除清理与冲突顺延", () => {
    it("buildDependencyBadgeMap 汇总前置数量、阻塞数量与标题", () => {
        const rows = [
            makeTask("pre", {title: "设计", due: "2027-01-05"}),
            makeTask("next", {title: "开发", start: "2027-01-03", due: "2027-01-06", dependsOn: ["pre"]}),
            makeTask("done", {title: "已完成前置", status: "done"}),
            makeTask("free", {title: "独立任务", dependsOn: ["done"]}),
        ];
        const map = buildDependencyBadgeMap(rows);
        assert.equal(map.pre, undefined);
        assert.deepEqual(map.next, {
            total: 1,
            blocked: 1,
            titles: ["设计"],
            blockedTitles: ["设计"],
        });
        assert.deepEqual(map.free, {
            total: 1,
            blocked: 0,
            titles: ["已完成前置"],
            blockedTitles: [],
        });
    });

    it("removeDependencyReferences 只清理指向被删除任务的引用", () => {
        const rows = [
            makeTask("a", {dependsOn: ["b", "c"]}),
            makeTask("b", {dependsOn: ["a"]}),
            makeTask("c", {dependsOn: ["a"]}),
            makeHabit("h"),
        ];
        assert.deepEqual(removeDependencyReferences(rows, new Set(["b"])), [
            {id: "a", dependsOn: ["c"]},
        ]);
        assert.deepEqual(removeDependencyReferences(rows, new Set(["h"])), []);
        assert.deepEqual(removeDependencyReferences(rows, new Set()), []);
    });

    it("resolveDependencyConflicts 按前置链顺延并保留原工期", () => {
        const rows = [
            makeTask("pre", {start: "2027-01-01", due: "2027-01-05"}),
            makeTask("next", {start: "2027-01-03", due: "2027-01-06", dependsOn: ["pre"]}),
            makeTask("chain", {start: "2027-01-05", due: "2027-01-07", dependsOn: ["next"]}),
            makeTask("ok", {start: "2027-01-05", due: "2027-01-06", dependsOn: ["pre"]}),
        ];
        assert.deepEqual(resolveDependencyConflicts(rows), [
            {id: "next", start: "2027-01-05", due: "2027-01-08"},
            {id: "chain", start: "2027-01-08", due: "2027-01-10"},
        ]);
        assert.deepEqual(resolveDependencyConflicts([
            makeTask("pre", {due: "2027-01-05"}),
            makeTask("next", {due: "2027-01-03", dependsOn: ["pre"]}),
        ]), [
            {id: "next", due: "2027-01-05"},
        ]);
    });
});

describe("甘特图模型", () => {
    it("排期任务生成日期轴、月份分组、依赖连线与统计", () => {
        const rows = [
            makeTask("a", {title: "设计", start: "2027-01-03", due: "2027-01-06"}),
            makeTask("b", {title: "开发", start: "2027-01-05", due: "2027-01-09", dependsOn: ["a"]}),
            makeTask("c", {title: "测试", start: "2027-01-09", due: "2027-01-12", dependsOn: ["b"]}),
            makeTask("d", {title: "未排期"}),
        ];
        const model = buildGanttModel({rows, today: TODAY});
        assert.equal(model.bars.length, 3);
        assert.deepEqual(model.unscheduled.map((row) => row.id), ["d"]);
        assert.equal(model.rangeStart, "2027-01-01");
        assert.equal(model.rangeEnd, "2027-01-14");
        assert.equal(model.days.length, 14);
        assert.equal(model.dayWidth, 36);
        assert.equal(model.rowHeight, GANTT_ROW_HEIGHT);
        assert.equal(model.todayOffset, null);
        assert.equal(model.months.length, 1);
        assert.equal(model.months[0]?.key, "2027-01");
        assert.equal(model.months[0]?.span, 14);
        assert.equal(model.bars[0]?.id, "a");
        assert.equal(model.bars[0]?.startOffset, 2);
        assert.equal(model.bars[0]?.span, 4);
        assert.equal(model.bars[1]?.startOffset, 4);
        assert.equal(model.links.length, 2);
        assert.equal(model.dependencyCount, 2);
        assert.equal(model.conflictCount, 1);
        assert.equal(model.links[0]?.conflict, true);
        assert.equal(model.links[1]?.conflict, false);
    });

    it("跨月日期轴按自然月切分月份标题", () => {
        const rows = [
            makeTask("a", {start: "2027-01-30", due: "2027-02-02"}),
        ];
        const model = buildGanttModel({rows, today: "2027-01-31"});
        assert.equal(model.rangeStart, "2027-01-28");
        assert.equal(model.rangeEnd, "2027-02-10");
        assert.deepEqual(model.months.map((month) => [month.key, month.offset, month.span]), [
            ["2027-01", 0, 4],
            ["2027-02", 4, 10],
        ]);
        assert.equal(model.days[0]?.weekday, 4);
        assert.equal(model.todayOffset, 3);
        assert.equal(model.days[3]?.isToday, true);
        assert.equal(model.days[4]?.weekday, 1);
    });

    it("统计等待前置数量、逾期与项目颜色", () => {
        const rows = [
            makeTask("pre", {status: "doing", start: "2027-01-01", due: "2027-01-03"}),
            makeTask("next", {
                start: "2027-01-04",
                due: "2026-12-30",
                dependsOn: ["pre"],
                projectId: "p1",
            }),
        ];
        const model = buildGanttModel({
            rows,
            today: TODAY,
            projects: [{id: "p1", title: "项目", color: "amber", status: "active", createdAt: "2026-12-01", updatedAt: "2026-12-01"}] as any,
        });
        const next = model.bars.find((bar) => bar.id === "next");
        assert.equal(next?.blockedBy.length, 1);
        assert.equal(next?.overdue, true);
        assert.equal(next?.color, "amber");
        assert.equal(model.blockedCount, 1);
    });

    it("筛选后只保留当前可见任务，但仍用全量任务判断前置是否完成", () => {
        const allRows = [
            makeTask("pre", {status: "done"}),
            makeTask("next", {start: "2027-01-03", due: "2027-01-05", dependsOn: ["pre"]}),
            makeTask("other", {start: "2027-01-06", due: "2027-01-07"}),
        ];
        const model = buildGanttModel({rows: [allRows[1], allRows[2]], allRows, today: TODAY});
        assert.equal(model.bars.length, 2);
        assert.equal(model.bars.find((bar) => bar.id === "next")?.blockedBy.length, 0);
        assert.equal(model.links.length, 0);

        const blockedModel = buildGanttModel({
            rows: [allRows[1]],
            allRows: [makeTask("pre", {status: "todo"}), allRows[1]],
            today: TODAY,
        });
        assert.equal(blockedModel.bars[0]?.blockedBy.length, 1);
    });

    it("没有带日期任务时返回空模型并保留未排期列表", () => {
        const rows = [makeTask("a"), makeTask("b", {start: "2027-01-02", due: "2027-01-03"})];
        const model = buildGanttModel({rows: [rows[0]], today: TODAY});
        assert.equal(model.bars.length, 0);
        assert.equal(model.days.length, 0);
        assert.equal(model.months.length, 0);
        assert.equal(model.links.length, 0);
        assert.deepEqual(model.unscheduled.map((row) => row.id), ["a"]);
    });
});
