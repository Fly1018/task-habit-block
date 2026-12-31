import assert from "node:assert/strict";
import test from "node:test";
import type {ThData} from "../src/core/model";
import {
    executeOpenAction,
    OPEN_ACTION_NAMES,
    OPEN_ACTIONS,
    OPEN_ACTION_EFFECTS,
    OpenApiError,
    type OpenApiAppendResult,
    type OpenApiRow,
    type OpenApiStore,
} from "../src/core/openapi";

const TODAY = "2026-12-28";

class MemoryStore implements OpenApiStore {
    rows: OpenApiRow[] = [];
    private counter = 0;

    async list(): Promise<OpenApiRow[]> {
        return this.rows.map((row) => ({...row, data: JSON.parse(JSON.stringify(row.data)) as ThData}));
    }

    async append(_kind: "task" | "habit", data: ThData, docId?: string, standalone?: boolean): Promise<OpenApiAppendResult> {
        this.counter++;
        const id = `20261228${String(this.counter).padStart(6, "0")}`;
        const local = Boolean(standalone);
        this.rows.push({
            id,
            rootID: local ? "" : (docId || "doc-inbox"),
            box: local ? "" : "box",
            path: local ? "" : "/inbox.sy",
            hpath: local ? "" : "/任务与习惯收件箱",
            data,
            sourceName: local ? "本地任务" : "任务与习惯收件箱",
            updated: TODAY,
            storage: local ? "standalone" : "doc",
        });
        return {
            id,
            docId: local ? "" : (docId || "doc-inbox"),
            docTitle: local ? "本地任务" : "任务与习惯收件箱",
            storage: local ? "standalone" : "doc",
        };
    }

    async update(row: OpenApiRow, next: ThData): Promise<void> {
        const index = this.rows.findIndex((item) => item.id === row.id);
        if (index < 0) {
            throw new Error("row not found");
        }
        this.rows[index] = {...this.rows[index], data: next};
    }

    async remove(row: OpenApiRow): Promise<void> {
        this.rows = this.rows.filter((item) => item.id !== row.id);
    }
}

const run = (store: MemoryStore, input: Record<string, unknown>) =>
    executeOpenAction(store, input, {today: TODAY});

const expectCode = async (promise: Promise<unknown>, code: string): Promise<void> => {
    await assert.rejects(promise, (error: unknown) => {
        assert.ok(error instanceof OpenApiError, `expected OpenApiError, got ${String(error)}`);
        assert.equal(error.code, code);
        return true;
    });
};

test("openapi action catalog includes all 19 actions and effects", () => {
    assert.equal(OPEN_ACTION_NAMES.length, 19);
    assert.equal(OPEN_ACTIONS.length, 19);
    assert.deepEqual(OPEN_ACTION_EFFECTS.backfill, {localRead: true, localWrite: true});
    assert.deepEqual(OPEN_ACTION_EFFECTS.list, {localRead: true});
    assert.deepEqual(OPEN_ACTION_EFFECTS.operate, undefined);
    assert.deepEqual(OPEN_ACTION_EFFECTS.complete, {localRead: true, localWrite: true});
    assert.deepEqual(OPEN_ACTION_EFFECTS.delete, {localRead: true, localWrite: true});
});

test("create task, get by id prefix, and list open tasks", async () => {
    const store = new MemoryStore();
    const created = await run(store, {
        action: "create",
        kind: "task",
        title: "写周报",
        due: "2026-12-29",
        priority: 2,
        estimate: 45,
        tags: ["工作", "#汇报"],
    });
    assert.equal(created.ok, true);
    assert.equal(created.docId, "doc-inbox");
    assert.equal(typeof created.blockId, "string");
    const item = created.item as Record<string, unknown>;
    assert.equal(item.title, "写周报");
    assert.equal(item.status, "todo");
    assert.equal(item.priority, 2);
    assert.equal(item.estimate, 45);
    assert.deepEqual(item.tags, ["工作", "汇报"]);

    const id = String(created.blockId);
    const fetched = await run(store, {action: "get", id: id.slice(0, 10)});
    assert.equal((fetched.item as Record<string, unknown>).id, id);

    const listed = await run(store, {action: "list", kind: "task"});
    assert.equal(listed.total, 1);
    assert.equal(listed.count, 1);
    assert.equal(listed.truncated, false);
    assert.equal((listed.items as Record<string, unknown>[])[0].id, id);
});

