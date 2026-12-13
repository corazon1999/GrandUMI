"use client";

import { create } from "zustand";
import type { LogCardReference } from "@/types/net";

// 日志指向与出牌、攻击、贴咚的选中态相互独立。整行展示涉及的实例，具体链接只展示该张。
const useHighlight = create<{ line?: LogCardReference[]; cards: LogCardReference[] }>(() => ({ cards: [] }));

export function highlightLogCards(line?: LogCardReference[], cards = line) {
  if (line?.length) useHighlight.setState({ line, cards: cards ?? [] });
}

export function clearLogCards(line?: LogCardReference[]) {
  if (line && useHighlight.getState().line === line) useHighlight.setState({ line: undefined, cards: [] });
}

export default function LogCardHighlight({ id, number, tapped }: { id: string; number: string; tapped: boolean }) {
  const active = useHighlight((state) => state.cards.some((card) => card.id === id && card.number === number));
  if (!active) return null;
  return (
    <span
      data-log-card-highlight={id}
      aria-hidden="true"
      className={`pointer-events-none absolute -inset-1 z-40 rounded-lg border-[3px] border-cyan-200 bg-cyan-200/10 shadow-[0_0_16px_4px_#22d3eeb3] outline-2 outline-slate-950/80 ${tapped ? "rotate-90" : ""}`}
    />
  );
}
