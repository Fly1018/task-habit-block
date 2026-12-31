import {setTaskStatus, taskStatus} from "./actions";
import {createData, type ThData} from "./model";
import type {ISODate} from "./date";
import type {StandaloneTaskRecord, StandaloneTasksFile} from "./standalone";

/** 从思源原生待办列表项解析出来的一条任务。 */
export interface DocTaskItem {
    id: string;
    rootId: string;
    title: string;
    done: boolean;
    hpath: string;
    created: string;
    updated: string;
    createdDate: ISODate;
}

export interface DocTaskMergeResult {
    file: StandaloneTasksFile;
    changed: boolean;
    added: number;
    updated: number;
    removed: number;
}

/** 解析 `- [ ] 标题` / `- [x] 标题`（有序列表也支持），只取首行。 */
export const parseTaskListLine = (markdown: string): {done: boolean; title: string} | null => {
    const firstLine = String(markdown ?? "")
        .replace(/^\uFEFF/, "")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find((line) => line.length > 0) ?? "";
    const match = /^(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s+(.+)$/.exec(firstLine);
    if (!match) {
        return null;
    }
    const title = match[2].replace(/\s+/g, " ").trim();
    if (!title) {
        return null;
    }
    return {done: match[1].toLowerCase() === "x", title};
};

/** 将 SQL 返回的 blocks 行转换为文档任务；非待办列表项返回 null。 */
export const parseDocTaskRow = (
    row: Record<string, unknown>,
    today: ISODate,
): DocTaskItem | null => {
    const id = String(row.id ?? "").trim();
    if (!id) {
        return null;
    }
    const parsed = parseTaskListLine(String(row.markdown ?? ""));
    if (!parsed) {
        return null;
    }
    const fallback = String(row.content ?? "").replace(/^\s+/, "").replace(/\s+/g, " ").trim();
    const title = (parsed.title || fallback).slice(0, 200).trim();
    if (!title) {
        return null;
    }
    const created = String(row.created ?? "").trim();
    const updated = String(row.updated ?? "").trim() || created;
    const createdDate = (/^\d{4}-\d{2}-\d{2}/.test(created) ? created.slice(0, 10) : today) as ISODate;
    return {
        id,
        rootId: String(row.root_id ?? "").trim(),
        title,
        done: parsed.done,
        hpath: String(row.hpath ?? "").trim(),
        created,
        updated,
        createdDate,
    };
};

const setImportedDone = (data: ThData, done: boolean, today: ISODate): ThData => {
    if (data.kind !== "task" || data.repeat) {
        return data;
    }
    const target = done ? "done" : "todo";
    if (taskStatus(data) === target) {
        return data;
    }
    return setTaskStatus(data, target, today);
};

/**
 * 把文档待办列表合并进插件私有任务：
 * - 未收录过 → 新增；
 * - 已收录且文档块 updated 变化 → 标题/完成状态以文档为准，其余字段（截止、优先级、标签等）保留插件里的值；
 * - 文档块被删除 → 从插件任务里移除；
 * - 用户在插件里删过的块 id（ignoredDocTaskIds）不再收录。
 */
export const mergeDocumentTaskList = (
    file: StandaloneTasksFile,
    items: DocTaskItem[],
    today: ISODate,
): DocTaskMergeResult => {
    const tasks = file.tasks.slice();
    const ignored = new Set(file.ignoredDocTaskIds ?? []);
    const found = new Set(items.map((item) => item.id));
    let changed = false;
    let added = 0;
    let updated = 0;
    let removed = 0;

    for (let index = tasks.length - 1; index >= 0; index--) {
        const record = tasks[index];
        if (record.source === "doc-task-list" && !found.has(record.id)) {
            tasks.splice(index, 1);
            changed = true;
            removed++;
        }
    }

    const indexById = new Map<string, number>();
    tasks.forEach((record, index) => indexById.set(record.id, index));

    for (const item of items) {
        if (ignored.has(item.id)) {
            continue;
        }
        const index = indexById.get(item.id);
        if (index === undefined) {
            const data = setImportedDone(createData("task", item.title, item.createdDate), item.done, today);
            const record: StandaloneTaskRecord = {
                id: item.id,
                data,
                createdAt: item.created || undefined,
                updated: item.updated || undefined,
                source: "doc-task-list",
                sourceRootId: item.rootId || undefined,
                sourceHpath: item.hpath || undefined,
                sourceUpdated: item.updated || undefined,
            };
            tasks.push(record);
            indexById.set(item.id, tasks.length - 1);
            changed = true;
            added++;
            continue;
        }
        const record = tasks[index];
        if (record.source !== "doc-task-list") {
            continue;
        }
        if (record.sourceUpdated === item.updated
            && record.sourceRootId === (item.rootId || undefined)
            && record.sourceHpath === (item.hpath || undefined)) {
            continue;
        }
        let nextData = record.data;
        if (nextData.title !== item.title) {
            nextData = {...nextData, title: item.title};
        }
        nextData = setImportedDone(nextData, item.done, today);
        tasks[index] = {
            ...record,
            data: nextData,
            updated: item.updated || record.updated,
            sourceRootId: item.rootId || undefined,
            sourceHpath: item.hpath || undefined,
            sourceUpdated: item.updated || undefined,
        };
        changed = true;
        updated++;
    }

    const nextFile: StandaloneTasksFile = {version: file.version, tasks};
    if (file.ignoredDocTaskIds && file.ignoredDocTaskIds.length > 0) {
        nextFile.ignoredDocTaskIds = file.ignoredDocTaskIds;
    }
    return {file: nextFile, changed, added, updated, removed};
};