import {mount, unmount} from "svelte";
import {todayISO} from "../core/date";
import {parseBlockContent} from "../core/model";
import Card from "./svelte/Card.svelte";
import type {CardHost} from "./svelte/cardModels";

export type {CardHost};

/**
 * 渲染文档内嵌的任务 / 习惯卡片。
 * 视图与内联编辑器均由 Svelte 组件承载，这里只负责解析块内容并挂载。
 */
export const renderCard = (element: HTMLElement, content: string, host: CardHost): (() => void) => {
    const today = todayISO();
    const parsed = parseBlockContent(content, host.blockType, today);
    element.replaceChildren();
    const instance = mount(Card, {
        target: element,
        props: {
            initialData: parsed.data,
            initialValid: parsed.valid,
            host,
            today,
        },
    });
    return () => {
        void unmount(instance);
    };
};
