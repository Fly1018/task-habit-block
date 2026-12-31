<script lang="ts">
import {untrack} from "svelte";
import {fmt, type TFunc} from "../labels";
import type {DesktopPermission} from "../../core/reminder";

interface ReminderFormSettings {
    reminderEnabled: boolean;
    reminderTime: string;
    reminderLeadDays: number;
    quietHoursEnabled: boolean;
    quietHoursStart: string;
    quietHoursEnd: string;
}

interface Props {
    settings: ReminderFormSettings;
    permission: DesktopPermission | "unsupported";
    t: TFunc;
    onLeadChange: (days: number) => void;
}

let {settings, permission, t, onLeadChange}: Props = $props();
let leadOpen = $state(false);
let leadDays = $state(untrack(() => settings.reminderLeadDays));
let quietOn = $state(untrack(() => settings.quietHoursEnabled === true));
let quietStart = $state(untrack(() => settings.quietHoursStart));
let quietEnd = $state(untrack(() => settings.quietHoursEnd));
let leadWrap: HTMLElement;

const leadOptions = $derived([0, 1, 2, 3, 7].map((days) => ({
    days,
    label: days === 0 ? t("reminderLeadSameDay", "当天") : fmt(t("reminderLeadDays", "提前 {n} 天"), {n: days}),
    className: `thb-reminder-lead__item${days === leadDays ? " is-active" : ""}`,
})));
const leadLabel = $derived(
    leadOptions.find((option) => option.days === leadDays)?.label
        ?? t("reminderLeadSameDay", "当天"),
);
const permissionCopy = $derived(
    permission === "granted"
        ? t("reminderPermGranted", "系统通知已开启")
        : permission === "denied"
            ? t("reminderPermDenied", "系统通知已被拒绝，请在系统设置中允许")
            : permission === "default"
                ? t("reminderPermDefault", "尚未开启系统通知")
                : t("reminderPermUnsupported", "当前环境不支持系统通知，将用思源内提示"),
);

const chooseLead = (days: number): void => {
    leadDays = days;
    leadOpen = false;
    onLeadChange(days);
};

const closeOutside = (event: MouseEvent): void => {
    if (!leadOpen) {
        return;
    }
    const target = event.target as Node | null;
    if (!target || !leadWrap?.contains(target)) {
        leadOpen = false;
    }
};
</script>

<svelte:document onclick={closeOutside} />

<div class="thb-settings-page thb-settings-reminder">
    <section class="thb-settings-card">
        <div class="thb-settings-card__head">
            <div class="thb-settings-card__title">🔔 {t("reminderPanelTitle", "桌面提醒")}</div>
            <div class="thb-settings-card__desc">{t("reminderPanelSub", "每天汇总 + 单任务到点 · 系统通知")}</div>
        </div>

        <label class="thb-settings-switch">
            <input type="checkbox" data-remind-field="enabled" checked={settings.reminderEnabled} />
            <span class="thb-settings-switch__copy">
                <span class="thb-settings-switch__label">{t("reminderToggle", "桌面提醒")}</span>
                <span class="thb-settings-switch__desc" data-remind-toggle-hint="1">
                    {fmt(t("reminderToggleHint", "每天 {time} 汇总提醒到期任务和未打卡习惯；单任务到点也会提醒"), {time: settings.reminderTime})}
                </span>
            </span>
        </label>

        <div class="thb-settings-rows">
            <label class="thb-settings-row">
                <span class="thb-settings-row__label">{t("reminderTimeLabel", "每天汇总提醒时间")}</span>
                <input
                    type="time"
                    class="b3-text-field thb-input thb-settings-row__control"
                    data-remind-field="time"
                    step="60"
                    value={settings.reminderTime}
                />
            </label>
            <div class="thb-settings-row">
                <span class="thb-settings-row__label">{t("reminderLeadLabel", "提前提醒")}</span>
                <div class="thb-reminder-lead-wrap" bind:this={leadWrap}>
                    <button
                        class="b3-select thb-select thb-settings-row__control thb-reminder-lead__btn"
                        type="button"
                        aria-haspopup="listbox"
                        aria-expanded={leadOpen ? "true" : "false"}
                        onclick={(event) => { event.stopPropagation(); leadOpen = !leadOpen; }}
                    >
                        <span>{leadLabel}</span><span aria-hidden="true">▾</span>
                    </button>
                    {#if leadOpen}
                        <div class="thb-reminder-lead__menu" role="listbox" aria-label={t("reminderLeadLabel", "提前提醒")}>
                            {#each leadOptions as option (option.days)}
                                <button
                                    class={option.className}
                                    type="button"
                                    role="option"
                                    aria-selected={option.days === leadDays ? "true" : "false"}
                                    onclick={(event) => { event.stopPropagation(); chooseLead(option.days); }}
                                >{option.label}</button>
                            {/each}
                        </div>
                    {/if}
                </div>
            </div>
        </div>

        <div class="thb-settings-reminder__quiet">
            <label class="thb-settings-switch">
                <input type="checkbox" data-remind-field="quietEnabled" bind:checked={quietOn} />
                <span class="thb-settings-switch__copy">
                    <span class="thb-settings-switch__label">{t("reminderQuietLabel", "免打扰时段")}</span>
                    <span class="thb-settings-switch__desc">{t("reminderQuietDesc", "在该时段内不弹桌面通知和提醒条，结束后再提醒")}</span>
                </span>
            </label>
            <div class={`thb-settings-rows${quietOn ? "" : " is-disabled"}`}>
                <label class="thb-settings-row">
                    <span class="thb-settings-row__label">{t("reminderQuietStart", "开始时间")}</span>
                    <input
                        type="time"
                        class="b3-text-field thb-input thb-settings-row__control"
                        data-remind-field="quietStart"
                        step="60"
                        disabled={!quietOn}
                        bind:value={quietStart}
                    />
                </label>
                <label class="thb-settings-row">
                    <span class="thb-settings-row__label">{t("reminderQuietEnd", "结束时间")}</span>
                    <input
                        type="time"
                        class="b3-text-field thb-input thb-settings-row__control"
                        data-remind-field="quietEnd"
                        step="60"
                        disabled={!quietOn}
                        bind:value={quietEnd}
                    />
                </label>
            </div>
            <div class="thb-settings-hint">
                {t("reminderQuietHint", "支持跨午夜（例如 22:00–08:00）；开始和结束相同视为关闭免打扰。")}
            </div>
        </div>

        <div class={`thb-settings-status is-${permission}`}>
            <span class="thb-settings-status__dot"></span>
            <span>{permissionCopy}</span>
            {#if permission === "default"}
                <button class="thb-settings-status__allow" type="button" data-action="reminder-request-permission">{t("reminderPermAllow", "开启系统通知")}</button>
            {/if}
        </div>

        <div class="thb-settings-card__actions">
            <button class="thb-btn thb-btn--soft" type="button" data-action="reminder-test">{t("reminderTest", "发送测试通知")}</button>
        </div>
        <div class="thb-settings-hint">
            {t("reminderHint", "每天到达汇总提醒时间后只提醒一次，提前天数按截止日期计算；任务单独设置了提醒时间时会在截止当天到点单独提醒。点击系统通知可打开面板，右下角提醒条可稍后 10 分钟 / 1 小时或直接关闭。")}
        </div>
    </section>
</div>
