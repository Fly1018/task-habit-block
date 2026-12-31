<script lang="ts">
import {fmt, type TFunc} from "../labels";

export interface FeishuFormValues {
    enabled: boolean;
    appId: string;
    appSecret: string;
    reminderTime: string;
    leadMinutes: number;
    extraLeadMinutes: number[];
    includeTasks: boolean;
    includeOverdue: boolean;
    includeHabits: boolean;
    twoWaySync: boolean;
}

export interface FeishuStatusValues {
    authorized: boolean;
    syncing: boolean;
    lastSyncAt: number;
    lastError: string;
    taskCount: number;
    eventCount: number;
}

interface Props {
    feishu: FeishuFormValues;
    status: FeishuStatusValues;
    t: TFunc;
}

let {feishu, status, t}: Props = $props();

const summaryText = $derived.by(() => {
    let text = status.authorized
        ? fmt(t("feishuStatusReady", "已配置 · 已同步 {tasks} 个任务 / {events} 个日程"), {
            tasks: status.taskCount,
            events: status.eventCount,
        })
        : t("feishuStatusMissing", "尚未配置 · 填写应用凭证后自动开始同步");
    if (status.authorized && status.lastSyncAt > 0) {
        const date = new Date(status.lastSyncAt);
        const time = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
        text += ` · ${fmt(t("feishuLastSync", "最近同步 {time}"), {time})}`;
    }
    if (status.syncing) {
        text += ` · ${t("feishuSyncing", "同步中…")}`;
    }
    return text;
});

const extraLeadOptions = $derived([
    {value: 1440, label: t("feishuExtraLeadDay", "提前 1 天")},
    {value: 120, label: fmt(t("feishuExtraLeadHours", "提前 {n} 小时"), {n: 2})},
    {value: 60, label: fmt(t("feishuExtraLeadHours", "提前 {n} 小时"), {n: 1})},
    {value: 30, label: fmt(t("feishuExtraLeadMinutes", "提前 {n} 分钟"), {n: 30})},
    {value: 15, label: fmt(t("feishuExtraLeadMinutes", "提前 {n} 分钟"), {n: 15})},
    {value: 5, label: fmt(t("feishuExtraLeadMinutes", "提前 {n} 分钟"), {n: 5})},
]);

const switches = $derived([
    {field: "includeTasks", label: t("feishuIncludeTasks", "任务截止提醒"), desc: t("feishuIncludeTasksDesc", "今天及未来到期的待办任务 → 飞书任务"), checked: feishu.includeTasks},
    {field: "includeOverdue", label: t("feishuIncludeOverdue", "逾期任务提醒"), desc: t("feishuIncludeOverdueDesc", "已过期仍未完成的任务 → 飞书任务"), checked: feishu.includeOverdue},
    {field: "includeHabits", label: t("feishuIncludeHabits", "习惯打卡提醒"), desc: t("feishuIncludeHabitsDesc", "活跃习惯 → 飞书日程，每天重复提醒"), checked: feishu.includeHabits},
    {field: "twoWaySync", label: t("feishuTwoWaySync", "任务双向同步"), desc: t("feishuTwoWaySyncDesc", "飞书里完成、改标题或改截止时间的任务会同步回本地；飞书端完成优先，其余冲突以本地修改为准。习惯日程保持单向提醒"), checked: feishu.twoWaySync !== false},
]);
</script>

