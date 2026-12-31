<script lang="ts">
import type {GanttBar, GanttLink, GanttModel} from "../../core/gantt";
import {addDays, type ISODate} from "../../core/date";
import {fmt, statusText, type TFunc} from "../labels";

interface Props {
    model: GanttModel;
    t: TFunc;
    onReschedule?: (id: string, patch: {start?: ISODate; due?: ISODate}) => void;
    onResolveConflicts?: () => void;
}

let {model, t, onReschedule, onResolveConflicts}: Props = $props();
let scrollEl: HTMLDivElement | undefined = $state();
let drag = $state<{id: string; mode: "move" | "start" | "end"; delta: number} | null>(null);
let dragOriginX = 0;
let suppressClickId: string | null = null;

const timelineWidth = $derived(model.days.length * model.dayWidth);
const bodyHeight = $derived(model.bars.length * model.rowHeight);
const headHeight = 64;

const monthLabel = (month: {year: number; month: number}): string =>
    fmt(t("ganttMonthLabel", "{year} 年 {month} 月"), {year: month.year, month: month.month});

const weekdayLabel = (weekday: number): string =>
    t("ganttWeekdaysShort", "一,二,三,四,五,六,日").split(",")[weekday - 1] ?? "";

const rangeText = (start: string, end: string): string => (start === end ? start : `${start} → ${end}`);

const barWidth = (bar: GanttBar): number => Math.max(14, bar.span * model.dayWidth - 4);

const dragDeltaFor = (bar: GanttBar): number => (drag?.id === bar.id ? drag.delta : 0);

const previewLeft = (bar: GanttBar): number => (bar.startOffset + dragDeltaFor(bar)) * model.dayWidth + 2;

const previewWidth = (bar: GanttBar): number => {
    const delta = dragDeltaFor(bar);
    if (drag?.id === bar.id && drag.mode === "start") {
        return Math.max(14, (bar.span - delta) * model.dayWidth - 4);
    }
    if (drag?.id === bar.id && drag.mode === "end") {
        return Math.max(14, (bar.span + delta) * model.dayWidth - 4);
    }
    return barWidth(bar);
};

const onBarPointerDown = (event: PointerEvent, bar: GanttBar): void => {
    if (event.button !== 0 || !onReschedule) {
        return;
    }
    const target = event.target as HTMLElement | null;
    const handle = target?.closest<HTMLElement>("[data-gantt-handle]");
    const handleMode = handle?.dataset.ganttHandle;
    const mode = handleMode === "start" || handleMode === "end" ? handleMode : "move";
    event.preventDefault();
    event.stopPropagation();
    const element = event.currentTarget as HTMLElement;
    try {
        element.setPointerCapture(event.pointerId);
    } catch {
        // 合成事件或已释放指针时忽略捕获失败
    }
    dragOriginX = event.clientX;
    drag = {id: bar.id, mode, delta: 0};
};

const onBarPointerMove = (event: PointerEvent, bar: GanttBar): void => {
    if (!drag || drag.id !== bar.id) {
        return;
    }
    const rawDelta = Math.round((event.clientX - dragOriginX) / model.dayWidth);
    let delta = rawDelta;
    if (drag.mode === "start") {
        delta = Math.min(bar.span - 1, rawDelta);
    } else if (drag.mode === "end") {
        delta = Math.max(-(bar.span - 1), rawDelta);
    }
    if (delta !== drag.delta) {
        drag = {...drag, delta};
    }
};

const onBarPointerUp = (event: PointerEvent, bar: GanttBar): void => {
    if (!drag || drag.id !== bar.id) {
        return;
    }
    const current = drag;
    drag = null;
    const element = event.currentTarget as HTMLElement;
    try {
        if (element.hasPointerCapture(event.pointerId)) {
            element.releasePointerCapture(event.pointerId);
        }
    } catch {
        // 忽略释放捕获失败
    }
    if (current.delta === 0 || !onReschedule) {
        return;
    }
    suppressClickId = bar.id;
    setTimeout(() => {
        if (suppressClickId === bar.id) {
            suppressClickId = null;
        }
    }, 0);
    const shiftedStart = addDays(bar.start as ISODate, current.delta);
    const shiftedEnd = addDays(bar.end as ISODate, current.delta);
    if (current.mode === "move") {
        const patch: {start?: ISODate; due?: ISODate} = {};
        if (bar.hasStart) {
            patch.start = shiftedStart;
        }
        if (bar.hasDue) {
            patch.due = shiftedEnd;
        }
        if (patch.start !== undefined || patch.due !== undefined) {
            onReschedule(bar.id, patch);
        }
        return;
    }
    if (current.mode === "start") {
        onReschedule(bar.id, {start: shiftedStart, due: bar.end as ISODate});
    } else {
        onReschedule(bar.id, {start: bar.start as ISODate, due: shiftedEnd});
    }
};

