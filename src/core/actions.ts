import {addDays, addMonthsISO, isValidISO, maxISO, todayISO, type ISODate} from "./date";
import {nextOccurrence, isScheduledOn} from "./recurrence";
import {anchorOf} from "./stats";
import {
    LOG_LIMIT,
    activePause,
    defaultQuantityStep,
    isCountBasedRule,
    isPausedOn,
    normalizeData,
    normalizeDependencyIds,
    normalizeEstimate,
    normalizeQuantity,
    normalizeRemindTime,
    normalizeTags,
    type ThData,
    type ThKind,
    type ThLogEntry,
    type ThPause,
    type ThPriority,
    type ThQuantity,
    type ThRepeat,
    type ThSubtask,
    type ThTaskStatus,
} from "./model";

export const isRepeating = (data: ThData): boolean =>
    data.kind === "habit" || (data.kind === "task" && Boolean(data.repeat));

/** 不重复任务的状态（旧数据没有 status 时按 done 推导）。 */
export const taskStatus = (data: ThData): ThTaskStatus =>
    data.repeat ? "todo" : (data.status ?? (data.done ? "done" : "todo"));

/** 勾选框显示状态：习惯/重复任务 = 今天是否已完成；一次性任务 = 已完成。 */
export const isChecked = (data: ThData, today: ISODate): boolean => {
    if (isRepeating(data)) {
        return (data.history ?? []).includes(today);
    }
    return taskStatus(data) === "done";
};

export const isHabitPaused = (data: ThData, today: ISODate): boolean =>
    data.kind === "habit" && isPausedOn(data.pauses, today);

export const isSkippedOn = (data: ThData, date: ISODate): boolean =>
    (data.skips ?? []).includes(date);

/** 任务是否待执行：不重复任务为待办/进行中；重复任务为今天这一期还没完成。 */
export const isTaskPending = (data: ThData, today: ISODate): boolean => {
    if (data.kind !== "task") {
        return false;
    }
    if (data.repeat) {
        return !isChecked(data, today);
    }
    const status = taskStatus(data);
    return status === "todo" || status === "doing";
};

/** 任务今天是否已完成（不重复任务看状态；重复任务看今天是否已完成）。 */
export const isTaskFinished = (data: ThData, today: ISODate): boolean => {
    if (data.kind !== "task") {
        return false;
    }
    if (data.repeat) {
        return isChecked(data, today);
    }
    return taskStatus(data) === "done";
};

export const isTaskCancelled = (data: ThData): boolean =>
    data.kind === "task" && !data.repeat && taskStatus(data) === "cancelled";

export const isTaskOverdue = (data: ThData, today: ISODate): boolean =>
    isTaskPending(data, today) && Boolean(data.due) && (data.due as string) < today;

const appendEntries = (existing: ThLogEntry[] | undefined, entries: ThLogEntry[]): ThLogEntry[] => {
    const list = [...(existing ?? []), ...entries];
    return list.length > LOG_LIMIT ? list.slice(list.length - LOG_LIMIT) : list;
};

export const appendLog = (data: ThData, entry: ThLogEntry): ThLogEntry[] =>
    appendEntries(data.log, [entry]);

/**
 * 勾选/取消勾选。
 * - 一次性任务：在「已完成」与「待办」之间切换（进行中/已取消点勾也会完成），完成时记 doneAt。
 * - 习惯：把今天加入或移出 history；暂停中不可打卡。
 * - 重复任务：完成 → 今天记入 history、doneAt=今天，due 推进到下一次（prevDue 记录原标题日期供撤销）；
 *   取消 → 移除今天的 history，due 还原为 prevDue。
 * 每次操作都会写一条操作日志。
 */
