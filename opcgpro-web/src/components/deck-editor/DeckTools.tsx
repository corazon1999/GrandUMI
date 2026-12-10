"use client";

import { useCardArtVersion } from "@/hooks/useCardArtVersion";
import { createPortal } from "react-dom";
import { useRef, useState } from "react";
import { Printer } from "lucide-react";
import { useDeckStore, type DeckEntry } from "@/store/deckStore";
import { parseCardColors } from "@/lib/colorMap";
import { advanceImageFallback, CARD_BACK_SRC, displaySrc, thumbSrc, withContentArtwork } from "@/lib/sprite";
import type { CardData } from "@/types/card";
import Modal from "@/components/ui/Modal";
import { SelectField } from "@/components/ui/FormControls";
import { BTN_PRIMARY, BTN_SECONDARY } from "@/components/ui/SiteChrome";
import { localizedArt, type CardLanguage } from "./builderRules";
import styles from "./Builder.module.css";

export function DeckArt({ card, language, art = card.sprite ?? CARD_BACK_SRC, large = false }: {
  card: CardData; language: CardLanguage; art?: string; large?: boolean;
}) {
  useCardArtVersion();
  const local = large ? displaySrc(art) : thumbSrc(art);
  const source = localizedArt(card, language, art);
  return <img key={source} src={source === art ? local : source} alt={card.name} draggable={false}
    loading={large ? undefined : "lazy"} decoding="async"
    onError={e => advanceImageFallback(e.currentTarget, [local, art, card.image])}/>;
}

