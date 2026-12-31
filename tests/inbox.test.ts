import assert from "node:assert/strict";
import test from "node:test";
import {isInboxTask, selectionToTaskTitle} from "../src/core/inbox";
import {createData} from "../src/core/model";

const TODAY = "2026-12-28";

test("isInboxTask only matches pending, undated, untagged, non-repeating tasks", () => {
    const bare = createData("task", "随手记", TODAY);
    assert.equal(isInboxTask(bare, TODAY), true);

    const scheduled = createData("task", "有日期", TODAY, {due: "2026-12-30"});
    assert.equal(isInboxTask(scheduled, TODAY), false);

    const tagged = createData("task", "有标签", TODAY, {tags: ["项目A"]});
    assert.equal(isInboxTask(tagged, TODAY), false);

    const assigned = createData("task", "已归项目", TODAY, {projectId: "prj_a"});
    assert.equal(isInboxTask(assigned, TODAY), false);

    const done = createData("task", "已完成", TODAY, {status: "done", done: true});
    assert.equal(isInboxTask(done, TODAY), false);

    const doing = createData("task", "进行中", TODAY, {status: "doing"});
    assert.equal(isInboxTask(doing, TODAY), true);

    const cancelled = createData("task", "已取消", TODAY, {status: "cancelled"});
    assert.equal(isInboxTask(cancelled, TODAY), false);

    const repeating = createData("task", "每日站会", TODAY, {
        repeat: {freq: "daily", interval: 1},
        due: "",
    });
    assert.equal(isInboxTask(repeating, TODAY), false);

    const habit = createData("habit", "阅读", TODAY);
    assert.equal(isInboxTask(habit, TODAY), false);
});

test("selectionToTaskTitle normalizes whitespace, zero-width chars and truncates", () => {
    assert.equal(selectionToTaskTitle(""), "");
    assert.equal(selectionToTaskTitle("  \n\t  "), "");
    assert.equal(selectionToTaskTitle("  写周报\n\n并同步\t团队  "), "写周报 并同步 团队");
    assert.equal(selectionToTaskTitle("a\u200bb\u200bc"), "abc");

    const long = "长".repeat(260);
    const title = selectionToTaskTitle(long);
    assert.equal(title.length, 200);
    assert.equal(title.endsWith("…"), true);
    assert.equal(title.slice(0, -1), "长".repeat(199));

    assert.equal(selectionToTaskTitle("  abcdef  ", 4), "abc…");
});