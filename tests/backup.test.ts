import assert from "node:assert/strict";
import {describe, it} from "node:test";
import {
    appendBackupSnapshot,
    BACKUP_FORMAT,
    backupDateStamp,
    backupFileName,
    createBackupBundle,
    emptyBackupStore,
    formatBackupJson,
    makeBackupSnapshot,
    MAX_BACKUP_SNAPSHOTS,
    normalizeBackupStore,
    parseBackupBundle,
} from "../src/core/backup";
import {normalizeSettings} from "../src/core/settings";
import {normalizeStandaloneTasks} from "../src/core/standalone";

const NOW = new Date(2026, 11, 31, 17, 45, 6).getTime();

const makeTasks = () => normalizeStandaloneTasks({
    version: 1,
    tasks: [{
        id: "20261230184211-c75ifis",
        created: "2026-12-30T10:00:00.000Z",
        updated: "2026-12-30T10:00:00.000Z",
        data: {kind: "task", title: "完成英语精听", created: "2026-12-30", status: "open"},
    }],
});

describe("本地备份", () => {
    it("导出内容包含格式化设置与本地任务，并能完整解析回来", () => {
        const settings = normalizeSettings({
            reminderTime: "08:30",
            feishu: {leadMinutes: 15, extraLeadMinutes: [60, 15]},
            backup: {autoEnabled: false},
        });
        const bundle = createBackupBundle(settings, makeTasks(), NOW);
        assert.equal(bundle.format, BACKUP_FORMAT);
        assert.equal(bundle.version, 1);
        assert.equal(bundle.exportedAt, new Date(NOW).toISOString());
        assert.deepEqual(bundle.settings.feishu.extraLeadMinutes, [60, 15]);
        assert.equal(bundle.settings.backup.autoEnabled, false);
        assert.equal(bundle.tasks.tasks.length, 1);

        const parsed = parseBackupBundle(formatBackupJson(bundle));
        assert.equal(parsed.ok, true);
        if (parsed.ok) {
            assert.equal(parsed.data.settings.reminderTime, "08:30");
            assert.deepEqual(parsed.data.settings.feishu.extraLeadMinutes, [60, 15]);
            assert.equal(parsed.data.tasks.tasks[0].data.title, "完成英语精听");
        }
    });

    it("拒绝损坏、非 JSON、缺设置或其他格式的备份文件", () => {
        assert.equal(parseBackupBundle("").ok, false);
        assert.equal(parseBackupBundle("{bad").ok, false);
        assert.equal(parseBackupBundle(JSON.stringify({format: "other", settings: {}})).ok, false);
        assert.equal(parseBackupBundle(JSON.stringify({format: BACKUP_FORMAT})).ok, false);
        assert.equal(parseBackupBundle(JSON.stringify({format: BACKUP_FORMAT, settings: {}, tasks: {}})).ok, true);
    });

    it("备份仓库按时间倒序、去重并最多保留 7 份", () => {
        const settings = normalizeSettings({});
        const tasks = makeTasks();
        let store = emptyBackupStore();
        for (let index = 0; index < 9; index++) {
            const snapshot = makeBackupSnapshot(settings, tasks, "manual", NOW + index * 1000);
            snapshot.id = `bk_${index}`;
            store = appendBackupSnapshot(store, snapshot);
        }
        assert.equal(store.items.length, MAX_BACKUP_SNAPSHOTS);
        assert.deepEqual(store.items.map((item) => item.id), ["bk_8", "bk_7", "bk_6", "bk_5", "bk_4", "bk_3", "bk_2"]);

        const normalized = normalizeBackupStore({
            version: 1,
            autoLastDate: "2026-12-31",
            items: [
                ...store.items,
                {id: "bad", createdAt: 0, settings: {}},
                {id: "bk_8", createdAt: NOW, settings: settings},
            ],
        });
        assert.equal(normalized.autoLastDate, "2026-12-31");
        assert.equal(normalized.items.length, MAX_BACKUP_SNAPSHOTS);
        assert.equal(normalized.items.some((item) => item.id === "bad"), false);
    });

    it("备份文件名与日期戳使用本地时间", () => {
        assert.equal(backupDateStamp(NOW), "2026-12-31");
        assert.equal(backupFileName(NOW), "task-habit-block-backup-20261231-174506.json");
    });
});
