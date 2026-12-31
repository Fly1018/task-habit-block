import type {ISODate} from "../core/date";
import {isTaskPending} from "../core/actions";
import type {ThRepeat} from "../core/model";
import type {TriageSuggestion} from "../core/insights";
import {
    type ReportConfig,
    type ReportMetric,
    type ReportResult,
} from "../core/report";
import {cloudEndpoint, isCloudCredentialReady, s3ObjectBase} from "../core/cloud";
import type {IcsCloudProvider, IcsStorageProvider} from "../core/cloud";
import type {IcsFeedStatus} from "../core/ics";
import {
    formatPomodoroClock,
    phaseIsBreak,
    pomodoroProgress,
    pomodoroRemaining,
    type PomodoroState,
} from "../core/pomodoro";
import {
    OPEN_ACTIONS,
    OPEN_ACTION_NAMES,
    type OpenAction,
    type OpenApiHealth,
} from "../core/openapi";
import {
    ICS_AUTO_UPLOAD_INTERVAL_OPTIONS,
    type PluginSettings,
} from "../core/settings";
import type {DashboardRow} from "./dashboard";
import {
    fmt,
    minutesText,
    percentText,
    priorityText,
    type TFunc,
} from "./labels";

export interface AIState {
    suggestions: TriageSuggestion[];
    triageSource?: "ai" | "local";
    triageTitle?: string;
    review: string;
    reviewSource?: "ai" | "local" | "fallback";
    reviewPeriodDays: number;
    busyKind?: "triage" | "review";
    error?: string;
}

export const defaultAIState = (): AIState => ({
    suggestions: [],
    review: "",
    reviewPeriodDays: 7,
});

export interface IcsUiState {
    status?: IcsFeedStatus;
    loaded: boolean;
    busy: boolean;
    error?: string;
}

export const defaultIcsUiState = (): IcsUiState => ({
    loaded: false,
    busy: false,
});

export interface OpenApiUiState {
    status?: OpenApiHealth;
    loaded: boolean;
    loading: boolean;
    error?: string;
}

export const defaultOpenApiUiState = (): OpenApiUiState => ({
    loaded: false,
    loading: false,
});

export interface ExtHost {
    t: TFunc;
    today: ISODate;
    rows: DashboardRow[];
    settings: PluginSettings;
    aiState: AIState;
    icsState: IcsUiState;
    openApiState: OpenApiUiState;
    pomodoroState: PomodoroState;
    pomodoroSelectedTaskId?: string;
    pomodoroSelectedSubtaskId?: string;
    activeReportId?: string;
    todayPickerOpen: boolean;
    weekOffset: number;
    quickAddKind: "task" | "habit";
    quickPrefillDate?: string;
    quickEditRow?: DashboardRow;
    checkButton(row: DashboardRow, title: string, disabled?: boolean): HTMLButtonElement;
    sourceButton(row: DashboardRow): HTMLElement;
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K];
export function el(tag: string, className?: string, text?: string): HTMLElement;
export function el(tag: string, className = "", text = ""): HTMLElement {
    const node = document.createElement(tag);
    if (className) {
        node.className = className;
    }
    if (text) {
        node.textContent = text;
    }
    return node;
}

export const badge = (extra: string, text: string, title = ""): HTMLSpanElement => {
    const node = document.createElement("span");
    node.className = `thb-badge${extra ? ` ${extra}` : ""}`;
    node.textContent = text;
    if (title) {
        node.title = title;
    }
    return node;
};

const sectionHeader = (title: string, count?: number, extra?: HTMLElement): HTMLElement => {
    const head = el("div", "thb-section__head");
    const left = el("div", "thb-section__title");
    left.append(document.createTextNode(title));
    if (count !== undefined) {
        left.append(el("span", "thb-section__count", String(count)));
    }
    head.append(left);
    if (extra) {
        head.append(extra);
    }
    return head;
};

/* ------------------------------------------------------------------ */
/* 今日视图                                                            */
/* ------------------------------------------------------------------ */

const sortFocusCandidates = (rows: DashboardRow[], today: ISODate): DashboardRow[] =>
    [...rows]
        .filter((row) => row.data.kind === "task" && isTaskPending(row.data, today))
        .sort((a, b) => {
            const oa = a.data.due && a.data.due < today ? 1 : 0;
            const ob = b.data.due && b.data.due < today ? 1 : 0;
            if (ob !== oa) {
                return ob - oa;
            }
            const pa = a.data.priority ?? 0;
            const pb = b.data.priority ?? 0;
            if (pb !== pa) {
                return pb - pa;
            }
            const da = a.data.due || "9999-12-31";
            const db = b.data.due || "9999-12-31";
            return da.localeCompare(db);
        });

/* ------------------------------------------------------------------ */
/* 统计 / 报告视图                                                     */
/* ------------------------------------------------------------------ */

export const METRIC_LABEL: Record<ReportMetric, [string, string]> = {
    count: ["count", "数量"],
    done: ["done", "已完成"],
    pending: ["pending", "待办"],
    overdue: ["overdue", "逾期"],
    minutes: ["minutes", "待办预计耗时"],
    checkins: ["checkins", "打卡次数"],
    rate: ["rate", "完成率"],
    streak: ["streak", "最长连续"],
};

export const metricText = (t: TFunc, metric: ReportMetric, value: number): string => {
    if (metric === "rate") {
        return percentText(value);
    }
    if (metric === "minutes") {
        return minutesText(value, t) || "0";
    }
    return String(value);
};

const reportGroupLabel = (label: string, config: ReportConfig, t: TFunc): string => {
    if (label === "__all__") {
        return t("reportGroupAll", "全部");
    }
    if (label === "__untagged__") {
        return t("reportGroupUntagged", "未分类");
    }
    if (config.groupBy === "priority") {
        return Number(label) === 0 ? t("priorityNone", "无优先级") : priorityText(Number(label), t);
    }
    if (config.groupBy === "tag") {
        return `#${label}`;
    }
    return label;
};

export const reportToMarkdown = (host: ExtHost, config: ReportConfig, result: ReportResult): string => {
    const {t} = host;
    const head = `| ${[t("reportGroupCol", "分组"), ...result.columns.map((m) => t(METRIC_LABEL[m][0], METRIC_LABEL[m][1]))].join(" | ")} |`;
    const sep = `| ${["---", ...result.columns.map(() => "---")].join(" | ")} |`;
    const lines = [
        `# ${config.name || t("reportUntitled", "未命名报表")}`,
        "",
        head,
        sep,
        ...result.rows.map((row) => `| ${[reportGroupLabel(row.label, config, t), ...result.columns.map((m) => metricText(t, m, row.values[m]))].join(" | ")} |`),
    ];
    return lines.join("\n");
};

/* ------------------------------------------------------------------ */
/* AI 视图                                                             */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* ICS 手机日历订阅                                                    */
/* ------------------------------------------------------------------ */

const pad2 = (value: number): string => String(value).padStart(2, "0");

const formatIcsUpdatedAt = (ms: number | undefined, neverText: string): string => {
    if (!ms) {
        return neverText;
    }
    const date = new Date(ms);
    return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
};

export interface BuildIcsOptions {
    /** v0.26：放入统一设置弹窗时使用更紧凑的标题与可折叠说明 */
    compact?: boolean;
}

