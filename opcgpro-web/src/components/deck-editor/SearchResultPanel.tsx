"use client";

import { useCardArtVersion, useContentVersion } from "@/hooks/useCardArtVersion";
import { withContentArtwork } from "@/lib/sprite";
import { memo, useDeferredValue, useMemo, useState, useRef, useCallback, useEffect, useLayoutEffect, type RefObject } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { getAllCachedCards } from "@/data/CardLoader";
import { useDeckStore, FORMAT_RULES, UNLIMITED_COPY_CARDS, isCardAllowedByLeaderRule } from "@/store/deckStore";
import type { CardData } from "@/types/card";
import CardInfoPanel from "@/components/game/CardInfoPanel";
import CardHoverPreview, { type HoverInfo } from "./CardHoverPreview";
import { CARD_BACK_SRC, displaySrc } from "@/lib/sprite";
import { useVirtualList } from "@/hooks/useVirtualList";
import { compareCatalogCards, filterAndSortCards } from "@/lib/cardSearch";
import { cardSearchSources } from "@/lib/cardSearchSources";
import SearchPanel, { facetOptions, matchesFacets, type Filters } from "./SearchPanel";
import { localizedArt, type CardLanguage } from "./builderRules";
import { primaryDisplayColor, COLOR_STYLES } from "@/lib/colorMap";
import CardArtImage from "./CardArtImage";
import { launchDeckFlight } from "./deckFlight";

const HOVER_DELAY  = 180;   // 悬停多少毫秒后显示（避免划过时闪烁）
const TOUCH_LONG_PRESS_DELAY = 500;
const TOUCH_MOVE_TOLERANCE = 10;
const TOUCH_CLICK_SUPPRESS_DURATION = 1000;
const GAP = 8;
/** 卡图下方单行卡名的高度。 */
const TILE_CAPTION_HEIGHT = 24;
function gridMetrics(width: number) {
  const columns = width >= 480 ? 6 : width >= 380 ? 4 : 3;
  const itemWidth = Math.max(1, (width - GAP * (columns - 1)) / columns);
  return { columns, itemWidth, itemHeight: Math.ceil(itemWidth * 1.4) + TILE_CAPTION_HEIGHT };
}

// 悬停确认后再预加载高清图，快速划过卡牌不会争抢下载带宽。
// 加载失败时移出缓存集合，后续悬停仍可重试。
const preloadedSprites = new Set<string>();
function preloadSprite(src: string) {
  const optimizedSrc = displaySrc(src);
  if (!optimizedSrc || preloadedSprites.has(optimizedSrc)) return;
  preloadedSprites.add(optimizedSrc);
  const image = new window.Image();
  image.decoding = "async";
  image.fetchPriority = "low";
  image.onerror = () => preloadedSprites.delete(optimizedSrc);
  image.src = optimizedSrc;
}

