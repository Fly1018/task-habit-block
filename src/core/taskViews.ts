import {addDays, isValidISO, weekdayISO, type ISODate} from "./date";
import type {ThData} from "./model";
import {taskProject, type ThProject} from "./projects";

/** 任务列表的展示方式（v0.24 在六视图基础上增加按天周视图）；所有视图共用同一份任务数据。 */
export type TaskViewMode = "list" | "kanban" | "matrix" | "calendar" | "timeline" | "gantt" | "table" | "week";

export const TASK_VIEW_MODES: readonly TaskViewMode[] = ["list", "kanban", "matrix", "calendar", "timeline", "gantt", "table", "week"];

export const isTaskViewMode = (value: unknown): value is TaskViewMode =>
    typeof value === "string" && (TASK_VIEW_MODES as readonly string[]).includes(value);

/** 规整用户启用的视图：过滤非法值、去重、按标准顺序排列；为空时回退到全部视图。 */
export const normalizeEnabledTaskViews = (input: unknown): TaskViewMode[] => {
    if (!Array.isArray(input)) {
        return [...TASK_VIEW_MODES];
    }
    const picked = new Set(input.filter(isTaskViewMode));
    const result = TASK_VIEW_MODES.filter((mode) => picked.has(mode));
    return result.length > 0 ? result : [...TASK_VIEW_MODES];
};

/** 当前视图被关闭时回退到第一个仍启用的视图。 */
export const resolveTaskView = (view: unknown, enabled: unknown): TaskViewMode => {
    const list = normalizeEnabledTaskViews(enabled);
    return isTaskViewMode(view) && list.includes(view) ? view : list[0];
};

/** 开关一个视图；始终至少保留一个启用视图（最后一个开启项不可关闭）。 */
export const toggleEnabledTaskView = (enabled: unknown, mode: TaskViewMode, on: boolean): TaskViewMode[] => {
    const current = normalizeEnabledTaskViews(enabled);
    if (on) {
        return normalizeEnabledTaskViews([...current, mode]);
    }
    if (!current.includes(mode) || current.length <= 1) {
        return current;
    }
    return current.filter((item) => item !== mode);
};

/** 任务卡片显示密度；只影响展示，不改变任何任务数据。 */
export type TaskDensity = "compact" | "standard" | "comfortable";

export const TASK_DENSITIES: readonly TaskDensity[] = ["compact", "standard", "comfortable"];

export const DEFAULT_TASK_DENSITY: TaskDensity = "standard";

export const isTaskDensity = (value: unknown): value is TaskDensity =>
    typeof value === "string" && (TASK_DENSITIES as readonly string[]).includes(value);

export const normalizeTaskDensity = (input: unknown): TaskDensity =>
    isTaskDensity(input) ? input : DEFAULT_TASK_DENSITY;

export type QuadrantKey = "q1" | "q2" | "q3" | "q4";

export const QUADRANT_KEYS: readonly QuadrantKey[] = ["q1", "q2", "q3", "q4"];

/** 重要：优先级为高/中（≥2）。 */
export const isTaskImportant = (priority: number | undefined): boolean => (priority ?? 0) >= 2;

/** 紧急：有截止日期且不晚于今天 + 2 天（含已逾期）。 */
export const isTaskUrgent = (due: string | undefined, today: ISODate): boolean =>
    Boolean(due && due <= addDays(today, 2));

/**
 * 四象限归类：
 * q1 重要且紧急 / q2 重要不紧急 / q3 紧急不重要 / q4 不重要不紧急。
 */
export const taskQuadrant = (data: Pick<ThData, "priority" | "due">, today: ISODate): QuadrantKey => {
    const important = isTaskImportant(data.priority);
    const urgent = isTaskUrgent(data.due, today);
    if (important && urgent) {
        return "q1";
    }
    if (important) {
        return "q2";
    }
    if (urgent) {
        return "q3";
    }
    return "q4";
};

/** YYYY-MM-DD -> YYYY-MM。 */
export const monthKeyOf = (iso: ISODate): string => iso.slice(0, 7);

/** 在 YYYY-MM 上平移 delta 个月。 */
export const shiftMonthKey = (key: string, delta: number): string => {
    const valid = /^\d{4}-\d{2}$/.test(key);
    const source = valid ? key : "2026-01";
    const year = Number(source.slice(0, 4));
    const month = Number(source.slice(5, 7));
    const total = year * 12 + (month - 1) + delta;
    const nextYear = Math.floor(total / 12);
    const nextMonth = ((total % 12) + 12) % 12 + 1;
    return `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}`;
};

