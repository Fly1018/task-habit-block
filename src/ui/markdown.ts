const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
}[char] as string));

const inline = (text: string): string => escapeHtml(text)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[\s（(])\*([^*\n]+)\*(?=[\s）)。，,.]|$)/g, "$1<em>$2</em>");

/** 极简安全 Markdown 渲染：标题 / 无序列表 / 有序列表 / 段落 / 粗体 / 行内代码。 */
export const renderMarkdown = (text: string): HTMLElement => {
    const root = document.createElement("div");
    root.className = "thb-md";
    const lines = String(text ?? "").replace(/\r\n/g, "\n").split("\n");
    let list: HTMLElement | null = null;
    let listTag = "";
    const closeList = (): void => {
        list = null;
        listTag = "";
    };
    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) {
            closeList();
            continue;
        }
        const heading = /^(#{1,4})\s+(.+)$/.exec(line);
        if (heading) {
            closeList();
            const level = Math.min(4, heading[1].length + 1);
            const node = document.createElement(`h${level}`);
            node.className = `thb-md__h thb-md__h--${level}`;
            node.innerHTML = inline(heading[2]);
            root.append(node);
            continue;
        }
        const bullet = /^[-*•]\s+(.+)$/.exec(line);
        if (bullet) {
            if (!list || listTag !== "ul") {
                list = document.createElement("ul");
                list.className = "thb-md__list";
                listTag = "ul";
                root.append(list);
            }
            const li = document.createElement("li");
            li.innerHTML = inline(bullet[1]);
            list.append(li);
            continue;
        }
        const ordered = /^\d+[.)]\s+(.+)$/.exec(line);
        if (ordered) {
            if (!list || listTag !== "ol") {
                list = document.createElement("ol");
                list.className = "thb-md__list thb-md__list--ordered";
                listTag = "ol";
                root.append(list);
            }
            const li = document.createElement("li");
            li.innerHTML = inline(ordered[1]);
            list.append(li);
            continue;
        }
        closeList();
        const p = document.createElement("p");
        p.className = "thb-md__p";
        p.innerHTML = inline(line);
        root.append(p);
    }
    return root;
};