export const buildIcs = (host: ExtHost, options: BuildIcsOptions = {}): HTMLElement => {
    const {t, settings, icsState} = host;
    const compact = options.compact === true;
    const ics = settings.ics;
    const cloud = ics.cloud;
    const status = icsState.status;
    const wrap = el("div", `thb-ics${compact ? " thb-ics--compact" : ""}`);
    const activeMode = cloud.provider;
    const activeService = cloud.customService;
    const builtin = status?.builtinS3;
    const cloudReady = status
        ? status.cloudConfigured
        : activeMode === "builtin"
            ? Boolean(builtin?.configured)
            : isCloudCredentialReady(activeService, cloud[activeService]);
    const providerLabel = (mode: IcsStorageProvider, service: IcsCloudProvider): string => mode === "builtin"
        ? t("icsProviderBuiltin", "思源内置 S3")
        : service === "aliyun"
            ? t("icsProviderAliyun", "阿里云 OSS")
            : service === "tencent"
                ? t("icsProviderTencent", "腾讯云 COS")
                : t("icsProviderS3", "S3 兼容存储");

    // 顶部概览（保留摘要卡）
    const hero = el("section", "thb-section thb-ics-hero");
    const heroHead = el("div", "thb-ics-hero__head");
    const heroLeft = el("div", "thb-ics-hero__copy");
    heroLeft.append(el(
        "div",
        "thb-ics-hero__eyebrow",
        compact ? `☁️ ${t("icsSettingsEyebrow", "手机日历订阅（ICS）")}` : `☁️ ${t("icsEyebrow", "ICS 手机日历订阅 · 云存储")}`,
    ));
    heroLeft.append(el(
        "div",
        "thb-ics-hero__title",
        compact ? t("icsSettingsTitle", "手机日历订阅（ICS）") : t("icsTitle", "把任务与习惯装进手机日历"),
    ));
    heroLeft.append(el(
        "div",
        "thb-ics-hero__desc",
        compact
            ? t("icsSettingsDesc", "生成 .ics 并上传到思源内置 S3 或自定义云存储，手机在任意网络都能订阅；任务截止与习惯打卡都会带提前提醒。")
            : t("icsDesc", "生成标准 .ics 并上传到思源内置 S3（推荐）或自定义云存储，手机在任意网络都能订阅；任务截止与习惯打卡都会带提前提醒。"),
    ));
    const hasError = Boolean(icsState.error || status?.error);
    let badgeText: string;
    if (status?.link) {
        badgeText = cloudReady
            ? `☁️ ${fmt(t("icsCloudUploadedBadge", "已上传 · {provider}"), {provider: providerLabel(activeMode, activeService)})}`
            : t("icsLive", "订阅已生成");
    } else if (cloudReady) {
        badgeText = hasError ? t("icsCloudUploadFailedBadge", "上传失败") : t("icsCloudUploading", "等待上传…");
    } else {
        badgeText = activeMode === "builtin" ? t("icsBuiltinPending", "等待配置思源 S3") : t("icsCloudPending", "等待配置云存储");
    }
    const liveBadge = el("span", `thb-ics-hero__badge${status?.link ? " is-live" : ""}`, badgeText);
    heroHead.append(heroLeft, liveBadge);
    hero.append(heroHead);
    const facts = el("div", "thb-ics-facts");
    const fact = (label: string, value: string, extraClass = ""): HTMLElement => {
        const box = el("div", `thb-ics-fact${extraClass ? ` ${extraClass}` : ""}`);
        box.append(el("div", "thb-ics-fact__value", value), el("div", "thb-ics-fact__label", label));
        return box;
    };
    facts.append(
        fact(t("icsFactEvents", "事件总数"), String(status?.eventCount ?? 0)),
        fact(t("icsFactTasks", "任务提醒"), String(status?.taskCount ?? 0), "is-task"),
        fact(t("icsFactHabits", "习惯提醒"), String(status?.habitCount ?? 0), "is-habit"),
        fact(t("icsFactUpdated", "最近生成"), formatIcsUpdatedAt(status?.updatedAt, t("icsNever", "尚未生成"))),
    );
    hero.append(facts);
    wrap.append(hero);

    const field = (label: string, control: HTMLElement, hint = ""): HTMLElement => {
        const row = el("label", "thb-ics-field");
        row.append(el("span", "thb-ics-field__label", label), control);
        if (hint) {
            row.append(el("span", "thb-ics-field__hint", hint));
        }
        return row;
    };

    // 云存储上传
    const cloudCard = el("section", "thb-section thb-ics-card thb-ics-cloud-card");
    cloudCard.append(sectionHeader(`☁️ ${t("icsCloudTitle", "云存储上传")}`));
    cloudCard.append(el("div", "thb-section__hint", t("icsCloudDesc", "订阅文件通过思源内核上传到对象存储，生成公网 HTTPS 订阅链接；手机不在同一 Wi-Fi 也能订阅。")));

    const providerField = el("label", "thb-ics-field thb-ics-field--wide");
    providerField.append(el("span", "thb-ics-field__label", t("icsCloudProvider", "存储服务")));
    const providerSelect = document.createElement("select");
    providerSelect.className = "b3-select thb-select";
    providerSelect.dataset.icsField = "cloudProvider";
    const providerOptions: [IcsStorageProvider, string][] = [
        ["builtin", t("icsProviderOptionBuiltin", "思源内置 S3（推荐）")],
        ["custom", t("icsProviderOptionCustom", "自定义云存储")],
    ];
    for (const [value, label] of providerOptions) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = label;
        providerSelect.append(option);
    }
    providerSelect.value = activeMode;
    providerField.append(providerSelect);
    providerField.append(el("span", "thb-ics-field__hint", t("icsCloudProviderHint", "思源内置 S3 直接复用当前工作空间的 S3 同步配置，无需重复填写密钥；自定义云存储支持阿里云 OSS、腾讯云 COS 与 S3 兼容服务。")));
    cloudCard.append(providerField);

    /* ---------- 模式 A：思源内置 S3（只读脱敏摘要） ---------- */
    const builtinPanel = el("div", "thb-ics-cloud-panel thb-ics-builtin-panel");
    builtinPanel.dataset.cloudPanel = "builtin";
    if (!builtin || !builtin.loaded) {
        const loading = el("div", "thb-ics-s3-loading");
        loading.append(el("span", "thb-spinner"), document.createTextNode(t("icsBuiltinLoading", "正在读取思源 S3 配置…")));
        builtinPanel.append(loading);
    } else if (builtin.configured) {
        const box = el("div", "thb-ics-s3-summary");
        box.dataset.s3State = "ready";
        const boxHead = el("div", "thb-ics-s3-summary__head");
        const statusPill = el("span", "thb-ics-s3-status is-ready");
        statusPill.append(el("span", "thb-ics-s3-status__dot"), el("span", "", t("icsBuiltinStatusReady", "已读取思源 S3 配置")));
        boxHead.append(statusPill, el("span", "thb-ics-s3-readonly", t("icsBuiltinReadOnly", "只读摘要")));
        const grid = el("div", "thb-ics-s3-grid");
        const s3Row = (label: string, value: string): HTMLElement => {
            const row = el("div", "thb-ics-s3-row");
            row.append(el("span", "thb-ics-s3-row__label", label), el("span", "thb-ics-s3-row__value", value));
            return row;
        };
        const credText = builtin.accessKeyHint
            ? fmt(t("icsBuiltinCredValue", "AccessKey {key} · Secret 已隐藏"), {key: builtin.accessKeyHint})
            : t("icsBuiltinCredHidden", "AccessKey / Secret 已配置（已隐藏）");
        grid.append(
            s3Row(t("icsCloudBucket", "Bucket"), builtin.bucket || "—"),
            s3Row(t("icsCloudEndpoint", "Endpoint"), builtin.endpoint || "—"),
            s3Row(t("icsCloudRegion", "Region"), builtin.region || "—"),
            s3Row(t("icsBuiltinCredentials", "凭证"), credText),
        );
        box.append(boxHead, grid, el("div", "thb-ics-s3-note", t("icsBuiltinReuseNote", "直接复用当前工作空间的 S3 同步配置，插件不重复保存密钥；Secret 不会显示在界面上。修改思源 S3 配置后，点「立即刷新」即可重新读取。")));
        builtinPanel.append(box);
    } else {
        const warn = el("div", "thb-ics-s3-warning");
        warn.dataset.s3State = "missing";
        warn.append(
            el("div", "thb-ics-s3-warning__title", `⚠️ ${t("icsBuiltinStatusMissing", "尚未配置思源 S3 同步")}`),
            el("div", "thb-ics-s3-warning__text", t("icsBuiltinNotConfigured", "当前思源工作空间尚未配置 S3 同步。请到 思源 设置 → 云端同步 → 云端存储服务 选择 S3，填写 Endpoint、Bucket、Region、AccessKey、SecretKey 并保存；回到这里点下方按钮重新读取，再保存并上传订阅。")),
        );
        const actions = el("div", "thb-ics-s3-warning__actions");
        const reloadBtn = el("button", "thb-btn thb-btn--soft", `🔄 ${t("icsRefreshS3", "重新读取思源 S3 配置")}`);
        reloadBtn.type = "button";
        reloadBtn.dataset.action = "ics-reload-s3";
        reloadBtn.disabled = icsState.busy;
        actions.append(reloadBtn);
        warn.append(actions, el("div", "thb-ics-field__hint", t("icsBuiltinRefreshHint", "思源尚未配置 S3 时不会报错，也不会生成订阅链接；配置完成后重新读取即可生效。")));
        builtinPanel.append(warn);
    }
    cloudCard.append(builtinPanel);

    /* ---------- 模式 B：自定义云存储（阿里云 OSS / 腾讯云 COS / S3 兼容） ---------- */
    const customPanel = el("div", "thb-ics-cloud-panel thb-ics-custom-panel");
    customPanel.dataset.cloudPanel = "custom";
    const serviceField = el("label", "thb-ics-field thb-ics-field--wide");
    serviceField.append(el("span", "thb-ics-field__label", t("icsCloudService", "服务类型")));
    const serviceSelect = document.createElement("select");
    serviceSelect.className = "b3-select thb-select";
    serviceSelect.dataset.icsField = "cloudService";
    const serviceOptions: [IcsCloudProvider, string][] = [
        ["aliyun", t("icsCloudServiceAliyun", "阿里云 OSS")],
        ["tencent", t("icsCloudServiceTencent", "腾讯云 COS")],
        ["s3", t("icsCloudServiceS3", "S3 兼容（AWS S3 / R2 / MinIO 等）")],
    ];
    for (const [value, label] of serviceOptions) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = label;
        serviceSelect.append(option);
    }
    serviceSelect.value = activeService;
    const serviceHint = el("span", "thb-ics-field__hint", "");
    serviceField.append(serviceSelect, serviceHint);
    customPanel.append(serviceField);

    const credentialPanel = (provider: IcsCloudProvider): HTMLElement => {
        const panel = el("div", "thb-ics-cloud-panel thb-ics-service-panel");
        panel.dataset.cloudServicePanel = provider;
        const cred = cloud[provider];
        const prefix = provider === "aliyun" ? "Aliyun" : provider === "tencent" ? "Tencent" : "S3";
        const grid = el("div", "thb-ics-grid thb-ics-grid--creds");
        const keyId = document.createElement("input");
        keyId.type = "text";
        keyId.className = "b3-text-field thb-input";
        keyId.dataset.icsField = `cloud${prefix}KeyId`;
        keyId.value = cred.accessKeyId;
        keyId.placeholder = provider === "aliyun"
            ? "LTAI..."
            : provider === "tencent"
                ? "AKID..."
                : "AKIA... 或兼容服务 Access Key";
        keyId.autocomplete = "off";
        keyId.spellcheck = false;

        const secret = document.createElement("input");
        secret.type = "password";
        secret.className = "b3-text-field thb-input";
        secret.dataset.icsField = `cloud${prefix}Secret`;
        secret.value = "";
        secret.placeholder = cred.secretKey
            ? t("icsCloudSecretSaved", "已保存，留空保持不变")
            : t("icsCloudSecretPlaceholder", "仅保存在本机插件设置中");
        secret.autocomplete = "new-password";
        secret.spellcheck = false;

        const bucket = document.createElement("input");
        bucket.type = "text";
        bucket.className = "b3-text-field thb-input";
        bucket.dataset.icsField = `cloud${prefix}Bucket`;
        bucket.value = cred.bucket;
        bucket.placeholder = provider === "tencent" ? "examplebucket-1250000000" : "my-bucket";
        bucket.autocomplete = "off";
        bucket.spellcheck = false;

        const region = document.createElement("input");
        region.type = "text";
        region.className = "b3-text-field thb-input";
        region.dataset.icsField = `cloud${prefix}Region`;
        region.value = cred.region;
        region.placeholder = provider === "aliyun" ? "cn-hangzhou" : provider === "tencent" ? "ap-shanghai" : "us-east-1";
        region.autocomplete = "off";
        region.spellcheck = false;

        const fields: HTMLElement[] = [
            field(t("icsCloudKeyId", "AccessKey ID"), keyId),
            field(
                t("icsCloudSecret", "AccessKey Secret"),
                secret,
                t("icsCloudSecretHint", "仅保存在当前思源工作空间的插件设置中，不会写入笔记正文。"),
            ),
            field(
                t("icsCloudBucket", "Bucket"),
                bucket,
                provider === "aliyun"
                    ? t("icsCloudBucketHintAliyun", "存储桶名称，如 my-bucket")
                    : provider === "tencent"
                        ? t("icsCloudBucketHintTencent", "存储桶名称（含 APPID），如 examplebucket-1250000000")
                        : t("icsCloudBucketHintS3", "存储桶名称，如 my-bucket"),
            ),
            field(
                t("icsCloudRegion", "Region"),
                region,
                provider === "aliyun"
                    ? t("icsCloudRegionHintAliyun", "如 cn-hangzhou（自动拼 oss-cn-hangzhou.aliyuncs.com）")
                    : provider === "tencent"
                        ? t("icsCloudRegionHintTencent", "如 ap-shanghai（自动拼 cos.ap-shanghai.myqcloud.com）")
                        : t("icsCloudRegionHintS3", "如 us-east-1；部分 S3 兼容服务可用 auto"),
            ),
        ];
        if (provider === "s3") {
            const endpoint = document.createElement("input");
            endpoint.type = "text";
            endpoint.className = "b3-text-field thb-input";
            endpoint.dataset.icsField = "cloudS3Endpoint";
            endpoint.value = cred.endpoint ?? "";
            endpoint.placeholder = "https://s3.us-east-1.amazonaws.com";
            endpoint.autocomplete = "off";
            endpoint.spellcheck = false;
            const endpointField = field(
                t("icsCloudEndpoint", "Endpoint"),
                endpoint,
                t("icsCloudEndpointHint", "S3 兼容服务地址，如 https://s3.us-east-1.amazonaws.com、R2 或 MinIO 地址。"),
            );
            endpointField.classList.add("thb-ics-field--wide");
            fields.push(endpointField);
        }
        grid.append(...fields);
        panel.append(grid);
        const noteText = provider === "aliyun"
            ? t("icsCloudNoteAliyun", "建议使用只有目标 Bucket 写权限的 RAM 子账号；需要公共读时保持下方「上传时设为公共读」开启，若存储桶开启了「阻止公共访问」，请关闭该开关并改用存储桶策略或 CDN 提供公网读。")
            : provider === "tencent"
                ? t("icsCloudNoteTencent", "建议使用只有目标 Bucket 写权限的 CAM 子账号；需要公共读时保持下方「上传时设为公共读」开启，若存储桶禁止公共读 ACL，请关闭该开关并改用存储桶策略或 CDN 提供公网读。")
                : t("icsCloudNoteS3", "建议使用只有目标 Bucket 读写权限的 AccessKey；开启「上传时设为公共读」会在对象上写入 x-amz-acl: public-read，若服务不支持 ACL 或已通过存储桶策略公开读，可关闭该开关。");
        const securityText = `🛡️ ${t("icsCloudSecurityNote", "AccessKey / SecretKey 只保存在当前思源工作空间的插件设置，不会写入笔记正文；建议使用仅拥有该 Bucket 写权限的子账号，不要使用主账号密钥。")}`;
        const noteBody = el("div", "thb-ics-cloud-note");
        noteBody.append(el("p", "", noteText), el("p", "", securityText));
        if (compact) {
            const fold = el("details", "thb-settings-fold thb-settings-fold--note thb-ics-service-note");
            fold.append(el("summary", "", t("icsCloudNoteSummary", "密钥与权限说明")), noteBody);
            panel.append(fold);
        } else {
            panel.append(noteBody);
        }
        return panel;
    };

    const servicePanels: HTMLElement[] = [
        credentialPanel("aliyun"),
        credentialPanel("tencent"),
        credentialPanel("s3"),
    ];
    customPanel.append(...servicePanels);
    cloudCard.append(customPanel);

    // 共用项：前缀、自定义访问域名、公共读
    const cloudShared = el("div", "thb-ics-cloud-shared");
    const sharedGrid = el("div", "thb-ics-grid thb-ics-grid--two");
    const prefixInput = document.createElement("input");
    prefixInput.type = "text";
    prefixInput.className = "b3-text-field thb-input";
    prefixInput.dataset.icsField = "cloudPrefix";
    prefixInput.value = cloud.prefix || "ics";
    prefixInput.placeholder = "ics";
    prefixInput.autocomplete = "off";
    prefixInput.spellcheck = false;

    const publicBaseInput = document.createElement("input");
    publicBaseInput.type = "text";
    publicBaseInput.className = "b3-text-field thb-input";
    publicBaseInput.dataset.icsField = "cloudPublicBase";
    publicBaseInput.value = cloud.publicBaseUrl;
    const updatePublicBasePlaceholder = (): void => {
        const mode = providerSelect.value as IcsStorageProvider;
        let base = "";
        if (mode === "builtin") {
            if (builtin?.configured) {
                base = s3ObjectBase({bucket: builtin.bucket, endpoint: builtin.endpoint, pathStyle: builtin.pathStyle});
            }
        } else {
            const service = serviceSelect.value as IcsCloudProvider;
            const prefix = service === "aliyun" ? "Aliyun" : service === "tencent" ? "Tencent" : "S3";
            const bucket = (cloudCard.querySelector(`[data-ics-field="cloud${prefix}Bucket"]`) as HTMLInputElement | null)?.value ?? "";
            const region = (cloudCard.querySelector(`[data-ics-field="cloud${prefix}Region"]`) as HTMLInputElement | null)?.value ?? "";
            const endpoint = service === "s3"
                ? (cloudCard.querySelector('[data-ics-field="cloudS3Endpoint"]') as HTMLInputElement | null)?.value ?? ""
                : "";
            const cred = {accessKeyId: "preview", secretKey: "preview", bucket, region, endpoint};
            if (isCloudCredentialReady(service, cred)) {
                base = service === "s3" ? s3ObjectBase(cred) : cloudEndpoint(service, bucket, region);
            }
        }
        publicBaseInput.placeholder = base
            ? fmt(t("icsCloudPublicBasePlaceholderAuto", "留空自动使用：{base}"), {base})
            : t("icsCloudPublicBasePlaceholder", "留空使用对象存储默认域名，如 https://cdn.example.com");
    };
    updatePublicBasePlaceholder();
    publicBaseInput.autocomplete = "off";
    publicBaseInput.spellcheck = false;

    sharedGrid.append(
        field(
            t("icsCloudPrefix", "对象键前缀"),
            prefixInput,
            t("icsCloudPrefixHint", "默认 ics；实际对象键为 <前缀>/task-habit-<令牌>.ics。"),
        ),
        field(
            t("icsCloudPublicBase", "自定义访问域名（可选）"),
            publicBaseInput,
            t("icsCloudPublicBaseHint", "绑定到存储桶根目录的 CDN / 自定义域名；留空自动使用对象存储默认域名。"),
        ),
    );
    cloudShared.append(sharedGrid);

    const cloudToggles = el("div", "thb-ics-toggles thb-ics-toggles--single");
    const publicReadRow = el("label", "thb-ics-toggle");
    const publicReadBox = document.createElement("input");
    publicReadBox.type = "checkbox";
    publicReadBox.dataset.icsField = "cloudPublicRead";
    publicReadBox.checked = cloud.publicRead;
    const publicReadCopy = el("span", "thb-ics-toggle__copy");
    publicReadCopy.append(
        el("span", "thb-ics-toggle__label", t("icsCloudPublicRead", "上传时设为公共读（public-read）")),
        el("span", "thb-ics-toggle__desc", t("icsCloudPublicReadDesc", "存储桶为私有读时开启；若桶/CDN 已公开可读或开启了阻止公共访问，可关闭。")),
    );
    publicReadRow.append(publicReadBox, publicReadCopy);
    cloudToggles.append(publicReadRow);
    cloudShared.append(cloudToggles);
    cloudCard.append(cloudShared);

    const serviceHints: Record<IcsCloudProvider, string> = {
        aliyun: t("icsCloudServiceHintAliyun", "自动拼接 https://<bucket>.oss-<region>.aliyuncs.com"),
        tencent: t("icsCloudServiceHintTencent", "自动拼接 https://<bucket>.cos.<region>.myqcloud.com"),
        s3: t("icsCloudServiceHintS3", "填写 Endpoint 与 Region，兼容 AWS S3、Cloudflare R2、MinIO 等"),
    };
    const syncServicePanels = (): void => {
        const active = serviceSelect.value as IcsCloudProvider;
        for (const panel of servicePanels) {
            panel.hidden = panel.dataset.cloudServicePanel !== active;
        }
        serviceHint.textContent = serviceHints[active] ?? "";
        updatePublicBasePlaceholder();
    };
    const syncProviderPanels = (): void => {
        const active = providerSelect.value as IcsStorageProvider;
        builtinPanel.hidden = active !== "builtin";
        customPanel.hidden = active !== "custom";
        syncServicePanels();
    };
    serviceSelect.addEventListener("change", syncServicePanels);
    providerSelect.addEventListener("change", syncProviderPanels);
    for (const name of ["cloudAliyunBucket", "cloudAliyunRegion", "cloudTencentBucket", "cloudTencentRegion", "cloudS3Bucket", "cloudS3Region", "cloudS3Endpoint"]) {
        cloudCard.querySelector(`[data-ics-field="${name}"]`)?.addEventListener("input", updatePublicBasePlaceholder);
    }
    syncProviderPanels();
    wrap.append(cloudCard);

    // 提醒设置
    const configCard = el("section", "thb-section thb-ics-card");
    configCard.append(sectionHeader(`⚙️ ${t("icsConfigTitle", "提醒设置")}`));
    configCard.append(el("div", "thb-section__hint", t("icsConfigDesc", "修改后点弹窗底部的「保存并上传订阅」，插件会立刻重写并上传订阅文件。")));
    const grid = el("div", "thb-ics-grid");

    const timeInput = document.createElement("input");
    timeInput.type = "time";
    timeInput.className = "b3-text-field thb-input";
    timeInput.dataset.icsField = "reminderTime";
    timeInput.value = ics.reminderTime;

    const leadSelect = document.createElement("select");
    leadSelect.className = "b3-select thb-select";
    leadSelect.dataset.icsField = "leadMinutes";
    const leadOptions: [number, string][] = [
        [0, t("icsLead0", "准点提醒")],
        [5, t("icsLead5", "提前 5 分钟")],
        [15, t("icsLead15", "提前 15 分钟")],
        [30, t("icsLead30", "提前 30 分钟")],
        [60, t("icsLead60", "提前 1 小时")],
        [120, t("icsLead120", "提前 2 小时")],
    ];
    for (const [value, label] of leadOptions) {
        const option = document.createElement("option");
        option.value = String(value);
        option.textContent = label;
        leadSelect.append(option);
    }
    leadSelect.value = String(ics.leadMinutes);

    const horizonSelect = document.createElement("select");
    horizonSelect.className = "b3-select thb-select";
    horizonSelect.dataset.icsField = "habitHorizonDays";
    const horizonLabel = (days: number): string => fmt(t("icsHorizonOption", "未来 {days} 天"), {days});
    const horizonValues = Array.from(new Set([7, 14, 30, 60, ics.habitHorizonDays]))
        .filter((days) => days >= 1 && days <= 60)
        .sort((a, b) => a - b);
    for (const days of horizonValues) {
        const option = document.createElement("option");
        option.value = String(days);
        option.textContent = horizonLabel(days);
        horizonSelect.append(option);
    }
    horizonSelect.value = String(ics.habitHorizonDays);

    grid.append(
        field(t("icsReminderTime", "每天提醒时间"), timeInput),
        field(t("icsLead", "提前提醒"), leadSelect),
        field(t("icsHorizon", "习惯生成天数"), horizonSelect, t("icsHorizonHint", "只影响习惯打卡，任务截止提醒始终包含。")),
    );
    configCard.append(grid);

    const toggles = el("div", "thb-ics-toggles");
    const toggle = (key: "includeTasks" | "includeHabits" | "autoUploadEnabled", label: string, desc: string): HTMLElement => {
        const row = el("label", "thb-ics-toggle");
        const box = document.createElement("input");
        box.type = "checkbox";
        box.dataset.icsField = key;
        box.checked = ics[key];
        const copy = el("span", "thb-ics-toggle__copy");
        copy.append(el("span", "thb-ics-toggle__label", label), el("span", "thb-ics-toggle__desc", desc));
        row.append(box, copy);
        return row;
    };
    toggles.append(
        toggle("includeTasks", t("icsIncludeTasks", "任务截止提醒"), t("icsIncludeTasksDesc", "待办任务在截止日提醒，已逾期任务改为今天提醒。")),
        toggle("includeHabits", t("icsIncludeHabits", "习惯打卡提醒"), t("icsIncludeHabitsDesc", "只给需要打卡的日子生成提醒，已打卡、跳过或暂停的日期会自动排除。")),
    );
    configCard.append(toggles);

    // 定时自动上传（v0.28）
    const autoUploadBox = el("div", "thb-ics-auto");
    if (!ics.autoUploadEnabled) {
        autoUploadBox.classList.add("is-off");
    }
    const autoUploadToggle = toggle(
        "autoUploadEnabled",
        t("icsAutoUploadEnabled", "定时自动上传"),
        t("icsAutoUploadEnabledDesc", "按设定间隔自动重新生成并上传订阅文件，即使内容没有变化也会刷新公网链接。"),
    );
    const autoUploadCheckbox = autoUploadToggle.querySelector<HTMLInputElement>('input[type="checkbox"]') as HTMLInputElement;
    const intervalSelect = document.createElement("select");
    intervalSelect.className = "b3-select thb-select";
    intervalSelect.dataset.icsField = "autoUploadIntervalMinutes";
    const autoIntervalLabel = (minutes: number): string => {
        if (minutes === 15) return t("icsAutoEvery15", "每 15 分钟");
        if (minutes === 30) return t("icsAutoEvery30", "每 30 分钟");
        if (minutes === 60) return t("icsAutoEvery60", "每小时");
        if (minutes === 180) return t("icsAutoEvery180", "每 3 小时");
        if (minutes === 360) return t("icsAutoEvery360", "每 6 小时");
        if (minutes === 720) return t("icsAutoEvery720", "每 12 小时");
        if (minutes === 1440) return t("icsAutoEvery1440", "每天");
        return fmt(t("icsAutoEveryMinutes", "每 {minutes} 分钟"), {minutes: String(minutes)});
    };
    const autoIntervalValues = Array.from(new Set([...ICS_AUTO_UPLOAD_INTERVAL_OPTIONS, ics.autoUploadIntervalMinutes]))
        .filter((minutes) => Number.isFinite(minutes) && minutes >= 1)
        .sort((a, b) => a - b);
    for (const minutes of autoIntervalValues) {
        const option = document.createElement("option");
        option.value = String(minutes);
        option.textContent = autoIntervalLabel(minutes);
        intervalSelect.append(option);
    }
    intervalSelect.value = String(ics.autoUploadIntervalMinutes);
    intervalSelect.disabled = !ics.autoUploadEnabled;
    const autoUploadMeta = el("div", "thb-ics-auto__meta");
    const autoUploadMetaText = (enabled: boolean): string => {
        if (!enabled) {
            return t("icsAutoUploadOff", "已关闭定时自动上传");
        }
        if (!status?.nextAutoUploadAt) {
            return t("icsAutoUploadPending", "保存后按新的间隔重新计时");
        }
        return fmt(t("icsAutoUploadNext", "下次自动上传约 {time}"), {
            time: formatIcsUpdatedAt(status.nextAutoUploadAt, "—"),
        });
    };
    autoUploadMeta.textContent = autoUploadMetaText(ics.autoUploadEnabled);
    autoUploadCheckbox.addEventListener("change", () => {
        intervalSelect.disabled = !autoUploadCheckbox.checked;
        autoUploadBox.classList.toggle("is-off", !autoUploadCheckbox.checked);
        autoUploadMeta.textContent = autoUploadMetaText(autoUploadCheckbox.checked);
    });
    const autoUploadRow = el("div", "thb-ics-auto__row");
    autoUploadRow.append(
        field(t("icsAutoUploadInterval", "自动上传间隔"), intervalSelect),
        autoUploadMeta,
    );
    autoUploadBox.append(autoUploadToggle, autoUploadRow);
    configCard.append(autoUploadBox);

    const configActions = el("div", "thb-ics-actions");
    if (!compact) {
        const saveBtn = el("button", "thb-btn thb-btn--primary", `💾 ${t("icsSave", "保存并上传订阅")}`);
        saveBtn.type = "button";
        saveBtn.dataset.action = "ics-save";
        saveBtn.disabled = icsState.busy;
        configActions.append(saveBtn);
    }
    const refreshBtn = el("button", "thb-btn thb-btn--soft", `🔄 ${t("icsRefresh", "立即刷新")}`);
    refreshBtn.type = "button";
    refreshBtn.dataset.action = "ics-refresh";
    refreshBtn.disabled = icsState.busy;
    configActions.append(refreshBtn);
    if (icsState.busy) {
        const busy = el("span", "thb-ics-busy");
        busy.append(el("span", "thb-spinner"), document.createTextNode(t("icsGenerating", "正在生成并上传订阅文件…")));
        configActions.append(busy);
    } else {
        configActions.append(el("span", "thb-form-hint", t("icsRefreshHint", "任务或习惯变化后会自动重新上传；开启定时自动上传后会按间隔刷新链接。")));
    }
    configCard.append(configActions);
    const errorText = icsState.error || status?.error;
    if (errorText) {
        configCard.append(el("div", "thb-ics-error", `⚠️ ${errorText}`));
    }
    wrap.append(configCard);

    // 订阅链接
    const linkCard = el("section", "thb-section thb-ics-card thb-ics-link-card");
    const linkBadge = cloudReady && status?.link
        ? el("span", "thb-ics-link-badge", `☁️ ${providerLabel(activeMode, activeService)}`)
        : undefined;
    linkCard.append(sectionHeader(`🔗 ${t("icsLinkTitle", "公网订阅链接")}`, undefined, linkBadge));
    if (status?.link) {
        if (cloudReady) {
            const bucket = activeMode === "builtin" ? (builtin?.bucket ?? "") : cloud[activeService].bucket;
            linkCard.append(el(
                "div",
                "thb-ics-link-meta",
                fmt(t("icsCloudLinkMeta", "已上传到 {provider} · Bucket：{bucket}（对象键：{key}）"), {
                    provider: providerLabel(activeMode, activeService),
                    bucket: bucket || "—",
                    key: buildCloudPreviewKey(cloud.prefix, ics.token),
                }),
            ));
        }
        const linkBox = el("div", "thb-ics-linkbox");
        const linkInput = document.createElement("input");
        linkInput.type = "text";
        linkInput.readOnly = true;
        linkInput.className = "b3-text-field thb-input thb-ics-linkbox__input";
        linkInput.value = status.link;
        linkInput.spellcheck = false;
        linkInput.addEventListener("focus", () => linkInput.select());
        const copyBtn = el("button", "thb-mini-btn thb-ics-linkbox__copy", `📋 ${t("icsCopy", "复制链接")}`);
        copyBtn.type = "button";
        copyBtn.dataset.action = "ics-copy";
        const copyWebcalBtn = el("button", "thb-mini-btn thb-ics-linkbox__copy", `🍎 ${t("icsCopyWebcal", "复制 webcal")}`);
        copyWebcalBtn.type = "button";
        copyWebcalBtn.dataset.action = "ics-copy-webcal";
        linkBox.append(linkInput, copyBtn, copyWebcalBtn);
        linkCard.append(linkBox);

        const linkActions = el("div", "thb-ics-link-actions");
        const openLink = el("a", "thb-btn thb-btn--soft", `↗ ${t("icsOpen", "打开链接")}`) as HTMLAnchorElement;
        openLink.href = status.link;
        openLink.target = "_blank";
        openLink.rel = "noopener";
        const downloadLink = el("a", "thb-btn thb-btn--soft", `⬇ ${t("icsDownload", "下载 .ics 文件")}`) as HTMLAnchorElement;
        downloadLink.href = status.link;
        downloadLink.download = "task-habit.ics";
        linkActions.append(openLink, downloadLink);
        linkCard.append(linkActions);
    } else {
        const emptyText = cloudReady
            ? t("icsCloudNotUploaded", "尚未上传成功：请查看上方提示后点「保存并上传订阅」重试。")
            : activeMode === "builtin"
                ? t("icsBuiltinNoLink", "还没有生成公网订阅链接，请先在思源中配置 S3 同步并点「保存并上传订阅」。")
                : t("icsCloudNoLink", "还没有生成公网订阅链接，请先填写自定义云存储配置并点「保存并上传订阅」。");
        linkCard.append(el("div", "thb-inline-empty", emptyText));
    }
    wrap.append(linkCard);

    // 使用说明（设置弹窗内折叠，降低视觉噪音）
    const guide = el("section", "thb-section thb-ics-card thb-ics-guide");
    if (!compact) {
        guide.append(sectionHeader(`📱 ${t("icsGuideTitle", "手机怎么订阅")}`));
    }
    const steps: [string, string][] = [
        ["1", t("icsStep1", "思源内置 S3（推荐）：在 思源 设置 → 云端同步 → 云端存储服务 选择 S3 并保存，回到本插件点「保存并上传订阅」即可，无需重复填写密钥。自定义云存储：在阿里云 OSS / 腾讯云 COS / S3 兼容服务创建存储桶，填写 AccessKey、Bucket、Region（S3 还需 Endpoint）。")],
        ["2", t("icsStep2", "保存后插件会通过思源内核把 .ics 上传到对象存储，并生成公网 HTTPS 链接。复制链接到手机日历：iPhone 打开「日历 → 日历账户 → 添加日历账户 → 其他 → 添加已订阅的日历」；Android 选择「通过网址订阅」或下载 .ics 导入。")],
        ["3", t("icsStep3", "任务或习惯变化后插件会自动重新上传；手机按系统日历频率拉取。若使用 CDN 或自定义域名，请把映射到存储桶根目录的地址填到「自定义访问域名」。")],
    ];
    const stepList = el("ol", "thb-ics-steps");
    for (const [number, text] of steps) {
        const item = el("li", "thb-ics-step");
        item.append(el("span", "thb-ics-step__num", number), el("span", "thb-ics-step__text", text));
        stepList.append(item);
    }
    guide.append(stepList);
    guide.append(el("div", "thb-ics-privacy", `🔒 ${t("icsPrivacyNote", "订阅文件会公开托管在你的对象存储上（文件名带随机令牌），请勿公开分享链接；拿到链接的人可以查看事件标题、时间、标签与来源文档名等摘要信息，但看不到笔记正文。思源内置 S3 使用当前工作空间的 S3 同步配置，不复制密钥；自定义云存储的 AccessKey / SecretKey 只保存在当前思源工作空间的插件设置中。")}`));
    if (compact) {
        const fold = el("details", "thb-settings-fold thb-settings-guide");
        fold.append(
            el("summary", "", `📱 ${t("icsGuideFold", "手机怎么订阅（3 步）")}`),
            stepList,
            guide.querySelector(".thb-ics-privacy") as HTMLElement,
        );
        wrap.append(fold);
    } else {
        wrap.append(guide);
    }

    return wrap;
};