const onBarPointerCancel = (): void => {
    drag = null;
};

const onBarClick = (event: MouseEvent, id: string): void => {
    if (suppressClickId === id) {
        event.preventDefault();
        event.stopPropagation();
        suppressClickId = null;
    }
};

const progressWidth = (bar: GanttBar): string => {
    if (bar.status === "done") {
        return "100%";
    }
    if (bar.subtaskTotal > 0) {
        return `${Math.round((bar.subtaskDone / bar.subtaskTotal) * 100)}%`;
    }
    return "0%";
};

const barTitle = (bar: GanttBar): string => {
    const parts = [`${bar.start} → ${bar.end}`];
    if (bar.blockedBy.length > 0) {
        parts.push(fmt(t("ganttBlocked", "等待 {n} 个前置"), {n: bar.blockedBy.length}));
    }
    return `${bar.title || t("unnamedTask", "未命名任务")} · ${parts.join(" · ")}`;
};

const arrowPath = (link: GanttLink): string => {
    const width = model.dayWidth;
    const height = model.rowHeight;
    const from = model.bars[link.fromIndex];
    const to = model.bars[link.toIndex];
    if (!from || !to) {
        return "";
    }
    const x1 = (from.startOffset + from.span) * width;
    const y1 = link.fromIndex * height + height / 2;
    const x2 = to.startOffset * width;
    const y2 = link.toIndex * height + height / 2;
    if (x2 >= x1 + 18) {
        return `M ${x1} ${y1} H ${x1 + 8} V ${y2} H ${x2}`;
    }
    const mid = y2 >= y1 ? y2 - height / 2 : y2 + height / 2;
    return `M ${x1} ${y1} H ${x1 + 8} V ${mid} H ${Math.max(0, x2 - 12)} V ${y2} H ${x2}`;
};

const scrollToToday = (): void => {
    if (!scrollEl || model.todayOffset === null) {
        return;
    }
    const target = model.labelWidth + model.todayOffset * model.dayWidth - 160;
    scrollEl.scrollTo({left: Math.max(0, target), behavior: "smooth"});
};
</script>