test("create habit with quantity and checkin / uncheckin / set_value / bump_value", async () => {
    const store = new MemoryStore();
    const created = await run(store, {
        action: "create",
        kind: "habit",
        title: "喝水",
        tags: "not-array",
    }).catch((error: unknown) => error);
    assert.ok(created instanceof OpenApiError);

    const habit = await run(store, {
        action: "create",
        kind: "habit",
        title: "喝水",
        quantity: {target: 2000, unit: "ml", step: 400},
    });
    const id = String(habit.blockId);
    const item = habit.item as Record<string, unknown>;
    assert.equal(item.quantity && (item.quantity as Record<string, unknown>).target, 2000);
    assert.equal(item.todayValue, 0);
    assert.equal(item.checkedToday, false);

    const bumped = await run(store, {action: "bump_value", id, direction: 1});
    assert.equal((bumped.item as Record<string, unknown>).todayValue, 400);
    assert.equal((bumped.item as Record<string, unknown>).checkedToday, false);
    assert.equal(bumped.changed, true);

    const noop = await run(store, {action: "bump_value", id, direction: 1});
    assert.equal((noop.item as Record<string, unknown>).todayValue, 800);

    const set = await run(store, {action: "set_value", id, value: 2000});
    assert.equal((set.item as Record<string, unknown>).checkedToday, true);
    assert.equal((set.item as Record<string, unknown>).status, "done");

    const checkin = await run(store, {action: "checkin", id});
    assert.equal(checkin.changed, false);
    assert.equal((checkin.item as Record<string, unknown>).checkedToday, true);

    const uncheckin = await run(store, {action: "uncheckin", id});
    assert.equal(uncheckin.changed, true);
    assert.equal((uncheckin.item as Record<string, unknown>).checkedToday, false);
    assert.equal((uncheckin.item as Record<string, unknown>).todayValue, 0);

    const checkinAgain = await run(store, {action: "checkin", id});
    assert.equal((checkinAgain.item as Record<string, unknown>).checkedToday, true);
    assert.equal((checkinAgain.item as Record<string, unknown>).todayValue, 2000);
});

test("update task fields, clear due, replace subtasks, and switch repeat", async () => {
    const store = new MemoryStore();
    const created = await run(store, {action: "create", kind: "task", title: "旧标题", due: "2026-12-30"});
    const id = String(created.blockId);

    const updated = await run(store, {
        action: "update",
        id,
        title: "新标题",
        priority: 3,
        estimate: 90,
        tags: ["工作", "重要"],
        subtasks: [{title: "列提纲", done: true}, "写正文"],
    });
    const item = updated.item as Record<string, unknown>;
    assert.equal(item.title, "新标题");
    assert.equal(item.priority, 3);
    assert.equal(item.estimate, 90);
    assert.deepEqual(item.tags, ["工作", "重要"]);
    assert.deepEqual(item.subtaskProgress, {done: 1, total: 2});
    assert.equal(item.due, "2026-12-30");
    assert.ok((item.subtasks as Record<string, unknown>[]).every((subtask) => String(subtask.id).length > 0));

    const repeat = await run(store, {action: "update", id, repeat: {freq: "weekly", weekdays: [2, 4]}, due: "2026-12-29"});
    assert.deepEqual((repeat.item as Record<string, unknown>).repeat, {freq: "weekly", interval: 1, weekdays: [2, 4]});
    assert.equal((repeat.item as Record<string, unknown>).status, "todo");

    const cleared = await run(store, {action: "update", id, due: "", quantity: null}).catch((error: unknown) => error);
    assert.ok(cleared instanceof OpenApiError);

    const clearTask = await run(store, {action: "update", id, due: "", repeat: null});
    assert.equal((clearTask.item as Record<string, unknown>).due, undefined);
    assert.equal((clearTask.item as Record<string, unknown>).repeat, null);

    await expectCode(run(store, {action: "update", id}), "VALIDATION");
    await expectCode(run(store, {action: "update", id, title: "  "}), "VALIDATION");
    await expectCode(run(store, {action: "update", id, repeat: {freq: "weeklyCount", count: 2}}), "VALIDATION");
});