/** 月历 42 格（周一开头，含前后补位日期）。 */
export const monthGridDays = (monthKey: string): ISODate[] => {
    const first = `${/^\d{4}-\d{2}$/.test(monthKey) ? monthKey : "2026-01"}-01`;
    if (!isValidISO(first)) {
        return [];
    }
    const offset = weekdayISO(first) - 1;
    const start = addDays(first, -offset);
    return Array.from({length: 42}, (_, index) => addDays(start, index));
};

export type TimelineBucket = "overdue" | "today" | "next7" | "later" | "finished" | "noDue";

export const TIMELINE_BUCKETS: readonly TimelineBucket[] = ["overdue", "today", "next7", "later", "finished", "noDue"];

/**
 * 时间线分组：已逾期 / 今天 / 未来 7 天 / 更晚 / 已结束 / 无日期。
 * pending 表示任务仍处于未完成、未取消状态。
 */
export const timelineBucketFor = (
    due: string | undefined,
    today: ISODate,
    pending: boolean,
): TimelineBucket => {
    if (!due) {
        return "noDue";
    }
    if (!pending) {
        return "finished";
    }
    if (due < today) {
        return "overdue";
    }
    if (due === today) {
        return "today";
    }
    if (due <= addDays(today, 7)) {
        return "next7";
    }
    return "later";
};

/* ------------------------------------------------------------------ */
/* v0.19 按项目分类与按条件排序：只调整展示顺序，不改动任务数据          */
/* ------------------------------------------------------------------ */

/** none：不分组；project：按项目分类；day：按天（周视图，v0.24）。 */
export type TaskGroupMode = "none" | "project" | "day";
export type TaskSortKey = "smart" | "due" | "priority" | "status" | "project" | "estimate" | "created" | "title";
/** 可参与多选排序链的条件键（"smart" 表示清空条件、使用默认智能排序）。 */
export type TaskSortCriterionKey = Exclude<TaskSortKey, "smart">;
export type TaskSortDir = "asc" | "desc";

export interface TaskSortCriterion {
    key: TaskSortCriterionKey;
    dir: TaskSortDir;
}

export const TASK_GROUP_MODES: readonly TaskGroupMode[] = ["none", "project", "day"];
export const TASK_SORT_KEYS: readonly TaskSortKey[] = ["smart", "due", "priority", "status", "project", "estimate", "created", "title"];
export const TASK_SORT_CRITERION_KEYS: readonly TaskSortCriterionKey[] = ["due", "priority", "status", "project", "estimate", "created", "title"];
export const TASK_SORT_DIRS: readonly TaskSortDir[] = ["asc", "desc"];
export const DEFAULT_TASK_GROUP_MODE: TaskGroupMode = "project";
export const DEFAULT_TASK_SORT_KEY: TaskSortKey = "smart";
export const DEFAULT_TASK_SORT_DIR: TaskSortDir = "asc";
/** 未归入任何项目（或项目已删除）的任务分组键。 */
export const UNGROUPED_TASK_KEY = "__ungrouped__";

export const isTaskGroupMode = (value: unknown): value is TaskGroupMode =>
    typeof value === "string" && (TASK_GROUP_MODES as readonly string[]).includes(value);

export const isTaskSortKey = (value: unknown): value is TaskSortKey =>
    typeof value === "string" && (TASK_SORT_KEYS as readonly string[]).includes(value);

export const isTaskSortCriterionKey = (value: unknown): value is TaskSortCriterionKey =>
    typeof value === "string" && (TASK_SORT_CRITERION_KEYS as readonly string[]).includes(value);

export const isTaskSortDir = (value: unknown): value is TaskSortDir =>
    typeof value === "string" && (TASK_SORT_DIRS as readonly string[]).includes(value);

export const normalizeTaskGroupMode = (value: unknown): TaskGroupMode =>
    isTaskGroupMode(value) ? value : DEFAULT_TASK_GROUP_MODE;

export const normalizeTaskSortKey = (value: unknown): TaskSortKey =>
    isTaskSortKey(value) ? value : DEFAULT_TASK_SORT_KEY;

export const normalizeTaskSortDir = (value: unknown): TaskSortDir =>
    isTaskSortDir(value) ? value : DEFAULT_TASK_SORT_DIR;

/** 切换排序条件时，给每个条件一个符合直觉的默认方向。 */
export const defaultSortDir = (key: TaskSortKey): TaskSortDir =>
    key === "priority" || key === "created" ? "desc" : "asc";

/**
 * 归一化多选排序链：只保留 7 个可排序条件，按首次出现顺序去重、丢弃非法项；
 * 每项方向非法时回退到该条件的默认方向。空数组表示默认智能排序。
 */