<section class="thb-gantt">
    <div class="thb-gantt__toolbar">
        <div class="thb-gantt__summary">
            <span class="thb-gantt__summary-main">
                {fmt(t("ganttSummary", "{tasks} 个任务 · {deps} 条依赖 · {conflicts} 个排期冲突"), {
                    tasks: model.bars.length,
                    deps: model.dependencyCount,
                    conflicts: model.conflictCount,
                })}
            </span>
            <span class="thb-gantt__hint">{t("ganttHint", "点击任务编辑日期；拖动任务条调整日期，拖动两端改工期")}</span>
        </div>
        <div class="thb-gantt__legend" aria-hidden="true">
            <span class="thb-gantt__legend-item"><i class="thb-gantt__dot is-active"></i>{t("ganttLegendTask", "任务")}</span>
            {#if model.blockedCount > 0}
                <span class="thb-gantt__legend-item"><i class="thb-gantt__dot is-blocked"></i>{t("ganttLegendBlocked", "等待前置")}</span>
            {/if}
            {#if model.conflictCount > 0}
                <span class="thb-gantt__legend-item"><i class="thb-gantt__dot is-conflict"></i>{t("ganttLegendConflict", "排期冲突")}</span>
            {/if}
            <span class="thb-gantt__legend-item"><i class="thb-gantt__dot is-today"></i>{t("ganttToday", "今天")}</span>
        </div>
        {#if model.bars.length > 0}
            <div class="thb-gantt__toolbar-end">
                {#if model.conflictCount > 0 && onResolveConflicts}
                    <button
                        class="thb-gantt__resolve-btn"
                        type="button"
                        title={t("ganttResolveConflictsTitle", "按前置任务的结束日期自动顺延所有冲突的后续任务")}
                        onclick={onResolveConflicts}
                    >⏭ {t("ganttResolveConflicts", "顺延冲突任务")}</button>
                {/if}
                <span class="thb-gantt__range">{model.rangeStart} – {model.rangeEnd}</span>
                <button
                    class="thb-gantt__today-btn"
                    type="button"
                    disabled={model.todayOffset === null}
                    title={model.todayOffset === null ? t("ganttTodayOutOfRange", "今天不在当前甘特图范围内") : t("ganttToday", "今天")}
                    onclick={scrollToToday}
                >{t("ganttToday", "今天")}</button>
            </div>
        {/if}
    </div>

    {#if model.bars.length === 0}
        <div class="thb-gantt__empty">
            <div class="thb-gantt__empty-title">📅 {t("ganttNoBars", "没有带日期的任务")}</div>
            <div class="thb-gantt__empty-hint">{t("ganttNoBarsHint", "在任务编辑里设置开始日期或截止日期后，即可显示在甘特图中")}</div>
        </div>
    {:else}
        <div class="thb-gantt__scroll" bind:this={scrollEl}>
            <div
                class="thb-gantt__canvas"
                style={`width:${model.labelWidth + timelineWidth}px`}
            >
                <div class="thb-gantt__head" style={`height:${headHeight}px`}>
                    <div class="thb-gantt__corner" style={`width:${model.labelWidth}px`}>{t("ganttTaskColumn", "任务")}</div>
                    <div class="thb-gantt__head-timeline" style={`width:${timelineWidth}px`}>
                        <div class="thb-gantt__months">
                            {#each model.months as month (month.key)}
                                <div
                                    class="thb-gantt__month"
                                    style={`left:${month.offset * model.dayWidth}px;width:${month.span * model.dayWidth}px`}
                                >{monthLabel(month)}</div>
                            {/each}
                        </div>
                        <div class="thb-gantt__days">
                            {#each model.days as day, index (day.date)}
                                <div
                                    class={`thb-gantt__day${day.isToday ? " is-today" : ""}${day.isWeekend ? " is-weekend" : ""}`}
                                    style={`left:${index * model.dayWidth}px;width:${model.dayWidth}px`}
                                    title={day.date}
                                >
                                    <span class="thb-gantt__day-num">{day.day}</span>
                                    <span class="thb-gantt__day-week">{weekdayLabel(day.weekday)}</span>
                                </div>
                            {/each}
                        </div>
                    </div>
                </div>

                <div class="thb-gantt__body" style={`height:${bodyHeight}px`}>
                    <div
                        class="thb-gantt__grid"
                        style={`left:${model.labelWidth}px;width:${timelineWidth}px;background-size:${model.dayWidth}px 100%`}
                    ></div>
                    {#if model.todayOffset !== null}
                        <div
                            class="thb-gantt__today-line"
                            style={`left:${model.labelWidth + model.todayOffset * model.dayWidth + model.dayWidth / 2}px`}
                        ></div>
                    {/if}
                    <svg
                        class="thb-gantt__arrows"
                        style={`left:${model.labelWidth}px`}
                        width={timelineWidth}
                        height={bodyHeight}
                        viewBox={`0 0 ${timelineWidth} ${bodyHeight}`}
                        aria-hidden="true"
                    >
                        <defs>
                            <marker id="thb-gantt-arrow" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                                <path d="M0 0 L6 3 L0 6 Z" class="thb-gantt__arrow-head"></path>
                            </marker>
                            <marker id="thb-gantt-arrow-warn" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                                <path d="M0 0 L6 3 L0 6 Z" class="thb-gantt__arrow-head is-conflict"></path>
                            </marker>
                        </defs>
                        {#each model.links as link (`${link.fromId}->${link.toId}`)}
                            <path
                                class={`thb-gantt__arrow${link.conflict ? " is-conflict" : ""}`}
                                d={arrowPath(link)}
                                marker-end={`url(#${link.conflict ? "thb-gantt-arrow-warn" : "thb-gantt-arrow"})`}
                            ></path>
                        {/each}
                    </svg>
                    {#each model.bars as bar (bar.id)}
                        <div
                            class={`thb-gantt__row is-${bar.status}${bar.overdue ? " is-overdue" : ""}${bar.blockedBy.length > 0 ? " is-blocked" : ""}${bar.color ? ` is-color-${bar.color}` : ""}`}
                            data-gantt-id={bar.id}
                            style={`height:${model.rowHeight}px`}
                        >
                            <div class="thb-gantt__label" style={`width:${model.labelWidth}px`}>
                                <div class="thb-gantt__label-top">
                                    <button
                                        class="thb-gantt__title"
                                        type="button"
                                        data-action="gantt-edit-task"
                                        data-id={bar.id}
                                        title={bar.title || t("unnamedTask", "未命名任务")}
                                    >{bar.title || t("unnamedTask", "未命名任务")}</button>
                                    <button
                                        class={`thb-gantt__deps${bar.dependsOn.length > 0 ? " has-deps" : ""}`}
                                        type="button"
                                        data-action="gantt-deps-open"
                                        data-id={bar.id}
                                        title={t("ganttDepsButtonTitle", "设置前置任务")}
                                        aria-label={t("ganttDepsButtonTitle", "设置前置任务")}
                                    >🔗 {bar.dependsOn.length > 0 ? bar.dependsOn.length : t("ganttDepsButton", "依赖")}</button>
                                </div>
                                <div class="thb-gantt__meta">
                                    <span class="thb-gantt__dates">{rangeText(bar.start, bar.end)}</span>
                                    {#if bar.blockedBy.length > 0}
                                        <span class="thb-gantt__blocked">⏳ {fmt(t("ganttBlocked", "等待 {n} 个前置"), {n: bar.blockedBy.length})}</span>
                                    {/if}
                                </div>
                            </div>
                            <div class="thb-gantt__track" style={`width:${timelineWidth}px`}>
                                <button
                                    class={`thb-gantt__bar${bar.overdue ? " is-overdue" : ""}${drag?.id === bar.id ? " is-dragging" : ""}`}
                                    type="button"
                                    data-action="gantt-edit-task"
                                    data-id={bar.id}
                                    title={`${barTitle(bar)} · ${t("ganttDragHint", "拖动调整日期，拖动两端改工期")}`}
                                    style={`left:${previewLeft(bar)}px;width:${previewWidth(bar)}px`}
                                    onclick={(event) => onBarClick(event, bar.id)}
                                    onpointerdown={(event) => onBarPointerDown(event, bar)}
                                    onpointermove={(event) => onBarPointerMove(event, bar)}
                                    onpointerup={(event) => onBarPointerUp(event, bar)}
                                    onpointercancel={onBarPointerCancel}
                                >
                                    <span class="thb-gantt__handle thb-gantt__handle--start" data-gantt-handle="start" aria-hidden="true" onclick={(event) => event.stopPropagation()}></span>
                                    <span class="thb-gantt__bar-progress" style={`width:${progressWidth(bar)}`}></span>
                                    {#if previewWidth(bar) >= 74}
                                        <span class="thb-gantt__bar-text">{bar.title || t("unnamedTask", "未命名任务")}</span>
                                    {/if}
                                    <span class="thb-gantt__handle thb-gantt__handle--end" data-gantt-handle="end" aria-hidden="true" onclick={(event) => event.stopPropagation()}></span>
                                </button>
                            </div>
                        </div>
                    {/each}
                </div>
            </div>
        </div>
    {/if}

    {#if model.unscheduled.length > 0}
        <div class="thb-gantt__unscheduled">
            <div class="thb-gantt__unscheduled-head">
                <span class="thb-gantt__unscheduled-title">📌 {t("ganttUnscheduled", "未排期任务")}</span>
                <span class="thb-gantt__unscheduled-count">{fmt(t("weekDayCount", "{n} 项"), {n: model.unscheduled.length})}</span>
            </div>
            <div class="thb-gantt__unscheduled-hint">{t("ganttUnscheduledHint", "设置开始日期或截止日期后即可显示在甘特图中")}</div>
            <div class="thb-gantt__unscheduled-list">
                {#each model.unscheduled as row (row.id)}
                    <button
                        class="thb-gantt__unscheduled-item"
                        type="button"
                        data-action="gantt-edit-task"
                        data-id={row.id}
                    >
                        <span class="thb-gantt__unscheduled-name">{row.data.title || t("unnamedTask", "未命名任务")}</span>
                        <span class="thb-gantt__unscheduled-status">{statusText(row.data.repeat ? "todo" : (row.data.status ?? (row.data.done ? "done" : "todo")), t)}</span>
                    </button>
                {/each}
            </div>
        </div>
    {/if}
</section>