test("subtasks keep independent settings and ids through OpenAPI create/update", async () => {
    const store = new MemoryStore();
    const created = await run(store, {
        action: "create",
        kind: "task",
        title: "发布新版本",
        subtasks: [
            {
                title: "写发布说明",
                done: false,
                due: "2026-12-29",
                priority: 2,
                estimate: 30,
                tags: ["文档"],
                notes: "附截图",
            },
            "打标签",
        ],
    });
    const id = String(created.blockId);
    let item = created.item as Record<string, unknown>;
    let subtasks = item.subtasks as Record<string, unknown>[];
    assert.equal(subtasks.length, 2);
    const firstId = String(subtasks[0].id);
    assert.ok(firstId.length > 0);
    assert.equal(subtasks[0].due, "2026-12-29");
    assert.equal(subtasks[0].priority, 2);
    assert.equal(subtasks[0].estimate, 30);
    assert.deepEqual(subtasks[0].tags, ["文档"]);
    assert.equal(subtasks[0].notes, "附截图");

    const updated = await run(store, {
        action: "update",
        id,
        subtasks: [
            {id: firstId, title: "写发布说明", done: true, due: "", priority: 0, estimate: 0, tags: [], notes: ""},
            "打标签",
        ],
    });
    item = updated.item as Record<string, unknown>;
    subtasks = item.subtasks as Record<string, unknown>[];
    assert.equal(subtasks[0].id, firstId);
    assert.equal(subtasks[0].done, true);
    assert.equal("due" in subtasks[0], false);
    assert.equal("priority" in subtasks[0], false);
    assert.equal("estimate" in subtasks[0], false);
    assert.equal("tags" in subtasks[0], false);
    assert.equal("notes" in subtasks[0], false);

    await expectCode(run(store, {action: "update", id, subtasks: [{title: "x", due: "2026-02-30"}]}), "VALIDATION");
    await expectCode(run(store, {action: "update", id, subtasks: [{title: "x", priority: 5}]}), "VALIDATION");
    await expectCode(run(store, {action: "update", id, subtasks: [{title: "x", estimate: -1}]}), "VALIDATION");
    await expectCode(run(store, {action: "update", id, subtasks: [{title: "x", notes: 123}]}), "VALIDATION");
    await expectCode(run(store, {action: "update", id, subtasks: [{title: "x", pomodoroPlan: 1000}]}), "VALIDATION");
    await expectCode(run(store, {action: "update", id, subtasks: [{title: "x", pomodoroFocusMinutes: 181}]}), "VALIDATION");
});

test("subtask pomodoro settings and stats survive OpenAPI create/update", async () => {
    const store = new MemoryStore();
    const created = await run(store, {
        action: "create",
        kind: "task",
        title: "季度汇报",
        subtasks: [
            {title: "整理数据", pomodoroPlan: 2, pomodoroFocusMinutes: 30},
            {title: "写初稿", pomodoroPlan: 3},
        ],
    });
    const id = String(created.blockId);
    let item = created.item as Record<string, unknown>;
    let subtasks = item.subtasks as Record<string, unknown>[];
    assert.equal(subtasks[0].pomodoroPlan, 2);
    assert.equal(subtasks[0].pomodoroFocusMinutes, 30);
    assert.equal(subtasks[1].pomodoroPlan, 3);
    const firstId = String(subtasks[0].id);

    const updated = await run(store, {
        action: "update",
        id,
        subtasks: [
            {id: firstId, title: "整理数据", done: false, pomodoroPlan: 4, pomodoroFocusMinutes: 45, pomodoros: 2, focusMinutes: 60},
            {title: "写初稿", pomodoroPlan: 0, pomodoroFocusMinutes: null},
        ],
    });
    item = updated.item as Record<string, unknown>;
    subtasks = item.subtasks as Record<string, unknown>[];
    assert.equal(subtasks[0].id, firstId);
    assert.equal(subtasks[0].pomodoroPlan, 4);
    assert.equal(subtasks[0].pomodoroFocusMinutes, 45);
    assert.equal(subtasks[0].pomodoros, 2);
    assert.equal(subtasks[0].focusMinutes, 60);
    assert.equal("pomodoroPlan" in subtasks[1], false);
    assert.equal("pomodoroFocusMinutes" in subtasks[1], false);
});

