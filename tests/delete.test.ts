import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("任务与习惯提供删除入口：列表按钮、确认弹窗与删除依赖", () => {
    const root = path.resolve(import.meta.dirname, "..");
    const dashboard = fs.readFileSync(path.join(root, "src/ui/dashboard.ts"), "utf8");
    const svelteDir = path.join(root, "src/ui/svelte");
    const svelte = fs.readdirSync(svelteDir)
        .filter((name) => name.endsWith(".svelte"))
        .map((name) => fs.readFileSync(path.join(svelteDir, name), "utf8"))
        .join("\n");
    const uiSource = `${dashboard}\n${svelte}`;
    const index = fs.readFileSync(path.join(root, "src/index.ts"), "utf8");
    assert.ok(dashboard.includes("deleteRow: (row: DashboardRow) => Promise<void>"));
    assert.ok(uiSource.includes('data-action="delete-row-open"'));
    assert.ok(dashboard.includes("openDeleteConfirm(row)"));
    assert.ok(dashboard.includes('confirmAction: "delete-row-confirm"'));
    assert.ok(svelte.includes("data-action={confirmAction}"));
    assert.ok(dashboard.includes("thb-delete-confirm"));
    assert.ok(uiSource.includes("thb-quick-btn--danger"));
    assert.ok(index.includes("/api/block/deleteBlock"));
    assert.ok(index.includes("removeStandaloneTask(file, row.id)"));
    const zh = JSON.parse(fs.readFileSync(path.join(root, "public/i18n/zh-CN.json"), "utf8")) as Record<string, string>;
    const en = JSON.parse(fs.readFileSync(path.join(root, "public/i18n/en.json"), "utf8")) as Record<string, string>;
    for (const key of [
        "deleteRowTitleTask", "deleteRowTitleHabit", "deleteRowBodyStandalone", "deleteRowBodyBlock",
        "deleteRowConfirm", "deleteRowDone", "deleteFailed", "deleteRowAriaTask", "deleteRowAriaHabit",
    ]) {
        assert.ok((zh[key] ?? "").trim().length > 0, `zh missing ${key}`);
        assert.ok((en[key] ?? "").trim().length > 0, `en missing ${key}`);
    }
});