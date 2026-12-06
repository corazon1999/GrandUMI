"use client";

import { Search, X } from "lucide-react";
import { useCardArtVersion, useContentVersion } from "@/hooks/useCardArtVersion";
import port from "./Campaign.module.css";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { HomeCatalogFilters } from "./homeLocation";
import type { CardData } from "@/types/card";
import { getAllCachedCards, loadAllCards, type CardCatalogPreview } from "@/data/CardLoader";
import { fetchCardData } from "@/data/fetchCardData";
import { useVirtualList } from "@/hooks/useVirtualList";
import { CARD_BACK_SRC, catalogImageSrcSet, nextCardImageSrc, displaySrc, withContentArtwork } from "@/lib/sprite";
import { parseCardColors } from "@/lib/colorMap";
import CardInfoPanel from "@/components/game/CardInfoPanel";
import { useSlowImageFallback } from "@/hooks/useSlowImageFallback";
import {
  CARD_COSTS,
  CARD_PROPERTIES,
  CARD_RARITIES,
  CARD_SET_GROUPS,
  compareCards,
  compareCatalogCards,
  compareCatalogCardsDescending,
  filterAndSortCards,
} from "@/lib/cardSearch";

const TYPE_OPTIONS = [
  { value: "Leader", label: "领航" },
  { value: "Character", label: "角色" },
  { value: "Event", label: "事件" },
  { value: "Stage", label: "舞台" },
] as const;

const TYPE_LABEL_MAP: Record<string, string> = Object.fromEntries(TYPE_OPTIONS.map((t) => [t.value, t.label]));

const COLOR_OPTIONS = [
  { name: "红", swatch: "#c82d3f" },
  { name: "绿", swatch: "#1a8452" },
  { name: "蓝", swatch: "#1b6ec2" },
  { name: "紫", swatch: "#7f48a3" },
  { name: "黑", swatch: "#26242f" },
  { name: "黄", swatch: "#c48a09" },
] as const;

const COLOR_SWATCH_MAP: Record<string, string> = Object.fromEntries(COLOR_OPTIONS.map((c) => [c.name, c.swatch]));

type SortMode = "catalogDesc" | "catalogAsc" | "recommended" | "costAsc" | "powerDesc";

const SORT_OPTIONS: { value: SortMode; label: string }[] = [
  { value: "catalogDesc", label: "卡集顺序 · 卡号降序" },
  { value: "catalogAsc", label: "卡集顺序 · 卡号升序" },
  { value: "recommended", label: "构筑常用 · 费用升序" },
  { value: "costAsc", label: "费用从低到高" },
  { value: "powerDesc", label: "战力从高到低" },
];

const CARD_WIDTH = 118;
const CARD_HEIGHT = 198;
const CARD_METADATA_HEIGHT = 54;
const DENSITY_OPTIONS = [5, 7, 8] as const;
const CARD_GAP = 12;
const CARD_IMAGE_TIMEOUT_MS = 15_000;

const CONTROL_BASE =
  "h-11 w-full rounded-lg border border-[var(--rule)] bg-[var(--wash)] px-2.5 text-xs font-medium text-[var(--ink)] outline-none transition-colors hover:border-[#938d9a] focus:border-[var(--brand)] focus-visible:outline-2 focus-visible:outline-[var(--focus)] @[1024px]:h-9";

type LoadState = "loading" | "done" | "error";

let previewRequest: Promise<CardCatalogPreview> | undefined;

function loadCatalogPreview() {
  return previewRequest ??= fetchCardData<CardCatalogPreview>("/catalog-preview?format=2").catch((error) => {
    previewRequest = undefined;
    throw error;
  });
}

function getSortComparator(sortMode: SortMode): (a: CardData, b: CardData) => number {
  switch (sortMode) {
    case "catalogDesc":
      return compareCatalogCardsDescending;
    case "catalogAsc":
      return compareCatalogCards;
    case "recommended":
      return compareCards;
    case "costAsc":
      return (a, b) => a.cost - b.cost || compareCatalogCards(a, b);
    case "powerDesc":
      return (a, b) => b.power - a.power || compareCatalogCards(a, b);
  }
}

