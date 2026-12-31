import assert from "node:assert/strict";
import {describe, it} from "node:test";
import {
    buildFeishuSyncPlan,
    DEFAULT_FEISHU_SETTINGS,
    extractFeishuOAuthCode,
    feishuAuthorizeUrl,
    feishuEventAttendeesBody,
    feishuEventCreateBody,
    feishuRefreshRequest,
    feishuResponseError,
    feishuTaskCreateBody,
    feishuTenantTokenRequest,
    feishuTokenRequest,
    isValidFeishuAppId,
    isValidFeishuOpenId,
    isFeishuPlatformPolicyError,
    normalizeFeishuSettings,
    normalizeFeishuSyncState,
    parseFeishuTenantTokenResponse,
    parseFeishuTokenResponse,
    shouldClearFeishuLocally,
    type FeishuPlanRow,
} from "../src/core/feishu";
import {normalizeData} from "../src/core/model";
import {normalizeSettings} from "../src/core/settings";

const TODAY = "2026-12-28";
const NOW = new Date(2026, 11, 28, 8, 0, 0).getTime();

const makeRow = (
    id: string,
    kind: "task" | "habit",
    title: string,
    partial: Record<string, unknown> = {},
    storage?: "doc" | "standalone",
): FeishuPlanRow => ({
    id,
    storage,
    hpath: "/测试文档",
    data: normalizeData({kind, title, created: "2026-12-01", ...partial}, kind, TODAY),
});

