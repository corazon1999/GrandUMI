"use client";

import { useEffect, useState } from "react";
import styles from "@/components/home/Campaign.module.css";
import type { DeckDraft } from "@/components/home/homeLocation";
import { getCard, loadAllCards, loadCardSet } from "@/data/CardLoader";
import { getSelectedDeckName, loadDeck, nextDeckName } from "@/data/DeckMapper";
import { HOME_DECK_TEMPLATES } from "@/data/homeEditorial.mjs";
import { publishedMetaDecks } from "@/lib/publishedMetaDeck";
import { DEFAULT_SEARCH_SETS, ALL_SET_NAMES } from "@/data/cardSets";
import { useDeckStore } from "@/store/deckStore";
import type { CardData } from "@/types/card";
import { useNetStore } from "@/store/netStore";
import SearchPanel from "@/components/deck-editor/SearchPanel";
import SearchResultPanel from "@/components/deck-editor/SearchResultPanel";
import DeckInfoPanel from "@/components/deck-editor/DeckInfoPanel";

type LoadState = "loading" | "done" | "error";
type MobilePanel = "cards" | "deck";

const GRID_COLS_KEY = "deckEditor_gridCols";

export default function DeckEditorWorkspace({ draft = {} }: { draft?: DeckDraft }) {
  const deckScope = useNetStore((s) => s.loggedIn ? `account:${s.account}` : "guest");
  const { fresh = false, leader, template } = draft;
  return <DeckEditor key={JSON.stringify([deckScope, fresh, leader, template])} fresh={fresh} requestedLeader={leader} templateId={template} />;
}

