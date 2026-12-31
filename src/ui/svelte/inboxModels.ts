import {isChecked, isTaskPending} from "../../core/actions";
import type {ISODate} from "../../core/date";
import {shortDate, type TFunc} from "../labels";
import type {RowLike} from "./rowModels";

export interface InboxRowView {
    id: string;
    checkTitle: string;
    checked: boolean;
    busy: boolean;
    title: string;
    titleHint: string;
    metaText: string;
    dueTodayLabel: string;
    dueTodayTitle: string;
    dueTomorrowLabel: string;
    dueTomorrowTitle: string;
    dateTitle: string;
    tagsPlaceholder: string;
    tagsTitle: string;
}

export interface InboxViewModel {
    eyebrow: string;
    title: string;
    sub: string;
    placeholder: string;
    submitLabel: string;
    submitDisabled: boolean;
    noDocLabel: string;
    noDocTitle: string;
    noDocChecked: boolean;
    draft: string;
    selectedText: string;
    selectionLabel: string;
    useSelectionLabel: string;
    tip: string;
    emptyIcon: string;
    emptyTitle: string;
    emptySub: string;
    showEmpty: boolean;
    countText: string;
    hint: string;
    rows: InboxRowView[];
}

export function buildInboxViewModel(input: {
    rows: RowLike[];
    today: ISODate;
    tomorrow: ISODate;
    draft: string;
    submitting: boolean;
    standalone: boolean;
    selectedText: string;
    busyIds: string[];
    t: TFunc;
}): InboxViewModel {
    const {rows, today, tomorrow, draft, submitting, standalone, selectedText, busyIds, t} = input;
    const rowViews: InboxRowView[] = rows
        .filter((row) => row.data.kind === "task" && isTaskPending(row.data, today))
        .map((row) => {
            const data = row.data;
            const source = row.sourceName || t("sourceUnknown", "未知文档");
            const created = data.created ? shortDate(data.created) : "";
            const metaText = created
                ? t("inboxMeta", "来自 {source} · 记录于 {date}").replace("{source}", source).replace("{date}", created)
                : t("inboxFromSource", "来自 {source}").replace("{source}", source);
            return {
                id: row.id,
                checkTitle: t("markDone", "标记完成"),
                checked: isChecked(data, today),
                busy: busyIds.includes(row.id),
                title: data.title || t("unnamedTask", "未命名任务"),
                titleHint: row.storage === "standalone"
                    ? t("standaloneTaskSourceHint", "仅保存在插件数据中，没有写入任何文档")
                    : t("openSource", "打开来源文档"),
                metaText,
                dueTodayLabel: `📅 ${t("inboxDueToday", "今天")}`,
                dueTodayTitle: `${t("inboxDueToday", "今天")} · ${today}`,
                dueTomorrowLabel: `⏭ ${t("inboxDueTomorrow", "明天")}`,
                dueTomorrowTitle: `${t("inboxDueTomorrow", "明天")} · ${tomorrow}`,
                dateTitle: t("inboxDateLabel", "安排日期"),
                tagsPlaceholder: t("inboxTagsPlaceholder", "＋ 项目 / 标签，回车确认"),
                tagsTitle: t("inboxTagsTitle", "给任务贴上项目 / 标签（多个用逗号隔开），回车整理出收件箱"),
            };
        });
    return {
        eyebrow: t("inboxEyebrow", "INBOX · 先记下来，不急着分类"),
        title: t("inboxCaptureTitle", "想到什么，先丢进收件箱"),
        sub: t("inboxCaptureSub", "不用填截止日期、优先级或标签；之后在这里安排日期或贴上标签，就会自动离开收件箱。"),
        placeholder: t("inboxCapturePlaceholder", "记一条任务，回车收进收件箱…"),
        submitLabel: t("inboxCaptureSubmit", "收进收件箱"),
        submitDisabled: submitting,
        noDocLabel: t("inboxNoWriteDoc", "不写入文档"),
        noDocTitle: t("inboxNoWriteDocTitle", "勾选后，收进收件箱的任务只保存在插件数据里，不往思源文档插入块"),
        noDocChecked: standalone,
        draft,
        selectedText,
        selectionLabel: t("inboxRecentSelection", "最近从文档选中的文字"),
        useSelectionLabel: t("inboxFillSelection", "填入输入框"),
        tip: `💡 ${t("inboxSelectionTip", "文档里的原生待办列表（- [ ]）会自动收录到这里；也可以在上方手动记一条。")}`,
        emptyIcon: "📥",
        emptyTitle: t("inboxEmptyTitle", "收件箱清空了 🎉"),
        emptySub: t("inboxEmptySub", "想到什么先记下来，之后再安排日期或贴上标签。"),
        showEmpty: rowViews.length === 0,
        countText: t("inboxCount", "待整理 {n} 项").replace("{n}", String(rowViews.length)),
        hint: t("inboxItemHint", "安排日期或贴上标签后，任务会自动离开收件箱"),
        rows: rowViews,
    };
}
