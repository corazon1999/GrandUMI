"use client";

import { useMemo, useState } from "react";
import { getCard } from "@/data/CardLoader";
import descriptions from "@/data/cardEffects.zh-CN.json";
import { useGameStore } from "@/store/gameStore";
import {
  appendFeedbackContext, captureFeedbackCards, effectQuotes, feedbackContextText,
  possibleProtections, type FeedbackCard,
} from "@/lib/feedbackCards";

const texts: Readonly<Record<string, string | undefined>> = descriptions;
const inputClass = "min-h-10 w-full min-w-0 rounded border border-slate-600 bg-slate-900 px-2 text-xs text-white focus-visible:outline-2 focus-visible:outline-sky-300";

function quotesFor(number: string) {
  return effectQuotes(getCard(number), texts[number]);
}

function cardLabel(card: FeedbackCard) {
  return `${card.position} · ${card.number} ${getCard(card.number)?.name ?? ""}`;
}

interface Props {
  draft: string;
  disabled: boolean;
  replayId?: string | null;
  onInsert: (draft: string) => void;
}

export default function FeedbackCardPicker({ draft, disabled, replayId, onInsert }: Props) {
  // 回放可能继续播放，选卡期间固定这一次的公开位置和快照编号。
  const [snapshot] = useState(() => captureFeedbackCards(useGameStore.getState()));
  const [expanded, setExpanded] = useState(false);
  const [turn, setTurn] = useState<number | null>(snapshot.turn);
  const [choice, setChoice] = useState("");
  const [manual, setManual] = useState("");
  const [effect, setEffect] = useState("");
  const [source, setSource] = useState("");
  const cards = useMemo(() => [
    ...snapshot.field,
    ...snapshot.trash,
    ...snapshot.history.filter((item) => item.turn === turn),
  ], [snapshot, turn]);
  const selected = choice === "manual"
    ? (getCard(manual) ? { number: manual, position: "指定卡牌" } : undefined)
    : choice ? cards[Number(choice)] : undefined;
  const quotes = selected ? quotesFor(selected.number) : [];
  const hints = selected && snapshot.field.includes(selected) && turn === snapshot.turn
    ? possibleProtections(snapshot.field, selected, quotesFor) : [];
  const context = feedbackContextText(snapshot, turn, selected,
    effect ? quotes[Number(effect)] : undefined, source ? hints[Number(source)] : undefined);
  const combined = appendFeedbackContext(draft, context);
  const invalidNumber = choice === "manual" && !selected;

  function chooseCard(value: string) {
    setChoice(value);
    setEffect("");
    setSource("");
  }

  return (
    <fieldset disabled={disabled} className="mb-3 min-w-0 rounded-md border border-sky-400/25 bg-sky-950/30 px-2.5 text-xs">
      <button
        type="button"
        className="flex min-h-10 w-full items-center justify-between text-left font-bold text-sky-200 focus-visible:outline-2 focus-visible:outline-sky-300"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        回合、卡牌与效果原句（可选）
        <span aria-hidden="true">{expanded ? "收起" : "展开"}</span>
      </button>
      {expanded && (
        <div className="grid min-w-0 gap-2 pb-2.5">
          <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-2">
            <select
              className={inputClass}
              aria-label="问题回合"
              value={turn ?? ""}
              onChange={(event) => {
                setTurn(event.target.value === "" ? null : Number(event.target.value));
                chooseCard("");
              }}
            >
              <option value="">不选回合</option>
              {Array.from({ length: snapshot.turn + 1 }, (_, i) => snapshot.turn - i).map((value) => (
                <option key={value} value={value}>{value ? `第 ${value} 回合` : "开局"}</option>
              ))}
            </select>
            <select className={inputClass} aria-label="问题卡牌" value={choice} onChange={(event) => chooseCard(event.target.value)}>
              <option value="">选择公开卡牌</option>
              <option value="manual">手动输入卡号</option>
              {cards.map((card, index) => <option key={index} value={index}>{cardLabel(card)}</option>)}
            </select>
          </div>
          {choice === "manual" && (
            <input
              className={inputClass}
              aria-label="输入卡牌编号"
              value={manual}
              maxLength={12}
              placeholder="请输入完整卡号，如 OP01-006"
              onChange={(event) => { setManual(event.target.value.trim().toUpperCase()); setEffect(""); }}
            />
          )}
          {invalidNumber && manual && <p className="text-amber-200">本局卡牌资料中未找到该编号。</p>}
          {selected && (
            <>
              {choice === "manual" && <p className="font-bold text-slate-200">{cardLabel(selected)}</p>}
              {quotes.length ? (
                <select className={inputClass} aria-label="具体效果原句" value={effect} onChange={(event) => setEffect(event.target.value)}>
                  <option value="">不引用效果</option>
                  {quotes.map((item, index) => <option key={index} value={index}>{item.kind} {index + 1} · {item.text}</option>)}
                </select>
              ) : <p className="text-slate-300">没有可引用的效果原句，可直接描述现象。</p>}
              {effect && <p data-no-i18n className="leading-relaxed text-sky-100">{quotes[Number(effect)]?.text}</p>}
            </>
          )}
          {hints.length > 0 && (
            <div className="max-h-36 space-y-1.5 overflow-y-auto rounded border border-amber-400/25 bg-amber-950/25 p-2">
              <p className="font-bold text-amber-200">可能的保护来源</p>
              <p className="text-slate-300">按当前场上卡面提示，需核对生效条件。点选可一并引用。</p>
              {hints.map((hint, i) => (
                <button
                  key={i}
                  type="button"
                  aria-pressed={source === String(i)}
                  onClick={() => setSource(source === String(i) ? "" : String(i))}
                  className="block w-full rounded border border-amber-200/20 p-1.5 text-left leading-relaxed text-slate-200 hover:border-amber-200 aria-pressed:border-amber-300 aria-pressed:bg-amber-300/15"
                >
                  <strong className="block text-amber-100">{source === String(i) && "✓ "}{cardLabel(hint.source)}</strong>
                  <span data-no-i18n>{hint.quote.text}</span>
                </button>
              ))}
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 text-[11px] text-slate-300" role="status">
              {combined == null ? "超过 4000 字，请先精简描述。" : replayId
                ? "将由服务器核对云回放归属。"
                : "取自打开反馈时的公开信息。"}
            </span>
            <button
              type="button"
              disabled={!context || invalidNumber || combined == null}
              className="min-h-10 shrink-0 rounded bg-sky-300 px-3 font-bold text-slate-950 hover:bg-sky-200 disabled:opacity-50"
              onClick={() => {
                if (combined == null) return;
                onInsert(combined);
                setExpanded(false);
                chooseCard("");
              }}
            >
              插入问题描述
            </button>
          </div>
        </div>
      )}
    </fieldset>
  );
}