export const toggleCheck = (data: ThData, today: ISODate = todayISO()): ThData => {
    if (data.kind === "task" && !data.repeat) {
        const current = taskStatus(data);
        const next: ThData = {...data};
        if (current === "done") {
            next.status = "todo";
            next.done = false;
            delete next.doneAt;
            next.log = appendLog(data, {d: today, op: "uncomplete", from: "done"});
        } else {
            next.status = "done";
            next.done = true;
            next.doneAt = today;
            next.log = appendLog(data, {d: today, op: "complete", from: current});
        }
        return normalizeData(next, data.kind, today);
    }
    const history = new Set(data.history ?? []);
    if (data.kind === "habit" && isHabitPaused(data, today) && !history.has(today)) {
        return data;
    }
    const next: ThData = {...data};
    if (data.kind === "habit" && data.quantity) {
        if (history.has(today)) {
            history.delete(today);
            next.history = Array.from(history);
            if (next.values) {
                const values = {...next.values};
                delete values[today];
                if (Object.keys(values).length > 0) {
                    next.values = values;
                } else {
                    delete next.values;
                }
            }
            next.log = appendLog(data, {d: today, op: "uncheckin"});
            return normalizeData(next, data.kind, today);
        }
        history.add(today);
        next.history = Array.from(history);
        next.values = {...(data.values ?? {}), [today]: data.quantity.target};
        next.log = appendLog(data, {d: today, op: "checkin", to: String(data.quantity.target)});
        return normalizeData(next, data.kind, today);
    }
    if (history.has(today)) {
        history.delete(today);
        next.history = Array.from(history);
        if (data.kind === "task") {
            delete next.doneAt;
            if (next.prevDue) {
                next.due = next.prevDue;
                delete next.prevDue;
            }
        }
        next.log = appendLog(data, {d: today, op: data.kind === "task" ? "uncomplete" : "uncheckin"});
        return normalizeData(next, data.kind, today);
    }
    history.add(today);
    next.history = Array.from(history);
    if (data.skips?.includes(today)) {
        next.skips = data.skips.filter((day) => day !== today);
    }
    if (data.kind === "task") {
        const rule = data.repeat as ThRepeat;
        const anchor = anchorOf(data, today);
        const baseDue = data.due || today;
        next.prevDue = baseDue;
        next.doneAt = today;
        next.due = nextOccurrence(rule, maxISO(baseDue, today), anchor);
        next.log = appendLog(data, {d: today, op: "complete", from: baseDue, to: next.due});
    } else {
        next.log = appendLog(data, {d: today, op: "checkin"});
    }
    return normalizeData(next, data.kind, today);
};

/** 是否拥有子任务且每一条都已完成（空子任务列表不算）。 */
export const subtasksAllDone = (data: ThData): boolean => {
    const subtasks = data.subtasks ?? [];
    return subtasks.length > 0 && subtasks.every((item) => item.done);
};

/**
 * 子任务全部完成时自动完成父任务：
 * - 一次性任务：状态切换为已完成并记录 doneAt / complete 日志；
 * - 重复任务：完成今天这一期并推进到下一次；
 * - 已取消 / 已完成 / 无子任务的父任务不会被改动。
 */
export const autoCompleteParent = (data: ThData, today: ISODate = todayISO()): ThData => {
    if (!subtasksAllDone(data) || !isTaskPending(data, today)) {
        return data;
    }
    return toggleCheck(data, today);
};

/** 数量型习惯：记录今天实际完成的数量；达到目标自动记为已打卡，低于目标自动取消已完成。 */
export const logHabitValue = (data: ThData, rawValue: number, today: ISODate = todayISO()): ThData => {
    if (data.kind !== "habit" || !data.quantity) {
        return data;
    }
    if (data.kind === "habit" && isHabitPaused(data, today) && !(data.history ?? []).includes(today)) {
        return data;
    }
    const target = data.quantity.target;
    const numeric = Number(rawValue);
    const value = Number.isFinite(numeric)
        ? Math.min(1_000_000, Math.max(0, Math.round(numeric * 100) / 100))
        : 0;
    const values = {...(data.values ?? {})};
    const oldValue = values[today] ?? 0;
    if (value === oldValue) {
        return data;
    }
    if (value > 0) {
        values[today] = value;
    } else {
        delete values[today];
    }
    const history = new Set(data.history ?? []);
    const wasDone = history.has(today);
    const isDone = value >= target;
    if (isDone) {
        history.add(today);
    } else {
        history.delete(today);
    }
    const next: ThData = {...data, history: Array.from(history)};
    if (Object.keys(values).length > 0) {
        next.values = values;
    } else {
        delete next.values;
    }
    const unit = data.quantity.unit ? ` ${data.quantity.unit}` : "";
    if (isDone && !wasDone) {
        next.log = appendLog(data, {d: today, op: "checkin", from: String(oldValue), to: `${value}${unit}`});
    } else {
        next.log = appendLog(data, {d: today, op: "progress", from: String(oldValue), to: `${value}${unit}`});
    }
    return normalizeData(next, data.kind, today);
};

