"use client";

/**
 * GameLog — 操作日志列表
 *
 * 读取 gameStore.logLines（由 syncFromServer 按 tick 去重累积），
 * 新条目在底部，自动滚动到底。
 */

import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useGameStore } from "@/store/gameStore";
import { useLanguage } from "@/i18n/LanguageProvider";
import { localizeGameLogLine } from "@/i18n/gameLog.mjs";
import { getCard, loadCardSet } from "@/data/CardLoader";
import { CARD_SET_PATHS } from "@/data/cardSets";
import { showMessage } from "@/components/ui/MessageBox";
import CardZoomOverlay from "@/components/ui/CardZoomOverlay";
import GameOverlayPortal from "@/components/ui/GameOverlayPortal";
import { CARD_BACK_SRC } from "@/lib/sprite";
import type { LogCardReference } from "@/types/net";
import { logCardTokens } from "@/lib/logCardTokens";
import { clearLogCards, highlightLogCards } from "./LogCardHighlight";

function renderLogContent(
  content: string,
  category: string,
  cards: LogCardReference[] | undefined,
  translate: (text: string) => string,
  onOpenCard: (number: string) => void,
): ReactNode[] {
  const nodes: ReactNode[] = [];
  let cursor = 0;
  for (const { index, label, number, reference } of logCardTokens(category, content, cards)) {
    if (index > cursor) nodes.push(content.slice(cursor, index));
    if (Object.hasOwn(CARD_SET_PATHS, number.split("-")[0])) {
      const viewCardLabel = translate(`查看卡牌 ${number} 大图`);
      const showCard = () => highlightLogCards(cards, reference ? [reference] : []);
      nodes.push(
        <button
          key={`${index}-${number}`}
          type="button"
          onClick={() => onOpenCard(number)}
          onMouseEnter={showCard}
          onMouseLeave={() => highlightLogCards(cards)}
          onFocus={showCard}
          onBlur={() => clearLogCards(cards)}
          className="rounded px-0.5 font-black text-sky-300 underline decoration-sky-400/45 underline-offset-2 hover:bg-sky-400/15 hover:text-sky-100 focus-visible:outline-2 focus-visible:outline-sky-300"
          aria-label={viewCardLabel}
          title={viewCardLabel}
        >
          {label}
        </button>,
      );
    } else {
      nodes.push(label);
    }
    cursor = index + label.length;
  }
  if (cursor < content.length) nodes.push(content.slice(cursor));
  return nodes;
}

const LogLineItem = memo(function LogLineItem({
  text,
  cards,
  onOpenCard,
}: {
  text: string;
  cards?: LogCardReference[];
  onOpenCard: (number: string) => void;
}) {
  const { locale, t } = useLanguage();
  const { category, label, content, isTurnMark } = useMemo(
    () => localizeGameLogLine(text, locale),
    [text, locale],
  );
  const nodes = useMemo(
    () => isTurnMark ? null : renderLogContent(content, category, cards, t, onOpenCard),
    [content, category, cards, isTurnMark, t, onOpenCard],
  );
  useEffect(() => () => clearLogCards(cards), [cards]);
  const badgeClass = CATEGORY_COLORS[category] ?? "border-slate-600/70 bg-slate-800/70 text-slate-300";

  return (
    <div
      onMouseEnter={() => highlightLogCards(cards)}
      onMouseLeave={() => clearLogCards(cards)}
      className={
        isTurnMark
          ? "py-0.5 text-center text-[11px] font-bold text-amber-300/80"
          : "flex items-start gap-1.5 rounded-md px-1 py-0.5 text-[11px] leading-snug text-slate-300 hover:bg-white/[0.03]"
      }
    >
      {isTurnMark ? (
        content
      ) : (
        <>
          {category && (
            <span className={`mt-px shrink-0 rounded border px-1 py-px text-[9px] font-bold leading-none ${badgeClass}`}>
              {label}
            </span>
          )}
          <span className="min-w-0 break-words">
            {nodes}
          </span>
        </>
      )}
    </div>
  );
});

function findScrollContainer(el: HTMLElement | null): HTMLElement | null {
  let node = el?.parentElement ?? null;
  while (node) {
    const overflowY = getComputedStyle(node).overflowY;
    if (overflowY === "auto" || overflowY === "scroll") return node;
    node = node.parentElement;
  }
  return null;
}

export default function GameLog() {
  const logLines = useGameStore((s) => s.logLines);
  const { t } = useLanguage();
  const bottomRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);
  const [zoomCardNumber, setZoomCardNumber] = useState<string | null>(null);
  const [zoomCard, setZoomCard] = useState<ReturnType<typeof getCard>>();
  useEffect(() => {
    const number = zoomCardNumber;
    if (!number) { setZoomCard(undefined); return; }
    let cancelled = false;
    async function openCard(number: string) {
      try {
        if (!getCard(number)) await loadCardSet(number.split("-")[0]);
        if (!cancelled) setZoomCard(getCard(number));
      } catch {
        if (!cancelled) {
          setZoomCardNumber(null);
          showMessage("卡牌资料加载失败，请检查网络后重试。", "error");
        }
      }
    }
    void openCard(number);
    return () => { cancelled = true; };
  }, [zoomCardNumber]);

  // 记录用户是否停留在日志底部；往上翻看历史记录时不再强行拉回底部。
  useEffect(() => {
    const container = findScrollContainer(bottomRef.current);
    if (!container) return;
    const onScroll = () => {
      const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
      stickToBottomRef.current = distanceFromBottom <= 64;
    };
    onScroll();
    container.addEventListener("scroll", onScroll, { passive: true });
    return () => container.removeEventListener("scroll", onScroll);
  }, [logLines.length > 0]);

  useEffect(() => {
    if (stickToBottomRef.current) {
      bottomRef.current?.scrollIntoView({ block: "end" });
    }
  }, [logLines.length]);

  if (logLines.length === 0) {
    return <p data-no-i18n className="mt-2 text-[11px] text-slate-600">{t("暂无操作")}</p>;
  }

  return (
    <>
      <div data-no-i18n className="mt-2 flex flex-col gap-1">
        {logLines.map(({ id, text, cards }) => (
          <LogLineItem key={id} text={text} cards={cards} onOpenCard={setZoomCardNumber} />
        ))}
        <div ref={bottomRef} />
      </div>
      {zoomCard && (
        <GameOverlayPortal>
          <CardZoomOverlay
            card={zoomCard}
            sprite={zoomCard.sprite ?? CARD_BACK_SRC}
            onClose={() => setZoomCardNumber(null)}
          />
        </GameOverlayPortal>
      )}
    </>
  );
}

const CATEGORY_COLORS: Record<string, string> = {
  出牌: "border-sky-500/40 bg-sky-500/10 text-sky-300",
  启动效果: "border-violet-500/40 bg-violet-500/10 text-violet-300",
  效果选择: "border-fuchsia-500/40 bg-fuchsia-500/10 text-fuchsia-300",
  公开: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  攻击: "border-rose-500/40 bg-rose-500/10 text-rose-300",
  阻挡: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  反击: "border-orange-500/40 bg-orange-500/10 text-orange-300",
  咚: "border-cyan-500/40 bg-cyan-500/10 text-cyan-300",
  结束: "border-red-500/40 bg-red-500/10 text-red-300",
  GM: "border-slate-500/40 bg-slate-500/10 text-slate-300",
};