export const normalizeTaskSorts = (input: unknown): TaskSortCriterion[] => {
    if (!Array.isArray(input)) {
        return [];
    }
    const result: TaskSortCriterion[] = [];
    const seen = new Set<TaskSortCriterionKey>();
    for (const item of input) {
        if (!item || typeof item !== "object") {
            continue;
        }
        const raw = item as Record<string, unknown>;
        if (!isTaskSortCriterionKey(raw.key) || seen.has(raw.key)) {
            continue;
        }
        seen.add(raw.key);
        result.push({
            key: raw.key,
            dir: isTaskSortDir(raw.dir) ? raw.dir : defaultSortDir(raw.key),
        });
        if (result.length >= TASK_SORT_CRITERION_KEYS.length) {
            break;
        }
    }
    return result;
};

/** 多选菜单点击一个条件：已选则移除，未选则追加到排序链末尾（使用默认方向）。 */
export const toggleTaskSortCriterion = (
    criteria: readonly TaskSortCriterion[],
    key: TaskSortCriterionKey,
): TaskSortCriterion[] => {
    const current = normalizeTaskSorts(criteria);
    if (current.some((criterion) => criterion.key === key)) {
        return current.filter((criterion) => criterion.key !== key);
    }
    return [...current, {key, dir: defaultSortDir(key)}];
};

/** 切换排序链中某个条件的方向。 */
export const toggleTaskSortCriterionDir = (
    criteria: readonly TaskSortCriterion[],
    key: TaskSortCriterionKey,
): TaskSortCriterion[] => normalizeTaskSorts(criteria).map((criterion) => (
    criterion.key === key
        ? {...criterion, dir: criterion.dir === "asc" ? "desc" : "asc"}
        : criterion
));

/** 在排序链中上移 / 下移一个条件（delta 为 -1 或 1），越界时保持原顺序。 */
export const moveTaskSortCriterion = (
    criteria: readonly TaskSortCriterion[],
    key: TaskSortCriterionKey,
    delta: number,
): TaskSortCriterion[] => {
    const current = normalizeTaskSorts(criteria);
    const index = current.findIndex((criterion) => criterion.key === key);
    const target = index + (delta < 0 ? -1 : 1);
    if (index < 0 || target < 0 || target >= current.length) {
        return current;
    }
    const next = [...current];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    return next;
};

/** 排序/分组只需要任务数据中的展示字段，不依赖 UI 行结构。 */
export type TaskSortData = Pick<
    ThData,
    "kind" | "title" | "due" | "priority" | "status" | "done" | "repeat" | "history" | "estimate" | "created" | "projectId"
>;

export interface TaskSortRow {
    id: string;
    data: TaskSortData;
}

export interface TaskViewPrefs {
    group: TaskGroupMode;
    sorts: TaskSortCriterion[];
}

const compareText = (a: string, b: string): number => a.localeCompare(b, "zh-Hans-CN");

const sortStatus = (data: TaskSortData): "todo" | "doing" | "done" | "cancelled" => {
    if (data.repeat) {
        return "todo";
    }
    return data.status ?? (data.done ? "done" : "todo");
};

const statusRank = (data: TaskSortData): number => {
    const status = sortStatus(data);
    return status === "todo" ? 0 : status === "doing" ? 1 : status === "done" ? 2 : 3;
};

const isPendingForSort = (data: TaskSortData, today: ISODate): boolean => {
    if (data.kind !== "task") {
        return false;
    }
    if (data.repeat) {
        return !(data.history ?? []).includes(today);
    }
    const status = sortStatus(data);
    return status === "todo" || status === "doing";
};

const smartCompare = (a: TaskSortRow, b: TaskSortRow, today: ISODate): number => {
    const pendingA = isPendingForSort(a.data, today) ? 0 : 1;
    const pendingB = isPendingForSort(b.data, today) ? 0 : 1;
    if (pendingA !== pendingB) {
        return pendingA - pendingB;
    }
    const overdueA = pendingA === 0 && a.data.due && a.data.due < today ? 0 : 1;
    const overdueB = pendingB === 0 && b.data.due && b.data.due < today ? 0 : 1;
    if (overdueA !== overdueB) {
        return overdueA - overdueB;
    }
    const dueCompare = (a.data.due || "9999-12-31").localeCompare(b.data.due || "9999-12-31");
    if (dueCompare !== 0) {
        return dueCompare;
    }
    const priorityCompare = (b.data.priority ?? 0) - (a.data.priority ?? 0);
    if (priorityCompare !== 0) {
        return priorityCompare;
    }
    return compareText(a.data.title, b.data.title);
};