/** 数量型习惯：按默认步长增减今日实际值。 */
export const bumpHabitValue = (data: ThData, direction: 1 | -1, today: ISODate = todayISO()): ThData => {
    if (data.kind !== "habit" || !data.quantity) {
        return data;
    }
    const current = data.values?.[today] ?? 0;
    const step = defaultQuantityStep(data.quantity);
    const next = Math.max(0, Math.round((current + direction * step) * 100) / 100);
    return logHabitValue(data, next, today);
};

/** 某个历史日期是否允许补卡：习惯、过去日期、不早于规则起点、不在暂停日、固定日程当天有安排。 */
export const isBackfillableHabitDate = (data: ThData, date: string, today: ISODate = todayISO()): date is ISODate => {
    if (data.kind !== "habit" || !data.repeat || !isValidISO(date) || date >= today) {
        return false;
    }
    const anchor = anchorOf(data, today);
    if (date < anchor || isPausedOn(data.pauses, date)) {
        return false;
    }
    if ((data.history ?? []).includes(date)) {
        return false;
    }
    if (!isCountBasedRule(data.repeat) && !isScheduledOn(data.repeat, date, anchor)) {
        return false;
    }
    return true;
};

/** 最近可补卡的日期，按由近到远排序；用于补卡弹窗和习惯卡片的快捷日期。 */
export const recentBackfillableHabitDates = (
    data: ThData,
    today: ISODate = todayISO(),
    limit = 14,
    lookbackDays = 60,
): ISODate[] => {
    const result: ISODate[] = [];
    if (data.kind !== "habit" || !data.repeat || limit <= 0) {
        return result;
    }
    const maxLookback = Math.max(1, lookbackDays);
    for (let offset = 1; offset <= maxLookback && result.length < limit; offset++) {
        const date = addDays(today, -offset);
        if (isBackfillableHabitDate(data, date, today)) {
            result.push(date);
        }
    }
    return result;
};

/**
 * 习惯补卡：把过去某一天记为已完成（数量型习惯按目标值补满）。
 * 固定日程只能补当天有安排的日期；按次数习惯任意非暂停日均可补。
 * 已打卡、未来日期、暂停日、早于创建日或非日程日一律原样返回。
 */
export const backfillHabit = (data: ThData, date: string, today: ISODate = todayISO()): ThData => {
    if (!isBackfillableHabitDate(data, date, today)) {
        return data;
    }
    const history = new Set(data.history ?? []);
    history.add(date);
    const next: ThData = {...data, history: Array.from(history)};
    if (data.skips?.includes(date)) {
        next.skips = data.skips.filter((day) => day !== date);
    }
    if (data.quantity) {
        next.values = {...(data.values ?? {}), [date]: data.quantity.target};
        next.log = appendLog(data, {d: today, op: "backfill", from: date, to: String(data.quantity.target)});
    } else {
        next.log = appendLog(data, {d: today, op: "backfill", from: date});
    }
    return normalizeData(next, data.kind, today);
};

/** 设置一次性任务的状态（待办 / 进行中 / 已完成 / 已取消）。 */
export const setTaskStatus = (data: ThData, status: ThTaskStatus, today: ISODate = todayISO()): ThData => {
    if (data.kind !== "task" || data.repeat) {
        return data;
    }
    const old = taskStatus(data);
    if (old === status) {
        return data;
    }
    const next: ThData = {...data, status};
    next.done = status === "done";
    if (status === "done") {
        next.doneAt = data.doneAt || today;
    } else {
        delete next.doneAt;
    }
    next.log = appendLog(data, {d: today, op: "status", from: old, to: status});
    return normalizeData(next, "task", today);
};

/**
 * 跳过本次：
 * - 重复任务：把当前到期日记入 skips，due 直接推进到下一次（不记打卡、不算逾期）。
 * - 习惯：把今天记入 skips（今天不算缺卡，也不影响连续）。
 */
export const skipCurrent = (data: ThData, today: ISODate = todayISO()): ThData => {
    if (data.kind === "habit") {
        if ((data.skips ?? []).includes(today)) {
            return data;
        }
        const next: ThData = {...data, skips: [...(data.skips ?? []), today]};
        if (data.history?.includes(today)) {
            next.history = data.history.filter((day) => day !== today);
        }
        next.log = appendLog(data, {d: today, op: "skip", from: today});
        return normalizeData(next, data.kind, today);
    }
    if (data.kind !== "task" || !data.repeat) {
        return data;
    }
    const due = data.due || today;
    if ((data.skips ?? []).includes(due)) {
        return data;
    }
    const rule = data.repeat;
    const anchor = anchorOf(data, today);
    const next: ThData = {...data};
    next.skips = [...(data.skips ?? []), due];
    next.due = nextOccurrence(rule, maxISO(due, today), anchor);
    next.log = appendLog(data, {d: today, op: "skip", from: due, to: next.due});
    return normalizeData(next, data.kind, today);
};

