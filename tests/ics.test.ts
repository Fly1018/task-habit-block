import assert from "node:assert/strict";
import {describe, it} from "node:test";
import {
    buildIcsCalendar,
    escapeIcsText,
    foldIcsLine,
    formatIcsTime,
    icsUtcStamp,
    parseIcsTime,
    pickLanBaseUrl,
    type IcsSourceRow,
} from "../src/core/ics";
import {normalizeData} from "../src/core/model";
import {defaultSettings, normalizeSettings} from "../src/core/settings";

const TODAY = "2026-12-28";
const NOW = new Date("2026-12-28T01:02:03Z");

const makeRow = (
    id: string,
    kind: "task" | "habit",
    title: string,
    partial: Record<string, unknown> = {},
    sourceName = "测试文档",
): IcsSourceRow => ({
    id,
    sourceName,
    data: normalizeData({kind, title, created: "2026-12-01", ...partial}, kind, TODAY),
});

const taskRow = (id: string, title: string, partial: Record<string, unknown> = {}): IcsSourceRow =>
    makeRow(id, "task", title, {due: TODAY, ...partial});

const habitRow = (id: string, title: string, partial: Record<string, unknown> = {}): IcsSourceRow =>
    makeRow(id, "habit", title, {repeat: {freq: "daily", interval: 1}, ...partial});

const build = (rows: IcsSourceRow[], options: Parameters<typeof buildIcsCalendar>[2] = {}) =>
    buildIcsCalendar(rows, TODAY, {now: NOW, reminderTime: "09:00", ...options});

const utcLocal = (year: number, month: number, day: number, hour = 9, minute = 0): string => {
    const date = new Date(year, month - 1, day, hour, minute, 0, 0);
    return `${date.getUTCFullYear()}${String(date.getUTCMonth() + 1).padStart(2, "0")}${String(date.getUTCDate()).padStart(2, "0")}T${String(date.getUTCHours()).padStart(2, "0")}${String(date.getUTCMinutes()).padStart(2, "0")}00Z`;
};

const physicalLines = (ics: string): string[] => ics.split("\r\n").filter((line, index, list) => !(line === "" && index === list.length - 1));

describe("ICS 文本与折行", () => {
    it("转义反斜杠、逗号、分号和换行", () => {
        assert.equal(escapeIcsText("a,b;c\\d\ne"), "a\\,b\\;c\\\\d\\ne");
        assert.equal(escapeIcsText("正常文本"), "正常文本");
    });

    it("按 75 字节折行且不拆开中文", () => {
        const line = `SUMMARY:${"很长的任务标题".repeat(12)}`;
        const folded = foldIcsLine(line);
        const lines = folded.split("\r\n");
        assert.ok(lines.length > 1);
        const encoder = new TextEncoder();
        for (const item of lines) {
            assert.ok(encoder.encode(item).length <= 75, `line too long: ${encoder.encode(item).length}`);
        }
        assert.ok(lines.slice(1).every((item) => item.startsWith(" ")));
        assert.equal(folded.split("\r\n ").join(""), line);
    });

    it("时间解析与格式化", () => {
        assert.equal(parseIcsTime("09:30"), 570);
        assert.equal(parseIcsTime("bad"), 540);
        assert.equal(parseIcsTime("25:00"), 540);
        assert.equal(formatIcsTime(570), "09:30");
        assert.equal(formatIcsTime(24 * 60), "23:59");
        assert.equal(icsUtcStamp(NOW), "20261228T010203Z");
    });
});

