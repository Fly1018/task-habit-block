import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("手机端兼容：manifest 声明 mobile/browser-mobile 且入口绕开 openTab", () => {
    const root = path.resolve(import.meta.dirname, "..");
    const manifest = JSON.parse(fs.readFileSync(path.join(root, "plugin.json"), "utf8")) as {frontends: string[]};
    for (const frontend of ["desktop", "desktop-window", "browser-desktop", "mobile", "browser-mobile"]) {
        assert.ok(manifest.frontends.includes(frontend), `manifest missing frontend ${frontend}`);
    }
    const indexSource = fs.readFileSync(path.join(root, "src/index.ts"), "utf8");
    assert.ok(indexSource.includes("getFrontend"));
    assert.ok(indexSource.includes("openMobileDashboard"));
    assert.ok(indexSource.includes("MobileShell"));
    const mobileShell = fs.readFileSync(path.join(root, "src/ui/svelte/MobileShell.svelte"), "utf8");
    assert.ok(mobileShell.includes("thb-mobile-shell"));
    assert.ok(indexSource.includes("closeMobileDashboard"));
    assert.ok(indexSource.includes("restoreMobileDashboard"));
    assert.ok(indexSource.includes("FEISHU_ATTEMPT_STORAGE"));
    assert.ok(indexSource.includes("stateSnapshot"));
    const css = fs.readFileSync(path.join(root, "src/index.scss"), "utf8");
    assert.ok(css.includes(".thb-mobile-shell"));
    assert.ok(css.includes(".thb-mobile-bar"));
});