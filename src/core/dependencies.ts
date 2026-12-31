import {addDays, diffDays, isValidISO, type ISODate} from "./date";
import {DEPENDENCY_LIMIT, normalizeDependencyIds, type ThData} from "./model";

export interface DependencyRow {
    id: string;
    data: ThData;
}

export {DEPENDENCY_LIMIT};

export type DependencyRejectReason = "self" | "missing" | "notTask" | "cycle" | "limit";

export interface DependencyRejection {
    id: string;
    reason: DependencyRejectReason;
}

export interface DependencyValidationResult {
    ids: string[];
    rejected: DependencyRejection[];
}

export interface TaskDateRange {
    start: ISODate;
    end: ISODate;
}

/** 任务的前置任务 ID 列表（只对任务有效）。 */
export const taskDependencyIds = (data: ThData): string[] =>
    data.kind === "task" ? normalizeDependencyIds(data.dependsOn) : [];

/** 前置任务是否已经满足（完成 / 已取消；习惯与重复任务不阻塞后续任务）。 */
export const isDependencySatisfied = (data: ThData): boolean => {
    if (data.kind !== "task") {
        return true;
    }
    if (data.repeat) {
        return true;
    }
    const status = data.status ?? (data.done ? "done" : "todo");
    return status === "done" || status === "cancelled";
};

/** 任务在甘特图中的起止日期：有开始日期或截止日期才算已排期；开始晚于截止时压到截止当天。 */
export const taskDateRange = (data: ThData): TaskDateRange | null => {
    const explicitStart = isValidISO(data.start) ? data.start : undefined;
    const due = isValidISO(data.due) ? data.due : undefined;
    if (!explicitStart && !due) {
        return null;
    }
    if (explicitStart && due && explicitStart > due) {
        return {start: due, end: due};
    }
    const start = explicitStart ?? due as ISODate;
    const end = due ?? explicitStart as ISODate;
    return {start, end};
};

/** 从 fromId 出发沿「前置依赖」方向能否到达 targetId。 */
const reachesTask = (byId: Map<string, ThData>, fromId: string, targetId: string): boolean => {
    const stack = [fromId];
    const seen = new Set<string>();
    while (stack.length > 0) {
        const current = stack.pop() as string;
        if (current === targetId) {
            return true;
        }
        if (seen.has(current)) {
            continue;
        }
        seen.add(current);
        const data = byId.get(current);
        if (!data || data.kind !== "task") {
            continue;
        }
        for (const dependencyId of normalizeDependencyIds(data.dependsOn)) {
            stack.push(dependencyId);
        }
    }
    return false;
};

/** 校验一组前置任务：过滤不存在 / 非任务 / 自己 / 会形成循环依赖的 ID，并去重限流。 */
export const validateTaskDependencies = (
    rows: readonly DependencyRow[],
    taskId: string,
    input: unknown,
): DependencyValidationResult => {
    const byId = new Map(rows.map((row) => [row.id, row.data]));
    const raw = normalizeDependencyIds(input);
    const ids: string[] = [];
    const rejected: DependencyRejection[] = [];
    for (const id of raw) {
        if (id === taskId) {
            rejected.push({id, reason: "self"});
            continue;
        }
        const target = byId.get(id);
        if (!target) {
            rejected.push({id, reason: "missing"});
            continue;
        }
        if (target.kind !== "task") {
            rejected.push({id, reason: "notTask"});
            continue;
        }
        if (reachesTask(byId, id, taskId)) {
            rejected.push({id, reason: "cycle"});
            continue;
        }
        if (ids.length >= DEPENDENCY_LIMIT) {
            rejected.push({id, reason: "limit"});
            continue;
        }
        ids.push(id);
    }
    return {ids, rejected};
};

/** 在已有选择基础上追加一个前置任务时是否允许（用于依赖选择器禁用选项）。 */
export const canAddDependency = (
    rows: readonly DependencyRow[],
    taskId: string,
    selectedIds: readonly string[],
    candidateId: string,
): {ok: true} | {ok: false; reason: DependencyRejectReason} => {
    const selected = normalizeDependencyIds(selectedIds);
    if (selected.includes(candidateId)) {
        return {ok: true};
    }
    if (taskId && candidateId === taskId) {
        return {ok: false, reason: "self"};
    }
    const byId = new Map(rows.map((row) => [row.id, row.data]));
    const candidate = byId.get(candidateId);
    if (!candidate) {
        return {ok: false, reason: "missing"};
    }
    if (candidate.kind !== "task") {
        return {ok: false, reason: "notTask"};
    }
    if (selected.length >= DEPENDENCY_LIMIT) {
        return {ok: false, reason: "limit"};
    }
    if (taskId && reachesTask(byId, candidateId, taskId)) {
        return {ok: false, reason: "cycle"};
    }
    return {ok: true};
};

/** 当前任务尚未完成的前置任务 ID（缺失的前置任务忽略）。 */
export const blockingDependencies = (row: DependencyRow, rows: readonly DependencyRow[]): string[] => {
    if (row.data.kind !== "task") {
        return [];
    }
    const byId = new Map(rows.map((item) => [item.id, item.data]));
    return taskDependencyIds(row.data).filter((id) => {
        const dependency = byId.get(id);
        return Boolean(dependency && dependency.kind === "task" && !isDependencySatisfied(dependency));
    });
};

export interface DependencyLinkConflict {
    fromId: string;
    toId: string;
}

