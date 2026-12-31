import assert from "node:assert/strict";
import {describe, it} from "node:test";
import {
    applyPatch,
    bumpHabitValue,
    logHabitValue,
    setKind,
    toggleCheck,
} from "../src/core/actions";
import {
    defaultQuantityStep,
    normalizeData,
    normalizeEstimate,
    normalizeQuantity,
} from "../src/core/model";
import {habitRates, rateOf, rangeValuesTotal, weeklyRateSeries} from "../src/core/stats";
import {
    buildLocalReview,
    buildTaskTriage,
    habitTrendSummary,
    taskCompletionSeries,
    taskWorkload,
} from "../src/core/insights";
import {buildReport, type ReportConfig, type ReportEntity} from "../src/core/report";
import {normalizeQuickAddInput, normalizeSettings} from "../src/core/settings";
import {buildReviewMessages, buildTriageMessages, parseTriageResponse, resolveChatUrl} from "../src/core/ai";

const TODAY = "2026-12-28";

const task = (id: string, partial: Record<string, unknown> = {}, docTitle = "文档A"): ReportEntity => ({
    id,
    data: normalizeData({kind: "task", title: id, created: "2026-12-01", ...partial}, "task", TODAY),
    docTitle,
});

const habit = (id: string, partial: Record<string, unknown> = {}, docTitle = "文档B"): ReportEntity => ({
    id,
    data: normalizeData({kind: "habit", title: id, created: "2026-12-21", repeat: {freq: "daily", interval: 1}, ...partial}, "habit", TODAY),
    docTitle,
});

describe("预计耗时与数量型习惯模型", () => {
    it("预计耗时归一化", () => {
        assert.equal(normalizeEstimate("30.4"), 30);
        assert.equal(normalizeEstimate(0), undefined);
        assert.equal(normalizeEstimate(-5), undefined);
        assert.equal(normalizeEstimate(2000), 1440);
        assert.equal(normalizeEstimate(""), undefined);
        const data = normalizeData({kind: "task", title: "写周报", estimate: 45}, "task", TODAY);
        assert.equal(data.estimate, 45);
        const habitData = normalizeData({kind: "habit", title: "喝水", estimate: 30}, "habit", TODAY);
        assert.equal(habitData.estimate, undefined);
    });

    it("数量目标归一化与默认步长", () => {
        const q = normalizeQuantity({target: 2000, unit: " ml ", step: 250});
        assert.deepEqual(q, {target: 2000, unit: "ml", step: 250});
        assert.deepEqual(normalizeQuantity({target: "30", unit: "  "}), {target: 30});
        assert.equal(normalizeQuantity({target: 0}), undefined);
        assert.equal(defaultQuantityStep({target: 2000}), 200);
        assert.equal(defaultQuantityStep({target: 30}), 3);
        assert.equal(defaultQuantityStep({target: 5}), 1);
        assert.equal(defaultQuantityStep({target: 30, step: 2}), 2);
    });

    it("数量习惯 values 与 history 同步", () => {
        const data = normalizeData({
            kind: "habit",
            title: "阅读",
            repeat: {freq: "daily", interval: 1},
            quantity: {target: 30, unit: "页"},
            values: {"2026-12-27": 20, "2026-12-28": 30},
            history: ["2026-12-27"],
        }, "habit", TODAY);
        assert.deepEqual(data.values, {"2026-12-27": 20, "2026-12-28": 30});
        assert.deepEqual(data.history, ["2026-12-28"]);
    });
});