/* ------------------------------------------------------------------ */
/* 开放接口（MCP / JSON-RPC / HTTP）                                    */
/* ------------------------------------------------------------------ */

const OPEN_ACTION_DESC_KEYS: Record<OpenAction, [string, string]> = {
    overview: ["openApiActOverview", "概览：待办、逾期、今日习惯统计"],
    list: ["openApiActList", "筛选任务与习惯（kind / status / tag / query / limit）"],
    get: ["openApiActGet", "按块 ID 或唯一前缀读取单条记录"],
    create: ["openApiActCreate", "新建任务或习惯，可写入指定文档或收件箱"],
    update: ["openApiActUpdate", "修改标题、截止日、优先级、耗时、标签、子任务、重复与目标"],
    complete: ["openApiActComplete", "标记完成（一次性任务 / 重复任务今日 / 习惯打卡）"],
    uncomplete: ["openApiActUncomplete", "取消完成（任务恢复待办 / 撤销今日打卡）"],
    checkin: ["openApiActCheckin", "习惯打卡（等价于 complete，幂等）"],
    uncheckin: ["openApiActUncheckin", "取消今日习惯打卡"],
    set_status: ["openApiActSetStatus", "设置一次性任务状态：todo / doing / done / cancelled"],
    postpone: ["openApiActPostpone", "延期：day / week / month 或指定日期 YYYY-MM-DD"],
    skip: ["openApiActSkip", "跳过当前这一期（重复任务）或今日习惯"],
    unskip: ["openApiActUnskip", "取消跳过（习惯今日 / 重复任务最近一次）"],
    pause: ["openApiActPause", "暂停习惯：暂停期间不算缺卡、不破连续"],
    resume: ["openApiActResume", "恢复暂停的习惯"],
    set_value: ["openApiActSetValue", "设置数量型习惯今日实际值，达标自动打卡"],
    bump_value: ["openApiActBumpValue", "按步长增减数量型习惯今日进度（direction=1 / -1）"],
    delete: ["openApiActDelete", "删除任务/习惯块（破坏性操作，必须传 confirm:true）"],
};

