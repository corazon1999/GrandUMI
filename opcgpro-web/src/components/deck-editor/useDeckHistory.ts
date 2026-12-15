"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useDeckStore } from "@/store/deckStore";
import { getCard } from "@/data/CardLoader";
import type { CardData } from "@/types/card";
import type { Composition } from "./deckMetrics";

type Snapshot = Composition & { extended: boolean; order: string[] };

function snapshot(previous?: Snapshot): Snapshot {
  const { entries, leader, filterShowSub1: extended } = useDeckStore.getState();
  const numbers = entries.map(entry => entry.card.number);
  const order = new Set(previous?.order.filter(id => numbers.includes(id)));
  for (const number of numbers) order.add(number);
  return { entries, leader, extended, order: [...order] };
}

function sameCard(a: CardData | null, b: CardData | null) {
  return a?.number === b?.number && a?.sprite === b?.sprite;
}

function same(a: Snapshot, b: Snapshot) {
  return sameCard(a.leader, b.leader) && a.extended === b.extended && a.entries.length === b.entries.length
    && a.entries.every(({ card, count }, i) => count === b.entries[i].count && sameCard(card, b.entries[i].card));
}

// 在一次界面提交后记一笔，批量导入、换领袖移除多张牌和跳选数量都只需撤销一次。
export function useDeckHistory(visible: React.RefObject<HTMLElement | null>) {
  const leader = useDeckStore(s => s.leader);
  const entries = useDeckStore(s => s.entries);
  const extended = useDeckStore(s => s.filterShowSub1);
  const [start, setStart] = useState(() => snapshot());
  const current = useRef(start);
  const back = useRef<Snapshot[]>([]);
  const forward = useRef<Snapshot[]>([]);
  const [buttons, setButtons] = useState({ undo: false, redo: false, order: start.order });
  const sync = useCallback(() => setButtons({ undo: !!back.current.length, redo: !!forward.current.length, order: current.current.order }), []);

  const reset = () => {
    current.current = snapshot();
    setStart(current.current);
    back.current = [];
    forward.current = [];
    sync();
  };

  useLayoutEffect(() => {
    const next = snapshot(current.current);
    const previous = current.current;
    current.current = next;
    if (!same(next, previous)) {
      back.current = [...back.current.slice(-79), previous];
      forward.current = [];
      sync();
    }
  }, [leader, entries, extended, sync]);

  const move = useCallback((redo: boolean) => {
    const next = (redo ? forward : back).current.pop();
    if (!next) return;
    (redo ? back : forward).current.push(current.current);
    // 保留异画选择，同时沿用最新的卡牌可用状态。
    const latest = (card: CardData) => {
      const base = getCard(card.number);
      return base ? { ...base, sprite: card.sprite } : { ...card, playability: "pending" as const };
    };
    const changeLeader = current.current.leader?.number !== next.leader?.number;
    current.current = next;
    useDeckStore.setState({
      leader: next.leader && latest(next.leader),
      entries: next.entries.map(e => ({ ...e, card: latest(e.card) })),
      filterShowSub1: next.extended, notice: null,
      ...(changeLeader ? { filterType: next.leader ? "" : "Leader", filterColors: [], searchQuery: "", filterHasTrigger: false } : {}),
    });
    sync();
  }, [sync]);

  useEffect(() => {
    function keyDown(e: KeyboardEvent) {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.defaultPrevented || e.isComposing) return;
      if (!visible.current?.getClientRects().length || document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return;
      if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.closest("input,textarea,select"))) return;
      const key = e.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      e.preventDefault();
      move(key === "y" || e.shiftKey);
    }
    window.addEventListener("keydown", keyDown);
    return () => window.removeEventListener("keydown", keyDown);
  }, [move, visible]);

  return { start, reset, move, buttons, order: buttons.order };
}