test("all subtasks done auto-completes the parent task through OpenAPI", async () => {
    const store = new MemoryStore();
    const created = await run(store, {
        action: "create",
        kind: "task",
        title: "发布新版本",
        subtasks: [{title: "写发布说明", done: false}, "打标签"],
    });
    const id = String(created.blockId);
    let item = created.item as Record<string, unknown>;
    assert.equal(item.status, "todo");
    assert.equal(item.checkedToday, false);
    const firstId = String((item.subtasks as Record<string, unknown>[])[0].id);

    const updated = await run(store, {
        action: "update",
        id,
        subtasks: [
            {id: firstId, title: "写发布说明", done: true},
            {title: "打标签", done: true},
        ],
    });
    item = updated.item as Record<string, unknown>;
    assert.equal(item.status, "done");
    assert.equal(item.checkedToday, true);
    assert.deepEqual(item.subtaskProgress, {done: 2, total: 2});
    const stored = store.rows.find((row) => row.id === id);
    assert.equal(stored?.data.status, "done");
    assert.equal(stored?.data.doneAt, "2026-12-28");

    // create 时子任务已全部完成，也会直接完成父任务
    const autoCreated = await run(store, {
        action: "create",
        kind: "task",
        title: "一次性准备",
        subtasks: [{title: "唯一子任务", done: true}],
    });
    const autoItem = autoCreated.item as Record<string, unknown>;
    assert.equal(autoItem.status, "done");
    assert.equal(autoItem.checkedToday, true);

    // 重复父任务：全部子任务完成 -> 今天这一期完成并推进到下一次
    const repeating = await run(store, {
        action: "create",
        kind: "task",
        title: "每周复盘",
        due: "2026-12-28",
        repeat: {freq: "weekly", interval: 1, weekdays: [1]},
        subtasks: [{title: "整理数据", done: false}],
    });
    const repeatId = String(repeating.blockId);
    const repeatDone = await run(store, {
        action: "update",
        id: repeatId,
        subtasks: [{title: "整理数据", done: true}],
    });
    const repeatItem = repeatDone.item as Record<string, unknown>;
    assert.equal(repeatItem.status, "done");
    assert.equal(repeatItem.doneToday, true);
    assert.equal(repeatItem.checkedToday, true);
    assert.equal(repeatItem.due, "2027-01-04");
    assert.equal(repeatItem.historyCount, 1);
});

test("complete / uncomplete / set_status for one-off tasks", async () => {
    const store = new MemoryStore();
    const created = await run(store, {action: "create", kind: "task", title: "交水费", due: "2026-12-28"});
    const id = String(created.blockId);

    const doing = await run(store, {action: "set_status", id, status: "doing"});
    assert.equal((doing.item as Record<string, unknown>).status, "doing");

    const done = await run(store, {action: "complete", id});
    assert.equal(done.changed, true);
    assert.equal((done.item as Record<string, unknown>).status, "done");

    const doneAgain = await run(store, {action: "complete", id});
    assert.equal(doneAgain.changed, false);

    const undone = await run(store, {action: "uncomplete", id});
    assert.equal(undone.changed, true);
    assert.equal((undone.item as Record<string, unknown>).status, "todo");

    const cancelled = await run(store, {action: "set_status", id, status: "cancelled"});
    assert.equal((cancelled.item as Record<string, unknown>).status, "cancelled");

    await expectCode(run(store, {action: "set_status", id, status: "bogus"}), "VALIDATION");
});

test("postpone, skip and unskip repeating task", async () => {
    const store = new MemoryStore();
    const created = await run(store, {
        action: "create",
        kind: "task",
        title: "每周复盘",
        due: "2026-12-28",
        repeat: {freq: "weekly", weekdays: [1]},
    });
    const id = String(created.blockId);
    assert.equal((created.item as Record<string, unknown>).due, "2026-12-28");

    const postponed = await run(store, {action: "postpone", id, when: "day"});
    assert.equal((postponed.item as Record<string, unknown>).due, "2026-12-29");

    const skipped = await run(store, {action: "skip", id});
    assert.equal(skipped.changed, true);
    assert.equal((skipped.item as Record<string, unknown>).due, "2027-01-04");
    assert.equal((skipped.item as Record<string, unknown>).checkedToday, false);

    const unskipped = await run(store, {action: "unskip", id});
    assert.equal(unskipped.changed, true);
    assert.equal((unskipped.item as Record<string, unknown>).due, "2026-12-29");
    assert.equal((unskipped.item as Record<string, unknown>).skippedToday, false);

    await expectCode(run(store, {action: "unskip", id}), "NOT_SKIPPED");

    const plain = await run(store, {action: "create", kind: "task", title: "一次性"});
    await expectCode(run(store, {action: "skip", id: plain.blockId}), "UNSUPPORTED");
    await expectCode(run(store, {action: "postpone", id: plain.blockId, when: "2027-13-40"}), "VALIDATION");
});

