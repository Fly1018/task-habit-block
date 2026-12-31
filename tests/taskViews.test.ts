import assert from "node:assert/strict";
import test from "node:test";
import {
    DEFAULT_TASK_DENSITY,
    DEFAULT_TASK_GROUP_MODE,
    DEFAULT_TASK_SORT_DIR,
    DEFAULT_TASK_SORT_KEY,
    defaultSortDir,
    groupTaskRowsByProject,
    isTaskDensity,
    isTaskImportant,
    isTaskSortCriterionKey,
    isTaskUrgent,
    isTaskViewMode,
    monthGridDays,
    monthKeyOf,
    moveTaskSortCriterion,
    normalizeEnabledTaskViews,
    normalizeTaskDensity,
    normalizeTaskGroupMode,
    normalizeTaskSortDir,
    normalizeTaskSortKey,
    normalizeTaskSorts,
    resolveTaskView,
    shiftMonthKey,
    sortTaskRows,
    taskQuadrant,
    timelineBucketFor,
    toggleEnabledTaskView,
    toggleTaskSortCriterion,
    toggleTaskSortCriterionDir,
    UNGROUPED_TASK_KEY,
    type TaskSortCriterionKey,
    type TaskSortData,
    type TaskSortDir,
    type TaskSortRow,
} from "../src/core/taskViews";
import {defaultSettings, normalizeSettings} from "../src/core/settings";

const TODAY = "2026-12-28";

test("四象限：按优先级与截止日归类", () => {
    assert.equal(isTaskImportant(3), true);
    assert.equal(isTaskImportant(2), true);
    assert.equal(isTaskImportant(1), false);
    assert.equal(isTaskImportant(undefined), false);
    assert.equal(isTaskUrgent("2026-12-28", TODAY), true);
    assert.equal(isTaskUrgent("2026-12-30", TODAY), true);
    assert.equal(isTaskUrgent("2026-12-31", TODAY), false);
    assert.equal(isTaskUrgent(undefined, TODAY), false);

    assert.equal(taskQuadrant({priority: 3, due: "2026-12-28"}, TODAY), "q1");
    assert.equal(taskQuadrant({priority: 2, due: "2027-01-10"}, TODAY), "q2");
    assert.equal(taskQuadrant({priority: 1, due: "2026-12-29"}, TODAY), "q3");
    assert.equal(taskQuadrant({priority: 0, due: "2027-01-10"}, TODAY), "q4");
});

test("月历：周一开头 42 格、跨年平移", () => {
    assert.equal(monthKeyOf(TODAY), "2026-12");
    assert.equal(shiftMonthKey("2026-12", 1), "2027-01");
    assert.equal(shiftMonthKey("2026-01", -1), "2025-12");
    assert.equal(shiftMonthKey("2026-12", -12), "2025-12");

    const days = monthGridDays("2026-12");
    assert.equal(days.length, 42);
    // 2026-12-01 是周二，网格应从周一 2026-11-30 开始
    assert.equal(days[0], "2026-11-30");
    assert.equal(days[1], "2026-12-01");
    assert.equal(days[31], "2026-12-31");
    assert.equal(days[41], "2027-01-10");
});

test("时间线：逾期/今天/未来 7 天/更晚/已结束/无日期", () => {
    assert.equal(timelineBucketFor("2026-12-27", TODAY, true), "overdue");
    assert.equal(timelineBucketFor("2026-12-28", TODAY, true), "today");
    assert.equal(timelineBucketFor("2027-01-04", TODAY, true), "next7");
    assert.equal(timelineBucketFor("2027-01-05", TODAY, true), "later");
    assert.equal(timelineBucketFor("2026-12-20", TODAY, false), "finished");
    assert.equal(timelineBucketFor(undefined, TODAY, true), "noDue");
});

test("视图模式校验", () => {
    assert.equal(isTaskViewMode("kanban"), true);
    assert.equal(isTaskViewMode("matrix"), true);
    assert.equal(isTaskViewMode("timeline"), true);
    assert.equal(isTaskViewMode("gantt"), true);
    assert.equal(isTaskViewMode("table"), true);
    assert.equal(isTaskViewMode("week"), true);
    assert.equal(isTaskViewMode("board"), false);
    assert.equal(isTaskViewMode(undefined), false);
});