export const buildOpenApi = (host: ExtHost): HTMLElement => {
    const {t, openApiState} = host;
    const state = openApiState.status;
    const wrap = el("div", "thb-openapi");
    const rawOrigin = typeof window !== "undefined" ? window.location.origin : "";
    const origin = /^https?:\/\//i.test(rawOrigin) ? rawOrigin : "http://127.0.0.1:6806";
    const mcpUrl = `${origin}/mcp`;
    const rpcUrl = `${origin}/api/plugin/rpc/task-habit-block`;
    const restBase = `${origin}/plugin/private/${"task-habit-block"}/api`;
    const tokenPlaceholder = t("openApiTokenPlaceholder", "<你的思源 API Token>");
    const toolName = state?.toolName || "plugin__task-habit-block__task_habit__<hash>";
    const mcpConfig = JSON.stringify({
        mcpServers: {
            "siyuan-task-habit": {
                type: "http",
                url: mcpUrl,
                headers: {Authorization: `Token ${tokenPlaceholder}`},
            },
        },
    }, null, 2);
    const rpcSample = [
        `curl -X POST "${rpcUrl}" \\`,
        `  -H "Content-Type: application/json" \\`,
        `  -H "Authorization: Token ${tokenPlaceholder}" \\`,
        `  -d '${JSON.stringify({jsonrpc: "2.0", id: 1, method: "taskHabit.operate", params: {action: "list", status: "today"}})}'`,
    ].join("\n");
    const restSample = [
        `curl -X POST "${restBase}/operate" \\`,
        `  -H "Authorization: Token ${tokenPlaceholder}" \\`,
        `  -H "Content-Type: application/json" \\`,
        `  -d '${JSON.stringify({action: "create", kind: "task", title: "整理周报", due: "2026-12-31", priority: 2, tags: ["工作"]})}'`,
    ].join("\n");

    const hiddenSources: HTMLTextAreaElement[] = [];
    const addSource = (key: string, value: string): void => {
        const source = document.createElement("textarea");
        source.className = "thb-openapi-copy-src";
        source.dataset.copyKey = key;
        source.hidden = true;
        source.value = value;
        hiddenSources.push(source);
    };
    addSource("mcp-url", mcpUrl);
    addSource("mcp-config", mcpConfig);
    addSource("tool", state?.toolName || "");
    addSource("rpc-url", rpcUrl);
    addSource("rpc-sample", rpcSample);
    addSource("rest-url", `${restBase}/operate`);
    addSource("curl", restSample);

    const copyButton = (
        key: string,
        label: string,
        copiedMessage: string,
        className = "thb-mini-btn thb-openapi-copy",
    ): HTMLButtonElement => {
        const button = el("button", className, `📋 ${label}`);
        button.type = "button";
        button.dataset.action = "openapi-copy";
        button.dataset.copyKey = key;
        button.dataset.copyMessage = copiedMessage;
        return button;
    };

    const endpointRow = (label: string, value: string, copyKey: string, copiedMessage: string, hint = ""): HTMLElement => {
        const row = el("div", "thb-openapi-endpoint");
        const head = el("div", "thb-openapi-endpoint__head");
        head.append(el("span", "thb-openapi-endpoint__label", label));
        if (copyKey) {
            head.append(copyButton(copyKey, t("openApiCopy", "复制"), copiedMessage));
        }
        const code = el("code", "thb-openapi-endpoint__value", value);
        row.append(head, code);
        if (hint) {
            row.append(el("div", "thb-openapi-endpoint__hint", hint));
        }
        return row;
    };

    const codeBox = (text: string, copyKey: string, copiedMessage: string): HTMLElement => {
        const box = el("div", "thb-openapi-codebox");
        box.append(el("pre", "thb-openapi-code", text));
        box.append(copyButton(copyKey, t("openApiCopy", "复制"), copiedMessage, "thb-mini-btn thb-openapi-codebox__copy"));
        return box;
    };

    // 顶部概览
    const hero = el("section", "thb-section thb-ics-hero thb-openapi-hero");
    const heroHead = el("div", "thb-ics-hero__head");
    const heroLeft = el("div", "thb-ics-hero__copy");
    heroLeft.append(el("div", "thb-ics-hero__eyebrow", `🔌 ${t("openApiEyebrow", "开放接口 · MCP / JSON-RPC / HTTP")}`));
    heroLeft.append(el("div", "thb-ics-hero__title", t("openApiTitle", "让思源 AI 与外部智能体直接操作任务与习惯")));
    heroLeft.append(el("div", "thb-ics-hero__desc", t("openApiDesc", "通过思源内核插件注册统一工具：思源内置智能体可直接调用；Zcode、Cursor、Cherry Studio 等支持 MCP 的客户端连接思源 /mcp 即可读取任务与习惯、创建、完成、打卡、延期、跳过、暂停与记录数量进度。")));
    const statusGroup = el("div", "thb-openapi-hero__status");
    let badgeText: string;
    let badgeClass = "";
    if (openApiState.loading) {
        badgeText = `⏳ ${t("openApiChecking", "正在检测内核接口…")}`;
        badgeClass = " is-checking";
    } else if (state?.running) {
        badgeText = `● ${t("openApiReady", "内核接口已就绪")}`;
        badgeClass = " is-live";
    } else {
        badgeText = `○ ${t("openApiNotLoaded", "内核接口未加载")}`;
        badgeClass = " is-offline";
    }
    const liveBadge = el("span", `thb-ics-hero__badge thb-openapi-badge${badgeClass}`, badgeText);
    const refreshBtn = el("button", "thb-mini-btn thb-openapi-refresh", `↻ ${t("openApiRefresh", "重新检测")}`);
    refreshBtn.type = "button";
    refreshBtn.dataset.action = "openapi-refresh";
    statusGroup.append(liveBadge, refreshBtn);
    heroHead.append(heroLeft, statusGroup);
    hero.append(heroHead);

    const facts = el("div", "thb-ics-facts");
    const fact = (label: string, value: string, extraClass = ""): HTMLElement => {
        const box = el("div", `thb-ics-fact${extraClass ? ` ${extraClass}` : ""}`);
        box.append(el("div", "thb-ics-fact__value", value), el("div", "thb-ics-fact__label", label));
        return box;
    };
    facts.append(
        fact(t("openApiFactTool", "智能体工具"), "1", "is-task"),
        fact(t("openApiFactActions", "可用动作"), String(OPEN_ACTION_NAMES.length), "is-habit"),
        fact(t("openApiFactRpc", "RPC 方法"), "4"),
        fact(t("openApiFactAuth", "鉴权方式"), t("openApiFactAuthValue", "思源 API Token")),
    );
    hero.append(facts);
    if (!openApiState.loading && !state?.running) {
        hero.append(el("div", "thb-openapi-offline-note", `⚠️ ${t("openApiOfflineHint", "内核接口尚未加载：请确认插件已启用，然后重启思源（或切换一次插件开关）使 kernel.js 生效。")}`));
    }
    wrap.append(hero);

    // MCP 接入
    const mcpCard = el("section", "thb-section thb-ics-card thb-openapi-card");
    mcpCard.append(sectionHeader(`🧠 ${t("openApiMcpTitle", "MCP 接入 · 思源智能体 / Zcode 等")}`));
    mcpCard.append(el("div", "thb-section__hint", t("openApiMcpHint", "思源内置智能体无需额外配置，会自动发现插件工具。外部 MCP 客户端（Zcode、Cursor、Cherry Studio、Claude Code 等）把下面的 Streamable HTTP 服务加入 mcpServers 即可。")));
    mcpCard.append(endpointRow(t("openApiMcpEndpoint", "MCP 服务地址"), mcpUrl, "mcp-url", t("openApiCopiedMcpUrl", "已复制 MCP 地址")));
    const toolHint = state?.running
        ? t("openApiToolNameHint", "当前已注册的完整工具名。不同客户端可能会在名称前加前缀，以 tools/list 返回为准。")
        : t("openApiToolNameUnknown", "接口就绪后会显示完整工具名；现在可先复制下方配置，重启思源后再回来查看。");
    const toolRow = endpointRow(t("openApiToolName", "工具名称"), toolName, state?.toolName ? "tool" : "", t("openApiCopiedTool", "已复制工具名"), toolHint);
    mcpCard.append(toolRow);
    mcpCard.append(codeBox(mcpConfig, "mcp-config", t("openApiCopiedMcpConfig", "已复制 MCP 配置")));
    mcpCard.append(el("div", "thb-openapi-note", `💡 ${t("openApiMcpNote", "本机访问且未开启锁屏密码时可省略 Authorization；开启访问授权或从其他设备访问时，请把占位符替换为思源 API Token（设置 → 关于 → API token）。不同客户端字段名可能是 type:\"http\" 或 transport:\"streamableHttp\"，核心是 URL 与 Authorization 请求头。")}`));
    wrap.append(mcpCard);

    // JSON-RPC
    const rpcCard = el("section", "thb-section thb-ics-card thb-openapi-card");
    rpcCard.append(sectionHeader(`🧩 ${t("openApiRpcTitle", "JSON-RPC 接口")}`));
    rpcCard.append(el("div", "thb-section__hint", t("openApiRpcHint", "思源插件 RPC 入口：适合脚本、自建 Agent，或用一条长连接调用多个动作的客户端。支持 HTTP POST 与 WebSocket /ws/plugin/rpc/task-habit-block。")));
    rpcCard.append(endpointRow(t("openApiRpcEndpoint", "RPC 地址"), rpcUrl, "rpc-url", t("openApiCopiedRpcUrl", "已复制 RPC 地址")));
    const methodChips = el("div", "thb-openapi-methods");
    for (const method of ["taskHabit.list", "taskHabit.get", "taskHabit.overview", "taskHabit.operate"]) {
        methodChips.append(el("code", "thb-openapi-chip", method));
    }
    rpcCard.append(methodChips);
    rpcCard.append(codeBox(rpcSample, "rpc-sample", t("openApiCopiedRpcSample", "已复制 RPC 示例")));
    wrap.append(rpcCard);

    // 私有 HTTP
    const restCard = el("section", "thb-section thb-ics-card thb-openapi-card");
    restCard.append(sectionHeader(`🌐 ${t("openApiRestTitle", "HTTP 接口")}`));
    restCard.append(el("div", "thb-section__hint", t("openApiRestHint", "私有插件端点，由思源内核校验登录态与管理员角色。请求体与 MCP 工具参数完全一致，适合快捷指令、Webhook、脚本或任意 HTTP 客户端。")));
    const restList = el("div", "thb-openapi-rest-list");
    restList.append(
        endpointRow("GET  /api/health", `${restBase}/health`, "", "", t("openApiRestHealthHint", "检测接口状态、插件版本、工具名与动作列表。")),
        endpointRow("GET  /api/catalog", `${restBase}/catalog`, "", "", t("openApiRestCatalogHint", "获取工具描述、完整 JSON Schema、动作清单与 RPC 方法。")),
        endpointRow("POST /api/operate", `${restBase}/operate`, "rest-url", t("openApiCopiedRestUrl", "已复制 HTTP 地址"), t("openApiRestOperateHint", "执行任意动作：请求体是 JSON 对象，至少包含 action 字段。")),
    );
    restCard.append(restList);
    restCard.append(codeBox(restSample, "curl", t("openApiCopiedCurl", "已复制 curl 示例")));
    wrap.append(restCard);

    // 动作清单
    const actionsCard = el("section", "thb-section thb-ics-card thb-openapi-card thb-openapi-actions-card");
    const actionBadge = el("span", "thb-openapi-count", String(OPEN_ACTION_NAMES.length));
    actionsCard.append(sectionHeader(`📚 ${t("openApiActionsTitle", "支持的动作")}`, undefined, actionBadge));
    const legend = el("div", "thb-openapi-legend");
    legend.append(
        el("span", "thb-openapi-legend__item is-read", t("openApiGroupRead", "只读")),
        el("span", "thb-openapi-legend__item is-write", t("openApiGroupWrite", "写入")),
        el("span", "thb-openapi-legend__item is-danger", t("openApiGroupDanger", "高风险 · 需确认")),
    );
    actionsCard.append(legend);
    const actionGrid = el("div", "thb-openapi-action-grid");
    const groupNames: Record<string, string> = {
        read: t("openApiGroupRead", "只读"),
        write: t("openApiGroupWrite", "写入"),
        danger: t("openApiGroupDanger", "高风险 · 需确认"),
    };
    for (const action of OPEN_ACTIONS) {
        const [key, fallback] = OPEN_ACTION_DESC_KEYS[action.name];
        const cell = el("div", `thb-openapi-action is-${action.group}`);
        const top = el("div", "thb-openapi-action__top");
        top.append(el("code", "thb-openapi-action__name", action.name));
        top.append(el("span", `thb-openapi-action__tag is-${action.group}`, groupNames[action.group]));
        cell.append(top, el("div", "thb-openapi-action__desc", t(key, fallback)));
        actionGrid.append(cell);
    }
    actionsCard.append(actionGrid);
    wrap.append(actionsCard);

    // 接入步骤与安全提示
    const guide = el("section", "thb-section thb-ics-card thb-openapi-card thb-openapi-guide");
    guide.append(sectionHeader(`🛟 ${t("openApiGuideTitle", "接入示例与安全提示")}`));
    const steps: [string, string][] = [
        ["1", t("openApiStep1", "思源智能体：直接在对话里说「看看今天有哪些任务和习惯要完成，把‘写周报’延期到明天」，智能体会自动发现并调用该工具，无需任何配置。")],
        ["2", t("openApiStep2", "Zcode / 外部 MCP 客户端：在 MCP 设置里添加 HTTP 服务 http://127.0.0.1:6806/mcp；如开启访问授权，在请求头加 Authorization: Token <你的思源 API Token>。")],
        ["3", t("openApiStep3", "脚本 / 自建 Agent：POST /plugin/private/task-habit-block/api/operate，JSON 请求体与 MCP 工具参数完全一致，例如 {\"action\":\"list\",\"status\":\"today\"}；也可以调用 JSON-RPC taskHabit.* 方法。")],
    ];
    const stepList = el("ol", "thb-ics-steps");
    for (const [number, text] of steps) {
        const item = el("li", "thb-ics-step");
        item.append(el("span", "thb-ics-step__num", number), el("span", "thb-ics-step__text", text));
        stepList.append(item);
    }
    guide.append(stepList);
    guide.append(el("div", "thb-ics-privacy", `🛡️ ${t("openApiSafety", "接口与总览面板共用同一批思源自定义块，写入会立即同步到面板与日历订阅。delete 需要显式传 confirm:true；API Token 只保存在你的思源设置与客户端配置中，请勿写进笔记或公开分享。")}`));
    wrap.append(guide);

    wrap.append(...hiddenSources);
    return wrap;
};

