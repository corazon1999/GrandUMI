import type { CardData } from "@/types/card";

export const RANGE_NAMES = ["费用", "战力", "反击"] as const;
export type RangeName = typeof RANGE_NAMES[number];
export const TYPE_NAMES = { Leader: "领袖", Character: "角色", Event: "事件", Stage: "场地" };
export const ADVANCED_KEYS = [
  "费用区间", "战力区间", "反击区间", "效果包含", "排除效果", "排除类型",
  "特征", "特征匹配", "排除特征", "关键词", "异画版本", "语言",
] as const;
export type AdvancedKey = typeof ADVANCED_KEYS[number];
// 保留组卡草稿的字符串数组格式。区间两端分别保存，空字符串表示不限。
export type AdvancedFilters = Partial<Record<AdvancedKey, string[]>>;
export interface SearchSources {
  effects?: Readonly<Record<string, string>>;
  artwork?: (card: CardData) => CardData;
}

export function isAdvancedKey(key: string): key is AdvancedKey {
  return (ADVANCED_KEYS as readonly string[]).includes(key);
}

export function rangeValue(card: CardData, name: RangeName) {
  // 领袖的费用栏存放生命值，事件和场地的空战力解析后为 0。
  if (name === "费用") return card.type === "Leader" ? undefined : card.cost;
  if (name === "战力") return card.type === "Character" || card.type === "Leader" ? card.power : undefined;
  return card.type === "Character" ? card.counter : undefined;
}

export function rangeError([min, max]: string[]) {
  if ([min, max].some(value => value && !/^\d{1,6}$/.test(value))) return "请输入非负整数";
  return min && max && Number(min) > Number(max) ? "下限不能大于上限" : "";
}

// 仅按已收录正画判定。组卡显示偏好会尝试外部卡图并回退，不能当作语言可用证明。
// 2026.12.05.2、2026.12.05.3 更新日志确认这四张使用日文原图。
const japaneseOriginals = new Set(["EB06-058", "P-159", "P-162", "P-163"]);
export function originalLanguage(card: CardData) {
  const source = card.image ?? "";
  if (japaneseOriginals.has(card.number) || source.startsWith("https://www.onepiece-cardgame.com/")) return "日文";
  if (source.startsWith("https://en.onepiece-cardgame.com/")) return "英文";
  if (source.startsWith("https://source.windoent.com/") || source.startsWith("https://www.onepiece-cardgame.cn/")) return "简中";
  if (/^(?:OP17|OP18|EB05|ST37|ST38)-/.test(card.number) && source.startsWith("/cards/")) return "简中";
  if (/^EB06-(001|003|007|009|016|017|022|024|033|037|042|045|052|055)$/.test(card.number)) return "简中";
  return "未标注";
}

export function advancedOptions(cards: CardData[]) {
  const sorted = (values: string[]) =>
    [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, "zh-CN", { numeric: true }));
  return {
    特征: sorted(cards.flatMap(card => card.keyWords)),
    关键词: sorted(cards.flatMap(card => card.abilities)),
    语言: sorted(cards.map(originalLanguage)),
  };
}

export function advancedChips(filters: AdvancedFilters) {
  return ADVANCED_KEYS.flatMap(key => {
    const values = filters[key];
    if (!values?.length || key === "特征匹配") return [];
    const name = key === "特征" && filters.特征匹配?.includes("全部") ? "同时包含" : key;
    const value = key.endsWith("区间") ? `${values[0] || "不限"} – ${values[1] || "不限"}` : values.join("、");
    return [{ key, label: name + "：" + value }];
  });
}

