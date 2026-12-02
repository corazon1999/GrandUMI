import { useId, useLayoutEffect, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown } from "lucide-react";
import { getCard } from "@/data/CardLoader";
import { COLOR_STYLES, parseCardColors } from "@/lib/colorMap";
import { matchesCode, nameOf, type LeaderRow } from "@/lib/metaStats";
import { CardLabel } from "./MetaStatsParts";
import styles from "./MetaStats.module.css";

export default function MetaLeaderPicker({ leaders, selected, onSelect }: {
  leaders: LeaderRow[];
  selected?: string;
  onSelect: (code: string) => void;
}) {
  const id = useId();
  const listId = id + "-leaders";
  const [query, setQuery] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<string>();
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
    <div className={styles.leaderPicker}>
      <label htmlFor={id}>选择 Leader</label>
      <div className={styles.pickerField}>
        <input id={id} role="combobox" autoComplete="off" spellCheck={false}
          aria-autocomplete="list" aria-haspopup="listbox" aria-expanded={open}
          aria-controls={open ? listId : undefined} aria-description={currentLabel}
          aria-activedescendant={active ? listId + active.code : undefined}
          value={query ?? ""} placeholder={(!open && currentLabel) || "输入 Leader 名称或卡号"}
          onFocus={() => edit("")} onClick={() => { if (!open) edit(""); }}
          onChange={(event) => edit(event.target.value)} onKeyDown={onKeyDown} onBlur={() => edit(null)}
        />
        <ChevronDown size={16} aria-hidden="true" />
      </div>
      {open && (
        <div className={styles.pickerPopup}>
          <ul id={listId} role="listbox" aria-label="匹配的 Leader">
            {matches.map(({ code }) => (
              <li key={code} id={listId + code} role="option" aria-selected={code === selected}
                data-active={active?.code === code} onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(code)}>
                <CardLabel code={code} />
                <span className={styles.pickerColors}>
                  {parseCardColors(getCard(code)?.color).map((color) => (
                    <span key={color}><i aria-hidden="true" className={COLOR_STYLES[color].bg} />{color}</span>
                  ))}
                </span>
                {code === selected && <Check size={16} aria-hidden="true" />}
              </li>
            ))}
          </ul>
          {!matches.length && <p role="status">当前统计范围内没有匹配的 Leader</p>}
        </div>
      )}
    </div>
  );
}
