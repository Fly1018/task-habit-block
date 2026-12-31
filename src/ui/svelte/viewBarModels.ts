import {
    DEFAULT_TASK_DENSITY,
    DEFAULT_TASK_GROUP_MODE,
    TASK_DENSITIES,
    TASK_SORT_KEYS,
    TASK_VIEW_MODES,
    type TaskDensity,
    type TaskGroupMode,
    type TaskSortCriterion,
    type TaskSortKey,
    type TaskViewMode,
} from "../../core/taskViews";
import {fmt, type TFunc} from "../labels";

export const TASK_VIEW_ICONS: Record<TaskViewMode, string> = {
    list: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M5.4 4h7.2M5.4 8h7.2M5.4 12h7.2"/><circle cx="2.7" cy="4" r="1" fill="currentColor" stroke="none"/><circle cx="2.7" cy="8" r="1" fill="currentColor" stroke="none"/><circle cx="2.7" cy="12" r="1" fill="currentColor" stroke="none"/></svg>',
    kanban: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="1.8" y="2.2" width="3.2" height="11.6" rx="1"/><rect x="6.4" y="2.2" width="3.2" height="8" rx="1"/><rect x="11" y="2.2" width="3.2" height="10" rx="1"/></svg>',
    matrix: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="2" y="2" width="5" height="5" rx="1.2"/><rect x="9" y="2" width="5" height="5" rx="1.2"/><rect x="2" y="9" width="5" height="5" rx="1.2"/><rect x="9" y="9" width="5" height="5" rx="1.2"/></svg>',
    calendar: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><rect x="2" y="3" width="12" height="11" rx="2"/><path d="M2 6.5h12M5.3 1.8v2.6M10.7 1.8v2.6"/></svg>',
    timeline: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M4 2v12"/><circle cx="4" cy="4.2" r="1.4" fill="currentColor" stroke="none"/><circle cx="4" cy="8" r="1.4" fill="currentColor" stroke="none"/><circle cx="4" cy="11.8" r="1.4" fill="currentColor" stroke="none"/><path d="M6.8 4.2h6M6.8 8h4.5M6.8 11.8h5.5"/></svg>',
    gantt: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><rect x="2" y="3.2" width="6.4" height="2.4" rx="1" fill="currentColor" stroke="none"/><rect x="5.6" y="7" width="6.4" height="2.4" rx="1" fill="currentColor" stroke="none"/><rect x="8.2" y="10.8" width="5.4" height="2.4" rx="1" fill="currentColor" stroke="none"/><path d="M2 1.8v12.4" opacity="0.5"/></svg>',
    table: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="2" y="2.5" width="12" height="11" rx="1.6"/><path d="M2 6h12M2 9.5h12M6.2 6v7.5"/></svg>',
    week: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><rect x="1.8" y="2.8" width="12.4" height="10.4" rx="1.6"/><path d="M6 2.8v10.4M10 2.8v10.4M1.8 6.2h12.4"/></svg>',
};

export const TASK_VIEW_LABELS: Record<TaskViewMode, [string, string]> = {
    list: ["taskViewList", "列表"],
    kanban: ["taskViewKanban", "看板"],
    matrix: ["taskViewMatrix", "四象限"],
    calendar: ["taskViewCalendar", "日历"],
    timeline: ["taskViewTimeline", "时间线"],
    gantt: ["taskViewGantt", "甘特图"],
    table: ["taskViewTable", "表格"],
    week: ["taskViewWeek", "周视图"],
};

export const TASK_SORT_LABELS: Record<TaskSortKey, [string, string, string, string]> = {
    smart: ["taskSortSmart", "智能排序", "taskSortSmartHint", "默认顺序：未完成 → 逾期 → 截止日期 → 优先级"],
    due: ["taskSortDue", "截止日期", "taskSortDueHint", "按截止日期由早到晚，无日期排最后"],
    priority: ["taskSortPriority", "优先级", "taskSortPriorityHint", "按优先级高低排列"],
    status: ["taskSortStatus", "状态", "taskSortStatusHint", "待办 → 进行中 → 已完成 → 已取消"],
    project: ["taskSortProject", "项目", "taskSortProjectHint", "按所属项目名称排列，未归入项目排最后"],
    estimate: ["taskSortEstimate", "预计耗时", "taskSortEstimateHint", "按预计耗时由短到长，未填写排最后"],
    created: ["taskSortCreated", "创建日期", "taskSortCreatedHint", "按创建日期由新到旧"],
    title: ["taskSortTitle", "标题", "taskSortTitleHint", "按任务标题字母 / 拼音顺序"],
};

