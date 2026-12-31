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