/** 跳过/取消跳过习惯的今天；重复任务则跳过当前这一期。 */
export const toggleSkipToday = (data: ThData, today: ISODate = todayISO()): ThData => {
    if (data.kind === "habit" && (data.skips ?? []).includes(today)) {
        const next: ThData = {...data, skips: (data.skips ?? []).filter((day) => day !== today)};
        next.log = appendLog(data, {d: today, op: "unskip", from: today});
        return normalizeData(next, data.kind, today);
    }
    return skipCurrent(data, today);
};

/** 暂停习惯：从今天起暂停，暂停期间不算缺卡、不破坏连续。 */
export const pauseHabit = (data: ThData, today: ISODate = todayISO()): ThData => {
    if (data.kind !== "habit" || activePause(data.pauses)) {
        return data;
    }
    const pauses: ThPause[] = [...(data.pauses ?? []), {start: today}];
    const next: ThData = {...data, pauses};
    next.log = appendLog(data, {d: today, op: "pause", from: today});
    return normalizeData(next, data.kind, today);
};

/** 恢复习惯：结束当前暂停区间，今天起重新计算日程。 */
export const resumeHabit = (data: ThData, today: ISODate = todayISO()): ThData => {
    if (data.kind !== "habit") {
        return data;
    }
    const current = activePause(data.pauses);
    if (!current) {
        return data;
    }
    const pauses = (data.pauses ?? []).map((pause) => (pause === current ? {...pause, end: today} : pause));
    const next: ThData = {...data, pauses};
    next.log = appendLog(data, {d: today, op: "resume", from: current.start});
    return normalizeData(next, data.kind, today);
};

export const togglePause = (data: ThData, today: ISODate = todayISO()): ThData =>
    activePause(data.pauses) ? resumeHabit(data, today) : pauseHabit(data, today);

export type PostponeChoice = "day" | "week" | "month";

/**
 * 推迟任务截止日：以 max(原截止日, 今天) 为基准加 1 天 / 7 天 / 1 个月，或指定日期。
 * 重复任务只影响当前这一期（下次完成后再按重复规则续期）。
 */
export const postponeTask = (data: ThData, choice: PostponeChoice | ISODate, today: ISODate = todayISO()): ThData => {
    if (data.kind !== "task") {
        return data;
    }
    const base = data.due && data.due > today ? data.due : today;
    let target: ISODate;
    if (choice === "day") {
        target = addDays(base, 1);
    } else if (choice === "week") {
        target = addDays(base, 7);
    } else if (choice === "month") {
        target = addMonthsISO(base, 1);
    } else if (isValidISO(choice)) {
        target = choice;
    } else {
        return data;
    }
    if (target === data.due) {
        return data;
    }
    const next: ThData = {...data, due: target};
    next.log = appendLog(data, {d: today, op: "postpone", from: data.due || "", to: target});
    return normalizeData(next, data.kind, today);
};

/**
 * 番茄钟专注结束：给任务累计番茄数与专注分钟，并写一条 focus 操作日志。
 * 传入 subtaskId 时，同时累计到对应的子任务（父任务仍记录本个番茄，便于顶部进度汇总）。
 */
export const recordFocusSession = (
    data: ThData,
    minutes: number,
    today: ISODate = todayISO(),
    subtaskId?: string,
): ThData => {
    if (data.kind !== "task") {
        return data;
    }
    const mins = Number.isFinite(minutes) && minutes > 0 ? Math.min(24 * 60, Math.round(minutes)) : 0;
    const next: ThData = {
        ...data,
        pomodoros: (data.pomodoros ?? 0) + 1,
        focusMinutes: (data.focusMinutes ?? 0) + mins,
    };
    const targetSubtaskId = (subtaskId ?? "").trim();
    if (targetSubtaskId && Array.isArray(data.subtasks) && data.subtasks.length > 0) {
        next.subtasks = data.subtasks.map((subtask) => subtask.id === targetSubtaskId
            ? {
                ...subtask,
                pomodoros: (subtask.pomodoros ?? 0) + 1,
                focusMinutes: (subtask.focusMinutes ?? 0) + mins,
            }
            : subtask);
    }
    next.log = appendLog(data, mins > 0
        ? {d: today, op: "focus", to: String(mins)}
        : {d: today, op: "focus"});
    return normalizeData(next, "task", today);
};

