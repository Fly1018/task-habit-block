/** 全部为静态 SVG 片段（非用户输入），通过 innerHTML 挂载。 */

export const ICON_CHECK = `<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M3.2 8.6l3 3 6.6-7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

export const ICON_EDIT = `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M10.9 2.3l2.8 2.8-8.2 8.2H2.7V10.5z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M9.6 3.6l2.8 2.8" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>`;

export const ICON_REFRESH = `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.6v2.8h-2.8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

export const ICON_CLOSE = `<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;

export const ICON_TRASH = `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M4 7h16M9 7V4.2h6V7M6.2 7l1 13h9.6l1-13M10 11v5.5M14 11v5.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

/** 顶栏图标 symbol：圆角方框 + 单个大对勾，16px 下更干净、辨识度更高。 */
export const TOPBAR_SYMBOL = `<symbol id="iconTaskHabitBlock" viewBox="0 0 32 32">
<rect x="5" y="5" width="22" height="22" rx="6.5" fill="none" stroke="currentColor" stroke-width="2.3"/>
<path d="M10.2 16.4l3.9 3.9 7.7-8.6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
</symbol>`;

export const INBOX_SYMBOL = `<symbol id="iconTaskHabitInbox" viewBox="0 0 32 32">
<path d="M6 18l3.2-9.5h13.6L26 18v6a2.5 2.5 0 0 1-2.5 2.5h-15A2.5 2.5 0 0 1 6 24z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>
<path d="M6 18h5.6l1.7 3.2h5.4l1.7-3.2H26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M16 8v5.6M13.4 11.2L16 13.8l2.6-2.6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
</symbol>`;

export const iconSpan = (svg: string, className = "thb-icon"): HTMLSpanElement => {
    const span = document.createElement("span");
    span.className = className;
    span.innerHTML = svg;
    return span;
};