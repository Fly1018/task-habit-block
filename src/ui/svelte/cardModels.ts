import {applyPatch, formatTagsInput, parseTagsInput, type DataPatch} from "../../core/actions";
import {dayOf, isValidISO, monthOf, weekdayISO, type ISODate} from "../../core/date";
import {
    isCountBasedRule,
    isPausedOn,
    normalizeRepeat,
    SUBTASK_NOTES_MAX,
    type ThData,
    type ThPriority,
    type ThRepeat,
    type ThSubtask,
    type ThTaskStatus,
} from "../../core/model";
import {isScheduledOn} from "../../core/recurrence";
import {currentWeek} from "../../core/stats";
import {weekdayNames, type TFunc} from "../labels";

export interface CardHost {
    t: TFunc;
    blockType: string;
    blockId: string;
    setContent: (content: string) => boolean;
    projects?: {id: string; title: string; color?: string}[];
    getProjects?: () => {id: string; title: string; color?: string}[];
    onFocus?: (task: {
        title: string;
        focusMinutes?: number;
        subtaskId?: string;
        subtaskTitle?: string;
    }) => void;
}

export type InlinePayload =
    | {kind: "due"; value: string}
    | {kind: "estimate"; value: string}
    | {kind: "tags"; value: string}
    | {kind: "pomodoro"; plan: string; focus: string}
    | {kind: "quantity"; target: string; unit: string; step: string}
    | {kind: "repeat"; freq: string; interval: string; day: string; month: string; count: string; weekdays: number[]; skipHolidays: boolean};

export interface SubtaskInlinePayload {
    due: string;
    priority: string;
    estimate: string;
    pomodoroPlan: string;
    pomodoroFocusMinutes: string;
    tags: string;
    notes: string;
}

export const CARD_STATUSES: ThTaskStatus[] = ["todo", "doing", "done", "cancelled"];

export const newId = (): string => Math.random().toString(36).slice(2, 10);

export interface SelectOption {
    value: string;
    label: string;
}

export interface EditorForm {
    title: string;
    start: string;
    due: string;
    remindTime: string;
    priority: string;
    estimate: string;
    status: string;
    tags: string;
    pomodoroPlan: string;
    pomodoroFocusMinutes: string;
    quantityTarget: string;
    quantityUnit: string;
    quantityStep: string;
    repeatFreq: string;
    repeatInterval: string;
    repeatMonth: string;
    repeatDay: string;
    repeatCount: string;
    weekdays: number[];
    repeatSkipHolidays: boolean;
}

export interface SubtaskFormRow {
    id: string;
    title: string;
    done: boolean;
    due: string;
    priority: string;
    estimate: string;
    tags: string;
    pomodoroPlan: string;
    pomodoroFocusMinutes: string;
    notes: string;
}

export const makeSubtaskFormRow = (item: ThSubtask): SubtaskFormRow => ({
    id: item.id,
    title: item.title,
    done: item.done,
    due: item.due ?? "",
    priority: String(item.priority ?? 0),
    estimate: item.estimate ? String(item.estimate) : "",
    tags: formatTagsInput(item.tags),
    pomodoroPlan: item.pomodoroPlan ? String(item.pomodoroPlan) : "",
    pomodoroFocusMinutes: item.pomodoroFocusMinutes ? String(item.pomodoroFocusMinutes) : "",
    notes: item.notes ?? "",
});