describe("ICS 任务事件", () => {
    it("待办任务生成截止日事件、提醒与元数据", () => {
        const rows = [taskRow("20261228000000-task001", "整理季度复盘材料", {
            due: "2026-12-30",
            priority: 3,
            estimate: 45,
            tags: ["工作", "汇报,材料"],
        })];
        const result = build(rows, {leadMinutes: 15, horizonDays: 3});
        assert.equal(result.taskCount, 1);
        assert.equal(result.eventCount, 1);
        assert.equal(result.habitCount, 0);
        const ics = result.ics;
        assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\n"));
        assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
        assert.ok(ics.includes("VERSION:2.0"));
        assert.ok(ics.includes("PRODID:-//Task Habit Block//SiYuan//"));
        assert.ok(ics.includes(`DTSTAMP:${icsUtcStamp(NOW)}`));
        assert.ok(ics.includes(`DTSTART:${utcLocal(2026, 12, 30, 9, 0)}`));
        assert.ok(ics.includes(`DTEND:${utcLocal(2026, 12, 30, 9, 45)}`));
        assert.ok(ics.includes("SUMMARY:☐ 整理季度复盘材料"));
        assert.ok(ics.includes("PRIORITY:3"));
        assert.ok(ics.includes("TRIGGER:-PT15M"));
        assert.ok(ics.includes("TRANSP:OPAQUE"));
        assert.ok(ics.includes("URL:siyuan://blocks/20261228000000-task001"));
        assert.ok(ics.includes("LOCATION:测试文档"));
        assert.ok(ics.includes("UID:thb-task-20261228000000-task001@siyuan-task-habit-block"));
        // 长中文描述被折行时，逻辑内容仍然完整
        const unfolded = ics.replace(/\r\n[ \t]/g, "");
        assert.ok(unfolded.includes("DESCRIPTION:截止日期：2026-12-30\\n提醒时间：09:00\\n优先级：高\\n预计耗时：45 分钟\\n标签：#工作 #汇报\\,材料\\n来源：测试文档\\n在思源中打开：siyuan://blocks/20261228000000-task001"));
        assert.ok(unfolded.includes("CATEGORIES:工作,汇报\\,材料"));
    });

    it("逾期任务改到今天提醒并标注逾期天数", () => {
        const result = build([taskRow("overdue-task", "补交发票", {due: "2026-12-25"})]);
        assert.equal(result.taskCount, 1);
        assert.ok(result.ics.includes(`DTSTART:${utcLocal(2026, 12, 28, 9, 0)}`));
        assert.ok(result.ics.includes("SUMMARY:⚠ 逾期 · 补交发票"));
        const unfolded = result.ics.replace(/\r\n[ \t]/g, "");
        assert.ok(unfolded.includes("截止日期：2026-12-25（已逾期 3 天）"));
    });

    it("已完成、已取消和无截止日的任务不进入日历", () => {
        const done = taskRow("done-task", "已完成任务", {done: true, status: "done"});
        const cancelled = taskRow("cancel-task", "已取消任务", {status: "cancelled"});
        const noDue = taskRow("no-due", "没有截止日", {due: null});
        const pending = taskRow("pending-task", "待办任务");
        const result = build([done, cancelled, noDue, pending]);
        assert.equal(result.taskCount, 1);
        assert.equal(result.eventCount, 1);
        assert.ok(result.ics.includes("pending-task"));
        assert.ok(!result.ics.includes("done-task"));
        assert.ok(!result.ics.includes("cancel-task"));
        assert.ok(!result.ics.includes("no-due"));
    });

    it("未来较远的任务截止日仍然生成，且不受习惯天数限制", () => {
        const result = build([taskRow("far-task", "年度体检", {due: "2027-06-01"})], {horizonDays: 3});
        assert.equal(result.taskCount, 1);
        assert.ok(result.ics.includes(`DTSTART:${utcLocal(2027, 6, 1, 9, 0)}`));
    });

    it("准点提醒使用 PT0S，且支持关闭任务事件", () => {
        const zero = build([taskRow("t1", "准点任务")], {leadMinutes: 0});
        assert.ok(zero.ics.includes("TRIGGER:PT0S"));
        assert.ok(!zero.ics.includes("TRIGGER:-PT"));
        const off = build([taskRow("t1", "准点任务")], {includeTasks: false});
        assert.equal(off.eventCount, 0);
        assert.equal(off.taskCount, 0);
        assert.ok(!off.ics.includes("BEGIN:VEVENT"));
        assert.ok(off.ics.includes("END:VCALENDAR"));
    });
});

