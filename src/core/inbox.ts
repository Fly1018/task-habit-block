import {isTaskPending} from "./actions";
import type {ISODate} from "./date";
import type {ThData} from "./model";

/** 收件箱任务标题上限（与快速新增保持一致）。 */
export const INBOX_TITLE_MAX = 200;

/**
 * 收件箱（Inbox）语义：未完成、没有截止日期、没有标签、非重复、未归入项目的任务。
 * 这样的任务还没有被「安排日期」「贴标签」或「归项目」，会一直留在收件箱里等待整理；
 * 一旦安排截止日期、加上标签或归入项目，就会自动离开收件箱（仍存在于任务列表中）。
 */
export const isInboxTask = (data: ThData, today: ISODate): boolean => {
    if (data.kind !== "task" || data.repeat) {
        return false;
    }
    if (!isTaskPending(data, today)) {
        return false;
    }
    if (data.due || data.projectId) {
        return false;
    }
    return (data.tags ?? []).length === 0;
};

/** 把选中的文档文字压成适合做任务标题的单行文本（去零宽字符、折叠空白、截断到上限）。 */
export const selectionToTaskTitle = (text: string, max = INBOX_TITLE_MAX): string => {
    const cleaned = String(text ?? "")
        .replace(/\u200b/g, "")
        .replace(/\s+/g, " ")
        .trim();
    if (!cleaned) {
        return "";
    }
    const limit = Math.max(1, Math.floor(max));
    if (cleaned.length <= limit) {
        return cleaned;
    }
    return `${cleaned.slice(0, Math.max(1, limit - 1)).trimEnd()}…`;
};