describe("飞书设置与 OAuth 纯函数", () => {
    it("默认配置归一化，包含提醒时间、提前分钟与同步范围", () => {
        const defaults = normalizeFeishuSettings({});
        assert.equal(defaults.enabled, true);
        assert.equal(defaults.redirectUri, "https://127.0.0.1");
        assert.equal(defaults.reminderTime, "09:00");
        assert.equal(defaults.leadMinutes, 15);
        assert.deepEqual(defaults.extraLeadMinutes, []);
        assert.equal(defaults.includeTasks, true);
        assert.equal(defaults.includeOverdue, true);
        assert.equal(defaults.includeHabits, true);
        assert.equal(DEFAULT_FEISHU_SETTINGS.appId, "");
        const settings = normalizeSettings({});
        assert.equal(settings.schemaVersion, 27);
        assert.equal(settings.feishu.reminderTime, "09:00");
    });

    it("归一化会限制时间、提前分钟与非法回调地址", () => {
        const normalized = normalizeFeishuSettings({
            reminderTime: "25:99",
            leadMinutes: 9999,
            redirectUri: "ftp://example.com",
            enabled: false,
        });
        assert.equal(normalized.reminderTime, "09:00");
        assert.equal(normalized.leadMinutes, 1440);
        assert.equal(normalized.redirectUri, "https://127.0.0.1");
        assert.equal(normalized.enabled, false);
    });

    it("多级提醒节点归一化：去重、倒序并限制在 1 分钟到 7 天", () => {
        const normalized = normalizeFeishuSettings({
            extraLeadMinutes: [60, 1440, 60, "15", 0, -5, 20000, "bad"],
        });
        assert.deepEqual(normalized.extraLeadMinutes, [1440, 60, 15]);
        assert.deepEqual(normalizeFeishuSettings({extraLeadMinutes: "15"}).extraLeadMinutes, []);
    });

    it("生成授权链接：包含 client_id、编码后的 redirect_uri 与所需 scopes", () => {
        const url = new URL(feishuAuthorizeUrl("cli_test123", "https://127.0.0.1"));
        assert.equal(url.origin + url.pathname, "https://accounts.feishu.cn/open-apis/authen/v1/authorize");
        assert.equal(url.searchParams.get("client_id"), "cli_test123");
        assert.equal(url.searchParams.get("redirect_uri"), "https://127.0.0.1");
        assert.equal(url.searchParams.get("response_type"), "code");
        const scope = url.searchParams.get("scope") ?? "";
        assert.ok(scope.includes("task:task:write"));
        assert.ok(scope.includes("calendar:calendar"));
        assert.ok(scope.includes("offline_access"));
    });

    it("App ID 格式校验", () => {
        assert.equal(isValidFeishuAppId("cli_a1b2c3d4e5"), true);
        assert.equal(isValidFeishuAppId("bad"), false);
        assert.equal(isValidFeishuAppId(""), false);
    });

    it("识别平台策略拒绝与需要本地兜底清理的飞书错误", () => {
        assert.equal(isFeishuPlatformPolicyError({code: 21001, msg: "Access denied due to platform policy."}), true);
        assert.equal(isFeishuPlatformPolicyError({msg: "Access denied due to platform policy."}), true);
        assert.equal(isFeishuPlatformPolicyError({code: 1470403, msg: "缺少权限"}), false);
        assert.equal(isFeishuPlatformPolicyError(undefined), false);
        assert.equal(shouldClearFeishuLocally({code: 21001, msg: "Access denied due to platform policy."}), true);
        assert.equal(shouldClearFeishuLocally({authRequired: true, msg: "尚未完成飞书授权"}), true);
        assert.equal(shouldClearFeishuLocally({msg: "请求飞书失败：timeout"}), false);
    });

    it("从完整回调链接、query 片段或裸 code 中提取授权码", () => {
        assert.equal(extractFeishuOAuthCode("https://127.0.0.1/?code=abc123&state=x"), "abc123");
        assert.equal(extractFeishuOAuthCode("code=abc%2F123&state=x"), "abc/123");
        assert.equal(extractFeishuOAuthCode("  raw-code  "), "raw-code");
        assert.equal(extractFeishuOAuthCode(""), "");
    });

    it("token 请求体包含授权码与刷新令牌两种 grant_type", () => {
        const codeReq = feishuTokenRequest({appId: "cli_x", appSecret: "sec", redirectUri: "https://127.0.0.1"}, "code1");
        assert.equal(codeReq.url, "https://open.feishu.cn/open-apis/authen/v2/oauth/token");
        const codeBody = JSON.parse(codeReq.body) as Record<string, string>;
        assert.equal(codeBody.grant_type, "authorization_code");
        assert.equal(codeBody.client_id, "cli_x");
        assert.equal(codeBody.client_secret, "sec");
        assert.equal(codeBody.code, "code1");
        assert.equal(codeBody.redirect_uri, "https://127.0.0.1");

        const refreshReq = feishuRefreshRequest({appId: "cli_x", appSecret: "sec", refreshToken: "r1"});
        const refreshBody = JSON.parse(refreshReq.body) as Record<string, string>;
        assert.equal(refreshBody.grant_type, "refresh_token");
        assert.equal(refreshBody.refresh_token, "r1");
    });

    it("解析 token 响应：兼容顶层字段与 data 包裹", () => {
        const now = 1_700_000_000_000;
        const top = parseFeishuTokenResponse({
            status: 200,
            body: JSON.stringify({code: 0, access_token: "a1", refresh_token: "r1", expires_in: 7200, refresh_token_expires_in: 2592000}),
        }, now);
        assert.equal(top.accessToken, "a1");
        assert.equal(top.refreshToken, "r1");
        assert.equal(top.accessTokenExpiresAt, now + 7200 * 1000);
        assert.equal(top.refreshTokenExpiresAt, now + 2592000 * 1000);

        const wrapped = parseFeishuTokenResponse({
            status: 200,
            body: JSON.stringify({code: 0, data: {access_token: "a2", refresh_token: "r2", expires_in: 3600}}),
        }, now);
        assert.equal(wrapped.accessToken, "a2");
        assert.equal(wrapped.refreshToken, "r2");
    });

    it("解析飞书错误并标记授权失效", () => {
        assert.equal(feishuResponseError({status: 200, body: JSON.stringify({code: 0, data: {}})}), undefined);
        const bad = feishuResponseError({status: 400, body: JSON.stringify({code: 20037, msg: "invalid token"})});
        assert.ok(bad);
        assert.equal(bad?.authRequired, true);
        assert.ok((bad?.msg ?? "").includes("20037"));
    });
});