test("habit pause, resume, skip, unskip and paused checkin guard", async () => {
    const store = new MemoryStore();
    const created = await run(store, {action: "create", kind: "habit", title: "跑步"});
    const id = String(created.blockId);

    const skipped = await run(store, {action: "skip", id});
    assert.equal((skipped.item as Record<string, unknown>).skippedToday, true);
    const unskipped = await run(store, {action: "unskip", id});
    assert.equal((unskipped.item as Record<string, unknown>).skippedToday, false);
    const unskipAgain = await run(store, {action: "unskip", id});
    assert.equal(unskipAgain.changed, false);

    const paused = await run(store, {action: "pause", id});
    assert.equal((paused.item as Record<string, unknown>).paused, true);
    assert.equal((paused.item as Record<string, unknown>).status, "paused");
    await expectCode(run(store, {action: "checkin", id}), "PAUSED");
    await expectCode(run(store, {action: "complete", id}), "PAUSED");

    const resumed = await run(store, {action: "resume", id});
    assert.equal((resumed.item as Record<string, unknown>).paused, false);
    const checkin = await run(store, {action: "checkin", id});
    assert.equal((checkin.item as Record<string, unknown>).checkedToday, true);
    assert.equal((checkin.item as Record<string, unknown>).streak, 1);

    const task = await run(store, {action: "create", kind: "task", title: "任务"});
    await expectCode(run(store, {action: "pause", id: task.blockId}), "UNSUPPORTED");
    await expectCode(run(store, {action: "checkin", id: task.blockId}), "UNSUPPORTED");
});

test("list filters by status, tag, query and supports limit", async () => {
    const store = new MemoryStore();
    const overdue = await run(store, {action: "create", kind: "task", title: "逾期报告", due: "2026-12-20", tags: ["工作"]});
    const today = await run(store, {action: "create", kind: "task", title: "今日提交", due: "2026-12-28", tags: ["工作"]});
    const future = await run(store, {action: "create", kind: "task", title: "下周计划", due: "2027-01-04", tags: ["生活"]});
    const done = await run(store, {action: "create", kind: "task", title: "已完成", due: "2026-12-27"});
    await run(store, {action: "complete", id: done.blockId});
    const cancelled = await run(store, {action: "create", kind: "task", title: "已取消"});
    await run(store, {action: "set_status", id: cancelled.blockId, status: "cancelled"});
    const habit = await run(store, {action: "create", kind: "habit", title: "阅读"});

    const open = await run(store, {action: "list"});
    assert.equal(open.total, 4);
    const todayList = await run(store, {action: "list", status: "today"});
    assert.deepEqual((todayList.items as Record<string, unknown>[]).map((item) => item.id).sort(), [
        String(overdue.blockId),
        String(today.blockId),
        String(habit.blockId),
    ].sort());
    const overdueList = await run(store, {action: "list", status: "overdue"});
    assert.equal(overdueList.total, 1);
    assert.equal((overdueList.items as Record<string, unknown>[])[0].id, overdue.blockId);

    const work = await run(store, {action: "list", tag: "#工作"});
    assert.equal(work.total, 2);
    const query = await run(store, {action: "list", query: "计划"});
    assert.equal(query.total, 1);
    assert.equal((query.items as Record<string, unknown>[])[0].id, future.blockId);

    const completed = await run(store, {action: "list", status: "done"});
    assert.equal(completed.total, 1);
    const cancelList = await run(store, {action: "list", status: "cancelled"});
    assert.equal(cancelList.total, 1);

    const limited = await run(store, {action: "list", status: "all", limit: 2});
    assert.equal(limited.total, 6);
    assert.equal(limited.count, 2);
    assert.equal(limited.truncated, true);

    const habits = await run(store, {action: "list", kind: "habit"});
    assert.equal(habits.total, 1);
    assert.equal((habits.items as Record<string, unknown>[])[0].id, habit.blockId);

    await expectCode(run(store, {action: "list", status: "nonsense"}), "VALIDATION");
    await expectCode(run(store, {action: "list", kind: "note"}), "VALIDATION");
});

