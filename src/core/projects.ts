import {isTaskCancelled, isTaskPending} from "./actions";
import {isValidISO, todayISO, type ISODate} from "./date";
import type {ThData} from "./model";

/** 项目颜色：与样式里的 .is-color-* 一一对应。 */
export const PROJECT_COLORS = ["indigo", "violet", "sky", "teal", "amber", "rose", "slate"] as const;
export type ProjectColor = (typeof PROJECT_COLORS)[number];

export type ProjectStatus = "active" | "paused" | "done";

export interface ProjectMilestone {
    id: string;
    title: string;
    done: boolean;
    due?: ISODate;
}

export interface ThProject {
    id: string;
    title: string;
    description?: string;
    color: ProjectColor;
    status: ProjectStatus;
    due?: ISODate;
    createdAt: ISODate;
    milestones: ProjectMilestone[];
}

export interface ProjectInput {
    title: string;
    description?: string;
    color?: ProjectColor | string;
    status?: ProjectStatus | string;
    due?: string | null;
    milestones?: unknown;
}

export const PROJECT_STATUSES: ProjectStatus[] = ["active", "paused", "done"];

export const normalizeProjectColor = (input: unknown): ProjectColor =>
    PROJECT_COLORS.includes(input as ProjectColor) ? input as ProjectColor : "indigo";

export const normalizeProjectStatus = (input: unknown): ProjectStatus =>
    PROJECT_STATUSES.includes(input as ProjectStatus) ? input as ProjectStatus : "active";

const makeMilestoneId = (): string =>
    `ms_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export const makeProjectId = (): string =>
    `prj_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export const normalizeMilestones = (input: unknown): ProjectMilestone[] => {
    if (!Array.isArray(input)) {
        return [];
    }
    const result: ProjectMilestone[] = [];
    const seen = new Set<string>();
    for (const item of input) {
        if (!item || typeof item !== "object") {
            continue;
        }
        const raw = item as Record<string, unknown>;
        const title = typeof raw.title === "string" ? raw.title.trim().slice(0, 80) : "";
        if (!title) {
            continue;
        }
        let id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim().slice(0, 60) : makeMilestoneId();
        if (seen.has(id)) {
            id = makeMilestoneId();
        }
        seen.add(id);
        const milestone: ProjectMilestone = {
            id,
            title,
            done: raw.done === true,
        };
        if (isValidISO(raw.due)) {
            milestone.due = raw.due;
        }
        result.push(milestone);
        if (result.length >= 40) {
            break;
        }
    }
    return result;
};

export const normalizeProject = (input: unknown, fallbackCreated: ISODate = todayISO()): ThProject | null => {
    if (!input || typeof input !== "object") {
        return null;
    }
    const raw = input as Record<string, unknown>;
    const title = typeof raw.title === "string" ? raw.title.trim().slice(0, 80) : "";
    if (!title) {
        return null;
    }
    const id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim().slice(0, 80) : makeProjectId();
    const created = isValidISO(raw.createdAt) ? raw.createdAt : fallbackCreated;
    const project: ThProject = {
        id,
        title,
        color: normalizeProjectColor(raw.color),
        status: normalizeProjectStatus(raw.status),
        createdAt: created,
        milestones: normalizeMilestones(raw.milestones),
    };
    const description = typeof raw.description === "string" ? raw.description.trim().slice(0, 500) : "";
    if (description) {
        project.description = description;
    }
    if (isValidISO(raw.due)) {
        project.due = raw.due;
    }
    return project;
};

export const normalizeProjects = (input: unknown, today: ISODate = todayISO()): ThProject[] => {
    if (!Array.isArray(input)) {
        return [];
    }
    const result: ThProject[] = [];
    const seen = new Set<string>();
    for (const item of input) {
        const project = normalizeProject(item, today);
        if (!project || seen.has(project.id)) {
            continue;
        }
        seen.add(project.id);
        result.push(project);
        if (result.length >= 60) {
            break;
        }
    }
    return result;
};

export const createProject = (
    input: ProjectInput,
    today: ISODate = todayISO(),
    id: string = makeProjectId(),
): ThProject => {
    const project: ThProject = {
        id,
        title: input.title.trim().slice(0, 80),
        color: normalizeProjectColor(input.color),
        status: normalizeProjectStatus(input.status),
        createdAt: today,
        milestones: normalizeMilestones(input.milestones),
    };
    const description = typeof input.description === "string" ? input.description.trim().slice(0, 500) : "";
    if (description) {
        project.description = description;
    }
    if (input.due && isValidISO(input.due)) {
        project.due = input.due;
    }
    return project;
};

export const milestoneProgress = (project: ThProject): {done: number; total: number} => {
    const total = project.milestones.length;
    const done = project.milestones.filter((item) => item.done).length;
    return {done, total};
};

/**
 * 项目是任务的父任务：根据任务的 projectId 找到关联项目。
 * 习惯、未归入项目的任务或已删除项目返回 undefined，不改动任务本身的数据。
 */
export const taskProject = (
    data: Pick<ThData, "kind" | "projectId"> | null | undefined,
    projects: readonly ThProject[],
): ThProject | undefined => {
    if (!data || data.kind !== "task" || !data.projectId) {
        return undefined;
    }
    return projects.find((project) => project.id === data.projectId);
};

export interface ProjectStats {
    total: number;
    done: number;
    open: number;
    cancelled: number;
    overdue: number;
    /** 不含已取消任务的完成率 0..100 */
    percent: number;
    estimateMinutes: number;
    openEstimateMinutes: number;
    focusMinutes: number;
    pomodoros: number;
}

export const projectStats = (
    projectId: string,
    rows: {id: string; data: ThData}[],
    today: ISODate = todayISO(),
): ProjectStats => {
    let total = 0;
    let done = 0;
    let open = 0;
    let cancelled = 0;
    let overdue = 0;
    let estimateMinutes = 0;
    let openEstimateMinutes = 0;
    let focusMinutes = 0;
    let pomodoros = 0;
    for (const row of rows) {
        const data = row.data;
        if (data.kind !== "task" || data.projectId !== projectId) {
            continue;
        }
        total += 1;
        estimateMinutes += data.estimate ?? 0;
        focusMinutes += data.focusMinutes ?? 0;
        pomodoros += data.pomodoros ?? 0;
        if (isTaskCancelled(data)) {
            cancelled += 1;
            continue;
        }
        if (isTaskPending(data, today)) {
            open += 1;
            openEstimateMinutes += data.estimate ?? 0;
            if (data.due && data.due < today) {
                overdue += 1;
            }
        } else {
            done += 1;
        }
    }
    const effective = total - cancelled;
    const percent = effective > 0 ? Math.round((done / effective) * 100) : 0;
    return {total, done, open, cancelled, overdue, percent, estimateMinutes, openEstimateMinutes, focusMinutes, pomodoros};
};