export const initEditorForm = (draft: ThData, today: ISODate): EditorForm => {
    const repeat = draft.repeat ?? null;
    const freq = repeat ? repeat.freq : draft.kind === "habit" ? "daily" : "none";
    const weekdays = repeat?.freq === "weekly" ? [...(repeat.weekdays ?? [])] : [];
    if (freq === "weekly" && weekdays.length === 0) {
        weekdays.push(weekdayISO(today));
    }
    return {
        title: draft.title,
        start: draft.start ?? "",
        due: draft.due ?? "",
        remindTime: draft.remindTime ?? "",
        priority: String(draft.priority ?? 0),
        estimate: draft.estimate ? String(draft.estimate) : "",
        status: draft.kind === "task" ? (draft.status ?? (draft.done ? "done" : "todo")) : "todo",
        tags: formatTagsInput(draft.tags),
        pomodoroPlan: draft.pomodoroPlan ? String(draft.pomodoroPlan) : "",
        pomodoroFocusMinutes: draft.pomodoroFocusMinutes ? String(draft.pomodoroFocusMinutes) : "",
        quantityTarget: draft.quantity ? String(draft.quantity.target) : "",
        quantityUnit: draft.quantity?.unit ?? "",
        quantityStep: draft.quantity?.step ? String(draft.quantity.step) : "",
        repeatFreq: freq,
        repeatInterval: String(repeat?.interval ?? 1),
        repeatMonth: String(repeat?.freq === "yearly" ? (repeat.month ?? monthOf(today)) : monthOf(today)),
        repeatDay: String(repeat?.freq === "monthly" || repeat?.freq === "yearly" ? (repeat.day ?? dayOf(today)) : dayOf(today)),
        repeatCount: String(isCountBasedRule(repeat) ? (repeat?.count ?? 3) : 3),
        weekdays: Array.from(new Set(weekdays)).sort((a, b) => a - b),
        repeatSkipHolidays: repeat?.skipHolidays === true,
    };
};

const parsePositiveNumber = (raw: string, min: number, max: number, fallback: number): number => {
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0) {
        return fallback;
    }
    return Math.min(max, Math.max(min, Math.round(value)));
};

export const collectSubtaskForm = (row: SubtaskFormRow, base: ThData): ThSubtask | null => {
    const title = row.title.trim();
    if (!title) {
        return null;
    }
    const existing = (base.subtasks ?? []).find((entry) => entry.id === row.id);
    const subtask: ThSubtask = {id: row.id, title, done: row.done};
    if (existing?.pomodoros) {
        subtask.pomodoros = existing.pomodoros;
    }
    if (existing?.focusMinutes) {
        subtask.focusMinutes = existing.focusMinutes;
    }
    if (row.due && isValidISO(row.due)) {
        subtask.due = row.due;
    }
    const priority = Number(row.priority);
    if (priority === 1 || priority === 2 || priority === 3) {
        subtask.priority = priority as ThPriority;
    }
    const estimate = Number(row.estimate.trim());
    if (row.estimate.trim() !== "" && Number.isFinite(estimate) && estimate > 0) {
        subtask.estimate = Math.min(1440, Math.max(1, Math.round(estimate)));
    }
    const tags = parseTagsInput(row.tags);
    if (tags.length > 0) {
        subtask.tags = tags;
    }
    const plan = Number(row.pomodoroPlan.trim());
    if (row.pomodoroPlan.trim() !== "" && Number.isFinite(plan) && plan > 0) {
        subtask.pomodoroPlan = Math.min(999, Math.max(1, Math.round(plan)));
    }
    const focus = Number(row.pomodoroFocusMinutes.trim());
    if (row.pomodoroFocusMinutes.trim() !== "" && Number.isFinite(focus) && focus > 0) {
        subtask.pomodoroFocusMinutes = Math.min(180, Math.max(1, Math.round(focus)));
    }
    const notes = row.notes.trim();
    if (notes) {
        subtask.notes = notes.slice(0, SUBTASK_NOTES_MAX);
    }
    return subtask;
};

