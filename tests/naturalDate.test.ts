import assert from "node:assert/strict";
import {describe, it} from "node:test";
import {parseNaturalDateTime} from "../src/core/naturalDate";

const TODAY = "2026-12-30"; // 周三

describe("自然语言日期时间识别", () => {
    it("明天9点阅读：识别日期、时间并清理标题", () => {
        const result = parseNaturalDateTime("明天9点阅读", TODAY, 13 * 60);
        assert.equal(result.date, "2026-12-31");
        assert.equal(result.time, "09:00");
        assert.equal(result.cleanTitle, "阅读");
        assert.equal(result.hasDate, true);
        assert.equal(result.hasTime, true);
    });

    it("只有时间时：未过点取今天，已过点顺延到明天", () => {
        const before = parseNaturalDateTime("下午3点跑步", TODAY, 14 * 60);
        assert.equal(before.date, "2026-12-30");
        assert.equal(before.time, "15:00");
        assert.equal(before.cleanTitle, "跑步");
        const after = parseNaturalDateTime("下午3点跑步", TODAY, 16 * 60);
        assert.equal(after.date, "2026-12-31");
        assert.equal(after.time, "15:00");
    });

    it("支持下周、本周、星期、天数和中文数字时间", () => {
        const nextFriday = parseNaturalDateTime("下周五下午3点开会", TODAY, 9 * 60);
        assert.equal(nextFriday.date, "2027-01-08");
        assert.equal(nextFriday.time, "15:00");
        assert.equal(nextFriday.cleanTitle, "开会");

        const thisFriday = parseNaturalDateTime("本周五复盘", TODAY, 9 * 60);
        assert.equal(thisFriday.date, "2027-01-01");
        assert.equal(thisFriday.time, undefined);
        assert.equal(thisFriday.cleanTitle, "复盘");

        const later = parseNaturalDateTime("3天后交作业", TODAY, 9 * 60);
        assert.equal(later.date, "2027-01-02");
        assert.equal(later.cleanTitle, "交作业");

        const cnTime = parseNaturalDateTime("后天下午三点半约会", TODAY, 9 * 60);
        assert.equal(cnTime.date, "2027-01-01");
        assert.equal(cnTime.time, "15:30");
        assert.equal(cnTime.cleanTitle, "约会");
    });

    it("支持绝对日期、月和日、跨年顺延与月末校验", () => {
        const full = parseNaturalDateTime("2027年1月5日10:30体检", TODAY, 9 * 60);
        assert.equal(full.date, "2027-01-05");
        assert.equal(full.time, "10:30");
        assert.equal(full.cleanTitle, "体检");

        const monthDay = parseNaturalDateTime("1月15日交报告", TODAY, 9 * 60);
        assert.equal(monthDay.date, "2027-01-15");
        assert.equal(monthDay.cleanTitle, "交报告");

        const endOfYear = parseNaturalDateTime("12月31日23:59跨年", TODAY, 9 * 60);
        assert.equal(endOfYear.date, "2026-12-31");
        assert.equal(endOfYear.time, "23:59");
        assert.equal(endOfYear.cleanTitle, "跨年");

        const invalid = parseNaturalDateTime("2月30日测试", TODAY, 9 * 60);
        assert.equal(invalid.hasDate, false);
        assert.equal(invalid.hasTime, false);
        assert.equal(invalid.cleanTitle, "2月30日测试");
    });

    it("支持今晚、明早、明晚并自动带出上午/晚上时段", () => {
        const tonight = parseNaturalDateTime("今晚8点跑步", TODAY, 9 * 60);
        assert.equal(tonight.date, "2026-12-30");
        assert.equal(tonight.time, "20:00");
        assert.equal(tonight.cleanTitle, "跑步");

        const tomorrowMorning = parseNaturalDateTime("明早7点晨跑", TODAY, 9 * 60);
        assert.equal(tomorrowMorning.date, "2026-12-31");
        assert.equal(tomorrowMorning.time, "07:00");
        assert.equal(tomorrowMorning.cleanTitle, "晨跑");

        const tomorrowNight = parseNaturalDateTime("明晚8点看电影", TODAY, 9 * 60);
        assert.equal(tomorrowNight.date, "2026-12-31");
        assert.equal(tomorrowNight.time, "20:00");
        assert.equal(tomorrowNight.cleanTitle, "看电影");

        const tonightOnly = parseNaturalDateTime("今晚买水果", TODAY, 9 * 60);
        assert.equal(tonightOnly.date, "2026-12-30");
        assert.equal(tonightOnly.time, undefined);
        assert.equal(tonightOnly.cleanTitle, "买水果");
    });

    it("支持周末、月底、月初、下个月几号和下个月第几个周几", () => {
        assert.equal(parseNaturalDateTime("周末爬山", TODAY, 9 * 60).date, "2027-01-02");
        assert.equal(parseNaturalDateTime("本周末爬山", TODAY, 9 * 60).date, "2027-01-02");
        assert.equal(parseNaturalDateTime("下周末爬山", TODAY, 9 * 60).date, "2027-01-09");
        assert.equal(parseNaturalDateTime("下周末爬山", TODAY, 9 * 60).cleanTitle, "爬山");

        const monthEnd = parseNaturalDateTime("月底交房租", TODAY, 9 * 60);
        assert.equal(monthEnd.date, "2026-12-31");
        assert.equal(monthEnd.cleanTitle, "交房租");
        assert.equal(parseNaturalDateTime("下个月底续费", TODAY, 9 * 60).date, "2027-01-31");

        const monthStart = parseNaturalDateTime("月初做预算", TODAY, 9 * 60);
        assert.equal(monthStart.date, "2027-01-01");
        assert.equal(monthStart.cleanTitle, "做预算");

        const nextMonthDay = parseNaturalDateTime("下个月5号交水电", TODAY, 9 * 60);
        assert.equal(nextMonthDay.date, "2027-01-05");
        assert.equal(nextMonthDay.cleanTitle, "交水电");

        const nextMonthNth = parseNaturalDateTime("下个月第二个周五开会", TODAY, 9 * 60);
        assert.equal(nextMonthNth.date, "2027-01-08");
        assert.equal(nextMonthNth.cleanTitle, "开会");

        const sixth = parseNaturalDateTime("下个月第6个周五开会", TODAY, 9 * 60);
        assert.equal(sixth.hasDate, false);
        assert.equal(sixth.cleanTitle, "下个月第6个周五开会");
    });

    it("支持一刻、三刻、差十分和多几分", () => {
        const quarter = parseNaturalDateTime("下午3点一刻开会", TODAY, 9 * 60);
        assert.equal(quarter.time, "15:15");
        assert.equal(quarter.cleanTitle, "开会");

        const threeQuarter = parseNaturalDateTime("下午3点三刻开会", TODAY, 9 * 60);
        assert.equal(threeQuarter.time, "15:45");

        const diffAfter = parseNaturalDateTime("下午3点差十分开会", TODAY, 9 * 60);
        assert.equal(diffAfter.time, "14:50");
        assert.equal(diffAfter.cleanTitle, "开会");

        const diffBefore = parseNaturalDateTime("差十分下午3点开会", TODAY, 9 * 60);
        assert.equal(diffBefore.time, "14:50");
        assert.equal(diffBefore.cleanTitle, "开会");

        const more = parseNaturalDateTime("下午三点多喝茶", TODAY, 9 * 60);
        assert.equal(more.time, "15:00");
        assert.equal(more.cleanTitle, "喝茶");
    });

    it("识别每天、每周几、每月几号等重复规则", () => {
        const monday = parseNaturalDateTime("每周一早上8点例会", TODAY, 9 * 60);
        assert.equal(monday.date, "2027-01-04");
        assert.equal(monday.time, "08:00");
        assert.deepEqual(monday.repeat, {freq: "weekly", interval: 1, weekdays: [1]});
        assert.equal(monday.cleanTitle, "例会");

        const multi = parseNaturalDateTime("每周一三五跑步", TODAY, 9 * 60);
        assert.equal(multi.date, "2026-12-30");
        assert.deepEqual(multi.repeat, {freq: "weekly", interval: 1, weekdays: [1, 3, 5]});
        assert.equal(multi.cleanTitle, "跑步");

        const daily = parseNaturalDateTime("每天喝水", TODAY, 9 * 60);
        assert.equal(daily.date, "2026-12-30");
        assert.deepEqual(daily.repeat, {freq: "daily", interval: 1});
        assert.equal(daily.cleanTitle, "喝水");

        const monthly = parseNaturalDateTime("每月15号交房租", TODAY, 9 * 60);
        assert.equal(monthly.date, "2027-01-15");
        assert.deepEqual(monthly.repeat, {freq: "monthly", interval: 1, day: 15});
        assert.equal(monthly.cleanTitle, "交房租");

        const workday = parseNaturalDateTime("每个工作日早上9点站会", TODAY, 9 * 60);
        assert.equal(workday.date, "2026-12-30");
        assert.deepEqual(workday.repeat, {freq: "workday", interval: 1});
        assert.equal(workday.cleanTitle, "站会");

        const monthLast = parseNaturalDateTime("每月最后一天交水电费", TODAY, 9 * 60);
        assert.equal(monthLast.date, "2026-12-31");
        assert.deepEqual(monthLast.repeat, {freq: "monthly", interval: 1, day: 31});
        assert.equal(monthLast.cleanTitle, "交水电费");
    });

    it("没有日期或时间的普通标题保持不变", () => {
        const plain = parseNaturalDateTime("写周报", TODAY, 9 * 60);
        assert.deepEqual(plain, {cleanTitle: "写周报", hasDate: false, hasTime: false});
        assert.equal(parseNaturalDateTime("   ", TODAY, 9 * 60).cleanTitle, "");
    });
});