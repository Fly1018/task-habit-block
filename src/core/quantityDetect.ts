/** 从习惯标题中识别目标数量与单位（如「喝水 2000ml」「看书 30 页」）。 */

export interface QuantityDetectionResult {
    /** 识别到的目标数量 */
    target?: number;
    /** 识别到的单位（已规范化；有多个候选时为默认第一个） */
    unit?: string;
    /** 可选的单位候选（按推荐顺序去重） */
    units?: string[];
    /** 去掉已识别「数量 + 单位」后的标题 */
    cleanTitle?: string;
    /** quantity = 同时识别到数量和单位；unit = 仅根据关键词推断出一个或多个候选单位 */
    source: "quantity" | "unit" | "none";
}

const CN_DIGITS: Record<string, number> = {
    零: 0,
    〇: 0,
    一: 1,
    二: 2,
    两: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
};

const parseChineseInteger = (text: string): number | undefined => {
    if (!/^[零〇一二两三四五六七八九十百]+$/.test(text)) {
        return undefined;
    }
    let total = 0;
    let current = 0;
    for (const char of text) {
        if (char in CN_DIGITS) {
            current = CN_DIGITS[char];
        } else if (char === "十") {
            total += (current || 1) * 10;
            current = 0;
        } else if (char === "百") {
            total += (current || 1) * 100;
            current = 0;
        }
    }
    const result = total + current;
    return Number.isFinite(result) && result > 0 ? result : undefined;
};

const parseNumberToken = (token: string): number | undefined => {
    if (/^\d+(?:\.\d+)?$/.test(token)) {
        const value = Number(token);
        return Number.isFinite(value) && value > 0 && value <= 1_000_000 ? Math.round(value * 100) / 100 : undefined;
    }
    return parseChineseInteger(token);
};

/** 单位别名 -> 规范化后的展示单位。长别名排在前面，避免 ml 被 m 抢先匹配。 */
const UNIT_ALIASES: Array<[string, string]> = [
    ["minutes", "分钟"],
    ["minute", "分钟"],
    ["hours", "小时"],
    ["hour", "小时"],
    ["pages", "页"],
    ["page", "页"],
    ["words", "个"],
    ["word", "个"],
    ["毫升", "ml"],
    ["分钟", "分钟"],
    ["小时", "小时"],
    ["千克", "kg"],
    ["公斤", "kg"],
    ["公里", "公里"],
    ["千米", "公里"],
    ["ml", "ml"],
    ["mins", "分钟"],
    ["min", "分钟"],
    ["hrs", "小时"],
    ["hr", "小时"],
    ["km", "公里"],
    ["kg", "kg"],
    ["cm", "厘米"],
    ["mm", "毫米"],
    ["升", "L"],
    ["l", "L"],
    ["米", "米"],
    ["m", "米"],
    ["克", "克"],
    ["g", "g"],
    ["斤", "斤"],
    ["页", "页"],
    ["个", "个"],
    ["次", "次"],
    ["本", "本"],
    ["步", "步"],
    ["杯", "杯"],
    ["碗", "碗"],
    ["颗", "颗"],
    ["粒", "粒"],
    ["片", "片"],
    ["组", "组"],
    ["遍", "遍"],
    ["章", "章"],
    ["节", "节"],
    ["题", "题"],
    ["字", "字"],
    ["下", "下"],
    ["根", "根"],
    ["支", "支"],
    ["瓶", "瓶"],
    ["罐", "罐"],
    ["袋", "袋"],
    ["盒", "盒"],
    ["份", "份"],
    ["套", "套"],
    ["圈", "圈"],
    ["h", "小时"],
];

const ALIAS_TO_UNIT = new Map<string, string>();
for (const [alias, unit] of UNIT_ALIASES) {
    const key = alias.toLowerCase();
    if (!ALIAS_TO_UNIT.has(key)) {
        ALIAS_TO_UNIT.set(key, unit);
    }
}

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const UNIT_PATTERN = [...UNIT_ALIASES]
    .map(([alias]) => alias.toLowerCase())
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)
    .join("|");

const QUANTITY_PATTERN = new RegExp(
    `(?<!第)(\\d+(?:\\.\\d+)?|[零〇一二两三四五六七八九十百]+)\\s*(${UNIT_PATTERN})(?![A-Za-z])`,
    "i",
);

