import assert from "node:assert/strict";
import {describe, it} from "node:test";
import {parseHabitQuantity} from "../src/core/quantityDetect";

describe("习惯标题数量与单位识别", () => {
    it("喝水 2000ml：识别目标、单位并整理标题", () => {
        const result = parseHabitQuantity("喝水 2000ml");
        assert.equal(result.source, "quantity");
        assert.equal(result.target, 2000);
        assert.equal(result.unit, "ml");
        assert.equal(result.cleanTitle, "喝水");
    });

    it("无空格与中置数量：每天喝2000ml水 → 每天喝水", () => {
        const result = parseHabitQuantity("每天喝2000ml水");
        assert.equal(result.target, 2000);
        assert.equal(result.unit, "ml");
        assert.equal(result.cleanTitle, "每天喝水");
    });

    it("中文单位与小数：跑步 2.5 公里、看书 30 页", () => {
        const run = parseHabitQuantity("跑步 2.5 公里");
        assert.equal(run.target, 2.5);
        assert.equal(run.unit, "公里");
        assert.equal(run.cleanTitle, "跑步");

        const read = parseHabitQuantity("看书 30 页");
        assert.equal(read.target, 30);
        assert.equal(read.unit, "页");
        assert.equal(read.cleanTitle, "看书");
    });

    it("中文数字：每天喝八杯水", () => {
        const result = parseHabitQuantity("每天喝八杯水");
        assert.equal(result.target, 8);
        assert.equal(result.unit, "杯");
        assert.equal(result.cleanTitle, "每天喝水");
    });

    it("单位别名规范化：毫升 → ml、min → 分钟、km → 公里、L 保留", () => {
        assert.equal(parseHabitQuantity("喝水2000毫升").unit, "ml");
        assert.equal(parseHabitQuantity("平板支撑3分钟").unit, "分钟");
        assert.equal(parseHabitQuantity("跑步5km").unit, "公里");
        assert.equal(parseHabitQuantity("喝水2L").unit, "L");
        assert.equal(parseHabitQuantity("喝水 2 l").unit, "L");
    });

    it("带空格的英文标题：drink 2000 ml water → drink water", () => {
        const result = parseHabitQuantity("drink 2000 ml water");
        assert.equal(result.target, 2000);
        assert.equal(result.unit, "ml");
        assert.equal(result.cleanTitle, "drink water");
    });

    it("只有习惯名时按关键词推断单位，不改标题也不填目标", () => {
        const water = parseHabitQuantity("喝水");
        assert.equal(water.source, "unit");
        assert.equal(water.unit, "ml");
        assert.equal(water.target, undefined);
        assert.equal(water.cleanTitle, undefined);
        assert.deepEqual(water.units, ["ml", "杯", "次"]);

        assert.equal(parseHabitQuantity("看书").unit, "页");
        assert.equal(parseHabitQuantity("背单词").unit, "个");
        assert.equal(parseHabitQuantity("晨跑").unit, "公里");
        assert.equal(parseHabitQuantity("冥想").unit, "分钟");
        assert.equal(parseHabitQuantity("早睡").unit, "小时");
    });

    it("推断单位不只一个：阅读 → 页 / 分钟 / 本", () => {
        const result = parseHabitQuantity("阅读");
        assert.equal(result.source, "unit");
        assert.equal(result.unit, "页");
        assert.deepEqual(result.units, ["页", "分钟", "本"]);
        assert.equal(result.target, undefined);
        assert.equal(result.cleanTitle, undefined);
    });

    it("带数字但没写单位：阅读30 → 目标 30，候选 页 / 分钟 / 本", () => {
        const result = parseHabitQuantity("阅读30");
        assert.equal(result.source, "unit");
        assert.equal(result.target, 30);
        assert.equal(result.unit, "页");
        assert.deepEqual(result.units, ["页", "分钟", "本"]);
        assert.equal(result.cleanTitle, "阅读");
    });

    it("明确写出数量单位时保持精确识别，不混入其它候选", () => {
        const pages = parseHabitQuantity("阅读5页");
        assert.equal(pages.source, "quantity");
        assert.equal(pages.target, 5);
        assert.equal(pages.unit, "页");
        assert.equal(pages.cleanTitle, "阅读");
        assert.equal(pages.units, undefined);

        const minutes = parseHabitQuantity("阅读30分钟");
        assert.equal(minutes.source, "quantity");
        assert.equal(minutes.target, 30);
        assert.equal(minutes.unit, "分钟");
        assert.equal(minutes.cleanTitle, "阅读");
    });

    it("避开时间/日期/序数中的数字：每天8点阅读", () => {
        const result = parseHabitQuantity("每天8点阅读");
        assert.equal(result.source, "unit");
        assert.equal(result.target, undefined);
        assert.equal(result.cleanTitle, undefined);
        assert.deepEqual(result.units, ["页", "分钟", "本"]);
    });

    it("无法识别时返回 none", () => {
        const result = parseHabitQuantity("学习英语");
        assert.equal(result.source, "none");
        assert.equal(result.target, undefined);
        assert.equal(result.unit, undefined);
        assert.equal(parseHabitQuantity("   ").source, "none");
    });

    it("避免误伤：数量后不是单位时不识别", () => {
        assert.equal(parseHabitQuantity("坚持30天").source, "none");
        assert.equal(parseHabitQuantity("复习第3章高数").source, "none");
        assert.equal(parseHabitQuantity("阅读30页").cleanTitle, "阅读");
    });
});