test("list status inbox and overview count only uncategorized tasks", async () => {
    const store = new MemoryStore();
    const inbox = await run(store, {action: "create", kind: "task", title: "随手记"});
    await run(store, {action: "create", kind: "task", title: "有日期", due: "2026-12-30"});
    await run(store, {action: "create", kind: "task", title: "有标签", tags: ["项目A"]});

    const listed = await run(store, {action: "list", status: "inbox"});
    assert.equal(listed.total, 1);
    assert.equal((listed.items as Record<string, unknown>[])[0].id, inbox.blockId);

    const overview = await run(store, {action: "overview"});
    assert.equal((overview.overview as {tasks: {inbox: number; inboxIds: string[]}}).tasks.inbox, 1);
    assert.deepEqual((overview.overview as {tasks: {inbox: number; inboxIds: string[]}}).tasks.inboxIds, [inbox.blockId]);

    await run(store, {action: "update", id: inbox.blockId, due: "2026-12-29"});
    const afterDate = await run(store, {action: "list", status: "inbox"});
    assert.equal(afterDate.total, 0);

    await run(store, {action: "update", id: inbox.blockId, due: ""});
    await run(store, {action: "update", id: inbox.blockId, tags: ["项目B"]});
    const afterTags = await run(store, {action: "list", status: "inbox"});
    assert.equal(afterTags.total, 0);
});

test("overview summarizes pending, overdue and today habits", async () => {
    const store = new MemoryStore();
    await run(store, {action: "create", kind: "task", title: "逾期", due: "2026-12-20"});
    await run(store, {action: "create", kind: "task", title: "今日", due: "2026-12-28"});
    const habit = await run(store, {action: "create", kind: "habit", title: "喝水"});
    await run(store, {action: "create", kind: "habit", title: "冥想"});
    await run(store, {action: "checkin", id: habit.blockId});

    const result = await run(store, {action: "overview"});
    const overview = result.overview as {
        tasks: Record<string, unknown>;
        habits: Record<string, unknown>;
    };
    assert.equal(overview.tasks.total, 2);
    assert.equal(overview.tasks.pending, 2);
    assert.equal(overview.tasks.overdue, 1);
    assert.equal(overview.tasks.dueToday, 1);
    assert.equal(overview.habits.total, 2);
    assert.equal(overview.habits.checkedToday, 1);
    assert.equal(overview.habits.remainingToday, 1);
});

test("delete requires confirm:true and removes the block", async () => {
    const store = new MemoryStore();
    const created = await run(store, {action: "create", kind: "task", title: "待删除"});
    const id = String(created.blockId);
    await expectCode(run(store, {action: "delete", id}), "CONFIRM_REQUIRED");
    assert.equal(store.rows.length, 1);

    const deleted = await run(store, {action: "delete", id, confirm: true});
    assert.equal(deleted.deleted, true);
    assert.equal(store.rows.length, 0);
    await expectCode(run(store, {action: "get", id}), "NOT_FOUND");
});

test("id resolution handles missing, too-short, ambiguous and exact ids", async () => {
    const store = new MemoryStore();
    const a = await run(store, {action: "create", kind: "task", title: "A"});
    const b = await run(store, {action: "create", kind: "task", title: "B"});
    await expectCode(run(store, {action: "get", id: "2026"}), "AMBIGUOUS_ID");
    await expectCode(run(store, {action: "get", id: "202"}), "VALIDATION");
    await expectCode(run(store, {action: "get", id: "zzzz"}), "NOT_FOUND");
    const exact = await run(store, {action: "get", id: a.blockId});
    assert.equal((exact.item as Record<string, unknown>).title, "A");
    assert.equal((b.item as Record<string, unknown>).title, "B");
    await expectCode(run(store, {action: "get", id: "20261228"}), "AMBIGUOUS_ID");
});