/** 任务 ↔ 习惯切换。 */
export const setKind = (data: ThData, kind: ThKind, today: ISODate): ThData => {
    if (data.kind === kind) {
        return data;
    }
    if (kind === "habit") {
        const next: ThData = {...data, kind: "habit", repeat: data.repeat || {freq: "daily", interval: 1}};
        delete next.done;
        delete next.status;
        delete next.doneAt;
        delete next.prevDue;
        delete next.due;
        delete next.priority;
        delete next.estimate;
        delete next.quantity;
        delete next.values;
        delete next.pomodoros;
        delete next.focusMinutes;
        delete next.pomodoroPlan;
        delete next.pomodoroFocusMinutes;
        return normalizeData(next, "habit", today);
    }
    const next: ThData = {...data, kind: "task", repeat: data.repeat ?? null};
    delete next.done;
    delete next.status;
    delete next.doneAt;
    delete next.prevDue;
    delete next.pauses;
    delete next.quantity;
    delete next.values;
    if (!next.repeat) {
        delete next.due;
    }
    return normalizeData(next, "task", today);
};

export interface DataPatch {
    title?: string;
    due?: string | null;
    remindTime?: string | null;
    priority?: ThPriority;
    estimate?: number | null;
    tags?: string[];
    subtasks?: ThSubtask[];
    repeat?: ThRepeat | null;
    status?: ThTaskStatus;
    quantity?: ThQuantity | null;
    pomodoroPlan?: number | null;
    pomodoroFocusMinutes?: number | null;
    projectId?: string | null;
    start?: string | null;
    dependsOn?: string[] | null;
}

