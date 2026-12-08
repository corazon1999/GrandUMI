"use client";

import { useEffect, useState } from "react";
import type { CardData } from "@/types/card";
import Modal from "@/components/ui/Modal";
import { BTN_SECONDARY, EMPTY } from "@/components/ui/SiteChrome";
import { useCardArtVersion } from "@/hooks/useCardArtVersion";
import { CARD_BACK_SRC, displaySrc, withContentArtwork } from "@/lib/sprite";

/**
 * 异画版本弹窗（参考稿 CARD DATABASE · ALT ART）。
 * 只负责展示与选择画，选择结果通过 onSelect 回传，不改动任何业务状态。
 */
export default function AltArtModal({
  card,
  open,
  current,
  onSelect,
  onClose,
}: {
  card: CardData | null;
  open: boolean;
  current: number;
  onSelect: (index: number) => void;
  onClose: () => void;
}) {
  const artVersion = useCardArtVersion();
  const [broken, setBroken] = useState<Record<number, boolean>>({});

  useEffect(() => {
    setBroken({});
  }, [card?.number, artVersion]);

  const sprites = card
    ? card.sprites?.length
      ? withContentArtwork(card).sprites
      : [card.sprite ?? card.image ?? CARD_BACK_SRC]
    : [];

  return (
    <Modal
      open={open && Boolean(card)}
      onClose={onClose}
      eyebrow="CARD DATABASE · ALT ART"
      title="异画版本"
      size="w780"
      mobileSheet
      footer={
        <button type="button" onClick={onClose} className={BTN_SECONDARY + " px-6"}>
          取消
        </button>
      }
    >
      {card && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-outline pb-3">
            <div className="flex flex-col gap-0.5">
              <span className="text-label-sm uppercase tracking-widest text-on-surface-muted">Card Database · Alt Art</span>
              <span className="font-display text-headline-md text-on-surface">{card.name}</span>
            </div>
            <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
              {card.number} · 共 {sprites.length} 张画
            </span>
          </div>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {sprites.map((sprite, index) => {
              const selected = index === current;
              return (
                <button
                  key={sprite}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onSelect(index)}
                  className={`flex flex-col gap-2.5 rounded-[8px] border p-3 text-left transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    selected ? "border-primary bg-surface ring-1 ring-primary" : "border-outline bg-surface hover:border-outline-strong"
                  }`}
                >
                  <span
                    className={`relative block w-full overflow-hidden rounded-[4px] bg-surface-background ${
                      selected ? "border border-primary" : "border border-dashed border-outline"
                    }`}
                    style={{ aspectRatio: "5 / 7" }}
                  >
                    {broken[index] ? (
                      <span className="grid size-full place-items-center text-label-sm text-on-surface-muted">图片暂不可用</span>
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={displaySrc(sprite)}
                        alt={`${card.name} 第 ${index + 1} 张画`}
                        loading="lazy"
                        decoding="async"
                        onError={() => setBroken((cur) => ({ ...cur, [index]: true }))}
                        className="size-full object-cover"
                      />
                    )}
                    {selected && (
                      <span className="absolute inset-x-1 top-1 rounded-[4px] bg-primary/90 px-1.5 py-0.5 text-center text-[11px] font-bold text-on-primary">
                        已选中
                      </span>
                    )}
                  </span>
                  <span className="flex items-center justify-between gap-1">
                    <span className="text-label-md text-on-surface">{index === 0 ? "原画" : `异画 ${index}`}</span>
                    <span className={`font-mono text-mono-sm ${selected ? "text-primary" : "text-on-surface-muted"}`}>
                      {index === 0 ? "默认" : `#${index}`}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {sprites.length === 0 && (
            <div className="grid place-items-center rounded-[8px] border border-dashed border-outline-strong bg-surface-background py-12 text-body-sm text-on-surface-muted">
              该卡暂无可用画 {EMPTY}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
