import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const i18nDir = path.resolve(import.meta.dirname, "../public/i18n");
const zh = JSON.parse(fs.readFileSync(path.join(i18nDir, "zh-CN.json"), "utf8")) as Record<string, string>;
const en = JSON.parse(fs.readFileSync(path.join(i18nDir, "en.json"), "utf8")) as Record<string, string>;

test("统一设置与专注弹窗文案：中英键集合一致且关键键非空", () => {
    assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort());
    const keys = [
        "settingsTitle", "settingsTabReminder", "settingsTabFeishu", "settingsTabPomodoro",
        "focusShortcut", "focusModalTitle", "focusModalSub", "focusClose",
        "todayFocusTitle", "todayFocusCount", "todayFocusMinutes", "todayFocusGoal",
    ];
    for (const key of keys) {
        assert.ok((zh[key] ?? "").trim().length > 0, `zh missing ${key}`);
        assert.ok((en[key] ?? "").trim().length > 0, `en missing ${key}`);
    }
});

test("主 Tab 不再暴露番茄钟/同步文案，设置内保留提醒、飞书提醒与番茄钟入口", () => {
    const dashboardSource = fs.readFileSync(path.resolve(import.meta.dirname, "../src/ui/dashboard.ts"), "utf8");
    const settingsModalSource = fs.readFileSync(path.resolve(import.meta.dirname, "../src/ui/svelte/SettingsModal.svelte"), "utf8");
    assert.equal(dashboardSource.includes('t("tabPomodoro"'), false);
    assert.equal(dashboardSource.includes('t("tabSync"'), false);
    assert.equal(dashboardSource.includes("settingsTabIcs"), false);
    assert.equal(dashboardSource.includes('t("settingsTabBot"'), false);
    assert.ok(settingsModalSource.includes('t("settingsTabFeishu"'));
    assert.ok(settingsModalSource.includes('t("settingsTabPomodoro"'));
});

test("设置共用单一窗口：三块设置同时渲染，分区导航只做锚点定位", () => {
    const dashboardSource = fs.readFileSync(path.resolve(import.meta.dirname, "../src/ui/dashboard.ts"), "utf8");
    const settingsModalSource = fs.readFileSync(path.resolve(import.meta.dirname, "../src/ui/svelte/SettingsModal.svelte"), "utf8");
    assert.equal(dashboardSource.includes('data-action", "settings-page"'), false);
    assert.ok(settingsModalSource.includes('data-action="settings-jump"'));
    assert.ok(settingsModalSource.includes('class="thb-settings__jump"'));
    assert.ok(settingsModalSource.includes('data-settings-section="reminder"'));
    assert.ok(settingsModalSource.includes('data-settings-section="feishu"'));
    assert.ok(settingsModalSource.includes('data-settings-section="pomodoro"'));
    assert.ok(settingsModalSource.includes('data-settings-section="misc"'));
    assert.ok(settingsModalSource.includes('t("settingsTabMisc"'));
    assert.ok(dashboardSource.includes("syncSettingsJumpActive(body)"));
});

