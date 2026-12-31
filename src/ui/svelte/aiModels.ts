import {fmt, minutesText, type TFunc} from "../labels";
import type {TriageSuggestion} from "../../core/insights";
import {renderMarkdown} from "../markdown";
import type {ExtHost} from "../dashboardExt";

export interface AiPeriodOptionView {
    days: number;
    label: string;
    className: string;
}

export interface AiSuggestionView {
    index: number;
    title: string;
    reason: string;
    change: string;
    showApply: boolean;
}

export interface AiViewModel {
    title: string;
    desc: string;
    urlLabel: string;
    urlValue: string;
    modelLabel: string;
    modelValue: string;
    keyLabel: string;
    keyValue: string;
    keyPlaceholder: string;
    saveConfigLabel: string;
    keyHint: string;
    triageLabel: string;
    reviewLabel: string;
    busy: boolean;
    periodLabel: string;
    periodDays: number;
    periodOptions: AiPeriodOptionView[];
    busyText: string;
    errorText: string;
    showError: boolean;
    showTriage: boolean;
    triageTitle: string;
    triageSourceLabel: string;
    triageSourceAi: boolean;
    applyAllLabel: string;
    applyLabel: string;
    suggestions: AiSuggestionView[];
    showReview: boolean;
    reviewTitle: string;
    reviewSourceLabel: string;
    reviewSourceAi: boolean;
    copyLabel: string;
    reviewHtml: string;
    showEmpty: boolean;
    emptyText: string;
}

const PERIOD_DAYS = [7, 30, 90] as const;

const periodText = (days: number, t: TFunc): string => {
    if (days === 30) {
        return t("range30", "近 30 天");
    }
    if (days === 90) {
        return t("range90", "近 90 天");
    }
    return t("range7", "近 7 天");
};

const triageChangeText = (item: TriageSuggestion, t: TFunc): string => {
    if (item.field === "priority") {
        const value = Number(item.value);
        const label = value === 3 ? t("priorityHigh", "高") : value === 2 ? t("priorityMedium", "中") : t("priorityLow", "低");
        return fmt(t("aiChangePriority", "优先级 → {value}"), {value: label});
    }
    if (item.field === "due") {
        return fmt(t("aiChangeDue", "截止日 → {value}"), {value: String(item.value ?? "")});
    }
    if (item.field === "estimate") {
        return fmt(t("aiChangeEstimate", "预计耗时 → {value}"), {value: minutesText(Number(item.value), t)});
    }
    return t("aiNoteLabel", "拆分建议");
};

export function buildAiViewModel(host: ExtHost): AiViewModel {
    const {t, settings, aiState: state} = host;
    const periodDays = [7, 30, 90].includes(state.reviewPeriodDays) ? state.reviewPeriodDays : 7;
    const reviewSourceAi = state.reviewSource === "ai";
    const reviewSourceLabel = reviewSourceAi
        ? "AI"
        : state.reviewSource === "fallback"
            ? t("aiLocalFallback", "本地分析（AI 调用失败）")
            : t("aiLocal", "本地规则");
    const busyText = state.busyKind === "triage"
        ? t("aiTriaging", "正在整理任务…")
        : t("aiReviewing", "正在生成复盘…");
    const showTriage = state.suggestions.length > 0;
    const showReview = Boolean(state.review);
    return {
        title: `🤖 ${t("aiTitle", "AI 任务整理与复盘")}`,
        desc: t("aiDesc", "可接入任意 OpenAI 兼容接口（OpenAI / DeepSeek / 硅基流动等）；未填写 API Key 时使用本地规则分析，不上传数据。"),
        urlLabel: t("aiUrl", "接口地址"),
        urlValue: settings.ai.url,
        modelLabel: t("aiModel", "模型"),
        modelValue: settings.ai.model,
        keyLabel: t("aiKey", "API Key"),
        keyValue: "",
        keyPlaceholder: settings.ai.apiKey
            ? t("aiKeySaved", "已保存（留空保持不变）")
            : t("aiKeyPlaceholder", "sk-..."),
        saveConfigLabel: `💾 ${t("aiSaveConfig", "保存配置")}`,
        keyHint: t("aiKeyHint", "密钥仅保存在本地插件设置中"),
        triageLabel: `✨ ${t("aiTriage", "整理任务")}`,
        reviewLabel: `📝 ${t("aiReview", "生成复盘")}`,
        busy: Boolean(state.busyKind),
        periodLabel: periodText(periodDays, t),
        periodDays,
        periodOptions: PERIOD_DAYS.map((days) => ({
            days,
            label: periodText(days, t),
            className: `thb-ai__period-item${days === periodDays ? " is-active" : ""}`,
        })),
        busyText,
        errorText: state.error ? `⚠️ ${state.error}` : "",
        showError: Boolean(state.error),
        showTriage,
        triageTitle: `✨ ${state.triageTitle || t("aiTriageResult", "整理建议")}`,
        triageSourceLabel: state.triageSource === "ai" ? "AI" : t("aiLocal", "本地规则"),
        triageSourceAi: state.triageSource === "ai",
        applyAllLabel: `✓ ${t("aiApplyAll", "全部应用")}`,
        applyLabel: `✓ ${t("aiApply", "应用")}`,
        suggestions: state.suggestions.map((item, index) => ({
            index,
            title: item.title,
            reason: item.reason,
            change: triageChangeText(item, t),
            showApply: item.field !== "note",
        })),
        showReview,
        reviewTitle: `📝 ${t("aiReviewResult", "复盘报告")}`,
        reviewSourceLabel,
        reviewSourceAi,
        copyLabel: `📋 ${t("copy", "复制")}`,
        reviewHtml: state.review ? renderMarkdown(state.review).outerHTML : "",
        showEmpty: !state.busyKind && state.suggestions.length === 0 && !state.review && !state.error,
        emptyText: t("aiEmptyHint", "点击「整理任务」生成可一键应用的调整建议，或点击「生成复盘」输出一份阶段复盘。"),
    };
}
