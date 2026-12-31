import type {IHttpResponse, IServerRequest} from "siyuan/kernel";
import {todayISO} from "../core/date";
import {buildBlockMarkdown} from "../core/markdown";
import {extractPluginData, serializeData, type ThData, type ThKind} from "../core/model";
import {
    makeStandaloneId,
    normalizeStandaloneTasks,
    removeStandaloneTask,
    STANDALONE_TASKS_STORAGE,
    updateStandaloneTask,
    upsertStandaloneTask,
    type StandaloneTasksFile,
} from "../core/standalone";
import {
    executeOpenAction,
    OPEN_ACTIONS,
    OPEN_ACTION_EFFECTS,
    OPEN_ACTION_NAMES,
    OPEN_TOOL_DESCRIPTION,
    OPEN_TOOL_INPUT_SCHEMA,
    OpenApiError,
    type OpenApiAppendResult,
    type OpenApiRow,
    type OpenApiStore,
} from "../core/openapi";

/**
 * 思源内核插件脚本（kernel.js）：
 * 把同一套任务/习惯操作同时开放给
 * 1. 思源内置智能体（siyuan.agent.registerCapability，自动进入内置工具与 /mcp）
 * 2. 外部 MCP 客户端（思源内核 /mcp，如 Zcode 等）
 * 3. JSON-RPC（/api/plugin/rpc/task-habit-block）
 * 4. 私有 HTTP（/plugin/private/task-habit-block/api/*）
 */

interface KernelResponse {
    code: number;
    msg?: string;
    data?: unknown;
}

interface DocInfo {
    id: string;
    title: string;
}

const CUSTOM_BLOCK_SQL = `SELECT id, root_id, box, path, hpath, content, updated
FROM blocks
WHERE type = 'custom'
ORDER BY updated DESC
LIMIT 5000`;

const RPC_METHODS = ["taskHabit.list", "taskHabit.get", "taskHabit.overview", "taskHabit.operate"];

let registeredToolName = "";

const logError = (label: string, error: unknown): void => {
    const message = error instanceof Error ? error.message : String(error);
    void siyuan.logger.error(`[openapi] ${label}: ${message}`).catch(() => undefined);
};

