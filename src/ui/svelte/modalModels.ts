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

export interface BackfillQuickDateView {
    date: string;
    dateShort: string;
    weekday: string;
    title: string;
}

export interface BackfillModalView {
    title: string;
    hint: string;
    dateLabel: string;
    dateValue: string;
    quickLabel: string;
    quickEmpty: string;
    quickDates: BackfillQuickDateView[];
    minDate: string;
    maxDate: string;
    rangeError: string;
    closeTitle: string;
    cancelLabel: string;
    confirmLabel: string;
}
