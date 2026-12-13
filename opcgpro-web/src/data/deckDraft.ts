import type { CardData } from "@/types/card";
import type { SavedDeck } from "@/types/deck";
import type { DeckEntry } from "@/store/deckStore";
import type { Filters } from "@/components/deck-editor/SearchPanel";

export type DraftPanel = "cards" | "deck";
type PickedCard = { number: string; sprite?: string };
export interface DraftContent {
  name: string;
  leader: PickedCard | null;
  entries: (PickedCard & { count: number })[];
  extended: boolean;
}
export interface DeckRecovery extends DraftContent {
  source: string;
  panel: DraftPanel;
  query: string;
  filters: Filters;
  trigger: boolean;
  pickingLeader: boolean;
  recent: string;
  poolTop: number;
  deckTop: number;
}

export function draftKey(account: string) {
  return "grandumi_builder_v1_" + (account ? "account:" + encodeURIComponent(account.trim().toLowerCase()) : "guest");
}

export function draftContent(name: string, leader: CardData | null, entries: DeckEntry[], extended: boolean): DraftContent {
  const pick = ({ number, sprite }: CardData) => sprite ? { number, sprite } : { number };
  return { name, leader: leader && pick(leader), entries: entries.map(({card, count}) => ({...pick(card), count})), extended };
}

function validCard(c: PickedCard) {
  return c && typeof c.number === "string" && (c.sprite === undefined || typeof c.sprite === "string");
}

export function parseDraft(raw: string | null): DeckRecovery | null {
  if (!raw) return null;
  try {
    const d: DeckRecovery = JSON.parse(raw);
    if (!d || typeof d.name !== "string" || typeof d.source !== "string" || typeof d.query !== "string"
        || (d.panel !== "cards" && d.panel !== "deck") || (d.leader !== null && !validCard(d.leader))
        || !Array.isArray(d.entries) || !d.entries.every(c => validCard(c) && Number.isSafeInteger(c.count) && c.count > 0)
        || !d.filters || typeof d.filters !== "object" || Array.isArray(d.filters)
        || !Object.values(d.filters).every(a => Array.isArray(a) && a.every(v => typeof v === "string"))
        || ![d.extended, d.trigger, d.pickingLeader].every(v => typeof v === "boolean")
        || typeof d.recent !== "string" || ![d.poolTop,d.deckTop].every(y => Number.isFinite(y) && y >= 0)) return null;
    return d;
  } catch { return null; }
}

// 浏览器禁止写入时仍能跨站内页面恢复，并明确提醒刷新风险。
const volatile = new Map<string, DeckRecovery | null>();
export function readDraft(key: string) {
  if (volatile.has(key)) return volatile.get(key) ?? null;
  try { return parseDraft(localStorage.getItem(key)); } catch { return null; }
}

export function writeDraft(key: string, draft: DeckRecovery | null): boolean {
  try {
    if (draft) localStorage.setItem(key, JSON.stringify(draft));
    else localStorage.removeItem(key);
    volatile.delete(key);
    return true;
  } catch {
    volatile.set(key, draft);
    return false;
  }
}

export function onlyInMemory(key: string) { return !!volatile.get(key); }

export function confirmDiscard(key: string, action: string) {
  const draft = readDraft(key);
  if (!draft) return true;
  if (!window.confirm(action + "会丢弃「" + (draft.name || "未命名卡组") + "」的本机草稿，确定继续吗？")) return false;
  writeDraft(key, null);
  return true;
}

export function sameSavedDeck(a: SavedDeck, b: SavedDeck) {
  return a.name.normalize("NFKC") === b.name.normalize("NFKC") && a.leader === b.leader && a.cards.length === b.cards.length
    && [...a.cards].sort().join(",") === [...b.cards].sort().join(",")
    && [a.leader, ...a.cards].every(id => (a.spriteMap?.[id] ?? "") === (b.spriteMap?.[id] ?? ""));
}