test("v0.30 设置弹窗：移除 ICS 与旧 Webhook，飞书提醒分区使用应用身份自动同步与固定保存按钮", () => {
    const dashboardSource = fs.readFileSync(path.resolve(import.meta.dirname, "../src/ui/dashboard.ts"), "utf8");
    const settingsModalSource = fs.readFileSync(path.resolve(import.meta.dirname, "../src/ui/svelte/SettingsModal.svelte"), "utf8");
    const feishuSource = fs.readFileSync(path.resolve(import.meta.dirname, "../src/ui/svelte/FeishuSettings.svelte"), "utf8");
    assert.equal(dashboardSource.includes("buildIcs"), false);
    assert.equal(dashboardSource.includes("ics-save"), false);
    assert.equal(dashboardSource.includes("data-ics-field"), false);
    assert.equal(dashboardSource.includes("手机日历订阅"), false);
    assert.equal(dashboardSource.includes("本机路径"), false);
    assert.equal(dashboardSource.includes("局域网地址"), false);
    assert.equal(dashboardSource.includes("订阅基地址"), false);
    assert.equal(dashboardSource.includes("页内目录"), false);
    assert.equal(dashboardSource.includes("Webhook"), false);
    assert.ok(settingsModalSource.includes("thb-settings__foot"));
    assert.ok(settingsModalSource.includes('data-action="settings-save"'));
    assert.ok(feishuSource.includes('data-feishu-field="appId"'));
    assert.ok(feishuSource.includes('data-feishu-field="appSecret"'));
    assert.ok(feishuSource.includes('data-feishu-field="reminderTime"'));
    assert.ok(feishuSource.includes('data-feishu-field="leadMinutes"'));
    assert.ok(feishuSource.includes('field: "includeTasks"'));
    assert.ok(feishuSource.includes('field: "includeOverdue"'));
    assert.ok(feishuSource.includes('field: "includeHabits"'));
    assert.ok(feishuSource.includes("feishuAppIdentityTitle"));
    assert.ok(feishuSource.includes('data-action="feishu-sync-now"'));
    assert.ok(feishuSource.includes('data-action="feishu-clear"'));
    assert.equal(feishuSource.includes("authCode"), false);
    assert.equal(feishuSource.includes("redirectUri"), false);
    assert.equal(feishuSource.includes("feishu-open-auth"), false);
    assert.equal(feishuSource.includes("feishu-complete-auth"), false);
    const feishuKeys = [
        "feishuCardTitle", "feishuEnabledLabel", "feishuAppIdLabel", "feishuAppSecretLabel",
        "feishuTimeLabel", "feishuLeadLabel", "feishuIncludeTasks",
        "feishuIncludeOverdue", "feishuIncludeHabits", "feishuAppIdentityTitle", "feishuAppIdentityHint",
        "feishuSyncNow", "feishuClear", "feishuStatusReady", "feishuStatusMissing",
        "feishuBadAppId", "feishuCredentialsRequired", "settingsSaveFooterHint",
    ];
    for (const key of feishuKeys) {
        assert.ok((zh[key] ?? "").trim().length > 0, `zh missing ${key}`);
        assert.ok((en[key] ?? "").trim().length > 0, `en missing ${key}`);
    }
    assert.ok((zh.feishuAppSecretHint ?? "").includes("仅保存在本机"));
    assert.ok((en.feishuAppSecretHint ?? "").toLowerCase().includes("local"));
});

test("v0.30 飞书同步：内核 forwardProxy 调开放接口、任务/日程计划与旧机器人停用", () => {
    const indexSource = fs.readFileSync(path.resolve(import.meta.dirname, "../src/index.ts"), "utf8");
    assert.ok(indexSource.includes("const LEGACY_ICS_ENABLED = false;"));
    assert.ok(indexSource.includes("private scheduleIcsRefresh"));
    assert.ok(indexSource.includes("if (!LEGACY_ICS_ENABLED)"));
    assert.ok(indexSource.includes("private checkFeishuSync(): void"));
    assert.ok(indexSource.includes("private async syncFeishu(): Promise<void>"));
    assert.ok(indexSource.includes("private async feishuTransport"));
    assert.ok(indexSource.includes("/api/network/forwardProxy"));
    assert.ok(indexSource.includes("buildFeishuSyncPlan"));
    assert.ok(indexSource.includes("feishuTaskCreateBody"));
    assert.ok(indexSource.includes("feishuEventCreateBody"));
    assert.ok(indexSource.includes("feishuAuthorizeUrl"));
    assert.equal(indexSource.includes("private checkBotPush(): void"), false);
    assert.equal(indexSource.includes("sendFeishuPayload"), false);
    const cssSource = fs.readFileSync(path.resolve(import.meta.dirname, "../src/index.scss"), "utf8");
    assert.ok(cssSource.includes(".thb-feishu-rows"));
    assert.ok(cssSource.includes(".thb-feishu-auth"));
    assert.ok(cssSource.includes(".thb-feishu-summary"));
});