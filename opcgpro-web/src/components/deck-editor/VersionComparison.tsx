"use client";

import { useState } from "react";
import { loadDeck, type SavedDeck } from "@/data/DeckMapper";
import type { DeckEntry } from "@/store/deckStore";
import Modal from "@/components/ui/Modal";
import { BTN_SECONDARY } from "@/components/ui/SiteChrome";
import { compareEntries, summarize, type Composition } from "./deckMetrics";
import ui from "./Workbench.module.css";

function readSaved(saved: SavedDeck): Composition | null {
  const deck = loadDeck(saved.name);
  if (!deck || deck.cards.length !== saved.cards.length) return null;
  const entries = new Map<string, DeckEntry>();
  for (const card of deck.cards) {
    const old = entries.get(card.number);
    entries.set(card.number, { card, count: (old?.count ?? 0) + 1 });
  }
  return { leader: deck.leader, entries: [...entries.values()] };
}

export default function VersionComparison({ name, saved, initial, current, pinned, pin, close }: {
  name: string;
  saved: Record<string, SavedDeck>;
  initial: Composition;
  current: Composition;
  pinned: Composition | null;
  pin: (deck: Composition) => void;
  close: () => void;
}) {
  const [source, setSource] = useState(pinned ? "pinned" : Object.hasOwn(saved, name) ? "saved:" + name : "initial");
  const item = saved[source.slice(6)];
  const base = source === "initial" ? initial : source === "pinned" ? pinned : item && readSaved(item);
  return <Modal open title="版本对比" size="w740" mobileSheet onClose={close}>
    <div className={ui.compare}>
      <label>对比基准
        <select value={source} onChange={e => setSource(e.target.value)}>
          <option value="initial">本次打开时</option>
          {pinned && <option value="pinned">本次标记的版本</option>}
          {Object.values(saved).sort((a, b) => b.updatedAt - a.updatedAt).map(deck =>
            <option key={deck.name} value={"saved:" + deck.name}>已保存 · {deck.name}</option>)}
        </select>
      </label>
      <button type="button" className={BTN_SECONDARY} onClick={() => { pin(current); setSource("pinned"); }}>标记当前版本</button>
    </div>
    <p className="mb-4 text-body-sm text-on-surface-muted">左侧为基准，右侧为当前构筑。标记仅在本次编辑期间保留。</p>
    {base ? <Changes before={base} after={current}/> : <p role="alert">无法完整读取该版本，请重新选择。</p>}
  </Modal>;
}

function Changes({before, after}: { before: Composition; after: Composition }) {
  const old = summarize(before.entries);
  const next = summarize(after.entries);
  const changes = compareEntries(before.entries, after.entries);
  const changedLeader = before.leader?.number !== after.leader?.number || before.leader?.sprite !== after.leader?.sprite;
  return <div className={ui.changes}>
    <div><strong>领袖</strong><span>{before.leader?.name || "未选择"} → {after.leader?.name || "未选择"}</span></div>
    {changedLeader && <div><span>领袖变更</span><span>{before.leader?.number === after.leader?.number ? "更换异画" :
      `${before.leader?.number ?? "—"} → ${after.leader?.number ?? "—"}`}</span></div>}
    <div><strong>主卡组</strong><span>{old.total} → {next.total}</span></div>
    <div><strong>平均费用</strong><span>{old.average} → {next.average}</span></div>
    {[...new Set([...old.groups.反击.keys(), ...next.groups.反击.keys()])].map(value =>
      <div key={value}><span>{value === "无反击" ? value : "+" + value + " 反击"}</span>
        <span>{old.groups.反击.get(value) ?? 0} → {next.groups.反击.get(value) ?? 0}</span></div>)}
    <h3>主卡变动 · {changes.length} 种</h3>
    {!changes.length && <p>主卡数量和卡面均未变化。</p>}
    {changes.sort((a,b) => b.delta - a.delta).map(({ card, count, previous, delta, art }) =>
      <div key={card.number}><span>{card.name} · {card.number}{art && " · 异画变更"}</span>
        <span>{previous} → {count} {delta !== 0 && <b className={delta > 0 ? "text-success" : "text-error"}>{delta > 0 ? "+" : ""}{delta}</b>}</span>
      </div>)}
  </div>;
}