const escapeSql = (value: string): string => value.replace(/'/g, "''");

const asObject = (value: unknown): Record<string, unknown> =>
    value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

const apiCall = async (path: `/${string}`, payload: Record<string, unknown>): Promise<KernelResponse> => {
    const response = await siyuan.client.fetch(path, {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify(payload),
    });
    const text = await response.text();
    let parsed: KernelResponse;
    try {
        parsed = JSON.parse(text) as KernelResponse;
    } catch (error) {
        throw new Error(`内核接口 ${path} 返回了非 JSON 响应（HTTP ${response.status}）：${text.slice(0, 160)}`);
    }
    if (!response.ok) {
        throw new Error(`内核接口 ${path} 请求失败（HTTP ${response.status}）：${parsed.msg || text.slice(0, 160)}`);
    }
    if (parsed.code !== 0) {
        throw new Error(parsed.msg || `内核接口 ${path} 返回错误码 ${parsed.code}`);
    }
    return parsed;
};

const getInboxTitle = (): string => {
    const i18n = (siyuan.plugin.i18n || {}) as Record<string, unknown>;
    return typeof i18n.inboxDocTitle === "string" && i18n.inboxDocTitle
        ? i18n.inboxDocTitle
        : "任务与习惯收件箱";
};

const getStandaloneSourceName = (): string => {
    const i18n = (siyuan.plugin.i18n || {}) as Record<string, unknown>;
    return typeof i18n.standaloneTaskSource === "string" && i18n.standaloneTaskSource
        ? i18n.standaloneTaskSource
        : "本地任务";
};

const readSettings = async (): Promise<Record<string, unknown>> => {
    try {
        const file = await siyuan.storage.get("settings");
        const parsed = await file.json();
        return asObject(parsed);
    } catch (error) {
        return {};
    }
};

/** 读取插件私有任务文件；文件不存在时返回空文件，其它读取异常向上抛出，避免误覆盖已有数据。 */
const loadStandaloneFile = async (): Promise<StandaloneTasksFile> => {
    const entries = await siyuan.storage.list(".");
    if (!Array.isArray(entries) || !entries.some((item) => item.name === STANDALONE_TASKS_STORAGE)) {
        return normalizeStandaloneTasks(null);
    }
    const file = await siyuan.storage.get(STANDALONE_TASKS_STORAGE);
    return normalizeStandaloneTasks(await file.json());
};

const saveStandaloneFile = async (file: StandaloneTasksFile): Promise<void> => {
    await siyuan.storage.put(STANDALONE_TASKS_STORAGE, JSON.stringify(file));
};

const findDoc = async (docId: string): Promise<DocInfo | undefined> => {
    const response = await apiCall("/api/query/sql", {
        stmt: `SELECT id, content FROM blocks WHERE id = '${escapeSql(docId)}' AND type = 'd' LIMIT 1`,
        mode: "readonly",
    });
    const rows = Array.isArray(response.data) ? response.data as Record<string, unknown>[] : [];
    if (rows.length === 0) {
        return undefined;
    }
    return {id: String(rows[0].id ?? docId), title: String(rows[0].content ?? "")};
};

const ensureInbox = async (): Promise<DocInfo> => {
    const title = getInboxTitle();
    const existing = await apiCall("/api/query/sql", {
        stmt: `SELECT id, content FROM blocks WHERE type = 'd' AND content = '${escapeSql(title)}' LIMIT 1`,
        mode: "readonly",
    });
    const rows = Array.isArray(existing.data) ? existing.data as Record<string, unknown>[] : [];
    if (rows.length > 0) {
        return {id: String(rows[0].id ?? ""), title: String(rows[0].content || title)};
    }
    const notebooksRes = await apiCall("/api/notebook/lsNotebooks", {});
    const raw = notebooksRes.data as {notebooks?: Record<string, unknown>[]} | Record<string, unknown>[] | undefined;
    const notebooks = Array.isArray(raw) ? raw : Array.isArray(raw?.notebooks) ? raw.notebooks : [];
    const notebook = notebooks.find((item) => !item.closed) ?? notebooks[0];
    if (!notebook || !notebook.id) {
        throw new Error("没有可用的笔记本，无法创建「任务与习惯收件箱」文档。");
    }
    const created = await apiCall("/api/filetree/createDocWithMd", {
        notebook: String(notebook.id),
        path: `/${title}`,
        markdown: "",
    });
    if (typeof created.data !== "string" || !created.data) {
        throw new Error("创建「任务与习惯收件箱」文档失败。");
    }
    return {id: created.data, title};
};

const ensureDailyNote = async (): Promise<DocInfo> => {
    const notebooksRes = await apiCall("/api/notebook/lsNotebooks", {});
    const raw = notebooksRes.data as {notebooks?: Record<string, unknown>[]} | Record<string, unknown>[] | undefined;
    const notebooks = Array.isArray(raw) ? raw : Array.isArray(raw?.notebooks) ? raw.notebooks : [];
    let savedId = "";
    try {
        const local = await apiCall("/api/storage/getLocalStorage", {});
        const map = asObject(local.data);
        if (typeof map["local-dailynoteid"] === "string") {
            savedId = String(map["local-dailynoteid"]).trim();
        }
    } catch {
        // 旧内核可能没有该接口，继续按日记笔记本名称查找
    }
    const saved = savedId ? notebooks.find((item) => String(item.id) === savedId && !item.closed) : undefined;
    const named = saved ?? notebooks.find((item) => !item.closed && /日记|daily/i.test(String(item.name ?? "")));
    if (!named || !named.id) {
        throw new Error("找不到日记笔记本，请先在思源设置 → 日记 中指定日记笔记本。");
    }
    const created = await apiCall("/api/filetree/createDailyNote", {
        notebook: String(named.id),
        app: "task-habit-block",
    });
    const record = asObject(created.data);
    const id = String(record.id ?? "").trim();
    if (!id) {
        throw new Error("打开或创建今日日记失败。");
    }
    const info = await findDoc(id);
    return {id, title: info?.title || "今日日记"};
};

const resolveDoc = async (docId?: string): Promise<DocInfo> => {
    if (docId) {
        const info = await findDoc(docId);
        if (!info) {
            throw new OpenApiError("NOT_FOUND", `找不到文档 ${docId}，请确认 docId 是思源文档块 ID。`);
        }
        return info;
    }
    const settings = await readSettings();
    const mode = typeof settings.quickAddDocMode === "string" ? settings.quickAddDocMode : "";
    if (mode === "daily") {
        return ensureDailyNote();
    }
    if (mode === "inbox") {
        return ensureInbox();
    }
    const saved = typeof settings.quickAddDocId === "string" ? settings.quickAddDocId.trim() : "";
    if ((mode === "doc" || mode === "") && saved) {
        const savedInfo = await findDoc(saved);
        if (savedInfo) {
            return savedInfo;
        }
    }
    return ensureInbox();
};

const findInsertedId = (value: unknown): string => {
    if (!value || typeof value !== "object") {
        return "";
    }
    if (Array.isArray(value)) {
        for (const item of value) {
            const id = findInsertedId(item);
            if (id) {
                return id;
            }
        }
        return "";
    }
    const obj = value as Record<string, unknown>;
    if (Array.isArray(obj.doOperations)) {
        for (const operation of obj.doOperations) {
            const op = operation as Record<string, unknown>;
            if (op && typeof op.id === "string" && op.id) {
                return op.id;
            }
        }
    }
    for (const key of Object.keys(obj)) {
        const id = findInsertedId(obj[key]);
        if (id) {
            return id;
        }
    }
    return "";
};

const latestCustomBlockId = async (docId: string): Promise<string> => {
    const response = await apiCall("/api/query/sql", {
        stmt: `SELECT id FROM blocks WHERE root_id = '${escapeSql(docId)}' AND type = 'custom' ORDER BY updated DESC, id DESC LIMIT 1`,
        mode: "readonly",
    });
    const rows = Array.isArray(response.data) ? response.data as Record<string, unknown>[] : [];
    return rows.length > 0 ? String(rows[0].id ?? "") : "";
};

/**
 * 写入内核后会异步提交事务、刷新 SQL 索引；在返回前轮询等待索引追上，
 * 避免智能体「创建后立刻读取/完成」时读到旧快照（读己之写）。
 */
const waitForCustomBlock = async (id: string, expected: string | null): Promise<void> => {
    const target = expected === null ? null : expected.trim();
    for (let attempt = 0; attempt < 30; attempt += 1) {
        const response = await apiCall("/api/query/sql", {
            stmt: `SELECT content FROM blocks WHERE id = '${escapeSql(id)}' AND type = 'custom' LIMIT 1`,
            mode: "readonly",
        });
        const rows = Array.isArray(response.data) ? response.data as Record<string, unknown>[] : [];
        const content = rows.length > 0 ? String(rows[0].content ?? "").trim() : null;
        if (target === null ? content === null : content === target) {
            return;
        }
        await new Promise<void>((resolve) => setTimeout(resolve, 100));
    }
};

const kernelStore: OpenApiStore = {
    async list(): Promise<OpenApiRow[]> {
        const response = await apiCall("/api/query/sql", {stmt: CUSTOM_BLOCK_SQL, mode: "readonly"});
        const today = todayISO();
        const items = Array.isArray(response.data) ? response.data as Record<string, unknown>[] : [];
        const rows: OpenApiRow[] = [];
        for (const item of items) {
            const entity = extractPluginData(String(item.content ?? ""), today);
            if (!entity) {
                continue;
            }
            const hpath = String(item.hpath ?? "");
            const sourceName = hpath.split("/").filter(Boolean).pop() || String(item.id ?? "");
            rows.push({
                id: String(item.id ?? ""),
                rootID: String(item.root_id ?? ""),
                box: String(item.box ?? ""),
                path: String(item.path ?? ""),
                hpath,
                data: entity,
                sourceName,
                updated: String(item.updated ?? ""),
                storage: "doc",
            });
        }
        try {
            const standalone = await loadStandaloneFile();
            const sourceName = getStandaloneSourceName();
            for (const record of standalone.tasks) {
                rows.push({
                    id: record.id,
                    rootID: "",
                    box: "",
                    path: "",
                    hpath: "",
                    data: record.data,
                    sourceName,
                    updated: record.updated || record.createdAt || "",
                    storage: "standalone",
                });
            }
        } catch (error) {
            logError("list local tasks", error);
        }
        return rows;
    },

    async append(kind: ThKind, data: ThData, docId?: string, standalone?: boolean): Promise<OpenApiAppendResult> {
        if (standalone) {
            const file = await loadStandaloneFile();
            const now = new Date().toISOString();
            const record = {id: makeStandaloneId(), data, createdAt: now, updated: now};
            await saveStandaloneFile(upsertStandaloneTask(file, record));
            return {id: record.id, docId: "", docTitle: getStandaloneSourceName(), storage: "standalone"};
        }
        const doc = await resolveDoc(docId);
        const markdown = buildBlockMarkdown(siyuan.plugin.name, kind, data);
        const response = await apiCall("/api/block/appendBlock", {
            dataType: "markdown",
            data: markdown,
            parentID: doc.id,
        });
        let id = findInsertedId(response.data);
        if (!id) {
            id = await latestCustomBlockId(doc.id);
        }
        if (id) {
            await waitForCustomBlock(id, serializeData(data));
        }
        return {id, docId: doc.id, docTitle: doc.title, storage: "doc"};
    },

    async update(row: OpenApiRow, next: ThData): Promise<void> {
        if (row.storage === "standalone") {
            const file = await loadStandaloneFile();
            const updatedFile = updateStandaloneTask(file, row.id, next, new Date().toISOString());
            if (!updatedFile) {
                throw new OpenApiError("NOT_FOUND", `找不到本地任务 ${row.id}。`);
            }
            await saveStandaloneFile(updatedFile);
            return;
        }
        const markdown = buildBlockMarkdown(siyuan.plugin.name, next.kind, next);
        await apiCall("/api/block/updateBlock", {
            id: row.id,
            dataType: "markdown",
            data: markdown,
        });
        await waitForCustomBlock(row.id, serializeData(next));
    },

    async remove(row: OpenApiRow): Promise<void> {
        if (row.storage === "standalone") {
            const file = await loadStandaloneFile();
            await saveStandaloneFile(removeStandaloneTask(file, row.id));
            return;
        }
        await apiCall("/api/block/deleteBlock", {id: row.id});
        await waitForCustomBlock(row.id, null);
    },
};

const jsonResponse = (statusCode: number, data: unknown): IHttpResponse => ({
    statusCode,
    headers: {"Content-Type": ["application/json; charset=utf-8"]},
    body: {data: {type: "JSON", data}},
});

const errorResponse = (error: unknown): IHttpResponse => {
    if (error instanceof OpenApiError) {
        const status = error.code === "NOT_FOUND"
            ? 404
            : error.code === "AMBIGUOUS_ID"
                ? 409
                : error.code === "UNSUPPORTED"
                    ? 422
                    : 400;
        return jsonResponse(status, {ok: false, error: {code: error.code, message: error.message}});
    }
    const message = error instanceof Error
        ? error.message
        : (error && typeof error === "object" && "message" in error ? String((error as {message?: unknown}).message) : String(error));
    return jsonResponse(500, {ok: false, error: {code: "INTERNAL", message}});
};

const privateHandler = async (request: IServerRequest): Promise<IHttpResponse> => {
    const path = (request.context.path || "/").replace(/\/+$/, "") || "/";
    const method = (request.request.method || "GET").toUpperCase();
    try {
        if (method === "GET" && path === "/api/health") {
            return jsonResponse(200, {
                ok: true,
                plugin: siyuan.plugin.name,
                version: siyuan.plugin.version,
                toolName: registeredToolName,
                actions: OPEN_ACTION_NAMES,
                rpcMethods: RPC_METHODS,
                today: todayISO(),
            });
        }
        if (method === "GET" && (path === "/api/catalog" || path === "/api/actions")) {
            return jsonResponse(200, {
                ok: true,
                plugin: siyuan.plugin.name,
                version: siyuan.plugin.version,
                toolName: registeredToolName,
                toolDescription: OPEN_TOOL_DESCRIPTION,
                inputSchema: OPEN_TOOL_INPUT_SCHEMA,
                actions: OPEN_ACTIONS,
                rpcMethods: RPC_METHODS,
            });
        }
        if (method === "POST" && path === "/api/operate") {
            const bodyData = request.request.body?.data;
            let payload: unknown = null;
            if (bodyData) {
                try {
                    payload = await bodyData.json();
                } catch (error) {
                    throw new OpenApiError("BAD_REQUEST", "请求体不是合法 JSON。");
                }
            }
            if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
                throw new OpenApiError("BAD_REQUEST", "请求体必须是 JSON 对象，并包含 action 字段。");
            }
            const result = await executeOpenAction(kernelStore, payload);
            return jsonResponse(200, result);
        }
        return jsonResponse(404, {
            ok: false,
            error: {
                code: "NOT_FOUND",
                message: `未知接口：${method} ${path}。可用：GET /api/health、GET /api/catalog、POST /api/operate。`,
            },
        });
    } catch (error) {
        return errorResponse(error);
    }
};

