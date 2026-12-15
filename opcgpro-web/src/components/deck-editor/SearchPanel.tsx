"use client";

import { useCardArtVersion } from "@/hooks/useCardArtVersion";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Search, SlidersHorizontal, X } from "lucide-react";
import { PillTabList } from "@/components/ui/PillTabList";
import { thumbSrc } from "@/lib/sprite";
import { COLOR_STYLES, parseCardColors } from "@/lib/colorMap";
import { normalizeAttackAttributes } from "@/lib/attackAttributeEffects";
import type { CardData } from "@/types/card";
import { useDeckStore } from "@/store/deckStore";
import { advancedChips, advancedOptions, isAdvancedKey, rangeValue, TYPE_NAMES, type AdvancedFilters, type RangeName } from "@/lib/advancedCardSearch";
import DeckAdvancedSearch from "./DeckAdvancedSearch";
import styles from "./Builder.module.css";
import work from "./Workbench.module.css";
import { matchesBucket } from "./deckMetrics";

const numericFacet = (name: RangeName) => (card: CardData) => {
  const value = rangeValue(card, name);
  return value === undefined ? [] : [String(value)];
};
const facets = {
  颜色: (c: CardData) => parseCardColors(c.color),
  类型: (c: CardData) => [TYPE_NAMES[c.type]],
  费用: numericFacet("费用"),
  战力: numericFacet("战力"),
  属性: (c: CardData) => normalizeAttackAttributes(c.property),
  稀有度: (c: CardData) => [c.rarity],
  反击: numericFacet("反击"),
  角标: (c: CardData) => [String(c.subscript)],
  关键词: (c: CardData) => c.abilities,
  特征: (c: CardData) => c.keyWords,
  卡集: (c: CardData) => [c.number.split("-")[0]],
};
export type Facet = keyof typeof facets;
export type Filters = Partial<Record<Facet, string[]>> & AdvancedFilters;
export function cleanFilters(value: Filters): Filters {
  return Object.fromEntries(Object.entries(value).filter(([key]) => Object.hasOwn(facets, key) || isAdvancedKey(key)));
}
export function matchesFacets(card: CardData, filters: Filters) {
  // 特征和关键词也从共用入口判断，保留草稿中已有的多选值。
  return (Object.keys(filters) as Facet[]).every(key => {
    const selected = filters[key];
    if (isAdvancedKey(key) || !selected?.length) return true;
    const values = facets[key](card);
    return selected.some(value => matchesBucket(card, key, value) || values.includes(value));
  });
}

export function facetOptions(cards: CardData[]) {
  const basic = Object.fromEntries((Object.keys(facets) as Facet[]).filter(key => !isAdvancedKey(key)).map(key => {
    const values = new Set(cards.flatMap(facets[key]).filter(Boolean));
    return [key, [...values].sort((a, b) => a.localeCompare(b, "zh-CN", { numeric: true }))];
  })) as Record<Facet, string[]>;
  return { ...basic, ...advancedOptions(cards) };
}

interface Props {
  filters: Filters;
  setFilters: (value: Filters) => void;
  options: ReturnType<typeof facetOptions>;
  leaderMode: boolean;
  count: number;
  onLeaderMode: (pick: boolean) => void;
}

