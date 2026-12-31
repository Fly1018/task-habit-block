import type {ThData, ThKind} from "./model";
import {serializeData} from "./model";

export const BLOCK_TYPES: ThKind[] = ["task", "habit"];
/** 文档内任务视图块：只存展示偏好，任务数据仍来自同一批 task 块。 */
export const TASK_VIEW_BLOCK_TYPE = "taskview";

export const encodeBlockInfo = (pluginName: string, blockType: string): string =>
    `${encodeURIComponent(pluginName)}/${encodeURIComponent(blockType)}`;

export const decodeBlockInfo = (info: string): {pluginName: string; blockType: string} | undefined => {
    const separator = info.indexOf("/");
    if (separator < 1 || separator !== info.lastIndexOf("/") || separator === info.length - 1) {
        return undefined;
    }
    try {
        const pluginName = decodeURIComponent(info.slice(0, separator));
        const blockType = decodeURIComponent(info.slice(separator + 1));
        if (pluginName && blockType) {
            return {pluginName, blockType};
        }
    } catch {
        return undefined;
    }
    return undefined;
};

/** 自定义块在 Markdown 源码里的完整写法（三个分号围栏）。 */
export const buildBlockMarkdown = (pluginName: string, blockType: ThKind, data: ThData): string => {
    const info = encodeBlockInfo(pluginName, blockType);
    return `;;;${info}\n${serializeData(data)}\n;;;`;
};

/** 只存「展示视图」的任务视图块；内容里的 view 仅作默认值，偏好另存块属性。 */
export const buildTaskViewBlockMarkdown = (pluginName: string, view = "list"): string => {
    const info = encodeBlockInfo(pluginName, TASK_VIEW_BLOCK_TYPE);
    return `;;;${info}\n${JSON.stringify({view})}\n;;;`;
};

export const rawBlockTypeFromInfo = (info: string, pluginName: string): string | null => {
    const decoded = decodeBlockInfo(info);
    if (!decoded || decoded.pluginName !== pluginName) {
        return null;
    }
    return decoded.blockType;
};

export const blockTypeFromInfo = (info: string, pluginName: string): ThKind | null => {
    const blockType = rawBlockTypeFromInfo(info, pluginName);
    if (blockType === "task" || blockType === "habit") {
        return blockType;
    }
    return null;
};