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
export const renderMarkdownHtml = (text: string): string => {
    const lines = String(text ?? "").replace(/\r\n/g, "\n").split("\n");
    const html: string[] = [];
    let list: "ul" | "ol" | null = null;
    const closeList = (): void => {
        if (list) {
            html.push(`</${list}>`);
            list = null;
        }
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
            html.push(`<h${level} class="thb-md__h thb-md__h--${level}">${inline(heading[2])}</h${level}>`);
            continue;
        }
        const bullet = /^[-*•]\s+(.+)$/.exec(line);
        if (bullet) {
            if (list !== "ul") {
                closeList();
                html.push('<ul class="thb-md__list">');
                list = "ul";
            }
            html.push(`<li>${inline(bullet[1])}</li>`);
            continue;
        }
        const ordered = /^\d+[.)]\s+(.+)$/.exec(line);
        if (ordered) {
            if (list !== "ol") {
                closeList();
                html.push('<ol class="thb-md__list thb-md__list--ordered">');
                list = "ol";
            }
            html.push(`<li>${inline(ordered[1])}</li>`);
            continue;
        }
        closeList();
        html.push(`<p class="thb-md__p">${inline(line)}</p>`);
    }
    closeList();
    return `<div class="thb-md">${html.join("")}</div>`;
};