const buildCloudPreviewKey = (prefix: string, token: string): string => {
    const clean = (prefix || "ics").replace(/^\/+|\/+$/g, "") || "ics";
    return `${clean}/task-habit-${token || "<token>"}.ics`;
};

/* ------------------------------------------------------------------ */
/* 快速新增弹窗                                                        */
/* ------------------------------------------------------------------ */

const REPEAT_WEEKDAY_CN = ["一", "二", "三", "四", "五", "六", "日"];

/** 把重复规则编码成下拉框值，便于“智能识别日期”自动选中。 */
export const encodeRepeatValue = (rule: ThRepeat): string => {
    if (rule.freq === "daily") {
        return "daily";
    }
    if (rule.freq === "weekly") {
        const days = [...new Set(rule.weekdays ?? [])].filter((day) => day >= 1 && day <= 7).sort((a, b) => a - b);
        return days.length > 0 ? `weekly:${days.join(",")}` : "weekly";
    }
    if (rule.freq === "monthly") {
        return rule.day ? `monthly:${rule.day}` : "monthly";
    }
    return "keep";
};

export const repeatSelectLabel = (value: string, t: TFunc): string => {
    if (!value) {
        return t("repeatNone", "不重复");
    }
    if (value === "keep") {
        return t("repeatKeep", "保持原重复规则");
    }
    if (value === "daily") {
        return t("repeatDaily", "每天");
    }
    if (value === "weekly") {
        return t("repeatWeekly", "每周");
    }
    if (value.startsWith("weekly:")) {
        const days = value.slice("weekly:".length).split(",").map(Number).filter((day) => day >= 1 && day <= 7);
        if (days.length > 0) {
            return `${t("repeatWeekly", "每周")}${days.map((day) => REPEAT_WEEKDAY_CN[day - 1]).join("、")}`;
        }
        return t("repeatWeekly", "每周");
    }
    if (value === "monthly") {
        return t("repeatMonthly", "每月");
    }
    if (value.startsWith("monthly:")) {
        const day = Number(value.slice("monthly:".length));
        return day >= 1 && day <= 31
            ? `${t("repeatMonthly", "每月")}${day}${t("repeatDaySuffix", "号")}`
            : t("repeatMonthly", "每月");
    }
    return value;
};

