"use client";

import dynamic from "next/dynamic";
import type { CardData } from "@/types/card";

const CardMainEffect = dynamic(() => import("./CardMainEffect"));

export default function CardEffectText({ card }: { card: CardData }) {
  const trigger = card.trigger.trim().replace(/^【触发】\s*/, "");

  return (
    <>
      <CardMainEffect number={card.number} effect={card.effectEvent.trim()} hasTrigger={Boolean(trigger)} />
      {trigger && (
        <div className="mt-2 rounded-lg border border-amber-800/50 bg-amber-950/30 px-3 py-2">
          <p className="mb-1 text-xs font-bold text-amber-400">触发</p>
          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-amber-100 sm:text-base">
            {trigger}
          </p>
        </div>
      )}
    </>
  );
}
