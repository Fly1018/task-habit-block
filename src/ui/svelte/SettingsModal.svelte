<script lang="ts">
import type {TFunc} from "../labels";
import type {DesktopPermission} from "../../core/reminder";
import type {DocOption} from "../../core/settings";
import type {PomodoroSettings as PomodoroSettingsData} from "../../core/pomodoro";
import ReminderSettings from "./ReminderSettings.svelte";
import PomodoroSettings from "./PomodoroSettings.svelte";
import MiscSettings from "./MiscSettings.svelte";
import FeishuSettings, {type FeishuFormValues, type FeishuStatusValues} from "./FeishuSettings.svelte";

interface SettingsPage {
    t: TFunc;
    page: string;
    reminder: {
        reminderEnabled: boolean;
        reminderTime: string;
        reminderLeadDays: number;
        quietHoursEnabled: boolean;
        quietHoursStart: string;
        quietHoursEnd: string;
    };
    permission: DesktopPermission | "unsupported";
    pomodoro: PomodoroSettingsData;
    misc: {
        noDoc: boolean;
        mode: string;
        docSearch: string;
        loadingDocs: boolean;
        docs: DocOption[];
        docsLoaded: boolean;
        selectedDocId: string;
        backupAutoEnabled: boolean;
        backupLastAt: number;
        backupCount: number;
        resetCounts: {
            tasks: number;
            habits: number;
            projects: number;
            docBlocks: number;
        };
    };
    feishu: FeishuFormValues;
    status: FeishuStatusValues;
    onLeadChange: (days: number) => void;
}

let {t, page, reminder, permission, pomodoro, misc, feishu, status, onLeadChange}: SettingsPage = $props();

const pages = $derived<[string, string][]>([
    ["reminder", `🔔 ${t("settingsTabReminder", "提醒")}`],
    ["feishu", `📅 ${t("settingsTabFeishu", "飞书提醒")}`],
    ["pomodoro", `🍅 ${t("settingsTabPomodoro", "番茄钟")}`],
    ["misc", `🧩 ${t("settingsTabMisc", "杂项")}`],
]);
</script>

<div class="thb-modal thb-settings thb-settings-modal" data-role="settings-modal">
    <div class="thb-settings__panel">
        <div class="thb-settings__head">
            <div class="thb-settings__titles">
                <div class="thb-settings__title">⚙ {t("settingsTitle", "设置")}</div>
                <div class="thb-settings__sub">{t("settingsSubtitle", "统一管理桌面提醒、飞书日程 / 任务、番茄钟与杂项")}</div>
            </div>
            <button
                class="thb-settings__close"
                type="button"
                data-action="settings-close"
                title={t("settingsClose", "关闭设置")}
                aria-label={t("settingsClose", "关闭设置")}
            >×</button>
        </div>

        <nav class="thb-settings__jump" aria-label={t("settingsNavLabel", "设置分区")}>
            {#each pages as [key, label] (key)}
                <button
                    class={`thb-settings__jump-link${page === key ? " is-active" : ""}`}
                    type="button"
                    data-action="settings-jump"
                    data-page={key}
                >{label}</button>
            {/each}
        </nav>

        <div class="thb-settings__body">
            <div class="thb-settings__sections">
                <section class="thb-settings-section" data-settings-section="reminder">
                    <ReminderSettings settings={reminder} permission={permission} t={t} onLeadChange={onLeadChange} />
                </section>
                <section class="thb-settings-section" data-settings-section="feishu">
                    <FeishuSettings feishu={feishu} status={status} t={t} />
                </section>
                <section class="thb-settings-section" data-settings-section="pomodoro">
                    <PomodoroSettings pomo={pomodoro} t={t} />
                </section>
                <section class="thb-settings-section" data-settings-section="misc">
                    <MiscSettings
                        noDoc={misc.noDoc}
                        mode={misc.mode}
                        docSearch={misc.docSearch}
                        loadingDocs={misc.loadingDocs}
                        docs={misc.docs}
                        docsLoaded={misc.docsLoaded}
                        selectedDocId={misc.selectedDocId}
                        backupAutoEnabled={misc.backupAutoEnabled}
                        backupLastAt={misc.backupLastAt}
                        backupCount={misc.backupCount}
                        resetCounts={misc.resetCounts}
                        t={t}
                    />
                </section>
            </div>
            <div class="thb-settings__tail-spacer" aria-hidden="true"></div>
        </div>

        <div class="thb-settings__foot">
            <div class="thb-settings__foot-copy">
                <div class="thb-settings__foot-title">⚙ {t("settingsSaveFooterTitle", "设置")}</div>
                <div class="thb-settings__foot-hint">{t("settingsSaveFooterHint", "保存飞书提醒配置；桌面提醒、杂项与番茄钟会自动保存")}</div>
            </div>
            <button class="thb-btn thb-btn--primary thb-settings__foot-save" type="button" data-action="settings-save">💾 {t("settingsSave", "保存设置")}</button>
        </div>
    </div>
</div>