test("unknown action and missing action are rejected with helpful errors", async () => {
    const store = new MemoryStore();
    await expectCode(run(store, {action: "explode"}), "VALIDATION");
    await expectCode(run(store, {}), "VALIDATION");
    await expectCode(run(store, {action: "set_value", id: "20261228000001", value: 1}), "NOT_FOUND");
    const task = await run(store, {action: "create", kind: "task", title: "普通任务"});
    await expectCode(run(store, {action: "set_value", id: task.blockId, value: 10}), "UNSUPPORTED");
    const habit = await run(store, {action: "create", kind: "habit", title: "普通习惯"});
    await expectCode(run(store, {action: "bump_value", id: habit.blockId}), "UNSUPPORTED");
});

test("task projectId: create, get, filter, update and clear through OpenAPI", async () => {
    const store = new MemoryStore();
    const projectTask = await run(store, {
        action: "create",
        kind: "task",
        title: "项目任务",
        projectId: "prj_demo",
    });
    assert.equal((projectTask.item as Record<string, unknown>).projectId, "prj_demo");
    await run(store, {action: "create", kind: "task", title: "普通任务"});

    const listed = await run(store, {action: "list", status: "all", projectId: "prj_demo"});
    assert.equal(listed.total, 1);
    const ids = (listed.items as Record<string, unknown>[]).map((item) => item.id);
    assert.deepEqual(ids, [projectTask.blockId]);

    const updated = await run(store, {action: "update", id: projectTask.blockId, projectId: "  prj_other  "});
    assert.equal((updated.item as Record<string, unknown>).projectId, "prj_other");

    const cleared = await run(store, {action: "update", id: projectTask.blockId, projectId: ""});
    assert.equal((cleared.item as Record<string, unknown>).projectId, undefined);

    const habit = await run(store, {action: "create", kind: "habit", title: "习惯"});
    await expectCode(run(store, {action: "update", id: habit.blockId, projectId: "prj_demo"}), "UNSUPPORTED");
});

test("create with writeToDocument=false returns a standalone item and never touches docId", async () => {
    const store = new MemoryStore();
    const created = await run(store, {
        action: "create",
        kind: "task",
        title: "不写文档的任务",
        due: "2026-12-30",
        writeToDocument: false,
    });
    assert.equal(created.ok, true);
    assert.equal(created.storage, "standalone");
    assert.equal(created.writtenToDocument, false);
    assert.equal(created.docId, "");
    const item = created.item as Record<string, unknown>;
    assert.equal(item.storage, "standalone");
    assert.equal(item.writtenToDocument, false);
    assert.equal(item.docId, "");
    assert.equal(item.sourceName, "本地任务");
    assert.equal(store.rows[0].storage, "standalone");

    const listed = await run(store, {action: "list", status: "open"});
    assert.equal(listed.total, 1);
    const listedItem = (listed.items as Record<string, unknown>[])[0];
    assert.equal(listedItem.storage, "standalone");
    assert.equal(listedItem.writtenToDocument, false);

    const done = await run(store, {action: "complete", id: created.blockId});
    assert.equal((done.item as Record<string, unknown>).status, "done");
    await run(store, {action: "delete", id: created.blockId, confirm: true});
    assert.equal(store.rows.length, 0);
});

test("writeToDocument=false rejects a conflicting docId", async () => {
    const store = new MemoryStore();
    await expectCode(run(store, {
        action: "create",
        kind: "task",
        title: "冲突",
        docId: "doc-1",
        writeToDocument: false,
    }), "VALIDATION");
});

test("writeToDocument defaults to true and writes through the document path", async () => {
    const store = new MemoryStore();
    const created = await run(store, {action: "create", kind: "task", title: "写文档"});
    assert.equal(created.storage, "doc");
    assert.equal(created.writtenToDocument, true);
    assert.equal(created.docId, "doc-inbox");
    assert.equal((created.item as Record<string, unknown>).storage, "doc");
});