<div class="thb-settings-page thb-settings-feishu">
    <section class="thb-settings-card">
        <div class="thb-settings-card__head">
            <div class="thb-settings-card__title">📅 {t("feishuCardTitle", "飞书日程 / 任务")}</div>
            <div class="thb-settings-card__desc">{t("feishuCardDesc", "任务写入飞书任务，习惯写入飞书日程（每日重复）；由飞书到点提醒，不依赖电脑开机")}</div>
        </div>

        <div
            class={`thb-settings-status thb-feishu-summary${status.authorized ? " is-configured" : ""}`}
            title={status.lastError || undefined}
        >
            <span class="thb-settings-status__dot"></span><span>{summaryText}</span>
        </div>

        <label class="thb-settings-switch">
            <input type="checkbox" data-feishu-field="enabled" checked={feishu.enabled} />
            <span class="thb-settings-switch__copy">
                <span class="thb-settings-switch__label">{t("feishuEnabledLabel", "启用飞书提醒")}</span>
                <span class="thb-settings-switch__desc">{t("feishuEnabledDesc", "自动把未完成任务同步为飞书任务、活跃习惯同步为每日飞书日程；关闭后会清理本插件创建的飞书条目")}</span>
            </span>
        </label>

        <div class="thb-settings-rows thb-feishu-rows">
            <label class="thb-settings-row thb-feishu-row--wide">
                <span class="thb-settings-row__label">{t("feishuAppIdLabel", "App ID")} *</span>
                <input
                    class="b3-text-field thb-input thb-settings-row__control"
                    data-feishu-field="appId"
                    type="text"
                    placeholder={t("feishuAppIdPlaceholder", "cli_xxxxxxxxxxxxxxxx")}
                    value={String(feishu.appId ?? "")}
                    spellcheck={false}
                    autocomplete="off"
                />
                <span class="thb-settings-row__hint">{t("feishuAppIdHint", "飞书开放平台 → 应用 → 凭证与基础信息")}</span>
            </label>
            <label class="thb-settings-row thb-feishu-row--wide">
                <span class="thb-settings-row__label">{t("feishuAppSecretLabel", "App Secret")} *</span>
                <input
                    class="b3-text-field thb-input thb-settings-row__control"
                    data-feishu-field="appSecret"
                    type="password"
                    placeholder={t("feishuAppSecretPlaceholder", "应用凭证 App Secret")}
                    value={String(feishu.appSecret ?? "")}
                    spellcheck={false}
                    autocomplete="new-password"
                />
                <span class="thb-settings-row__hint">{t("feishuAppSecretHint", "仅保存在本机插件设置中，不会上传到第三方")}</span>
            </label>
            <label class="thb-settings-row thb-feishu-row--wide">
                <span class="thb-settings-row__label">{t("feishuTimeLabel", "每天提醒时间")}</span>
                <input
                    class="b3-text-field thb-input thb-settings-row__control"
                    data-feishu-field="reminderTime"
                    type="time"
                    step="60"
                    value={String(feishu.reminderTime ?? "")}
                    spellcheck={false}
                    autocomplete="off"
                />
                <span class="thb-settings-row__hint">{t("feishuTimeHint", "任务单独设置了提醒时间时优先使用该时间；未设置的任务以当天该时刻为截止时间，习惯以该时刻开始每日日程")}</span>
            </label>
            <label class="thb-settings-row thb-feishu-row--wide">
                <span class="thb-settings-row__label">{t("feishuLeadLabel", "提前提醒分钟数")}</span>
                <input
                    class="b3-text-field thb-input thb-settings-row__control"
                    data-feishu-field="leadMinutes"
                    type="number"
                    min="0"
                    max="1440"
                    step="1"
                    value={String(feishu.leadMinutes ?? "")}
                    spellcheck={false}
                    autocomplete="off"
                />
                <span class="thb-settings-row__hint">{t("feishuLeadHint", "提前多少分钟由飞书提醒；0 表示准点提醒")}</span>
            </label>
            <div class="thb-settings-row thb-feishu-row--wide">
                <span class="thb-settings-row__label">{t("feishuExtraLeadLabel", "习惯日程多级提醒")}</span>
                <div class="thb-feishu-extra" role="group" aria-label={t("feishuExtraLeadLabel", "习惯日程多级提醒")}>
                    {#each extraLeadOptions as option (option.value)}
                        <label class={`thb-feishu-chip${feishu.extraLeadMinutes.includes(option.value) ? " is-active" : ""}`}>
                            <input
                                type="checkbox"
                                data-feishu-extra
                                value={String(option.value)}
                                checked={feishu.extraLeadMinutes.includes(option.value)}
                            />
                            <span>{option.label}</span>
                        </label>
                    {/each}
                </div>
                <span class="thb-settings-row__hint">{t("feishuExtraLeadHint", "可叠加多个提醒节点（与上方提前分钟数合并去重），用于习惯的飞书日程；飞书任务接口每个任务仅支持 1 个提醒，任务仍按上方提前分钟数提醒。")}</span>
            </div>
        </div>

        <div class="thb-bot-switches thb-feishu-switches">
            {#each switches as item (item.field)}
                <label class="thb-settings-switch thb-bot-switch">
                    <input type="checkbox" data-feishu-field={item.field} checked={item.checked} />
                    <span class="thb-settings-switch__copy">
                        <span class="thb-settings-switch__label">{item.label}</span>
                        <span class="thb-settings-switch__desc">{item.desc}</span>
                    </span>
                </label>
            {/each}
        </div>

        <div class="thb-feishu-auth">
            <div class="thb-feishu-auth__title">🔐 {t("feishuAppIdentityTitle", "应用身份自动同步")}</div>
            <div class="thb-settings-hint">
                {t("feishuAppIdentityHint", "本插件使用飞书自建应用的「应用身份」自动同步，无需扫码或粘贴授权码。保存 App ID / App Secret 后，会自动获取应用令牌、找到你的飞书账号，并把任务和习惯同步过去；接收人首次会收到日程邀请，接受后即可在飞书日历中查看。")}
            </div>
        </div>

        <div class="thb-settings-card__actions">
            <button class="thb-btn thb-btn--soft" type="button" data-action="feishu-sync-now">🔄 {t("feishuSyncNow", "立即同步")}</button>
            <button class="thb-btn thb-btn--soft" type="button" data-action="feishu-clear">🧹 {t("feishuClear", "清理飞书提醒")}</button>
            <span class="thb-bot-test-status" data-role="feishu-sync-status"></span>
        </div>

        <details class="thb-settings-fold thb-bot-guide">
            <summary>{t("feishuGuideFold", "飞书应用怎么创建？权限与同步说明")}</summary>
            <div class="thb-settings-hint thb-bot-guide__body thb-feishu-guide">
                {t("feishuGuideText", "1. 打开飞书开放平台（open.feishu.cn/app）创建企业自建应用；2. 在「权限管理 → 应用身份权限」开通 task:task:write、calendar:calendar、calendar:calendar:readonly、contact:contact.base:readonly；3. 在应用能力中启用机器人，并把应用发布到最新版本；4. 在「可用范围」中至少包含你自己；5. 回到这里填写 App ID / App Secret 并保存。同步后：待办任务进入飞书「任务」，到期前按提前分钟数提醒；习惯进入飞书「日程」并按每天重复提醒，首次需在飞书接受一次日历邀请；之后即使思源或电脑关闭，飞书仍会按时提醒。手机上只需打开飞书通知权限。")}
            </div>
        </details>
    </section>
</div>
