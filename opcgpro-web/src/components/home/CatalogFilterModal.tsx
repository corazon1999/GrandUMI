"use client";

import { X } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import Modal from "@/components/ui/Modal";
import AdvancedCardFilters, { type AdvancedFilterProps } from "@/components/ui/AdvancedCardFilters";
import { SelectField, TextField } from "@/components/ui/FormControls";
import { BTN_PRIMARY, BTN_SECONDARY, CHIP_ACTIVE, CHIP_IDLE } from "@/components/ui/SiteChrome";
import { COLOR_DISPLAY_NAMES, COLOR_STYLES } from "@/lib/colorMap";
import { CARD_COSTS, CARD_PROPERTIES, CARD_RARITIES, CARD_SET_GROUPS } from "@/lib/cardSearch";

// 弹窗与图鉴工具栏共享即时筛选状态，高级条件复用组卡器控件。

export type CatalogSortMode = "catalogDesc" | "catalogAsc" | "recommended" | "costAsc" | "powerDesc";

export const CATALOG_SORT_OPTIONS: { value: CatalogSortMode; label: string }[] = [
  { value: "catalogDesc", label: "卡集顺序 · 卡号降序" },
  { value: "catalogAsc", label: "卡集顺序 · 卡号升序" },
  { value: "recommended", label: "构筑常用 · 费用升序" },
  { value: "costAsc", label: "费用从低到高" },
  { value: "powerDesc", label: "战力从高到低" },
];

/** 类型选项与侧栏 TYPE_OPTIONS 同值同序；弹窗内用 chip 呈现，两者都走同一份文案。 */
const TYPE_CHOICES = [
  { value: "Leader", label: "领航" },
  { value: "Character", label: "角色" },
  { value: "Event", label: "事件" },
  { value: "Stage", label: "舞台" },
] as const;

/** 所有卡集代码按参考稿的小号等宽 chip 展示，分组归属放进 title，避免多一层小标题。 */
const SET_CHOICES = CARD_SET_GROUPS.flatMap((group) =>
  group.sets.map((setName) => ({ setName, groupLabel: group.label })),
);
const PROPERTY_CHOICES = CARD_PROPERTIES.filter(Boolean);
const RARITY_CHOICES = CARD_RARITIES.filter(Boolean);

const CHIP_BASE =
  "inline-flex min-h-11 items-center justify-center sm:min-h-9 gap-1.5 rounded-[6px] border px-2.5 py-1 text-label-sm transition-colors duration-state-change " +
  "focus-visible:outline-2 focus-visible:outline-primary";
const CHIP_TOGGLE_OFF = `${CHIP_BASE} border-outline bg-surface text-on-surface hover:bg-surface-subtle`;
const CHIP_TOGGLE_ON = `${CHIP_BASE} border-primary bg-primary text-on-primary`;