/** 编辑器保存：按补丁更新字段，并处理「重复 ↔ 不重复」的切换；有变化时记一条日志。 */
export const applyPatch = (data: ThData, patch: DataPatch, today: ISODate): ThData => {
    const next: ThData = {...data};
    const oldStatus = taskStatus(data);
    let statusChanged: ThTaskStatus | null = null;
    if (patch.title !== undefined) {
        next.title = patch.title.trim();
    }
    if (patch.tags !== undefined) {
        next.tags = normalizeTags(patch.tags);
    }
    if (patch.subtasks !== undefined) {
        next.subtasks = patch.subtasks;
    }
    if (patch.priority !== undefined && next.kind === "task") {
        next.priority = patch.priority;
    }
    if (patch.estimate !== undefined && next.kind === "task") {
        const estimate = normalizeEstimate(patch.estimate);
        if (estimate) {
            next.estimate = estimate;
        } else {
            delete next.estimate;
        }
    }
    if (patch.quantity !== undefined && next.kind === "habit") {
        const quantity = normalizeQuantity(patch.quantity);
        if (quantity) {
            next.quantity = quantity;
        } else {
            delete next.quantity;
            delete next.values;
        }
    }
    if (patch.pomodoroPlan !== undefined && next.kind === "task") {
        const plan = Number(patch.pomodoroPlan);
        if (patch.pomodoroPlan !== null && Number.isFinite(plan) && plan >= 1) {
            next.pomodoroPlan = Math.min(999, Math.max(1, Math.round(plan)));
        } else {
            delete next.pomodoroPlan;
        }
    }
    if (patch.pomodoroFocusMinutes !== undefined && next.kind === "task") {
        const minutes = Number(patch.pomodoroFocusMinutes);
        if (patch.pomodoroFocusMinutes !== null && Number.isFinite(minutes) && minutes >= 1) {
            next.pomodoroFocusMinutes = Math.min(180, Math.max(1, Math.round(minutes)));
        } else {
            delete next.pomodoroFocusMinutes;
        }
    }
    if (patch.due !== undefined) {
        if (patch.due && isValidISO(patch.due)) {
            next.due = patch.due;
        } else {
            delete next.due;
        }
    }
    if (patch.remindTime !== undefined && next.kind === "task") {
        const remindTime = normalizeRemindTime(patch.remindTime);
        if (remindTime && next.due) {
            next.remindTime = remindTime;
        } else {
            delete next.remindTime;
        }
    }
    if (!next.due) {
        delete next.remindTime;
    }
    if (patch.projectId !== undefined && next.kind === "task") {
        const projectId = typeof patch.projectId === "string" ? patch.projectId.trim().slice(0, 80) : "";
        if (patch.projectId && projectId) {
            next.projectId = projectId;
        } else {
            delete next.projectId;
        }
    }
    if (patch.start !== undefined && next.kind === "task") {
        if (patch.start && isValidISO(patch.start)) {
            next.start = patch.start;
        } else {
            delete next.start;
        }
    }
    if (patch.dependsOn !== undefined && next.kind === "task") {
        const dependsOn = normalizeDependencyIds(patch.dependsOn);
        if (dependsOn.length > 0) {
            next.dependsOn = dependsOn;
        } else {
            delete next.dependsOn;
        }
    }
    if (patch.repeat !== undefined) {
        const hadRepeat = Boolean(data.repeat);
        const hasRepeat = Boolean(patch.repeat);
        next.repeat = patch.repeat;
        if (next.kind === "task") {
            if (!hasRepeat) {
                const doneToday = (next.history ?? []).includes(today);
                next.done = doneToday || (hadRepeat ? false : Boolean(data.done));
                next.status = next.done ? "done" : "todo";
                if (next.done) {
                    next.doneAt = today;
                } else {
                    delete next.doneAt;
                }
                delete next.prevDue;
            } else {
                next.done = false;
                delete next.status;
                delete next.doneAt;
                delete next.prevDue;
                if (!next.due) {
                    next.due = today;
                }
            }
        }
    }
    if (patch.status !== undefined && next.kind === "task" && !next.repeat) {
        const current = taskStatus(next);
        const target: ThTaskStatus = patch.status;
        if (current !== target) {
            next.status = target;
            next.done = target === "done";
            if (target === "done") {
                next.doneAt = next.doneAt || today;
            } else {
                delete next.doneAt;
            }
            if (target !== oldStatus) {
                statusChanged = target;
            }
        }
    }
    const normalized = normalizeData(next, next.kind, today);
    const autoCompleted = patch.subtasks !== undefined
        && isTaskPending(normalized, today)
        && subtasksAllDone(normalized);
    const finalData = autoCompleted ? autoCompleteParent(normalized, today) : normalized;
    const stripLog = (value: ThData): string => {
        const clone: ThData = {...value};
        delete clone.log;
        return JSON.stringify(clone);
    };
    if (autoCompleted) {
        // autoCompleteParent 内部通过 toggleCheck 写入了 complete 日志
    } else if (statusChanged) {
        finalData.log = appendLog(data, {d: today, op: "status", from: oldStatus, to: statusChanged});
    } else if (stripLog(finalData) !== stripLog(data)) {
        finalData.log = appendLog(data, {d: today, op: "edit"});
    }
    return finalData;
};

export const parseTagsInput = (text: string): string[] =>
    normalizeTags(String(text).split(/[,，;；\n]/));

export const formatTagsInput = (tags: string[] | undefined): string => (tags ?? []).join(", ");

export const addSubtask = (
    data: ThData,
    title: string,
    id: string,
    today: ISODate,
    fields: Partial<Omit<ThSubtask, "id" | "title" | "done">> = {},
): ThData => {
    const trimmed = title.trim();
    if (!trimmed) {
        return data;
    }
    return normalizeData({
        ...data,
        subtasks: [...(data.subtasks ?? []), {...fields, id, title: trimmed, done: false}],
    }, data.kind, today);
};

export const toggleSubtask = (data: ThData, id: string, today: ISODate): ThData => {
    if (!(data.subtasks ?? []).some((item) => item.id === id)) {
        return data;
    }
    const next = normalizeData({
        ...data,
        subtasks: (data.subtasks ?? []).map((item) => item.id === id ? {...item, done: !item.done} : item),
    }, data.kind, today);
    return autoCompleteParent(next, today);
};

export const removeSubtask = (data: ThData, id: string, today: ISODate): ThData => normalizeData({
    ...data,
    subtasks: (data.subtasks ?? []).filter((item) => item.id !== id),
}, data.kind, today);

export const subtaskProgress = (data: ThData): {done: number; total: number} => {
    const subtasks = data.subtasks ?? [];
    return {done: subtasks.filter((item) => item.done).length, total: subtasks.length};
};

/** 未完成且已过截止日的子任务数量。 */
export const subtaskOverdueCount = (data: ThData, today: ISODate): number =>
    (data.subtasks ?? []).filter((item) => !item.done && Boolean(item.due) && (item.due as string) < today).length;