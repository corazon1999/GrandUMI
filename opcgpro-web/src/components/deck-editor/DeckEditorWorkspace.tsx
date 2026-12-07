"use client";

import { useEffect, useState } from "react";
import styles from "@/components/home/Campaign.module.css";
import { SelectField } from "@/components/ui/FormControls";
import { PillTabList } from "@/components/ui/PillTabList";
import { TAB_ACTIVE, TAB_BASE, TAB_IDLE } from "@/components/ui/SiteChrome";
import type { DeckDraft } from "@/components/home/homeLocation";
import { getCard, loadAllCards, loadCardSet } from "@/data/CardLoader";
import { deckExists, getSelectedDeckName, loadDeck, nextDeckName } from "@/data/DeckMapper";
import { HOME_DECK_TEMPLATES } from "@/data/homeEditorial.mjs";
import { publishedMetaDecks } from "@/lib/publishedMetaDeck";
import { DEFAULT_SEARCH_SETS, ALL_SET_NAMES } from "@/data/cardSets";
import { useDeckStore } from "@/store/deckStore";
import { useContentVersion } from "@/hooks/useCardArtVersion";
import type { CardData } from "@/types/card";
import { useNetStore } from "@/store/netStore";
import ui from "./Builder.module.css";
import { readSharedDeck, type CardLanguage } from "./builderRules";
import SearchResultPanel from "@/components/deck-editor/SearchResultPanel";
import DeckInfoPanel from "@/components/deck-editor/DeckInfoPanel";

type LoadState = "loading" | "done" | "error";
type MobilePanel = "cards" | "deck";

export default function DeckEditorWorkspace({ draft = {} }: { draft?: DeckDraft }) {
  const deckScope = useNetStore((s) => s.loggedIn ? `account:${s.account}` : "guest");
  const edit = deckScope === "guest" ? undefined : draft.edit;
  return <DeckEditor key={JSON.stringify([deckScope, draft])} draft={{ ...draft, edit }} />;
}

