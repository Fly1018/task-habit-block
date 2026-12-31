<script lang="ts">
import type {TFunc} from "../labels";
import type {ReminderNotice} from "./reminderModels";

interface Props {
    items: ReminderNotice[];
    t: TFunc;
    onSnooze: (key: string, minutes: number) => void;
    onDismiss: (key: string) => void;
    onOpen: (key: string) => void;
}

let {items, t, onSnooze, onDismiss, onOpen}: Props = $props();
</script>

{#if items.length > 0}
    <div class="thb-reminder-center" role="region" aria-label={t("reminderCenterLabel", "提醒")}>
        {#each items as item (item.key)}
            <section class={`thb-reminder-toast thb-reminder-toast--${item.kind}`} data-reminder-key={item.key}>
                <div class="thb-reminder-toast__head">
                    <button
                        class="thb-reminder-toast__title"
                        type="button"
                        title={t("reminderOpen", "打开面板")}
                        onclick={() => onOpen(item.key)}
                    >
                        <span class="thb-reminder-toast__icon" aria-hidden="true">{item.kind === "task" ? "⏰" : "🔔"}</span>
                        <span>{item.title}</span>
                    </button>
                    <button
                        class="thb-reminder-toast__close"
                        type="button"
                        title={t("reminderDismiss", "知道了")}
                        aria-label={t("reminderDismiss", "知道了")}
                        onclick={() => onDismiss(item.key)}
                    >×</button>
                </div>
                <div class="thb-reminder-toast__body">{item.body}</div>
                <div class="thb-reminder-toast__actions">
                    <button
                        class="thb-reminder-toast__btn"
                        type="button"
                        data-reminder-action="snooze"
                        data-minutes="10"
                        onclick={() => onSnooze(item.key, 10)}
                    >⏰ {t("reminderSnooze10", "稍后 10 分钟")}</button>
                    <button
                        class="thb-reminder-toast__btn"
                        type="button"
                        data-reminder-action="snooze"
                        data-minutes="60"
                        onclick={() => onSnooze(item.key, 60)}
                    >⏰ {t("reminderSnooze60", "稍后 1 小时")}</button>
                    <button
                        class="thb-reminder-toast__btn thb-reminder-toast__btn--primary"
                        type="button"
                        data-reminder-action="dismiss"
                        onclick={() => onDismiss(item.key)}
                    >{t("reminderDismiss", "知道了")}</button>
                </div>
            </section>
        {/each}
    </div>
{/if}
