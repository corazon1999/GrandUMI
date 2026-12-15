"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUpToLine, Layers, LayoutGrid } from "lucide-react";
import { confirmDiscard, draftKey, readDraft } from "@/data/deckDraft";
import { useDeckRecovery } from "./useDeckRecovery";
import { cleanFilters } from "./SearchPanel";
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
import work from "./Workbench.module.css";
import ColumnDivider from "./ColumnDivider";
import { linkFacet } from "./deckMetrics";
import { readSharedDeck, type CardLanguage } from "./builderRules";
import SearchResultPanel from "@/components/deck-editor/SearchResultPanel";
import DeckInfoPanel from "@/components/deck-editor/DeckInfoPanel";

type LoadState = "loading" | "done" | "error";

export default function DeckEditorWorkspace({ draft = {} }: { draft?: DeckDraft }) {
  const account = useNetStore(s => s.loggedIn ? s.account : "");
  const [revision, setRevision] = useState(0);
  const scope = draftKey(account);
  return <DeckEditor key={JSON.stringify([scope, draft, revision])} scope={scope}
    draft={{ ...draft, edit: account ? draft.edit : undefined }} reload={() => setRevision(n => n + 1)} />;
}

function DeckEditor({ draft, scope, reload }: { draft: DeckDraft; scope: string; reload: () => void }) {
  const { edit, fresh, leader: requestedLeader, template: templateId, shared, title, extended } = draft;
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [loaded, setLoaded] = useState(0);
  const [language, setLanguage] = useState<CardLanguage>("zh");
  const [draftName, setDraftName] = useState("");
  const [draftError, setDraftError] = useState("");
  const total = DEFAULT_SEARCH_SETS.length;
  const leaderNumber = useDeckStore(state => state.leader?.number);
  const [poolRevision, setPoolRevision] = useState(0);
  const mainSize = useDeckStore((state) => state.getMainSize());
  const cardCount = useDeckStore((state) => state.totalCards());
  const contentVersion = useContentVersion();
  const source = JSON.stringify([edit, fresh, requestedLeader, templateId, shared]);
  const recovery = useDeckRecovery(scope, source, loadState === "done", draftName);
  const { panel: mobilePanel, setPanel: setMobilePanel, restore, setRecent, positions, remember, status } = recovery;
  const pageRef = useRef<HTMLDivElement>(null);
  const poolRef = useRef<HTMLDivElement | null>(null);
  const lastLeader = useRef<string | undefined>(undefined);
  const [canReturn, setCanReturn] = useState(false);
  const added = useCallback((number: string) => {
    setRecent(number);
    if (!pageRef.current?.querySelector<HTMLElement>("[data-deck-editor-panel]")?.offsetWidth) remember("deck", 0);
  }, [setRecent, remember]);
  const onPoolScroll = useCallback((top: number) => {
    remember("cards", top);
    setCanReturn(top > 120);
  }, [remember]);

  const { setFilters } = recovery;
  useLayoutEffect(() => {
    if (loadState !== "done") return;
    if (lastLeader.current && lastLeader.current !== leaderNumber) {
      setFilters({});
      remember("cards", 0);
      setRecent("");
    }
    lastLeader.current = leaderNumber;
  }, [loadState, leaderNumber, remember, setFilters, setRecent]);

  useLayoutEffect(() => {
    const page = pageRef.current;
    if (!page || loadState !== "done") return;
    if (mobilePanel === "deck") {
      page.scrollTop = positions.current.deckTop;
      setCanReturn(page.scrollTop > 120);
    } else {
      page.scrollTop = 0;
      setCanReturn(positions.current.poolTop > 120);
    }
  }, [loadState, mobilePanel, positions]);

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
    try {
      const savedLanguage = localStorage.getItem("deckEditor_cardLanguage");
      if (savedLanguage === "ja" || savedLanguage === "en") setLanguage(savedLanguage);
    } catch { /* 隐私模式仍允许使用默认语言组卡。 */ }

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
        const saved = readDraft(scope);
        const explicit = edit || fresh || requestedLeader || templateId || shared !== undefined;
        if (saved && (!explicit || saved.source === source || !confirmDiscard(scope, "切换卡组"))) {
          const resolve = ({ number, sprite }: { number: string; sprite?: string }) => {
            const card = getCard(number);
            if (!card) throw new Error("草稿卡牌尚未加载");
            return sprite ? { ...card, sprite } : card;
          };
          const leader = saved.leader && resolve(saved.leader);
          const entries = saved.entries.map(c => ({card: resolve(c), count: c.count}));
          // 一次性恢复，避免载入中间态或未满编的草稿被清空。
          useDeckStore.setState({
            leader, entries, notice: null, filterColors: [], searchQuery: saved.query,
            filterType: saved.pickingLeader ? "Leader" : "", filterShowSub1: saved.extended,
            filterHasTrigger: saved.trigger,
          });
          restore({ ...saved, filters: cleanFilters(saved.filters) });
          setDraftName(saved.name);
          setLoadState("done");
          return;
        }
        let template: {title:string;leader:string;entries:[string,number][]}|undefined=HOME_DECK_TEMPLATES.find(({ id }) => id === templateId);
        if(requestedLeader && templateId && /^published-[a-f0-9]{64}$/.test(templateId)) {
          const [published]=await publishedMetaDecks(requestedLeader,templateId.slice(10));
          if(cancelled)return;
          if(published?.cards?.length===50)template={title:published.title,leader:published.leader,entries:published.cards.map(code=>[code,1])};
        }
        const requestedDraft = templateId !== undefined || requestedLeader !== undefined;
        const isNew = requestedDraft || fresh || shared !== undefined;
        let selectedDeck = isNew ? null : edit;
        if (!isNew && !edit) {
          try { selectedDeck = getSelectedDeckName(); } catch { selectedDeck = null; }
        }
        if (fresh) setDraftName(nextDeckName());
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
  }, [edit, fresh, requestedLeader, templateId, shared, title, extended, source, scope, restore]);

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
    return (
      <div role="alert" className="flex h-full flex-col items-center justify-center gap-4 px-4 text-center">
        <p className="text-error">卡牌数据加载失败，请稍后重试。</p>
        <button type="button" className={TAB_BASE} onClick={reload}>重新加载</button>
        {readDraft(scope) && <button type="button" className={TAB_BASE} onClick={() => {
          if (confirmDiscard(scope, "重新开始")) reload();
        }}>丢弃草稿并重新开始</button>}
      </div>
    );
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
          try { localStorage.setItem("deckEditor_cardLanguage", value); } catch { /* 仅本次生效 */ }
        }}
        className="min-h-11 w-auto px-0 py-1 text-xs pointer-fine:min-h-9"
        wrapperClassName="w-auto min-w-[7rem]"
      >
        <option value="zh">简体中文</option><option value="ja">日本語</option><option value="en">English</option>
      </SelectField>
    </label>
  );

  return (
    <div data-paper-ui data-deck-editor-page className={ui.page} ref={pageRef} data-panel={mobilePanel}
      onScroll={e => {
        if (mobilePanel !== "deck") return;
        remember("deck", e.currentTarget.scrollTop);
        setCanReturn(e.currentTarget.scrollTop > 120);
      }}>
      <div className={"stitch-workbench " + work.frame}>
        <div className={ui.switchBar}>
        <PillTabList data-deck-mobile-nav className="grid min-w-0 flex-1 grid-cols-2" role="tablist" aria-label="卡组编辑视图">
          <button
            type="button"
            role="tab"
            onClick={() => setMobilePanel("cards")}
            aria-selected={mobilePanel === "cards"}
            className={TAB_BASE + " " + (mobilePanel === "cards" ? TAB_ACTIVE : TAB_IDLE)}
          >
            <LayoutGrid size={15} aria-hidden="true" /> 牌池
          </button>
          <button
            type="button"
            role="tab"
            onClick={() => setMobilePanel("deck")}
            aria-selected={mobilePanel === "deck"}
            className={TAB_BASE + " " + (mobilePanel === "deck" ? TAB_ACTIVE : TAB_IDLE)}
          >
            <Layers size={16} aria-hidden="true" /> 卡组 <span aria-live="polite" className="tabular-nums">{cardCount}/{mainSize}</span>
          </button>
        </PillTabList>
        {canReturn && <button type="button" className={ui.returnTop} aria-label="回到顶部"
          onClick={() => (mobilePanel === "cards" ? poolRef : pageRef).current?.scrollTo(0, 0)}>
          <ArrowUpToLine size={19} aria-hidden="true" />
        </button>}
        </div>
        {draftError && <p role="alert" className="rounded-[8px] border border-error/30 bg-error/10 px-4 py-2 text-body-sm text-error">{draftError}</p>}
        {status === "volatile" && <p role="alert" className="text-center text-label-sm text-error">本机暂存失败，仅当前页面可恢复。请勿刷新或关闭。</p>}
        <div data-deck-workspace className={work.workspace}>
          <section
            data-deck-card-pool
            aria-label="卡牌池"
            className={work.pool} data-mobile={mobilePanel === "cards"}
          >
            <SearchResultPanel key={JSON.stringify([leaderNumber, poolRevision])} language={language}
              filters={recovery.filters} setFilters={recovery.setFilters} onAdded={added}
              poolRef={poolRef} positions={positions} onPoolScroll={onPoolScroll} />
          </section>
          <ColumnDivider/>
          <DeckInfoPanel
            data-deck-editor-panel
            filters={recovery.filters}
            onFilter={(key, value) => {
              if (useDeckStore.getState().filterType === "Leader") {
                useDeckStore.setState({ filterType: "", searchQuery: "", filterHasTrigger: false });
                setFilters(linkFacet({}, key, value));
              } else {
                setFilters(previous => linkFacet(previous, key, value));
              }
              setMobilePanel("cards");
            }}
            positions={positions}
            remember={remember}
            deckName={draftName}
            setDeckName={setDraftName}
            recent={recovery.recent}
            draftStatus={status}
            replaceDraft={recovery.replace}
            onDiscard={reload}
            onSaved={recovery.saved}
            language={language}
            languageSlot={languagePicker}
            mobileHidden={mobilePanel !== "deck"}
            onPickLeader={() => { setMobilePanel("cards"); recovery.setFilters({}); remember("cards", 0); setPoolRevision(n => n + 1); useDeckStore.setState({ filterType: "Leader", searchQuery: "", filterHasTrigger: false }); }}
          />
        </div>
      </div>
    </div>
  );
}