export default function SearchPanel({ filters, setFilters, options, leaderMode, count, onLeaderMode }: Props) {
  useCardArtVersion();
  const leader = useDeckStore((s) => s.leader);
  const searchQuery = useDeckStore((s) => s.searchQuery);
  const setSearchQuery = useDeckStore((s) => s.setSearchQuery);
  const filterShowSub1 = useDeckStore((s) => s.filterShowSub1);
  const setFilterShowSub1 = useDeckStore((s) => s.setFilterShowSub1);
  const filterHasTrigger = useDeckStore((s) => s.filterHasTrigger);
  const setFilterHasTrigger = useDeckStore((s) => s.setFilterHasTrigger);
  const [open, setOpen] = useState<Facet | null>(null);
  const [expanded, setExpanded] = useState(() => typeof window === "undefined" ? true : window.innerWidth >= 768);
  const root = useRef<HTMLDivElement>(null);
  const [term, setTerm] = useState("");
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(null);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        root.current?.querySelector<HTMLButtonElement>('[aria-expanded="true"][data-facet]')?.focus();
        setOpen(null);
      }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  const leaderColors = leader ? parseCardColors(leader.color) : [];
  const selected = (key: Facet) => key === "类型" && leaderMode ? ["领袖"] : filters[key] ?? [];
  const extra = advancedChips(filters).filter(chip => chip.key !== "关键词" && (chip.key !== "特征" || filters.特征匹配?.includes("全部")));
  const activeCount = Object.entries(filters).reduce((n, [key, values]) => n + (isAdvancedKey(key) ? 0 : values.length), 0)
    + advancedChips(filters).length + Number(leaderMode) + Number(filterHasTrigger);
  function toggle(key: Facet, value: string) {
    if (key === "类型" && value === "领袖") {
      onLeaderMode(!leaderMode);
      setOpen(null);
      return;
    }
    const values = filters[key] ?? [];
    const next = { ...filters, [key]: values.includes(value) ? values.filter(v => v !== value) : [...values, value] };
    if (key === "特征") {
      next.排除特征 = filters.排除特征?.filter(v => v !== value) ?? [];
      if (!next.特征?.length) delete next.特征匹配;
    }
    setFilters(next);
  }
  function openFacet(key: Facet, button: HTMLButtonElement) {
    const container = root.current;
    if (container && button.parentElement) {
      const offset = button.getBoundingClientRect().left - container.getBoundingClientRect().left;
      button.parentElement.dataset.align = offset > container.clientWidth / 2 ? "end" : "start";
    }
    setOpen(open === key ? null : key);
    setTerm("");
  }
  function clear() {
    setFilters({});
    setFilterHasTrigger(false);
    setSearchQuery("");
    if (leaderMode) onLeaderMode(false);
    setOpen(null);
  }
  return <>
    <div className={styles.poolBar}>
      {leader ? <button className={styles.leaderLink} onClick={() => onLeaderMode(!leaderMode)} aria-pressed={leaderMode} title={leaderMode ? "返回主卡牌池" : "更换领袖"}>
        <img src={thumbSrc(leader.sprite)} alt=""/>
        <span>
          <strong>{leader.name} <ChevronDown size={15} className="inline"/></strong>
          <small className={work.leaderMeta}>
            {leaderColors.map(color => <span key={color}><i className={COLOR_STYLES[color].bg}/>{color}</span>)}
            生命 {leader.cost || 5}　力量 {leader.power || "—"}
          </small>
        </span>
      </button> : <span>选择一位领袖开始构建卡组。</span>}
      <PillTabList bare className={styles.segment} aria-label="构筑赛制">
        <button aria-pressed={!filterShowSub1} onClick={() => setFilterShowSub1(false)}>标准</button>
        <button aria-pressed={filterShowSub1} onClick={() => setFilterShowSub1(true)}>超限</button>
      </PillTabList>
    </div>
    <div ref={root} className={styles.filters} data-deck-search-panel>
      <div className={styles.search}>
        <Search size={15} aria-hidden="true"/>
        <input type="search" aria-label="搜索构筑牌池" placeholder="卡名、卡号、特征或效果…" value={searchQuery} onChange={e => setSearchQuery(e.target.value)}/>
        <button aria-label="展开或收起筛选" aria-expanded={expanded} aria-controls="deck-mobile-filters" onClick={() => { setExpanded(!expanded); setOpen(null); }} className="relative inline-flex min-h-11 min-w-11 items-center justify-center gap-1 text-xs font-semibold">
          <SlidersHorizontal size={15}/>
          {activeCount > 0 && <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] leading-none text-on-primary">{activeCount}</span>}
        </button>
      </div>
      {expanded && <div id="deck-mobile-filters" className={styles.chips}>
        {(Object.keys(facets) as Facet[]).map(key => {
          const values = key === "类型" ? ["领袖", "角色", "事件", "场地"]
            : key === "颜色" && leader && !leaderMode ? leaderColors : key === "费用" ? [...options[key], "10+"] : key === "反击" ? [...options[key], "无反击"] : options[key];
          const chosen = selected(key);
          return <div key={key} className={styles.chipWrap}>
            <button data-facet={key} aria-expanded={open === key} className={styles.chip} data-active={chosen.length > 0}
              onClick={e => openFacet(key, e.currentTarget)}>
              <span title={chosen.join("、")}>{key}{chosen.length > 0 && " · " + chosen.join("/")}</span><ChevronDown size={12}/>
            </button>
            {open === key && <div className={styles.popover} role="group" aria-label={key + "筛选"}>
              {key === "特征" && <label><input type="checkbox" checked={!!filters.特征匹配?.includes("全部")} className="accent-primary"
                onChange={e => setFilters({ ...filters, 特征匹配: e.target.checked ? ["全部"] : [] })}/>同时包含所选特征</label>}
              {values.length > 15 && <input autoFocus placeholder={"查找" + key} value={term} onChange={e => setTerm(e.target.value)} />}
              {values.filter(v => v.toLowerCase().includes(term.toLowerCase())).map(v =>
                <label key={v}><input type="checkbox" checked={chosen.includes(v)} className="accent-primary"
                  onChange={() => {
                    if (key === "类型" && v !== "领袖" && leaderMode) onLeaderMode(false);
                    toggle(key, v);
                  }}/>{v}</label>)}
              {key === "关键词" && <label><input type="checkbox" checked={filterHasTrigger} className="accent-primary" onChange={e => setFilterHasTrigger(e.target.checked)}/>仅显示拥有【触发】的卡</label>}
            </div>}
          </div>;
        })}
        <DeckAdvancedSearch filters={filters} onChange={setFilters} options={options} count={count}
          trigger={filterHasTrigger} onTriggerChange={setFilterHasTrigger}/>
      </div>}
      {!!(extra.length || filterHasTrigger || (!expanded && activeCount)) && <div className={work.activeFilters}>
        {!expanded && (Object.keys(facets) as Facet[]).map(key => selected(key).length > 0 &&
          <span key={key}>{key} · {selected(key).join("/")}</span>)}
        {extra.map(chip => <span key={chip.key}>{chip.label}</span>)}
        {filterHasTrigger && <span>触发</span>}
      </div>}
    </div>
    <div data-pool-heading className={work.poolTitle}>
      <h2>卡牌池</h2><span>{count.toLocaleString("zh-CN")} 张</span>
      {activeCount > Number(leaderMode) || searchQuery || (leaderMode && leader)
        ? <button type="button" className={styles.clear} onClick={clear}><X size={13}/>清除筛选</button>
        : <small>{leaderMode ? "点击卡牌设为领袖" : "点击卡牌加入卡组"}</small>}
    </div>
  </>;
}
