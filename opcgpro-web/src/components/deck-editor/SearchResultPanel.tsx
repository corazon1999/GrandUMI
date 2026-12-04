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
import styles from "./Builder.module.css";

const HOVER_DELAY  = 180;   // 悬停多少毫秒后显示（避免划过时闪烁）
const TOUCH_LONG_PRESS_DELAY = 500;
const TOUCH_MOVE_TOLERANCE = 10;
const TOUCH_CLICK_SUPPRESS_DURATION = 1000;
const GAP = 8;
function gridMetrics(width: number) {
  const itemWidth = Math.max(1, (width - GAP * 3) / 4);
  return { columns: 4, itemWidth, itemHeight: itemWidth * 1.4 };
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

  const handleCardClick = (card: CardData) => {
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
    <div className="flex flex-col h-full">
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-3" data-pool-scroll onScroll={handleMouseLeave}>
        <div ref={filtersRef} className={styles.poolControls}>
          <SearchPanel filters={filters} setFilters={setFilters} options={options} count={results.length} leaderMode={isLeaderMode} onLeaderMode={selectMode}/>
          <AnimatePresence>
            {notice?.type === "error" && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.15 }}
                className="px-3 py-1.5 bg-red-900/80 border-b border-red-800 shrink-0"
              >
                <p className="text-red-300 text-xs text-center">{notice.message}</p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* 虚拟滚动卡片网格 */}
        {results.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-48 gap-2">
            <p className="text-gray-600 text-sm">没有找到匹配的卡牌</p>
          </div>
        ) : (
          <div className="relative my-3" style={{ height: totalHeight }}>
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
                    onClick={sprite => handleCardClick({ ...card, sprite })}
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
  onClick: (sprite: string) => void;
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
  const [currentSrc, setCurrentSrc] = useState(thumbSrc(rawSrc));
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
    setCurrentSrc(thumbSrc(rawSrc));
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
    onClick(localArt);
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const pointerType = (e.nativeEvent as PointerEvent).pointerType;
    if (!pointerType || pointerType === "mouse") onRightClick(e);
  };

  return (
    <motion.div
      layout
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.9 }}
      transition={{ duration: 0.15 }}
      className="group flex flex-col items-center gap-1 transform-gpu backface-hidden"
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
        className={`relative w-full aspect-[5/7] rounded-md overflow-hidden select-none border transition-all
          ${isFull
            ? "border-red-800 opacity-50 cursor-not-allowed"
            : isPending
              ? "border-amber-500 hover:border-amber-300 cursor-pointer"
            : isLeaderMode
              ? "border-transparent hover:border-blue-500 cursor-pointer"
              : hasInDeck
                ? "border-orange-500 hover:scale-105 cursor-pointer"
                : "border-transparent hover:border-blue-500 cursor-pointer"
          }`}
        style={{ WebkitTouchCallout: "none" }}
        role="button"
        tabIndex={isFull ? -1 : 0}
        aria-label={(isLeaderMode ? "选择领航 " : "加入卡组 ") + card.name + " " + card.number}
        aria-disabled={isFull || undefined}
        onKeyDown={(event) => {
          if (isFull || event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
          event.preventDefault();
          onClick(localArt);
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
          sizes="100px"
          className="object-contain"
          draggable={false}
          onError={() =>
            setCurrentSrc((current) => current === rawSrc && rawSrc !== localArt ? thumbSrc(localArt) : nextCardImageSrc(current, localArt, card.image, "thumb"))
          }
        />

        {isPending && (
          <span
            data-card-playability="pending"
            className="absolute inset-x-0 bottom-0 z-20 bg-amber-500/95 px-0.5 py-0.5 text-center text-[8px] font-black leading-tight text-gray-950"
          >
            暂不可对战
          </span>
        )}

        {/* 异画切换箭头（仅有多版本时显示） */}
        {hasAlts && (
          <>
            <button
              className="absolute left-0 top-0 bottom-0 w-4 flex items-center justify-center
                         bg-black/50 hover:bg-black/75 text-white text-xs z-10
                         opacity-0 group-hover:opacity-100 transition-opacity"
              style={{ fontSize: 14 }}
              onClick={goPrev}
              title="上一版本"
            >‹</button>
            <button
              className="absolute right-0 top-0 bottom-0 w-4 flex items-center justify-center
                         bg-black/50 hover:bg-black/75 text-white text-xs z-10
                         opacity-0 group-hover:opacity-100 transition-opacity"
              style={{ fontSize: 14 }}
              onClick={goNext}
              title="下一版本"
            >›</button>
          </>
        )}

        {/* 数量徽章 */}
        {hasInDeck && !isLeaderMode && (
          <div className="absolute top-0.5 right-0.5 w-4 h-4 bg-orange-500 rounded-full flex items-center justify-center">
            <span className="text-white text-[9px] font-bold leading-none">{deckCount}</span>
          </div>
        )}
        {/* 已满遮罩 */}
        {isFull && (
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="text-red-400 text-xs font-bold bg-black/60 px-1 rounded">已满</span>
          </div>
        )}
      </div>

    </motion.div>
  );
}