// 名称片段与常用译名统一检索，避免依赖外部翻译或改变卡牌原名。
const synonyms = [
  ["棺船","coffinboat","cofinboat","棺舟","ひつぎ舟"], ["米霍克","鹰眼","mihawk","hawkeye","ミホーク"],
  ["佐罗","索隆","zoro","ゾロ"], ["路飞","鲁夫","luffy","ルフィ"], ["佩罗娜","perona","ペローナ"],
  ["香吉士","山治","sanji","サンジ"], ["娜美","奈美","nami","ナミ"], ["乌索普","骗人布","usopp","ウソップ"],
  ["乔巴","chopper","チョッパー"], ["罗宾","robin","ロビン"], ["弗兰奇","franky","フランキー"],
  ["布鲁克","brook","ブルック"], ["甚平","jinbe","ジンベエ"], ["艾斯","ace","エース"],
  ["萨博","sabo","サボ"], ["汉库珂","汉库克","女帝","hancock","ハンコック"], ["多弗朗明哥","明哥","doflamingo","ドフラミンゴ"],
  ["克洛克达尔","老沙","crocodile","クロコダイル"], ["纽盖特","白胡子","newgate","whitebeard","ニューゲート"],
  ["卡塔库栗","卡二","katakuri","カタクリ"], ["凯多","kaido","カイドウ"], ["大和","yamato","ヤマト"],
  ["特拉法尔加","罗","law","トラファルガー"], ["香克斯","红发","shanks","シャンクス"], ["波妮","bonney","ボニー"],
  ["基德","kid","キッド"], ["强尼","johnny","ジョニー"], ["人类金刚钻","humandrill","ヒューマンドリル"],
  ["卡普","garp","ガープ"], ["萨卡斯基","赤犬","sakazuki","サカズキ"], ["库赞","青雉","kuzan","クザン"],
  ["波鲁萨利诺","黄猿","borsalino","ボルサリーノ"], ["罗杰","roger","ロジャー"], ["夏洛特·玲玲","大妈","bigmom","linlin","リンリン"],
];
const aliasMap = new Map(synonyms.flatMap(row => row.map(term => [term, row] as const)));
export function matchesAlias(name: string, query: string) {
  return aliasMap.get(normalize(query))?.some(part => part.length > 1 && name.includes(part)) ?? false;
}

function normalize(text: string) {
  return text.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
}

function effectTerms(values?: string[]) {
  return values?.flatMap(value => normalize(value).split("|")).filter(Boolean) ?? [];
}

/** 每次条件变化只解析一次，两个页面共用判定，主效果取值顺序和卡牌详情一致。 */
export function createCardMatcher(query: string, filters: AdvancedFilters = {}, sources: SearchSources = {}) {
  const term = normalize(query);
  const required = effectTerms(filters.效果包含);
  const forbidden = effectTerms(filters.排除效果);
  const ranges = RANGE_NAMES.flatMap(name => {
    const bounds = filters[`${name}区间`];
    if (!bounds?.some(Boolean)) return [];
    return [{ name, invalid: !!rangeError(bounds), min: Number(bounds[0] || 0), max: Number(bounds[1] || Infinity) }];
  });
  const traits = filters.特征;
  const requireAll = filters.特征匹配?.includes("全部");
  return (card: CardData) => {
    if (filters.排除类型?.includes(TYPE_NAMES[card.type])) return false;
    if (filters.排除特征?.some(value => card.keyWords.includes(value))) return false;
    if (traits?.length && !(requireAll
      ? traits.every(value => card.keyWords.includes(value))
      : traits.some(value => card.keyWords.includes(value)))) return false;
    if (filters.关键词?.length && !filters.关键词.some(value => card.abilities.includes(value))) return false;
    if (filters.语言?.length && !filters.语言.includes(originalLanguage(card))) return false;
    if (filters.异画版本?.length) {
      const sprites = (sources.artwork?.(card) ?? card).sprites;
      const count = new Set(sprites.map(path => path.split(/[?#]/, 1)[0])).size;
      if (!count || !filters.异画版本.includes(count > 1 ? "有异画" : "仅正画")) return false;
    }
    for (const { name, invalid, min, max } of ranges) {
      const value = rangeValue(card, name);
      if (invalid || value === undefined || value < min || value > max) return false;
    }
    if (!term && !required.length && !forbidden.length) return true;
    const body = card.effectEvent?.trim() || sources.effects?.[card.number] || "";
    const text = normalize(body) + "\n" + normalize(card.trigger);
    if (forbidden.some(value => text.includes(value)) || !required.every(value => text.includes(value))) return false;
    return !term || text.includes(term) || normalize(card.name).includes(term) || normalize(card.number).includes(term) || matchesAlias(card.name, term)
      || card.keyWords.some(value => normalize(value).includes(term))
      || card.abilities?.some(value => normalize(value).includes(term)) === true;
  };
}