function DeckEditor({ fresh, requestedLeader, templateId }: { fresh: boolean; requestedLeader?: string; templateId?: string }) {
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [loaded, setLoaded]       = useState(0);
  const [mobilePanel, setMobilePanel] = useState<MobilePanel>("cards");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [draftError, setDraftError] = useState("");
  const total = DEFAULT_SEARCH_SETS.length;
  const cardCount = useDeckStore((state) => state.totalCards());

  useEffect(() => {
    let cancelled = false;
    const previousFormat = useDeckStore.getState().format;
    let temporaryFormat = false;
    // 从 localStorage 恢复列数设置
    const saved = parseInt(localStorage.getItem(GRID_COLS_KEY) ?? "", 10);
    if (!isNaN(saved)) useDeckStore.getState().setGridColumns(saved);

    async function load() {
      try {
        // 快速通道：一次请求合并单包（永久缓存，重复访问秒进）
        try {
          await loadAllCards();
          setLoaded(total);
        } catch {
          // 单包缺失/失败时回退：并行逐集加载，进度条随每个完成递增
          await Promise.all(
            DEFAULT_SEARCH_SETS.map((setName) =>
              loadCardSet(setName)
                .then(() => setLoaded((n) => n + 1))
                .catch(() => { setLoaded((n) => n + 1); }),
            ),
          );
          const remaining = ALL_SET_NAMES.filter((s) => !DEFAULT_SEARCH_SETS.includes(s));
          await Promise.all(remaining.map((s) => loadCardSet(s).catch(() => {})));
        }
        if (cancelled) return;
        let template: {title:string;leader:string;entries:[string,number][]}|undefined=HOME_DECK_TEMPLATES.find(({ id }) => id === templateId);
        if(requestedLeader && templateId && /^published-[a-f0-9]{64}$/.test(templateId)) {
          const [published]=await publishedMetaDecks(requestedLeader,templateId.slice(10));
          if(cancelled)return;
          if(published?.cards?.length===50)template={title:published.title,leader:published.leader,entries:published.cards.map(code=>[code,1])};
        }
        const requestedDraft = templateId !== undefined || requestedLeader !== undefined;
        const isNew = requestedDraft || fresh;
        const selectedDeck = isNew ? null : getSelectedDeckName();
        const deck = selectedDeck ? loadDeck(selectedDeck) : null;
        const store = useDeckStore.getState();
        store.clearDeck();
        if (requestedDraft) {
          const leader = getCard(template?.leader ?? requestedLeader ?? "");
          const cards = template?.entries.flatMap(([number, count]) => Array.from({ length: count }, () => getCard(number))) ?? [];
          if (leader?.type !== "Leader" || (templateId !== undefined && (!template || cards.length !== 50 || cards.some((card) => !card)))) {
            setDraftError("这份首页组卡内容暂时无法载入，可以从空白卡组开始。");
          } else {
            // 首页模板使用通用格式，只改变当前草稿。已有保存和默认格式偏好不变。
            temporaryFormat = previousFormat !== "Unrestricted";
            useDeckStore.setState({ format: "Unrestricted" });
            store.setLeader(leader);
            (cards as CardData[]).forEach((card) => store.addCard(card));
            setDraftName(nextDeckName(template?.title ?? leader.name));
            setMobilePanel(template ? "deck" : "cards");
          }
        } else if (deck) {
          store.setLeader(deck.leader);
          deck.cards.forEach((card) => store.addCard(card));
        }
        setLoadState("done");
      } catch {
        if (!cancelled) setLoadState("error");
      }
    }
    void load();
    return () => {
      cancelled = true;
      if (temporaryFormat && useDeckStore.getState().format === "Unrestricted") useDeckStore.setState({ format: previousFormat });
    };
  }, [fresh, requestedLeader, templateId]);

  if (loadState === "loading") {
    const pct = Math.round((loaded / total) * 100);
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4" role="status">
        <p className="text-lg font-bold">正在装载卡牌数据</p>
        <progress className="w-52 accent-amber-600" max={100} value={pct} />
        <p className={styles.muted}>{loaded} / {total} 个卡集</p>
      </div>
    );
  }

  if (loadState === "error") {
    return <p role="alert" className="grid h-full place-items-center text-rose-200">卡牌数据加载失败，请刷新页面重试</p>;
  }

  return (
    <div
      data-paper-ui
      data-deck-editor-page
      className={styles.editor + " relative flex h-full min-h-0 flex-col overflow-hidden"}
    >
      <header className={styles.editorBar + " flex min-h-12 flex-wrap items-center gap-2 py-2"}>
        <h1 className={styles.heading + " m-0 mr-auto px-2 text-lg"}>构建卡组</h1>
        <button type="button" className={styles.control + " min-h-11 px-3 text-sm font-bold"} onClick={() => { setMobilePanel("cards"); setFiltersOpen(!filtersOpen); }}
          aria-expanded={filtersOpen} aria-controls="deck-mobile-filters">筛选</button>
        <div data-deck-mobile-nav role="group" aria-label="卡组编辑视图" className="flex gap-1 @[768px]:hidden">
          <button type="button" className={styles.control + " min-h-11 px-2 text-sm"} onClick={() => setMobilePanel("cards")} aria-pressed={mobilePanel === "cards"}>牌池</button>
          <button type="button" className={styles.control + " min-h-11 px-2 text-sm"} onClick={() => setMobilePanel("deck")} aria-pressed={mobilePanel === "deck"}>卡组 · {cardCount}</button>
        </div>
      </header>

      {draftError && <p role="status" className="shrink-0 border-b border-amber-500/25 bg-amber-950/40 px-4 py-2 text-sm text-amber-200">{draftError}</p>}
      <div data-deck-workspace className={styles.editorGrid + " relative flex min-h-0 min-w-0 flex-1 gap-2"}>
        <div className={(mobilePanel === "cards" ? "flex" : "hidden") + " min-h-0 min-w-0 flex-1 flex-col @[768px]:flex"}>
          <aside id="deck-mobile-filters" data-deck-search-panel
            className={styles.paper + " max-h-[min(46cqh,22rem)] shrink-0 overflow-y-auto " + (filtersOpen ? "block" : "hidden")}>
            <SearchPanel onClose={() => setFiltersOpen(false)} />
          </aside>
          <section data-deck-card-pool aria-label="牌池" className={styles.paper + " min-h-0 min-w-0 flex-1 overflow-hidden"}>
            <SearchResultPanel />
          </section>
        </div>
        <aside data-deck-editor-panel aria-label="卡组"
          className={styles.paper + " min-h-0 min-w-0 flex-1 overflow-hidden @[768px]:block @[768px]:w-[min(43%,39rem)] @[768px]:flex-none " + (mobilePanel === "deck" ? "block" : "hidden")}>
          <DeckInfoPanel initialName={draftName || undefined} />
        </aside>
      </div>
    </div>
  );
}
