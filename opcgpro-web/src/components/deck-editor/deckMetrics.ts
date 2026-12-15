import type { CardData } from "@/types/card";
import type { DeckEntry } from "@/store/deckStore";
import { parseCardColors } from "@/lib/colorMap";
import { TYPE_NAMES } from "@/lib/advancedCardSearch";
import type { Filters } from "./SearchPanel";

export type StatKey = "费用" | "颜色" | "类型" | "反击" | "特征";
export type Composition = { leader: CardData | null; entries: DeckEntry[] };

export const bucketLabel = (cost: number) => cost >= 10 ? "10+" : String(cost);
export const counterLabel = (card: CardData) => card.counter ? String(card.counter) : "无反击";

export function summarize(entries: DeckEntry[]) {
  const groups = {
    颜色: new Map<string, number>(),
    类型: new Map<string, number>([["角色", 0], ["事件", 0], ["场地", 0]]),
    反击: new Map<string, number>([["1000", 0], ["2000", 0], ["无反击", 0]]),
    特征: new Map<string, number>(),
  };
  const curve = Array<number>(11).fill(0);
  let total = 0;
  let cost = 0;
  for (const { card, count } of entries) {
    total += count;
    cost += card.cost * count;
    curve[Math.min(10, card.cost)] += count;
    const add = (group: Map<string, number>, key: string) => group.set(key, (group.get(key) ?? 0) + count);
    add(groups.类型, TYPE_NAMES[card.type]);
    add(groups.反击, counterLabel(card));
    for (const color of parseCardColors(card.color)) add(groups.颜色, color);
    for (const trait of new Set(card.keyWords)) if (trait) add(groups.特征, trait);
  }
  groups.特征 = new Map([...groups.特征].sort((a, b) => b[1] - a[1]));
  return { groups, curve, total, average: (total ? cost / total : 0).toFixed(1) };
}

// 统计中的「无反击」包含事件和舞台，保留高级搜索中反击数值 0 仅匹配角色的语义。
export function matchesBucket(card: CardData, key: string, value: string) {
  return (key === "费用" && value === "10+" && card.type !== "Leader" && card.cost >= 10)
    || (key === "反击" && value === "无反击" && card.type !== "Leader" && !card.counter);
}

export function linkFacet(filters: Filters, key: StatKey, value: string): Filters {
  const next = { ...filters };
  if (filters[key]?.length === 1 && filters[key]?.[0] === value) {
    delete next[key];
  } else {
    next[key] = [value];
    if (key === "费用" || key === "反击") delete next[`${key}区间`];
    if (key === "类型") next.排除类型 = filters.排除类型?.filter(v => v !== value) ?? [];
    if (key === "特征") next.排除特征 = filters.排除特征?.filter(v => v !== value) ?? [];
  }
  if (key === "特征") delete next.特征匹配;
  return next;
}

export function compareEntries(before: DeckEntry[], after: DeckEntry[]) {
  const from = new Map(before.map(e => [e.card.number, e]));
  const to = new Map(after.map(e => [e.card.number, e]));
  return [...new Set([...from.keys(), ...to.keys()])].flatMap(number => {
    const old = from.get(number);
    const current = to.get(number);
    const previous = old?.count ?? 0;
    const count = current?.count ?? 0;
    const art = !!old && !!current && old.card.sprite !== current.card.sprite;
    if (previous === count && !art) return [];
    return [{ card: (current ?? old)!.card, previous, count, delta: count - previous, art }];
  });
}
