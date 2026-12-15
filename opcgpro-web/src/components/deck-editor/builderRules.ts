import type { CardData } from "@/types/card";
import type { DeckEntry } from "@/store/deckStore";
import { isSubscriptOneHiddenByDefault } from "@/lib/cardSearch";
import { getCard } from "@/data/CardLoader";

// 与服务端 DeckValidator 的公开对战禁表和轮换例外对应。
const banned = new Set(["OP06-047", "OP03-040", "OP06-086", "ST10-001", "OP06-116", "OP14-020"]);
const bannedPairs = [
  ["OP11-040", "OP11-067"], ["OP11-040", "OP08-069"], ["OP07-115", "EB04-058"],
  ["EB05-001", "OP01-002"], ["EB05-001", "OP13-001"],
];

export function formatIssues(leader: CardData | null, entries: DeckEntry[], extended: boolean) {
  const cards = [...(leader ? [leader] : []), ...entries.map(entry => entry.card)];
  const numbers = new Set(cards.map(card => card.number));
  const issues: { message: string; cards: string[] }[] = [];
  for (const card of cards) {
    if (banned.has(card.number)) issues.push({ message: `${card.name}（${card.number}）仅限私人对战`, cards: [card.number] });
    else if (!extended && isSubscriptOneHiddenByDefault(card)) issues.push({ message: `${card.number} 已轮出标准环境`, cards: [card.number] });
  }
  for (const [a, b] of bannedPairs) {
    if (numbers.has(a) && numbers.has(b)) issues.push({ message: `${a} 与 ${b} 不能同时用于公开对战`, cards: [a, b] });
  }
  return issues;
}

export function shareDeckUrl(name: string, leader: CardData, entries: DeckEntry[], extended: boolean) {
  function encode(card: CardData, count: number) {
    const art = card.sprites.indexOf(card.sprite ?? "");
    return [card.number, count, Math.max(0, art)].join(".");
  }
  const url = new URL("/home", window.location.origin);
  url.searchParams.set("view", "builder");
  url.searchParams.set("build", [encode(leader, 1), ...entries.map(e => encode(e.card, e.count))].join(","));
  url.searchParams.set("title", name.slice(0, 80));
  if (extended) url.searchParams.set("extended", "1");
  return url.href;
}

export function readSharedDeck(code: string) {
  if (code.length > 3000) return null;
  const entries: DeckEntry[] = [];
  const seen = new Set<string>();
  let leader: CardData | undefined;
  let total = 0;
  for (const item of code.split(",")) {
    const match = /^([A-Z0-9]+-\d{3})\.(\d{1,2})\.(\d{1,3})$/.exec(item);
    if (!match) return null;
    const [, number, quantity, art] = match;
    const base = getCard(number);
    const count = Number(quantity);
    if (!base || !count || seen.has(number)) return null;
    seen.add(number);
    const card = { ...base, sprite: base.sprites[Number(art)] ?? base.sprites[0] };
    if (!leader) {
      if (card.type !== "Leader" || count !== 1) return null;
      leader = card;
    } else {
      total += count;
      if (total > 50 || card.type === "Leader") return null;
      entries.push({ card, count });
    }
  }
  return leader ? { leader, entries } : null;
}

export type CardLanguage = "zh" | "en" | "ja";
export function localizedArt(card: CardData, language: CardLanguage, local: string) {
  if (language === "zh") return local;
  const host = language === "en" ? "en.onepiece-cardgame.com" : "www.onepiece-cardgame.com";
  const index = card.sprites.indexOf(local);
  const suffix = index > 0 ? `_p${index}` : "";
  return `https://${host}/images/cardlist/card/${card.number}${suffix}.png`;
}
