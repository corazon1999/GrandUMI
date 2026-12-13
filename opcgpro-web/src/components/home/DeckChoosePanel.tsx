"use client";

import { useCardArtVersion } from "@/hooks/useCardArtVersion";
import { BookOpen, Plus, SlidersHorizontal, Upload } from "lucide-react";
import port from "./Campaign.module.css";
import { startTransition, useEffect, useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import {
  loadAllDecks,
  deleteDeck,
  getSpriteMap,
  getSelectedDeckName,
  setSelectedDeckName,
  subscribeDecksUpdated,
  type SavedDeck,
} from "@/data/DeckMapper";
import { getCard } from "@/data/CardLoader";
import { confirmDiscard, draftKey } from "@/data/deckDraft";
import { COLOR_DISPLAY_NAMES, COLOR_STYLES, parseCardColors } from "@/lib/colorMap";
import { useNetStore } from "@/store/netStore";
import { HomeRequest } from "@/net/HomeProtocol";
import Link from "next/link";
import { builderHref, type DeckDraft } from "./homeLocation";
import Modal from "@/components/ui/Modal";
import { CARD_BACK_SRC } from "@/lib/sprite";
import CardArtImage from "@/components/ui/CardArtImage";
import DeckPlazaPanel from "./DeckPlazaPanel";
import VolumeCoverCarousel from "./VolumeCoverCarousel";
import { SelectField, SearchField } from "@/components/ui/FormControls";
import {
  BTN_INLINE,
  BTN_PRIMARY,
  BTN_SECONDARY,
  EMPTY,
  PageShell,
  TAB_ACTIVE,
  TAB_BASE,
  TAB_IDLE,
} from "@/components/ui/SiteChrome";
import { PillTabList } from "@/components/ui/PillTabList";

type DeckTab = "editor" | "mine" | "plaza";
type DeckSortMode = "updated" | "name";
type DeckUpdatedWindow = "" | "7" | "30";

/** 更新时间筛选项：值与毫秒窗口一一对应，空字符串表示不限。 */
const DECK_UPDATED_WINDOW: Record<Exclude<DeckUpdatedWindow, "">, number> = {
  "7": 7 * 24 * 60 * 60 * 1000,
  "30": 30 * 24 * 60 * 60 * 1000,
};

export default function DeckChoosePanel({ children, onDeckSelected, onOpenDraft }: {
  children: ReactNode;
  onDeckSelected: () => void;
  onOpenDraft: (draft: DeckDraft) => void;
}) {
  const params = useSearchParams();
  const section = params.get("tab");
  const tab: DeckTab = section === "plaza" ? "plaza"
    : section === "mine" || params.get("view") === "deck" ? "mine" : "editor";
  const [keepEditor, setKeepEditor] = useState(tab === "editor");
  const [editorRevision, setEditorRevision] = useState(0);
  const [publishDeckName, setPublishDeckName] = useState<string | null>(null);

  useEffect(() => {
    if (tab === "editor") setKeepEditor(true);
  }, [tab]);

  const setTab = (next: DeckTab) => {
    const url = new URL(window.location.href);
    url.searchParams.set("view", "builder");
    if (next === "editor") url.searchParams.delete("tab");
    else url.searchParams.set("tab", next);
    if (url.href !== window.location.href) window.history.pushState(null, "", url);
  };

  const openPublish = (name: string) => {
    setPublishDeckName(name);
    setTab("plaza");
  };

  const openDraft = (draft: DeckDraft) => {
    if (!confirmDiscard(draftKey(useNetStore.getState().account), draft.fresh ? "新建卡组" : "重新读取已保存的卡组")) return;
    startTransition(() => {
      onOpenDraft(draft);
      // 从列表再次编辑同一副卡组时，也要从已保存内容重新载入。
      setEditorRevision(revision => revision + 1);
    });
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 border-b border-outline bg-surface">
        <div className="mx-auto flex w-full max-w-[var(--app-stage-workspace,2320px)] items-center justify-between gap-4 px-3 py-2 @[768px]:px-page-margin @[768px]:py-2.5">
          {/* 三标签在 390 宽下允许横向滚动，避免挤成两行或压掉字。 */}
          <PillTabList as="nav" aria-label="构建卡组" className="min-w-0 flex-nowrap overflow-x-auto [scrollbar-width:none] @[768px]:flex-wrap @[768px]:overflow-visible">
            {([["editor", "编辑卡组"], ["mine", "我的卡组"], ["plaza", "卡组广场"]] as const).map(([id, label]) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => setTab(id)}
                  className={TAB_BASE + " shrink-0 whitespace-nowrap " + (active ? TAB_ACTIVE + " font-semibold" : TAB_IDLE)}
                >
                  {label}
                </button>
              );
            })}
          </PillTabList>
        </div>
      </div>
      {(tab === "editor" || keepEditor) && (
        <div key={editorRevision} hidden={tab !== "editor"} className="min-h-0 flex-1">{children}</div>
      )}
      {tab !== "editor" && <div className={"min-h-0 flex-1 " + port.sitePanel}>
        {tab === "mine" ? (
          <MyDeckPanel onDeckSelected={onDeckSelected} onPublishDeck={openPublish} onOpenDraft={openDraft} onImport={() => setKeepEditor(false)} />
        ) : (
          <DeckPlazaPanel
            publishDeckName={publishDeckName}
            onPublishOpened={() => setPublishDeckName(null)}
            onGoMine={() => setTab("mine")}
          />
        )}
      </div>}
    </div>
  );
}

