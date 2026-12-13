"use client";

import { useState } from "react";
import { Check, X } from "lucide-react";
import {
  ADVANCED_KEYS, RANGE_NAMES, TYPE_NAMES, rangeError,
  type AdvancedFilters, type AdvancedKey, type advancedOptions,
} from "@/lib/advancedCardSearch";
import { TextField } from "./FormControls";

export interface AdvancedFilterProps {
  filters: AdvancedFilters;
  options: ReturnType<typeof advancedOptions>;
  onChange: (next: AdvancedFilters) => void;
  trigger: boolean;
  onTriggerChange: (enabled: boolean) => void;
}

const chip = "inline-flex min-h-11 items-center justify-center gap-1 rounded-md border px-2.5 text-label-sm focus-visible:outline-2 focus-visible:outline-primary sm:min-h-9 ";
const idle = "border-outline-strong bg-surface text-on-surface hover:border-primary";
const active = "border-on-surface bg-on-surface text-surface";

/** 选项按完整特征精确匹配。用同一个搜索框添加必选或排除特征，避免选项冲突。 */
function TraitPicker({ filters, options, onChange }: AdvancedFilterProps) {
  const [query, setQuery] = useState("");
  const selected = filters.特征 ?? [];
  const excluded = filters.排除特征 ?? [];
  const all = filters.特征匹配?.includes("全部") ?? false;
  const needle = query.trim().toLowerCase();
  const available = options.特征.filter(item => item.toLowerCase().includes(needle));

  function choose(item: string, exclude: boolean) {
    const next = { ...filters };
    next.特征 = selected.filter(value => value !== item);
    next.排除特征 = excluded.filter(value => value !== item);
    if (exclude && !excluded.includes(item)) next.排除特征.push(item);
    if (!exclude && !selected.includes(item)) next.特征.push(item);
    if (selected.length && !next.特征.length) delete next.特征匹配;
    onChange(next);
    setQuery("");
  }

  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-label-md">特征</legend>
      <div className="flex flex-wrap items-center gap-1.5">
        {["任一符合", "同时包含"].map((label, index) => (
          <button key={label} type="button" aria-pressed={all === !!index}
            className={chip + (all === !!index ? active : idle)}
            onClick={() => onChange({ ...filters, 特征匹配: index ? ["全部"] : [] })}>
            {all === !!index && <Check size={14} aria-hidden/>}{label}
          </button>
        ))}
        {[...selected, ...excluded].map(value => (
          <button key={value} type="button" className={chip + idle} onClick={() => choose(value, excluded.includes(value))}>
            {excluded.includes(value) ? "排除 " : ""}{value}<X size={13} aria-hidden/>
          </button>
        ))}
      </div>
      <TextField type="search" value={query} onChange={event => setQuery(event.target.value)}
        aria-label="查找特征" placeholder="输入特征后选择包含或排除"/>
      <div className="mt-1 max-h-[159px] overflow-y-auto overscroll-contain sm:max-h-[180px]">
        {!available.length && <p className="py-3 text-on-surface-muted">没有匹配的特征</p>}
        {available.map(item => (
          <div key={item} className="flex items-center gap-2 border-b border-outline py-1">
            <span className="min-w-0 flex-1 break-words">{item === "？" ? "？（未知特征）" : item}</span>
            {(["包含", "排除"] as const).map(label => {
              const exclude = label === "排除";
              const checked = (exclude ? excluded : selected).includes(item);
              return (
                <button key={label} type="button" aria-pressed={checked} aria-label={label + "特征 " + item}
                  className={chip + (checked ? active : idle)} onClick={() => choose(item, exclude)}>
                  {checked && <Check size={14} aria-hidden/>}{label}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </fieldset>
  );
}

export function withoutAdvanced(filters: AdvancedFilters) {
  const next = { ...filters };
  for (const key of ADVANCED_KEYS) delete next[key];
  return next;
}

export default function AdvancedCardFilters(props: AdvancedFilterProps) {
  const { filters, onChange, options, trigger, onTriggerChange } = props;
  function update(key: AdvancedKey, values: string[]) {
    const next = { ...filters };
    if (values.some(Boolean)) next[key] = values;
    else delete next[key];
    onChange(next);
  }

  function choices(key: AdvancedKey, values: string[], single = false) {
    const current = filters[key] ?? [];
    return (
      <div role="group" aria-label={key} className="flex flex-wrap gap-1.5">
        {values.map(value => {
          const selected = current.includes(value);
          return (
            <button type="button" key={value} className={chip + (selected ? active : idle)}
              aria-pressed={selected} onClick={() => update(key, selected
                ? current.filter(other => other !== value) : single ? [value] : [...current, value])}>
              {selected && <Check size={14} aria-hidden/>}{value}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div data-advanced-card-filters className="flex min-w-0 flex-col gap-5 text-body-sm text-on-surface">
      <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        {(["效果包含", "排除效果"] as const).map(key => (
          <label key={key} className="min-w-0 text-label-md">
            {key}
            <TextField type="search" aria-label={key} placeholder={key === "效果包含" ? "例如 登场时 | 抽1张牌" : "例如 废弃区 | 休息"}
              value={filters[key]?.[0] ?? ""} maxLength={150} onChange={event => update(key, [event.target.value])}/>
          </label>
        ))}
        <p className="text-label-sm text-on-surface-muted sm:col-span-2">搜索主效果和生命触发。用 | 分隔多段，包含须全部命中，排除命中任一段即隐藏。</p>
      </div>
      <div className="grid gap-x-6 gap-y-3 sm:grid-cols-3">
        {RANGE_NAMES.map(name => {
          const key = `${name}区间` as const;
          const bounds = filters[key] ?? ["", ""];
          const error = rangeError(bounds);
          return (
            <fieldset key={key} className="min-w-0">
              <legend className="text-label-md">{key}</legend>
              <div className="flex items-center gap-2">
                {["下限", "上限"].map((side, index) => (
                  <TextField key={side} className="min-w-0 tabular-nums" inputMode="numeric" maxLength={6}
                    aria-label={name + side} placeholder={side} value={bounds[index] ?? ""} invalid={!!error}
                    onChange={event => {
                      const next = [...bounds];
                      next[index] = event.target.value.normalize("NFKC").trim();
                      update(key, next);
                    }}/>
                ))}
              </div>
              {error && <span role="alert" className="text-error">{error}</span>}
            </fieldset>
          );
        })}
        <p className="text-label-sm text-on-surface-muted sm:col-span-3">含上下限，留空不限。费用不含领袖，反击只计角色的反击值，填 0 可找无反击角色。</p>
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        <TraitPicker {...props}/>
        <div className="space-y-3">
          <div className="space-y-2">
            <h4 className="text-label-md">关键词 · 任一符合</h4>
            {choices("关键词", options.关键词)}
            <label className="inline-flex min-h-9 items-center gap-2">
              <input type="checkbox" checked={trigger} onChange={event => onTriggerChange(event.target.checked)} className="accent-primary"/>
              仅显示拥有【触发】的卡
            </label>
          </div>
          <div className="space-y-2">
            <h4 className="text-label-md">排除类型</h4>
            {choices("排除类型", Object.values(TYPE_NAMES))}
          </div>
        </div>
        <div className="space-y-2">
          <h4 className="text-label-md">异画版本</h4>
          {choices("异画版本", ["有异画", "仅正画"], true)}
        </div>
        <div className="space-y-2">
          <h4 className="text-label-md">语言 · 按收录正画筛选</h4>
          {choices("语言", options.语言)}
          <p className="text-label-sm text-on-surface-muted">只列已收录的语言，不改变组卡时的卡图显示偏好。</p>
        </div>
      </div>
    </div>
  );
}
