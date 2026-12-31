<script lang="ts">
import type {DocOption} from "../../core/settings";
import {fmt, type TFunc} from "../labels";

interface Props {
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
    t: TFunc;
}

let {noDoc, mode, docSearch, loadingDocs, docs, docsLoaded, selectedDocId, backupAutoEnabled, backupLastAt, backupCount, resetCounts, t}: Props = $props();

const modes = $derived<[string, string][]>([
    ["inbox", t("quickAddTargetInbox", "收件箱")],
    ["daily", t("quickAddTargetDaily", "每日日记")],
    ["doc", t("quickAddTargetPickedDoc", "指定文档")],
]);

const term = $derived(docSearch.trim().toLowerCase());
const selectedDoc = $derived(selectedDocId ? docs.find((doc) => doc.id === selectedDocId) : undefined);
const filteredDocs = $derived(term ? docs.filter((doc) => `${doc.title} ${doc.hpath}`.toLowerCase().includes(term)) : []);
const showEmpty = $derived(!loadingDocs && term.length > 0 && filteredDocs.length === 0);
const showResults = $derived(!loadingDocs && (showEmpty || filteredDocs.length > 0));
const statusSelected = $derived(Boolean(selectedDoc) && !loadingDocs);
const statusText = $derived.by(() => {
    if (loadingDocs) {
        return t("loading", "正在加载…");
    }
    if (selectedDoc) {
        return fmt(t("quickAddDocSelected", "已选择：{path}"), {path: selectedDoc.hpath || selectedDoc.title});
    }
    if (docsLoaded && docs.length === 0) {
        return t("quickAddNoDocs", "还没有可选文档");
    }
    return t("quickAddDocSearchHint", "输入关键词搜索文档");
});

const backupStatusText = $derived.by(() => {
    if (backupCount === 0 || backupLastAt <= 0) {
        return t("backupStatusNone", "还没有本地备份");
    }
    const date = new Date(backupLastAt);
    const pad = (value: number) => String(value).padStart(2, "0");
    const time = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
    return fmt(t("backupStatusReady", "已保留 {count} 份备份 · 最近 {time}"), {count: backupCount, time});
});

const resetSummary = $derived(fmt(
    t("resetDataSummary", "当前数据：{tasks} 个任务（其中 {doc} 个文档块）、{habits} 个习惯、{projects} 个项目"),
    {tasks: resetCounts.tasks, doc: resetCounts.docBlocks, habits: resetCounts.habits, projects: resetCounts.projects},
));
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
                <div class={`thb-form-hint thb-qa-doc__status${statusSelected ? " is-selected" : ""}`} data-misc-doc-status="1">
                    {statusText}
                </div>
                <div class="thb-qa-doc__results" data-misc-doc-results="1" hidden={!showResults}>
                    {#if showEmpty}
                        <div class="thb-form-hint thb-qa-doc__empty">{t("quickAddNoMatchingDocs", "没有匹配的文档")}</div>
                    {:else if showResults}
                        {#each filteredDocs as doc (doc.id)}
                            <button
                                type="button"
                                class={`thb-qa-doc__item${doc.id === selectedDocId ? " is-selected" : ""}`}
                                data-action="misc-doc-pick"
                                data-id={doc.id}
                                title={doc.hpath || doc.title}
                                disabled={noDoc}
                            >{doc.hpath || doc.title}</button>
                        {/each}
                    {/if}
                </div>
            </div>
        </div>

        <div class="thb-settings-hint">
            {t("settingsMiscHint", "杂项配置会自动保存；关闭“不写入文档”后，快速新增会按所选位置写入文档。")}
        </div>
    </section>

    <section class="thb-settings-card thb-backup-card">
        <div class="thb-settings-card__head">
            <div class="thb-settings-card__title">🗄️ {t("backupTitle", "数据备份")}</div>
            <div class="thb-settings-card__desc">{t("backupDesc", "备份插件设置与本地任务/习惯；文档里的任务卡片随思源文档一起备份")}</div>
        </div>

        <label class="thb-settings-switch">
            <input type="checkbox" data-backup-field="autoEnabled" checked={backupAutoEnabled} />
            <span class="thb-settings-switch__copy">
                <span class="thb-settings-switch__label">{t("backupAutoLabel", "每天自动备份")}</span>
                <span class="thb-settings-switch__desc">{t("backupAutoHint", "每天首次打开思源时自动在本地保存一份快照，最多保留最近 7 份")}</span>
            </span>
        </label>

        <div class={`thb-settings-status thb-backup-status${backupCount > 0 ? " is-configured" : ""}`}>
            <span class="thb-settings-status__dot"></span>
            <span data-role="backup-status">{backupStatusText}</span>
        </div>

        <div class="thb-settings-card__actions thb-backup-actions">
            <button class="thb-btn thb-btn--soft" type="button" data-action="backup-now">💾 {t("backupNow", "立即备份")}</button>
            <button class="thb-btn thb-btn--soft" type="button" data-action="backup-export">⬇️ {t("backupExport", "导出备份")}</button>
            <button class="thb-btn thb-btn--soft" type="button" data-action="backup-import">⬆️ {t("backupImport", "导入备份")}</button>
            <button class="thb-btn thb-btn--soft" type="button" data-action="backup-restore" disabled={backupCount === 0}>↩️ {t("backupRestore", "恢复最近备份")}</button>
            <input type="file" data-role="backup-file" accept=".json,application/json" hidden />
            <span class="thb-bot-test-status" data-role="backup-action-status"></span>
        </div>

        <div class="thb-settings-hint">
            {t("backupContainHint", "备份文件包含飞书 App Secret 等本机配置，请妥善保管；导入备份后会重置飞书同步记录，并按导入时的配置重新同步到飞书。")}
        </div>
    </section>

    <section class="thb-settings-card thb-reset-card">
        <div class="thb-settings-card__head">
            <div class="thb-settings-card__title">♻️ {t("resetDataTitle", "重置数据")}</div>
            <div class="thb-settings-card__desc">{t("resetDataDesc", "清空任务、习惯与项目数据，保留设置和备份")}</div>
        </div>

        <div class="thb-settings-status thb-reset-summary">
            <span class="thb-settings-status__dot"></span>
            <span>{resetSummary}</span>
        </div>

        <div class="thb-settings-card__actions">
            <button class="thb-btn thb-btn--danger" type="button" data-action="reset-data-open">♻️ {t("resetDataButton", "重置任务与习惯数据")}</button>
            <span class="thb-bot-test-status" data-role="reset-data-status"></span>
        </div>

        <div class="thb-settings-hint">
            {t("resetDataHint", "会删除所有项目、任务和习惯（包括文档中的任务 / 习惯块），并清除今日重点、本地飞书同步记录与提醒状态。设置和备份保留，飞书端已创建的条目不会删除；重置前会自动保存一份本地备份（不含文档内任务块）。")}
        </div>
    </section>
</div>
