import assert from "node:assert/strict";
import crypto from "node:crypto";
import {describe, it} from "node:test";
import {
    botPushMinuteOfDay,
    buildFeishuCardPayload,
    collectBotDigest,
    DEFAULT_BOT_SETTINGS,
    feishuResponseError,
    feishuSign,
    formatMinuteOfDay,
    isFeishuWebhookUrl,
    normalizeBotSettings,
    sendFeishuPayload,
    sendFeishuTest,
    type BotDigestRow,
    type BotTransport,
} from "../src/core/bot";
import {normalizeData} from "../src/core/model";
import {normalizeSettings} from "../src/core/settings";

const TODAY = "2026-12-28";
const NOW = new Date("2026-12-28T01:02:03Z");
const HOOK = "https://open.feishu.cn/open-apis/bot/v2/hook/test-token-123";

const makeRow = (
    id: string,
    kind: "task" | "habit",
    title: string,
    partial: Record<string, unknown> = {},
    storage?: "doc" | "standalone",
): BotDigestRow => ({
    id,
    storage,
    hpath: "/测试文档",
    data: normalizeData({kind, title, created: "2026-12-01", ...partial}, kind, TODAY),
});

const taskRow = (id: string, title: string, partial: Record<string, unknown> = {}, storage?: "doc" | "standalone"): BotDigestRow =>
    makeRow(id, "task", title, {due: TODAY, ...partial}, storage);

const habitRow = (id: string, title: string, partial: Record<string, unknown> = {}, storage?: "doc" | "standalone"): BotDigestRow =>
    makeRow(id, "habit", title, {repeat: {freq: "daily", interval: 1}, ...partial}, storage);

describe("飞书机器人配置与签名", () => {
    it("默认配置归一化并支持旧 ics 提醒字段迁移", () => {
        const defaults = normalizeSettings({});
        assert.equal(defaults.schemaVersion, 26);
        assert.equal(defaults.bot.enabled, true);
        assert.equal(defaults.bot.webhookUrl, "");
        assert.equal(defaults.bot.reminderTime, "09:00");
        assert.equal(defaults.bot.leadMinutes, 0);
        assert.equal(defaults.bot.includeTasks, true);
        assert.equal(defaults.bot.includeOverdue, true);
        assert.equal(defaults.bot.includeHabits, true);

        const migrated = normalizeSettings({
            schemaVersion: 24,
            ics: {reminderTime: "08:30", leadMinutes: 45, includeTasks: false, includeHabits: true},
        });
        assert.equal(migrated.bot.reminderTime, "08:30");
        assert.equal(migrated.bot.leadMinutes, 45);
        assert.equal(migrated.bot.includeTasks, false);
        assert.equal(migrated.bot.includeHabits, true);
        assert.equal(migrated.bot.webhookUrl, "");
    });

    it("机器人配置字段归一化与边界钳制", () => {
        const normalized = normalizeBotSettings({
            enabled: false,
            webhookUrl: `  ${HOOK}  `,
            secret: " secret ",
            reminderTime: "25:99",
            leadMinutes: 99999,
            includeTasks: false,
            includeOverdue: false,
            includeHabits: false,
        });
        assert.equal(normalized.enabled, false);
        assert.equal(normalized.webhookUrl, HOOK);
        assert.equal(normalized.secret, "secret");
        assert.equal(normalized.reminderTime, "09:00");
        assert.equal(normalized.leadMinutes, 1440);
        assert.equal(normalized.includeTasks, false);
        assert.equal(normalized.includeOverdue, false);
        assert.equal(normalized.includeHabits, false);
        const bad = normalizeBotSettings({leadMinutes: "oops", reminderTime: "08:15"});
        assert.equal(bad.leadMinutes, DEFAULT_BOT_SETTINGS.leadMinutes);
        assert.equal(bad.reminderTime, "08:15");
    });

    it("Webhook 仅接受 HTTPS 飞书机器人地址", () => {
        assert.equal(isFeishuWebhookUrl(HOOK), true);
        assert.equal(isFeishuWebhookUrl("https://open.larksuite.com/open-apis/bot/v2/hook/abc_DEF-123"), true);
        assert.equal(isFeishuWebhookUrl("http://open.feishu.cn/open-apis/bot/v2/hook/test"), false);
        assert.equal(isFeishuWebhookUrl("https://example.com/open-apis/bot/v2/hook/test"), false);
        assert.equal(isFeishuWebhookUrl("https://open.feishu.cn/open-apis/bot/v1/hook/test"), false);
        assert.equal(isFeishuWebhookUrl(""), false);
        assert.equal(isFeishuWebhookUrl("not a url"), false);
    });

    it("提前分钟数换算推送时刻并钳制到当天 00:00", () => {
        assert.equal(botPushMinuteOfDay({reminderTime: "09:00", leadMinutes: 0}), 540);
        assert.equal(botPushMinuteOfDay({reminderTime: "09:00", leadMinutes: 15}), 525);
        assert.equal(formatMinuteOfDay(525), "08:45");
        assert.equal(botPushMinuteOfDay({reminderTime: "00:10", leadMinutes: 60}), 0);
        assert.equal(formatMinuteOfDay(0), "00:00");
        assert.equal(formatMinuteOfDay(24 * 60), "23:59");
    });

    it("飞书加签与 Node crypto 的 HMAC-SHA256 结果一致", () => {
        const timestamp = 1700000000;
        const secret = "test-secret";
        const expected = crypto
            .createHmac("sha256", `${timestamp}\n${secret}`)
            .update("")
            .digest("base64");
        assert.equal(feishuSign(timestamp, secret), expected);
        assert.equal(feishuSign(String(timestamp), secret), expected);
    });
});

