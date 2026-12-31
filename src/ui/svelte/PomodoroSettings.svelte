<script lang="ts">
import type {PomodoroSettings} from "../../core/pomodoro";
import type {TFunc} from "../labels";

interface Props {
    pomo: PomodoroSettings;
    t: TFunc;
}

let {pomo, t}: Props = $props();

const numberFields: {label: string; field: string; value: number; min: number; max: number; unit: string}[] = $derived([
    {label: t("pomoFocusMinutes", "专注时长"), field: "focusMinutes", value: pomo.focusMinutes, min: 1, max: 180, unit: t("minutesUnit", "分钟")},
    {label: t("pomoShortBreak", "短休息"), field: "shortBreakMinutes", value: pomo.shortBreakMinutes, min: 1, max: 60, unit: t("minutesUnit", "分钟")},
    {label: t("pomoLongBreak", "长休息"), field: "longBreakMinutes", value: pomo.longBreakMinutes, min: 1, max: 120, unit: t("minutesUnit", "分钟")},
    {label: t("pomoLongEvery", "长休息间隔"), field: "longBreakEvery", value: pomo.longBreakEvery, min: 2, max: 12, unit: t("pomoUnitCount", "个番茄")},
    {label: t("pomoDailyGoal", "每日目标"), field: "dailyGoal", value: pomo.dailyGoal, min: 1, max: 24, unit: t("pomoUnitCount", "个番茄")},
]);

const toggles: {label: string; field: string; checked: boolean}[] = $derived([
    {label: t("pomoAutoBreak", "专注结束后自动开始休息"), field: "autoStartBreak", checked: pomo.autoStartBreak},
    {label: t("pomoAutoFocus", "休息结束后自动开始下一轮专注"), field: "autoStartFocus", checked: pomo.autoStartFocus},
    {label: t("pomoSound", "阶段完成时播放提示音"), field: "soundEnabled", checked: pomo.soundEnabled},
    {label: t("pomoNotify", "阶段完成时发送提醒"), field: "notifyEnabled", checked: pomo.notifyEnabled},
]);
</script>

<section class="thb-section thb-pomo-card thb-pomo-settings">
    <div class="thb-section__head">
        <div class="thb-section__title">⚙️ {t("pomoSettingsTitle", "番茄钟设置")}</div>
    </div>
    <div class="thb-pomo-form">
        {#each numberFields as item (item.field)}
            <label class="thb-pomo-field">
                <span class="thb-pomo-field__label">{item.label}</span>
                <span class="thb-pomo-field__box">
                    <input
                        type="number"
                        class="b3-text-field thb-input thb-pomo-field__input"
                        data-pomo-field={item.field}
                        min={String(item.min)}
                        max={String(item.max)}
                        step="1"
                        value={String(item.value)}
                    />
                    <span class="thb-pomo-field__unit">{item.unit}</span>
                </span>
            </label>
        {/each}
    </div>
    <div class="thb-pomo-toggles">
        {#each toggles as item (item.field)}
            <label class="thb-pomo-toggle">
                <input type="checkbox" data-pomo-field={item.field} checked={item.checked} />
                <span>{item.label}</span>
            </label>
        {/each}
    </div>
    <div class="thb-pomo-save-row">
        <button class="thb-mini-btn is-active thb-pomo-save" type="button" data-action="pomo-save-settings">💾 {t("pomoSaveSettings", "保存设置")}</button>
        <span class="thb-pomo-note">{t("pomoSettingsNote", "新设置从下一阶段生效，不影响正在进行的计时。")}</span>
    </div>
</section>