// ── 主组件 ────────────────────────────────────────────────────────────────
export default function SearchResultPanel({
  language, filters, setFilters, onAdded, poolRef, positions, onPoolScroll, draftStatus,
}: {
  language: CardLanguage;
  filters: Filters;
  setFilters: (next: Filters) => void;
  onAdded: (number: string) => void;
  poolRef: RefObject<HTMLDivElement | null>;
  positions: RefObject<{ poolTop: number }>;
  onPoolScroll: (top: number) => void;
  draftStatus: string;
}) {
  const format = useDeckStore((s) => s.format);
  const leader = useDeckStore((s) => s.leader);
  const searchQuery = useDeckStore((s) => s.searchQuery);
  const setSearchQuery = useDeckStore((s) => s.setSearchQuery);
  const filterType = useDeckStore((s) => s.filterType);
  const filterShowSub1 = useDeckStore((s) => s.filterShowSub1);
  const filterHasTrigger = useDeckStore((s) => s.filterHasTrigger);
  const setFilterHasTrigger = useDeckStore((s) => s.setFilterHasTrigger);
  const addCard = useDeckStore((s) => s.addCard);
  const setLeader = useDeckStore((s) => s.setLeader);
  const setFilterType = useDeckStore((s) => s.setFilterType);
  const notice = useDeckStore((s) => s.notice);
  const clearNotice = useDeckStore((s) => s.clearNotice);
  const contentVersion = useContentVersion();
  const artVersion = useCardArtVersion();
  const cards = useMemo(getAllCachedCards, [contentVersion]);
  const options = useMemo(() => facetOptions(cards), [cards]);
  const [artChoices, setArtChoices] = useState<Record<string, string>>({});
  const [modal, setModal]     = useState<CardData | null>(null);   // 右键弹窗
  const [hover, setHover]     = useState<HoverInfo | null>(null);  // 悬停预览
  const hoverTimer            = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noticeTimer           = useRef<ReturnType<typeof setTimeout> | null>(null);

  // error notice 2秒后自动清除
  useEffect(() => {
    if (!notice || notice.type !== "error") return;
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => clearNotice(), 2000);
    return () => { if (noticeTimer.current) clearTimeout(noticeTimer.current); };
  }, [notice, clearNotice]);

  const isLeaderMode = filterType === "Leader";
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const deferredFilters = useDeferredValue(filters);

  const results = useMemo(() => {
    const rule = FORMAT_RULES[format];
    const whitelist = isLeaderMode ? rule.leaderSetWhitelist : rule.mainSetWhitelist;
    const eligible = cards.filter(card => matchesFacets(card, deferredFilters) &&
      (!leader || isLeaderMode || isCardAllowedByLeaderRule(leader, card).ok));
    return filterAndSortCards(eligible, {
      searchQuery: deferredSearchQuery, filterColors: [], filterType: isLeaderMode ? "Leader" : "", filterProperty: "",
      filterRarity: "", filterCost: null, filterSets: [], filterShowSub1, filterHasTrigger,
      advanced: deferredFilters,
    }, {
      ...cardSearchSources,
      includeLeadersWhenAllTypes: !leader, allowedSets: whitelist, leaderColor: isLeaderMode ? undefined : leader?.color,
      sortComparator: deferredFilters.卡集?.length === 1 ? compareCatalogCards : undefined,
    });
  }, [cards, deferredFilters, format, leader, deferredSearchQuery, filterShowSub1, filterHasTrigger, isLeaderMode, artVersion]);

  const { containerRef: scrollRef, totalHeight, visibleItems, itemWidth, itemHeight, measured, isFastScrolling } = useVirtualList({
    itemCount: results.length, itemHeight: 140, rowWidth: 100, columns: 4, gap: GAP, getGridMetrics: gridMetrics,
  });
  const criteria = JSON.stringify([deferredSearchQuery, deferredFilters, isLeaderMode, filterShowSub1, filterHasTrigger]);
  const previous = useRef(criteria);
  useLayoutEffect(() => {
    poolRef.current = scrollRef.current;
    return () => { poolRef.current = null; };
  }, [poolRef, scrollRef]);
  useLayoutEffect(() => {
    // 筛选栏在滚动区外。等虚拟列表测完实际列宽才恢复，隐藏时不能写入零高度。
    const el = scrollRef.current;
    if (previous.current !== criteria) {
      previous.current = criteria;
      onPoolScroll(0);
    }
    if (measured && el?.clientHeight) el.scrollTop = positions.current.poolTop;
  }, [criteria, measured, scrollRef, positions, onPoolScroll]);
  function selectMode(pick: boolean) {
    setFilters({});
    setSearchQuery("");
    setFilterHasTrigger(false);
    setFilterType(pick ? "Leader" : "");
  }

  const handleMouseLeave = useCallback(() => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    setHover(null);
  }, []);

  const flyFrom = useCallback((card: CardData, sourceEl: HTMLElement) => {
    const img = sourceEl.querySelector("img");
    launchDeckFlight({
      number: card.number,
      src: img?.currentSrc || img?.src || displaySrc(card.sprite ?? card.image ?? CARD_BACK_SRC),
      source: sourceEl,
      isLeader: card.type === "Leader",
    });
  }, []);

  const handleCardClick = useCallback((baseCard: CardData, sprite: string, sourceEl?: HTMLElement | null) => {
    const card = { ...baseCard, sprite };
    const store = useDeckStore.getState();
    const before = card.type === "Leader" ? undefined : store.getCount(card.number);
    if (card.type !== "Leader") {
      addCard(card);
      // 只有真正加入成功才起飞，满编或不合规时由提示条说明原因。
      if (useDeckStore.getState().getCount(card.number) > (before ?? 0)) {
        onAdded(card.number);
        if (sourceEl) flyFrom(card, sourceEl);
      }
      return;
    }
    if (sourceEl) flyFrom(card, sourceEl);

    setLeader(card);
    if (useDeckStore.getState().leader?.number === card.number) {
      onPoolScroll(0);
      setSearchQuery("");
      setFilterType("");
      setFilters({});
      setFilterHasTrigger(false);
      handleMouseLeave();
    }
  }, [addCard, flyFrom, handleMouseLeave, onAdded, onPoolScroll, setFilters, setFilterHasTrigger, setFilterType, setLeader, setSearchQuery]);

  const chooseArt = useCallback((number: string, sprite: string) => {
    setArtChoices(choices => ({ ...choices, [number]: sprite }));
    setModal(null);
  }, []);

  const handleOpenModal = useCallback((card: CardData) => {
    handleMouseLeave();
    setModal(card);
  }, [handleMouseLeave]);

  useEffect(() => () => { if (hoverTimer.current) clearTimeout(hoverTimer.current); }, []);

  // 延迟显示预览，鼠标快速划过时不触发
  const handleMouseEnter = useCallback((card: CardData, rect: DOMRect, currentSprite: string, placeholderSrc?: string) => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => {
      preloadSprite(currentSprite);
      setHover({ card, rect, currentSprite, placeholderSrc });
    }, HOVER_DELAY);
  }, []);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div data-pool-heading className="flex flex-wrap items-center justify-between gap-2 border-b border-outline pb-3">
        <div className="flex items-center gap-2">
          <h2 className="font-headline text-headline-md text-on-surface">卡牌池</h2>
          <span className="rounded-[6px] border border-outline bg-surface-background px-2 py-0.5 font-mono text-mono-sm text-on-surface-muted tabular-nums">
            {results.length.toLocaleString("zh-CN")} 张卡牌
          </span>
        </div>
        <span className="font-label text-label-sm text-on-surface-muted">
          {isLeaderMode ? "点击卡牌设为领袖" : "点击卡牌加入卡组"}
        </span>
      </div>

      <div data-pool-controls className="flex flex-col gap-2">
        <SearchPanel draftStatus={draftStatus} filters={filters} setFilters={setFilters} options={options} count={results.length} leaderMode={isLeaderMode} onLeaderMode={selectMode}/>
        <AnimatePresence>
          {notice?.type === "error" && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.15 }}
              className="shrink-0 rounded-[8px] border border-error/30 bg-error/10 px-3 py-1.5"
            >
              <p className="text-center text-label-sm text-error">{notice.message}</p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div ref={scrollRef} className="max-h-[75rem] min-h-[28rem] overflow-y-auto overscroll-contain pr-1 lg:max-h-none lg:min-h-0 lg:flex-1" data-pool-scroll onScroll={event => {
        handleMouseLeave();
        if (event.currentTarget.clientHeight) onPoolScroll(event.currentTarget.scrollTop);
      }}>
        {results.length === 0 ? (
          <div className="flex h-48 flex-col items-center justify-center gap-2 rounded-[8px] border border-dashed border-outline bg-surface-background/50">
            <p className="text-body-sm text-on-surface-muted">没有找到匹配的卡牌</p>
          </div>
        ) : (
          <div className="relative" style={{ height: totalHeight }}>
            {measured && visibleItems.map(({ index, row, col, isOverscan }) => {
              const card = results[index];
              if (!card) return null;
              return (
                <div
                  key={card.number}
                  className="absolute left-0 top-0"
                  style={{
                    transform: `translate3d(${col * (itemWidth + GAP)}px, ${row * (itemHeight + GAP)}px, 0)`,
                    width: itemWidth,
                    height: itemHeight,
                    contain: "layout style paint",
                  }}
                >
                  <CardGridItem
                    card={card}
                    language={language}
                    width={itemWidth}
                    pickedArt={artChoices[card.number]}
                    chooseArt={chooseArt}
                    isLeaderMode={card.type === "Leader"}
                    deferImage={isFastScrolling}
                    lowPriority={isOverscan}
                    onClick={handleCardClick}
                    onOpenDetail={handleOpenModal}
                    onMouseEnter={handleMouseEnter}
                    onMouseLeave={handleMouseLeave}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 悬停大图预览（fixed 定位，不受 overflow 裁剪） */}
      <AnimatePresence>
        {hover && <CardHoverPreview info={hover} />}
      </AnimatePresence>

      {/* 桌面右键或手机长按打开详情；手机竖屏使用更紧凑的卡图尺寸。 */}
      <CardInfoPanel card={modal} onClose={() => setModal(null)}
        onChooseArt={modal ? sprite => chooseArt(modal.number, sprite) : undefined} compactMobile />
    </div>
  );
}

// ── 单张卡片格子 ──────────────────────────────────────────────────────────

interface CardGridItemProps {
  pickedArt?: string;
  chooseArt: (number: string, sprite: string) => void;
  card: CardData;
  isLeaderMode: boolean;
  language: CardLanguage;
  width: number;
  deferImage?: boolean;
  lowPriority?: boolean;
  onClick: (card: CardData, sprite: string, sourceEl?: HTMLElement) => void;
  onOpenDetail: (card: CardData) => void;
  onMouseEnter: (card: CardData, rect: DOMRect, currentSprite: string, placeholderSrc?: string) => void;
  onMouseLeave: () => void;
}

const CardGridItem = memo(function CardGridItem({
  card, pickedArt, chooseArt, isLeaderMode, onClick, onOpenDetail, onMouseEnter, onMouseLeave, language, width, deferImage, lowPriority,
}: CardGridItemProps) {
  // 细粒度订阅当前卡在卡组中的张数：增减任意卡时只重渲染受影响的 1 张卡。
  const deckCount = useDeckStore((s) => (isLeaderMode ? 0 : s.getCount(card.number)));
  const isFull    = !isLeaderMode && deckCount >= 4 && !UNLIMITED_COPY_CARDS.has(card.number);
  const hasInDeck = deckCount > 0;
  const isPending = card.playability === "pending";

  const sprites   = card.sprites?.length ? withContentArtwork(card).sprites : [card.sprite ?? CARD_BACK_SRC];
  const hasAlts   = sprites.length > 1;
  const spriteIdx = Math.max(0, sprites.indexOf(pickedArt ?? card.sprite ?? ""));
  const localArt = sprites[spriteIdx] ?? CARD_BACK_SRC;
  const rawSrc = localizedArt(card, language, localArt);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressStart = useRef<{ x: number; y: number } | null>(null);
  const suppressClickUntil = useRef(0);

  const clearLongPressTimer = useCallback(() => {
    if (longPressTimer.current) clearTimeout(longPressTimer.current);
    longPressTimer.current = null;
    pressStart.current = null;
  }, []);

  useEffect(() => () => {
    if (longPressTimer.current) clearTimeout(longPressTimer.current);
  }, []);

  const goPrev = (e: React.MouseEvent) => {
    e.stopPropagation();
    const next = (spriteIdx - 1 + sprites.length) % sprites.length;
    chooseArt(card.number, sprites[next]);
    onMouseLeave();
  };
  const goNext = (e: React.MouseEvent) => {
    e.stopPropagation();
    const next = (spriteIdx + 1) % sprites.length;
    chooseArt(card.number, sprites[next]);
    onMouseLeave();
  };

  const onLongPress = () => onOpenDetail({ ...card, sprite: localArt });

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" || !e.isPrimary) return;
    if ((e.target as Element).closest("button")) return;

    onMouseLeave();
    clearLongPressTimer();
    suppressClickUntil.current = 0;
    pressStart.current = { x: e.clientX, y: e.clientY };
    longPressTimer.current = setTimeout(() => {
      longPressTimer.current = null;
      suppressClickUntil.current = Date.now() + TOUCH_CLICK_SUPPRESS_DURATION;
      onLongPress();
    }, TOUCH_LONG_PRESS_DELAY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" || !pressStart.current) return;
    const deltaX = e.clientX - pressStart.current.x;
    const deltaY = e.clientY - pressStart.current.y;
    if (Math.hypot(deltaX, deltaY) > TOUCH_MOVE_TOLERANCE) clearLongPressTimer();
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse") return;
    clearLongPressTimer();
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse") return;
    clearLongPressTimer();
  };

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (Date.now() < suppressClickUntil.current) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    onClick(card, localArt, e.currentTarget);
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const pointerType = (e.nativeEvent as PointerEvent).pointerType;
    if (!pointerType || pointerType === "mouse") onOpenDetail({ ...card, sprite: localArt });
  };

  const primaryColor = primaryDisplayColor(card.color);
  const badgeBg = (COLOR_STYLES[primaryColor] ?? COLOR_STYLES["紫"]).bg;

  return (
    <article
      className="group relative flex h-full w-full flex-col gap-1"
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") {
          const placeholderSrc = e.currentTarget.querySelector("img")?.currentSrc || undefined;
          onMouseEnter(card, e.currentTarget.getBoundingClientRect(), rawSrc, placeholderSrc);
        }
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") onMouseLeave();
        else clearLongPressTimer();
      }}
    >
      <div
        data-pool-card-art
        className={`relative aspect-[5/7] w-full overflow-hidden rounded-[6px] bg-surface-subtle shadow-sm outline-none ring-offset-2 ring-offset-surface transition-[transform,box-shadow] duration-150 focus-visible:ring-2 focus-visible:ring-primary ${isFull ? "cursor-not-allowed" : "cursor-pointer hover:-translate-y-0.5 hover:shadow-md active:translate-y-0 active:scale-[0.97]"}`}
        style={{ WebkitTouchCallout: "none" }}
        role="button"
        tabIndex={isFull ? -1 : 0}
        aria-label={(isLeaderMode ? "选择领航 " : "加入卡组 ") + card.name + " " + card.number + (hasInDeck ? `，卡组中已有 ${deckCount} 张` : "")}
        aria-disabled={isFull || undefined}
        title={isFull ? "已满 4 张" : undefined}
        onKeyDown={(event) => {
          if (isFull || event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
          event.preventDefault();
          onClick(card, localArt, event.currentTarget);
        }}
        onClick={isFull ? undefined : handleClick}
        onContextMenu={handleContextMenu}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
      >
        <CardArtImage
          card={card}
          art={localArt}
          language={language}
          width={width}
          defer={deferImage}
          fetchPriority={lowPriority ? "low" : undefined}
          className={`absolute inset-0 h-full w-full object-cover ${isFull ? "opacity-45 grayscale-[0.4]" : ""}`}
        />

        <span className={`absolute left-1 top-1 min-w-5 rounded-[4px] px-1 py-px text-center font-mono text-[11px] font-bold leading-4 text-on-primary shadow-sm ${badgeBg}`}>
          {isLeaderMode ? `♥${card.cost || 5}` : card.cost}
        </span>

        {hasInDeck && !isLeaderMode && (
          <span
            data-pool-deck-count
            className={`absolute bottom-1 right-1 rounded-full px-1.5 py-px font-mono text-[11px] font-bold leading-4 tabular-nums shadow ${isFull ? "bg-on-surface text-surface" : "bg-primary text-on-primary"}`}
          >
            ×{deckCount}
          </span>
        )}

        {isPending && (
          <span
            data-card-playability="pending"
            className="absolute inset-x-0.5 bottom-0.5 z-20 rounded-[4px] bg-warning/95 px-1 py-px text-center text-[10px] font-bold leading-tight text-on-primary"
          >
            暂不可对战
          </span>
        )}

        {hasAlts && (
          <span className="pointer-events-none absolute right-1 top-1 rounded bg-black/75 px-1 py-0.5 text-[11px] font-bold text-white pointer-fine:hidden">
            长按换画
          </span>
        )}
      </div>
      {hasAlts && (
          <>
            <button
              type="button"
              className="pointer-events-none absolute bottom-6 left-0 top-0 z-10 hidden w-5 pointer-fine:flex pointer-fine:group-hover:pointer-events-auto focus-visible:pointer-events-auto focus-visible:opacity-100 items-center justify-center bg-primary-dark/65 text-sm text-on-primary opacity-0 transition-opacity hover:bg-primary-dark/85 group-hover:opacity-100"
              onClick={goPrev}
              title="上一版本"
              aria-label={`${card.name} 上一版本卡面`}
            >‹</button>
            <button
              type="button"
              className="pointer-events-none absolute bottom-6 right-0 top-0 z-10 hidden w-5 pointer-fine:flex pointer-fine:group-hover:pointer-events-auto focus-visible:pointer-events-auto focus-visible:opacity-100 items-center justify-center bg-primary-dark/65 text-sm text-on-primary opacity-0 transition-opacity hover:bg-primary-dark/85 group-hover:opacity-100"
              onClick={goNext}
              title="下一版本"
              aria-label={`${card.name} 下一版本卡面`}
            >›</button>
          </>
      )}

      <h3 className="truncate px-0.5 text-[12px] leading-5 text-on-surface" title={`${card.name} ${card.number}`}>{card.name}</h3>
    </article>
  );
});