export const setRepeatSelectValue = (select: HTMLSelectElement, rule: ThRepeat | null | undefined, t: TFunc): void => {
    const value = rule ? encodeRepeatValue(rule) : "";
    const existing = [...select.options].find((option) => option.value === value);
    if (!existing) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = repeatSelectLabel(value, t);
        select.append(option);
    }
    select.value = value;
};

/** 插件内统一的下拉选择控件（替代原生 select，避免思源 base-select 的蓝色描边和原生弹层）。 */
export const setPickerValue = (root: HTMLElement | null, value: string, label?: string): void => {
    if (!root) {
        return;
    }
    const input = root.querySelector<HTMLInputElement>('input[type="hidden"]');
    const menu = root.querySelector<HTMLElement>(".thb-pick__menu");
    if (!input || !menu) {
        return;
    }
    input.value = value;
    let target = Array.from(menu.querySelectorAll<HTMLButtonElement>("[data-pick-value]"))
        .find((item) => (item.dataset.pickValue ?? "") === value);
    if (!target) {
        const btn = el("button", "thb-pick__item", label ?? value);
        btn.type = "button";
        btn.dataset.pickValue = value;
        menu.append(btn);
        target = btn;
    }
    menu.querySelectorAll<HTMLElement>("[data-pick-value]").forEach((item) => {
        item.classList.toggle("is-active", item === target);
    });
    const labelEl = root.querySelector<HTMLElement>(".thb-pick__label");
    if (labelEl) {
        labelEl.textContent = target.textContent || label || value;
    }
};