export const collectEditorForm = (
    base: ThData,
    form: EditorForm,
    rows: SubtaskFormRow[],
    today: ISODate,
): ThData => {
    const subtasks = rows
        .map((row) => collectSubtaskForm(row, base))
        .filter((item): item is ThSubtask => item !== null);
    const anchor = base.created || today;
    const freq = form.repeatFreq;
    let repeat: ThRepeat | null = null;
    if (freq === "workday") {
        repeat = normalizeRepeat({freq: "workday"}, anchor);
    } else if (freq === "daily" || freq === "weekly" || freq === "monthly" || freq === "yearly" || freq === "weeklyCount" || freq === "monthlyCount") {
        const interval = parsePositiveNumber(form.repeatInterval, 1, 999, 1);
        if (freq === "weekly") {
            repeat = normalizeRepeat({freq, interval, weekdays: form.weekdays, skipHolidays: form.repeatSkipHolidays}, anchor);
        } else if (freq === "monthly") {
            const rawDay = Number(form.repeatDay);
            repeat = normalizeRepeat({freq, interval, day: Number.isFinite(rawDay) ? rawDay : dayOf(today), skipHolidays: form.repeatSkipHolidays}, anchor);
        } else if (freq === "yearly") {
            const rawMonth = Number(form.repeatMonth);
            const rawDay = Number(form.repeatDay);
            repeat = normalizeRepeat({
                freq,
                interval,
                month: Number.isFinite(rawMonth) ? rawMonth : monthOf(today),
                day: Number.isFinite(rawDay) ? rawDay : dayOf(today),
            }, anchor);
        } else if (freq === "weeklyCount" || freq === "monthlyCount") {
            const rawCount = Number(form.repeatCount);
            repeat = normalizeRepeat({freq, count: Number.isFinite(rawCount) ? rawCount : undefined}, anchor);
        } else {
            repeat = normalizeRepeat({freq, interval, skipHolidays: form.repeatSkipHolidays}, anchor);
        }
    }
    const patch: DataPatch = {
        title: form.title,
        tags: parseTagsInput(form.tags),
        subtasks,
        repeat,
    };
    if (base.kind === "task") {
        patch.start = form.start || null;
        patch.due = form.due || null;
        patch.remindTime = form.remindTime || null;
        const priority = Number(form.priority);
        patch.priority = (priority === 1 || priority === 2 || priority === 3 ? priority : 0) as ThPriority;
        const estimateRaw = form.estimate.trim();
        patch.estimate = estimateRaw === "" ? null : Number(estimateRaw);
        const planRaw = form.pomodoroPlan.trim();
        const planNum = Number(planRaw);
        patch.pomodoroPlan = planRaw === "" || !Number.isFinite(planNum) || planNum <= 0
            ? null
            : Math.min(999, Math.max(1, Math.round(planNum)));
        const focusRaw = form.pomodoroFocusMinutes.trim();
        const focusNum = Number(focusRaw);
        patch.pomodoroFocusMinutes = focusRaw === "" || !Number.isFinite(focusNum) || focusNum <= 0
            ? null
            : Math.min(180, Math.max(1, Math.round(focusNum)));
        if (!repeat) {
            const status = form.status;
            patch.status = (status === "doing" || status === "done" || status === "cancelled" ? status : "todo") as ThTaskStatus;
        }
    } else {
        const targetRaw = form.quantityTarget.trim();
        const target = Number(targetRaw);
        if (targetRaw !== "" && Number.isFinite(target) && target > 0) {
            const quantity: {target: number; unit?: string; step?: number} = {target};
            const unit = form.quantityUnit.trim();
            if (unit) {
                quantity.unit = unit;
            }
            const stepRaw = form.quantityStep.trim();
            const step = Number(stepRaw);
            if (stepRaw !== "" && Number.isFinite(step) && step > 0) {
                quantity.step = step;
            }
            patch.quantity = quantity;
        } else {
            patch.quantity = null;
        }
    }
    return applyPatch(base, patch, today);
};

export const repeatFreqOptions = (kind: "task" | "habit", t: TFunc): SelectOption[] => {
    if (kind === "task") {
        return [
            {value: "none", label: t("repeatNone", "不重复")},
            {value: "workday", label: t("repeatWorkday", "每个工作日")},
            {value: "daily", label: t("repeatDaily", "每天")},
            {value: "weekly", label: t("repeatWeeklyDaysMode", "每周（指定周几）")},
            {value: "monthly", label: t("repeatMonthlyDayMode", "每月（指定日期）")},
            {value: "yearly", label: t("repeatYearlyDayMode", "每年（指定月日）")},
        ];
    }
    return [
        {value: "workday", label: t("repeatWorkday", "每个工作日")},
        {value: "daily", label: t("repeatDaily", "每天")},
        {value: "weekly", label: t("repeatWeeklyDaysMode", "每周（指定周几）")},
        {value: "weeklyCount", label: t("repeatWeeklyCountMode", "每周 N 次")},
        {value: "monthly", label: t("repeatMonthlyDayMode", "每月（指定日期）")},
        {value: "monthlyCount", label: t("repeatMonthlyCountMode", "每月 N 次")},
        {value: "yearly", label: t("repeatYearlyDayMode", "每年（指定月日）")},
    ];
};

