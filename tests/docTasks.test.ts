import assert from "node:assert/strict";
import test from "node:test";
import {createData} from "../src/core/model";
import {
    mergeDocumentTaskList,
    parseDocTaskRow,
    parseTaskListLine,
    type DocTaskItem,
} from "../src/core/docTasks";
import {
    normalizeStandaloneTasks,
    removeStandaloneTask,
    upsertStandaloneTask,
} from "../src/core/standalone";

const today = "2026-12-30";

const item = (overrides: Partial<DocTaskItem> = {}): DocTaskItem => ({
    id: "20261230132218-jl3ve38",
    rootId: "20261230132218-ax89wwy",
    title: "测试任务A",
    done: false,
    hpath: "/__任务列表测试__",
    created: "2026-12-30 13:22:18",
    updated: "2026-12-30 13:22:18",
    createdDate: today,
    ...overrides,
});

test("parseTaskListLine parses unchecked and checked list items only", () => {
    assert.deepEqual(parseTaskListLine("- [ ] 测试任务A"), {done: false, title: "测试任务A"});
    assert.deepEqual(parseTaskListLine("- [x] 测试任务B\n- [ ] 子任务"), {done: true, title: "测试任务B"});
    assert.deepEqual(parseTaskListLine("1. [X] 编号任务"), {done: true, title: "编号任务"});
    assert.equal(parseTaskListLine("- 普通列表"), null);
    assert.equal(parseTaskListLine("- [ ] "), null);
});

test("parseDocTaskRow ignores non-task rows and trims leading space in content", () => {
    const parsed = parseDocTaskRow({
        id: "20261230132218-jl3ve38",
        root_id: "20261230132218-ax89wwy",
        hpath: "/__任务列表测试__",
        content: " 测试任务A",
        markdown: "- [ ] 测试任务A",
        created: "2026-12-30 13:22:18",
        updated: "2026-12-30 13:25:00",
    }, today);
    assert.ok(parsed);
    assert.equal(parsed.title, "测试任务A");
    assert.equal(parsed.done, false);
    assert.equal(parsed.createdDate, "2026-12-30");
    assert.equal(parseDocTaskRow({id: "x", markdown: "- 普通列表"}, today), null);
});

test("mergeDocumentTaskList adds, updates, removes, and respects ignored ids", () => {
    const manual = createData("task", "手工本地任务", today, {});
    let file = normalizeStandaloneTasks(null, today);
    file = upsertStandaloneTask(file, {id: "local-1", data: manual, updated: "t0"});

    const first = mergeDocumentTaskList(file, [item()], today);
    assert.equal(first.changed, true);
    assert.equal(first.added, 1);
    assert.equal(first.file.tasks.length, 2);
    const imported = first.file.tasks.find((record) => record.id === item().id);
    assert.ok(imported);
    assert.equal(imported.source, "doc-task-list");
    assert.equal(imported.sourceRootId, item().rootId);
    assert.equal(imported.sourceHpath, item().hpath);
    assert.equal(imported.data.title, "测试任务A");
    assert.equal(imported.data.done, false);

    const unchanged = mergeDocumentTaskList(first.file, [item()], today);
    assert.equal(unchanged.changed, false);

    // 文档块更新：标题与勾选状态同步，插件里已有的优先级保留
    const withPriority = {
        ...first.file,
        tasks: first.file.tasks.map((record) => record.id === item().id
            ? {...record, data: {...record.data, priority: 3 as const}}
            : record),
    };
    const changed = mergeDocumentTaskList(withPriority, [
        item({title: "测试任务A（改）", done: true, updated: "2026-12-30 14:00:00"}),
    ], today);
    assert.equal(changed.changed, true);
    assert.equal(changed.updated, 1);
    const updated = changed.file.tasks.find((record) => record.id === item().id);
    assert.equal(updated?.data.title, "测试任务A（改）");
    assert.equal(updated?.data.done, true);
    assert.equal(updated?.data.status, "done");
    assert.equal(updated?.data.priority, 3);

    // 文档块被删除 → 插件任务同步移除，手工任务保留
    const removed = mergeDocumentTaskList(changed.file, [], today);
    assert.equal(removed.changed, true);
    assert.equal(removed.removed, 1);
    assert.deepEqual(removed.file.tasks.map((record) => record.id), ["local-1"]);

    // 用户已删除过的文档任务 id 不再重复收录
    const ignoredFile = {...first.file, ignoredDocTaskIds: [item().id]};
    const skipped = mergeDocumentTaskList(ignoredFile, [item()], today);
    assert.equal(skipped.changed, false);
});

test("removing an imported doc task remembers its id so it is not re-imported", () => {
    let file = normalizeStandaloneTasks(null, today);
    file = upsertStandaloneTask(file, {
        id: item().id,
        data: createData("task", "文档任务", today),
        source: "doc-task-list",
        sourceRootId: item().rootId,
        sourceHpath: item().hpath,
        sourceUpdated: item().updated,
    });
    const removed = removeStandaloneTask(file, item().id);
    assert.equal(removed.tasks.length, 0);
    assert.deepEqual(removed.ignoredDocTaskIds, [item().id]);

    const merged = mergeDocumentTaskList(removed, [item()], today);
    assert.equal(merged.changed, false);

    // 手工本地任务删除后不需要记入忽略列表
    let local = normalizeStandaloneTasks(null, today);
    local = upsertStandaloneTask(local, {id: "local-1", data: createData("task", "本地", today)});
    assert.deepEqual(removeStandaloneTask(local, "local-1").ignoredDocTaskIds, undefined);
});