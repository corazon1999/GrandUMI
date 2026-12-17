"use client";

import { Check, SlidersHorizontal, X } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCardArtVersion, useContentVersion } from "@/hooks/useCardArtVersion";
import port from "./Campaign.module.css";
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { HomeCatalogFilters } from "./homeLocation";
import type { CardData } from "@/types/card";
import { getAllCachedCards, loadAllCards, type CardCatalogPreview } from "@/data/CardLoader";
import { fetchCardData } from "@/data/fetchCardData";
import { useVirtualList } from "@/hooks/useVirtualList";
import { CARD_BACK_SRC, catalogImageSrcSet, nextCardImageSrc, displaySrc, withContentArtwork } from "@/lib/sprite";
import { parseCardColors } from "@/lib/colorMap";
import { advancedChips, advancedOptions, type AdvancedFilters } from "@/lib/advancedCardSearch";
import { cardSearchSources } from "@/lib/cardSearchSources";
import CardInfoPanel from "@/components/game/CardInfoPanel";
import { SelectField, SearchField } from "@/components/ui/FormControls";
import { BTN_INLINE } from "@/components/ui/SiteChrome";
import CatalogFilterModal, { CATALOG_SORT_OPTIONS, type CatalogSortMode } from "./CatalogFilterModal";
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

type SortMode = CatalogSortMode;

const SORT_OPTIONS = CATALOG_SORT_OPTIONS;

const CARD_WIDTH = 118;
const CARD_HEIGHT = 198;
const CARD_METADATA_HEIGHT = 60;
const DENSITY_OPTIONS = [5, 7, 8] as const;
const CARD_GAP = 14;
/** 目标卡片宽度（px）：按容器宽度反推列数，宽屏兼顾更大卡面与更多列数。 */
const TARGET_TILE = 210;
/** 手动列数的生效下限（px）：容器放不下这个宽度就退回自适应，避免窄窗口把网格压成细条。 */
const MIN_TILE = 96;
const MAX_COLUMNS = 12;
const CARD_IMAGE_TIMEOUT_MS = 15_000;

/*
 * 图鉴筛选控件与站点表单同一形态：底线式（无框体、无圆角、透明底）。
 * 高度保留 44px 触控区，桌面端收到 36px，和筛选栏其余控件对齐。
 */
const CONTROL_BASE =
  "h-11 w-full cursor-pointer appearance-none rounded-none border-0 border-b border-[var(--rule)] bg-transparent pl-0 pr-6 text-body-md font-normal text-[var(--ink)] outline-none transition-colors hover:border-[var(--muted-ink)] focus:border-[var(--brand)] focus:ring-0 focus-visible:outline-2 focus-visible:outline-[var(--focus)] @[1024px]:h-9";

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

interface PersistedCatalogFilters {
  advanced: AdvancedFilters;
  filterHasTrigger: boolean;
  query: string;
  manualColumns: number | null;
  sortMode: SortMode;
  filterSets: string[];
  filterColors: string[];
  filterType: string;
  filterProperty: string;
  filterRarity: string;
  filterCost: number | null;
  filterShowSub1: boolean;
}

// 同一会话内切出图鉴（例如去构筑页）再切回时保留上次筛选与列数，避免重复勾选条件。
let persistedCatalogFilters: PersistedCatalogFilters | null = null;

const DonCollection = dynamic(() => import("../collection/DonCollection"), {
  ssr: false,
  loading: () => <p role="status" className="p-4">正在读取本机套装…</p>,
});

export default function CardCatalogPanel(props: { initialQuery?: string; initialFilters?: HomeCatalogFilters }) {
  const params = useSearchParams();
  if (params.get("don") === "1") return <DonCollection />;
  return <CardCatalog {...props} />;
}

