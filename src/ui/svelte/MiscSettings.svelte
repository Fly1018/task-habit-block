<script lang="ts">
import type {TFunc} from "../labels";

interface Props {
    noDoc: boolean;
    mode: string;
    docSearch: string;
    loadingDocs: boolean;
    t: TFunc;
}

let {noDoc, mode, docSearch, loadingDocs, t}: Props = $props();

const modes = $derived<[string, string][]>([
    ["inbox", t("quickAddTargetInbox", "收件箱")],
    ["daily", t("quickAddTargetDaily", "每日日记")],
    ["doc", t("quickAddTargetPickedDoc", "指定文档")],
]);
</script>

<div class="thb-settings-page thb-settings-misc">
    <section class="thb-settings-card">
        <div class="thb-settings-card__head">
            <div class="thb-settings-card__title">🧩 {t("settingsMiscTitle", "杂项")}</div>
            <div class="thb-settings-card__desc">{t("settingsMiscDesc", "快速新增的默认写入行为")}</div>
        </div>

        <label class="thb-settings-switch">
            <input type="checkbox" data-misc-field="noDoc" checked={noDoc} />
            <span class="thb-settings-switch__copy">
                <span class="thb-settings-switch__label">{t("quickAddNoWriteDoc", "不写入文档，仅保存在插件数据")}</span>
                <span class="thb-settings-switch__desc">{t("settingsMiscNoDocHint", "默认开启：快速新增的任务和习惯只保存在插件数据中，不会改动任何文档。")}</span>
            </span>
        </label>

        <div class={`thb-qa-target thb-settings-misc__target${noDoc ? " is-disabled" : ""}`} data-misc-target="1">
            <span class="thb-form-row__label">{t("quickAddTargetDoc", "添加到文档")}</span>
            <div class="thb-seg thb-seg--editor thb-qa-target__seg">
                {#each modes as [key, label] (key)}
                    <button
                        class={`thb-seg__btn${mode === key ? " is-active" : ""}`}
                        type="button"
                        data-action="misc-target"
                        data-mode={key}
                        disabled={noDoc}
                    >{label}</button>
                {/each}
            </div>
            <div class="thb-form-hint" data-misc-target-panel="inbox" hidden={mode !== "inbox"}>
                {t("quickAddInboxHint", "自动写入「任务与习惯收件箱」，文档不存在时会自动创建。")}
            </div>
            <div class="thb-form-hint" data-misc-target-panel="daily" hidden={mode !== "daily"}>
                {t("quickAddDailyHint", "写入当前日记笔记本的今日日记，没有时会自动创建。")}
            </div>
            <div class="thb-qa-doc" data-misc-target-panel="doc" hidden={mode !== "doc"}>
                <input
                    type="search"
                    class="b3-text-field thb-input thb-qa-doc__search"
                    data-misc-doc-search="1"
                    placeholder={t("quickAddDocSearchPlaceholder", "搜索文档标题或路径…")}
                    value={docSearch}
                    disabled={noDoc || loadingDocs}
                />
                <div class="thb-form-hint thb-qa-doc__status" data-misc-doc-status="1">
                    {loadingDocs ? t("loading", "正在加载…") : t("quickAddDocSearchHint", "输入关键词搜索文档")}
                </div>
                <div class="thb-qa-doc__results" data-misc-doc-results="1" hidden></div>
            </div>
        </div>

        <div class="thb-settings-hint">
            {t("settingsMiscHint", "杂项配置会自动保存；关闭“不写入文档”后，快速新增会按所选位置写入文档。")}
        </div>
    </section>
</div>