/** 构建一个与弹窗风格一致的自定义下拉选择器，返回值通过隐藏 input[data-qa-field] 读取。 */
export const buildPicker = (field: string, options: [string, string][], initialValue: string = ""): HTMLElement => {
    const root = el("details", "thb-pick");
    root.dataset.picker = field;
    const summary = el("summary", "thb-pick__btn");
    summary.append(el("span", "thb-pick__label"), el("span", "thb-pick__caret", "▾"));
    const menu = el("div", "thb-pick__menu");
    const input = document.createElement("input");
    input.type = "hidden";
    input.dataset.qaField = field;
    input.value = initialValue;
    for (const [value, label] of options) {
        const item = el("button", "thb-pick__item", label);
        item.type = "button";
        item.dataset.pickValue = value;
        menu.append(item);
    }
    menu.addEventListener("click", (event) => {
        const item = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>("[data-pick-value]");
        if (!item) {
            return;
        }
        setPickerValue(root, item.dataset.pickValue ?? "");
        root.removeAttribute("open");
    });
    root.append(summary, menu, input);
    setPickerValue(root, initialValue);
    return root;
};

/** 把下拉框值还原成重复规则；返回 undefined 表示保持原规则不变（编辑高级重复规则时）。 */
export const decodeRepeatSelectValue = (value: string, due?: string): ThRepeat | null | undefined => {
    if (!value) {
        return null;
    }
    if (value === "keep") {
        return undefined;
    }
    if (value === "daily") {
        return {freq: "daily", interval: 1};
    }
    const dueDate = due && /^\d{4}-\d{2}-\d{2}$/.test(due) ? new Date(`${due}T00:00:00`) : new Date();
    if (value === "weekly" || value.startsWith("weekly:")) {
        const days = value.startsWith("weekly:")
            ? value.slice("weekly:".length).split(",").map(Number).filter((day) => day >= 1 && day <= 7)
            : [];
        if (days.length === 0) {
            const jsDay = dueDate.getDay();
            days.push(jsDay === 0 ? 7 : jsDay);
        }
        return {freq: "weekly", interval: 1, weekdays: [...new Set(days)].sort((a, b) => a - b)};
    }
    if (value === "monthly" || value.startsWith("monthly:")) {
        const parsed = value.startsWith("monthly:") ? Number(value.slice("monthly:".length)) : dueDate.getDate();
        const day = Math.min(31, Math.max(1, Number.isFinite(parsed) ? parsed : dueDate.getDate()));
        return {freq: "monthly", interval: 1, day};
    }
    return null;
};

/* ------------------------------------------------------------------ */
/* 番茄钟专注（v0.8）                                                  */
/* ------------------------------------------------------------------ */

const POMO_RING_R = 92;
const POMO_RING_C = 2 * Math.PI * POMO_RING_R;

/** 轻量刷新计时文本、圆环与进度条（定时器每 250ms 调用，不重建 DOM）。 */
export const updatePomodoroClock = (root: ParentNode, state: PomodoroState, now: number = Date.now()): void => {
    const remaining = pomodoroRemaining(state, now);
    const progress = pomodoroProgress(state, now);
    root.querySelectorAll<HTMLElement>("[data-pomo-clock]").forEach((clock) => {
        clock.textContent = formatPomodoroClock(remaining);
    });
    root.querySelectorAll<SVGCircleElement>("[data-pomo-ring]").forEach((ring) => {
        ring.style.strokeDashoffset = String(POMO_RING_C * progress);
    });
    root.querySelectorAll<HTMLElement>("[data-pomo-ring-bar]").forEach((bar) => {
        bar.style.width = `${Math.round(progress * 100)}%`;
    });
};

