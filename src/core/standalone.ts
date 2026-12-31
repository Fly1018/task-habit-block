import {todayISO, type ISODate} from "./date";
import {normalizeData, type ThData} from "./model";

/** 插件私有任务数据文件（data/storage/petal/<plugin>/tasks.json）。 */
export const STANDALONE_TASKS_STORAGE = "tasks.json";
export const STANDALONE_TASKS_VERSION = 1;

export type RowStorage = "doc" | "standalone";

export interface StandaloneTaskRecord {
    id: string;
    data: ThData;
    createdAt?: string;
    updated?: string;
    /** 来源：文档原生待办列表自动收录（普通本地任务没有该字段） */
    source?: "doc-task-list";
    sourceRootId?: string;
    sourceHpath?: string;
    sourceUpdated?: string;
}

export interface StandaloneTasksFile {
    version: number;
    tasks: StandaloneTaskRecord[];
    /** 用户在插件里删除过的文档任务列表块 id，之后扫描不再重复收录 */
    ignoredDocTaskIds?: string[];
}

const pad2 = (value: number): string => String(value).padStart(2, "0");

/** 与思源块 id 同形的本地 id：14 位时间戳 + 7 位随机后缀，保证收件箱按 id 倒序仍然接近创建时间。 */
export const makeStandaloneId = (now: Date = new Date(), random: () => number = Math.random): string => {
    const stamp = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}`
        + `${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;
    const alphabet = "0123456789abcdefghijklmnopqrstuvwxyz";
    let suffix = "";
    for (let index = 0; index < 7; index++) {
        const value = Math.floor(random() * alphabet.length);
        suffix += alphabet[Math.max(0, Math.min(alphabet.length - 1, value))];
    }
    return `${stamp}-${suffix}`;
};

/** 把任意读取结果规整为合法的本地任务文件；容忍旧版数组与损坏条目。 */
export const normalizeStandaloneTasks = (input: unknown, today: ISODate = todayISO()): StandaloneTasksFile => {
    const rawList = Array.isArray(input)
        ? input
        : input && typeof input === "object" && Array.isArray((input as {tasks?: unknown}).tasks)
            ? (input as {tasks: unknown[]}).tasks
            : [];
    const seen = new Set<string>();
    const tasks: StandaloneTaskRecord[] = [];
    for (const item of rawList) {
        if (!item || typeof item !== "object" || Array.isArray(item)) {
            continue;
        }
        const raw = item as Record<string, unknown>;
        const id = typeof raw.id === "string" ? raw.id.trim() : "";
        if (!id || seen.has(id)) {
            continue;
        }
        const dataRaw = raw.data && typeof raw.data === "object" && !Array.isArray(raw.data)
            ? raw.data as Record<string, unknown>
            : raw;
        const kind = dataRaw.kind === "habit" ? "habit" : "task";
        const data = normalizeData(dataRaw, kind, today);
        if (!data.title) {
            continue;
        }
        seen.add(id);
        const record: StandaloneTaskRecord = {id, data};
        if (typeof raw.createdAt === "string" && raw.createdAt.trim()) {
            record.createdAt = raw.createdAt.trim();
        }
        if (typeof raw.updated === "string" && raw.updated.trim()) {
            record.updated = raw.updated.trim();
        }
        if (raw.source === "doc-task-list") {
            record.source = "doc-task-list";
            if (typeof raw.sourceRootId === "string" && raw.sourceRootId.trim()) {
                record.sourceRootId = raw.sourceRootId.trim();
            }
            if (typeof raw.sourceHpath === "string" && raw.sourceHpath.trim()) {
                record.sourceHpath = raw.sourceHpath.trim();
            }
            if (typeof raw.sourceUpdated === "string" && raw.sourceUpdated.trim()) {
                record.sourceUpdated = raw.sourceUpdated.trim();
            }
        }
        tasks.push(record);
    }
    const file: StandaloneTasksFile = {version: STANDALONE_TASKS_VERSION, tasks: tasks.slice(0, 5000)};
    const rawIgnored = input && typeof input === "object" && !Array.isArray(input)
        ? (input as {ignoredDocTaskIds?: unknown}).ignoredDocTaskIds
        : undefined;
    if (Array.isArray(rawIgnored)) {
        const ignored = Array.from(new Set(rawIgnored
            .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
            .map((value) => value.trim())))
            .slice(-2000);
        if (ignored.length > 0) {
            file.ignoredDocTaskIds = ignored;
        }
    }
    return file;
};

const withDocSyncMeta = (
    file: StandaloneTasksFile,
    tasks: StandaloneTaskRecord[],
    ignoredDocTaskIds = file.ignoredDocTaskIds,
): StandaloneTasksFile => {
    const next: StandaloneTasksFile = {version: STANDALONE_TASKS_VERSION, tasks};
    if (ignoredDocTaskIds && ignoredDocTaskIds.length > 0) {
        next.ignoredDocTaskIds = ignoredDocTaskIds;
    }
    return next;
};

/** 新建或覆盖一条本地任务（按 id），返回新文件对象。 */
export const upsertStandaloneTask = (
    file: StandaloneTasksFile,
    record: StandaloneTaskRecord,
): StandaloneTasksFile => withDocSyncMeta(
    file,
    [record, ...file.tasks.filter((item) => item.id !== record.id)].slice(0, 5000),
);

/** 更新一条本地任务；找不到返回 undefined，由调用方报错。 */
export const updateStandaloneTask = (
    file: StandaloneTasksFile,
    id: string,
    data: ThData,
    updated: string,
): StandaloneTasksFile | undefined => {
    const index = file.tasks.findIndex((item) => item.id === id);
    if (index < 0) {
        return undefined;
    }
    const tasks = file.tasks.slice();
    tasks[index] = {...tasks[index], data, updated};
    return withDocSyncMeta(file, tasks);
};

/** 删除一条本地任务；找不到时仍返回等价文件。 */
export const removeStandaloneTask = (file: StandaloneTasksFile, id: string): StandaloneTasksFile => {
    const target = file.tasks.find((item) => item.id === id);
    const tasks = file.tasks.filter((item) => item.id !== id);
    if (target?.source === "doc-task-list") {
        const ignored = Array.from(new Set([...(file.ignoredDocTaskIds ?? []), id])).slice(-2000);
        return withDocSyncMeta(file, tasks, ignored);
    }
    return withDocSyncMeta(file, tasks);
};

/** 清空所有本地任务，但保留文档任务忽略列表，避免重置后旧的原生待办被重新收录。 */
export const clearStandaloneTasks = (file: StandaloneTasksFile): StandaloneTasksFile =>
    withDocSyncMeta(file, [], file.ignoredDocTaskIds);