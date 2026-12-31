import assert from "node:assert/strict";
import {describe, it} from "node:test";
import {
    applyFeishuRemoteCompletion,
    applyFeishuRemoteTaskToLocal,
    feishuDueToLocal,
    feishuLocalDoneTimestamp,
    feishuRemoteTasksDiffer,
    feishuSignatureReminder,
    feishuTaskCompleteBody,
    feishuTaskUpdateBody,
    normalizeFeishuSettings,
    normalizeFeishuSyncState,
    parseFeishuRemoteTask,
} from "../src/core/feishu";
import {normalizeData, type ThData} from "../src/core/model";

const TODAY = "2026-12-30";
const TZ_TIME = new Date(2027, 0, 5, 10, 30, 0).getTime();

const makeTask = (partial: Record<string, unknown> = {}): ThData =>
    normalizeData({kind: "task", title: "本地任务", created: "2026-12-01", ...partial}, "task", TODAY);

describe("飞书任务双向同步纯函数", () => {
    it("设置默认开启双向同步，并可关闭", () => {
        assert.equal(normalizeFeishuSettings({}).twoWaySync, true);
        assert.equal(normalizeFeishuSettings({twoWaySync: false}).twoWaySync, false);
    });

    it("同步状态兼容旧映射，并保留远端快照", () => {
        const state = normalizeFeishuSyncState({
            tasks: {
                "task:old": {guid: "g-old", signature: "{\"summary\":\"旧\"}"},
                "task:new": {
                    guid: "g-new",
                    signature: "{\"summary\":\"新\"}",
                    remote: {summary: "新", dueMs: TZ_TIME, isAllDay: false, completedAt: 0},
                },
                "task:bad": {guid: "", signature: "x"},
            },
        });
        assert.deepEqual(state.tasks["task:old"], {guid: "g-old", signature: "{\"summary\":\"旧\"}"});
        assert.equal(state.tasks["task:new"]?.remote?.summary, "新");
        assert.equal(state.tasks["task:new"]?.remote?.dueMs, TZ_TIME);
        assert.equal(state.tasks["task:bad"], undefined);
    });

    it("解析飞书任务详情：未完成、截止时间与已完成时间", () => {
        const normal = parseFeishuRemoteTask({
            summary: "  写周报  ",
            due: {timestamp: String(TZ_TIME), is_all_day: false},
            completed_at: "0",
        });
        assert.deepEqual(normal, {summary: "写周报", dueMs: TZ_TIME, isAllDay: false, completedAt: 0});

        const completed = parseFeishuRemoteTask({
            summary: "已完成任务",
            due: {timestamp: "0", is_all_day: false},
            completed_at: "1798761600000",
        });
        assert.equal(completed.dueMs, 0);
        assert.equal(completed.completedAt, 1798761600000);

        assert.deepEqual(parseFeishuRemoteTask(null), {summary: "", dueMs: 0, isAllDay: false, completedAt: 0});
    });

    it("检测飞书端标题、截止时间与完成状态变化", () => {
        const base = {summary: "A", dueMs: TZ_TIME, isAllDay: false, completedAt: 0};
        assert.equal(feishuRemoteTasksDiffer(base, {...base}), false);
        assert.equal(feishuRemoteTasksDiffer(base, {...base, summary: "B"}), true);
        assert.equal(feishuRemoteTasksDiffer(base, {...base, dueMs: TZ_TIME + 30 * 60_000}), true);
        assert.equal(feishuRemoteTasksDiffer(base, {...base, completedAt: 1798761600000}), true);
        const done = {...base, completedAt: 1798761600000};
        assert.equal(feishuRemoteTasksDiffer(done, {...done, completedAt: done.completedAt + 5000}), false);
    });

    it("把飞书截止时间转换为本地日期与提醒时间", () => {
        assert.deepEqual(
            feishuDueToLocal({dueMs: TZ_TIME, isAllDay: false}),
            {due: "2027-01-05", remindTime: "10:30"},
        );
        assert.deepEqual(
            feishuDueToLocal({dueMs: Date.UTC(2027, 0, 5), isAllDay: true}),
            {due: "2027-01-05"},
        );
        assert.deepEqual(feishuDueToLocal({dueMs: 0, isAllDay: false}), {});
    });

    it("飞书端改标题与截止时间可拉回本地，并保留其余字段", () => {
        const data = makeTask({title: "原标题", due: "2027-01-05", remindTime: "10:00", priority: 3, tags: ["工作"]});
        const result = applyFeishuRemoteTaskToLocal(data, {
            summary: "飞书标题",
            dueMs: new Date(2027, 0, 6, 11, 30, 0).getTime(),
            isAllDay: false,
            completedAt: 0,
        }, TODAY);
        assert.equal(result.changed, true);
        assert.equal(result.data.title, "飞书标题");
        assert.equal(result.data.due, "2027-01-06");
        assert.equal(result.data.remindTime, "11:30");
        assert.equal(result.data.priority, 3);
        assert.deepEqual(result.data.tags, ["工作"]);
        assert.equal(data.title, "原标题", "不修改原对象");
    });

    it("内容一致时不变更本地任务；飞书清空截止时间时同步清空", () => {
        const data = makeTask({title: "一致任务", due: "2027-01-05", remindTime: "10:30"});
        const same = applyFeishuRemoteTaskToLocal(data, {
            summary: "一致任务",
            dueMs: TZ_TIME,
            isAllDay: false,
            completedAt: 0,
        }, TODAY);
        assert.equal(same.changed, false);
        assert.equal(same.data, data);

        const cleared = applyFeishuRemoteTaskToLocal(data, {
            summary: "一致任务",
            dueMs: 0,
            isAllDay: false,
            completedAt: 0,
        }, TODAY);
        assert.equal(cleared.changed, true);
        assert.equal(cleared.data.due, undefined);
        assert.equal(cleared.data.remindTime, undefined);
    });

    it("飞书端完成任务：一次性任务标记完成，重复任务完成当天并推进下一次", () => {
        const once = makeTask({title: "一次性", due: "2026-12-31"});
        const done = applyFeishuRemoteCompletion(once, TODAY, new Date(2027, 0, 2, 9, 0, 0).getTime());
        assert.equal(done.status, "done");
        assert.equal(done.doneAt, "2027-01-02");

        const repeat = makeTask({title: "每天背单词", due: "2026-12-30", repeat: {freq: "daily", interval: 1}, history: []});
        const advanced = applyFeishuRemoteCompletion(repeat, TODAY, new Date(2026, 11, 30, 20, 0, 0).getTime());
        assert.ok((advanced.history ?? []).includes("2026-12-30"));
        assert.equal(advanced.due, "2026-12-31");

        const already = makeTask({title: "已取消", status: "cancelled"});
        assert.equal(applyFeishuRemoteCompletion(already, TODAY, Date.now()), already);
    });

    it("构造飞书任务 PATCH 请求体与完成请求体", () => {
        const body = feishuTaskUpdateBody({summary: "新标题", description: "说明", dueMs: TZ_TIME});
        assert.deepEqual(body, {
            task: {
                summary: "新标题",
                description: "说明",
                due: {timestamp: String(TZ_TIME), is_all_day: false},
            },
            update_fields: ["summary", "description", "due"],
        });
        assert.deepEqual(feishuTaskCompleteBody(1798761600123, true), {
            task: {completed_at: "1798761600123"},
            update_fields: ["completed_at"],
        });
        assert.deepEqual(feishuTaskCompleteBody(0, false), {
            task: {completed_at: "0"},
            update_fields: ["completed_at"],
        });
    });

    it("读取签名中的提醒分钟数，并把本地完成日转为飞书时间戳", () => {
        assert.equal(feishuSignatureReminder(JSON.stringify({summary: "A", reminderMinutes: 15})), 15);
        assert.equal(feishuSignatureReminder(JSON.stringify({summary: "A"})), null);
        assert.equal(feishuSignatureReminder("not-json"), null);

        const noon = feishuLocalDoneTimestamp("2027-01-02", 0);
        assert.equal(new Date(noon).getFullYear(), 2027);
        assert.equal(new Date(noon).getMonth(), 0);
        assert.equal(new Date(noon).getDate(), 2);
        assert.equal(new Date(noon).getHours(), 12);
        assert.equal(feishuLocalDoneTimestamp(undefined, 123456), 123456);
    });
});
