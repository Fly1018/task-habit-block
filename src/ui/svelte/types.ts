import type {TFunc} from "../labels";

export type StatKind = "pending" | "overdue" | "habits" | "streak";

export interface StatCard {
    kind: StatKind;
    value: string;
    label: string;
    title: string;
    alert?: boolean;
}

export interface SummaryProps {
    cards: StatCard[];
}

export interface MainTabItem {
    key: "today" | "tasks" | "habits" | "review";
    label: string;
    count?: number;
    active: boolean;
}

export interface TabsProps {
    tabs: MainTabItem[];
}

export interface SubTabItem {
    key: string;
    label: string;
    count?: number;
    active: boolean;
}

export interface SubTabsProps {
    tabs: SubTabItem[];
}

export interface SavedFilterView {
    id: string;
    name: string;
    title: string;
}

export interface FiltersCallbacks {
    onStatus: (status: "open" | "all" | "done" | "cancelled") => void;
    onDue: (due: "all" | "today" | "overdue" | "week" | "custom") => void;
    onCustomFrom: (value: string) => void;
    onCustomTo: (value: string) => void;
    onSearch: (value: string) => void;
}

export interface FiltersProps {
    visible: boolean;
    showTaskFilters: boolean;
    status: string;
    weekPresetActive: boolean;
    due: string;
    customVisible: boolean;
    customFrom: string;
    customTo: string;
    query: string;
    savedVisible: boolean;
    savedFilters: SavedFilterView[];
    saveOpen: boolean;
    t: TFunc;
    callbacks: FiltersCallbacks;
}

export interface BulkProps {
    visible: boolean;
    selectedCount: number;
    allSelected: boolean;
    someSelected: boolean;
    disabled: boolean;
    menu: "postpone" | "priority" | null;
    t: TFunc;
}