export const priorityOptions = (t: TFunc, labeler: (value: ThPriority, t: TFunc) => string): SelectOption[] => [
    {value: "0", label: t("priorityNone", "无优先级")},
    ...[1, 2, 3].map((value) => ({value: String(value), label: labeler(value as ThPriority, t)})),
];

export interface WeekDotView {
    date: ISODate;
    weekday: string;
    className: string;
    isToday: boolean;
    isFuture: boolean;
}

export const buildWeekDots = (
    data: ThData,
    rule: ThRepeat,
    anchor: ISODate,
    history: Set<string>,
    today: ISODate,
    t: TFunc,
): WeekDotView[] => {
    const names = weekdayNames(t);
    const week = currentWeek(today);
    const skips = new Set(data.skips ?? []);
    return week.map((date, index) => {
        let className = "thb-dot";
        const scheduled = isScheduledOn(rule, date, anchor);
        if (history.has(date)) {
            className += " is-done";
        } else if (isPausedOn(data.pauses, date)) {
            className += " is-paused";
        } else if (skips.has(date)) {
            className += " is-skipped";
        } else if (scheduled) {
            className += " is-scheduled";
        } else {
            className += " is-off";
        }
        return {
            date,
            weekday: names[index] ?? "",
            className,
            isToday: date === today,
            isFuture: date > today,
        };
    });
};

export const buildRepeatFromInline = (
    base: ThData,
    freq: string,
    intervalRaw: string,
    dayRaw: string,
    countRaw: string,
    weekdays: number[],
    today: ISODate,
    skipHolidays = false,
    monthRaw = "",
): ThRepeat | null => {
    if (freq === "none" || freq === "") {
        return null;
    }
    if (freq === "workday") {
        return normalizeRepeat({freq: "workday"}, base.created || today);
    }
    if (freq !== "daily" && freq !== "weekly" && freq !== "monthly" && freq !== "yearly" && freq !== "weeklyCount" && freq !== "monthlyCount") {
        return null;
    }
    const anchor = base.created || today;
    const interval = parsePositiveNumber(intervalRaw, 1, 999, 1);
    if (freq === "weekly") {
        return normalizeRepeat({freq, interval, weekdays, skipHolidays}, anchor);
    }
    if (freq === "monthly") {
        const rawDay = Number(dayRaw);
        return normalizeRepeat({freq, interval, day: Number.isFinite(rawDay) ? rawDay : dayOf(today), skipHolidays}, anchor);
    }
    if (freq === "yearly") {
        const rawMonth = Number(monthRaw);
        const rawDay = Number(dayRaw);
        return normalizeRepeat({
            freq,
            interval,
            month: Number.isFinite(rawMonth) ? rawMonth : monthOf(today),
            day: Number.isFinite(rawDay) ? rawDay : dayOf(today),
        }, anchor);
    }
    if (freq === "weeklyCount" || freq === "monthlyCount") {
        const rawCount = Number(countRaw);
        return normalizeRepeat({freq, count: Number.isFinite(rawCount) ? rawCount : undefined}, anchor);
    }
    return normalizeRepeat({freq, interval, skipHolidays}, anchor);
};

export const normalizeCountForFreq = (freq: string, currentRaw: string): string => {
    const max = freq === "weeklyCount" ? 7 : 31;
    const fallback = freq === "weeklyCount" ? 3 : 10;
    const raw = Number(currentRaw);
    const value = Number.isFinite(raw) && currentRaw !== ""
        ? Math.min(max, Math.max(1, Math.trunc(raw)))
        : fallback;
    return String(value);
};