describe("数量型习惯操作", () => {
    const base = () => normalizeData({
        kind: "habit",
        title: "喝水",
        repeat: {freq: "daily", interval: 1},
        quantity: {target: 2000, unit: "ml", step: 500},
    }, "habit", TODAY);

    it("记录实际值达到目标自动打卡，低于目标取消打卡", () => {
        const partial = logHabitValue(base(), 500, TODAY);
        assert.equal(partial.values?.[TODAY], 500);
        assert.equal((partial.history ?? []).includes(TODAY), false);
        assert.equal(partial.log?.[partial.log.length - 1]?.op, "progress");

        const done = logHabitValue(partial, 2000, TODAY);
        assert.equal(done.values?.[TODAY], 2000);
        assert.equal((done.history ?? []).includes(TODAY), true);
        assert.equal(done.log?.[done.log.length - 1]?.op, "checkin");
        assert.equal(done.log?.[done.log.length - 1]?.to, "2000 ml");

        const back = logHabitValue(done, 800, TODAY);
        assert.equal(back.values?.[TODAY], 800);
        assert.equal((back.history ?? []).includes(TODAY), false);
        assert.equal(back.log?.[back.log.length - 1]?.op, "progress");
    });

    it("步进增减与清零", () => {
        const inc = bumpHabitValue(base(), 1, TODAY);
        assert.equal(inc.values?.[TODAY], 500);
        const inc2 = bumpHabitValue(inc, 1, TODAY);
        assert.equal(inc2.values?.[TODAY], 1000);
        const zero = logHabitValue(inc2, 0, TODAY);
        assert.equal(zero.values, undefined);
    });

    it("整日打卡切换与暂停保护", () => {
        const checked = toggleCheck(base(), TODAY);
        assert.equal(checked.values?.[TODAY], 2000);
        assert.equal((checked.history ?? []).includes(TODAY), true);
        const unchecked = toggleCheck(checked, TODAY);
        assert.equal(unchecked.values, undefined);
        assert.equal((unchecked.history ?? []).includes(TODAY), false);

        const paused = normalizeData({
            kind: "habit",
            title: "暂停喝水",
            repeat: {freq: "daily", interval: 1},
            quantity: {target: 2000, unit: "ml"},
            pauses: [{start: "2026-12-27"}],
        }, "habit", TODAY);
        assert.equal(logHabitValue(paused, 2000, TODAY), paused);
    });

    it("applyPatch 处理预计耗时与数量目标，切换类型清理不适用字段", () => {
        const t = normalizeData({kind: "task", title: "任务"}, "task", TODAY);
        const estimated = applyPatch(t, {estimate: 40}, TODAY);
        assert.equal(estimated.estimate, 40);
        assert.equal(applyPatch(estimated, {estimate: null}, TODAY).estimate, undefined);

        const h = normalizeData({
            kind: "habit",
            title: "阅读",
            repeat: {freq: "daily", interval: 1},
            quantity: {target: 30, unit: "页"},
            values: {[TODAY]: 12},
        }, "habit", TODAY);
        assert.equal(h.values?.[TODAY], 12);
        const cleared = applyPatch(h, {quantity: null}, TODAY);
        assert.equal(cleared.quantity, undefined);
        assert.equal(cleared.values, undefined);

        const asHabit = setKind(estimated, "habit", TODAY);
        assert.equal(asHabit.estimate, undefined);
        const asTask = setKind(h, "task", TODAY);
        assert.equal(asTask.quantity, undefined);
        assert.equal(asTask.values, undefined);
    });
});

describe("完成率与趋势统计", () => {
    const h = normalizeData({
        kind: "habit",
        title: "早起",
        created: "2026-12-21",
        repeat: {freq: "daily", interval: 1},
        history: ["2026-12-22", "2026-12-23", "2026-12-28"],
    }, "habit", TODAY);

    it("本周 / 本月 / 近 90 天完成率", () => {
        const rates = habitRates(h.repeat!, "2026-12-21", h.history ?? [], TODAY);
        assert.equal(rates.week.done, 1);
        assert.equal(rates.week.expected, 1);
        assert.equal(rates.week.rate, 1);
        assert.equal(rates.month.done, 3);
        assert.equal(rates.month.expected, 8);
        assert.equal(Math.round(rates.month.rate * 1000) / 1000, 0.375);
        assert.equal(rates.last90.done, 3);
        assert.equal(rates.last90.expected, 8);
        assert.equal(rateOf(0, 0), 0);
    });

    it("8 周完成率序列最后一项是本周", () => {
        const series = weeklyRateSeries(h.repeat!, "2026-12-21", h.history ?? [], TODAY, 8);
        assert.equal(series.length, 8);
        const last = series[series.length - 1];
        assert.equal(last.start, "2026-12-28");
        assert.equal(last.end, TODAY);
        assert.equal(last.done, 1);
        assert.equal(last.rate, 1);
        const prev = series[series.length - 2];
        assert.equal(prev.start, "2026-12-21");
        assert.equal(prev.end, "2026-12-27");
        assert.equal(prev.done, 2);
        assert.equal(prev.expected, 7);
    });

    it("区间数量合计", () => {
        assert.equal(rangeValuesTotal({"2026-12-27": 30, "2026-12-28": 20.5, "2026-12-20": 100}, "2026-12-21", TODAY), 50.5);
        assert.equal(rangeValuesTotal(undefined, "2026-12-01", TODAY), 0);
    });
});

