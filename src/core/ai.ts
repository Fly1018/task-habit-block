import {diffDays, isValidISO, type ISODate} from "./date";
import type {ThData} from "./model";
import {isTaskPending} from "./actions";
import {taskWorkload} from "./insights";
import type {ReportEntity} from "./report";
import type {AiMessage} from "./settings";
import type {TriageSuggestion} from "./insights";

/** 兼容用户填「基础地址」或「完整 chat/completions 地址」。 */
export const resolveChatUrl = (input: string): string => {
    let url = input.trim();
    if (!url) {
        return url;
    }
    url = url.replace(/\/+$/, "");
    if (/\/chat\/completions$/i.test(url)) {
        return url;
    }
    return `${url}/chat/completions`;
};

const taskPayload = (entities: ReportEntity[], today: ISODate): Record<string, unknown>[] =>
    entities
        .filter((entity) => entity.data.kind === "task" && isTaskPending(entity.data, today))
        .map((entity) => {
            const data = entity.data;
            return {
                id: entity.id ?? "",
                title: data.title || "未命名任务",
                due: data.due ?? "",
                priority: data.priority ?? 0,
                estimate: data.estimate ?? 0,
                subtasks: (data.subtasks ?? []).length,
                overdueDays: data.due && data.due < today ? diffDays(today, data.due) : 0,
                tags: data.tags ?? [],
            };
        })
        .filter((item) => item.id);

export const buildTriageMessages = (entities: ReportEntity[], today: ISODate): AiMessage[] => {
    const workload = taskWorkload(entities, today, 7);
    const payload = taskPayload(entities, today);
    const system = [
        "你是一个务实的任务整理助手。根据给定的待办任务和今日工作量，输出最多 8 条最有价值的调整建议。",
        "只输出一个 JSON 数组，不要输出 Markdown 代码块、解释或其它文字。",
        "数组每一项的格式：{\"id\":\"任务id\",\"field\":\"priority|due|estimate|note\",\"value\":优先级1-3或YYYY-MM-DD日期或预计分钟数或空,\"reason\":\"不超过60字的中文理由\"}。",
        "规则：id 必须来自输入任务；field=priority 时 value 为 1/2/3；field=due 时 value 为 YYYY-MM-DD；field=estimate 时 value 为 1-1440 的整数；field=note 不需要 value。",
        "优先处理逾期任务、高优先级但无截止日的任务、以及今日负载过高时的低优先级任务。不要编造不存在的任务。",
    ].join("\n");
    const user = JSON.stringify({
        today,
        workload: {
            todayMinutes: workload.todayMinutes,
            weekMinutes: workload.weekMinutes,
            overdueCount: workload.overdueCount,
            pendingCount: workload.pendingCount,
            unscheduledCount: workload.unscheduledCount,
        },
        tasks: payload,
    });
    return [
        {role: "system", content: system},
        {role: "user", content: `请整理以下待办：\n${user}`},
    ];
};

export const buildReviewMessages = (
    entities: ReportEntity[],
    today: ISODate,
    periodDays: number,
    localDraft: string,
): AiMessage[] => {
    const tasks = entities.filter((entity) => entity.data.kind === "task").map((entity) => {
        const data = entity.data;
        return {
            title: data.title || "未命名任务",
            status: data.kind === "task" ? (data.repeat ? "重复任务" : data.status ?? "todo") : "",
            due: data.due ?? "",
            priority: data.priority ?? 0,
            estimate: data.estimate ?? 0,
            tags: data.tags ?? [],
        };
    });
    const habits = entities.filter((entity) => entity.data.kind === "habit").map((entity) => {
        const data = entity.data;
        return {
            title: data.title || "未命名习惯",
            repeat: data.repeat?.freq ?? "daily",
            quantity: data.quantity ? `${data.quantity.target}${data.quantity.unit ?? ""}` : "",
            historyCount: (data.history ?? []).length,
            todayValue: data.values?.[today] ?? 0,
        };
    });
    const system = [
        "你是一个温和、具体、不空泛的个人效率复盘教练。",
        "根据用户近期的任务与习惯数据，写一份中文 Markdown 复盘，结构包含：## 本期概览、## 做得好的地方、## 需要调整的地方、## 下周 3 个具体行动。",
        "要求：引用真实数字；语气克制友好，不夸大；总字数 300-500 字；不要输出 JSON；不要编造输入中不存在的数据。",
    ].join("\n");
    const user = JSON.stringify({today, periodDays, localDraft, tasks, habits});
    return [
        {role: "system", content: system},
        {role: "user", content: `请生成复盘：\n${user}`},
    ];
};

const extractJsonArray = (text: string): unknown[] | undefined => {
    const cleaned = text.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    try {
        const parsed: unknown = JSON.parse(cleaned);
        if (Array.isArray(parsed)) {
            return parsed;
        }
        if (parsed && typeof parsed === "object") {
            const record = parsed as Record<string, unknown>;
            for (const key of ["suggestions", "items", "data", "tasks"]) {
                if (Array.isArray(record[key])) {
                    return record[key] as unknown[];
                }
            }
        }
    } catch {
        // 继续尝试提取文本中的 JSON 数组
    }
    const start = cleaned.indexOf("[");
    const end = cleaned.lastIndexOf("]");
    if (start >= 0 && end > start) {
        try {
            const parsed: unknown = JSON.parse(cleaned.slice(start, end + 1));
            if (Array.isArray(parsed)) {
                return parsed;
            }
        } catch {
            return undefined;
        }
    }
    return undefined;
};

const FIELD_VALUES = ["priority", "due", "estimate", "note"] as const;

export const parseTriageResponse = (text: string, entities: ReportEntity[], today: ISODate): TriageSuggestion[] => {
    const array = extractJsonArray(text);
    if (!array) {
        return [];
    }
    const validIds = new Map<string, ThData>();
    for (const entity of entities) {
        if (entity.id && entity.data.kind === "task" && isTaskPending(entity.data, today)) {
            validIds.set(entity.id, entity.data);
        }
    }
    const result: TriageSuggestion[] = [];
    const seen = new Set<string>();
    for (const item of array) {
        if (!item || typeof item !== "object") {
            continue;
        }
        const raw = item as Record<string, unknown>;
        const id = typeof raw.id === "string" ? raw.id : "";
        const data = validIds.get(id);
        const field = FIELD_VALUES.includes(raw.field as typeof FIELD_VALUES[number])
            ? raw.field as typeof FIELD_VALUES[number]
            : undefined;
        if (!data || !field || seen.has(objectKey(id, field))) {
            continue;
        }
        let value: string | number | undefined;
        if (field === "priority") {
            const priority = Number(raw.value);
            if (!Number.isInteger(priority) || priority < 1 || priority > 3) {
                continue;
            }
            value = priority;
        } else if (field === "due") {
            if (typeof raw.value !== "string" || !isValidISO(raw.value)) {
                continue;
            }
            value = raw.value;
        } else if (field === "estimate") {
            const estimate = Number(raw.value);
            if (!Number.isFinite(estimate) || estimate < 1 || estimate > 1440) {
                continue;
            }
            value = Math.round(estimate);
        }
        const reason = typeof raw.reason === "string" && raw.reason.trim()
            ? raw.reason.trim().slice(0, 160)
            : "AI 建议调整";
        seen.add(objectKey(id, field));
        result.push({id, title: data.title || "未命名任务", field, value, reason});
        if (result.length >= 10) {
            break;
        }
    }
    return result;
};

const objectKey = (id: string, field: string): string => `${id}|${field}`;