describe("推送摘要汇总", () => {
    it("包含今日截止、逾期任务和今日未打卡习惯，过滤已完成/暂停/已打卡", () => {
        const rows = [
            taskRow("task-today-low", "低优先级任务", {priority: 1}),
            taskRow("task-today-high", "高优先级任务", {priority: 3, estimate: 45, tags: ["工作"], projectId: "p1"}, "standalone"),
            taskRow("task-overdue", "补交发票", {due: "2026-12-25", priority: 2}),
            taskRow("task-done", "已完成任务", {status: "done"}),
            taskRow("task-cancelled", "已取消任务", {status: "cancelled"}),
            taskRow("task-future", "未来任务", {due: "2027-01-02"}),
            taskRow("task-no-due", "无截止任务", {due: undefined}),
            habitRow("habit-open", "喝水"),
            habitRow("habit-done", "已完成习惯", {history: [TODAY]}),
            habitRow("habit-paused", "暂停习惯", {pauses: [{start: TODAY, end: "2027-01-01"}]}),
            habitRow("habit-skipped", "跳过习惯", {skips: [TODAY]}),
        ];
        const digest = collectBotDigest(rows, TODAY, DEFAULT_BOT_SETTINGS, [{id: "p1", title: "年度项目"}]);
        assert.equal(digest.total, 4);
        assert.deepEqual(digest.dueToday.map((item) => item.title), ["高优先级任务", "低优先级任务"]);
        assert.equal(digest.overdue.length, 1);
        assert.equal(digest.overdue[0].overdueDays, 3);
        assert.equal(digest.habits.length, 1);
        assert.equal(digest.habits[0].title, "喝水");
        assert.equal(digest.habits[0].link, "siyuan://blocks/habit-open");

        const high = digest.dueToday[0];
        assert.equal(high.link, undefined, "standalone rows must not expose fake block links");
        assert.equal(high.projectName, "年度项目");
        assert.deepEqual(high.tags, ["工作"]);
        assert.equal(digest.dueToday[1].link, "siyuan://blocks/task-today-low");
    });

    it("按开关过滤三类提醒", () => {
        const rows = [
            taskRow("t1", "今日任务"),
            taskRow("t2", "逾期任务", {due: "2026-12-27"}),
            habitRow("h1", "喝水"),
        ];
        const noTasks = collectBotDigest(rows, TODAY, {...DEFAULT_BOT_SETTINGS, includeTasks: false});
        assert.equal(noTasks.dueToday.length, 0);
        assert.equal(noTasks.overdue.length, 1);
        assert.equal(noTasks.habits.length, 1);
        const noOverdue = collectBotDigest(rows, TODAY, {...DEFAULT_BOT_SETTINGS, includeOverdue: false});
        assert.equal(noOverdue.overdue.length, 0);
        assert.equal(noOverdue.dueToday.length, 1);
        const noHabits = collectBotDigest(rows, TODAY, {...DEFAULT_BOT_SETTINGS, includeHabits: false});
        assert.equal(noHabits.habits.length, 0);
        const empty = collectBotDigest(rows, TODAY, {includeTasks: false, includeOverdue: false, includeHabits: false});
        assert.equal(empty.total, 0);
    });
});