export function ArtworkPicker({ leader, entries }: {
  leader: CardData | null; entries: DeckEntry[];
}) {
  useCardArtVersion();
  const cards = [...(leader ? [leader] : []), ...entries.map(entry => entry.card)].map(withContentArtwork).filter(card => card.sprites.length > 1);
  function choose(card: CardData, sprite: string) {
    const next = { ...card, sprite };
    useDeckStore.setState(state => card.type === "Leader" ? { leader: next } :
      { entries: state.entries.map(entry => entry.card.number === card.number ? { ...entry, card: next } : entry) });
  }
  return <div className={styles.artworks}>
    {cards.map(card => <section key={card.number}><h3>{card.name} · {card.number}</h3><div>
      {card.sprites.map((sprite, i) => <button key={sprite} aria-pressed={sprite === card.sprite} aria-label={`${card.name} 卡面 ${i + 1}`} onClick={() => choose(card, sprite)}>
        <DeckArt card={card} language="zh" art={sprite}/>
      </button>)}
    </div></section>)}
    {!cards.length && <p>加入有异画的卡牌后，可在这里更换卡面。</p>}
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

/** 导出方式标签栏：文本代码 / 图片 / 打印（参考稿 35 / 36 / 39 三屏共用）。 */
export type ExportTab = "text" | "image" | "print";

const EXPORT_TABS: [ExportTab, string][] = [
  ["text", "文本代码"],
  ["image", "图片"],
  ["print", "打印"],
];

export function ExportTabs({ active, onSelect }: {
  active: ExportTab; onSelect: (tab: ExportTab) => void;
}) {
  return <nav aria-label="导出方式" className="flex items-center gap-6 border-b border-outline">
    {EXPORT_TABS.map(([tab, label]) => <button
      key={tab}
      type="button"
      aria-current={tab === active ? "page" : undefined}
      onClick={() => { if (tab !== active) onSelect(tab); }}
      className={"-mb-px border-b-2 py-3 font-label text-label-md transition-colors " +
        (tab === active ? "border-primary text-primary" : "border-transparent text-on-surface-muted hover:text-on-surface")}
    >{label}</button>)}
  </nav>;
}

const PROXY_PAPER = { a4: "A4", letter: "Letter" } as const;
const PROXY_PER_PAGE = { "9": "9 张（3×3）", "8": "8 张（4×2）" } as const;

export function ProxySheets({ leader, entries, language, onClose, onSwitch }: {
  leader: CardData; entries: DeckEntry[]; language: CardLanguage; onClose: () => void;
  onSwitch?: (tab: ExportTab) => void;
}) {
  const sheet = useRef<HTMLDivElement>(null);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState("");
  const [paper, setPaper] = useState<keyof typeof PROXY_PAPER>("a4");
  const [perPage, setPerPage] = useState<"9" | "8">("9");
  const [cutline, setCutline] = useState(true);
  const [backside, setBackside] = useState(false);
  const cards = [leader, ...entries.flatMap(e => Array<CardData>(e.count).fill(e.card))];
  const perPageCount = Number(perPage);
  const pages = Math.ceil(cards.length / perPageCount);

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

  return <>
    <Modal
      open
      onClose={onClose}
      eyebrow="DECK EXPORT · PRINT"
      title="打印代理卡"
      subtitle={`${pages} 页 · ${cards.length} 张`}
      size="w880"
      mobileSheet
      footer={<>
        <button type="button" onClick={onClose} className={BTN_SECONDARY}>取消</button>
        <button type="button" onClick={print} disabled={preparing} className={BTN_PRIMARY}>
          <Printer size={16} aria-hidden="true" />
          {preparing ? "正在加载卡图" : "打印"}
        </button>
      </>}
    >
      <div className="flex flex-col gap-6">
        <ExportTabs active="print" onSelect={(tab) => onSwitch?.(tab)} />

        <div className="grid grid-cols-1 items-start gap-8 md:grid-cols-12">
          <div className="flex flex-col gap-5 md:col-span-4">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-on-surface-muted">纸张尺寸</span>
              <SelectField
                aria-label="纸张尺寸"
                value={paper}
                onChange={(e) => setPaper(e.target.value as keyof typeof PROXY_PAPER)}
              >
                {Object.entries(PROXY_PAPER).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </SelectField>
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-on-surface-muted">每页张数</span>
              <SelectField
                aria-label="每页张数"
                value={perPage}
                onChange={(e) => setPerPage(e.target.value as "9" | "8")}
              >
                {Object.entries(PROXY_PER_PAGE).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </SelectField>
            </label>

            <div className="flex flex-col gap-3 pt-1">
              <label className="inline-flex items-center gap-2 font-label text-label-sm text-on-surface">
                <input type="checkbox" checked={cutline} onChange={(e) => setCutline(e.target.checked)} className="size-4 accent-primary" />
                <span>显示裁切线</span>
              </label>
              <label className="inline-flex items-center gap-2 font-label text-label-sm text-on-surface">
                <input type="checkbox" checked={backside} onChange={(e) => setBackside(e.target.checked)} className="size-4 accent-primary" />
                <span>打印背面</span>
              </label>
            </div>

            {error && <span role="alert" className="text-label-sm text-error">{error}</span>}
          </div>

          <div className="rounded-md border border-outline bg-surface-background/40 p-4 md:col-span-8">
            <div className="grid grid-cols-3 gap-2.5">
              {/* 参考稿固定排满 9 格，不足的位置用虚线空卡位占位并标出序号 */}
              {Array.from({ length: 9 }, (_, i) => {
                const card = cards[i];
                return card ? (
                  <div
                    key={card.number + "-" + i}
                    className="flex aspect-[5/7] items-center justify-center overflow-hidden rounded border border-dashed border-outline-strong bg-surface"
                  >
                    <DeckArt card={card} language={language} />
                  </div>
                ) : (
                  <div
                    key={"empty-" + i}
                    aria-hidden="true"
                    className="flex aspect-[5/7] items-center justify-center rounded border border-dashed border-outline-strong bg-surface"
                  >
                    <span className="font-mono text-mono-sm text-on-surface-muted">{i + 1}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </Modal>

    {/* A4 实际尺寸排版：常驻 body，仅在打印时显示，避免弹窗滚动区裁切。 */}
    {createPortal(<div ref={sheet} className={styles.printRoot} data-print-root>
      {Array.from({ length: pages }, (_, page) => {
        const pageCards = cards.slice(page * perPageCount, page * perPageCount + perPageCount);
        return <div key={page} className={styles.sheetGroup}>
          <div className={styles.sheet} data-paper={paper} data-per-page={perPage} data-cutline={cutline}>
            {pageCards.map((card, i) => <DeckArt key={i} card={card} language={language} large />)}
          </div>
          {backside && <div className={styles.sheet} data-paper={paper} data-per-page={perPage} data-cutline={cutline} data-side="back">
            {pageCards.map((card, i) => <DeckArt key={i} card={card} language={language} large />)}
          </div>}
        </div>;
      })}
    </div>, document.body)}
  </>;
}
