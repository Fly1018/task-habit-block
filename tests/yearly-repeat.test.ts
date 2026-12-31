import assert from "node:assert/strict";
import {describe, it} from "node:test";
import {normalizeData, normalizeRepeat} from "../src/core/model";
import {isScheduledOn, nextOccurrence, occurrencesBetween, prevOccurrence} from "../src/core/recurrence";
import {decodeRepeatSelectValue, encodeRepeatValue, repeatSelectLabel} from "../src/ui/dashboardExt";
import {repeatText} from "../src/ui/labels";

const t = (key: string, fallback?: string): string => fallback ?? key;

describe("每年频率与习惯打卡时间", () => {
    it("normalizeRepeat 支持 yearly，并按创建日期补齐月日", () => {
        assert.deepEqual(normalizeRepeat({freq: "yearly", interval: 1}, "2026-06-18"), {
            freq: "yearly",
            interval: 1,
            month: 6,
            day: 18,
        });
        assert.deepEqual(normalizeRepeat({freq: "yearly", interval: 2, month: 12, day: 31}, "2026-06-18"), {
            freq: "yearly",
            interval: 2,
            month: 12,
            day: 31,
        });
        assert.deepEqual(normalizeRepeat({freq: "yearly", interval: 0, month: 13, day: 40}, "2026-06-18"), {
            freq: "yearly",
            interval: 1,
            month: 6,
            day: 18,
        });
    });

    it("yearly 只在指定月日、且符合间隔年份时排期", () => {
        const rule = normalizeRepeat({freq: "yearly", interval: 1, month: 3, day: 15}, "2026-01-01");
        assert.ok(rule);
        assert.equal(isScheduledOn(rule, "2026-03-15", "2026-01-01"), true);
        assert.equal(isScheduledOn(rule, "2027-03-15", "2026-01-01"), true);
        assert.equal(isScheduledOn(rule, "2027-03-14", "2026-01-01"), false);
        assert.equal(isScheduledOn(rule, "2025-03-15", "2026-01-01"), false);

        const everyTwo = normalizeRepeat({freq: "yearly", interval: 2, month: 3, day: 15}, "2026-01-01");
        assert.ok(everyTwo);
        assert.equal(isScheduledOn(everyTwo, "2027-03-15", "2026-01-01"), false);
        assert.equal(isScheduledOn(everyTwo, "2028-03-15", "2026-01-01"), true);
    });

    it("yearly 的下次、上次与区间计算不受十年扫描上限影响", () => {
        const rule = normalizeRepeat({freq: "yearly", interval: 1, month: 12, day: 31}, "2024-12-31");
        assert.ok(rule);
        assert.equal(nextOccurrence(rule, "2026-12-31", "2024-12-31"), "2027-12-31");
        assert.equal(prevOccurrence(rule, "2026-12-31", "2024-12-31"), "2025-12-31");
        assert.deepEqual(occurrencesBetween(rule, "2024-12-31", "2024-12-01", "2026-12-31"), ["2024-12-31", "2025-12-31", "2026-12-31"]);

        const rare = normalizeRepeat({freq: "yearly", interval: 20, month: 1, day: 1}, "2026-01-01");
        assert.ok(rare);
        assert.equal(nextOccurrence(rare, "2026-01-02", "2026-01-01"), "2046-01-01");
    });

    it("习惯可保存周一、周三、周五的每周打卡频率", () => {
        const habit = normalizeData({
            kind: "habit",
            title: "阅读",
            created: "2026-12-31",
            repeat: {freq: "weekly", interval: 1, weekdays: [1, 3, 5]},
        }, "habit", "2026-12-31");
        assert.deepEqual(habit.repeat, {freq: "weekly", interval: 1, weekdays: [1, 3, 5]});
        assert.equal(isScheduledOn(habit.repeat!, "2027-01-04", habit.created!), true);
        assert.equal(isScheduledOn(habit.repeat!, "2027-01-05", habit.created!), false);
        assert.equal(isScheduledOn(habit.repeat!, "2027-01-06", habit.created!), true);
    });

    it("频率文案与快速新增任务编码支持 yearly", () => {
        const rule = normalizeRepeat({freq: "yearly", interval: 1, month: 5, day: 20}, "2026-01-01");
        assert.ok(rule);
        assert.equal(repeatText(rule, t), "每年 5 月 20 日");
        assert.equal(encodeRepeatValue(rule), "yearly:5-20");
        assert.equal(repeatSelectLabel("yearly:5-20", t), "每年 5 月 20 日");
        assert.deepEqual(decodeRepeatSelectValue("yearly:5-20", "2026-01-01"), {
            freq: "yearly",
            interval: 1,
            month: 5,
            day: 20,
        });
        const fallback = decodeRepeatSelectValue("yearly", "2026-08-09");
        assert.deepEqual(fallback, {freq: "yearly", interval: 1, month: 8, day: 9});
    });
});
