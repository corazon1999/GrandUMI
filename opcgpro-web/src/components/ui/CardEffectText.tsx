"use client";

import dynamic from "next/dynamic";
import type { CardData } from "@/types/card";

const CardMainEffect = dynamic(() => import("./CardMainEffect"));

/**
 * 卡牌效果文本：单一结构渲染，牌桌与站点共用。
 *
 * 一致性约定（改样式前先看这里）：
 * - 整个效果区只有这一层行容器，行间距靠 `gap-2` 表达，子块不再自带上边距；
 * - 主效果与【触发】同为正文段，不再给【触发】套深色高亮块；
 * - 颜色走 effect-* token，由 --stage-* 在当前舞台（站点浅色 / 牌桌深色）解析；
 * - 卡号、数值统一 font-mono tabular-nums，缺省值显示 — 。
 */
export default function CardEffectText({ card }: { card: CardData }) {
  const trigger = card.trigger.trim().replace(/^【触发】\s*/, "");

  return (
    <section data-card-effect-section aria-label="效果文本" className="flex min-w-0 flex-col gap-2">
      <h4 className="text-[11px] font-semibold uppercase tracking-widest text-effect-muted">效果文本</h4>
      <div className="flex min-w-0 flex-col gap-2">
        <CardMainEffect number={card.number} effect={card.effectEvent.trim()} hasTrigger={Boolean(trigger)} />
        {trigger && (
          <div data-card-trigger-text className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-effect-accent">触发</span>
            <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-effect-fg sm:text-base">
              {trigger}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