/** 最近编辑：按天差显示，避免卡片里塞完整时间戳。 */
function formatDeckEditedAt(timestamp: number): string {
  if (!timestamp) return EMPTY;
  const days = Math.floor((Date.now() - timestamp) / (24 * 60 * 60 * 1000));
  if (days <= 0) return "今天";
  if (days === 1) return "昨天";
  if (days < 30) return `${days} 天前`;
  return new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" }).format(timestamp);
}

function MyDeckPanel({ onDeckSelected, onPublishDeck, onOpenDraft, onImport }: {
  onDeckSelected: () => void;
  onPublishDeck: (name: string) => void;
  onOpenDraft: (draft: DeckDraft) => void;
  onImport: () => void;
}) {
  useCardArtVersion();
  const [decks, setDecks] = useState<Record<string, SavedDeck>>({});
  const [selected, setSelected] = useState<string>("");
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [moreDeck, setMoreDeck] = useState<string | null>(null);
  const [deckQuery, setDeckQuery] = useState("");
  const [deckColor, setDeckColor] = useState("");
  const [deckLeader, setDeckLeader] = useState("");
  const [deckUpdated, setDeckUpdated] = useState<DeckUpdatedWindow>("");
  const [deckSort, setDeckSort] = useState<DeckSortMode>("updated");

  const setGlobalDeck = useNetStore((s) => s.setSelectedDeck);

  /**
   * 将选中的卡组同步到全局 store
   * 直接从 SavedDeck（localStorage）构建卡组字符串，不依赖卡牌缓存
   * 避免启动时卡牌数据尚未加载导致同步失败
   */
  const syncToGlobal = (name: string) => {
    const allDecks = loadAllDecks();
    const saved = allDecks[name];
    if (!saved) return;
    // 直接从编号构建卡组字符串，无需查询 cardCache
    const cardsStr = [saved.leader, ...saved.cards].join("\n");
    setGlobalDeck({
      name,
      leader: saved.leader,
      leaderName: saved.leaderName,
      leaderSprite: saved.leaderSprite,
      cards: cardsStr,
    });

    // 将异画映射写入 sessionStorage，供对局初始化时还原
    const spriteMap = getSpriteMap(name);
    if (typeof window !== "undefined") {
      sessionStorage.setItem("grandumi_spriteMap", JSON.stringify(spriteMap));
    }
  };

  useEffect(() => {
    const refresh = () => setDecks(loadAllDecks());
    refresh();
    const saved = getSelectedDeckName();
    if (saved) {
      setSelected(saved);
      syncToGlobal(saved);
    }
    return subscribeDecksUpdated(refresh);
  }, []);

  const handleSelect = (name: string) => {
    setSelected(name);
    setSelectedDeckName(name);
    syncToGlobal(name);
    HomeRequest.selectDeck(name);
    // 选择卡组后自动返回大厅
    onDeckSelected();
  };

  const handleDeleteConfirm = () => {
    if (!deleteTarget) return;
    deleteDeck(deleteTarget);
    HomeRequest.deleteDeck(deleteTarget);
    if (selected === deleteTarget) {
      setSelected("");
      setSelectedDeckName(null);
      setGlobalDeck(null);
    }
    setDecks(loadAllDecks());
    setDeleteTarget(null);
  };

  const deckEntries = Object.entries(decks);
  /** 搜索与筛选只在展示层生效，不改动已保存数据与协议。 */
  const visibleDecks = useMemo(() => {
    const keyword = deckQuery.trim().toLowerCase();
    const now = Date.now();
    const matched = deckEntries.filter(([name, deck]) => {
      if (keyword
        && !name.toLowerCase().includes(keyword)
        && !(deck.leaderName ?? "").toLowerCase().includes(keyword)) return false;
      if (deckColor && !parseCardColors(getCard(deck.leader)?.color).some((color) => color === deckColor)) return false;
      if (deckLeader && deck.leader !== deckLeader) return false;
      if (deckUpdated && now - deck.updatedAt > DECK_UPDATED_WINDOW[deckUpdated]) return false;
      return true;
    });
    return deckSort === "name"
      ? [...matched].sort(([a], [b]) => a.localeCompare(b, "zh-CN"))
      : [...matched].sort(([, a], [, b]) => b.updatedAt - a.updatedAt);
  }, [deckEntries, deckQuery, deckColor, deckLeader, deckUpdated, deckSort]);

  /** 领袖筛选只列当前已保存卡组实际用到的领袖，避免出现选不到的项。 */
  const leaderOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const [, deck] of deckEntries) seen.set(deck.leader, deck.leaderName || deck.leader);
    return [...seen.entries()].sort(([a, b]) => a.localeCompare(b, "zh-CN"));
  }, [deckEntries]);

  const filterCount = [deckColor, deckLeader, deckUpdated, deckSort === "name"].filter(Boolean).length;
  const filterActive = Boolean(deckQuery || deckColor || deckLeader || deckUpdated);
  const clearFilters = () => {
    setDeckQuery("");
    setDeckColor("");
    setDeckLeader("");
    setDeckUpdated("");
  };
  const navigateToDraft = (draft: DeckDraft) => (event: { preventDefault: () => void }) => {
    event.preventDefault();
    onOpenDraft(draft);
  };

  return (
    <section aria-labelledby="deck-library-title" className="flex h-full min-h-0 flex-col overflow-y-auto overscroll-contain">
      <PageShell width="workbench" className="flex flex-col gap-3 py-3 md:gap-4 md:py-4">
        {/* 标题与操作 */}
        <section aria-label="我的卡组标题与操作" className="relative isolate flex items-center justify-between gap-2 overflow-hidden md:items-end md:rounded-[12px] md:border md:border-outline md:bg-surface md:px-5 md:py-3.5 md:shadow-sm">
          <div className="hidden md:contents"><VolumeCoverCarousel placement="deck" /></div>
          <div className="flex flex-col gap-1.5">
            <p className="hidden text-label-sm uppercase tracking-widest md:block text-on-surface-muted">Deck Library · Collection</p>
            <div className="flex flex-col gap-0.5 md:flex-row md:items-center md:gap-3">
              <h1 id="deck-library-title" className="font-display text-xl font-bold text-on-surface md:text-display-lg">我的卡组</h1>
              <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
                {deckEntries.length > 0 ? `${deckEntries.length} 套已保存` : EMPTY}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 md:gap-3">
            <button type="button" aria-label="导入卡组" onClick={onImport} className={BTN_SECONDARY + " gap-1.5 px-2 py-2 md:px-4"}>
              <Upload size={17} aria-hidden="true" className="text-primary" />
              <span>导入<span className="hidden md:inline">卡组</span></span>
            </button>
            <Link href={builderHref({ fresh: true })} prefetch={false} onNavigate={navigateToDraft({ fresh: true })} className={BTN_PRIMARY + " gap-1.5 px-2 py-2 md:px-5"}>
              <Plus size={17} aria-hidden="true" />
              新建卡组
            </Link>
          </div>
        </section>

        {/* 筛选与排序 */}
        <section aria-label="筛选与排序" data-expanded={filtersOpen} className="group/filters flex flex-col justify-between gap-3 sm:rounded-[12px] sm:border sm:border-outline sm:bg-surface sm:px-5 sm:py-3 sm:shadow-sm lg:flex-row lg:items-end">
          <div className="grid w-full min-w-0 grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4 lg:flex-1 lg:grid-cols-[minmax(180px,1.8fr)_repeat(3,minmax(0,1fr))]">
            <div className="col-span-2 flex min-w-0 items-center gap-2 sm:col-span-4 lg:col-span-1">
              <label htmlFor="deck-search" className="sr-only">搜索卡组名称</label>
              <div className="min-w-0 flex-1">
                <SearchField
                  id="deck-search"
                  value={deckQuery}
                  onChange={(event) => setDeckQuery(event.target.value)}
                  placeholder="搜索卡组名称"
                />
              </div>
              <button type="button" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(open => !open)}
                className={BTN_SECONDARY + " gap-1 px-3 sm:hidden"}>
                <SlidersHorizontal size={16} aria-hidden /> 筛选{filterCount > 0 && " · " + filterCount}
              </button>
            </div>
            <label className="hidden min-w-0 flex-col group-data-[expanded=true]/filters:flex sm:flex">
              <span className="sr-only">颜色筛选</span>
              <SelectField
                aria-label="颜色筛选"
                value={deckColor}
                onChange={(event) => setDeckColor(event.target.value)}
                className="w-full"
              >
                <option value="">颜色：全部</option>
                {COLOR_DISPLAY_NAMES.map((color) => <option key={color} value={color}>颜色：{color}</option>)}
              </SelectField>
            </label>
            <label className="hidden min-w-0 flex-col group-data-[expanded=true]/filters:flex sm:flex">
              <span className="sr-only">领袖筛选</span>
              <SelectField
                aria-label="领袖筛选"
                value={deckLeader}
                onChange={(event) => setDeckLeader(event.target.value)}
                className="w-full"
              >
                <option value="">领袖：全部</option>
                {leaderOptions.map(([number, name]) => <option key={number} value={number}>{name}</option>)}
              </SelectField>
            </label>
            <label className="hidden min-w-0 flex-col group-data-[expanded=true]/filters:flex sm:flex">
              <span className="sr-only">更新时间筛选</span>
              <SelectField
                aria-label="更新时间筛选"
                value={deckUpdated}
                onChange={(event) => setDeckUpdated(event.target.value as DeckUpdatedWindow)}
                className="w-full"
              >
                <option value="">更新时间：全部</option>
                <option value="7">近 7 天</option>
                <option value="30">近 30 天</option>
              </SelectField>
            </label>
          </div>
          <div className="hidden shrink-0 flex-wrap items-center gap-2 group-data-[expanded=true]/filters:flex sm:flex">
            {filterActive && (
              <button type="button" onClick={clearFilters} className={BTN_INLINE + " px-2.5 text-primary hover:underline"}>
                清除筛选
              </button>
            )}
            <span className="text-label-sm text-on-surface-muted">排序：</span>
            <PillTabList role="group" aria-label="卡组排序">
              {([["updated", "最近更新"], ["name", "名称"]] as const).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={deckSort === mode}
                  onClick={() => setDeckSort(mode)}
                  className={TAB_BASE + " " + (deckSort === mode ? TAB_ACTIVE : TAB_IDLE)}
                >
                  {label}
                </button>
              ))}
            </PillTabList>
          </div>
        </section>

        {/* 卡组列表 */}
        {deckEntries.length === 0 ? (
          <section aria-label="暂无卡组" className="flex flex-col items-center gap-3 rounded-[12px] border border-outline bg-surface p-10 text-center shadow-sm">
            <BookOpen aria-hidden="true" size={32} className="text-on-surface-muted" />
            <h2 className="font-display text-headline-md text-on-surface">还没有卡组</h2>
            <p className="text-body-sm text-on-surface-muted">新建卡组后，你可以在这里选用或发布它。</p>
            <Link href={builderHref({ fresh: true })} prefetch={false} onNavigate={navigateToDraft({ fresh: true })} className={BTN_PRIMARY + " mt-1 gap-1.5"}>
              <Plus size={16} aria-hidden="true" />新建卡组
            </Link>
          </section>
        ) : visibleDecks.length === 0 ? (
          <section aria-label="无匹配卡组" className="flex flex-col items-center gap-2 rounded-[12px] border border-dashed border-outline-strong bg-surface p-10 text-center">
            <p className="text-body-sm text-on-surface-muted">当前筛选条件下没有卡组</p>
            <button type="button" onClick={clearFilters} className="text-label-sm text-primary hover:underline">清除筛选条件</button>
          </section>
        ) : (
          <section
            aria-label="卡组列表"
            className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-gutter-lg lg:grid-cols-3 min-[1800px]:grid-cols-4"
          >
            {visibleDecks.map(([name, deck]) => {
              const isSelected = selected === name;
              const cardCount = deck.cards.length;
              const complete = cardCount === 50;
              const leaderColors = parseCardColors(getCard(deck.leader)?.color);
              return (
                <article
                  key={name}
                  className={`flex min-w-0 flex-col gap-2 rounded-[12px] border bg-surface p-3 md:gap-3.5 md:p-4 md:shadow-sm ${
                    isSelected ? "border-2 border-primary shadow-md" : "border-outline"
                  }`}
                >
                  <div className="flex flex-row-reverse items-center justify-between gap-2 md:flex-col md:items-stretch md:gap-1">
                    <div className="flex shrink-0 flex-wrap items-center gap-1">
                      {isSelected && (
                        <span className="rounded-[4px] bg-primary px-2 py-0.5 text-label-sm text-on-primary">当前选中</span>
                      )}
                      <span className={`rounded-[4px] border bg-surface px-2 py-0.5 font-mono text-mono-sm tabular-nums ${
                        complete ? "border-success/40 text-success" : "border-warning/40 text-warning"
                      }`}>
                        {cardCount}/50 <span className="hidden md:inline">{complete ? "已满编" : cardCount < 50 ? "未满编" : "超出上限"}</span>
                      </span>
                    </div>
                    <h2 className={`min-w-0 truncate font-display text-lg font-bold md:mt-1 md:text-headline-md ${isSelected ? "text-primary" : "text-on-surface"}`}>{name}</h2>
                  </div>

                  <div className="flex items-start gap-3 md:gap-3.5 md:rounded-[8px] md:border md:border-outline md:bg-surface-background md:p-3">
                    <div className="physical-card relative w-16 md:w-20 shrink-0 overflow-hidden rounded-[4px] border border-primary" style={{ aspectRatio: "5 / 7" }}>
                      <CardArtImage art={deck.leaderSprite || CARD_BACK_SRC} sizes="80px" alt={`${name} 领袖`} />
                      <span aria-hidden="true" className="foil-sheen pointer-events-none absolute inset-0" />
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                      <span className="hidden items-center gap-1 self-start md:inline-flex rounded-[4px] border border-outline bg-surface px-2 py-0.5 text-label-sm text-primary">
                        领袖已选定
                      </span>
                      <p className="truncate font-display text-title-md text-on-surface">{deck.leaderName || EMPTY}</p>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-mono-sm text-on-surface-muted max-md:[&>span]:border-0 max-md:[&>span]:p-0">
                        <span className="rounded-full border border-outline bg-surface px-2 py-0.5">{deck.leader}</span>
                        {leaderColors.map((color) => (
                          <span key={color} className="inline-flex items-center gap-1 rounded-full border border-outline bg-surface px-2 py-0.5">
                            <span aria-hidden="true" className={`size-2 rounded-full ${COLOR_STYLES[color].bg}`} />
                            {color}
                          </span>
                        ))}
                        <span className="rounded-full border border-outline bg-surface px-2 py-0.5">{deck.charCount} 角色</span>
                        <span className="rounded-full border border-outline bg-surface px-2 py-0.5">{deck.eventCount} 事件</span>
                        <span className="rounded-full border border-outline bg-surface px-2 py-0.5">{deck.stageCount} 场地</span>
                      </div>
                      <div className="flex items-center justify-between pt-0.5 text-body-sm text-on-surface-muted">
                        <span>赛制 {EMPTY}</span>
                        <span className="font-mono text-mono-sm">最近编辑 {formatDeckEditedAt(deck.updatedAt)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-[1fr_1fr_auto] gap-1.5 border-t border-outline pt-2 sm:grid-cols-4">
                    <button
                      type="button"
                      onClick={() => handleSelect(name)}
                      aria-label={`选用卡组 ${name} 并前往大厅`}
                      disabled={!complete}
                      className={BTN_INLINE + " bg-primary text-on-primary hover:bg-primary-hover disabled:bg-surface-subtle disabled:text-on-surface-muted"}
                    >
                      {!complete ? "需 50 张" : isSelected ? "进入大厅" : "选用"}
                    </button>
                    <Link
                      href={builderHref({ edit: name })}
                      prefetch={false}
                      onNavigate={navigateToDraft({ edit: name })}
                      aria-label={`编辑卡组 ${name}`}
                      className={BTN_INLINE + (complete ? " border border-outline bg-surface text-on-surface hover:bg-surface-subtle" : " bg-primary text-on-primary hover:bg-primary-hover")}
                    >
                      {complete ? "编辑" : "继续编辑"}
                    </Link>
                    <button type="button" className="min-h-11 min-w-14 text-sm font-semibold text-on-surface-muted sm:hidden"
                      aria-label={`更多操作 ${name}`} aria-expanded={moreDeck === name}
                      onClick={() => setMoreDeck(moreDeck === name ? null : name)}>
                      {moreDeck === name ? "收起" : "更多"}
                    </button>
                    <button
                      type="button"
                      onClick={() => onPublishDeck(name)}
                      className={BTN_INLINE + " border border-outline bg-surface text-on-surface hover:bg-surface-subtle" + (moreDeck === name ? "" : " max-sm:hidden")}
                    >
                      发布
                    </button>
                    <button
                      type="button"
                      aria-label={`删除卡组 ${name}`}
                      onClick={() => setDeleteTarget(name)}
                      className={BTN_INLINE + " border border-outline bg-surface text-error hover:border-error/40 hover:bg-error/5" + (moreDeck === name ? "" : " max-sm:hidden")}
                    >
                      删除
                    </button>
                  </div>
                </article>
              );
            })}
          </section>
        )}
      </PageShell>

      {/* 删除确认弹窗（sm 档） */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="确认删除卡组？"
        size="sm"
        mobileSheet
      >
        <p className="truncate text-body-md text-on-surface">「{deleteTarget ?? EMPTY}」</p>
        <p className="mt-2 text-body-sm text-on-surface-muted">删除后无法恢复。</p>
        <div className="mt-5 grid grid-cols-2 gap-3">
          <button type="button" onClick={() => setDeleteTarget(null)} className={BTN_SECONDARY}>取消</button>
          <button
            type="button"
            onClick={handleDeleteConfirm}
            className="inline-flex min-h-11 items-center justify-center rounded-[8px] bg-error px-4 py-2 text-label-md text-white transition-colors duration-state-change pointer-fine:min-h-9 hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-error"
          >
            确认删除
          </button>
        </div>
      </Modal>
    </section>
  );
}
