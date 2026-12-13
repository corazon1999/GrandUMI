"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { confirmDiscard, draftContent, readDraft, writeDraft, type DeckRecovery, type DraftPanel } from "@/data/deckDraft";
import { useDeckStore } from "@/store/deckStore";
import type { Filters } from "./SearchPanel";

type Status = "clean" | "saved" | "restored" | "volatile";

function contentId({ name, leader, entries, extended }: DeckRecovery) {
  return JSON.stringify({ name, leader, entries, extended });
}

export function useDeckRecovery(key: string, source: string, ready: boolean, name: string) {
  const [panel, setPanel] = useState<DraftPanel>("cards");
  const [filters, setFilters] = useState<Filters>({});
  const [recent, setRecent] = useState("");
  const [status, setStatus] = useState<Status>("clean");
  const leader = useDeckStore(s => s.leader);
  const entries = useDeckStore(s => s.entries);
  const extended = useDeckStore(s => s.filterShowSub1);
  const trigger = useDeckStore(s => s.filterHasTrigger);
  const query = useDeckStore(s => s.searchQuery);
  const pickingLeader = useDeckStore(s => s.filterType === "Leader");
  const positions = useRef({poolTop: 0, deckTop: 0});
  // undefined 表示下次渲染是干净的初始状态，null 表示从草稿恢复。
  const baseline = useRef<string | null | undefined>(undefined);
  const current = useRef<DeckRecovery | null>(null);
  const origin = useRef(source);
  const scrollTimer = useRef<number | undefined>(undefined);

  const restore = useCallback((saved: DeckRecovery) => {
    baseline.current = null;
    origin.current = saved.source;
    positions.current = { poolTop: saved.poolTop, deckTop: saved.deckTop };
    setFilters(saved.filters);
    setRecent(saved.recent);
    setPanel(saved.panel);
    setStatus("restored");
  }, []);

  const flushPosition = useCallback(() => {
    if (scrollTimer.current === undefined) return;
    clearTimeout(scrollTimer.current);
    scrollTimer.current = undefined;
    const active = current.current;
    const stored = readDraft(key);
    if (active && stored && contentId(active) === contentId(stored)) {
      const updated = { ...active, ...positions.current };
      current.current = updated;
      if (!writeDraft(key, updated)) setStatus("volatile");
    }
  }, [key]);

  const remember = useCallback((which: DraftPanel, offset: number) => {
    positions.current[which === "cards" ? "poolTop" : "deckTop"] = Math.max(0, offset);
    if (!current.current) return;
    clearTimeout(scrollTimer.current);
    scrollTimer.current = window.setTimeout(flushPosition, 180);
  }, [flushPosition]);

  useLayoutEffect(() => {
    if (!ready) return;
    const content = draftContent(name, leader, entries, extended);
    const id = JSON.stringify({ ...content, extended: leader ? extended : false });
    if (baseline.current === undefined) baseline.current = id;
    if (baseline.current === id) {
      if (current.current) writeDraft(key, null);
      current.current = null;
      setStatus("clean");
      return;
    }
    const next: DeckRecovery = {
      ...content, source: origin.current, panel, filters, query, trigger, pickingLeader, recent, ...positions.current,
    };
    const changed = current.current && contentId(current.current) !== id;
    current.current = next;
    const ok = writeDraft(key, next);
    setStatus(old => !ok ? "volatile" : old === "restored" && !changed ? old : "saved");
  }, [ready, key, name, leader, entries, extended, panel, filters, query, trigger, pickingLeader, recent]);

  useLayoutEffect(() => {
    window.addEventListener("pagehide", flushPosition);
    document.addEventListener("visibilitychange", flushPosition);
    return () => {
      window.removeEventListener("pagehide", flushPosition);
      document.removeEventListener("visibilitychange", flushPosition);
      flushPosition();
    };
  }, [flushPosition]);

  useEffect(() => {
    if (status !== "volatile") return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [status]);

  function replace(action: string, imported = false) {
    if (!confirmDiscard(key, action)) return false;
    current.current = null;
    baseline.current = imported ? null : undefined;
    positions.current = {poolTop: 0, deckTop: 0};
    setFilters({});
    setRecent("");
    setStatus("clean");
    useDeckStore.setState({ searchQuery: "", filterHasTrigger: false });
    return true;
  }

  // 回包可能晚于下一次编辑，甚至晚于离开编辑器，不能清除较新的草稿。
  function saved(savedName: string) {
    const id = JSON.stringify(draftContent(savedName, leader, entries, extended));
    const stored = readDraft(key);
    const beforeRename = JSON.stringify(draftContent(name, leader, entries, extended));
    if (stored && ![id, beforeRename].includes(contentId(stored))) return false;
    if (current.current && ![id, beforeRename].includes(contentId(current.current))) return false;
    if (stored) writeDraft(key, null);
    current.current = null;
    baseline.current = id;
    setStatus("clean");
    return true;
  }

  return { panel, setPanel, filters, setFilters, recent, setRecent, positions, remember, status, restore, replace, saved };
}