export const buildPomodoroStudio = (host: ExtHost): HTMLElement => {
    const {t, today, rows, settings} = host;
    const state = host.pomodoroState;
    const pomo = settings.pomodoro;
    const now = Date.now();
    const pending = sortFocusCandidates(rows, today);
    const dailyCount = state.dailyDate === today ? state.dailyCount : 0;
    const dailyMinutes = state.dailyDate === today ? state.dailyMinutes : 0;
    const isBreak = phaseIsBreak(state.phase);
    const showSelect = state.phase === "idle"
        || (state.phase === "focus" && !state.running && state.remainingMs >= state.durationMs);
    const selectedId = showSelect ? (host.pomodoroSelectedTaskId ?? "") : (state.taskId ?? "");
    const selectedSubtaskId = showSelect ? (host.pomodoroSelectedSubtaskId ?? "") : (state.subtaskId ?? "");
    const selectedRow = rows.find((row) => row.id === selectedId && row.data.kind === "task");
    const selectedSubtask = selectedRow && selectedSubtaskId
        ? (selectedRow.data.subtasks ?? []).find((item) => item.id === selectedSubtaskId && !item.done)
        : undefined;
    const boundTaskTitle = selectedRow?.data.title || state.taskTitle || "";
    const boundSubtaskTitle = selectedSubtask?.title || state.subtaskTitle || "";
    const boundTitle = boundSubtaskTitle || boundTaskTitle;
    const selectedValue = selectedSubtask && selectedRow
        ? `${selectedRow.id}::${selectedSubtask.id}`
        : (selectedRow?.id ?? "");
    const progress = pomodoroProgress(state, now);
    const remaining = pomodoroRemaining(state, now);

    const studio = el("section", `thb-pomo-studio${state.running ? " is-running" : " is-paused"}${state.phase === "focus" ? " is-focus" : ""}${isBreak ? " is-break" : ""}${state.phase === "idle" ? " is-idle" : ""}`);
    const glow = el("span", "thb-pomo-studio__glow");
    const main = el("div", "thb-pomo-studio__main");
    const eyebrow = el("div", "thb-pomo-studio__eyebrow", `🍅 ${t("pomoEyebrow", "番茄钟 · FOCUS TIMER")}`);
    let phaseText: string;
    if (state.phase === "shortBreak") {
        phaseText = `☕ ${state.running ? t("pomoPhaseShortBreakRunning", "短休息中") : t("pomoPhaseShortBreak", "短休息")}`;
    } else if (state.phase === "longBreak") {
        phaseText = `🌿 ${state.running ? t("pomoPhaseLongBreakRunning", "长休息中") : t("pomoPhaseLongBreak", "长休息")}`;
    } else if (state.running) {
        phaseText = `🍅 ${t("pomoPhaseFocusing", "专注中")}`;
    } else if (state.phase === "focus") {
        phaseText = `🍅 ${t("pomoPhaseReady", "准备专注")}`;
    } else {
        phaseText = `🍅 ${t("pomoPhaseIdle", "准备开始")}`;
    }
    const phaseLine = el("div", "thb-pomo-studio__phase");
    phaseLine.append(el("span", `thb-pomo-live${state.running ? " is-on" : ""}`), document.createTextNode(phaseText));

    const ring = el("div", "thb-pomo-ring");
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 220 220");
    svg.setAttribute("aria-hidden", "true");
    svg.classList.add("thb-pomo-ring__svg");
    const track = document.createElementNS(svgNS, "circle");
    track.setAttribute("cx", "110");
    track.setAttribute("cy", "110");
    track.setAttribute("r", String(POMO_RING_R));
    track.setAttribute("class", "thb-pomo-ring__track");
    const value = document.createElementNS(svgNS, "circle");
    value.setAttribute("cx", "110");
    value.setAttribute("cy", "110");
    value.setAttribute("r", String(POMO_RING_R));
    value.setAttribute("class", "thb-pomo-ring__value");
    value.setAttribute("stroke-dasharray", String(POMO_RING_C));
    value.setAttribute("stroke-dashoffset", String(POMO_RING_C * progress));
    value.setAttribute("data-pomo-ring", "1");
    svg.append(track, value);
    const ringCenter = el("div", "thb-pomo-ring__center");
    const clockEl = el("div", "thb-pomo-ring__clock", formatPomodoroClock(remaining));
    clockEl.dataset.pomoClock = "1";
    const caption = el("div", "thb-pomo-ring__caption", isBreak
        ? t("pomoBreakCaption", "放松一下，回来更专注")
        : (state.phase === "idle" ? t("pomoIdleCaption", "一次只做好一件事") : t("pomoFocusCaption", "保持专注 · 坚持到计时结束")));
    ringCenter.append(clockEl, caption);
    ring.append(svg, ringCenter);

    const totalDots = pomo.longBreakEvery;
    const doneDots = Math.max(0, Math.min(totalDots, state.cycle));
    const cycle = el("div", "thb-pomo-cycle");
    const dots = el("div", "thb-pomo-cycle__dots");
    for (let index = 0; index < totalDots; index++) {
        dots.append(el("span", `thb-pomo-dot${index < doneDots ? " is-done" : ""}${index === doneDots && state.phase === "focus" && state.running ? " is-current" : ""}`));
    }
    const cycleText = el("span", "thb-pomo-cycle__text", fmt(t("pomoCycleText", "本轮 {n}/{total} · 每 {total} 个番茄后长休息"), {
        n: String(doneDots).padStart(2, "0"),
        total: totalDots,
    }));
    cycle.append(dots, cycleText);

    const controls = el("div", "thb-pomo-controls");
    const primary = el("button", "thb-pomo-btn thb-pomo-btn--primary");
    primary.type = "button";
    if (state.phase === "idle") {
        primary.dataset.action = "pomo-start";
        primary.textContent = `▶ ${t("pomoStart", "开始专注")}`;
    } else if (state.running) {
        primary.dataset.action = "pomo-toggle";
        primary.textContent = `⏸ ${t("pomoPause", "暂停")}`;
    } else {
        primary.dataset.action = "pomo-toggle";
        primary.textContent = isBreak ? `▶ ${t("pomoStartBreak", "开始休息")}` : `▶ ${t("pomoResume", "继续")}`;
    }
    controls.append(primary);
    if (state.phase !== "idle") {
        const skip = el("button", "thb-pomo-btn", `⏭ ${isBreak ? t("pomoSkipBreak", "跳过休息") : t("pomoSkipFocus", "跳过专注")}`);
        skip.type = "button";
        skip.dataset.action = "pomo-skip";
        const stop = el("button", "thb-pomo-btn thb-pomo-btn--ghost", `⏹ ${t("pomoStop", "结束")}`);
        stop.type = "button";
        stop.dataset.action = "pomo-stop";
        controls.append(skip, stop);
    }
    main.append(eyebrow, phaseLine, ring, cycle, controls);

    const side = el("div", "thb-pomo-studio__side");
    const target = el("div", "thb-pomo-target");
    const targetLabel = el("div", "thb-pomo-target__label", state.phase === "focus" && !showSelect
        ? t("pomoFocusingTask", "正在专注的任务")
        : isBreak ? t("pomoBackToTask", "休息结束后回到") : t("pomoChooseTask", "选择要专注的任务"));
    target.append(targetLabel);
    if (showSelect) {
        const options: [string, string][] = [["", `✨ ${t("pomoFreeFocus", "自由专注（不绑定任务）")}`]];
        const optionValues = new Set<string>([""]);
        const addOption = (value: string, label: string): void => {
            if (optionValues.has(value)) {
                return;
            }
            optionValues.add(value);
            options.push([value, label]);
        };
        for (const row of pending) {
            addOption(row.id, row.data.title || t("unnamedTask", "未命名任务"));
            for (const subtask of row.data.subtasks ?? []) {
                if (subtask.done) {
                    continue;
                }
                const subtaskPomo = subtask.pomodoros || subtask.pomodoroPlan
                    ? ` · 🍅 ${subtask.pomodoros ?? 0}${subtask.pomodoroPlan ? `/${subtask.pomodoroPlan}` : ""}`
                    : "";
                addOption(`${row.id}::${subtask.id}`, `　└ ${subtask.title}${subtaskPomo}`);
            }
        }
        if (state.taskId && !pending.some((row) => row.id === state.taskId)) {
            addOption(state.taskId, state.taskTitle || t("unnamedTask", "未命名任务"));
            if (state.subtaskId) {
                addOption(`${state.taskId}::${state.subtaskId}`, `　└ ${state.subtaskTitle || t("subtaskSettingsTitle", "子任务设置")}`);
            }
        } else if (selectedRow && selectedSubtask && host.pomodoroSelectedSubtaskId && selectedValue) {
            // 已选中的子任务可能刚被勾选完成：补一个当前项，避免下拉回到父任务后误启动
            addOption(selectedValue, `　└ ${selectedSubtask.title}`);
        }
        if (selectedValue && !optionValues.has(selectedValue)) {
            addOption(selectedValue, boundTitle || t("unnamedTask", "未命名任务"));
        }
        const picker = buildPicker("pomo-task", options, selectedValue && optionValues.has(selectedValue) ? selectedValue : "");
        picker.classList.add("thb-pomo-target__pick");
        picker.title = t("pomoChooseTask", "选择要专注的任务");
        picker.querySelectorAll<HTMLButtonElement>("[data-pick-value]").forEach((item) => {
            item.dataset.action = "pomo-task-select";
        });
        target.append(picker);
    }
    const targetCard = el("div", "thb-pomo-target__card");
    const targetIcon = el("span", "thb-pomo-target__icon", isBreak ? "☕" : (boundSubtaskTitle ? "📌" : "🎯"));
    const targetCopy = el("div", "thb-pomo-target__copy");
    if (boundTitle) {
        targetCopy.append(el("div", "thb-pomo-target__name", boundTitle));
        const targetMeta = el("div", "thb-pomo-target__meta");
        const pomoStatSource = selectedSubtask ?? selectedRow?.data;
        const targetEstimate = selectedSubtask ? selectedSubtask.estimate : selectedRow?.data.estimate;
        if (boundSubtaskTitle && boundTaskTitle) {
            targetMeta.append(badge("thb-badge--muted", `📁 ${fmt(t("pomoSubtaskParent", "父任务：{title}"), {title: boundTaskTitle})}`));
        }
        if (targetEstimate) {
            targetMeta.append(badge("thb-badge--estimate", `⏱ ${minutesText(targetEstimate, t)}`));
            const sessionMinutes = selectedSubtask?.pomodoroFocusMinutes
                ?? selectedRow?.data.pomodoroFocusMinutes
                ?? pomo.focusMinutes;
            const need = Math.max(1, Math.ceil(targetEstimate / sessionMinutes));
            targetMeta.append(badge("thb-badge--muted", fmt(t("pomoNeedCount", "约需 {n} 个番茄"), {n: need})));
        }
        const sessionOverride = selectedSubtask?.pomodoroFocusMinutes ?? selectedRow?.data.pomodoroFocusMinutes;
        if (sessionOverride) {
            targetMeta.append(badge("thb-badge--muted", fmt(t("pomoSessionLength", "单次 {n} 分钟"), {n: sessionOverride})));
        }
        if (pomoStatSource && (pomoStatSource.pomodoros || pomoStatSource.pomodoroPlan)) {
            const done = pomoStatSource.pomodoros ?? 0;
            targetMeta.append(badge("thb-badge--pomodoro", pomoStatSource.pomodoroPlan
                ? `🍅 ${done}/${pomoStatSource.pomodoroPlan}`
                : `🍅 ${done}`));
        }
        if (targetMeta.childElementCount > 0) {
            targetCopy.append(targetMeta);
        }
    } else {
        targetCopy.append(
            el("div", "thb-pomo-target__name", t("pomoFreeTitle", "自由专注")),
            el("div", "thb-pomo-target__meta", t("pomoFreeHint", "不绑定任务，计时结束后只记入今日统计")),
        );
    }
    targetCard.append(targetIcon, targetCopy);
    if (selectedRow && (state.phase === "idle" || showSelect)) {
        const quick = el("button", "thb-pomo-target__quick", `🍅 ${t("pomoStartThis", "开始")}`);
        quick.type = "button";
        quick.dataset.action = "pomo-start-task";
        quick.dataset.id = selectedRow.id;
        if (selectedSubtask) {
            quick.dataset.subtaskId = selectedSubtask.id;
        }
        targetCard.append(quick);
    }
    target.append(targetCard);

    const sideGoal = el("div", "thb-pomo-sidegoal");
    const sideGoalTop = el("div", "thb-pomo-sidegoal__top");
    sideGoalTop.append(el("span", "", t("pomoTodayGoal", "今日目标")), el("strong", "", `${Math.min(dailyCount, pomo.dailyGoal)} / ${pomo.dailyGoal}`));
    const sideGoalBar = el("div", "thb-pomo-goalbar");
    const sideGoalFill = el("i");
    sideGoalFill.style.width = `${Math.min(100, Math.round((dailyCount / Math.max(1, pomo.dailyGoal)) * 100))}%`;
    sideGoalBar.append(sideGoalFill);
    sideGoal.append(sideGoalTop, sideGoalBar);
    sideGoal.append(el("div", "thb-pomo-sidegoal__meta", fmt(t("pomoTodayMeta", "今日已专注 {m} · 完成 {n} 个番茄"), {
        m: minutesText(dailyMinutes, t) || t("pomoZeroMinutes", "0 分钟"),
        n: dailyCount,
    })));
    const tip = el("div", "thb-pomo-tip", t("pomoStudioTip", "专注结束会自动记录到绑定任务，并切换到休息。悬浮窗可随时暂停、跳过或结束。"));
    side.append(target, sideGoal, tip);
    studio.append(glow, main, side);

/* v0.26 专注弹窗：只保留深色专注面板，设置已迁移到统一设置弹窗 */
    updatePomodoroClock(studio, state, now);
    return studio;
};