/** 仅输入习惯名时，按常见关键词推断候选单位（第一个为默认推荐）。规则按优先级排列。 */
const KEYWORD_UNIT_RULES: Array<{units: string[]; keywords: string[]}> = [
    {
        units: ["ml", "杯", "次"],
        keywords: ["喝水", "饮水", "水量", "牛奶", "咖啡", "果汁", "饮料", "喝茶", "汤", "water", "drink", "coffee", "milk", "tea"],
    },
    {units: ["页", "分钟", "本"], keywords: ["看书", "阅读", "读书", "绘本", "看页", "读页", "read", "reading"]},
    {units: ["字", "页", "分钟"], keywords: ["练字", "写字", "抄写", "临摹", "handwriting"]},
    {
        units: ["个", "组", "分钟"],
        keywords: ["单词", "单词量", "俯卧撑", "深蹲", "仰卧起坐", "开合跳", "卷腹", "跳绳", "vocabulary", "words", "push-up", "pushup", "squat", "sit-up"],
    },
    {units: ["步", "公里", "分钟"], keywords: ["步数", "走路", "散步", "steps"]},
    {units: ["公里", "分钟", "次"], keywords: ["跑步", "慢跑", "晨跑", "夜跑", "快走", "健走", "骑行", "骑车", "游泳", "徒步", "running", "jogging", "cycling", "swimming", "hiking"]},
    {units: ["分钟", "次", "小时"], keywords: ["冥想", "瑜伽", "拉伸", "平板支撑", "锻炼", "健身", "运动", "meditation", "yoga", "stretch", "plank", "workout", "exercise"]},
    {units: ["小时", "分钟"], keywords: ["早睡", "睡眠", "午睡", "睡觉", "sleep"]},
];

const containsKeyword = (text: string, keyword: string): boolean => {
    const lowerKeyword = keyword.toLowerCase();
    if (/^[a-z0-9 -]+$/.test(lowerKeyword)) {
        return new RegExp(`(^|[^a-z])${escapeRegExp(lowerKeyword)}([^a-z]|$)`, "i").test(text);
    }
    return text.includes(keyword);
};

const inferUnitsFromKeywords = (text: string): string[] => {
    const units: string[] = [];
    for (const rule of KEYWORD_UNIT_RULES) {
        if (!rule.keywords.some((keyword) => containsKeyword(text, keyword))) {
            continue;
        }
        for (const unit of rule.units) {
            if (!units.includes(unit)) {
                units.push(unit);
            }
        }
        if (units.length >= 4) {
            return units.slice(0, 4);
        }
    }
    return units;
};

const STANDALONE_NUMBER_PATTERN = /(?<!第)(\d+(?:\.\d+)?)/g;

/** 只有一个数字、还没写单位时（如「阅读 30」），提取目标数量且避开日期/时间/序数。 */
const findStandaloneTarget = (text: string): {target: number; index: number; length: number} | undefined => {
    for (const match of text.matchAll(STANDALONE_NUMBER_PATTERN)) {
        const after = text.slice(match.index + match[0].length);
        if (/^\s*(?:年|月|日|号|点|岁|周|星期|礼拜)/.test(after)) {
            continue;
        }
        const target = parseNumberToken(match[1]);
        if (target !== undefined) {
            return {target, index: match.index, length: match[0].length};
        }
    }
    return undefined;
};

const cleanTitleAfterRemoval = (raw: string, start: number, end: number): string => {
    const beforeRaw = raw.slice(0, start);
    const afterRaw = raw.slice(end);
    const before = beforeRaw.replace(/\s+$/, "");
    const after = afterRaw.replace(/^\s+/, "");
    if (!before && !after) {
        return "";
    }
    const hadSpace = /\s$/.test(beforeRaw) || /^\s/.test(afterRaw);
    const breakPunctuation = /[，。！？、；：,.;:!?]/;
    const joinWithSpace = hadSpace && before && after
        && !breakPunctuation.test(before.slice(-1))
        && !breakPunctuation.test(after.slice(0, 1));
    let clean = `${before}${joinWithSpace ? " " : ""}${after}`;
    clean = clean.replace(/\s+/g, " ").trim();
    clean = clean.replace(/^[,，、;；:：\-—]+|[,，、;；:：\-—]+$/g, "").trim();
    return clean;
};

export const parseHabitQuantity = (raw: string): QuantityDetectionResult => {
    const text = raw.trim();
    if (!text) {
        return {source: "none"};
    }
    const match = QUANTITY_PATTERN.exec(text);
    if (match) {
        const target = parseNumberToken(match[1]);
        const unit = ALIAS_TO_UNIT.get(match[2].toLowerCase());
        if (target !== undefined && unit) {
            const cleanTitle = cleanTitleAfterRemoval(text, match.index, match.index + match[0].length);
            return {
                target,
                unit,
                ...(cleanTitle ? {cleanTitle} : {}),
                source: "quantity",
            };
        }
    }
    const units = inferUnitsFromKeywords(text);
    if (units.length > 0) {
        const standalone = findStandaloneTarget(text);
        if (standalone) {
            const cleanTitle = cleanTitleAfterRemoval(text, standalone.index, standalone.index + standalone.length);
            return {
                target: standalone.target,
                unit: units[0],
                units,
                ...(cleanTitle ? {cleanTitle} : {}),
                source: "unit",
            };
        }
        return {unit: units[0], units, source: "unit"};
    }
    return {source: "none"};
};
