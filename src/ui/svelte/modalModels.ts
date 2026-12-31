export interface ConfirmDeleteView {
    panelClass: string;
    title: string;
    message: string;
    closeTitle: string;
    cancelLabel: string;
    confirmLabel: string;
    submitting: boolean;
    submittingLabel: string;
}

export interface PostponeCustomView {
    title: string;
    hint: string;
    dateLabel: string;
    dateValue: string;
    closeTitle: string;
    cancelLabel: string;
    confirmLabel: string;
}
