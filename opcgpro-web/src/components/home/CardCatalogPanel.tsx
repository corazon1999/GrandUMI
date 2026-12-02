"use client";

import { useCardArtVersion } from "@/hooks/useCardArtVersion";
import port from "./Campaign.module.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { HomeCatalogFilters } from "./homeLocation";
import type { CardData } from "@/types/card";
import { getAllCachedCards, loadAllCards, type CardCatalogPreview } from "@/data/CardLoader";
import { fetchCardData } from "@/data/fetchCardData";
import { useVirtualList } from "@/hooks/useVirtualList";
import { CARD_BACK_SRC, catalogImageSrcSet, nextCardImageSrc, displaySrc, withContentArtwork } from "@/lib/sprite";
import CardInfoPanel from "@/components/game/CardInfoPanel";
import { useSlowImageFallback } from "@/hooks/useSlowImageFallback";
import {
  CARD_COSTS,
  CARD_PROPERTIES,
  CARD_RARITIES,
  CARD_SET_GROUPS,
  compareCatalogCards,
  filterAndSortCards,
} from "@/lib/cardSearch";

const TYPE_OPTIONS = [
  { value: "Leader", label: "领航" },
  { value: "Character", label: "角色" },
  { value: "Event", label: "事件" },
  { value: "Stage", label: "舞台" },
] as const;

const COLOR_OPTIONS = ["红", "绿", "蓝", "紫", "黑", "黄"];

const CARD_WIDTH = 118;
const CARD_HEIGHT = 198;
const CARD_METADATA_HEIGHT = 42;
const DENSITY_OPTIONS = [5, 6, 7, 8] as const;
const CARD_GAP = 12;
const CARD_IMAGE_TIMEOUT_MS = 15_000;

type LoadState = "loading" | "done" | "error";

let previewRequest: Promise<CardCatalogPreview> | undefined;

function loadCatalogPreview() {
  return previewRequest ??= fetchCardData<CardCatalogPreview>("/catalog-preview?format=1").catch((error) => {
    previewRequest = undefined;
    throw error;
  });
}

