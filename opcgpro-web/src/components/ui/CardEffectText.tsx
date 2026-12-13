"use client";

import dynamic from "next/dynamic";
import { useCardReading } from "@/hooks/useCardReading";
import type { CardData } from "@/types/card";

const CardMainEffect = dynamic(() => import("./CardMainEffect"));

// 对局可能挂载在内层容器或 body 浮层。令效果色在当前深色舞台求值，避免继承根节点的浅色纸面配色。
export const gameReadingTheme = "[--color-effect-fg:var(--stage-fg)] [--color-effect-muted:var(--stage-fg-muted)] [--color-effect-accent:var(--stage-accent)] [--color-effect-rule:var(--stage-rule)]";

/**
 * 卡牌效果文本：单一结构渲染，牌桌与站点共用。
 *
 * 一致性约定（改样式前先看这里）：
 * - 整个效果区只有这一层行容器，行间距靠 `gap-2` 表达，子块不再自带上边距；
 * - 主效果与【触发】同为正文段，不再给【触发】套深色高亮块；
 * - 颜色走 effect-* token，由 --stage-* 在当前舞台（站点浅色 / 牌桌深色）解析；
 * - 卡号、数值统一 font-mono tabular-nums，缺省值显示 — 。
 */
export default function CardEffectText({ card, compact = false }: { card: CardData; compact?: boolean }) {
  return (
    <section data-card-effect-section aria-label="效果文本" className="flex min-w-0 flex-col gap-2">
      <CardMainEffect card={card} compact={compact} />
    </section>
  );
}

/** 仅由已经可见的正面大图与鼠标预览调用。悬停层不接收鼠标，完整正文可在大图右栏查看。 */
export function CardEffectOverlay({ card, compact = false }: { card: CardData; compact?: boolean }) {
  const overlay = useCardReading(state => state.overlay);
  if (!overlay) return null;
  return (
    <div
      data-card-effect-overlay
      data-stage="game"
      aria-hidden={compact || undefined}
      onClick={event => event.stopPropagation()}
      className={`${gameReadingTheme} absolute inset-x-1.5 bottom-2 rounded-lg bg-slate-950/95 p-3 shadow-lg ring-1 ring-white/20 ${
        compact ? "pointer-events-none max-h-[56%] overflow-hidden" : "max-h-[48%] overflow-y-auto overscroll-contain"
      }`}
    >
      <CardEffectText card={card} compact={compact} />
    </div>
  );
}
