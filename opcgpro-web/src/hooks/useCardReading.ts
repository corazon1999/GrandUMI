"use client";

import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { localizedArt } from "@/components/deck-editor/builderRules";
import { cardReferenceNumber } from "@/lib/cardRulings";
import { readingPreferences, type ReadingPreferences } from "@/lib/cardReading";
import { CARD_BACK_SRC, displaySrc, nextCardImageSrc } from "@/lib/sprite";
import type { CardData } from "@/types/card";
import { useCardArtVersion } from "./useCardArtVersion";
import { useSlowImageFallback } from "./useSlowImageFallback";

const key = "grandumi.cardReading.v1";
function loadPreferences() {
  try {
    return readingPreferences(JSON.parse(localStorage.getItem(key) ?? "null"));
  } catch {
    return readingPreferences();
  }
}

export const useCardReading = create<ReadingPreferences & {
  change: (patch: Partial<ReadingPreferences>) => void;
}>((set, get) => ({
  ...loadPreferences(),
  change(patch) {
    const next = readingPreferences({ ...get(), ...patch });
    set(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* 禁用存储时仍允许本页切换。 */ }
  },
}));

/** 仅切换详情和对局预览图，不改变组牌保存的异画，也不向外站请求牌桌缩略图。 */
export function useReadingImage(card: CardData, sprite: string, enabled = true) {
  const version = useCardArtVersion();
  const art = useCardReading(state => state.art);
  const local = displaySrc(sprite);
  const requested = enabled && art !== "zh";
  // 异画编号跨地区并不等价。没有匹配证据时保留本地异画。
  const base = sprite.split(/[?#]/, 1)[0] === card.sprites?.[0]?.split(/[?#]/, 1)[0];
  const preferred = requested && base && cardReferenceNumber(card.number) === card.number
    ? localizedArt(card, art, sprite) : local;
  const id = `${version}|${sprite}|${preferred}`;
  const [fallback, setFallback] = useState<{ id: string; src: string } | null>(null);
  if (fallback && fallback.id !== id) setFallback(null);
  const src = fallback?.id === id ? fallback.src : preferred;
  const ref = useRef<HTMLImageElement>(null);
  const failed = src.includes(CARD_BACK_SRC);
  const external = preferred !== local && src === preferred;
  useSlowImageFallback(ref, src, direct => setFallback({ id, src: direct }), !failed);
  useEffect(() => {
    const image = ref.current;
    if (!external || !image) return;
    const timer = window.setTimeout(() => {
      if (!image.complete || !image.naturalWidth) setFallback({ id, src: local });
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [external, id, local]);
  const onError = () => {
    if (failed) return;
    setFallback({ id, src: external ? local : nextCardImageSrc(src, sprite, card.image, "display") });
  };
  return { ref, src, onError, failed, localFallback: requested && !external };
}