test("视图开关：规整、至少保留一个、关闭当前视图回退", () => {
    const all = ["list", "kanban", "matrix", "calendar", "timeline", "gantt", "table", "week"];
    assert.deepEqual(normalizeEnabledTaskViews(undefined), all);
    assert.deepEqual(normalizeEnabledTaskViews([]), all);
    assert.deepEqual(normalizeEnabledTaskViews(["table", "bogus", "list", "list"]), ["list", "table"]);

    // 关闭「列表」后只剩其余七个
    assert.deepEqual(toggleEnabledTaskView(all, "list", false), ["kanban", "matrix", "calendar", "timeline", "gantt", "table", "week"]);
    // 再次开启会按标准顺序回到第一位
    assert.deepEqual(toggleEnabledTaskView(["kanban", "table"], "list", true), ["list", "kanban", "table"]);
    // 最后一个视图不可关闭
    assert.deepEqual(toggleEnabledTaskView(["kanban"], "kanban", false), ["kanban"]);
    // 重复开启不产生重复项
    assert.deepEqual(toggleEnabledTaskView(["kanban"], "kanban", true), ["kanban"]);

    // 当前视图被关闭时回退到首个仍启用的视图
    assert.equal(resolveTaskView("list", ["kanban", "table"]), "kanban");
    assert.equal(resolveTaskView("calendar", ["kanban", "table"]), "kanban");
    assert.equal(resolveTaskView("table", ["kanban", "table"]), "table");
    assert.equal(resolveTaskView("bogus", ["table"]), "table");
});

const PROJECTS = [
    {id: "p-beta", title: "Beta 项目", color: "indigo" as const, status: "active" as const, createdAt: "2026-12-01", milestones: []},
    {id: "p-alpha", title: "Alpha 项目", color: "teal" as const, status: "active" as const, createdAt: "2026-12-01", milestones: []},
    {id: "p-empty", title: "空项目", color: "rose" as const, status: "active" as const, createdAt: "2026-12-01", milestones: []},
];

const sortRow = (id: string, data: Partial<TaskSortData> & {title: string}): TaskSortRow => ({
    id,
    data: {kind: "task", ...data},
});

const ids = (rows: readonly {id: string}[]): string[] => rows.map((row) => row.id);
const sortBy = (key: TaskSortCriterionKey, dir: TaskSortDir) => [{key, dir}];

test("按条件排序：截止日期 / 优先级 / 状态 / 预计耗时 / 创建日期 / 标题", () => {
    const rows = [
        sortRow("no-due", {title: "B 无日期", priority: 2, status: "todo", estimate: 30, created: "2026-12-20"}),
        sortRow("late", {title: "C 晚", due: "2027-01-05", priority: 1, status: "doing", estimate: 120, created: "2026-12-18"}),
        sortRow("early", {title: "A 早", due: "2026-12-29", priority: 3, status: "done", done: true, estimate: 15, created: "2026-12-27"}),
        sortRow("same-due", {title: "D 同天", due: "2026-12-29", priority: 0, status: "todo", created: "2026-12-26"}),
    ];
    // 截止日期升序：早 → 晚，无日期永远最后
    assert.deepEqual(ids(sortTaskRows(rows, sortBy("due", "asc"), PROJECTS, TODAY)), ["same-due", "early", "late", "no-due"]);
    // 截止日期降序：晚 → 早，无日期仍最后（同一天时未完成任务优先）
    assert.deepEqual(ids(sortTaskRows(rows, sortBy("due", "desc"), PROJECTS, TODAY)), ["late", "same-due", "early", "no-due"]);
    // 优先级降序 / 升序
    assert.deepEqual(ids(sortTaskRows(rows, sortBy("priority", "desc"), PROJECTS, TODAY)), ["early", "no-due", "late", "same-due"]);
    assert.deepEqual(ids(sortTaskRows(rows, sortBy("priority", "asc"), PROJECTS, TODAY)), ["same-due", "late", "no-due", "early"]);
    // 状态：待办（同状态按智能兜底）→ 进行中 → 已完成
    assert.deepEqual(ids(sortTaskRows(rows, sortBy("status", "asc"), PROJECTS, TODAY)), ["same-due", "no-due", "late", "early"]);
    // 预计耗时升序：未填写排最后
    assert.deepEqual(ids(sortTaskRows(rows, sortBy("estimate", "asc"), PROJECTS, TODAY)), ["early", "no-due", "late", "same-due"]);
    // 创建日期降序：新 → 旧，未填写排最后
    assert.deepEqual(ids(sortTaskRows(rows, sortBy("created", "desc"), PROJECTS, TODAY)), ["early", "same-due", "no-due", "late"]);
    // 标题升序 / 降序
    assert.deepEqual(ids(sortTaskRows(rows, sortBy("title", "asc"), PROJECTS, TODAY)), ["early", "no-due", "late", "same-due"]);
    assert.deepEqual(ids(sortTaskRows(rows, sortBy("title", "desc"), PROJECTS, TODAY)), ["same-due", "late", "no-due", "early"]);
    // 空条件链等价于智能排序：未完成优先，其中按截止日期先后排列，无日期排在有时限的未完成任务之后
    assert.deepEqual(ids(sortTaskRows(rows, [], PROJECTS, TODAY)), ["same-due", "late", "no-due", "early"]);
});