describe("ICS 习惯事件", () => {
    it("每日习惯按天数生成，并排除已打卡、跳过和暂停日期", () => {
        const data = habitRow("habit-daily", "喝水", {
            repeat: {freq: "daily", interval: 1},
            history: [TODAY],
            skips: ["2026-12-29"],
            pauses: [{start: "2026-12-30", end: "2026-12-31"}],
            quantity: {target: 2000, unit: "ml", step: 200},
            values: {[TODAY]: 2000},
        });
        const result = build([data], {horizonDays: 5});
        // 12-28 已打卡、12-29 跳过、12-30 暂停 -> 只剩 12-31、01-01
        assert.equal(result.habitCount, 2);
        assert.equal(result.eventCount, 2);
        assert.ok(!result.ics.includes("thb-habit-habit-daily-2026-12-28"));
        assert.ok(!result.ics.includes("thb-habit-habit-daily-2026-12-29"));
        assert.ok(!result.ics.includes("thb-habit-habit-daily-2026-12-30"));
        assert.ok(result.ics.includes("UID:thb-habit-habit-daily-2026-12-31@siyuan-task-habit-block"));
        assert.ok(result.ics.includes("UID:thb-habit-habit-daily-2027-01-01@siyuan-task-habit-block"));
        assert.ok(result.ics.includes("SUMMARY:🔥 喝水"));
        assert.ok(result.ics.includes("TRANSP:TRANSPARENT"));
        const unfolded = result.ics.replace(/\r\n[ \t]/g, "");
        assert.ok(unfolded.includes("类型：习惯打卡"));
        assert.ok(unfolded.includes("重复：每天"));
        assert.ok(unfolded.includes("目标：2000 ml"));
    });

    it("数量习惯今天未打卡时描述带今日进度", () => {
        const result = build([habitRow("qty", "饮水", {
            quantity: {target: 2000, unit: "ml"},
            values: {[TODAY]: 400},
        })], {horizonDays: 1});
        assert.equal(result.habitCount, 1);
        const unfolded = result.ics.replace(/\r\n[ \t]/g, "");
        assert.ok(unfolded.includes("目标：2000 ml"));
        assert.ok(unfolded.includes("今日进度：400/2000 ml"));
    });

    it("每周固定星期几的习惯只在对应日期生成", () => {
        const result = build([habitRow("weekly", "周会复盘", {
            repeat: {freq: "weekly", interval: 1, weekdays: [1]},
        })], {horizonDays: 8});
        // 12-28 周一、01-04 周一
        assert.equal(result.habitCount, 2);
        assert.ok(result.ics.includes("thb-habit-weekly-2026-12-28"));
        assert.ok(result.ics.includes("thb-habit-weekly-2027-01-04"));
        const unfolded = result.ics.replace(/\r\n[ \t]/g, "");
        assert.ok(unfolded.includes("重复：每周 周1"));
    });

    it("按周期计数的习惯达标后跳过本周期，下周期继续提醒", () => {
        const today = "2026-12-30";
        const row = habitRow("weekly-count", "跑步", {
            created: "2026-12-01",
            repeat: {freq: "weeklyCount", interval: 1, count: 2},
            history: ["2026-12-28", "2026-12-29"],
        });
        const result = buildIcsCalendar([row], today, {now: NOW, horizonDays: 10, reminderTime: "07:30"});
        assert.ok(!result.ics.includes("thb-habit-weekly-count-2026-12-30"));
        assert.ok(!result.ics.includes("thb-habit-weekly-count-2027-01-03"));
        // 下一周从 2027-01-04 周一开始
        assert.ok(result.ics.includes("thb-habit-weekly-count-2027-01-04"));
        assert.equal(result.habitCount, 5); // 01-04 到 01-08（horizon=10 从 12-30 起）
        const unfolded = result.ics.replace(/\r\n[ \t]/g, "");
        assert.ok(unfolded.includes("本周期进度：0/2 次"));
        assert.ok(unfolded.includes(`DTSTART:${utcLocal(2027, 1, 4, 7, 30)}`));
    });

    it("按周期计数的习惯本周期未达标时继续提醒", () => {
        const today = "2026-12-30";
        const row = habitRow("weekly-count", "跑步", {
            created: "2026-12-01",
            repeat: {freq: "weeklyCount", interval: 1, count: 2},
            history: ["2026-12-28"],
        });
        const result = buildIcsCalendar([row], today, {now: NOW, horizonDays: 5});
        assert.ok(result.ics.includes("thb-habit-weekly-count-2026-12-30"));
        const unfolded = result.ics.replace(/\r\n[ \t]/g, "");
        assert.ok(unfolded.includes("本周期进度：1/2 次"));
    });

    it("可以关闭习惯事件", () => {
        const result = build([habitRow("h1", "喝水")], {includeHabits: false});
        assert.equal(result.habitCount, 0);
        assert.equal(result.eventCount, 0);
    });
});

