import type {ISODate} from "./date";
import {normalizeSettings, type PluginSettings} from "./settings";
import {normalizeStandaloneTasks, type StandaloneTasksFile} from "./standalone";

export const BACKUP_FORMAT = "task-habit-block-backup";
export const BACKUP_VERSION = 1;
export const BACKUP_STORE_STORAGE = "backup-store";
export const MAX_BACKUP_SNAPSHOTS = 7;

export type BackupReason = "auto" | "manual" | "before-import" | "before-restore";

export interface BackupSnapshot {
    id: string;
    createdAt: number;
    reason: BackupReason;
    settings: PluginSettings;
    tasks: StandaloneTasksFile;
}

export interface BackupStore {
    version: 1;
    /** 最近一次自动备份的本地日期 YYYY-MM-DD；用于每天只自动备份一次 */
    autoLastDate?: string;
    /** 按创建时间倒序，最多保留 MAX_BACKUP_SNAPSHOTS 份 */
    items: BackupSnapshot[];
}

export interface BackupBundle {
    format: string;
    version: number;
    exportedAt: string;
    app: string;
    settings: PluginSettings;
    tasks: StandaloneTasksFile;
}

export interface ParsedBackup {
    settings: PluginSettings;
    tasks: StandaloneTasksFile;
    exportedAt?: string;
}

export type ParseBackupResult = {ok: true; data: ParsedBackup} | {ok: false; error: string};

const cloneTasks = (tasks: unknown): StandaloneTasksFile => {
    const normalized = normalizeStandaloneTasks(tasks);
    return {
        version: normalized.version,
        tasks: normalized.tasks,
        ...(normalized.ignoredDocTaskIds && normalized.ignoredDocTaskIds.length > 0
            ? {ignoredDocTaskIds: normalized.ignoredDocTaskIds}
            : {}),
    };
};

const cloneSettings = (settings: unknown): PluginSettings => normalizeSettings(settings);

const normalizeReason = (input: unknown): BackupReason => {
    switch (input) {
        case "auto":
        case "manual":
        case "before-import":
        case "before-restore":
            return input;
        default:
            return "manual";
    }
};

export const emptyBackupStore = (): BackupStore => ({version: 1, items: []});

export const normalizeBackupStore = (input: unknown): BackupStore => {
    const raw = input && typeof input === "object" && !Array.isArray(input)
        ? input as Record<string, unknown>
        : {};
    const items: BackupSnapshot[] = [];
    if (Array.isArray(raw.items)) {
        const seen = new Set<string>();
        for (const item of raw.items) {
            if (!item || typeof item !== "object" || Array.isArray(item)) {
                continue;
            }
            const record = item as Record<string, unknown>;
            const id = typeof record.id === "string" ? record.id.trim().slice(0, 80) : "";
            const createdAt = Number(record.createdAt);
            if (!id || seen.has(id) || !Number.isFinite(createdAt) || createdAt <= 0) {
                continue;
            }
            if (!record.settings || typeof record.settings !== "object" || Array.isArray(record.settings)) {
                continue;
            }
            seen.add(id);
            items.push({
                id,
                createdAt: Math.round(createdAt),
                reason: normalizeReason(record.reason),
                settings: cloneSettings(record.settings),
                tasks: cloneTasks(record.tasks),
            });
        }
    }
    items.sort((a, b) => b.createdAt - a.createdAt);
    const autoLastDate = typeof raw.autoLastDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.autoLastDate.trim())
        ? raw.autoLastDate.trim()
        : undefined;
    return {
        version: 1,
        ...(autoLastDate ? {autoLastDate} : {}),
        items: items.slice(0, MAX_BACKUP_SNAPSHOTS),
    };
};

export const makeBackupSnapshot = (
    settings: PluginSettings,
    tasks: StandaloneTasksFile,
    reason: BackupReason = "manual",
    now = Date.now(),
): BackupSnapshot => {
    const random = Math.random().toString(36).slice(2, 8);
    return {
        id: `bk_${now.toString(36)}_${random}`,
        createdAt: now,
        reason,
        settings: cloneSettings(settings),
        tasks: cloneTasks(tasks),
    };
};

export const appendBackupSnapshot = (store: BackupStore, snapshot: BackupSnapshot): BackupStore => {
    const items = [snapshot, ...store.items.filter((item) => item.id !== snapshot.id)]
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, MAX_BACKUP_SNAPSHOTS);
    return {
        version: 1,
        ...(store.autoLastDate ? {autoLastDate: store.autoLastDate} : {}),
        items,
    };
};

export const createBackupBundle = (
    settings: PluginSettings,
    tasks: StandaloneTasksFile,
    now = Date.now(),
): BackupBundle => ({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date(now).toISOString(),
    app: "task-habit-block",
    settings: cloneSettings(settings),
    tasks: cloneTasks(tasks),
});

export const formatBackupJson = (bundle: BackupBundle): string => JSON.stringify(bundle, null, 2);

const pad2 = (value: number): string => String(value).padStart(2, "0");

export const backupFileName = (now = Date.now()): string => {
    const date = new Date(now);
    const stamp = `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}-${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`;
    return `task-habit-block-backup-${stamp}.json`;
};

export const backupDateStamp = (now = Date.now()): ISODate => {
    const date = new Date(now);
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
};

export const parseBackupBundle = (text: string): ParseBackupResult => {
    if (typeof text !== "string" || text.trim() === "") {
        return {ok: false, error: "备份文件为空"};
    }
    let raw: unknown;
    try {
        raw = JSON.parse(text);
    } catch {
        return {ok: false, error: "备份文件不是有效的 JSON"};
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        return {ok: false, error: "备份文件格式不正确"};
    }
    const record = raw as Record<string, unknown>;
    if (typeof record.format === "string" && record.format !== BACKUP_FORMAT) {
        return {ok: false, error: "不是「任务与习惯」插件的备份文件"};
    }
    if (!record.settings || typeof record.settings !== "object" || Array.isArray(record.settings)) {
        return {ok: false, error: "备份文件缺少设置数据"};
    }
    const settings = normalizeSettings(record.settings);
    const tasks = cloneTasks(record.tasks);
    return {
        ok: true,
        data: {
            settings,
            tasks,
            ...(typeof record.exportedAt === "string" && record.exportedAt.trim()
                ? {exportedAt: record.exportedAt.trim().slice(0, 40)}
                : {}),
        },
    };
};
