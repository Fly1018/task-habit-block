<script lang="ts">
    import { ICON_REFRESH } from "../icons";
    import type { TFunc } from "../labels";

    interface Props {
        title: string;
        t: TFunc;
        onRefresh: () => void;
    }

    let { title, t, onRefresh }: Props = $props();
</script>

<header class="thb-dash__head">
    <div class="thb-dash__title">📋 {title}</div>
    <div class="thb-dash__head-actions">
        <button class="thb-dash__quick-add" type="button" data-action="quick-open">
            ＋ {t("quickAddTitle", "快速新增")}
        </button>
        <button
            class="thb-dash__focus-shortcut"
            type="button"
            data-action="focus-open"
            title={t("focusShortcutHint", "打开专注弹窗，开始番茄钟")}
            aria-label={t("focusShortcutHint", "打开专注弹窗，开始番茄钟")}
        >
            <span class="thb-dash__focus-icon">🍅</span><span>{t("focusShortcut", "专注")}</span>
        </button>
        <button
            class="b3-button b3-button--outline thb-dash__refresh"
            type="button"
            data-role="refresh"
            onclick={onRefresh}
        >
            <span class="thb-icon">{@html ICON_REFRESH}</span>{t("refresh", "刷新")}
        </button>
        <button
            class="thb-dash__settings"
            type="button"
            data-action="settings-open"
            title={t("settingsTitle", "设置")}
            aria-label={t("settingsTitle", "设置")}
        >
            <span class="thb-dash__settings-icon">⚙</span><span>{t("settingsTitle", "设置")}</span>
        </button>
    </div>
</header>
