"use client";

import { useCardArtVersion, useContentVersion } from "@/hooks/useCardArtVersion";
import { withContentArtwork } from "@/lib/sprite";
import { useMemo, useState, useRef, useCallback, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import NextImage from "next/image";
import { getAllCachedCards } from "@/data/CardLoader";
import { useDeckStore, FORMAT_RULES, UNLIMITED_COPY_CARDS, isCardAllowedByLeaderRule } from "@/store/deckStore";
import type { CardData } from "@/types/card";
import CardInfoPanel from "@/components/game/CardInfoPanel";
import CardHoverPreview, { type HoverInfo } from "./CardHoverPreview";
import { CARD_BACK_SRC, displaySrc, nextCardImageSrc, thumbSrc } from "@/lib/sprite";
import { useVirtualList } from "@/hooks/useVirtualList";
import { compareCatalogCards, filterAndSortCards } from "@/lib/cardSearch";
import SearchPanel, { facetOptions, matchesFacets, type Filters } from "./SearchPanel";
import { localizedArt, type CardLanguage } from "./builderRules";
import { useSlowImageFallback } from "@/hooks/useSlowImageFallback";
import { primaryDisplayColor, COLOR_STYLES } from "@/lib/colorMap";
import styles from "./Builder.module.css";

const HOVER_DELAY  = 180;   // 悬停多少毫秒后显示（避免划过时闪烁）
const TOUCH_LONG_PRESS_DELAY = 500;
const TOUCH_MOVE_TOLERANCE = 10;
const TOUCH_CLICK_SUPPRESS_DURATION = 1000;
const GAP = 12;
function gridMetrics(width: number) {
  const columns = width >= 720 ? 4 : width >= 460 ? 3 : 2;
  const itemWidth = Math.max(1, (width - GAP * (columns - 1)) / columns);
  return { columns, itemWidth, itemHeight: Math.ceil(itemWidth * 1.4) + 104 };
}
const TYPE_ZH: Record<string, string> = { Leader: "领袖", Character: "角色", Event: "事件", Stage: "舞台" };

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
export default function SearchResultPanel({ language }: { language: CardLanguage }) {
  const { format, leader, searchQuery, setSearchQuery, filterType, filterShowSub1, filterHasTrigger, setFilterHasTrigger, addCard, setLeader, setFilterType, getCount, notice, clearNotice } = useDeckStore();
  const [filters, setFilters] = useState<Filters>({});
  const contentVersion = useContentVersion();
  const cards = useMemo(getAllCachedCards, [contentVersion]);
  const options = useMemo(() => facetOptions(cards), [cards]);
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

  const results = useMemo(() => {
    const rule = FORMAT_RULES[format];
    const whitelist = isLeaderMode ? rule.leaderSetWhitelist : rule.mainSetWhitelist;
    const eligible = cards.filter(card => matchesFacets(card, filters) &&
      (!leader || isLeaderMode || isCardAllowedByLeaderRule(leader, card).ok));
    return filterAndSortCards(eligible, {
      searchQuery, filterColors: [], filterType: isLeaderMode ? "Leader" : "", filterProperty: "",
      filterRarity: "", filterCost: null, filterSets: [], filterShowSub1, filterHasTrigger,
    }, {
      includeLeadersWhenAllTypes: !leader, allowedSets: whitelist, leaderColor: isLeaderMode ? undefined : leader?.color,
      sortComparator: filters.卡集?.length === 1 ? compareCatalogCards : undefined,
    });
  }, [cards, filters, format, leader, searchQuery, filterShowSub1, filterHasTrigger, isLeaderMode]);

  const filtersRef = useRef<HTMLDivElement>(null);
  const { containerRef: scrollRef, totalHeight, visibleItems, itemWidth, itemHeight, measured } = useVirtualList({
    itemCount: results.length, itemHeight: 140, rowWidth: 100, columns: 4, gap: GAP, getGridMetrics: gridMetrics,
    leadingContentRef: filtersRef,
  });
  useEffect(() => { scrollRef.current?.scrollTo(0, 0); }, [results, scrollRef]);
  function selectMode(pick: boolean) {
    setFilters({});
    setSearchQuery("");
    setFilterHasTrigger(false);
    setFilterType(pick ? "Leader" : "");
  }

  const handleCardClick = (card: CardData, sourceEl?: HTMLElement | null) => {
    if (sourceEl && typeof window !== "undefined") {
      const fromRect = sourceEl.getBoundingClientRect();
      const img = sourceEl.querySelector("img");
      const src = img?.currentSrc || img?.src || displaySrc(card.sprite ?? card.image ?? CARD_BACK_SRC);
      window.dispatchEvent(new CustomEvent("grandumi:deck-fly", {
        detail: { number: card.number, src, fromRect, isLeader: card.type === "Leader" },
      }));
    }
    if (card.type !== "Leader") {
      addCard(card);
      return;
    }

    setLeader(card);
    if (useDeckStore.getState().leader?.number === card.number) {
      setSearchQuery("");
      setFilterType("");
      setFilters({});
      setFilterHasTrigger(false);
      handleMouseLeave();
    }
  };

  useEffect(() => () => { if (hoverTimer.current) clearTimeout(hoverTimer.current); }, []);

  // 延迟显示预览，鼠标快速划过时不触发
  const handleMouseEnter = useCallback((card: CardData, rect: DOMRect, currentSprite: string) => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => {
      preloadSprite(currentSprite);
      setHover({ card, rect, currentSprite });
    }, HOVER_DELAY);
  }, []);

  const handleMouseLeave = useCallback(() => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    setHover(null);
  }, []);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline pb-3">
        <div className="flex items-center gap-2">
          <h2 className="font-headline text-headline-md text-on-surface">卡牌池</h2>
          <span className="rounded-[6px] border border-outline bg-surface-background px-2 py-0.5 font-mono text-mono-sm text-on-surface-muted tabular-nums">
            {results.length.toLocaleString("zh-CN")} 张卡牌
          </span>
        </div>
        <span className="font-label text-label-sm text-on-surface-muted">
          {isLeaderMode ? "点击「设为领袖」开始构筑" : "点击「加入」添加至卡组"}
        </span>
      </div>

      <div ref={filtersRef} className="flex flex-col gap-2">
        <SearchPanel filters={filters} setFilters={setFilters} options={options} count={results.length} leaderMode={isLeaderMode} onLeaderMode={selectMode}/>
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

      <div ref={scrollRef} className="max-h-[75rem] min-h-[28rem] overflow-y-auto pr-1" data-pool-scroll onScroll={handleMouseLeave}>
        {results.length === 0 ? (
          <div className="flex h-48 flex-col items-center justify-center gap-2 rounded-[8px] border border-dashed border-outline bg-surface-background/50">
            <p className="text-body-sm text-on-surface-muted">没有找到匹配的卡牌</p>
          </div>
        ) : (
          <div className="relative" style={{ height: totalHeight }}>
            {measured && visibleItems.map(({ index, row, col }) => {
              const card = results[index];
              if (!card) return null;
              return (
                <div
                  key={card.number}
                  className="absolute"
                  style={{
                    top: row * (itemHeight + GAP),
                    left: col * (itemWidth + GAP),
                    width: itemWidth,
                    height: itemHeight,
                  }}
                >
                  <CardGridItem
                    card={card}
                    language={language}
                    deckCount={isLeaderMode ? 0 : getCount(card.number)}
                    isLeaderMode={card.type === "Leader"}
                    onClick={(sprite, el) => handleCardClick({ ...card, sprite }, el)}
                    onRightClick={(e) => { e.preventDefault(); setModal(card); }}
                    onLongPress={() => {
                      handleMouseLeave();
                      setModal(card);
                    }}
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
      <CardInfoPanel card={modal} onClose={() => setModal(null)} compactMobile />
    </div>
  );
}

// ── 单张卡片格子 ──────────────────────────────────────────────────────────

interface CardGridItemProps {
  card: CardData;
  deckCount: number;
  isLeaderMode: boolean;
  language: CardLanguage;
  onClick: (sprite: string, sourceEl?: HTMLElement) => void;
  onRightClick: (e: React.MouseEvent) => void;
  onLongPress: () => void;
  onMouseEnter: (card: CardData, rect: DOMRect, currentSprite: string) => void;
  onMouseLeave: () => void;
}

function CardGridItem({
  card, deckCount, isLeaderMode, onClick, onRightClick, onLongPress, onMouseEnter, onMouseLeave, language,
}: CardGridItemProps) {
  const artVersion = useCardArtVersion();
  const isFull    = !isLeaderMode && deckCount >= 4 && !UNLIMITED_COPY_CARDS.has(card.number);
  const hasInDeck = deckCount > 0;
  const isPending = card.playability === "pending";

  const sprites   = card.sprites?.length ? withContentArtwork(card).sprites : [card.sprite ?? CARD_BACK_SRC];
  const hasAlts   = sprites.length > 1;
  const [spriteIdx, setSpriteIdx] = useState(Math.max(0, sprites.indexOf(card.sprite ?? "")));
  const localArt = sprites[spriteIdx] ?? CARD_BACK_SRC;
  const rawSrc = localizedArt(card, language, localArt);
  const [currentSrc, setCurrentSrc] = useState(displaySrc(rawSrc));
  const imageRef = useRef<HTMLImageElement>(null);
  useSlowImageFallback(imageRef, currentSrc, setCurrentSrc);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressStart = useRef<{ x: number; y: number } | null>(null);
  const suppressClickUntil = useRef(0);

  const clearLongPressTimer = useCallback(() => {
    if (longPressTimer.current) clearTimeout(longPressTimer.current);
    longPressTimer.current = null;
    pressStart.current = null;
  }, []);

  useEffect(() => {
    setCurrentSrc(displaySrc(rawSrc));
  }, [rawSrc, artVersion]);

  useEffect(() => () => {
    if (longPressTimer.current) clearTimeout(longPressTimer.current);
  }, []);

  const goPrev = (e: React.MouseEvent) => {
    e.stopPropagation();
    const next = (spriteIdx - 1 + sprites.length) % sprites.length;
    setSpriteIdx(next);
    onMouseLeave();
  };
  const goNext = (e: React.MouseEvent) => {
    e.stopPropagation();
    const next = (spriteIdx + 1) % sprites.length;
    setSpriteIdx(next);
    onMouseLeave();
  };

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
    onClick(localArt, e.currentTarget);
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const pointerType = (e.nativeEvent as PointerEvent).pointerType;
    if (!pointerType || pointerType === "mouse") onRightClick(e);
  };

  const primaryColor = primaryDisplayColor(card.color);
  const badgeBg = (COLOR_STYLES[primaryColor] ?? COLOR_STYLES["紫"]).bg;

  return (
    <motion.article
      layout
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.14 }}
      className="physical-card group flex h-full w-full flex-col gap-2 rounded-[12px] border border-outline bg-surface p-2.5"
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") {
          onMouseEnter(card, e.currentTarget.getBoundingClientRect(), rawSrc);
        }
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") onMouseLeave();
        else clearLongPressTimer();
      }}
    >
      <div
        className={`relative aspect-[5/7] w-full overflow-hidden rounded-[6px] bg-surface-subtle ${isFull ? "opacity-55 cursor-not-allowed" : "cursor-pointer"}`}
        style={{ WebkitTouchCallout: "none" }}
        role="button"
        tabIndex={isFull ? -1 : 0}
        aria-label={(isLeaderMode ? "选择领航 " : "加入卡组 ") + card.name + " " + card.number}
        aria-disabled={isFull || undefined}
        onKeyDown={(event) => {
          if (isFull || event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
          event.preventDefault();
          onClick(localArt, event.currentTarget);
        }}
        onClick={isFull ? undefined : handleClick}
        onContextMenu={handleContextMenu}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
      >
        <NextImage
          ref={imageRef}
          src={currentSrc}
          alt={card.name}
          fill
          sizes="300px"
          className="object-cover"
          draggable={false}
          onError={() =>
            setCurrentSrc((current) => current === rawSrc && rawSrc !== localArt ? displaySrc(localArt) : nextCardImageSrc(current, localArt, card.image, "display"))
          }
        />
        <div className="foil-sheen pointer-events-none absolute inset-0" />

        <span className={`absolute left-1.5 top-1.5 rounded-[4px] px-1.5 py-0.5 font-mono text-mono-sm font-bold text-on-primary shadow-sm ${badgeBg}`}>
          {isLeaderMode ? `生命 ${card.cost || 5}` : `${card.cost}费`}
        </span>

        {hasInDeck && !isLeaderMode && (
          <span className="absolute right-1.5 top-1.5 rounded-[4px] bg-primary px-1.5 py-0.5 font-mono text-mono-sm font-bold text-on-primary shadow-sm tabular-nums">
            卡组中 ×{deckCount}
          </span>
        )}

        {isPending && (
          <span
            data-card-playability="pending"
            className="absolute inset-x-1 bottom-1 z-20 rounded-[4px] bg-warning/95 px-1.5 py-0.5 text-center text-label-sm font-bold leading-tight text-on-primary"
          >
            暂不可对战
          </span>
        )}

        {hasAlts && (
          <>
            <button
              type="button"
              className="absolute bottom-0 left-0 top-0 z-10 flex w-6 items-center justify-center bg-primary-dark/65 text-base text-on-primary opacity-0 transition-opacity hover:bg-primary-dark/85 group-hover:opacity-100"
              onClick={goPrev}
              title="上一版本"
            >‹</button>
            <button
              type="button"
              className="absolute bottom-0 right-0 top-0 z-10 flex w-6 items-center justify-center bg-primary-dark/65 text-base text-on-primary opacity-0 transition-opacity hover:bg-primary-dark/85 group-hover:opacity-100"
              onClick={goNext}
              title="下一版本"
            >›</button>
          </>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-0.5">
        <h3 className="truncate font-title text-label-md text-on-surface" title={card.name}>{card.name}</h3>
        <p className="truncate font-mono text-mono-sm text-on-surface-muted">
          {TYPE_ZH[card.type] ?? card.type} · {card.color} · {card.number}
        </p>
      </div>

      <button
        type="button"
        disabled={isFull}
        onClick={(event) => onClick(localArt, event.currentTarget.closest("article")?.querySelector("[role='button']") as HTMLElement ?? event.currentTarget)}
        className="mt-auto inline-flex min-h-9 w-full items-center justify-center rounded-[8px] bg-primary text-label-sm text-on-primary transition-colors duration-state-change hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-on-surface-muted"
      >
        {isFull ? "已满编" : isLeaderMode ? "设为领袖" : "加入"}
      </button>
    </motion.article>
  );
}