describe("工作量、趋势与本地整理", () => {
    const entities: ReportEntity[] = [
        task("overdue", {due: "2026-12-26", estimate: 30, priority: 1}),
        task("todayA", {due: TODAY, estimate: 60, priority: 2}),
        task("tomorrow", {due: "2026-12-29", estimate: 45}),
        task("future", {due: "2027-01-10", estimate: 100}),
        task("unscheduled", {estimate: 20}),
        task("doneToday", {due: TODAY, estimate: 90, status: "done"}),
    ];

    it("7 天工作量与逾期/无日期统计", () => {
        const w = taskWorkload(entities, TODAY, 7);
        assert.equal(w.days.length, 7);
        assert.equal(w.todayMinutes, 90);
        assert.equal(w.weekMinutes, 135);
        assert.equal(w.overdueCount, 1);
        assert.equal(w.unscheduledCount, 1);
        assert.equal(w.pendingCount, 5);
        assert.equal(w.days[0].overdueCount, 1);
        assert.equal(w.days[0].count, 2);
        assert.equal(w.days[1].minutes, 45);
    });

    it("任务完成趋势按完成日期去重", () => {
        const list: ReportEntity[] = [
            task("once", {status: "done", doneAt: "2026-12-27"}),
            task("repeat", {repeat: {freq: "daily", interval: 1}, due: TODAY, log: [
                {d: "2026-12-27", op: "complete"},
                {d: "2026-12-28", op: "complete"},
            ]}),
        ];
        const series = taskCompletionSeries(list, TODAY, 3);
        assert.deepEqual(series.map((item) => item.date), ["2026-12-26", "2026-12-27", "2026-12-28"]);
        assert.deepEqual(series.map((item) => item.count), [0, 2, 1]);
    });

    it("习惯趋势汇总包含完成率、连续天数与数量累计", () => {
        const data = normalizeData({
            kind: "habit",
            title: "阅读",
            created: "2026-12-21",
            repeat: {freq: "daily", interval: 1},
            quantity: {target: 30, unit: "页"},
            values: {"2026-12-27": 30, "2026-12-28": 30, "2026-11-01": 10},
            history: ["2026-12-27", "2026-12-28"],
        }, "habit", TODAY);
        const summary = habitTrendSummary(data, TODAY, 8, "h1");
        assert.equal(summary.id, "h1");
        assert.equal(summary.current, 2);
        assert.equal(summary.best, 2);
        assert.equal(summary.totalDone, 2);
        assert.equal(summary.weekly.length, 8);
        assert.equal(summary.weekly[7].rate, 1);
        assert.equal(summary.valuesTotal30, 60);
        assert.equal(summary.quantity?.unit, "页");
    });

    it("本地任务整理建议", () => {
        const old = buildTaskTriage([task("old", {due: "2026-12-23", priority: 0})], TODAY);
        assert.equal(old[0]?.field, "due");
        assert.equal(old[0]?.value, "2026-12-29");

        const urgent = buildTaskTriage([task("urgent", {priority: 3})], TODAY);
        assert.equal(urgent[0]?.field, "due");
        assert.equal(urgent[0]?.value, TODAY);

        const estimate = buildTaskTriage([task("est", {due: TODAY})], TODAY);
        assert.equal(estimate[0]?.field, "estimate");
        assert.equal(estimate[0]?.value, 30);

        const split = buildTaskTriage([task("big", {due: "2027-01-05", estimate: 180})], TODAY);
        assert.equal(split[0]?.field, "note");
        assert.equal(split[0]?.value, undefined);
    });

    it("本地复盘输出 Markdown 并包含关键数字", () => {
        const list = [...entities, habit("read", {history: ["2026-12-28"]})];
        const md = buildLocalReview(list, TODAY, 7);
        assert.match(md, /^## 复盘 /);
        assert.match(md, /### 完成情况/);
        assert.match(md, /### 工作量/);
        assert.match(md, /待办 5 项/);
        assert.match(md, /read/);
    });
});

describe("自定义统计报表", () => {
    const entities: ReportEntity[] = [
        task("t1", {tags: ["工作"], due: "2026-12-27", estimate: 30}, "文档A"),
        task("t2", {tags: ["工作", "紧急"], status: "done", doneAt: TODAY, estimate: 40}, "文档A"),
        task("t3", {tags: ["健康"], due: TODAY}, "文档B"),
        habit("h1", {history: ["2026-12-28", "2026-12-27"]}, "文档B"),
    ];

    it("按标签分组统计任务指标", () => {
        const config: ReportConfig = {
            id: "r1",
            name: "标签报表",
            source: "task",
            rangeDays: 30,
            groupBy: "tag",
            metrics: ["count", "done", "pending", "overdue", "minutes"],
        };
        const result = buildReport(entities, config, TODAY);
        assert.deepEqual(result.columns, config.metrics);
        const byLabel = Object.fromEntries(result.rows.map((row) => [row.label, row.values]));
        assert.equal(byLabel["工作"].count, 2);
        assert.equal(byLabel["工作"].done, 1);
        assert.equal(byLabel["工作"].pending, 1);
        assert.equal(byLabel["工作"].overdue, 1);
        assert.equal(byLabel["工作"].minutes, 30);
        assert.equal(byLabel["健康"].count, 1);
        assert.equal(result.totals.count, 3);
        assert.equal(result.totals.done, 1);
        assert.equal(result.totals.pending, 2);
        assert.equal(result.totals.overdue, 1);
        assert.equal(result.totals.minutes, 30);
    });

    it("习惯报表统计打卡次数、完成率与连续天数", () => {
        const config: ReportConfig = {
            id: "r2",
            name: "习惯报表",
            source: "habit",
            rangeDays: 7,
            groupBy: "none",
            metrics: ["count", "checkins", "rate", "streak"],
        };
        const result = buildReport(entities, config, TODAY);
        assert.equal(result.rows.length, 1);
        const values = result.rows[0].values;
        assert.equal(values.count, 1);
        assert.equal(values.checkins, 2);
        assert.equal(values.streak, 2);
        // 近 7 天从 12-22 起，习惯创建于 12-21，应完成 7 天、完成 2 天
        assert.equal(Math.round(values.rate * 1000) / 1000, Math.round((2 / 7) * 1000) / 1000);
    });

    it("按来源文档分组并忽略无效配置值", () => {
        const result = buildReport(entities, {
            id: "r3",
            name: "来源报表",
            source: "task",
            rangeDays: 999 as unknown as number,
            groupBy: "source",
            metrics: ["count", "unknown"] as unknown as ReportConfig["metrics"],
        }, TODAY);
        assert.equal(result.config.rangeDays, 30);
        assert.deepEqual(result.columns, ["count"]);
        assert.deepEqual(result.rows.map((row) => row.label).sort(), ["文档A", "文档B"]);
    });
});

describe("插件设置、快速新增输入与 AI 解析", () => {
    it("设置归一化与默认值", () => {
        const def = normalizeSettings(undefined);
        assert.equal(def.reminderEnabled, true);
        assert.equal(def.quickAddDocMode, "inbox");
        assert.equal(def.quickAddWriteToDocument, false);
        assert.equal(normalizeSettings({quickAddWriteToDocument: true}).quickAddWriteToDocument, true);
        assert.equal(normalizeSettings({quickAddWriteToDocument: "yes"}).quickAddWriteToDocument, false);
        assert.equal(normalizeSettings({quickAddDocMode: "daily"}).quickAddDocMode, "daily");
        assert.equal(normalizeSettings({quickAddDocMode: "doc", quickAddDocId: "d1"}).quickAddDocMode, "doc");
        assert.equal(normalizeSettings({quickAddDocMode: "bogus"}).quickAddDocMode, "inbox");
        assert.deepEqual(def.focusIds, []);
        assert.equal(def.ai.model, "gpt-4o-mini");
        assert.equal(def.ai.apiKey, "");

        const custom = normalizeSettings({
            reminderEnabled: false,
            focusDate: "2026-12-28",
            focusIds: ["a", "a", "b", "c", "d"],
            savedFilters: [
                {id: "f1", name: " 今天 ", status: "done", due: "week", query: "报告"},
                {name: ""},
                {id: "f2", name: "全部", status: "bad", due: "bad"},
            ],
            reports: [{id: "r1", name: "报表", source: "habit", rangeDays: 7, groupBy: "tag", metrics: ["checkins"]}],
            ai: {url: " https://example.com/v1 ", model: " deepseek-chat ", apiKey: " sk-test "},
            quickAddDocId: " doc1 ",
        });
        assert.equal(custom.reminderEnabled, false);
        assert.equal(custom.focusDate, "2026-12-28");
        assert.deepEqual(custom.focusIds, ["a", "b", "c"]);
        assert.equal(custom.savedFilters.length, 2);
        assert.equal(custom.savedFilters[0].name, "今天");
        assert.equal(custom.savedFilters[1].status, "open");
        assert.equal(custom.reports.length, 1);
        assert.deepEqual(custom.reports[0].metrics, ["checkins"]);
        assert.equal(custom.ai.url, "https://example.com/v1");
        assert.equal(custom.ai.model, "deepseek-chat");
        assert.equal(custom.ai.apiKey, "sk-test");
        assert.equal(custom.quickAddDocId, "doc1");
    });

    it("快速新增输入校验", () => {
        assert.equal(normalizeQuickAddInput({kind: "task", title: "   "}), undefined);
        const t = normalizeQuickAddInput({
            kind: "task",
            title: " 写方案 ",
            due: "2026-99-99",
            priority: 3,
            estimate: 5000,
            tags: ["工作", ""],
        });
        assert.equal(t?.title, "写方案");
        assert.equal(t?.due, undefined);
        assert.equal(t?.priority, 3);
        assert.equal(t?.estimate, 1440);
        assert.deepEqual(t?.tags, ["工作"]);
        const h = normalizeQuickAddInput({
            kind: "habit",
            title: "喝水",
            quantity: {target: 2000, unit: "ml"},
        });
        assert.deepEqual(h?.repeat, {freq: "daily", interval: 1});
        assert.deepEqual(h?.quantity, {target: 2000, unit: "ml"});
        assert.equal(normalizeQuickAddInput({kind: "habit", title: "散步"})?.quantity, undefined);
        const withSubtasks = normalizeQuickAddInput({
            kind: "task",
            title: "写日报",
            subtasks: [
                {id: "s1", title: " 梳理事项 ", done: false},
                {id: "s2", title: "   ", done: true},
            ],
        });
        assert.deepEqual(withSubtasks?.subtasks, [{id: "s1", title: "梳理事项", done: false}]);
        assert.equal(normalizeQuickAddInput({
            kind: "habit",
            title: "散步",
            subtasks: [{id: "s1", title: "不应保留", done: false}],
        })?.subtasks, undefined);
        assert.equal(normalizeQuickAddInput({kind: "task", title: "写日报", targetMode: "daily"})?.targetMode, "daily");
        assert.equal(normalizeQuickAddInput({kind: "task", title: "写日报", targetMode: "doc", docId: "d1"})?.docId, "d1");
        assert.equal(normalizeQuickAddInput({kind: "task", title: "写日报", targetMode: "bad" as never})?.targetMode, undefined);
    });

    it("AI URL 兼容基础地址与完整路径", () => {
        assert.equal(resolveChatUrl("https://api.deepseek.com/v1"), "https://api.deepseek.com/v1/chat/completions");
        assert.equal(resolveChatUrl("https://api.openai.com/v1/chat/completions/"), "https://api.openai.com/v1/chat/completions");
        assert.equal(resolveChatUrl("  "), "");
    });

    it("提示词与返回解析", () => {
        const entities = [task("t1", {due: TODAY, estimate: 30, priority: 1}), task("t2", {due: "2026-12-29"})];
        const triageMessages = buildTriageMessages(entities, TODAY);
        assert.equal(triageMessages.length, 2);
        assert.match(triageMessages[1].content, /"today":"2026-12-28"/);
        assert.match(triageMessages[1].content, /"id":"t1"/);

        const reply = "```json\n[\n" +
            "{\"id\":\"t1\",\"field\":\"priority\",\"value\":3,\"reason\":\"重要\"},\n" +
            "{\"id\":\"t1\",\"field\":\"priority\",\"value\":2,\"reason\":\"重复\"},\n" +
            "{\"id\":\"missing\",\"field\":\"due\",\"value\":\"2026-12-29\",\"reason\":\"不存在\"},\n" +
            "{\"id\":\"t2\",\"field\":\"estimate\",\"value\":45,\"reason\":\"补充估时\"},\n" +
            "{\"id\":\"t2\",\"field\":\"due\",\"value\":\"2026-13-40\",\"reason\":\"坏日期\"},\n" +
            "{\"id\":\"t2\",\"field\":\"note\",\"reason\":\"可以拆分\"}\n" +
            "]\n```";
        const parsed = parseTriageResponse(reply, entities, TODAY);
        assert.equal(parsed.length, 3);
        assert.deepEqual(parsed[0], {id: "t1", title: "t1", field: "priority", value: 3, reason: "重要"});
        assert.equal(parsed[1]?.field, "estimate");
        assert.equal(parsed[1]?.value, 45);
        assert.equal(parsed[2]?.field, "note");
        assert.equal(parsed[2]?.value, undefined);
        assert.deepEqual(parseTriageResponse("不是 JSON", entities, TODAY), []);

        const reviewMessages = buildReviewMessages(entities, TODAY, 30, "## 本地复盘草稿");
        assert.equal(reviewMessages.length, 2);
        assert.match(reviewMessages[0].content, /Markdown/);
        assert.match(reviewMessages[1].content, /"periodDays":30/);
        assert.match(reviewMessages[1].content, /本地复盘草稿/);
    });
});