describe("飞书应用身份（tenant_access_token）", () => {
    it("获取应用令牌请求与解析，提前 5 分钟过期", () => {
        const req = feishuTenantTokenRequest({appId: "cli_x", appSecret: "sec"});
        assert.equal(req.url, "https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal");
        const body = JSON.parse(req.body) as Record<string, string>;
        assert.equal(body.app_id, "cli_x");
        assert.equal(body.app_secret, "sec");
        const now = 1_700_000_000_000;
        const token = parseFeishuTenantTokenResponse({
            status: 200,
            body: JSON.stringify({code: 0, tenant_access_token: "t-abc", expire: 7200}),
        }, now);
        assert.equal(token.token, "t-abc");
        assert.equal(token.expiresAt, now + (7200 - 300) * 1000);
    });

    it("任务创建支持 assignee，日程参与人使用 user_id", () => {
        const body = feishuTaskCreateBody({
            key: "task:t1",
            summary: "提交周报",
            description: "desc",
            dueMs: 1_700_000_000_000,
            reminderMinutes: 15,
            signature: "sig",
        }, "client-1", "ou_6439e03790a56eaedc2e36a79b7bb029");
        assert.deepEqual(body.members, [{type: "user", id: "ou_6439e03790a56eaedc2e36a79b7bb029", role: "assignee"}]);
        assert.deepEqual(feishuEventAttendeesBody("ou_6439e03790a56eaedc2e36a79b7bb029"), {
            attendees: [{type: "user", user_id: "ou_6439e03790a56eaedc2e36a79b7bb029"}],
            need_notification: true,
        });
        assert.equal(isValidFeishuOpenId("ou_6439e03790a56eaedc2e36a79b7bb029"), true);
        assert.equal(isValidFeishuOpenId("bad"), false);
    });
});