/** 找出所有「后续任务开始早于前置任务结束」的排期冲突（只检查有日期的任务）。 */
export const dependencyScheduleConflicts = (rows: readonly DependencyRow[]): DependencyLinkConflict[] => {
    const byId = new Map(rows.map((row) => [row.id, row.data]));
    const conflicts: DependencyLinkConflict[] = [];
    for (const row of rows) {
        if (row.data.kind !== "task") {
            continue;
        }
        const successor = taskDateRange(row.data);
        if (!successor) {
            continue;
        }
        for (const fromId of taskDependencyIds(row.data)) {
            const predecessorData = byId.get(fromId);
            if (!predecessorData || predecessorData.kind !== "task") {
                continue;
            }
            const predecessor = taskDateRange(predecessorData);
            if (predecessor && successor.start < predecessor.end) {
                conflicts.push({fromId, toId: row.id});
            }
        }
    }
    return conflicts;
};

/** 前置任务结束日是否晚于后续任务开始日（排期冲突检查）。 */
export const isDependencyConflict = (predecessor: TaskDateRange, successor: TaskDateRange): boolean =>
    successor.start < predecessor.end;

export interface DependencyBadgeSummary {
    total: number;
    blocked: number;
    titles: string[];
    blockedTitles: string[];
}

/** 为每个任务生成列表 / 卡片所需的依赖摘要（只返回有前置任务的任务）。 */
export const buildDependencyBadgeMap = (
    rows: readonly DependencyRow[],
): Record<string, DependencyBadgeSummary> => {
    const byId = new Map(rows.map((row) => [row.id, row.data]));
    const result: Record<string, DependencyBadgeSummary> = {};
    for (const row of rows) {
        if (row.data.kind !== "task") {
            continue;
        }
        const ids = taskDependencyIds(row.data);
        if (ids.length === 0) {
            continue;
        }
        const blocked = blockingDependencies(row, rows);
        const titleOf = (id: string): string => {
            const data = byId.get(id);
            return data ? (data.title || id) : id;
        };
        result[row.id] = {
            total: ids.length,
            blocked: blocked.length,
            titles: ids.map(titleOf),
            blockedTitles: blocked.map(titleOf),
        };
    }
    return result;
};

export interface DependencyReferenceUpdate {
    id: string;
    dependsOn: string[];
}

/** 删除任务后，清理其他任务中仍然指向被删除任务的 dependsOn 引用。 */
export const removeDependencyReferences = (
    rows: readonly DependencyRow[],
    removedIds: ReadonlySet<string>,
): DependencyReferenceUpdate[] => {
    if (removedIds.size === 0) {
        return [];
    }
    const updates: DependencyReferenceUpdate[] = [];
    for (const row of rows) {
        if (row.data.kind !== "task" || removedIds.has(row.id)) {
            continue;
        }
        const current = taskDependencyIds(row.data);
        const next = current.filter((id) => !removedIds.has(id));
        if (next.length !== current.length) {
            updates.push({id: row.id, dependsOn: next});
        }
    }
    return updates;
};

export interface TaskRescheduleUpdate {
    id: string;
    start?: ISODate;
    due?: ISODate;
}

/**
 * 一键顺延冲突任务：按前置先后顺序，把开始早于前置结束日的后续任务整体后移。
 * 同时顺延开始 / 截止日期以保持原工期；只写回任务原本就有的日期字段。
 */
export const resolveDependencyConflicts = (
    rows: readonly DependencyRow[],
): TaskRescheduleUpdate[] => {
    const byId = new Map(rows.map((row) => [row.id, row.data]));
    const rangeCache = new Map<string, TaskDateRange | null>();
    const state = new Map<string, "visiting" | "done">();
    const updates = new Map<string, TaskRescheduleUpdate>();

    const visit = (id: string): void => {
        if (state.get(id) === "done" || state.get(id) === "visiting") {
            return;
        }
        const data = byId.get(id);
        if (!data || data.kind !== "task") {
            state.set(id, "done");
            return;
        }
        state.set(id, "visiting");
        for (const dependencyId of taskDependencyIds(data)) {
            if (byId.has(dependencyId)) {
                visit(dependencyId);
            }
        }
        let range = taskDateRange(data);
        if (range) {
            let requiredStart = range.start;
            for (const dependencyId of taskDependencyIds(data)) {
                const dependency = byId.get(dependencyId);
                if (!dependency || dependency.kind !== "task") {
                    continue;
                }
                const dependencyRange = rangeCache.get(dependencyId) ?? taskDateRange(dependency);
                if (dependencyRange && dependencyRange.end > requiredStart) {
                    requiredStart = dependencyRange.end;
                }
            }
            if (requiredStart > range.start) {
                const delta = diffDays(requiredStart, range.start);
                const nextStart = addDays(range.start, delta);
                const nextEnd = addDays(range.end, delta);
                const update: TaskRescheduleUpdate = {id};
                if (isValidISO(data.start)) {
                    update.start = nextStart;
                }
                if (isValidISO(data.due)) {
                    update.due = nextEnd;
                }
                if (update.start !== undefined || update.due !== undefined) {
                    updates.set(id, update);
                }
                range = {start: nextStart, end: nextEnd};
            }
        }
        rangeCache.set(id, range);
        state.set(id, "done");
    };

    for (const row of rows) {
        if (row.data.kind === "task") {
            visit(row.id);
        }
    }
    return Array.from(updates.values());
};
