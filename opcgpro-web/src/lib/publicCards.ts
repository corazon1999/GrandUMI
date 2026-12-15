import catalog from "../../public/data/allCards.json";
import effects from "@/data/cardEffects.zh-CN.json";
import { cardArtPaths } from "./catalogImageVariants.mjs";
import { cardRulings } from "./cardRulings";
import { matchesAlias } from "./advancedCardSearch";
import { translateCardText } from "./cardEffectTranslation";
import type { CardTextLanguage } from "./cardReading";

// 仅在服务端引用总包，浏览器只接收当页可见的公开资料。
const pending = new Set((catalog.playability.cards as {number:string}[]).map(x => x.number));
export const cards = catalog.cards.map(c => ({
  ...c, pack: c.number.split("-")[0], arts: cardArtPaths(c.number, catalog.manifest),
  effect: (effects as Record<string,string>)[c.number] || "", pending: pending.has(c.number),
  sprite: "/sprites-thumb/"+c.number.split("-")[0]+"/"+c.number+".webp",
}));
const index = new Map(cards.map(card => [card.number,card]));
export const packs = Array.from(new Set(cards.map(c => c.pack)));
export function lookup(code: string) { return index.get(code.toUpperCase()); }

export function search(term: string, pack: string, language: CardTextLanguage) {
  const group = pack ? cards.filter(c => c.pack===pack) : cards;
  const fold = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s/g,"");
  const q = fold(term);
  const matches = group.map(c => {
    const code = fold(c.number);
    const rank = !q || code===q ? 0 : code.replace("-","")===q || code.startsWith(q) ? 1 :
      fold(c.name).includes(q) ? 2 : matchesAlias(c.name,q) ? 3 : fold(c.effect+c.trigger).includes(q) ? 4 :
      fold(c.keyWords).includes(q) ? 5 : 6;
    return { c, rank };
  }).filter(x => x.rank<6).sort((a,b) => a.rank-b.rank).map(x => x.c);
  const texts = group.filter(c => c.effect);
  return { matches, total: group.length, names: group.filter(c => c.name).length,
    artwork: group.filter(c => Object.hasOwn(catalog.manifest,c.number)).length,
    rulings: group.filter(c => cardRulings(c.number,"zh-CN")?.entries.length).length,
    pending: group.filter(c => c.pending).length, effects: texts.length,
    translated: texts.filter(c => !translateCardText(c.effect,language).fallback).length };
}
