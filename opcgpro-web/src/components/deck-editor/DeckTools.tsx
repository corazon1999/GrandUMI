"use client";

import { useCardArtVersion } from "@/hooks/useCardArtVersion";
import { createPortal } from "react-dom";
import { useRef, useState } from "react";
import { useDeckStore, type DeckEntry } from "@/store/deckStore";
import { parseCardColors } from "@/lib/colorMap";
import { advanceImageFallback, CARD_BACK_SRC, displaySrc, thumbSrc, withContentArtwork } from "@/lib/sprite";
import type { CardData } from "@/types/card";
import { localizedArt, type CardLanguage } from "./builderRules";
import styles from "./Builder.module.css";

export function DeckArt({ card, language, art = card.sprite ?? CARD_BACK_SRC, large = false }: {
  card: CardData; language: CardLanguage; art?: string; large?: boolean;
}) {
  useCardArtVersion();
  const local = large ? displaySrc(art) : thumbSrc(art);
  const source = localizedArt(card, language, art);
  return <img key={source} src={source === art ? local : source} alt={card.name} draggable={false}
    onError={e => advanceImageFallback(e.currentTarget, [local, art, card.image])}/>;
}

export function ArtworkPicker({ leader, entries, don, onDon, onlyDon }: {
  leader: CardData | null; entries: DeckEntry[]; don: number; onDon: (value: number) => void; onlyDon: boolean;
}) {
  useCardArtVersion();
  const cards = [...(leader ? [leader] : []), ...entries.map(entry => entry.card)].map(withContentArtwork).filter(card => card.sprites.length > 1);
  function choose(card: CardData, sprite: string) {
    const next = { ...card, sprite };
    useDeckStore.setState(state => card.type === "Leader" ? { leader: next } :
      { entries: state.entries.map(entry => entry.card.number === card.number ? { ...entry, card: next } : entry) });
  }
  return <div className={styles.artworks}>
    <h3>DON!! 卡面</h3>
    <div>{[1, 2, 3].map(id => <button key={id} aria-label={`选择 DON!! 卡面 ${id}`} aria-pressed={don === id} onClick={() => onDon(id)}>
      <img src={`/deck-builder/don-${id}.webp`} alt={`DON!! ${id}`}/>
    </button>)}</div>
    {!onlyDon && cards.map(card => <section key={card.number}><h3>{card.name} · {card.number}</h3><div>
      {card.sprites.map((sprite, i) => <button key={sprite} aria-pressed={sprite === card.sprite} aria-label={`${card.name} 卡面 ${i + 1}`} onClick={() => choose(card, sprite)}>
        <DeckArt card={card} language="zh" art={sprite}/>
      </button>)}
    </div></section>)}
    {!onlyDon && !cards.length && <p>加入有异画的卡牌后，可在这里更换卡面。</p>}
  </div>;
}

export function DeckBreakdown({ entries }: { entries: DeckEntry[] }) {
  const groups = { 颜色: new Map<string, number>(), 类型: new Map<string, number>(), 反击: new Map<string, number>(), 特征: new Map<string, number>() };
  const types = { Character: "角色", Event: "事件", Stage: "场地", Leader: "领袖" };
  for (const { card, count } of entries) {
    const values = { 颜色: parseCardColors(card.color), 类型: [types[card.type]], 反击: [card.counter ? "+" + card.counter : "无反击"], 特征: card.keyWords };
    for (const key of Object.keys(groups) as (keyof typeof groups)[]) {
      for (const value of values[key]) groups[key].set(value, (groups[key].get(value) ?? 0) + count);
    }
  }
  const total = entries.reduce((n, e) => n + e.count, 0);
  const cost = entries.reduce((n, e) => n + e.card.cost * e.count, 0);
  return <div className={styles.breakdown}><strong>平均费用 {total ? (cost / total).toFixed(1) : "0"}</strong>
    {Object.entries(groups).map(([key, group]) => <div key={key}><b>{key}</b>
      {[...group].sort((a, b) => b[1] - a[1]).map(([label, n]) => <span key={label}>{label} {n}</span>)}
    </div>)}</div>;
}

export function ProxySheets({ leader, entries, language, onClose }: {
  leader: CardData; entries: DeckEntry[]; language: CardLanguage; onClose: () => void;
}) {
  const sheet = useRef<HTMLDivElement>(null);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState("");
  const cards = [leader, ...entries.flatMap(e => Array<CardData>(e.count).fill(e.card))];
  async function print() {
    setPreparing(true);
    setError("");
    try {
      await Promise.all(Array.from(sheet.current!.querySelectorAll("img"), img => img.decode()));
      window.print();
    } catch {
      setError("部分卡图尚未加载，请稍后重试。");
    } finally {
      setPreparing(false);
    }
  }
  return createPortal(<div className={styles.proxy} role="dialog" aria-modal="true" aria-label="打印代理卡" onKeyDown={e => { if (e.key === "Escape") onClose(); }}>
    <header><b>打印代理卡</b><span>{cards.length} 张 · A4 实际尺寸</span>
      <button autoFocus disabled={preparing} onClick={print}>{preparing ? "正在加载卡图" : "打印"}</button><button onClick={onClose}>关闭</button>{error && <span role="alert">{error}</span>}
    </header>
    <div ref={sheet}>{Array.from({ length: Math.ceil(cards.length / 9) }, (_, page) => <div className={styles.sheet} key={page}>
      {cards.slice(page * 9, page * 9 + 9).map((card, i) => <DeckArt key={i} card={card} language={language} large/>)}
    </div>)}</div>
  </div>, document.body);
}