test("多选排序：按条件链顺序依次比较，方向各自独立，缺失值交给下一条件", () => {
    const rows = [
        sortRow("a", {title: "A", priority: 3, due: "2026-12-30"}),
        sortRow("b", {title: "B", priority: 3, due: "2026-12-29"}),
        sortRow("c", {title: "C", priority: 1, due: "2026-12-28"}),
        sortRow("d", {title: "D", priority: 2}),
    ];
    // 优先级降序 → 同优先级按截止日期升序
    assert.deepEqual(
        ids(sortTaskRows(rows, [{key: "priority", dir: "desc"}, {key: "due", dir: "asc"}], PROJECTS, TODAY)),
        ["b", "a", "d", "c"],
    );
    // 优先级升序 → 截止日期升序
    assert.deepEqual(
        ids(sortTaskRows(rows, [{key: "priority", dir: "asc"}, {key: "due", dir: "asc"}], PROJECTS, TODAY)),
        ["c", "d", "b", "a"],
    );
    // 截止日期优先：无截止日期的一组排最后，再按优先级降序比较
    assert.deepEqual(
        ids(sortTaskRows(rows, [{key: "due", dir: "asc"}, {key: "priority", dir: "desc"}], PROJECTS, TODAY)),
        ["c", "b", "a", "d"],
    );
    // 两个都无截止日期：第一条件相同（都缺失），交给第二条件优先级降序
    const undated = [
        sortRow("low", {title: "L", priority: 1}),
        sortRow("high", {title: "H", priority: 3}),
        sortRow("mid", {title: "M", priority: 2}),
    ];
    assert.deepEqual(
        ids(sortTaskRows(undated, [{key: "due", dir: "asc"}, {key: "priority", dir: "desc"}], PROJECTS, TODAY)),
        ["high", "mid", "low"],
    );
    // 项目名 → 优先级，条件链可叠加三个条件
    const mixed = [
        sortRow("alpha-low", {title: "A1", projectId: "p-alpha", priority: 1}),
        sortRow("alpha-high", {title: "A2", projectId: "p-alpha", priority: 3}),
        sortRow("beta", {title: "B", projectId: "p-beta", priority: 2}),
        sortRow("none", {title: "N", priority: 3}),
    ];
    assert.deepEqual(
        ids(sortTaskRows(mixed, [
            {key: "project", dir: "asc"},
            {key: "priority", dir: "desc"},
            {key: "title", dir: "asc"},
        ], PROJECTS, TODAY)),
        ["alpha-high", "alpha-low", "beta", "none"],
    );
    // 条件链全部相同时按智能兜底（未完成优先）
    const tie = [
        sortRow("done", {title: "Z", due: "2026-12-29", status: "done", done: true}),
        sortRow("todo", {title: "Y", due: "2026-12-29", status: "todo"}),
    ];
    assert.deepEqual(ids(sortTaskRows(tie, sortBy("due", "asc"), PROJECTS, TODAY)), ["todo", "done"]);
});

test("按条件排序：项目名，未归入项目始终最后；智能排序保持未完成优先", () => {
    const rows = [
        sortRow("beta", {title: "B", projectId: "p-beta", status: "todo"}),
        sortRow("none", {title: "N", status: "todo"}),
        sortRow("alpha", {title: "A", projectId: "p-alpha", status: "todo"}),
        sortRow("deleted", {title: "X", projectId: "p-deleted", status: "todo"}),
        sortRow("done", {title: "D", projectId: "p-alpha", status: "done", done: true}),
    ];
    assert.deepEqual(ids(sortTaskRows(rows, sortBy("project", "asc"), PROJECTS, TODAY)), ["alpha", "done", "beta", "none", "deleted"]);
    // 降序时未归入项目的任务仍然最后
    assert.deepEqual(ids(sortTaskRows(rows, sortBy("project", "desc"), PROJECTS, TODAY)), ["beta", "alpha", "done", "none", "deleted"]);
    // 所有任务都没有项目时不报错，回退稳定排序
    assert.deepEqual(ids(sortTaskRows([
        sortRow("b", {title: "B"}),
        sortRow("a", {title: "A"}),
    ], sortBy("project", "asc"), PROJECTS, TODAY)), ["a", "b"]);

    const smart = sortTaskRows([
        sortRow("done", {title: "已完成", status: "done", done: true}),
        sortRow("overdue", {title: "逾期", due: "2026-12-20", status: "todo"}),
        sortRow("today-low", {title: "今天低优先", due: TODAY, priority: 0, status: "todo"}),
        sortRow("today-high", {title: "今天高优先", due: TODAY, priority: 3, status: "todo"}),
    ], [], PROJECTS, TODAY);
    assert.deepEqual(ids(smart), ["overdue", "today-high", "today-low", "done"]);
});