export default function CardCatalogPanel({ initialQuery = "", initialFilters }: { initialQuery?: string; initialFilters?: HomeCatalogFilters }) {
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [cards, setCards] = useState<CardData[]>([]);
  const [preview, setPreview] = useState<CardCatalogPreview>();
  const [selectedCard, setSelectedCard] = useState<CardData | null>(null);

  const [query, setQuery] = useState(initialFilters?.query ?? initialQuery);
  const [desktopColumns, setDesktopColumns] = useState(7);
  const [filterSets, setFilterSets] = useState<string[]>(initialFilters?.sets ?? []);
  const [filterColor, setFilterColor] = useState<string>(initialFilters?.color ?? "");
  const [filterType, setFilterType] = useState(initialFilters?.leaders ? "Leader" : "");
  const [filterProperty, setFilterProperty] = useState("");
  const [filterRarity, setFilterRarity] = useState("");
  const [filterCost, setFilterCost] = useState<number | null>(null);
  const [filterShowSub1, setFilterShowSub1] = useState(false);

  const loadCards = useCallback(async () => {
    setLoadState("loading");
    try {
      await loadAllCards();
      const loaded = getAllCachedCards().slice();
      setCards(loaded);
      if (initialFilters?.card) setSelectedCard(loaded.find((card) => card.number === initialFilters.card) ?? null);
      setLoadState("done");
    } catch {
      setLoadState("error");
    }
  }, [initialFilters?.card]);

  const filteredCards = useMemo(() => {
    return filterAndSortCards(
      cards,
      {
        searchQuery: query,
        filterColors: filterColor ? [filterColor] : [],
        filterType,
        filterProperty,
        filterRarity,
        filterCost,
        filterSets,
        filterShowSub1,
      },
      {
        includeLeadersWhenAllTypes: true,
        sortComparator: compareCatalogCards,
      },
    );
  }, [
    cards,
    query,
    filterColor,
    filterType,
    filterProperty,
    filterRarity,
    filterCost,
    filterSets,
    filterShowSub1,
  ]);

  const hasFilters = Boolean(
    query.trim() ||
      filterSets.length > 0 ||
      filterColor ||
      filterType ||
      filterProperty ||
      filterRarity ||
      filterCost !== null ||
      filterShowSub1,
  );
  const canShowPreview = !hasFilters && !initialFilters?.card;

  useEffect(() => {
    if (!canShowPreview || loadState !== "loading" || preview) return;
    let active = true;
    void loadCatalogPreview().then((result) => {
      if (active) setPreview(result);
    }).catch(() => { /* 全量卡表仍会独立加载。 */ });
    return () => { active = false; };
  }, [canShowPreview, loadState, preview]);

  useEffect(() => {
    void loadCards();
  }, [loadCards]);

  const showPreview = loadState !== "done" && canShowPreview && preview;
  const visibleCards = showPreview ? showPreview.cards : filteredCards;

  const resetFilters = () => {
    setQuery("");
    setFilterSets([]);
    setFilterColor("");
    setFilterType("");
    setFilterProperty("");
    setFilterRarity("");
    setFilterCost(null);
    setFilterShowSub1(false);
  };

  const toggleFilterSet = (setName: string) => {
    setFilterSets((current) =>
      current.includes(setName)
        ? current.filter((name) => name !== setName)
        : [...current, setName],
    );
  };

  return (
    <section data-paper-ui data-card-catalog className={port.sitePanel + " mx-auto flex h-full w-full max-w-[92rem] min-w-0 flex-col @[1024px]:px-5"}>
      <header className={port.catalogHeader + " relative z-10 shrink-0"}>
        <div className={port.catalogTitle + " flex items-end justify-between gap-3"}>
          <div>
            <h1 className="text-2xl font-black tracking-tight text-white @[1024px]:text-4xl">卡牌图鉴</h1>
            {(loadState === "done" || showPreview) && (
              <p className="mt-0.5 text-xs text-gray-500">
                共 {showPreview ? showPreview.totalCount : cards.length} 张卡牌，当前显示 {showPreview ? showPreview.visibleCount : filteredCards.length} 张
              </p>
            )}
          </div>
          {hasFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="min-h-11 shrink-0 rounded-lg px-3 text-sm text-gray-400 transition-colors hover:bg-gray-800 hover:text-white @[1024px]:min-h-0 @[1024px]:px-0 @[1024px]:text-xs"
            >
              重置筛选
            </button>
          )}
        </div>

        <div className={port.catalogFields}>
          <div className="max-h-[48cqh] space-y-2 overflow-y-auto @[1024px]:hidden">
            <label>
              <span className="sr-only">搜索卡名、卡号或关键词</span>
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索卡名、卡号或关键词"
                className="h-12 w-full rounded-xl border border-gray-700 bg-gray-800 px-3 text-base text-white outline-none transition-colors placeholder:text-gray-500 focus:border-orange-500"
              />
            </label>
            <details className="group rounded-xl border border-gray-800 bg-gray-950/50">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-3 text-sm font-medium text-gray-300 [&::-webkit-details-marker]:hidden">
                <span>筛选条件{hasFilters ? "（已启用）" : ""}</span>
                <span className="text-gray-500 transition-transform group-open:rotate-180">▾</span>
              </summary>
              <div className="grid grid-cols-2 gap-2 border-t border-gray-800 p-3">
                <CardSetFilter selectedSets={filterSets} onToggle={toggleFilterSet} onClear={() => setFilterSets([])} />
                <FilterSelect label="颜色" value={filterColor} onChange={setFilterColor}>
                  {COLOR_OPTIONS.map((color) => <option key={color} value={color}>{color}</option>)}
                </FilterSelect>
                <FilterSelect label="类型" value={filterType} onChange={setFilterType}>
                  {TYPE_OPTIONS.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
                </FilterSelect>
                <FilterSelect label="属性" value={filterProperty} onChange={setFilterProperty}>
                  {CARD_PROPERTIES.filter(Boolean).map((property) => <option key={property} value={property}>{property}</option>)}
                </FilterSelect>
                <FilterSelect label="稀有度" value={filterRarity} onChange={(rarity) => { setFilterRarity(rarity); if (rarity === "L") setFilterType("Leader"); }}>
                  {CARD_RARITIES.filter(Boolean).map((rarity) => <option key={rarity} value={rarity}>{rarity}</option>)}
                </FilterSelect>
                <FilterSelect label="费用" value={filterCost ?? ""} onChange={(value) => setFilterCost(value === "" ? null : Number(value))}>
                  {CARD_COSTS.map((cost) => <option key={cost} value={cost}>{cost}</option>)}
                </FilterSelect>
                <button
                  type="button"
                  aria-pressed={filterShowSub1}
                  onClick={() => setFilterShowSub1((current) => !current)}
                  className={`col-span-2 min-h-11 rounded-lg border px-3 text-sm font-bold transition-colors ${
                    filterShowSub1 ? "border-blue-600 bg-blue-600/40 text-blue-200" : "border-gray-700 bg-gray-800 text-gray-500"
                  }`}
                >
                  {filterShowSub1 ? "✓ 显示角标 1 卡" : "显示角标 1 卡"}
                </button>
              </div>
            </details>
          </div>

          <div className="hidden gap-2 @[1024px]:grid @[1024px]:grid-cols-[minmax(180px,2.3fr)_repeat(6,minmax(80px,1fr))_minmax(75px,0.85fr)]">
            <label>
              <span className="sr-only">搜索卡名、卡号或关键词</span>
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="卡名 / 卡号 / 关键词"
                className="h-9 w-full rounded-lg border border-gray-700 bg-gray-800 px-3 text-xs text-white outline-none transition-colors placeholder:text-gray-500 focus:border-orange-500"
              />
            </label>

            <CardSetFilter
              selectedSets={filterSets}
              onToggle={toggleFilterSet}
              onClear={() => setFilterSets([])}
            />

            <FilterSelect label="颜色" value={filterColor} onChange={setFilterColor}>
              {COLOR_OPTIONS.map((color) => (
                <option key={color} value={color}>
                  {color}
                </option>
              ))}
            </FilterSelect>

            <FilterSelect label="类型" value={filterType} onChange={setFilterType}>
              {TYPE_OPTIONS.map((type) => (
                <option key={type.value} value={type.value}>
                  {type.label}
                </option>
              ))}
            </FilterSelect>

            <FilterSelect label="属性" value={filterProperty} onChange={setFilterProperty}>
              {CARD_PROPERTIES.filter(Boolean).map((property) => (
                <option key={property} value={property}>
                  {property}
                </option>
              ))}
            </FilterSelect>

            <FilterSelect
              label="稀有度"
              value={filterRarity}
              onChange={(rarity) => {
                setFilterRarity(rarity);
                if (rarity === "L") setFilterType("Leader");
              }}
            >
              {CARD_RARITIES.filter(Boolean).map((rarity) => (
                <option key={rarity} value={rarity}>
                  {rarity}
                </option>
              ))}
            </FilterSelect>

            <FilterSelect
              label="费用"
              value={filterCost ?? ""}
              onChange={(value) => setFilterCost(value === "" ? null : Number(value))}
            >
              {CARD_COSTS.map((cost) => (
                <option key={cost} value={cost}>
                  {cost}
                </option>
              ))}
            </FilterSelect>
            <label>
              <span className="sr-only">每行卡牌数量</span>
              <select aria-label="每行卡牌数量" value={desktopColumns} onChange={(event) => setDesktopColumns(Number(event.target.value))} className="h-9 w-full rounded-lg border border-gray-700 bg-gray-800 px-2 text-xs text-slate-200 outline-none focus:border-orange-500">
                {DENSITY_OPTIONS.map((columns) => <option key={columns} value={columns}>{columns} 列</option>)}
              </select>
            </label>
          </div>

          <div className="mt-2 hidden flex-wrap items-center gap-2 @[1024px]:flex">
            <button
              type="button"
              aria-pressed={filterShowSub1}
              onClick={() => setFilterShowSub1((current) => !current)}
              className={`rounded-lg border px-3 py-1.5 text-[10px] font-bold transition-colors ${
                filterShowSub1
                  ? "border-blue-600 bg-blue-600/40 text-blue-200"
                  : "border-gray-700 bg-gray-800 text-gray-500 hover:text-white"
              }`}
              title="角标 1 通常是旧环境或早期版本卡，默认隐藏"
            >
              {filterShowSub1 ? "✓ 显示角标 1 卡" : "已隐藏角标 1 卡"}
            </button>
            <span className="text-[10px] text-gray-600">
              排序：卡集顺序 · 卡号升序
            </span>
          </div>
        </div>
      </header>

      <CatalogGrid
        cards={visibleCards}
        desktopColumns={desktopColumns}
        loading={loadState === "loading"}
        onRetry={loadState === "error" ? loadCards : undefined}
        onSelect={setSelectedCard}
        onReset={resetFilters}
        resetSignal={[
          query,
          filterSets.join(","),
          filterColor,
          filterType,
          filterProperty,
          filterRarity,
          filterCost ?? "",
          String(filterShowSub1),
        ].join("\0")}
      />

      <CardInfoPanel
        card={selectedCard}
        onClose={() => setSelectedCard(null)}
        mobileSheet
        initialArtwork="latest"
      />
    </section>
  );
}