describe("ICS 结构与地址", () => {
    it("生成结果按时间排序，UID 稳定，所有物理行不超过 75 字节", () => {
        const rows = [
            taskRow("task-b", "较晚任务", {due: "2026-12-30"}),
            habitRow("habit-a", "每天喝足够多的水并记录每一次饮水量".repeat(3)),
            taskRow("task-a", "今天任务", {due: TODAY}),
        ];
        const first = build(rows, {horizonDays: 3});
        const second = build(rows, {horizonDays: 3});
        assert.equal(first.ics, second.ics);
        const encoder = new TextEncoder();
        for (const line of physicalLines(first.ics)) {
            assert.ok(encoder.encode(line).length <= 75, `line too long (${encoder.encode(line).length}): ${line}`);
        }
        const firstEvent = first.ics.indexOf("BEGIN:VEVENT");
        const todayPos = first.ics.indexOf("SUMMARY:☐ 今天任务");
        const laterPos = first.ics.indexOf("SUMMARY:☐ 较晚任务");
        assert.ok(firstEvent >= 0 && todayPos > firstEvent && laterPos > todayPos);
        // 每个事件的 BEGIN/END 成对
        assert.equal((first.ics.match(/BEGIN:VEVENT/g) ?? []).length, first.eventCount);
        assert.equal((first.ics.match(/END:VEVENT/g) ?? []).length, first.eventCount);
        assert.equal((first.ics.match(/BEGIN:VALARM/g) ?? []).length, first.eventCount);
        assert.equal((first.ics.match(/END:VALARM/g) ?? []).length, first.eventCount);
    });

    it("检测手机可用的局域网地址", () => {
        assert.equal(pickLanBaseUrl("http://192.168.3.5:6815 http://127.0.0.1:6815", "http://127.0.0.1:6815"), "http://192.168.3.5:6815");
        assert.equal(pickLanBaseUrl(["http://localhost:6806", "https://siyuan.example.com/"], "http://x"), "https://siyuan.example.com");
        assert.equal(pickLanBaseUrl("http://127.0.0.1:6806", "http://127.0.0.1:6806"), "http://127.0.0.1:6806");
        assert.equal(pickLanBaseUrl("", "http://127.0.0.1:6806/"), "http://127.0.0.1:6806");
    });

    it("ICS 设置归一化并保留默认值", () => {
        const defaults = defaultSettings();
        assert.equal(defaults.ics.reminderTime, "09:00");
        assert.equal(defaults.ics.leadMinutes, 15);
        assert.equal(defaults.ics.habitHorizonDays, 14);
        assert.equal(defaults.ics.includeTasks, true);
        assert.equal(defaults.ics.includeHabits, true);
        assert.equal(defaults.ics.autoUploadEnabled, true);
        assert.equal(defaults.ics.autoUploadIntervalMinutes, 60);
        assert.equal(defaults.ics.cloud.provider, "builtin");
        assert.equal(defaults.ics.cloud.customService, "aliyun");
        assert.equal(defaults.ics.cloud.prefix, "ics");
        assert.equal(defaults.ics.cloud.publicBaseUrl, "");
        assert.equal(defaults.ics.cloud.publicRead, true);
        assert.equal(defaults.ics.cloud.aliyun.secretKey, "");
        assert.equal(defaults.ics.cloud.s3.endpoint, "");

        const normalized = normalizeSettings({
            reminderEnabled: false,
            ics: {
                includeTasks: false,
                reminderTime: "25:99",
                leadMinutes: 9999,
                habitHorizonDays: 0,
                baseUrl: " example.com/siyuan/ ",
                token: "BAD TOKEN!",
                autoUploadEnabled: false,
                autoUploadIntervalMinutes: 99999,
            },
        });
        assert.equal(normalized.ics.includeTasks, false);
        assert.equal(normalized.ics.includeHabits, true);
        assert.equal(normalized.ics.reminderTime, "09:00");
        assert.equal(normalized.ics.leadMinutes, 24 * 60);
        assert.equal(normalized.ics.habitHorizonDays, 1);
        assert.equal("baseUrl" in normalized.ics, false);
        assert.equal(normalized.ics.token, "");
        assert.equal(normalized.ics.autoUploadEnabled, false);
        assert.equal(normalized.ics.autoUploadIntervalMinutes, 10080);

        const lowInterval = normalizeSettings({ics: {autoUploadIntervalMinutes: 0}});
        assert.equal(lowInterval.ics.autoUploadIntervalMinutes, 1);
        assert.equal(lowInterval.ics.autoUploadEnabled, true);
        const badInterval = normalizeSettings({ics: {autoUploadIntervalMinutes: "oops"}});
        assert.equal(badInterval.ics.autoUploadIntervalMinutes, 60);

        const withToken = normalizeSettings({ics: {token: "thb0123456789abcdef"}});
        assert.equal(withToken.ics.token, "thb0123456789abcdef");
        // 修改其它设置时不会丢失 ics
        const preserved = normalizeSettings({...withToken, reminderEnabled: false});
        assert.equal(preserved.ics.token, "thb0123456789abcdef");
    });
});