function DeckEditor({ draft }: { draft: DeckDraft }) {
  const { edit, fresh, leader: requestedLeader, template: templateId, shared, title, extended } = draft;
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [loaded, setLoaded] = useState(0);
  const [mobilePanel, setMobilePanel] = useState<MobilePanel>("cards");
  const [language, setLanguage] = useState<CardLanguage>("zh");
  const [draftName, setDraftName] = useState("");
  const [draftError, setDraftError] = useState("");
  const total = DEFAULT_SEARCH_SETS.length;
  const leaderNumber = useDeckStore(state => state.leader?.number);
  const [poolRevision, setPoolRevision] = useState(0);
  const cardCount = useDeckStore((state) => state.totalCards());
  const contentVersion = useContentVersion();

  useEffect(() => {
    if (loadState !== "done" || !contentVersion) return;
    const latest = (card: CardData): CardData => {
      const current = getCard(card.number);
      return current ? { ...current, sprite: card.sprite } : { ...card, playability: "pending" };
    };
    useDeckStore.setState(state => ({
      leader: state.leader && latest(state.leader),
      entries: state.entries.map(entry => ({ ...entry, card: latest(entry.card) })),
    }));
  }, [loadState, contentVersion]);

  useEffect(() => {
    let cancelled = false;
    const previousFormat = useDeckStore.getState().format;
    let temporaryFormat = false;
    const savedLanguage = localStorage.getItem("deckEditor_cardLanguage");
    if (savedLanguage === "ja" || savedLanguage === "en") setLanguage(savedLanguage);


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
        const isNew = requestedDraft || fresh || shared !== undefined;
        const selectedDeck = isNew ? null : edit ?? getSelectedDeckName();
        const deck = selectedDeck && deckExists(selectedDeck) ? loadDeck(selectedDeck) : null;
        const store = useDeckStore.getState();
        store.clearDeck();
        useDeckStore.setState({ filterType: "Leader", searchQuery: "", filterHasTrigger: false, filterShowSub1: shared ? !!extended : false });
        if (shared !== undefined) {
          const result = readSharedDeck(shared);
          if (!result) setDraftError("分享链接中的卡组无法识别。");
          else {
            store.setLeader(result.leader);
            for (const entry of result.entries) {
              for (let i = 0; i < entry.count; i++) store.addCard(entry.card);
            }
            setDraftName(nextDeckName(title?.trim() || "分享的卡组"));
          }
        } else if (requestedDraft) {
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
          setDraftName(selectedDeck ?? "");
          store.setLeader(deck.leader);
          deck.cards.forEach((card) => store.addCard(card));
        } else if (edit) {
          setDraftName(nextDeckName());
          setDraftError("这副卡组暂时无法载入，请在「我的卡组」中重新选择。");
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
  }, [edit, fresh, requestedLeader, templateId, shared, title, extended]);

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
    return <p role="alert" className="grid h-full place-items-center px-4 text-center text-error">卡牌数据加载失败，请刷新页面重试</p>;
  }

  const languagePicker = (
    <label className="inline-flex items-center gap-2 text-label-sm text-on-surface-muted">
      <span>语言</span>
      <SelectField
        aria-label="卡片语言"
        value={language}
        onChange={e => {
          const value = e.target.value as CardLanguage;
          setLanguage(value);
          localStorage.setItem("deckEditor_cardLanguage", value);
        }}
        className="min-h-9 w-auto px-0 py-1 text-xs"
        wrapperClassName="w-auto min-w-[7rem]"
      >
        <option value="zh">简体中文</option><option value="ja">日本語</option><option value="en">English</option>
      </SelectField>
    </label>
  );

  return (
    <div data-paper-ui data-deck-editor-page className={ui.page}>
      <div className="stitch-workbench mx-auto flex flex-col gap-gutter-lg px-page-margin py-6">
        {draftError && <p role="alert" className="rounded-[8px] border border-error/30 bg-error/10 px-4 py-2 text-body-sm text-error">{draftError}</p>}
        <PillTabList data-deck-mobile-nav className="grid w-full grid-cols-2 lg:hidden" role="tablist" aria-label="卡组编辑视图">
          <button
            type="button"
            role="tab"
            onClick={() => setMobilePanel("cards")}
            aria-selected={mobilePanel === "cards"}
            className={TAB_BASE + " " + (mobilePanel === "cards" ? TAB_ACTIVE : TAB_IDLE)}
          >
            牌池
          </button>
          <button
            type="button"
            role="tab"
            onClick={() => setMobilePanel("deck")}
            aria-selected={mobilePanel === "deck"}
            className={TAB_BASE + " " + (mobilePanel === "deck" ? TAB_ACTIVE : TAB_IDLE)}
          >
            卡组 · {cardCount}
          </button>
        </PillTabList>
        <div data-deck-workspace className="grid grid-cols-1 items-start gap-gutter-lg lg:grid-cols-12">
          <DeckInfoPanel
        data-deck-editor-panel
            initialName={draftName || undefined}
            language={language}
            languageSlot={languagePicker}
            mobileHidden={mobilePanel !== "deck"}
            onPickLeader={() => { setMobilePanel("cards"); setPoolRevision(n => n + 1); useDeckStore.setState({ filterType: "Leader", searchQuery: "", filterHasTrigger: false }); }}
          />
          <section
            data-deck-card-pool
            aria-label="卡牌池"
            className={`lg:col-span-7 flex-col gap-4 rounded-[12px] border border-outline bg-surface p-5 shadow-sm ${mobilePanel === "cards" ? "flex" : "hidden lg:flex"}`}
          >
            <SearchResultPanel key={JSON.stringify([leaderNumber, poolRevision])} language={language} />
          </section>
        </div>
      </div>
    </div>
  );
}