const agentHandler = async (args: Record<string, unknown>): Promise<Record<string, unknown>> =>
    executeOpenAction(kernelStore, asObject(args));

const rpcList = async (params: unknown): Promise<Record<string, unknown>> =>
    executeOpenAction(kernelStore, {...asObject(params), action: "list"});

const rpcGet = async (params: unknown): Promise<Record<string, unknown>> =>
    executeOpenAction(kernelStore, {...asObject(params), action: "get"});

const rpcOverview = async (params: unknown): Promise<Record<string, unknown>> =>
    executeOpenAction(kernelStore, {...asObject(params), action: "overview"});

const rpcOperate = async (params: unknown): Promise<Record<string, unknown>> =>
    executeOpenAction(kernelStore, asObject(params));

siyuan.plugin.lifecycle.onload = async () => {
    siyuan.server.private.http.handler = privateHandler;

    try {
        await siyuan.rpc.bind("taskHabit.list", rpcList, "List task and habit blocks in the current workspace.");
        await siyuan.rpc.bind("taskHabit.get", rpcGet, "Get one task or habit block by id or unique id prefix.");
        await siyuan.rpc.bind("taskHabit.overview", rpcOverview, "Summarize pending tasks, overdue tasks and today's habits.");
        await siyuan.rpc.bind("taskHabit.operate", rpcOperate, "Execute any task/habit action (create, update, complete, checkin, postpone, skip, pause, delete, ...).");
    } catch (error) {
        logError("register rpc methods", error);
    }

    try {
        const registered = await siyuan.agent.registerCapability("task_habit", {
            title: "任务与习惯（任务习惯块）",
            description: OPEN_TOOL_DESCRIPTION,
            inputSchema: OPEN_TOOL_INPUT_SCHEMA as any,
            effects: {localRead: true, localWrite: true},
            actionEffects: OPEN_ACTION_EFFECTS,
        }, agentHandler);
        registeredToolName = registered.name || "";
    } catch (error) {
        logError("register agent capability", error);
    }
};

siyuan.plugin.lifecycle.onunload = () => {
    siyuan.server.private.http.handler = null;
    for (const method of RPC_METHODS) {
        void siyuan.rpc.unbind(method).catch(() => undefined);
    }
    void siyuan.agent.unregisterCapability("task_habit").catch(() => undefined);
    registeredToolName = "";
};