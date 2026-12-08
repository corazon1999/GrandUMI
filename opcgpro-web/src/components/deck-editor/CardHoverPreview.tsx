"use client";

import { useCardArtVersion } from "@/hooks/useCardArtVersion";
import { useState, useEffect, useRef } from "react";
import { motion } from "framer-motion";
import NextImage from "next/image";
import type { CardData } from "@/types/card";
import { toDisplayColor, primaryDisplayColor, COLOR_STYLES } from "@/lib/colorMap";
import { CARD_BACK_SRC, displaySrc, nextCardImageSrc, thumbSrc } from "@/lib/sprite";
import {
  calculateCardHoverPlacement,
  DESKTOP_CARD_HOVER_PREVIEW_HEIGHT_APPROX,
  DESKTOP_CARD_HOVER_PREVIEW_WIDTH,
} from "@/lib/cardHoverPlacement";
import { useLayoutQuarterTurn } from "@/components/ui/ResponsiveScope";
import { useSlowImageFallback } from "@/hooks/useSlowImageFallback";

export const PREVIEW_W = DESKTOP_CARD_HOVER_PREVIEW_WIDTH;
const PREVIEW_H_APPROX = DESKTOP_CARD_HOVER_PREVIEW_HEIGHT_APPROX;

export interface HoverInfo {
  card: CardData;
  rect: DOMRect;
  currentSprite: string;
  /** 网格中已解码的当前卡图 URL（如 AVIF），作为悬停底图复用，避免重复请求 thumbSrc。 */
  placeholderSrc?: string;
}

export const RARITY_STYLES: Record<string, string> = {
  L:   "bg-tcg-yellow text-on-primary",
  SR:  "bg-pink-600 text-on-primary",
  R:   "bg-tcg-blue text-on-primary",
  UC:  "bg-on-surface-muted text-on-primary",
  U:   "bg-on-surface-muted text-on-primary",
  C:   "border border-outline bg-surface-subtle text-on-surface-muted",
  SEC: "bg-tcg-red text-on-primary",
  P:   "bg-tcg-green text-on-primary",
};

const TYPE_LABELS: Record<string, string> = {
  Leader: "领航", Character: "角色", Stage: "舞台", Event: "事件",
};

export default function CardHoverPreview({
  info,
  counterValue,
}: {
  info: HoverInfo;
  counterValue?: number;
}) {
  const artVersion = useCardArtVersion();
  const { card, rect, currentSprite, placeholderSrc } = info;
  const rotateQuarterTurn = useLayoutQuarterTurn();
  const displayCounter = counterValue ?? card.counter;
  const rawSprite = currentSprite ?? card.sprite ?? CARD_BACK_SRC;
  // 先显示 128px 小图，再由高质量 WebP 平滑覆盖；派生图缺失时才回退原图。
  const [imgSrc, setImgSrc] = useState(displaySrc(rawSprite));
  const [loadedImageSrc, setLoadedImageSrc] = useState<string | null>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  useSlowImageFallback(imageRef, imgSrc, setImgSrc);

  useEffect(() => {
    setImgSrc(displaySrc(rawSprite));
    setLoadedImageSrc(null);
  }, [rawSprite, artVersion]);

  const placement = calculateCardHoverPlacement({
    rect,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    previewWidth: PREVIEW_W,
    previewHeight: PREVIEW_H_APPROX,
    rotateQuarterTurn,
  });

  const displayColor = toDisplayColor(card.color);
  const primary      = primaryDisplayColor(card.color);
  const colorStyle   = COLOR_STYLES[primary];

  return (
    <div
      className="pointer-events-none fixed z-50"
      style={{
        width: placement.footprintWidth,
        height: placement.footprintHeight,
        left: placement.left,
        top: placement.top,
      }}
    >
      <motion.div
        className="absolute left-1/2 top-1/2 overflow-hidden rounded-[12px] border border-outline bg-surface shadow-xl"
        style={{ width: PREVIEW_W, x: "-50%", y: "-50%" }}
        initial={{
          opacity: 0,
          scale: placement.scale * 0.93,
          rotate: rotateQuarterTurn ? 90 : 0,
        }}
        animate={{
          opacity: 1,
          scale: placement.scale,
          rotate: rotateQuarterTurn ? 90 : 0,
        }}
        exit={{
          opacity: 0,
          scale: placement.scale * 0.93,
          rotate: rotateQuarterTurn ? 90 : 0,
        }}
        transition={{ duration: 0.15, ease: "easeOut" }}
      >
        <div className="relative bg-surface-subtle" style={{ height: PREVIEW_W * 1.4 }}>
        {/* 优先复用网格已解码的 AVIF 卡图作为即时占位，未提供时再回退 128px 缩略图。 */}
        <NextImage
          src={placeholderSrc || thumbSrc(rawSprite)}
          alt=""
          fill
          sizes="480px"
          className="object-cover"
          unoptimized
        />
        <NextImage
          key={imgSrc}
          ref={imageRef}
          src={imgSrc}
          alt={card.name}
          fill
          sizes="480px"
          className={`object-cover transition-opacity duration-150 ${loadedImageSrc === imgSrc ? "opacity-100" : "opacity-0"}`}
          unoptimized
          onLoad={() => setLoadedImageSrc(imgSrc)}
          onError={() => {
            setLoadedImageSrc(null);
            setImgSrc((prev) => nextCardImageSrc(prev, rawSprite, card.image, "display"));
          }}
        />
        {colorStyle && (
          <div className={`absolute bottom-0 left-0 right-0 h-1.5 ${colorStyle.bg}`} />
        )}
        </div>

        <div className="flex flex-col gap-1.5 bg-surface p-2.5 text-on-surface">
        <p className="font-display text-sm font-bold leading-tight text-on-surface">{card.name}</p>

        <div className="flex items-center gap-1.5 flex-wrap">
          {colorStyle && (
            <span className={`rounded-[4px] px-1.5 py-0.5 text-[10px] font-bold ${colorStyle.bg} ${primary === "黄" ? "text-zinc-950" : "text-on-primary"}`}>
              {displayColor}
            </span>
          )}
          <span className="text-[10px] text-on-surface-muted">
            {TYPE_LABELS[card.type] ?? card.type}
          </span>
          {card.rarity && (
            <span className={`rounded-[4px] px-1 text-[9px] font-bold ${RARITY_STYLES[card.rarity] ?? "bg-surface-subtle text-on-surface-muted"}`}>
              {card.rarity}
            </span>
          )}
          {card.subscript > 0 && (
            <span className="text-[9px] font-bold text-warning">角标{card.subscript}</span>
          )}
          <span className="ml-auto font-mono text-[10px] text-on-surface-muted tabular-nums">{card.number}</span>
        </div>

        <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums">
          {card.cost > 0 && (
            <span className="text-on-surface-muted">
              费 <span className="font-bold text-on-surface">{card.cost}</span>
            </span>
          )}
          {card.power > 0 && (
            <span className="text-on-surface-muted">
              力 <span className="font-bold text-on-surface">{card.power.toLocaleString()}</span>
            </span>
          )}
          {displayCounter > 0 && (
            <span className="text-on-surface-muted">
              反 <span className="font-bold text-on-surface">+{displayCounter}</span>
            </span>
          )}
        </div>

        {card.keyWords.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {card.keyWords.map((k) => (
              <span key={k} className="rounded-[4px] border border-primary/20 bg-primary-tint px-1.5 py-0.5 text-[9px] font-medium text-primary">
                {k}
              </span>
            ))}
          </div>
        )}
        </div>
      </motion.div>
    </div>
  );
}