function CardCatalog({ initialQuery = "", initialFilters }: { initialQuery?: string; initialFilters?: HomeCatalogFilters }) {
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [cards, setCards] = useState<CardData[]>([]);
  const contentVersion = useContentVersion();
  const artVersion = useCardArtVersion();
  const [preview, setPreview] = useState<CardCatalogPreview>();
  const [selectedCard, setSelectedCard] = useState<CardData | null>(null);

  const hasExplicitInitial = Boolean(
    initialQuery ||
      initialFilters?.query ||
      initialFilters?.sets?.length ||
      initialFilters?.color ||
      initialFilters?.leaders ||
      initialFilters?.card,
  );
  const restored = hasExplicitInitial ? null : persistedCatalogFilters;

  const [query, setQuery] = useState(initialFilters?.query ?? (initialQuery || restored?.query || ""));
  // 输入框保持即时反馈，全量筛选排序走低优先级渲染，避免连打时主线程被 3000+ 张卡的过滤排序打断。
  const deferredQuery = useDeferredValue(query);
  // null 表示跟随容器宽度自适应；默认钉在 8 列。
  const [manualColumns, setManualColumns] = useState<number | null>(restored ? restored.manualColumns : 8);
  const [sortMode, setSortMode] = useState<SortMode>(restored?.sortMode ?? "catalogDesc");
  const [filterSets, setFilterSets] = useState<string[]>(initialFilters?.sets ?? restored?.filterSets ?? []);
  const [filterColors, setFilterColors] = useState<string[]>(initialFilters?.color ? [initialFilters.color] : (restored?.filterColors ?? []));
  const [filterType, setFilterType] = useState(initialFilters?.leaders ? "Leader" : (restored?.filterType ?? ""));
  const [filterProperty, setFilterProperty] = useState(restored?.filterProperty ?? "");
  const [filterRarity, setFilterRarity] = useState(restored?.filterRarity ?? "");
  const [filterCost, setFilterCost] = useState<number | null>(restored?.filterCost ?? null);
  const [filterShowSub1, setFilterShowSub1] = useState(restored?.filterShowSub1 ?? false);
  const [filterModalOpen, setFilterModalOpen] = useState(false);
  const [advanced, setAdvanced] = useState<AdvancedFilters>(restored?.advanced ?? {});
  const [filterHasTrigger, setFilterHasTrigger] = useState(restored?.filterHasTrigger ?? false);
  const deferredAdvanced = useDeferredValue(advanced);
  const choices = useMemo(() => advancedOptions(cards), [cards]);
  const selectedAdvanced = advancedChips(advanced);

  useEffect(() => {
    persistedCatalogFilters = {
      advanced,
      filterHasTrigger,
      query,
      manualColumns,
      sortMode,
      filterSets,
      filterColors,
      filterType,
      filterProperty,
      filterRarity,
      filterCost,
      filterShowSub1,
    };
  }, [query, manualColumns, sortMode, filterSets, filterColors, filterType, filterProperty, filterRarity, filterCost, filterShowSub1, advanced, filterHasTrigger]);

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
        searchQuery: deferredQuery,
        advanced: deferredAdvanced,
        filterHasTrigger,
        filterColors,
        filterType,
        filterProperty,
        filterRarity,
        filterCost,
        filterSets,
        filterShowSub1,
      },
      {
        ...cardSearchSources,
        includeLeadersWhenAllTypes: true,
        sortComparator: getSortComparator(sortMode),
      },
    );
  }, [
    cards,
    deferredQuery,
    deferredAdvanced,
    filterHasTrigger,
    artVersion,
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
      selectedAdvanced.length ||
      filterHasTrigger ||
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
    setAdvanced({});
    setFilterHasTrigger(false);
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

  // 稀有度选到 L 时同步切到领航，侧栏两处与弹窗共用同一份联动。
  const handleRarityChange = (rarity: string) => {
    setFilterRarity(rarity);
    if (rarity === "L") setFilterType("Leader");
  };

  const activeChips: { key: string; label: string; onRemove: () => void }[] = [];
  if (query.trim()) activeChips.push({ key: "q", label: `搜索：${query.trim()}`, onRemove: () => setQuery("") });
  if (filterHasTrigger) activeChips.push({ key: "trigger", label: "拥有触发", onRemove: () => setFilterHasTrigger(false) });
  for (const { key, label } of selectedAdvanced) {
    activeChips.push({ key, label, onRemove: () => setAdvanced(current => {
      const next = { ...current };
      delete next[key];
      if (key === "特征") delete next.特征匹配;
      return next;
    }) });
  }
  for (const color of filterColors) activeChips.push({ key: `c-${color}`, label: `颜色：${color}`, onRemove: () => toggleFilterColor(color) });
  for (const setName of filterSets) activeChips.push({ key: `s-${setName}`, label: `弹数：${setName}`, onRemove: () => toggleFilterSet(setName) });
  if (filterType) activeChips.push({ key: "type", label: `类型：${TYPE_LABEL_MAP[filterType] ?? filterType}`, onRemove: () => setFilterType("") });
  if (filterProperty) activeChips.push({ key: "prop", label: `属性：${filterProperty}`, onRemove: () => setFilterProperty("") });
  if (filterRarity) activeChips.push({ key: "rarity", label: `稀有度：${filterRarity}`, onRemove: () => setFilterRarity("") });
  if (filterCost !== null) activeChips.push({ key: "cost", label: `费用：${filterCost}`, onRemove: () => setFilterCost(null) });
  if (filterShowSub1) activeChips.push({ key: "sub1", label: "含角标 1 卡", onRemove: () => setFilterShowSub1(false) });

  const secondaryFilterCount =
    selectedAdvanced.length + Number(filterHasTrigger) +
    Number(Boolean(filterType)) +
    Number(Boolean(filterProperty)) +
    Number(Boolean(filterRarity)) +
    Number(filterCost !== null) +
    Number(filterShowSub1);

  /*
   * 移动端抽屉的角标只数「在 390 宽下看不见的已选条件」：颜色有常驻 chip，
   * 弹数/排序/次级条件都收进了抽屉，所以要一起计入，否则开了筛选却显示 0 项。
   */
  const drawerFilterCount =
    filterSets.length + secondaryFilterCount + Number(sortMode !== "catalogDesc");

  // 弹窗头部与 footer 用同一份统计：总数取预览包或已加载卡表，结果数取当前列表。
  const catalogTotalCount = showPreview ? showPreview.totalCount : cards.length;
  const catalogResultCount = showPreview ? showPreview.visibleCount : filteredCards.length;
  const catalogSetCount = CARD_SET_GROUPS.reduce((count, group) => count + group.sets.length, 0);

  const filterButton = (
    <button
      type="button"
      onClick={() => setFilterModalOpen(true)}
      aria-haspopup="dialog"
      className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-[8px] border border-outline bg-primary-tint px-3 text-label-md text-primary transition-colors @[600px]:border-white/25 @[600px]:bg-black/35 @[600px]:text-white @[600px]:hover:bg-black/50 @[1024px]:min-h-9 @[1024px]:py-2"
    >
      <SlidersHorizontal size={15} aria-hidden="true" />
      <span>筛选</span>
      {drawerFilterCount > 0 && (
        <span className="rounded-full bg-white px-1.5 text-[11px] leading-4 text-[#241b32]">{drawerFilterCount}</span>
      )}
    </button>
  );

  const filters = (
    <header className={port.catalogHeader + " relative z-20 mb-2 shrink-0 shadow-xs"}>
      <div className={port.catalogTitle + " flex flex-wrap items-center justify-between gap-2"}>
        <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <h1 className="text-base font-bold tracking-tight text-white @[1024px]:text-lg">卡牌图鉴</h1>
          {(loadState === "done" || showPreview) && (
            <p className="line-clamp-1 text-label-sm font-medium text-[#e9dff5] @[1024px]:text-xs">
              <span className="hidden @[600px]:inline">共 {showPreview ? showPreview.totalCount : cards.length} 张 · 当前显示 </span>{showPreview ? showPreview.visibleCount : filteredCards.length} 张
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 @[1024px]:gap-2">
          <Link href="/card-translator" prefetch={false}
            className="inline-flex min-h-11 items-center rounded-[8px] bg-white px-3 text-label-md font-bold text-[#241b32] hover:bg-white/90 @[1024px]:min-h-9">
            卡图翻译
          </Link>
          <button type="button" className="min-h-11 rounded-[8px] bg-white px-3 text-label-md font-bold text-[#241b32] hover:bg-white/90 @[1024px]:min-h-9"
            onClick={() => {
              const url = new URL(location.href);
              url.searchParams.set("don", "1");
              history.pushState(null, "", url);
            }}>DON!! 收藏</button>
          <div className="hidden @[600px]:contents">{filterButton}</div>
          <div role="group" aria-label="每行卡牌数量" className="hidden items-center gap-0.5 rounded-[8px] bg-black/25 p-0.5 @[1024px]:inline-flex">
            {DENSITY_OPTIONS.map((columns) => (
              <button
                key={columns}
                type="button"
                aria-pressed={manualColumns === columns}
                onClick={() => setManualColumns((current) => (current === columns ? null : columns))}
                className={`rounded-[6px] px-2.5 py-1.5 text-label-md transition-colors ${
                  manualColumns === columns ? "bg-white text-[#241b32]" : "text-white/85 hover:bg-white/15 hover:text-white"
                }`}
              >
                {columns}列
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className={port.catalogFields + " space-y-1.5"}>
        {/* 搜索 + 颜色快捷筛 + 弹数 + 排序（全端复用同一套主控件） */}
        <div className="flex flex-col gap-2 @[1024px]:flex-row @[1024px]:items-center">
          <div className="flex min-w-0 items-center gap-2 @[1024px]:flex-1">
            <div className="relative min-w-0 flex-1">
              <SearchField
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="卡名、卡号或效果"
                aria-label="搜索卡名、卡号或关键词"
                className="pr-11 @[1024px]:h-9"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="清空搜索"
                  className="absolute right-0 top-0 grid h-11 w-11 place-items-center rounded-md text-[var(--muted-ink)] hover:bg-[var(--rule)]/40 hover:text-[var(--ink)] @[1024px]:h-9 @[1024px]:w-9"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="@[600px]:hidden">{filterButton}</div>
          </div>

          <div role="group" aria-label="按颜色筛选" className="grid grid-cols-6 items-center gap-1 pb-1 @[768px]:flex @[768px]:flex-wrap @[768px]:overflow-visible @[768px]:px-0 @[768px]:pb-0">
            {COLOR_OPTIONS.map((color) => {
              const selected = filterColors.includes(color.name);
              return (
                <button
                  key={color.name}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => toggleFilterColor(color.name)}
                  className={
                    "inline-flex min-h-11 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-[6px] border py-1 text-sm @[768px]:px-2.5 " +
                    "transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary @[768px]:min-h-0 " +
                    (selected ? "border-primary bg-primary-tint text-primary" : "border-outline bg-surface text-on-surface hover:bg-surface-subtle")
                  }
                >
                  <span
                    aria-hidden="true"
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: color.swatch }}
                  />
                  <span>{color.name}</span>
                  {selected && <Check size={12} strokeWidth={3} aria-hidden />}
                </button>
              );
            })}
          </div>

          {/* 弹数与排序在移动端收进「筛选」抽屉（同一份状态），桌面缺位时抽屉里也能改。 */}
          <div className="relative hidden grid-cols-2 gap-2 @[1024px]:flex @[1024px]:items-center">
            <div className="@[1024px]:w-36">
              <CardSetFilter
                selectedSets={filterSets}
                onToggle={toggleFilterSet}
                onClear={() => setFilterSets([])}
              />
            </div>
            <div className="@[1024px]:w-52">
              <label>
                <span className="sr-only">排序方式</span>
                <SelectField
                  aria-label="排序方式"
                  value={sortMode}
                  onChange={(event) => setSortMode(event.target.value as SortMode)}
                  className={CONTROL_BASE}
                >
                  {SORT_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </SelectField>
              </label>
            </div>
          </div>
        </div>

        {/* 次级条件：桌面端平铺一行。移动端由标题栏的「筛选」抽屉统一承载，
            这里不再另放一份可折叠副本，避免同一份状态出现两个入口。 */}
        <div className="hidden flex-wrap items-center gap-2 @[1024px]:flex">
          <div className="w-44">
            <FilterSelect label="类型" value={filterType} onChange={setFilterType}>
              {TYPE_OPTIONS.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
            </FilterSelect>
          </div>
          <div className="w-44">
            <FilterSelect label="属性" value={filterProperty} onChange={setFilterProperty}>
              {CARD_PROPERTIES.filter(Boolean).map((property) => <option key={property} value={property}>{property}</option>)}
            </FilterSelect>
          </div>
          <div className="w-44">
            <FilterSelect
              label="稀有度"
              value={filterRarity}
              onChange={handleRarityChange}
            >
              {CARD_RARITIES.filter(Boolean).map((rarity) => <option key={rarity} value={rarity}>{rarity}</option>)}
            </FilterSelect>
          </div>
          <div className="w-44">
            <FilterSelect
              label="费用"
              value={filterCost ?? ""}
              onChange={(value) => setFilterCost(value === "" ? null : Number(value))}
            >
              {CARD_COSTS.map((cost) => <option key={cost} value={cost}>{cost}</option>)}
            </FilterSelect>
          </div>
          <button
            type="button"
            aria-pressed={filterShowSub1}
            onClick={() => setFilterShowSub1((current) => !current)}
            className={BTN_INLINE + " border px-3 " + (filterShowSub1
              ? "border-[var(--brand)] bg-[var(--brand-tint)] text-[var(--brand)]"
              : "border-[var(--rule)] bg-[var(--paper)] text-[var(--muted-ink)] hover:text-[var(--ink)]")}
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
                className="inline-flex max-w-full items-center gap-1 break-all rounded-md border border-[var(--brand)]/35 bg-[var(--brand-tint)] px-2 py-1 text-xs font-medium text-[var(--brand)] transition-colors hover:border-[var(--brand)]"
              >
                <span>{chip.label}</span>
                <X size={12} aria-hidden="true" />
              </button>
            ))}
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex min-h-11 items-center px-2 text-xs font-semibold text-[var(--muted-ink)] underline-offset-2 hover:text-[var(--brand)] hover:underline"
            >
              全部重置
            </button>
          </div>
        )}
      </div>
    </header>
  );

  return (
    <section data-paper-ui data-card-catalog className={port.sitePanel + " stitch-workbench flex h-full w-full min-w-0 flex-col px-3 pt-2.5 @[640px]:px-5 @[1024px]:px-6 @[1024px]:pt-3"}>
      {filters}
      <CatalogGrid
        cards={visibleCards}
        desktopColumns={manualColumns}
        loading={loadState === "loading"}
        onRetry={loadState === "error" ? loadCards : undefined}
        onSelect={setSelectedCard}
        onReset={resetFilters}
        resetSignal={[
          deferredQuery,
          JSON.stringify(deferredAdvanced),
          String(filterHasTrigger),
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

      <CatalogFilterModal
        advanced={{ filters: advanced, options: choices, onChange: setAdvanced, trigger: filterHasTrigger, onTriggerChange: setFilterHasTrigger }}
        open={filterModalOpen}
        onClose={() => setFilterModalOpen(false)}
        onReset={resetFilters}
        resultCount={catalogResultCount}
        totalCount={catalogTotalCount}
        setCount={catalogSetCount}
        query={query}
        onQueryChange={setQuery}
        filterColors={filterColors}
        onToggleColor={toggleFilterColor}
        filterSets={filterSets}
        onToggleSet={toggleFilterSet}
        onClearSets={() => setFilterSets([])}
        filterType={filterType}
        onTypeChange={setFilterType}
        filterProperty={filterProperty}
        onPropertyChange={setFilterProperty}
        filterRarity={filterRarity}
        onRarityChange={handleRarityChange}
        filterCost={filterCost}
        onCostChange={setFilterCost}
        filterShowSub1={filterShowSub1}
        onShowSub1Change={setFilterShowSub1}
        sortMode={sortMode}
        onSortModeChange={setSortMode}
        activeChips={activeChips}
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
  desktopColumns: number | null;
  loading: boolean;
  onRetry?: () => void;
  onSelect: (card: CardData) => void;
  onReset: () => void;
  resetSignal: string;
}) {
  // 字号断点只在窗口尺寸变化时改变，读一次就够；放进 render 会让每次滚动都重新解析根元素计算样式。
  const [fontScale, setFontScale] = useState(1);
  useEffect(() => {
    const readFontScale = () => setFontScale(
      Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--app-font-scale")) || 1,
    );
    readFontScale();
    window.addEventListener("resize", readFontScale);
    return () => window.removeEventListener("resize", readFontScale);
  }, []);

  const getGridMetrics = useCallback((width: number) => {
    // 宽屏按目标卡宽自适应列数；手选密度只在容器放得下最小卡宽时生效，避免窄窗口把 8 列压成细条。
    const fitted = Math.max(3, Math.min(MAX_COLUMNS, Math.round((width + CARD_GAP) / (TARGET_TILE + CARD_GAP))));
    const columns = width >= 700
      ? (desktopColumns !== null && width >= desktopColumns * MIN_TILE ? desktopColumns : fitted)
      : width >= 560 ? 4 : width >= 450 ? 3 : 2;
    const itemWidth = Math.max(1, (width - (columns - 1) * CARD_GAP) / columns);
    return { columns, itemWidth, itemHeight: Math.ceil(itemWidth * 179 / 128) + Math.ceil(CARD_METADATA_HEIGHT * fontScale) };
  }, [desktopColumns, fontScale]);
  const { containerRef, totalHeight, visibleItems, columns, itemWidth, itemHeight, measured, isFastScrolling } = useVirtualList({
    itemCount: cards.length,
    itemHeight: CARD_HEIGHT,
    rowWidth: CARD_WIDTH,
    columns: 1,
    gap: CARD_GAP,
    overscan: 2,
    getGridMetrics,
  });

  useEffect(() => {
    containerRef.current?.scrollTo({ top: 0 });
  }, [resetSignal, desktopColumns, containerRef]);

  return (
    <div ref={containerRef} data-catalog-columns={columns} className="mb-3 min-h-0 flex-1 overscroll-contain overflow-y-auto overflow-x-hidden px-2 pb-2 [overflow-anchor:none]">
      {onRetry && (
        <div role="status" className="mb-3 flex items-center gap-3 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-[#a0283d]">
          <span>卡牌数据加载失败</span>
          <button type="button" onClick={onRetry} className="rounded-md bg-[var(--brand-fill)] px-3 py-1.5 text-xs font-bold text-white [--fill-text:#fff] hover:opacity-90">重新加载</button>
        </div>
      )}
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
          {visibleItems.map(({ index, row, col, isOverscan }) => {
            const card = cards[index];
            if (!card) return null;

            return (
              <div
                key={card.number}
                className="absolute left-0 top-0"
                style={{
                  transform: `translate3d(${col * (itemWidth + CARD_GAP)}px, ${row * (itemHeight + CARD_GAP)}px, 0)`,
                  width: itemWidth,
                  height: itemHeight,
                  contain: "layout style paint",
                }}
              >
                <CatalogCard
                  card={card}
                  imageWidth={Math.max(1, Math.round(itemWidth - 2))}
                  loadImage={measured && !isFastScrolling}
                  prioritize={row === 0 && col < 4}
                  lowPriority={isOverscan}
                  onSelect={onSelect}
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
    <details ref={detailsRef} className="group relative max-[1023px]:static">
      <summary className={CONTROL_BASE + " flex cursor-pointer list-none items-center justify-between [&::-webkit-details-marker]:hidden"}>
        <span className="truncate">{selectedSets.length === 0 ? "弹数：全部" : `弹数：已选 ${selectedSets.length}`}</span>
        <span className="ml-1 shrink-0 text-[var(--muted-ink)] transition-transform group-open:rotate-180">▾</span>
      </summary>
      <div className="absolute left-0 top-full z-40 mt-1 w-[min(18rem,100%)] rounded-xl border border-[var(--rule)] bg-[var(--paper)] p-3 shadow-2xl @[1024px]:w-72">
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
                      className={`inline-flex min-h-11 items-center whitespace-nowrap rounded-md px-2.5 text-xs font-bold transition-colors ${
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
      <SelectField
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={CONTROL_BASE}
      >
        <option value="">{label}：全部</option>
        {children}
      </SelectField>
    </label>
  );
}

function colorBarStyle(colorValue: string): string {
  const colors = parseCardColors(colorValue).map((c) => COLOR_SWATCH_MAP[c]).filter(Boolean);
  if (colors.length === 0) return "var(--rule)";
  if (colors.length === 1) return colors[0];
  return `linear-gradient(90deg, ${colors.map((c, idx) => `${c} ${Math.round((idx * 100) / colors.length)}% ${Math.round(((idx + 1) * 100) / colors.length)}%`).join(", ")})`;
}

/** 卡片按 card 引用与网格尺寸记忆：滚动只改位置时跳过整批卡片的 render。 */
const CatalogCard = memo(function CatalogCard({ card: baseCard, imageWidth, loadImage, prioritize, lowPriority, onSelect }: {
  card: CardData;
  imageWidth: number;
  loadImage: boolean;
  prioritize: boolean;
  lowPriority?: boolean;
  onSelect: (card: CardData) => void;
}) {
  const artVersion = useCardArtVersion();
  const card = withContentArtwork(baseCard);
  const life = card.type === "Leader" ? (card.cost > 0 ? card.cost : 5) : null;
  const rawSprite = card.sprites[card.sprites.length - 1] ?? card.sprite ?? card.image ?? CARD_BACK_SRC;
  // 一旦挂载过图片就不因再次高速滚动而卸载，防止已显示的卡片闪烁。
  const [imageActivated, setImageActivated] = useState(loadImage);
  if (!imageActivated && loadImage) setImageActivated(true);
  const [imageSrc, setImageSrc] = useState(displaySrc(rawSprite));
  const [imageUnavailable, setImageUnavailable] = useState(false);
  const [catalogSourceFailed, setCatalogSourceFailed] = useState(false);
  const [useDirect, setUseDirect] = useState(false);
  const catalogSources = catalogSourceFailed ? undefined : catalogImageSrcSet(rawSprite, { direct: useDirect });
  const imageRef = useRef<HTMLImageElement>(null);
  const loadTimeoutRef = useRef<number | null>(null);
  useSlowImageFallback(imageRef, imageSrc, (directSource) => {
    // 慢图切直连域时保留 AVIF 分档，避免把 15KB AVIF 退化成 960px WebP 大图。
    setUseDirect(true);
    setImageSrc(directSource);
  }, imageActivated && !imageUnavailable);

  const clearLoadTimeout = useCallback(() => {
    if (loadTimeoutRef.current !== null) window.clearTimeout(loadTimeoutRef.current);
    loadTimeoutRef.current = null;
  }, []);

  useEffect(() => {
    setImageSrc(displaySrc(rawSprite));
    setImageUnavailable(false);
    setCatalogSourceFailed(false);
    setUseDirect(false);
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
    if (!imageActivated || imageUnavailable || (imageRef.current?.complete && imageRef.current.naturalWidth > 0)) return;
    loadTimeoutRef.current = window.setTimeout(handleImageFailure, CARD_IMAGE_TIMEOUT_MS);
    return clearLoadTimeout;
  }, [clearLoadTimeout, handleImageFailure, imageActivated, imageSrc, imageUnavailable]);

  const handleClick = useCallback(() => onSelect(card), [onSelect, card]);

  return (
    <button
      type="button"
      onClick={handleClick}
      className="group flex h-full w-full flex-col overflow-hidden rounded-xl border border-[var(--rule)] bg-[var(--paper)] text-left shadow-xs transition-[transform,border-color,box-shadow] hover:-translate-y-0.5 hover:border-[var(--brand)] hover:shadow-md focus-visible:outline-2 focus-visible:outline-[var(--focus)]"
      aria-label={`查看 ${card.name}（${card.number}）详情`}
    >
      <span aria-hidden="true" className="block h-[3px] w-full shrink-0" style={{ background: colorBarStyle(card.color) }} />
      <span data-catalog-card-art className="relative block aspect-[128/179] w-full shrink-0 overflow-hidden bg-[var(--wash)]">
        {imageActivated && (imageUnavailable ? (
          <span className="grid h-full place-items-center px-2 text-center text-xs text-[var(--muted-ink)]">图片暂不可用</span>
        ) : (
          <picture className="block h-full w-full">
            {catalogSources && <source type="image/avif" srcSet={catalogSources} sizes={`${imageWidth}px`} />}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              ref={imageRef}
              src={imageSrc}
              alt={card.name}
              fetchPriority={prioritize ? "high" : lowPriority ? "low" : undefined}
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
            className="absolute inset-x-1 bottom-1 rounded bg-amber-500/95 px-1.5 py-0.5 text-center text-[0.6875rem] font-black leading-tight text-gray-950"
          >
            效果开发中 · 暂不可对战
          </span>
        )}
        {card.sprites.length > 1 && (
          <span className={`absolute right-1 rounded-md bg-black/85 px-1.5 py-0.5 text-[0.6875rem] font-bold text-white ${card.playability === "pending" ? "bottom-7" : "bottom-1"}`}>
            {card.sprites.length} 画
          </span>
        )}
      </span>
      <span className="flex flex-1 flex-col justify-center gap-0.5 px-2.5 py-2">
        <span className="flex items-center gap-1">
          <span className="min-w-0 flex-1 truncate text-sm font-bold leading-snug text-[var(--ink)] group-hover:text-[var(--brand)]" title={card.name}>
            {card.name}
          </span>
          {life !== null && (
            <span data-catalog-leader-life className="shrink-0 rounded bg-[var(--wash)] px-1.5 py-0.5 text-[0.6875rem] font-bold leading-none text-[var(--ink)]">
              生命 {life}
            </span>
          )}
        </span>
        <span className="flex items-center justify-between gap-1 text-xs leading-tight">
          <span className="font-mono text-xs text-[var(--muted-ink)]">{card.number}</span>
          {card.rarity && <span className="font-bold text-[var(--brand)]">{card.rarity}</span>}
        </span>
      </span>
    </button>
  );
});
