import assert from "node:assert/strict";
import test from "node:test";
import {createData} from "../src/core/model";
import {normalizeQuickAddInput} from "../src/core/settings";
import {
    clearStandaloneTasks,
    makeStandaloneId,
    normalizeStandaloneTasks,
    removeStandaloneTask,
    updateStandaloneTask,
    upsertStandaloneTask,
} from "../src/core/standalone";

test("makeStandaloneId looks like a SiYuan block id and is deterministic with injected time/random", () => {
    const id = makeStandaloneId(new Date(2026, 11, 29, 9, 5, 7), () => 0);
    assert.equal(id, "20261229090507-0000000");
    assert.match(makeStandaloneId(), /^\d{14}-[0-9a-z]{7}$/);
});

test("normalizeStandaloneTasks accepts object or array, dedupes ids, and drops invalid entries", () => {
    const data = createData("task", "本地任务", "2026-12-29", {due: "2026-12-30", priority: 2});
    const file = normalizeStandaloneTasks({
        version: 1,
        tasks: [
            {id: "20261229090507-aaaaaaa", data, createdAt: "2026-12-29T01:00:00.000Z", updated: "2026-12-29T01:00:00.000Z"},
            {id: "20261229090507-aaaaaaa", data: {...data, title: "重复 id 应忽略"}},
            {id: "", data},
            {id: "bad", data: {kind: "task", title: ""}},
            "garbage",
        ],
    }, "2026-12-29");
    assert.equal(file.version, 1);
    assert.equal(file.tasks.length, 1);
    assert.equal(file.tasks[0].id, "20261229090507-aaaaaaa");
    assert.equal(file.tasks[0].data.title, "本地任务");
    assert.equal(file.tasks[0].data.due, "2026-12-30");

    const legacy = normalizeStandaloneTasks([{id: "legacy", kind: "task", title: "旧格式"}], "2026-12-29");
    assert.equal(legacy.tasks.length, 1);
    assert.equal(legacy.tasks[0].data.title, "旧格式");
    assert.deepEqual(normalizeStandaloneTasks("").tasks, []);
});

test("upsert, update and remove standalone records without touching other rows", () => {
    const today = "2026-12-29";
    const first = createData("task", "A", today, {});
    const second = createData("task", "B", today, {});
    let file = normalizeStandaloneTasks(null, today);
    file = upsertStandaloneTask(file, {id: "id-a", data: first, updated: "t1"});
    file = upsertStandaloneTask(file, {id: "id-b", data: second, updated: "t2"});
    assert.deepEqual(file.tasks.map((item) => item.id), ["id-b", "id-a"]);

    const changed = {...first, title: "A2"};
    const updated = updateStandaloneTask(file, "id-a", changed, "t3");
    assert.ok(updated);
    assert.equal(updated.tasks.find((item) => item.id === "id-a")?.data.title, "A2");
    assert.equal(updated.tasks.find((item) => item.id === "id-a")?.updated, "t3");
    assert.equal(updateStandaloneTask(file, "missing", changed, "t3"), undefined);

    const removed = removeStandaloneTask(file, "id-b");
    assert.deepEqual(removed.tasks.map((item) => item.id), ["id-a"]);
});

test("normalizeQuickAddInput keeps writeToDocument=false and ignores docId in that case", () => {
    const standalone = normalizeQuickAddInput({
        kind: "task",
        title: "  不写文档  ",
        docId: "doc-block",
        writeToDocument: false,
        due: "2026-12-30",
    });
    assert.deepEqual(standalone, {
        kind: "task",
        title: "不写文档",
        writeToDocument: false,
        due: "2026-12-30",
    });

    const inDoc = normalizeQuickAddInput({kind: "task", title: "写文档", docId: "doc-block"});
    assert.equal(inDoc?.docId, "doc-block");
    assert.equal(inDoc?.writeToDocument, undefined);
});

test("clearStandaloneTasks empties tasks but keeps ignored doc task ids", () => {
    const today = "2026-12-29";
    const file = normalizeStandaloneTasks({
        version: 1,
        tasks: [{id: "id-a", data: createData("task", "A", today, {})}],
        ignoredDocTaskIds: ["doc-item-1", "doc-item-2"],
    }, today);
    const cleared = clearStandaloneTasks(file);
    assert.equal(cleared.version, 1);
    assert.deepEqual(cleared.tasks, []);
    assert.deepEqual(cleared.ignoredDocTaskIds, ["doc-item-1", "doc-item-2"]);
    assert.deepEqual(clearStandaloneTasks(normalizeStandaloneTasks(null, today)).ignoredDocTaskIds, undefined);
});