/** 单个筛选分组：标签（可带右侧动作）+ 控件，底部分割线对齐参考稿。 */
function FilterGroup({
  label,
  action,
  className = "",
  children,
}: {
  label: string;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={`flex min-w-0 flex-col gap-2.5 border-b border-outline pb-4 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-label-sm text-on-surface-muted">{label}</span>
        {action}
      </div>
      {children}
    </div>
  );
}

export default function CatalogFilterModal({
  advanced,
  open,
  onClose,
  onReset,
  resultCount,
  totalCount,
  setCount,
  query,
  onQueryChange,
  filterColors,
  onToggleColor,
  filterSets,
  onToggleSet,
  onClearSets,
  filterType,
  onTypeChange,
  filterProperty,
  onPropertyChange,
  filterRarity,
  onRarityChange,
  filterCost,
  onCostChange,
  filterShowSub1,
  onShowSub1Change,
  sortMode,
  onSortModeChange,
  activeChips,
}: {
  advanced: AdvancedFilterProps;
  open: boolean;
  onClose: () => void;
  onReset: () => void;
  /** 当前筛选结果数，实时写进「应用筛选（N 张）」。 */
  resultCount: number;
  totalCount: number;
  setCount: number;
  query: string;
  onQueryChange: (value: string) => void;
  filterColors: string[];
  onToggleColor: (color: string) => void;
  filterSets: string[];
  onToggleSet: (setName: string) => void;
  onClearSets: () => void;
  filterType: string;
  onTypeChange: (value: string) => void;
  filterProperty: string;
  onPropertyChange: (value: string) => void;
  filterRarity: string;
  onRarityChange: (value: string) => void;
  filterCost: number | null;
  onCostChange: (value: number | null) => void;
  filterShowSub1: boolean;
  onShowSub1Change: (value: boolean) => void;
  sortMode: CatalogSortMode;
  onSortModeChange: (value: CatalogSortMode) => void;
  /** 已选条件 chip，取调用方同一份计算结果，保证与侧栏 chip 行完全一致。 */
  activeChips: { key: string; label: string; onRemove: () => void }[];
}) {
  const [setSearch, setSetSearch] = useState("");
  const matchingSets = SET_CHOICES.filter(({ setName, groupLabel }) =>
    (setName + " " + groupLabel).toUpperCase().includes(setSearch.trim().toUpperCase()));
  const advancedHeading = useRef<HTMLHeadingElement>(null);
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="w1040"
      eyebrow="CARD DATABASE · FILTERS"
      title="图鉴筛选面板"
      subtitle={`${totalCount} 张卡牌 · ${setCount} 个卡集`}
      footer={
        <>
          <button type="button" onClick={() => { setSetSearch(""); onReset(); }} className={BTN_SECONDARY + " mr-auto"}>
            重置
          </button>
          <button type="button" onClick={onClose} className={BTN_PRIMARY}>
            应用筛选（{resultCount} 张）
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center gap-2.5 border-b border-outline pb-4">
          <span className="text-label-sm text-on-surface-muted">已选条件：</span>
          {activeChips.length === 0 ? (
            <span className="text-label-sm text-on-surface-muted">未添加筛选条件</span>
          ) : (
            activeChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={chip.onRemove}
                className="inline-flex min-h-11 max-w-full items-center sm:min-h-0 gap-1 break-all rounded-[6px] border border-primary px-2.5 py-0.5 text-label-sm text-primary transition-colors hover:bg-primary-tint"
              >
                <span>{chip.label}</span>
                <X size={12} aria-hidden="true" />
              </button>
            ))
          )}
          <button type="button" className={CHIP_TOGGLE_OFF + " ml-auto"} onClick={() => {
            advancedHeading.current?.focus({ preventScroll: true });
            advancedHeading.current?.scrollIntoView({ block: "start" });
          }}>高级搜索 ↓</button>
        </div>

        <div className="grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
          <FilterGroup label="颜色">
            <div className="grid grid-cols-3 gap-1.5 sm:flex sm:flex-wrap" role="group" aria-label="按颜色筛选">
              {COLOR_DISPLAY_NAMES.map((name) => {
                const selected = filterColors.includes(name);
                return (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onToggleColor(name)}
                    className={
                      selected
                        ? `${COLOR_STYLES[name].bg} ${COLOR_STYLES[name].border} ${CHIP_BASE} ${
                          name === "黄" ? "text-on-surface" : "text-on-primary"
                        }`
                        : CHIP_TOGGLE_OFF
                    }
                  >
                    {!selected && (
                      <span
                        aria-hidden="true"
                        className={`size-2.5 shrink-0 rounded-full ${COLOR_STYLES[name].bg}`}
                      />
                    )}
                    <span>{name}</span>
                  </button>
                );
              })}
            </div>
          </FilterGroup>

          <FilterGroup label="类型">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="按类型筛选">
              {TYPE_CHOICES.map((type) => {
                const selected = filterType === type.value;
                return (
                  <button
                    key={type.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onTypeChange(selected ? "" : type.value)}
                    className={selected ? CHIP_TOGGLE_ON : CHIP_TOGGLE_OFF}
                  >
                    {type.label}
                  </button>
                );
              })}
            </div>
          </FilterGroup>

          <FilterGroup
            label="卡集"
            action={
              filterSets.length > 0 ? (
                <button
                  type="button"
                  onClick={onClearSets}
                  className="min-h-11 shrink-0 text-label-sm font-semibold text-primary hover:underline"
                >
                  已选 {filterSets.length} · 清空
                </button>
              ) : undefined
            }
          >
            <input type="search" value={setSearch} onChange={event => setSetSearch(event.target.value)}
              placeholder="搜索卡集，如 OP、ST 或 EB06" aria-label="搜索卡集"
              className="min-h-11 w-full rounded-lg border border-outline bg-surface px-3 text-base text-on-surface" />
            {matchingSets.length === 0 && <p role="status" className="text-sm text-on-surface-muted">没有匹配的卡集</p>}
            <div className="grid max-h-48 grid-cols-4 gap-1.5 overflow-y-auto pr-1 max-sm:[&>button]:min-h-11 max-sm:[&>button]:px-0 max-sm:[&>button]:justify-center sm:flex sm:max-h-28 sm:flex-wrap" role="group" aria-label="按卡集筛选">
              {matchingSets.map(({ setName, groupLabel }) => {
                const selected = filterSets.includes(setName);
                return (
                  <button
                    key={setName}
                    type="button"
                    title={groupLabel}
                    aria-pressed={selected}
                    onClick={() => onToggleSet(setName)}
                    className={selected ? CHIP_ACTIVE : CHIP_IDLE}
                  >
                    {setName}
                  </button>
                );
              })}
            </div>
          </FilterGroup>

          <FilterGroup label="费用">
            <SelectField
              aria-label="费用"
              value={filterCost ?? ""}
              onChange={(event) => onCostChange(event.target.value === "" ? null : Number(event.target.value))}
            >
              <option value="">全部费用 —</option>
              {CARD_COSTS.map((cost) => (
                <option key={cost} value={cost}>{cost} 费</option>
              ))}
            </SelectField>
          </FilterGroup>

          <FilterGroup label="稀有度">
            <SelectField
              aria-label="稀有度"
              value={filterRarity}
              onChange={(event) => onRarityChange(event.target.value)}
            >
              <option value="">全部稀有度 —</option>
              {RARITY_CHOICES.map((rarity) => (
                <option key={rarity} value={rarity}>{rarity}</option>
              ))}
            </SelectField>
          </FilterGroup>

          <FilterGroup label="属性">
            <SelectField
              aria-label="属性"
              value={filterProperty}
              onChange={(event) => onPropertyChange(event.target.value)}
            >
              <option value="">全部属性 —</option>
              {PROPERTY_CHOICES.map((property) => (
                <option key={property} value={property}>{property}</option>
              ))}
            </SelectField>
          </FilterGroup>

          <FilterGroup label="角标">
            <button
              type="button"
              aria-pressed={filterShowSub1}
              onClick={() => onShowSub1Change(!filterShowSub1)}
              className={filterShowSub1 ? CHIP_TOGGLE_ON : CHIP_TOGGLE_OFF}
            >
              {filterShowSub1 ? "✓ 显示角标 1 卡" : "默认隐藏角标 1 卡"}
            </button>
            <span className="text-label-sm text-on-surface-muted">角标 1 通常是旧环境或早期版本卡，默认隐藏。</span>
          </FilterGroup>

          <FilterGroup label="搜索">
            <TextField
              type="search"
              aria-label="图鉴综合搜索"
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder="卡名、卡号、特征或效果"
            />
          </FilterGroup>

          <FilterGroup label="排序">
            <SelectField
              aria-label="排序方式"
              value={sortMode}
              onChange={(event) => onSortModeChange(event.target.value as CatalogSortMode)}
            >
              {CATALOG_SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </SelectField>
          </FilterGroup>
        </div>
        <h3 ref={advancedHeading} tabIndex={-1} className="text-title-md font-bold">高级搜索</h3>
        <AdvancedCardFilters {...advanced}/>
      </div>
    </Modal>
  );
}