export default function CardCatalogPanel({ initialQuery = "", initialFilters }: { initialQuery?: string; initialFilters?: HomeCatalogFilters }) {
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [cards, setCards] = useState<CardData[]>([]);
  const contentVersion = useContentVersion();
  const [preview, setPreview] = useState<CardCatalogPreview>();
  const [selectedCard, setSelectedCard] = useState<CardData | null>(null);

  const [query, setQuery] = useState(initialFilters?.query ?? initialQuery);
  const [desktopColumns, setDesktopColumns] = useState<number>(7);
  const [sortMode, setSortMode] = useState<SortMode>("catalogDesc");
  const [filterSets, setFilterSets] = useState<string[]>(initialFilters?.sets ?? []);
  const [filterColors, setFilterColors] = useState<string[]>(initialFilters?.color ? [initialFilters.color] : []);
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
      setSelectedCard(previous => loaded.find(card => card.number === (previous?.number ?? initialFilters?.card)) ?? null);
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
        filterColors,
        filterType,
        filterProperty,
        filterRarity,
        filterCost,
        filterSets,
        filterShowSub1,
      },
      {
        includeLeadersWhenAllTypes: true,
        sortComparator: getSortComparator(sortMode),
      },
    );
  }, [
    cards,
    query,
    filterColors,
    filterType,
    filterProperty,
    filterRarity,
    filterCost,
    filterSets,
    filterShowSub1,
    sortMode,
  ]);

  const hasFilters = Boolean(
    query.trim() ||
      filterSets.length > 0 ||
      filterColors.length > 0 ||
      filterType ||
      filterProperty ||
      filterRarity ||
      filterCost !== null ||
      filterShowSub1,
  );
  const canShowPreview = !hasFilters && !initialFilters?.card && sortMode === "catalogDesc";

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
  }, [loadCards, contentVersion]);

  const showPreview = loadState !== "done" && canShowPreview && preview;
  const visibleCards = showPreview ? showPreview.cards : filteredCards;

  const resetFilters = () => {
    setQuery("");
    setFilterSets([]);
    setFilterColors([]);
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

  const toggleFilterColor = (color: string) => {
    setFilterColors((current) =>
      current.includes(color) ? current.filter((item) => item !== color) : [...current, color],
    );
  };

  const activeChips: { key: string; label: string; onRemove: () => void }[] = [];
  if (query.trim()) activeChips.push({ key: "q", label: `关键词：${query.trim()}`, onRemove: () => setQuery("") });
  for (const color of filterColors) activeChips.push({ key: `c-${color}`, label: `颜色：${color}`, onRemove: () => toggleFilterColor(color) });
  for (const setName of filterSets) activeChips.push({ key: `s-${setName}`, label: `弹数：${setName}`, onRemove: () => toggleFilterSet(setName) });
  if (filterType) activeChips.push({ key: "type", label: `类型：${TYPE_LABEL_MAP[filterType] ?? filterType}`, onRemove: () => setFilterType("") });
  if (filterProperty) activeChips.push({ key: "prop", label: `属性：${filterProperty}`, onRemove: () => setFilterProperty("") });
  if (filterRarity) activeChips.push({ key: "rarity", label: `稀有度：${filterRarity}`, onRemove: () => setFilterRarity("") });
  if (filterCost !== null) activeChips.push({ key: "cost", label: `费用：${filterCost}`, onRemove: () => setFilterCost(null) });
  if (filterShowSub1) activeChips.push({ key: "sub1", label: "含角标 1 卡", onRemove: () => setFilterShowSub1(false) });

  const secondaryFilterCount =
    Number(Boolean(filterType)) +
    Number(Boolean(filterProperty)) +
    Number(Boolean(filterRarity)) +
    Number(filterCost !== null) +
    Number(filterShowSub1);

  const filters = (
    <header className={port.catalogHeader + " -mx-3 shadow-xs @[640px]:-mx-4"}>
      <div className={port.catalogTitle + " flex flex-wrap items-center justify-between gap-2"}>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <h1 className="text-xl font-black tracking-tight text-white @[1024px]:text-2xl">卡牌图鉴</h1>
          {(loadState === "done" || showPreview) && (
            <p className="text-xs font-medium text-[#e9dff5]">
              共 {showPreview ? showPreview.totalCount : cards.length} 张 · 当前显示 {showPreview ? showPreview.visibleCount : filteredCards.length} 张
            </p>
          )}
        </div>

        <div className="hidden items-center gap-2 @[1024px]:flex">
          <div role="group" aria-label="每行卡牌数量" className="inline-flex rounded-lg bg-black/25 p-0.5">
            {DENSITY_OPTIONS.map((columns) => (
              <button
                key={columns}
                type="button"
                aria-pressed={desktopColumns === columns}
                onClick={() => setDesktopColumns(columns)}
                className={`rounded-md px-2.5 py-1 text-xs font-bold transition-colors ${
                  desktopColumns === columns ? "bg-white text-[#241b32]" : "text-white/85 hover:bg-white/15 hover:text-white"
                }`}
              >
                {columns}列
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className={port.catalogFields + " space-y-2"}>
        {/* 搜索 + 颜色快捷筛 + 弹数 + 排序（全端复用同一套主控件） */}
        <div className="flex flex-col gap-2 @[1024px]:flex-row @[1024px]:items-center">
          <div className="relative min-w-0 flex-1">
            <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted-ink)]" />
            <label>
              <span className="sr-only">搜索卡名、卡号或关键词</span>
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索卡名、卡号或关键词"
                className="h-11 w-full rounded-lg border border-[var(--rule)] bg-[var(--wash)] pl-9 pr-8 text-sm text-[var(--ink)] outline-none transition-colors placeholder:text-[var(--muted-ink)] focus:border-[var(--brand)] focus:bg-[var(--paper)] @[1024px]:h-9 @[1024px]:text-xs"
              />
            </label>
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="清空搜索"
                className="absolute right-1.5 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-md text-[var(--muted-ink)] hover:bg-[var(--rule)]/40 hover:text-[var(--ink)]"
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
          </div>

          <div role="group" aria-label="按颜色筛选" className="flex flex-wrap items-center gap-1">
            {COLOR_OPTIONS.map((color) => {
              const selected = filterColors.includes(color.name);
              return (
                <button
                  key={color.name}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => toggleFilterColor(color.name)}
                  className={`inline-flex h-10 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold transition-colors @[1024px]:h-9 ${
                    selected
                      ? "border-[var(--brand)] bg-[var(--brand-tint)] text-[var(--brand)]"
                      : "border-[var(--rule)] bg-[var(--paper)] text-[var(--ink)] hover:bg-[var(--wash)]"
                  }`}
                >
                  <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color.swatch }} />
                  <span>{color.name}</span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-2 @[1024px]:flex @[1024px]:items-center">
            <div className="@[1024px]:w-32">
              <CardSetFilter
                selectedSets={filterSets}
                onToggle={toggleFilterSet}
                onClear={() => setFilterSets([])}
              />
            </div>
            <div className="@[1024px]:w-40">
              <label>
                <span className="sr-only">排序方式</span>
                <select
                  aria-label="排序方式"
                  value={sortMode}
                  onChange={(event) => setSortMode(event.target.value as SortMode)}
                  className={CONTROL_BASE}
                >
                  {SORT_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </label>
            </div>
          </div>
        </div>

        {/* 次级条件：桌面端平铺一行；移动端折叠 */}
        <details className="group rounded-lg border border-[var(--rule)] bg-[var(--wash)] @[1024px]:hidden">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-3 text-xs font-bold text-[var(--ink)] [&::-webkit-details-marker]:hidden">
            <span>更多筛选{secondaryFilterCount > 0 ? `（已选 ${secondaryFilterCount} 项）` : ""}</span>
            <span className="text-[var(--muted-ink)] transition-transform group-open:rotate-180">▾</span>
          </summary>
          <div className="grid grid-cols-2 gap-2 border-t border-[var(--rule)] p-2.5">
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
              className={`col-span-2 min-h-10 rounded-lg border px-3 text-xs font-bold transition-colors ${
                filterShowSub1
                  ? "border-[var(--brand)] bg-[var(--brand-tint)] text-[var(--brand)]"
                  : "border-[var(--rule)] bg-[var(--paper)] text-[var(--muted-ink)]"
              }`}
            >
              {filterShowSub1 ? "✓ 已显示角标 1 卡" : "已隐藏角标 1 卡（点击显示）"}
            </button>
          </div>
        </details>

        <div className="hidden items-center gap-2 @[1024px]:grid @[1024px]:grid-cols-[repeat(4,minmax(105px,1fr))_auto]">
          <FilterSelect label="类型" value={filterType} onChange={setFilterType}>
            {TYPE_OPTIONS.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
          </FilterSelect>
          <FilterSelect label="属性" value={filterProperty} onChange={setFilterProperty}>
            {CARD_PROPERTIES.filter(Boolean).map((property) => <option key={property} value={property}>{property}</option>)}
          </FilterSelect>
          <FilterSelect
            label="稀有度"
            value={filterRarity}
            onChange={(rarity) => {
              setFilterRarity(rarity);
              if (rarity === "L") setFilterType("Leader");
            }}
          >
            {CARD_RARITIES.filter(Boolean).map((rarity) => <option key={rarity} value={rarity}>{rarity}</option>)}
          </FilterSelect>
          <FilterSelect
            label="费用"
            value={filterCost ?? ""}
            onChange={(value) => setFilterCost(value === "" ? null : Number(value))}
          >
            {CARD_COSTS.map((cost) => <option key={cost} value={cost}>{cost}</option>)}
          </FilterSelect>
          <button
            type="button"
            aria-pressed={filterShowSub1}
            onClick={() => setFilterShowSub1((current) => !current)}
            className={`h-9 whitespace-nowrap rounded-lg border px-3 text-xs font-bold transition-colors ${
              filterShowSub1
                ? "border-[var(--brand)] bg-[var(--brand-tint)] text-[var(--brand)]"
                : "border-[var(--rule)] bg-[var(--paper)] text-[var(--muted-ink)] hover:text-[var(--ink)]"
            }`}
            title="角标 1 通常是旧环境或早期版本卡，默认隐藏"
          >
            {filterShowSub1 ? "✓ 显示角标 1 卡" : "已隐藏角标 1 卡"}
          </button>
        </div>

        {activeChips.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {activeChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={chip.onRemove}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--brand)]/35 bg-[var(--brand-tint)] px-2 py-1 text-xs font-medium text-[var(--brand)] transition-colors hover:border-[var(--brand)]"
              >
                <span>{chip.label}</span>
                <X size={12} aria-hidden="true" />
              </button>
            ))}
            <button
              type="button"
              onClick={resetFilters}
              className="px-2 py-1 text-xs font-semibold text-[var(--muted-ink)] underline-offset-2 hover:text-[var(--brand)] hover:underline"
            >
              全部重置
            </button>
          </div>
        )}
      </div>
    </header>
  );

  return (
    <section data-paper-ui data-card-catalog className={port.sitePanel + " mx-auto flex h-full w-full max-w-[92rem] min-w-0 flex-col @[1024px]:px-5"}>

      <CatalogGrid
        filters={filters}
        cards={visibleCards}
        desktopColumns={desktopColumns}
        loading={loadState === "loading"}
        onRetry={loadState === "error" ? loadCards : undefined}
        onSelect={setSelectedCard}
        onReset={resetFilters}
        resetSignal={[
          query,
          filterSets.join(","),
          filterColors.join(","),
          filterType,
          filterProperty,
          filterRarity,
          filterCost ?? "",
          String(filterShowSub1),
          sortMode,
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
  filters,
  cards,
  desktopColumns,
  loading,
  onRetry,
  onSelect,
  onReset,
  resetSignal,
}: {
  filters: ReactNode;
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
  const filtersRef = useRef<HTMLDivElement>(null);
  const { containerRef, totalHeight, visibleItems, columns, itemWidth, itemHeight, measured } = useVirtualList({
    itemCount: cards.length,
    itemHeight: CARD_HEIGHT,
    rowWidth: CARD_WIDTH,
    columns: 1,
    gap: CARD_GAP,
    overscan: 1,
    leadingContentRef: filtersRef,
    getGridMetrics,
  });

  useEffect(() => {
    containerRef.current?.scrollTo({ top: 0 });
  }, [resetSignal, desktopColumns, containerRef]);

  return (
    <div ref={containerRef} data-catalog-columns={columns} className="min-h-0 flex-1 overscroll-contain overflow-y-auto overflow-x-hidden px-3 pb-4 [overflow-anchor:none] @[640px]:px-4">
      <div ref={filtersRef} className="relative z-10 @[1024px]:sticky @[1024px]:top-0">
        {filters}
        <div aria-hidden="true" className="h-3" />
        {onRetry && (
          <div role="status" className="mb-3 flex items-center gap-3 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-[#a0283d]">
            <span>卡牌数据加载失败</span>
            <button type="button" onClick={onRetry} className="rounded-md bg-[var(--brand-fill)] px-3 py-1.5 text-xs font-bold text-white [--fill-text:#fff] hover:opacity-90">重新加载</button>
          </div>
        )}
      </div>
      {cards.length === 0 && loading && <p role="status" className="p-4 text-sm text-[var(--muted-ink)]">正在加载卡牌图鉴…</p>}
      {cards.length === 0 && !loading && !onRetry && (
        <div className="flex h-52 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--rule)] bg-[var(--paper)]">
          <p className="text-sm text-[var(--muted-ink)]">没有找到符合条件的卡牌</p>
          <button
            type="button"
            onClick={onReset}
            className="text-xs font-bold text-[var(--brand)] transition-colors hover:underline"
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
  const detailsRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const details = detailsRef.current;
    if (!details) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (details.open && !details.contains(event.target as Node)) {
        details.open = false;
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && details.open) {
        details.open = false;
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  return (
    <details ref={detailsRef} className="group relative">
      <summary className={CONTROL_BASE + " flex cursor-pointer list-none items-center justify-between [&::-webkit-details-marker]:hidden"}>
        <span className="truncate">{selectedSets.length === 0 ? "弹数：全部" : `弹数：已选 ${selectedSets.length}`}</span>
        <span className="ml-1 shrink-0 text-[var(--muted-ink)] transition-transform group-open:rotate-180">▾</span>
      </summary>
      <div className="absolute left-0 top-full z-40 mt-1 w-72 rounded-xl border border-[var(--rule)] bg-[var(--paper)] p-3 shadow-2xl">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-bold text-[var(--muted-ink)]">弹数（可多选）</span>
          {selectedSets.length > 0 && (
            <button
              type="button"
              onClick={onClear}
              className="text-xs font-semibold text-[var(--brand)] hover:underline"
            >
              清空
            </button>
          )}
        </div>
        <div className="flex max-h-64 flex-col gap-2.5 overflow-y-auto pr-1">
          {CARD_SET_GROUPS.map((group) => (
            <div key={group.label}>
              <p className="mb-1 text-[11px] font-bold text-[var(--muted-ink)]">{group.label}</p>
              <div className="flex flex-wrap gap-1">
                {group.sets.map((setName) => {
                  const selected = selectedSets.includes(setName);
                  return (
                    <button
                      key={setName}
                      type="button"
                      onClick={() => onToggle(setName)}
                      className={`min-h-8 rounded-md px-2 py-1 text-xs font-bold transition-colors ${
                        selected
                          ? "bg-[var(--brand-fill)] text-white [--fill-text:#fff]"
                          : "bg-[var(--wash)] text-[var(--ink)] hover:bg-[var(--brand-tint)]"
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
        className={CONTROL_BASE}
      >
        <option value="">{label}：全部</option>
        {children}
      </select>
    </label>
  );
}

function colorBarStyle(colorValue: string): string {
  const colors = parseCardColors(colorValue).map((c) => COLOR_SWATCH_MAP[c]).filter(Boolean);
  if (colors.length === 0) return "var(--rule)";
  if (colors.length === 1) return colors[0];
  return `linear-gradient(90deg, ${colors.map((c, idx) => `${c} ${Math.round((idx * 100) / colors.length)}% ${Math.round(((idx + 1) * 100) / colors.length)}%`).join(", ")})`;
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
  const life = card.type === "Leader" ? (card.cost > 0 ? card.cost : 5) : null;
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
      const image = imageRef.current;
      if (image && image.currentSrc !== image.src) return;
    }
    const nextSrc = nextCardImageSrc(imageSrc, rawSprite, card.image, "display");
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
      className="group flex h-full w-full flex-col overflow-hidden rounded-xl border border-[var(--rule)] bg-[var(--paper)] text-left shadow-xs transition-all hover:-translate-y-0.5 hover:border-[var(--brand)] hover:shadow-md focus-visible:outline-2 focus-visible:outline-[var(--focus)]"
      aria-label={`查看 ${card.name}（${card.number}）详情`}
    >
      <span aria-hidden="true" className="block h-[3px] w-full shrink-0" style={{ background: colorBarStyle(card.color) }} />
      <span data-catalog-card-art className="relative block aspect-[128/179] w-full shrink-0 overflow-hidden bg-[var(--wash)]">
        {loadImage && (imageUnavailable ? (
          <span className="grid h-full place-items-center px-2 text-center text-xs text-[var(--muted-ink)]">图片暂不可用</span>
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
              className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
            />
          </picture>
        ))}
        {card.playability === "pending" && (
          <span
            data-card-playability="pending"
            className="absolute inset-x-1 bottom-1 rounded bg-amber-500/95 px-1.5 py-0.5 text-center text-[11px] font-black leading-tight text-gray-950"
          >
            效果开发中 · 暂不可对战
          </span>
        )}
        {card.sprites.length > 1 && (
          <span className={`absolute right-1 rounded-md bg-black/75 px-1.5 py-0.5 text-[11px] font-bold text-white backdrop-blur-[2px] ${card.playability === "pending" ? "bottom-7" : "bottom-1"}`}>
            {card.sprites.length} 画
          </span>
        )}
      </span>
      <span className="flex flex-1 flex-col justify-center gap-0.5 px-2.5 py-1.5">
        <span className="flex items-center gap-1">
          <span className="min-w-0 flex-1 truncate text-xs font-bold leading-snug text-[var(--ink)] group-hover:text-[var(--brand)]" title={card.name}>
            {card.name}
          </span>
          {life !== null && (
            <span data-catalog-leader-life className="shrink-0 rounded bg-[var(--wash)] px-1.5 py-0.5 text-[10px] font-bold leading-none text-[var(--ink)]">
              生命 {life}
            </span>
          )}
        </span>
        <span className="flex items-center justify-between gap-1 text-xs leading-tight">
          <span className="font-mono text-[11px] text-[var(--muted-ink)]">{card.number}</span>
          {card.rarity && <span className="font-bold text-[var(--brand)]">{card.rarity}</span>}
        </span>
      </span>
    </button>
  );
}
