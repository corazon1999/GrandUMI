import type { CardData } from "@/types/card";

export const cardLanguages = {
  "zh-CN": "简体中文", "zh-TW": "繁體中文", ja: "日本語", en: "English",
  fr: "Français", ko: "한국어", th: "ไทย",
};
export type CardTextLanguage = keyof typeof cardLanguages;
export type CardArtLanguage = "zh" | "ja" | "en";
export interface ReadingPreferences {
  art: CardArtLanguage;
  effect: CardTextLanguage;
  overlay: boolean;
}

export function readingPreferences(value?: unknown): ReadingPreferences {
  const data = value && typeof value === "object" ? value as Partial<ReadingPreferences> : {};
  return {
    art: data.art === "ja" || data.art === "en" ? data.art : "zh",
    effect: data.effect && Object.hasOwn(cardLanguages, data.effect) ? data.effect : "zh-CN",
    overlay: data.overlay === true,
  };
}

// 简中和韩文站没有已确认可用的卡号查询参数。提供真实检索页和一键复制，不拼接猜测的参数。
export function officialCardPages(number: string) {
  const search = (host: string) => `https://${host}.onepiece-cardgame.com/cardlist/?freewords=${encodeURIComponent(number)}&search=true`;
  const urls: Record<CardTextLanguage, string> = {
    "zh-CN": "https://www.onepiece-cardgame.cn/cardlist",
    "zh-TW": search("asia-tc"),
    ja: search("www"),
    en: search("en"),
    fr: search("fr"),
    ko: "https://onepiece-cardgame.kr/cardlist.do",
    th: search("asia-th"),
  };
  return (Object.keys(cardLanguages) as CardTextLanguage[]).map(language => ({
    language, name: cardLanguages[language], href: urls[language],
    manual: language === "zh-CN" || language === "ko",
  }));
}

// OP18 商品中沿用旧卡号的特别异画，按已归档的官方简中卡图清单对应，不能从卡号推断。
const op18Prints = new Set([
  "OP13-012_02", "OP13-113_02", "OP17-040_01", "OP17-119_02",
  "OP17-119_03", "ST24-004_01", "ST34-004_01",
]);

function imageStem(path?: string) {
  return path?.split(/[?#]/, 1)[0].split("/").pop()?.replace(/\.(?:png|webp|jpe?g)$/i, "") ?? "";
}

/** set 指向资料内 image 对应的印次，不保证属于首张卡图，更不能套用到所有异画。 */
export function cardPrinting(card: Pick<CardData, "number" | "sprites" | "image"> & { printSet?: string }, sprite: string) {
  const stem = imageStem(sprite);
  const image = imageStem(card.image).replace(/^\d+(?=[A-Z])/, "");
  const matchesNumber = (value: string) => value.startsWith(card.number) && !/^\d/.test(value.slice(card.number.length));
  const recorded = matchesNumber(image) ? card.printSet?.trim() : undefined;
  const source = matchesNumber(stem) && op18Prints.has(stem) ? "补充包【OPC-18】"
    : image === stem ? recorded : undefined;
  const index = card.sprites.findIndex(item => item.split(/[?#]/, 1)[0] === sprite.split(/[?#]/, 1)[0]);
  return { series: card.number.split("-")[0], source, recorded, index, count: card.sprites.length };
}