test("按项目分类：按设置项目顺序分组，空项目省略，未归入项目排最后", () => {
    const rows = [
        sortRow("none", {title: "N"}),
        sortRow("beta-2", {title: "B2", projectId: "p-beta"}),
        sortRow("alpha-1", {title: "A1", projectId: "p-alpha"}),
        sortRow("beta-1", {title: "B1", projectId: "p-beta"}),
        sortRow("deleted", {title: "X", projectId: "p-deleted"}),
        sortRow("habit", {title: "H", kind: "habit", projectId: "p-beta"}),
    ];
    const groups = groupTaskRowsByProject(rows, PROJECTS, []);
    assert.deepEqual(groups.map((group) => group.key), ["p-beta", "p-alpha", UNGROUPED_TASK_KEY]);
    assert.deepEqual(ids(groups[0].rows), ["beta-2", "beta-1"]);
    assert.deepEqual(ids(groups[1].rows), ["alpha-1"]);
    assert.deepEqual(ids(groups[2].rows), ["none", "deleted", "habit"]);
    assert.equal(groups[2].project, undefined);

    // 排序链包含「项目」条件时，分组顺序也按项目名与该条件的方向排列；未归入项目仍最后
    const byProjectDesc = groupTaskRowsByProject(rows, PROJECTS, sortBy("project", "desc"));
    assert.deepEqual(byProjectDesc.map((group) => group.key), ["p-beta", "p-alpha", UNGROUPED_TASK_KEY]);
    const titled = [
        {...PROJECTS[0], title: "Zeta"},
        {...PROJECTS[1], title: "Alpha"},
    ];
    const byProjectAsc = groupTaskRowsByProject(rows, titled, sortBy("project", "asc"));
    assert.deepEqual(byProjectAsc.map((group) => group.key), ["p-alpha", "p-beta", UNGROUPED_TASK_KEY]);
    // 项目不是第一个条件、但出现在排序链里，仍按该条件方向安排分组顺序
    const secondary = groupTaskRowsByProject(rows, titled, [
        {key: "priority", dir: "desc"},
        {key: "project", dir: "asc"},
    ]);
    assert.deepEqual(secondary.map((group) => group.key), ["p-alpha", "p-beta", UNGROUPED_TASK_KEY]);
    assert.deepEqual(groupTaskRowsByProject([], PROJECTS).length, 0);
});

test("多选排序链：归一化、勾选 / 取消、方向切换、上下移动", () => {
    assert.equal(isTaskSortCriterionKey("smart"), false);
    assert.equal(isTaskSortCriterionKey("due"), true);
    assert.equal(isTaskSortCriterionKey("bogus"), false);

    // 丢弃非法项、重复项，方向非法时回退默认方向
    assert.deepEqual(normalizeTaskSorts([
        {key: "due", dir: "bogus"},
        {key: "due", dir: "desc"},
        {key: "smart"},
        {key: "priority"},
        "x",
        null,
        {key: "title", dir: "desc"},
    ]), [
        {key: "due", dir: "asc"},
        {key: "priority", dir: "desc"},
        {key: "title", dir: "desc"},
    ]);
    assert.deepEqual(normalizeTaskSorts(undefined), []);
    assert.deepEqual(normalizeTaskSorts("due"), []);

    // 勾选：未选追加到末尾并用默认方向；再次勾选移除
    let chain = toggleTaskSortCriterion([], "priority");
    assert.deepEqual(chain, [{key: "priority", dir: "desc"}]);
    chain = toggleTaskSortCriterion(chain, "due");
    assert.deepEqual(chain, [{key: "priority", dir: "desc"}, {key: "due", dir: "asc"}]);
    chain = toggleTaskSortCriterion(chain, "priority");
    assert.deepEqual(chain, [{key: "due", dir: "asc"}]);

    // 单独切换某个条件方向，不影响其他条件
    const toggled = toggleTaskSortCriterionDir([
        {key: "priority", dir: "desc"},
        {key: "due", dir: "asc"},
    ], "due");
    assert.deepEqual(toggled, [{key: "priority", dir: "desc"}, {key: "due", dir: "desc"}]);

    // 上移 / 下移：越界保持原顺序
    const base: {key: TaskSortCriterionKey; dir: TaskSortDir}[] = [
        {key: "priority", dir: "desc"},
        {key: "due", dir: "asc"},
        {key: "title", dir: "asc"},
    ];
    assert.deepEqual(moveTaskSortCriterion(base, "title", -1), [
        {key: "priority", dir: "desc"},
        {key: "title", dir: "asc"},
        {key: "due", dir: "asc"},
    ]);
    assert.deepEqual(moveTaskSortCriterion(base, "priority", 1), [
        {key: "due", dir: "asc"},
        {key: "priority", dir: "desc"},
        {key: "title", dir: "asc"},
    ]);
    assert.deepEqual(moveTaskSortCriterion(base, "priority", -1), base);
    assert.deepEqual(moveTaskSortCriterion(base, "title", 1), base);
    assert.deepEqual(moveTaskSortCriterion(base, "title", -1).map((item) => item.key), ["priority", "title", "due"]);
});

