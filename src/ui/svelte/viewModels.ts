import {taskStatus} from "../../core/actions";
import type {ISODate} from "../../core/date";
import type {ThTaskStatus} from "../../core/model";
import type {ThProject} from "../../core/projects";
import {taskQuadrant, type QuadrantKey, type TaskProjectGroup} from "../../core/taskViews";
import {fmt, statusText, type TFunc} from "../labels";
import type {RowLike} from "./rowModels";

export interface ProjectGroupView {
    key: string;
    project?: ThProject;
    rows: RowLike[];
    name: string;
    pillText: string;
    countText: string;
    parentTitle: string;
}

export interface KanbanColumnView {
    status: ThTaskStatus;
    label: string;
    colClass: string;
    emptyText: string;
    empty: boolean;
    rows: RowLike[];
    groups: ProjectGroupView[] | null;
}

export interface MatrixCellView {
    key: QuadrantKey;
    label: string;
    hint: string;
    cellClass: string;
    countText: string;
    empty: boolean;
    rows: RowLike[];
    groups: ProjectGroupView[] | null;
}

export function buildProjectGroupView(group: TaskProjectGroup<RowLike>, t: TFunc): ProjectGroupView {
    return {
        key: group.key,
        project: group.project,
        rows: group.rows,
        name: group.project ? group.project.title : t("taskGroupUngrouped", "未归入项目"),
        pillText: `↳ ${t("projectParentBadge", "父任务")}`,
        countText: fmt(t("taskGroupCount", "{n} 项"), {n: group.rows.length}),
        parentTitle: group.project
            ? fmt(t("projectParentBadgeTitle", "来自项目：{title}（点击查看父项目）"), {title: group.project.title})
            : "",
    };
}

const KANBAN_DEFS: {status: ThTaskStatus; emptyText: string}[] = [
    {status: "todo", emptyText: "暂无待办任务"},
    {status: "doing", emptyText: "暂无进行中的任务"},
    {status: "done", emptyText: "拖到这里标记完成"},
    {status: "cancelled", emptyText: "拖到这里取消任务"},
];

export function buildKanbanColumns(
    rows: RowLike[],
    groupRows: (rows: RowLike[]) => TaskProjectGroup<RowLike>[] | null,
    t: TFunc,
): KanbanColumnView[] {
    return KANBAN_DEFS.map((def) => {
        const items = rows.filter((row) => {
            const status = taskStatus(row.data);
            return row.data.repeat ? def.status === "todo" : status === def.status;
        });
        const groups = groupRows(items);
        return {
            status: def.status,
            label: statusText(def.status, t),
            colClass: `thb-kb__col thb-kb__col--${def.status}${items.length === 0 ? " is-empty" : ""}`,
            emptyText: t(dynamicEmptyKey(def.status), def.emptyText),
            empty: items.length === 0,
            rows: items,
            groups: groups ? groups.map((group) => buildProjectGroupView(group, t)) : null,
        };
    });
}

const dynamicEmptyKey = (status: ThTaskStatus): string => {
    switch (status) {
        case "todo":
            return "kanbanEmptyTodo";
        case "doing":
            return "kanbanEmptyDoing";
        case "done":
            return "kanbanEmptyDone";
        default:
            return "kanbanEmptyCancelled";
    }
};

const MATRIX_DEFS: {key: QuadrantKey; label: string; hint: string}[] = [
    {key: "q1", label: "重要且紧急", hint: "立即处理"},
    {key: "q2", label: "重要不紧急", hint: "计划推进"},
    {key: "q3", label: "紧急不重要", hint: "尽快处理或委派"},
    {key: "q4", label: "不重要不紧急", hint: "有空再做"},
];

export function buildMatrixCells(
    rows: RowLike[],
    today: ISODate,
    groupRows: (rows: RowLike[]) => TaskProjectGroup<RowLike>[] | null,
    t: TFunc,
): MatrixCellView[] {
    const groups: Record<QuadrantKey, RowLike[]> = {q1: [], q2: [], q3: [], q4: []};
    for (const row of rows) {
        groups[taskQuadrant(row.data, today)].push(row);
    }
    const labels: Record<QuadrantKey, [string, string]> = {
        q1: ["quadrantQ1", "重要且紧急"],
        q2: ["quadrantQ2", "重要不紧急"],
        q3: ["quadrantQ3", "紧急不重要"],
        q4: ["quadrantQ4", "不重要不紧急"],
    };
    const hints: Record<QuadrantKey, [string, string]> = {
        q1: ["quadrantQ1Hint", "立即处理"],
        q2: ["quadrantQ2Hint", "计划推进"],
        q3: ["quadrantQ3Hint", "尽快处理或委派"],
        q4: ["quadrantQ4Hint", "有空再做"],
    };
    return MATRIX_DEFS.map((def) => {
        const items = groups[def.key];
        const grouped = groupRows(items);
        const [labelKey, labelFallback] = labels[def.key];
        const [hintKey, hintFallback] = hints[def.key];
        return {
            key: def.key,
            label: t(labelKey, labelFallback),
            hint: t(hintKey, hintFallback),
            cellClass: `thb-mx__cell thb-mx__cell--${def.key}`,
            countText: String(items.length),
            empty: items.length === 0,
            rows: items,
            groups: grouped ? grouped.map((group) => buildProjectGroupView(group, t)) : null,
        };
    });
}