export const TASK_VIEW_SORT_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 2.2v11.4M2.6 4.6 5 2.2l2.4 2.4M11 13.8V2.4M8.6 11.4 11 13.8l2.4-2.4"/></svg>';
export const TASK_VIEW_GROUP_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2.2 4.2h3.1l1.1 1.4h7.4v7.2H2.2z"/><path d="M2.2 4.2V2.9h3l1 1.3"/></svg>';
export const TASK_VIEW_MANAGE_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="2.3"/><path d="M8 1.8v1.7M8 12.5v1.7M1.8 8h1.7M12.5 8h1.7M3.6 3.6l1.2 1.2M11.2 11.2l1.2 1.2M12.4 3.6l-1.2 1.2M4.8 11.2l-1.2 1.2"/></svg>';

export interface ViewBarTabView {
    mode: TaskViewMode;
    active: boolean;
    label: string;
    className: string;
    title: string;
    icon: string;
}

export interface ViewBarGroupOptionView {
    mode: TaskGroupMode;
    label: string;
    className: string;
    title: string;
    active: boolean;
}

export interface ViewBarDensityOptionView {
    key: TaskDensity;
    label: string;
    className: string;
    title: string;
    active: boolean;
}

export interface ViewBarManageItemView {
    mode: TaskViewMode;
    label: string;
    className: string;
    title: string;
    on: boolean;
    disabled: boolean;
    icon: string;
}

export interface ViewBarChainItemView {
    key: string;
    order: string;
    name: string;
    dirLabel: string;
    dirClass: string;
    dirTitle: string;
    upTitle: string;
    downTitle: string;
    removeTitle: string;
    upDisabled: boolean;
    downDisabled: boolean;
}

export interface ViewBarSortOptionView {
    key: TaskSortKey;
    action: string;
    className: string;
    role: string;
    title: string;
    check: string;
    label: string;
    hint: string;
    active: boolean;
}

export interface ViewBarView {
    switcherLabel: string;
    tabs: ViewBarTabView[];
    sharedHint: string;
    manageLabel: string;
    manageOpen: boolean;
    prefs: {
        groupLabel: string;
        groupIcon: string;
        groupOptions: ViewBarGroupOptionView[];
        sortButtonClass: string;
        sortExpanded: boolean;
        sortTitle: string;
        sortIcon: string;
        sortLabel: string;
        sortCount: string;
        dirClass: string;
        dirDisabled: boolean;
        dirTitle: string;
        dirLabel: string;
        densityLabel: string;
        densityOptions: ViewBarDensityOptionView[];
        panelVisible: boolean;
        toggleClass: string;
        toggleTitle: string;
        toggleLabel: string;
        summary: string;
        showReset: boolean;
        resetLabel: string;
        resetTitle: string;
    };
    manage: {
        title: string;
        sub: string;
        resetLabel: string;
        resetDisabled: boolean;
        items: ViewBarManageItemView[];
    };
    sortOpen: boolean;
    sort: {
        title: string;
        sub: string;
        closeTitle: string;
        chainLabel: string;
        chain: ViewBarChainItemView[];
        options: ViewBarSortOptionView[];
        foot: string;
    };
}

export interface ViewBarInput {
    enabled: TaskViewMode[];
    taskView: TaskViewMode;
    group: TaskGroupMode;
    criteria: TaskSortCriterion[];
    density: TaskDensity;
    viewManageOpen: boolean;
    sortMenuOpen: boolean;
    viewSettingsOpen: boolean;
    t: TFunc;
}

