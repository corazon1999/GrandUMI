import { useId, useLayoutEffect, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { getCard } from "@/data/CardLoader";
import { COLOR_STYLES, parseCardColors, type ColorDisplayName } from "@/lib/colorMap";
import { advanceImageFallback } from "@/lib/sprite";
import { EMPTY } from "@/components/ui/SiteChrome";
import { matchesCode, nameOf, type LeaderRow } from "@/lib/metaStats";
import { CardLabel } from "./MetaStatsParts";
import styles from "./MetaStats.module.css";

/**
 * Leader 选择器，对齐 Stitch 参考稿左栏：
 * 1) 底线式搜索框（放大镜 + 卡号提示）；
 * 2) 六色筛选块（红绿蓝紫黑黄）；
 * 3) 双列领航卡网格，选中项主色描边。
 */
export default function MetaLeaderPicker({ leaders, selected, onSelect }: {
  leaders: LeaderRow[];
  selected?: string;
  onSelect: (code: string) => void;
}) {
  const id = useId();
  const listId = id + "-leaders";
  const [query, setQuery] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<string>();
  const [colorFilter, setColorFilter] = useState<ColorDisplayName | null>(null);
  // 颜色筛选只作用于卡网格，不干扰下拉搜索的匹配集。
  const visible = colorFilter ? leaders.filter(({ code }) => parseCardColors(getCard(code)?.color).includes(colorFilter)) : leaders;
  const open = query !== null;
  const keyword = query?.trim() ?? "";
  const matches = open ? leaders.filter(({ code }) => matchesCode(code, keyword)) : [];
  const exact = matches.findIndex(({ code }) => code.toLowerCase() === keyword.toLowerCase());
  if (exact > 0) matches.unshift(...matches.splice(exact, 1));
  const active = matches.find(({ code }) => code === (highlight ?? (keyword ? undefined : selected))) ?? matches[0];
  const currentLabel = selected ? nameOf(selected) + " · " + selected : "";
  useLayoutEffect(() => {
    const list = document.getElementById(listId);
    if (list) list.scrollTop = !keyword && selected ? document.getElementById(listId + selected)?.offsetTop ?? 0 : 0;
  }, [listId, open, keyword, selected]);

  function edit(value: string | null) {
    setHighlight(undefined);
    setQuery(value);
  }

  function choose(code: string) {
    edit(null);
    if (code !== selected) onSelect(code);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      edit(null);
    } else if (event.key === "Enter" && open) {
      event.preventDefault();
      if (active) choose(active.code);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        edit("");
        return;
      }
      const index = matches.findIndex(({ code }) => code === active?.code);
      const next = matches[Math.max(0, Math.min(matches.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)))];
      if (next) {
        setHighlight(next.code);
        document.getElementById(listId + next.code)?.scrollIntoView({ block: "nearest" });
      }
    }
  }

  return (
    <div className="relative flex flex-col gap-4">
      {/* 搜索：参考稿的底线式输入 + 右侧箭头 */}
      <div className="relative border-b border-outline">
        <Search size={18} aria-hidden="true" className="pointer-events-none absolute left-0 top-1/2 -translate-y-1/2 text-on-surface-muted" />
        <label htmlFor={id} className="sr-only">搜索领袖</label>
        <input
          id={id}
          role="combobox"
          autoComplete="off"
          spellCheck={false}
          aria-autocomplete="list"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-description={currentLabel}
          aria-activedescendant={active ? listId + active.code : undefined}
          value={query ?? ""}
          placeholder={(!open && currentLabel) || "搜索领袖名称或卡号"}
          onFocus={() => edit("")}
          onClick={() => { if (!open) edit(""); }}
          onChange={(event) => edit(event.target.value)}
          onKeyDown={onKeyDown}
          onBlur={() => edit(null)}
          className="w-full border-0 bg-transparent py-2 pl-7 pr-8 text-body-sm text-on-surface outline-none placeholder:text-on-surface-muted focus:ring-0"
        />
        <ChevronDown size={16} aria-hidden="true" className="pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 text-on-surface-muted" />
      </div>

      {/* 颜色筛选：参考稿 6 色块 */}
      <div className="grid grid-cols-6 gap-1" role="group" aria-label="按颜色筛选领袖">
        {(["红", "绿", "蓝", "紫", "黑", "黄"] as const satisfies readonly ColorDisplayName[]).map((color) => (
          <button
            key={color}
            type="button"
            aria-pressed={colorFilter === color}
            onClick={() => setColorFilter(colorFilter === color ? null : color)}
            className={
              "min-h-11 pointer-fine:min-h-9 rounded-[4px] border text-label-md transition-colors duration-state-change " +
              (colorFilter === color ? "border-primary ring-1 ring-primary" : "border-outline") + " " +
              (color === "黄" ? COLOR_STYLES[color].bg + " text-on-surface" : COLOR_STYLES[color].bg + " text-on-primary")
            }
          >
            {color}
          </button>
        ))}
      </div>

      {/* 领袖卡网格：参考稿 2 列，选中项主色高亮 */}
      <div className="grid max-h-[420px] grid-cols-2 gap-2.5 overflow-y-auto overscroll-contain pr-0.5">
        {visible.length === 0 && (
          <p className="col-span-2 py-6 text-center text-body-sm text-on-surface-muted">当前统计范围内没有匹配的领袖</p>
        )}
        {visible.map(({ code }) => {
          const card = getCard(code);
          const sprite = card?.sprites?.at(-1) || card?.sprite;
          const isSelected = code === selected;
          return (
            <button
              key={code}
              type="button"
              aria-pressed={isSelected}
              onClick={() => choose(code)}
              className={
                "flex items-center gap-2 rounded-[4px] border p-2.5 text-left transition-colors duration-state-change " +
                (isSelected
                  ? "border-2 border-primary bg-surface-background"
                  : "border-outline bg-surface-background hover:border-outline-strong")
              }
            >
              <span className="relative w-9 shrink-0 overflow-hidden rounded-[3px] border border-outline bg-surface" style={{ aspectRatio: "2 / 3" }}>
                {sprite ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={sprite}
                    alt=""
                    className="size-full object-cover"
                    onError={(e) => advanceImageFallback(e.currentTarget, [sprite, card?.image])}
                  />
                ) : (
                  <span className="grid size-full place-items-center font-mono text-mono-sm text-on-surface-muted">{EMPTY}</span>
                )}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className={"truncate text-label-sm " + (isSelected ? "text-primary" : "text-on-surface")}>{nameOf(code)}</span>
                <span className="font-mono text-mono-sm text-on-surface-muted">{isSelected ? "已选中" : code}</span>
              </span>
            </button>
          );
        })}
      </div>

      {open && (
        <div className={styles.pickerPopup}>
          <ul id={listId} role="listbox" aria-label="匹配的 Leader">
            {matches.map(({ code }) => (
              <li key={code} id={listId + code} role="option" aria-selected={code === selected}
                data-active={active?.code === code} onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(code)}>
                <CardLabel code={code} />
                {code === selected && <Check size={16} aria-hidden="true" className="ml-auto shrink-0 text-primary" />}
              </li>
            ))}
          </ul>
          {!matches.length && <p role="status">当前统计范围内没有匹配的 Leader</p>}
        </div>
      )}
    </div>
  );
}