describe("飞书交互卡片与发送", () => {
    it("卡片包含任务标题、截止日期、优先级、习惯清单与思源块链接", () => {
        const digest = collectBotDigest([
            taskRow("task-a", "整理季度复盘", {priority: 3, estimate: 30, tags: ["复盘"]}),
            taskRow("task-b", "补交发票", {due: "2026-12-26", priority: 2}),
            habitRow("habit-a", "喝水"),
        ], TODAY, DEFAULT_BOT_SETTINGS);
        const payload = buildFeishuCardPayload(digest, {now: NOW});
        assert.equal(payload.msg_type, "interactive");
        assert.equal("timestamp" in payload, false);
        assert.equal("sign" in payload, false);
        const card = payload.card as {header: {title: {content: string}; template: string}; elements: {content?: string}[]};
        assert.ok(card.header.title.content.includes(TODAY));
        assert.equal(card.header.template, "orange");
        const all = card.elements.map((item) => item.content ?? "").join("\n");
        assert.ok(all.includes("整理季度复盘"));
        assert.ok(all.includes("截止：2026-12-28"));
        assert.ok(all.includes("优先级：高"));
        assert.ok(all.includes("预计：30 分钟"));
        assert.ok(all.includes("逾期：2 天"));
        assert.ok(all.includes("喝水"));
        assert.ok(all.includes("siyuan://blocks/task-a"));
        assert.ok(all.includes("siyuan://blocks/habit-a"));
    });

    it("无内容时仍生成友好卡片，开启加签时附带 timestamp 与 sign", () => {
        const empty = collectBotDigest([], TODAY, DEFAULT_BOT_SETTINGS);
        const payload = buildFeishuCardPayload(empty, {now: NOW, secret: "sign-secret"});
        const card = payload.card as {elements: {content?: string}[]};
        assert.ok(card.elements.some((item) => (item.content ?? "").includes("今天没有需要提醒")));
        assert.equal(payload.timestamp, String(Math.floor(NOW.getTime() / 1000)));
        const expected = crypto
            .createHmac("sha256", `${Math.floor(NOW.getTime() / 1000)}\nsign-secret`)
            .update("")
            .digest("base64");
        assert.equal(payload.sign, expected);
    });

    it("发送请求携带 JSON 签名消息，并能识别飞书错误码", async () => {
        let seenUrl = "";
        let seenBody = "";
        const transport: BotTransport = async (url, body) => {
            seenUrl = url;
            seenBody = body;
            return {status: 200, body: JSON.stringify({code: 0, msg: "success"})};
        };
        const digest = collectBotDigest([taskRow("t1", "今日任务")], TODAY, DEFAULT_BOT_SETTINGS);
        const payload = buildFeishuCardPayload(digest, {now: NOW, secret: "s"});
        await sendFeishuPayload(HOOK, payload, transport);
        assert.equal(seenUrl, HOOK);
        const parsed = JSON.parse(seenBody) as Record<string, unknown>;
        assert.equal(parsed.msg_type, "interactive");
        assert.ok(typeof parsed.sign === "string" && parsed.sign.length > 0);

        const expectMsg = (pattern: RegExp) => (error: unknown): boolean => {
            const message = (error as {msg?: string} | null)?.msg ?? "";
            return pattern.test(message);
        };
        await assert.rejects(
            () => sendFeishuPayload("http://open.feishu.cn/open-apis/bot/v2/hook/test", payload, transport),
            expectMsg(/有效的飞书/),
        );
        await assert.rejects(
            () => sendFeishuPayload("https://example.com/open-apis/bot/v2/hook/test", payload, transport),
            expectMsg(/有效的飞书/),
        );
        await assert.rejects(
            () => sendFeishuPayload(HOOK, payload, async () => ({status: 200, body: JSON.stringify({code: 19024, msg: "Key Words Not Found"})})),
            expectMsg(/19024/),
        );
        await assert.rejects(
            () => sendFeishuPayload(HOOK, payload, async () => ({status: 500, body: "oops"})),
            expectMsg(/HTTP 500/),
        );
        assert.equal(feishuResponseError({status: 200, body: JSON.stringify({StatusCode: 0})}), undefined);
        assert.ok(feishuResponseError({status: 200, body: JSON.stringify({StatusCode: 1, StatusMessage: "bad"})})?.includes("bad"));
    });

    it("测试消息使用独立卡片且不影响正式推送内容", async () => {
        let body = "";
        await sendFeishuTest(HOOK, "secret", async (_url, payload) => {
            body = payload;
            return {status: 200, body: JSON.stringify({code: 0})};
        }, collectBotDigest([taskRow("t1", "今日任务")], TODAY, DEFAULT_BOT_SETTINGS), NOW);
        const parsed = JSON.parse(body) as {timestamp?: string; sign?: string; card: {header: {title: {content: string}}; elements: {content?: string}[]}};
        assert.ok(parsed.card.header.title.content.includes("连接测试"));
        assert.ok(typeof parsed.timestamp === "string" && typeof parsed.sign === "string");
        const text = parsed.card.elements.map((item) => item.content ?? "").join("\n");
        assert.ok(text.includes("今日任务"));
    });
});