test("分类与排序偏好：默认按项目 + 智能排序，非法值回退默认，旧单条件设置自动迁移", () => {
    assert.equal(DEFAULT_TASK_GROUP_MODE, "project");
    assert.equal(DEFAULT_TASK_SORT_KEY, "smart");
    assert.equal(DEFAULT_TASK_SORT_DIR, "asc");
    assert.equal(defaultSortDir("priority"), "desc");
    assert.equal(defaultSortDir("created"), "desc");
    assert.equal(defaultSortDir("due"), "asc");
    assert.equal(normalizeTaskGroupMode("none"), "none");
    assert.equal(normalizeTaskGroupMode("day"), "day");
    assert.equal(normalizeTaskGroupMode("bogus"), "project");
    assert.equal(normalizeTaskSortKey("due"), "due");
    assert.equal(normalizeTaskSortKey("bogus"), "smart");
    assert.equal(normalizeTaskSortDir("desc"), "desc");
    assert.equal(normalizeTaskSortDir("bogus"), "asc");

    const defaults = defaultSettings();
    assert.equal(defaults.taskGroupMode, "project");
    assert.deepEqual(defaults.taskSorts, []);

    const custom = normalizeSettings({taskGroupMode: "none", taskSorts: [{key: "priority", dir: "desc"}, {key: "due", dir: "asc"}]});
    assert.equal(custom.taskGroupMode, "none");
    assert.deepEqual(custom.taskSorts, [{key: "priority", dir: "desc"}, {key: "due", dir: "asc"}]);

    const fallback = normalizeSettings({taskGroupMode: "x", taskSorts: [{key: "y", dir: "z"}]});
    assert.equal(fallback.taskGroupMode, "project");
    assert.deepEqual(fallback.taskSorts, []);

    // v0.19 单条件设置迁移到 v0.20 排序链
    assert.deepEqual(normalizeSettings({taskSortKey: "priority", taskSortDir: "desc"}).taskSorts, [{key: "priority", dir: "desc"}]);
    assert.deepEqual(normalizeSettings({taskSortKey: "due"}).taskSorts, [{key: "due", dir: "asc"}]);
    assert.deepEqual(normalizeSettings({taskSortKey: "smart", taskSortDir: "desc"}).taskSorts, []);
    assert.deepEqual(normalizeSettings({taskSortKey: "bogus", taskSortDir: "asc"}).taskSorts, []);
    // 新字段存在时优先使用新字段，即使同时残留旧字段
    assert.deepEqual(
        normalizeSettings({taskSortKey: "title", taskSortDir: "desc", taskSorts: [{key: "due", dir: "asc"}]}).taskSorts,
        [{key: "due", dir: "asc"}],
    );
});

test("v0.21 任务显示密度：默认标准，非法值回退，设置可持久归一", () => {
    assert.equal(DEFAULT_TASK_DENSITY, "standard");
    assert.equal(isTaskDensity("compact"), true);
    assert.equal(isTaskDensity("cozy"), false);
    assert.equal(normalizeTaskDensity("comfortable"), "comfortable");
    assert.equal(normalizeTaskDensity("bogus"), "standard");
    assert.equal(normalizeTaskDensity(undefined), "standard");

    assert.equal(defaultSettings().taskDensity, "standard");
    assert.equal(normalizeSettings({taskDensity: "compact"}).taskDensity, "compact");
    assert.equal(normalizeSettings({taskDensity: "comfortable"}).taskDensity, "comfortable");
    assert.equal(normalizeSettings({taskDensity: "bogus"}).taskDensity, "standard");
});