export function buildViewBarView(input: ViewBarInput): ViewBarView {
    const {enabled, taskView, group, criteria, density, viewManageOpen, sortMenuOpen, viewSettingsOpen, t} = input;
    const primary = criteria[0];
    const tabs: ViewBarTabView[] = enabled.map((mode) => {
        const [key, fallback] = TASK_VIEW_LABELS[mode];
        const label = t(key, fallback);
        return {
            mode,
            active: taskView === mode,
            label,
            className: `thb-viewswitch__btn${taskView === mode ? " is-active" : ""}`,
            title: label,
            icon: TASK_VIEW_ICONS[mode],
        };
    });

    const groupModes: TaskGroupMode[] = taskView === "week" ? ["day", "project", "none"] : ["project", "none"];
    const groupOptions: ViewBarGroupOptionView[] = groupModes.map((mode) => {
        const label = mode === "project"
            ? t("taskGroupProject", "按项目")
            : mode === "day"
                ? t("taskGroupDay", "按天")
                : t("taskGroupNone", "不分组");
        const title = mode === "project"
            ? t("taskGroupByProjectTitle", "按项目分类展示任务")
            : mode === "day"
                ? t("taskGroupByDayTitle", "按天分组：周一至周日每天一列（周视图）")
                : t("taskGroupNoneTitle", "不分组，平铺展示任务");
        return {
            mode,
            label,
            className: `thb-taskprefs__chip${group === mode ? " is-active" : ""}`,
            title,
            active: group === mode,
        };
    });

    let sortLabel: string;
    let sortName: string;
    if (criteria.length === 0 || !primary) {
        const smartName = t(TASK_SORT_LABELS.smart[0], TASK_SORT_LABELS.smart[1]);
        sortLabel = fmt(t("taskSortButton", "排序 · {name}"), {name: smartName});
        sortName = smartName;
    } else if (criteria.length === 1) {
        const def = TASK_SORT_LABELS[primary.key];
        const name = t(def[0], def[1]);
        sortLabel = fmt(t("taskSortButton", "排序 · {name}"), {name});
        sortName = name;
    } else {
        sortLabel = fmt(t("taskSortButtonMulti", "排序 · {count} 个条件"), {count: String(criteria.length)});
        sortName = fmt(t("viewSettingsMultiSummary", "{count} 个条件"), {count: String(criteria.length)});
    }

    const dir = primary?.dir ?? "asc";
    const dirDisabled = criteria.length === 0;
    const dirTitle = dirDisabled
        ? t("taskSortDirSmartHint", "智能排序无需切换方向，选择其它条件后可切换升序 / 降序")
        : fmt(t("taskSortDirTitle", "当前{dir}，点击切换"), {
            dir: dir === "asc" ? t("taskSortDirAsc", "升序") : t("taskSortDirDesc", "降序"),
        });
    const dirLabel = dir === "asc"
        ? `↑ ${t("taskSortDirAsc", "升序")}`
        : `↓ ${t("taskSortDirDesc", "降序")}`;

    const densityLabels: Record<TaskDensity, string> = {
        compact: t("taskDensityCompact", "紧凑"),
        standard: t("taskDensityStandard", "标准"),
        comfortable: t("taskDensityComfortable", "宽松"),
    };
    const densityOptions: ViewBarDensityOptionView[] = TASK_DENSITIES.map((key) => ({
        key,
        label: densityLabels[key],
        className: `thb-density__btn${density === key ? " is-active" : ""}`,
        title: key === "compact"
            ? t("taskDensityCompactHint", "更紧凑，一屏显示更多任务")
            : key === "comfortable"
                ? t("taskDensityComfortableHint", "更宽松，行距和留白更大")
                : t("taskDensityStandardHint", "标准密度，默认间距"),
        active: density === key,
    }));

    const groupLabel = group === "project"
        ? t("taskGroupProject", "按项目")
        : group === "day"
            ? t("taskGroupDay", "按天")
            : t("taskGroupNone", "不分组");
    const summary = `${groupLabel} · ${sortName} · ${densityLabels[density]}`;
    const panelVisible = viewSettingsOpen && !sortMenuOpen;

    const manageItems: ViewBarManageItemView[] = TASK_VIEW_MODES.map((mode) => {
        const [key, fallback] = TASK_VIEW_LABELS[mode];
        const label = t(key, fallback);
        const on = enabled.includes(mode);
        const lastOne = on && enabled.length <= 1;
        return {
            mode,
            label,
            className: `thb-viewmanage__item${on ? " is-on" : " is-off"}`,
            title: lastOne
                ? t("taskViewManageLast", "至少保留一个视图")
                : `${label} · ${on ? t("taskViewManageHide", "点击隐藏") : t("taskViewManageShow", "点击显示")}`,
            on,
            disabled: lastOne,
            icon: TASK_VIEW_ICONS[mode],
        };
    });

    const chain: ViewBarChainItemView[] = criteria.map((criterion, index) => {
        const def = TASK_SORT_LABELS[criterion.key];
        const title = fmt(t("taskSortDirTitle", "当前{dir}，点击切换"), {
            dir: criterion.dir === "asc" ? t("taskSortDirAsc", "升序") : t("taskSortDirDesc", "降序"),
        });
        return {
            key: criterion.key,
            order: String(index + 1),
            name: t(def[0], def[1]),
            dirLabel: criterion.dir === "asc" ? `↑ ${t("taskSortDirAsc", "升序")}` : `↓ ${t("taskSortDirDesc", "降序")}`,
            dirClass: `thb-sortmenu__chain-btn thb-sortmenu__chain-dir is-${criterion.dir}`,
            dirTitle: title,
            upTitle: t("taskSortMoveUp", "上移（优先比较）"),
            downTitle: t("taskSortMoveDown", "下移（后比较）"),
            removeTitle: t("taskSortRemove", "移除该排序条件"),
            upDisabled: index === 0,
            downDisabled: index === criteria.length - 1,
        };
    });

    const activeKeys = criteria.map((criterion) => criterion.key);
    const options: ViewBarSortOptionView[] = TASK_SORT_KEYS.map((key) => {
        const [labelKey, fallback, hintKey, hintFallback] = TASK_SORT_LABELS[key];
        const isSmart = key === "smart";
        const position = isSmart ? -1 : activeKeys.indexOf(key as TaskSortCriterion["key"]);
        const active = isSmart ? criteria.length === 0 : position >= 0;
        return {
            key,
            action: isSmart ? "task-sort-smart" : "task-sort-key",
            className: `thb-sortmenu__item${active ? " is-active" : ""}${isSmart ? " is-smart" : ""}`,
            role: isSmart ? "menuitemradio" : "menuitemcheckbox",
            title: !isSmart && active
                ? fmt(t("taskSortSelectedOrder", "已选为第 {n} 个排序条件，点击取消"), {n: String(position + 1)})
                : "",
            check: active ? (isSmart ? "✓" : String(position + 1)) : (isSmart ? "" : "＋"),
            label: t(labelKey, fallback),
            hint: t(hintKey, hintFallback),
            active,
        };
    });

    return {
        switcherLabel: t("taskViewSwitcher", "任务视图"),
        tabs,
        sharedHint: t("taskViewSharedHint", "同一份任务数据 · 实时同步"),
        manageLabel: t("taskViewManage", "管理视图"),
        manageOpen: viewManageOpen,
        prefs: {
            groupLabel: t("taskGroupLabel", "分类"),
            groupIcon: TASK_VIEW_GROUP_ICON,
            groupOptions,
            sortButtonClass: `thb-sortbtn${sortMenuOpen ? " is-open" : ""}${criteria.length > 1 ? " is-multi" : ""}`,
            sortExpanded: sortMenuOpen,
            sortTitle: t("taskSortToggleTitle", "选择排序条件（可多选，按顺序依次比较）"),
            sortIcon: TASK_VIEW_SORT_ICON,
            sortLabel,
            sortCount: criteria.length > 1 ? String(criteria.length) : "",
            dirClass: `thb-sortdir${dirDisabled ? " is-disabled" : ""}`,
            dirDisabled,
            dirTitle,
            dirLabel,
            densityLabel: t("taskDensityLabel", "显示密度"),
            densityOptions,
            panelVisible,
            toggleClass: `thb-vsetbtn${panelVisible ? " is-open" : ""}`,
            toggleTitle: fmt(t("viewSettingsTitle", "视图设置：{summary}"), {summary}),
            toggleLabel: t("viewSettingsButton", "视图设置"),
            summary,
            showReset: group !== DEFAULT_TASK_GROUP_MODE || criteria.length > 0 || density !== DEFAULT_TASK_DENSITY,
            resetLabel: t("taskSortReset", "重置"),
            resetTitle: t("taskPrefsResetHint", "恢复默认：按项目分类 · 智能排序 · 标准密度"),
        },
        manage: {
            title: t("taskViewManageTitle", "显示的视图"),
            sub: t("taskViewManageHint", "关闭后立即从切换条隐藏 · 至少保留 1 个"),
            resetLabel: t("taskViewManageReset", "恢复全部"),
            resetDisabled: enabled.length >= TASK_VIEW_MODES.length,
            items: manageItems,
        },
        sortOpen: sortMenuOpen,
        sort: {
            title: t("taskSortMenuTitle", "排序条件"),
            sub: t("taskSortMenuHint", "所有任务视图共用同一排序 · 切换后立即生效"),
            closeTitle: t("close", "关闭"),
            chainLabel: t("taskSortChainLabel", "已选排序顺序（依次比较）"),
            chain,
            options,
            foot: t(
                "taskSortMenuFoot",
                "可多选排序条件：按编号 1、2、3 依次比较，全部相同时按智能顺序排列；再次点击已选条件可取消。",
            ),
        },
    };
}
