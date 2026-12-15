"use client";

import { useState } from "react";
import { useDeckStore } from "@/store/deckStore";
import CardItem from "@/components/ui/CardItem";
import port from "@/components/home/Campaign.module.css";
import type { CardData } from "@/types/card";
import DeckLab from "@/components/study/DeckLab";

export default function SimulatePanel() {
  const leader = useDeckStore((s) => s.leader);
  const entries = useDeckStore((s) => s.entries);
  const [hand, setHand] = useState<CardData[]>([]);
  const [drawPile, setDrawPile] = useState<CardData[]>([]);

  const initSimulate = () => {
    const deck: CardData[] = entries.flatMap((e) =>
      Array(e.count).fill(e.card)
    );
    const shuffled = [...deck];
    for (let index = shuffled.length - 1; index > 0; index--) {
      const pick = Math.floor(Math.random() * (index + 1));
      [shuffled[index], shuffled[pick]] = [shuffled[pick], shuffled[index]];
    }
    setHand(shuffled.slice(0, 5));
    setDrawPile(shuffled.slice(5));
  };

  const draw = () => {
    if (drawPile.length === 0) return;
    setHand((h) => [...h, drawPile[0]]);
    setDrawPile((d) => d.slice(1));
  };

  const reset = () => {
    setHand([]);
    setDrawPile([]);
  };

  return (
    <div className="flex flex-col h-full overflow-y-auto p-4 gap-4">
      <h2 className="text-on-surface font-bold text-sm">模拟抽卡</h2>
      {leader && entries.length>0 && <DeckLab leader={leader} entries={entries} />}

      <div className="flex gap-2">
        <button
          onClick={initSimulate}
          className={port.control + " " + port.primary + " min-h-11 flex-1 text-xs font-bold"}
        >
          开始模拟
        </button>
        <button
          onClick={draw}
          disabled={drawPile.length === 0}
          className={port.control + " min-h-11 flex-1 text-xs"}
        >
          抽一张
        </button>
        <button
          onClick={reset}
          className={port.control + " min-h-11 px-3 text-xs"}
        >
          重置
        </button>
      </div>

      {leader && (
        <div className="flex items-center gap-2">
          <span className="text-on-surface-muted text-xs">领航</span>
          <CardItem card={leader} size="sm" />
        </div>
      )}

      <div>
        <p className="text-on-surface-muted text-xs mb-2">
          手牌 ({hand.length}) · 剩余 {drawPile.length} 张
        </p>
        <div className="flex flex-wrap gap-2">
          {hand.map((card, i) => (
            <CardItem key={`${card.number}-${i}`} card={card} size="sm" />
          ))}
          {hand.length === 0 && (
            <p className="text-on-surface-muted text-xs">点击"开始模拟"洗牌抽手</p>
          )}
        </div>
      </div>
    </div>
  );
}