describe("飞书同步计划", () => {
    it("未来任务写入飞书任务：日期型任务用每天提醒时间，带提前提醒", () => {
        const rows = [
            makeRow("t1", "task", "提交周报", {due: "2026-12-31", priority: 3}),
            makeRow("t2", "task", "没有截止日的任务"),
            makeRow("t3", "task", "已完成任务", {due: "2026-12-31", status: "done"}),
        ];
        const plan = buildFeishuSyncPlan(rows, DEFAULT_FEISHU_SETTINGS, TODAY, [], NOW);
        assert.equal(plan.tasks.length, 1);
        const task = plan.tasks[0];
        assert.equal(task.key, "task:t1");
        assert.equal(task.summary, "提交周报");
        assert.equal(task.dueMs, new Date(2026, 11, 31, 9, 0, 0).getTime());
        assert.equal(task.reminderMinutes, 15);
        assert.ok(task.description.includes("优先级：高"));
        assert.ok(task.description.includes("siyuan://blocks/t1"));
        const body = feishuTaskCreateBody(task, "token-123");
        assert.equal(body.summary, "提交周报");
        assert.deepEqual(body.due, {timestamp: String(new Date(2026, 11, 31, 9, 0, 0).getTime()), is_all_day: false});
        assert.deepEqual(body.reminders, [{relative_fire_minute: 15}]);
        assert.equal(body.client_token, "token-123");
    });

    it("任务单独设置提醒时间时，优先按该时间生成飞书截止与提醒", () => {
        const rows = [
            makeRow("t1", "task", "下午3点跑步", {due: TODAY, remindTime: "15:00", priority: 2}),
            makeRow("t2", "task", "未设置单独时间的任务", {due: TODAY}),
        ];
        const plan = buildFeishuSyncPlan(rows, DEFAULT_FEISHU_SETTINGS, TODAY, [], NOW);
        const custom = plan.tasks.find((item) => item.key === "task:t1");
        const fallback = plan.tasks.find((item) => item.key === "task:t2");
        assert.ok(custom);
        assert.ok(fallback);
        assert.equal(custom.dueMs, new Date(2026, 11, 28, 15, 0, 0).getTime());
        assert.equal(custom.reminderMinutes, 15);
        assert.ok(custom.description.includes("截止：2026-12-28 15:00"));
        assert.equal(fallback.dueMs, new Date(2026, 11, 28, 9, 0, 0).getTime());
    });

    it("按开关过滤逾期任务与习惯", () => {
        const rows = [
            makeRow("overdue", "task", "逾期任务", {due: "2026-12-20"}),
            makeRow("future", "task", "未来任务", {due: "2026-12-31"}),
            makeRow("habit1", "habit", "早起", {repeat: {freq: "daily", interval: 1}}),
        ];
        const noOverdue = buildFeishuSyncPlan(rows, {...DEFAULT_FEISHU_SETTINGS, includeOverdue: false, includeHabits: false}, TODAY, [], NOW);
        assert.deepEqual(noOverdue.tasks.map((item) => item.key), ["task:future"]);
        assert.equal(noOverdue.events.length, 0);

        const withOverdue = buildFeishuSyncPlan(rows, {...DEFAULT_FEISHU_SETTINGS, includeTasks: false}, TODAY, [], NOW);
        assert.deepEqual(withOverdue.tasks.map((item) => item.key), ["task:overdue"]);
        assert.equal(withOverdue.tasks[0].reminderMinutes, undefined);
        assert.equal(withOverdue.events.length, 1);
    });

    it("习惯写入飞书日程：固定起始日的每日 RRULE + 提前提醒", () => {
        const rows = [makeRow("h1", "habit", "喝水", {repeat: {freq: "daily", interval: 1}, tags: ["健康"]})];
        const plan = buildFeishuSyncPlan(rows, DEFAULT_FEISHU_SETTINGS, TODAY, [], NOW);
        assert.equal(plan.events.length, 1);
        const event = plan.events[0];
        assert.equal(event.key, "habit:h1");
        assert.equal(event.summary, "习惯：喝水");
        assert.equal(event.recurrence, "FREQ=DAILY;INTERVAL=1");
        assert.equal(event.reminderMinutes, 15);
        assert.equal(event.startMs, new Date(2026, 11, 1, 9, 0, 0).getTime());
        assert.equal(event.endMs, event.startMs + 15 * 60_000);
        const body = feishuEventCreateBody(event);
        assert.equal(body.summary, "习惯：喝水");
        assert.equal(body.recurrence, "FREQ=DAILY;INTERVAL=1");
        assert.deepEqual(body.reminders, [{minutes: 15}]);
        assert.equal(body.need_notification, true);
    });

    it("多级提醒：习惯日程按多个节点提醒；飞书任务因接口限制只使用主提醒", () => {
        const settings = {...DEFAULT_FEISHU_SETTINGS, leadMinutes: 15, extraLeadMinutes: [1440, 60, 15]};
        const rows = [
            makeRow("t1", "task", "提交周报", {due: "2026-12-31"}),
            makeRow("h1", "habit", "喝水", {repeat: {freq: "daily", interval: 1}}),
        ];
        const plan = buildFeishuSyncPlan(rows, settings, TODAY, [], NOW);
        const task = plan.tasks[0];
        assert.equal(task.reminderMinutes, 15);
        assert.deepEqual(feishuTaskCreateBody(task, "token-1").reminders, [{relative_fire_minute: 15}]);
        const event = plan.events[0];
        assert.equal(event.reminderMinutes, 15);
        assert.deepEqual(event.extraReminderMinutes, [1440, 60]);
        assert.deepEqual(feishuEventCreateBody(event).reminders, [
            {minutes: 1440},
            {minutes: 60},
            {minutes: 15},
        ]);

        const nearDue = buildFeishuSyncPlan(
            [makeRow("t2", "task", "马上开始", {due: TODAY})],
            {...DEFAULT_FEISHU_SETTINGS, leadMinutes: 120, extraLeadMinutes: [15]},
            TODAY,
            [],
            NOW,
        );
        const nearTask = nearDue.tasks[0];
        assert.equal(nearTask.reminderMinutes, undefined);
        assert.equal("reminders" in feishuTaskCreateBody(nearTask, "token-2"), false);
    });

    it("同步状态归一化，保留任务/日程映射与日历 ID", () => {
        const state = normalizeFeishuSyncState({
            calendarId: "cal_1",
            tasks: {t1: {guid: "g1", signature: "sig1"}},
            events: {h1: {eventId: "e1", calendarId: "cal_1", signature: "sig2"}},
            lastSyncAt: 123,
            lastError: "boom",
        });
        assert.equal(state.calendarId, "cal_1");
        assert.equal(state.tasks.t1.guid, "g1");
        assert.equal(state.events.h1.eventId, "e1");
        assert.equal(state.lastSyncAt, 123);
        assert.equal(state.lastError, "boom");
        assert.equal(normalizeFeishuSyncState(null).tasks.t1, undefined);
    });
});