function CatalogGrid({
  cards,
  desktopColumns,
  loading,
  onRetry,
  onSelect,
  onReset,
  resetSignal,
}: {
  cards: CardData[];
  desktopColumns: number;
  loading: boolean;
  onRetry?: () => void;
  onSelect: (card: CardData) => void;
  onReset: () => void;
  resetSignal: string;
}) {
  const getGridMetrics = useCallback((width: number) => {
    const columns = width >= 930 ? desktopColumns : width >= 700 ? 5 : width >= 560 ? 4 : width >= 450 ? 3 : 2;
    const itemWidth = Math.max(1, (width - (columns - 1) * CARD_GAP) / columns);
    return { columns, itemWidth, itemHeight: Math.ceil(itemWidth * 179 / 128) + CARD_METADATA_HEIGHT };
  }, [desktopColumns]);
  const { containerRef, totalHeight, visibleItems, columns, itemWidth, itemHeight, measured } = useVirtualList({
    itemCount: cards.length,
    itemHeight: CARD_HEIGHT,
    rowWidth: CARD_WIDTH,
    columns: 1,
    gap: CARD_GAP,
    overscan: 1,
    getGridMetrics,
  });

  useEffect(() => {
    containerRef.current?.scrollTo({ top: 0 });
  }, [resetSignal, desktopColumns, containerRef]);

  return (
    <div ref={containerRef} data-catalog-columns={columns} className="min-h-0 flex-1 overscroll-contain overflow-y-auto overflow-x-hidden px-3 pb-4 pt-3 @[640px]:px-4">
      {onRetry && (
        <div role="status" className="mb-3 flex items-center gap-3 text-sm text-red-300">
          <span>卡牌数据加载失败</span>
          <button type="button" onClick={onRetry} className="rounded-lg bg-gray-800 px-3 py-2 font-bold text-white hover:bg-gray-700">重新加载</button>
        </div>
      )}
      {cards.length === 0 && loading && <p role="status" className="p-4 text-sm text-gray-400">正在加载卡牌图鉴…</p>}
      {cards.length === 0 && !loading && !onRetry && (
        <div className="flex h-52 flex-col items-center justify-center gap-2">
          <p className="text-sm text-gray-500">没有找到符合条件的卡牌</p>
          <button
            type="button"
            onClick={onReset}
            className="text-xs text-orange-400 transition-colors hover:text-orange-300"
          >
            清除筛选条件
          </button>
        </div>
      )}
      {cards.length > 0 && (
        <div className="relative" style={{ height: totalHeight }}>
          {visibleItems.map(({ index, row, col }) => {
            const card = cards[index];
            if (!card) return null;

            return (
              <div
                key={card.number}
                className="absolute"
                style={{
                  left: col * (itemWidth + CARD_GAP),
                  top: row * (itemHeight + CARD_GAP),
                  width: itemWidth,
                  height: itemHeight,
                }}
              >
                <CatalogCard
                  card={card}
                  imageWidth={Math.max(1, Math.round(itemWidth - 2))}
                  loadImage={measured}
                  prioritize={row === 0}
                  onClick={() => onSelect(card)}
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function CardSetFilter({
  selectedSets,
  onToggle,
  onClear,
}: {
  selectedSets: string[];
  onToggle: (setName: string) => void;
  onClear: () => void;
}) {
  return (
    <details className="group relative">
      <summary className="flex h-11 cursor-pointer list-none items-center justify-between rounded-lg border border-gray-700 bg-gray-800 px-2 text-sm text-gray-200 outline-none transition-colors hover:border-gray-600 focus:border-orange-500 @[1024px]:h-9 @[1024px]:text-xs [&::-webkit-details-marker]:hidden">
        <span>{selectedSets.length === 0 ? "弹数：全部" : `弹数：已选 ${selectedSets.length}`}</span>
        <span className="text-gray-500 transition-transform group-open:rotate-180">▾</span>
      </summary>
      <div className="absolute left-0 top-full z-40 mt-1 w-72 rounded-lg border border-gray-700 bg-gray-900 p-3 shadow-2xl">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[10px] font-bold text-gray-400">弹数（可多选）</span>
          {selectedSets.length > 0 && (
            <button
              type="button"
              onClick={onClear}
              className="text-[10px] text-gray-500 transition-colors hover:text-orange-400"
            >
              清空
            </button>
          )}
        </div>
        <div className="flex max-h-64 flex-col gap-2 overflow-y-auto pr-1">
          {CARD_SET_GROUPS.map((group) => (
            <div key={group.label}>
              <p className="mb-1 text-[9px] font-bold text-gray-600">{group.label}</p>
              <div className="flex flex-wrap gap-1">
                {group.sets.map((setName) => {
                  const selected = selectedSets.includes(setName);
                  return (
                    <button
                      key={setName}
                      type="button"
                      onClick={() => onToggle(setName)}
                      className={`min-h-9 rounded px-2 py-1 text-xs font-bold transition-colors ${
                        selected
                          ? "bg-orange-500 text-white"
                          : "bg-gray-800 text-gray-400 hover:text-white"
                      }`}
                    >
                      {setName}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </details>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string | number;
  onChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <label>
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-11 w-full rounded-lg border border-gray-700 bg-gray-800 px-2 text-sm text-gray-200 outline-none transition-colors focus:border-orange-500 @[1024px]:h-9 @[1024px]:text-xs"
      >
        <option value="">{label}：全部</option>
        {children}
      </select>
    </label>
  );
}

function leaderLife(card: CardData) {
  return card.cost > 0 ? card.cost : 5;
}

function CatalogCard({ card: baseCard, imageWidth, loadImage, prioritize, onClick }: {
  card: CardData;
  imageWidth: number;
  loadImage: boolean;
  prioritize: boolean;
  onClick: () => void;
}) {
  const artVersion = useCardArtVersion();
  const card = withContentArtwork(baseCard);
  const rawSprite = card.sprites[card.sprites.length - 1] ?? card.sprite ?? card.image ?? CARD_BACK_SRC;
  const [imageSrc, setImageSrc] = useState(displaySrc(rawSprite));
  const [imageUnavailable, setImageUnavailable] = useState(false);
  const [catalogSourceFailed, setCatalogSourceFailed] = useState(false);
  const catalogSources = catalogSourceFailed ? undefined : catalogImageSrcSet(rawSprite);
  const imageRef = useRef<HTMLImageElement>(null);
  const loadTimeoutRef = useRef<number | null>(null);
  useSlowImageFallback(imageRef, imageSrc, (directSource) => {
    setCatalogSourceFailed(true);
    setImageSrc(directSource);
  }, loadImage && !imageUnavailable);

  const clearLoadTimeout = useCallback(() => {
    if (loadTimeoutRef.current !== null) window.clearTimeout(loadTimeoutRef.current);
    loadTimeoutRef.current = null;
  }, []);

  useEffect(() => {
    setImageSrc(displaySrc(rawSprite));
    setImageUnavailable(false);
    setCatalogSourceFailed(false);
  }, [rawSprite, artVersion]);

  const handleImageFailure = useCallback(() => {
    clearLoadTimeout();
    if (catalogSources) {
      setCatalogSourceFailed(true);
      // AVIF 请求失败时从同画面的高清 WebP 开始回退。若浏览器本来就在用 WebP，则直接尝试下一项。
      const image = imageRef.current;
      if (image && image.currentSrc !== image.src) return;
    }
    const nextSrc = nextCardImageSrc(imageSrc, rawSprite, card.image, "display");
    // 回退链包含派生图、异画默认图及原图；应走完整条有限候选链后才显示不可用。
    if (nextSrc === imageSrc || nextSrc.includes(CARD_BACK_SRC)) {
      setImageUnavailable(true);
      return;
    }
    setImageSrc(nextSrc);
  }, [card.image, catalogSources, clearLoadTimeout, imageSrc, rawSprite]);

  useEffect(() => {
    clearLoadTimeout();
    if (!loadImage || imageUnavailable || (imageRef.current?.complete && imageRef.current.naturalWidth > 0)) return;
    loadTimeoutRef.current = window.setTimeout(handleImageFailure, CARD_IMAGE_TIMEOUT_MS);
    return clearLoadTimeout;
  }, [clearLoadTimeout, handleImageFailure, imageSrc, imageUnavailable, loadImage]);

  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex h-full w-full flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900 text-left focus-visible:outline-2 focus-visible:outline-orange-300"
      aria-label={`查看 ${card.name}（${card.number}）详情`}
    >
      <span className="relative block aspect-[128/179] w-full shrink-0 overflow-hidden border-b border-gray-700 bg-gray-900 shadow-lg shadow-black/20 transition-all group-hover:border-orange-400 group-hover:shadow-orange-950/40">
        {loadImage && (imageUnavailable ? (
          <span className="grid h-full place-items-center px-2 text-center text-[10px] text-gray-600">图片暂不可用</span>
        ) : (
          <picture className="block h-full w-full">
            {catalogSources && <source type="image/avif" srcSet={catalogSources} sizes={`${imageWidth}px`} />}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              ref={imageRef}
              src={imageSrc}
              alt={card.name}
              fetchPriority={prioritize ? "high" : undefined}
              decoding="async"
              draggable={false}
              onLoad={clearLoadTimeout}
              onError={handleImageFailure}
              className="h-full w-full object-cover"
            />
          </picture>
        ))}
        {card.type === "Leader" && (
          <span className="absolute left-1 top-1 rounded bg-black/75 px-1.5 py-0.5 text-[9px] font-bold text-white">
            {leaderLife(card)}
          </span>
        )}
        {card.playability === "pending" && (
          <span
            data-card-playability="pending"
            className="absolute inset-x-1 bottom-1 rounded bg-amber-500/95 px-1 py-0.5 text-center text-[9px] font-black leading-tight text-gray-950"
          >
            效果开发中 · 暂不可对战
          </span>
        )}
        {card.rarity && (
          <span className="absolute right-1 top-1 rounded bg-black/75 px-1.5 py-0.5 text-[9px] font-bold text-white">
            {card.rarity}
          </span>
        )}
        {card.sprites.length > 1 && (
          <span className={`absolute right-1 rounded bg-black/75 px-1.5 py-0.5 text-[9px] font-bold text-orange-300 ${card.playability === "pending" ? "bottom-7" : "bottom-1"}`}>
            {card.sprites.length} 画
          </span>
        )}
      </span>
      <span className="mt-1 block w-full truncate px-2 text-xs font-bold text-gray-200 transition-colors group-hover:text-white">
        {card.name}
      </span>
      <span className="block px-2 text-xs text-gray-400">{card.number}</span>
    </button>
  );
}