const compareByCriterion = (
    a: TaskSortRow,
    b: TaskSortRow,
    criterion: TaskSortCriterion,
    projects: readonly ThProject[],
): number => {
    const sign = criterion.dir === "asc" ? 1 : -1;
    switch (criterion.key) {
        case "due": {
            if (!a.data.due || !b.data.due) {
                return !a.data.due && !b.data.due ? 0 : (!a.data.due ? 1 : -1);
            }
            return a.data.due.localeCompare(b.data.due) * sign;
        }
        case "priority":
            return ((a.data.priority ?? 0) - (b.data.priority ?? 0)) * sign;
        case "status":
            return (statusRank(a.data) - statusRank(b.data)) * sign;
        case "estimate": {
            const missingA = !(a.data.estimate && a.data.estimate > 0);
            const missingB = !(b.data.estimate && b.data.estimate > 0);
            if (missingA || missingB) {
                return missingA && missingB ? 0 : (missingA ? 1 : -1);
            }
            return ((a.data.estimate ?? 0) - (b.data.estimate ?? 0)) * sign;
        }
        case "created": {
            if (!a.data.created || !b.data.created) {
                return !a.data.created && !b.data.created ? 0 : (!a.data.created ? 1 : -1);
            }
            return a.data.created.localeCompare(b.data.created) * sign;
        }
        case "project": {
            const projectA = taskProject(a.data, projects);
            const projectB = taskProject(b.data, projects);
            if (!projectA || !projectB) {
                return !projectA && !projectB ? 0 : (!projectA ? 1 : -1);
            }
            return compareText(projectA.title, projectB.title) * sign;
        }
        case "title":
            return compareText(a.data.title, b.data.title) * sign;
        default:
            return 0;
    }
};

/**
 * 按有序条件链排序任务（返回新数组）：先比较第 1 个条件，相同再比较第 2 个，以此类推；
 * 全部条件相同后用智能排序作为稳定兜底。条件链为空时直接使用默认智能排序。
 * 缺失的截止日期 / 预计耗时 / 创建日期 / 项目始终排最后；两项都缺失时交给下一个条件决定。
 */
export const sortTaskRows = <T extends TaskSortRow>(
    rows: readonly T[],
    criteria: readonly TaskSortCriterion[],
    projects: readonly ThProject[],
    today: ISODate,
): T[] => {
    const copy = [...rows];
    const chain = normalizeTaskSorts(criteria);
    if (chain.length === 0) {
        return copy.sort((a, b) => smartCompare(a, b, today));
    }
    return copy.sort((a, b) => {
        for (const criterion of chain) {
            const compared = compareByCriterion(a, b, criterion, projects);
            if (compared !== 0) {
                return compared;
            }
        }
        return smartCompare(a, b, today);
    });
};

export interface TaskProjectGroup<T extends TaskSortRow = TaskSortRow> {
    key: string;
    /** 未归入项目的分组没有 project。 */
    project?: ThProject;
    rows: T[];
}

/**
 * 按项目把已排序的任务分成组：项目顺序默认跟随设置中的项目顺序，
 * 排序链中包含「项目」条件时按项目名与该条件的方向排列；未归入项目的一组始终排最后。
 */
export const groupTaskRowsByProject = <T extends TaskSortRow>(
    rows: readonly T[],
    projects: readonly ThProject[],
    criteria: readonly TaskSortCriterion[] = [],
): TaskProjectGroup<T>[] => {
    const buckets = new Map<string, T[]>();
    for (const row of rows) {
        const project = taskProject(row.data, projects);
        const key = project ? project.id : UNGROUPED_TASK_KEY;
        const bucket = buckets.get(key);
        if (bucket) {
            bucket.push(row);
        } else {
            buckets.set(key, [row]);
        }
    }
    const result: TaskProjectGroup<T>[] = [];
    for (const project of projects) {
        const bucket = buckets.get(project.id);
        if (bucket && bucket.length > 0) {
            result.push({key: project.id, project, rows: bucket});
        }
    }
    const projectCriterion = normalizeTaskSorts(criteria).find((criterion) => criterion.key === "project");
    if (projectCriterion) {
        const sign = projectCriterion.dir === "asc" ? 1 : -1;
        result.sort((a, b) => compareText(a.project!.title, b.project!.title) * sign);
    }
    const ungrouped = buckets.get(UNGROUPED_TASK_KEY);
    if (ungrouped && ungrouped.length > 0) {
        result.push({key: UNGROUPED_TASK_KEY, rows: ungrouped});
    }
    return result;
};