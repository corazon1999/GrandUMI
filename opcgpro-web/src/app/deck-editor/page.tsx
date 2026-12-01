"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getCard, loadAllCards, loadCardSet } from "@/data/CardLoader";
import { getSelectedDeckName, loadDeck, nextDeckName } from "@/data/DeckMapper";
import { HOME_DECK_TEMPLATES } from "@/data/homeEditorial.mjs";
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

export default function DeckEditorPage() {
  const deckScope = useNetStore((s) => s.loggedIn ? `account:${s.account}` : "guest");
  return <DeckEditor key={deckScope} />;
}

function DeckEditor() {
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [loaded, setLoaded]       = useState(0);
  const [mobilePanel, setMobilePanel] = useState<MobilePanel>("cards");
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [draftError, setDraftError] = useState("");
  const total = DEFAULT_SEARCH_SETS.length;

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
        const params = new URLSearchParams(window.location.search);
        const templateId = params.get("template");
        const template = HOME_DECK_TEMPLATES.find(({ id }) => id === templateId);
        const requestedLeader = params.get("leader");
        const requestedDraft = templateId !== null || requestedLeader !== null;
        const isNew = requestedDraft || params.get("new") === "1";
        const selectedDeck = isNew ? null : getSelectedDeckName();
        const deck = selectedDeck ? loadDeck(selectedDeck) : null;
        const store = useDeckStore.getState();
        store.clearDeck();
        if (requestedDraft) {
          const leader = getCard(template?.leader ?? requestedLeader ?? "");
          const cards = template?.entries.flatMap(([number, count]) => Array.from({ length: count }, () => getCard(number))) ?? [];
          if (leader?.type !== "Leader" || (templateId !== null && (!template || cards.length !== 50 || cards.some((card) => !card)))) {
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
  }, []);

  if (loadState === "loading") {
    const pct = Math.round((loaded / total) * 100);
    return (
      <div
        className="flex h-screen flex-col items-center justify-center bg-gray-950 gap-4"
        style={{ height: "100dvh" }}
      >
        <p className="text-white font-bold text-lg">加载卡牌数据...</p>
        <div className="w-64 h-2 bg-gray-800 rounded-full overflow-hidden">
          <div className="h-full bg-orange-500 rounded-full transition-all duration-300"
               style={{ width: `${pct}%` }} />
        </div>
        <p className="text-gray-500 text-sm">{loaded} / {total} 个卡集</p>
      </div>
    );
  }

  if (loadState === "error") {
    return (
      <div
        className="flex h-screen items-center justify-center bg-gray-950"
        style={{ height: "100dvh" }}
      >
        <p className="text-red-400">卡牌数据加载失败，请刷新页面重试</p>
      </div>
    );
  }

  return (
    <div
      data-deck-editor-page
      className="relative box-border flex h-screen flex-col overflow-hidden bg-gray-950 transition-[padding] duration-200"
      style={{
        height: "100dvh",
        paddingTop: "max(var(--layout-safe-top, env(safe-area-inset-top)), var(--global-announcement-height, 0px))",
      }}
    >
      {/* 手机竖屏主导航：牌池与卡组各自占满可用宽度，避免三栏互相挤压。 */}
      <nav
        data-deck-mobile-nav
        className="grid min-h-16 shrink-0 grid-cols-[auto_auto_1fr_1fr] border-b border-gray-800 bg-gray-950 [padding-right:calc(var(--layout-safe-right,env(safe-area-inset-right))+3.875rem)] md:hidden"
        aria-label="卡组编辑视图"
      >
        <Link
          href="/home"
          data-deck-mobile-back
          className="flex min-h-11 min-w-11 items-center justify-center border-r border-gray-800 px-2 text-sm text-gray-400 transition-colors hover:bg-gray-900 hover:text-white"
          title="返回大厅"
          aria-label="返回大厅"
        >
          ←
        </Link>
        <button
          type="button"
          onClick={() => setMobileFiltersOpen(true)}
          className="px-4 text-xs font-bold text-orange-300 transition-colors hover:bg-gray-900"
          aria-expanded={mobileFiltersOpen}
          aria-controls="deck-mobile-filters"
        >
          ☰ 筛选
        </button>
        <button
          type="button"
          onClick={() => setMobilePanel("cards")}
          className={`border-l border-gray-800 text-sm font-bold transition-colors ${
            mobilePanel === "cards" ? "bg-gray-900 text-white" : "text-gray-500"
          }`}
          aria-pressed={mobilePanel === "cards"}
        >
          牌池
        </button>
        <button
          type="button"
          onClick={() => setMobilePanel("deck")}
          className={`border-l border-gray-800 text-sm font-bold transition-colors ${
            mobilePanel === "deck" ? "bg-gray-900 text-white" : "text-gray-500"
          }`}
          aria-pressed={mobilePanel === "deck"}
        >
          卡组
        </button>
      </nav>

      <header data-deck-desktop-header className="hidden min-h-16 shrink-0 items-center gap-4 border-b border-slate-800 bg-slate-950 px-5 pr-16 md:flex">
        <Link href="/home" data-deck-editor-back-link aria-label="返回大厅" className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-bold text-slate-300 hover:bg-slate-800 hover:text-white focus-visible:outline-2 focus-visible:outline-orange-300">← 返回</Link>
        <h1 className="text-xl font-black text-white">构建卡组</h1>
      </header>

      {draftError && <p role="status" className="shrink-0 border-b border-amber-500/25 bg-amber-950/40 px-4 py-2 text-sm text-amber-200">{draftError}</p>}
      <div data-deck-workspace className="relative flex min-h-0 min-w-0 flex-1 flex-col md:flex-row md:gap-2 md:p-2 xl:mx-auto xl:w-full xl:max-w-[102rem]">
        <div className="contents md:flex md:min-w-0 md:flex-1 md:overflow-hidden md:rounded-xl md:border md:border-slate-800 md:bg-slate-950">
          {/* 卡池与筛选共用一栏。手机端的筛选按需覆盖卡池。 */}
          <aside
            id="deck-mobile-filters"
            data-deck-search-panel
            className={`${mobileFiltersOpen ? "absolute inset-0 z-40 flex" : "hidden"} w-full shrink-0 border-r border-gray-800 bg-gray-950 md:static md:flex md:w-[10.5rem] xl:w-48`}
          >
            <div className="min-h-0 min-w-0 flex-1">
              <SearchPanel onClose={() => setMobileFiltersOpen(false)} />
            </div>
          </aside>

          <main
            data-deck-card-pool
            className={`${mobilePanel === "cards" ? "block" : "hidden"} min-h-0 min-w-0 flex-1 overflow-hidden pb-[env(safe-area-inset-bottom)] md:block md:pb-0`}
          >
            <SearchResultPanel />
          </main>
        </div>
        <aside
          data-deck-editor-panel
          className={`${mobilePanel === "deck" ? "block" : "hidden"} min-h-0 min-w-0 flex-1 overflow-hidden border-gray-800 pb-[env(safe-area-inset-bottom)] md:block md:w-[20rem] md:flex-none md:rounded-xl md:border md:bg-slate-950 lg:w-96`}
        >
          <DeckInfoPanel initialName={draftName || undefined} />
        </aside>
      </div>
    </div>
  );
}
