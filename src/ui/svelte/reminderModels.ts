export interface ReminderNotice {
    key: string;
    kind: "daily" | "task";
    title: string;
    body: string;
}