test("repeat supports workday, skipHolidays and monthly last day through OpenAPI", async () => {
    const store = new MemoryStore();
    const task = await run(store, {
        action: "create",
        kind: "task",
        title: "每个工作日站会",
        repeat: {freq: "workday", interval: 3, skipHolidays: true},
    });
    assert.deepEqual((task.item as Record<string, unknown>).repeat, {freq: "workday", interval: 1});

    const habit = await run(store, {
        action: "create",
        kind: "habit",
        title: "工作日喝咖啡",
        repeat: {freq: "daily", interval: 1, skipHolidays: true},
    });
    assert.deepEqual((habit.item as Record<string, unknown>).repeat, {freq: "daily", interval: 1, skipHolidays: true});

    const monthly = await run(store, {
        action: "create",
        kind: "habit",
        title: "月底对账",
        repeat: {freq: "monthly", interval: 1, day: 31},
    });
    assert.deepEqual((monthly.item as Record<string, unknown>).repeat, {freq: "monthly", interval: 1, day: 31});

    const yearly = await run(store, {
        action: "create",
        kind: "habit",
        title: "周年纪念",
        repeat: {freq: "yearly", interval: 1, month: 6, day: 18},
    });
    assert.deepEqual((yearly.item as Record<string, unknown>).repeat, {freq: "yearly", interval: 1, month: 6, day: 18});

    await expectCode(run(store, {
        action: "create",
        kind: "task",
        title: "非法规则",
        repeat: {freq: "quarterly"},
    }), "VALIDATION");
});

test("backfill action checks habit dates and writes history", async () => {
    const store = new MemoryStore();
    const task = await run(store, {action: "create", kind: "task", title: "普通任务"});
    await expectCode(run(store, {action: "backfill", id: task.blockId, date: "2026-12-25"}), "UNSUPPORTED");

    const habit = await run(store, {action: "create", kind: "habit", title: "背单词"});
    const habitRow = store.rows.find((row) => row.id === habit.blockId);
    assert.ok(habitRow);
    habitRow.data.created = "2026-12-20";
    await expectCode(run(store, {action: "backfill", id: habit.blockId, date: TODAY}), "VALIDATION");
    await expectCode(run(store, {action: "backfill", id: habit.blockId, date: "2026-12-19"}), "VALIDATION");
    await expectCode(run(store, {action: "backfill", id: habit.blockId, date: "bad-date"}), "VALIDATION");

    const done = await run(store, {action: "backfill", id: habit.blockId, date: "2026-12-25"});
    assert.equal(done.ok, true);
    assert.equal(done.today, TODAY);
    const item = done.item as Record<string, unknown>;
    assert.equal(item.historyCount, 1);
    assert.deepEqual(store.rows.find((row) => row.id === habit.blockId)?.data.history, ["2026-12-25"]);
    await expectCode(run(store, {action: "backfill", id: habit.blockId, date: "2026-12-25"}), "VALIDATION");
});
test("task start and dependsOn: create, update, cycle rejection and clear through OpenAPI", async () => {
    const store = new MemoryStore();
    const a = await run(store, {action: "create", kind: "task", title: "前置", start: "2026-12-28", due: "2026-12-30"});
    const aId = String(a.blockId);
    const b = await run(store, {
        action: "create",
        kind: "task",
        title: "后续",
        start: "2026-12-31",
        due: "2027-01-03",
        dependsOn: [aId],
    });
    const bId = String(b.blockId);
    const bItem = b.item as Record<string, unknown>;
    assert.equal(bItem.start, "2026-12-31");
    assert.deepEqual(bItem.dependsOn, [aId]);

    const aItem = (await run(store, {action: "get", id: aId})).item as Record<string, unknown>;
    assert.equal(aItem.start, "2026-12-28");
    assert.equal(aItem.dependsOn, undefined);

    // 让前置任务反过来依赖后续任务会形成循环
    await expectCode(run(store, {action: "update", id: aId, dependsOn: [bId]}), "VALIDATION");
    // 引用不存在的任务被拒绝
    await expectCode(run(store, {action: "update", id: bId, dependsOn: ["not-a-task"]}), "VALIDATION");
    // 习惯不支持 start / dependsOn
    const habit = await run(store, {action: "create", kind: "habit", title: "习惯"});
    await expectCode(run(store, {action: "update", id: habit.blockId, start: "2026-12-28"}), "UNSUPPORTED");

    const updated = await run(store, {action: "update", id: bId, start: "2027-01-01", dependsOn: []});
    const item = updated.item as Record<string, unknown>;
    assert.equal(item.start, "2027-01-01");
    assert.equal(item.dependsOn, undefined);
});
