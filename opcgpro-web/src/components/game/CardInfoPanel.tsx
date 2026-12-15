"use client";

import { useState } from "react";
import Link from "next/link";
import { useReadingImage } from "@/hooks/useCardReading";
import type { CardData } from "@/types/card";
import CardEffectText from "@/components/ui/CardEffectText";
import CardRulings from "@/components/ui/CardRulings";
import CardReadingControls from "@/components/ui/CardReadingControls";
import Modal from "@/components/ui/Modal";
import { toDisplayColor, primaryDisplayColor, COLOR_STYLES } from "@/lib/colorMap";
import { CARD_BACK_SRC, withContentArtwork } from "@/lib/sprite";

interface Props {
  card: CardData | null;
  onClose: () => void;
  mobileSheet?: boolean;
  /** 组牌页手机竖屏使用较小卡图，避免详情占满视口。 */
  compactMobile?: boolean;
  onChooseArt?: (sprite: string) => void;
  initialArtwork?: "default" | "latest";
}

const TYPE_LABELS: Record<string, string> = {
  Leader:    "领航",
  Character: "角色",
  Stage:     "舞台",
  Event:     "事件",
};

export default function CardInfoPanel({
  card,
  onClose,
  mobileSheet = false,
  compactMobile = false,
  onChooseArt,
  initialArtwork = "default",
}: Props) {
  return (
    <Modal
      open={!!card}
      onClose={onClose}
      eyebrow="CARD DATABASE · DETAILS" title={card?.name}
      size="w820"
      mobileSheet={mobileSheet}
    >
      {card && (
        <CardInfoContent
          key={card.number + "/" + initialArtwork}
          card={card}
          initialArtwork={initialArtwork}
          onChooseArt={onChooseArt}
          compactMobile={compactMobile}
        />
      )}
    </Modal>
  );
}

function CardInfoContent({
  card,
  initialArtwork,
  onChooseArt,
  compactMobile,
}: {
  card: CardData;
  initialArtwork: NonNullable<Props["initialArtwork"]>;
  onChooseArt?: Props["onChooseArt"];
  compactMobile: boolean;
}) {
  const displayColor = toDisplayColor(card.color);
  const primary      = primaryDisplayColor(card.color);
  const colorStyle   = COLOR_STYLES[primary];
  const artwork = card.sprites?.length ? withContentArtwork(card) : card;
  const sprites = artwork.sprites?.length ? artwork.sprites : [card.sprite ?? card.image ?? CARD_BACK_SRC];
  const initialSpriteIndex = initialArtwork === "latest" ? sprites.length - 1 : 0;
  const [selectedSprite, setSelectedSprite] = useState<string | null>(onChooseArt ? card.sprite ?? null : null);
  const selectedIndex = selectedSprite ? sprites.indexOf(selectedSprite) : -1;
  const spriteIndex = selectedIndex >= 0 ? selectedIndex : initialSpriteIndex;
  const rawSprite = sprites[spriteIndex];
  const image = useReadingImage(artwork, rawSprite);

  const moveSprite = (direction: -1 | 1) => {
    const next = (spriteIndex + direction + sprites.length) % sprites.length;
    setSelectedSprite(sprites[next]);
  };

  return (
    <div className="max-h-[78cqh] overflow-y-auto pr-1">
      <div className="flex flex-col items-center gap-5 @[720px]:flex-row @[720px]:items-start">
        {/* 卡图 */}
        <div
          data-card-info-image
          className={`relative aspect-[0.717] shrink-0 overflow-hidden rounded-lg bg-gray-800 ${
            compactMobile
              ? "w-[min(62cqw,14rem)] @[640px]:w-full @[640px]:max-w-[22rem]"
              : "w-full max-w-[22rem]"
          }`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={image.src}
            ref={image.ref}
            src={image.src}
            referrerPolicy="no-referrer"
            alt={card.name}
            className="w-full h-full object-cover"
            onError={image.onError}
          />
          {/* 颜色条 */}
          {colorStyle && (
            <div className={`absolute bottom-0 left-0 right-0 h-1 ${colorStyle.bg}`} />
          )}

          {sprites.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => moveSprite(-1)}
                aria-label="上一张异画"
                className="absolute bottom-1/2 left-2 flex h-12 w-12 translate-y-1/2 items-center justify-center rounded-full bg-black/70 text-xl text-white transition-colors hover:bg-black/90"
              >
                ‹
              </button>
              <button
                type="button"
                onClick={() => moveSprite(1)}
                aria-label="下一张异画"
                className="absolute bottom-1/2 right-2 flex h-12 w-12 translate-y-1/2 items-center justify-center rounded-full bg-black/70 text-xl text-white transition-colors hover:bg-black/90"
              >
                ›
              </button>
              <span className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/75 px-2 py-0.5 text-xs font-bold text-white">
                {spriteIndex + 1} / {sprites.length}
              </span>
            </>
          )}
        </div>

        {/* 卡片信息 */}
        <div className="flex w-full min-w-0 flex-col gap-3 text-base">
          {onChooseArt && sprites.length > 1 && (
            <button type="button" className="min-h-11 rounded-lg bg-primary px-4 font-bold text-on-primary"
              onClick={() => onChooseArt(rawSprite)}>在牌池使用此卡面</button>
          )}
          {card.playability === "pending" && (
            <div
              data-card-playability="pending"
              className="rounded-lg border border-amber-500/35 bg-amber-500/15 px-3 py-2 text-sm leading-relaxed text-amber-100"
            >
              <p className="font-bold text-amber-300">效果开发中</p>
              <p>资料与卡图可查阅，当前暂不可用于对战。</p>
            </div>
          )}
          {/* 编号 + 颜色 + 类型 */}
          <div className="flex flex-wrap items-center gap-2">
            <Link href={"/card/" + card.number} target="_blank" rel="noopener" prefetch={false}
              title="新窗口打开独立卡页" className="font-mono text-sm font-bold tracking-tight text-primary hover:underline">
              <span>{card.number}</span><span aria-hidden="true"> ↗</span>
            </Link>
            <span className={`rounded-md px-2 py-0.5 text-xs font-bold shadow-xs ${colorStyle?.bg ?? "bg-gray-700"} text-white`}>
              {displayColor}
            </span>
            <span className="text-sm font-medium text-on-surface-muted">
              {TYPE_LABELS[card.type] ?? card.type}
            </span>
          </div>

          {/* 稀有度 + 角标 */}
          <div className="flex flex-wrap items-center gap-2">
            {card.rarity && (
              <span className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${
                card.rarity === 'L'   ? 'border-amber-500/40 bg-amber-500/15 text-amber-200' :
                card.rarity === 'SR'  ? 'border-purple-500/35 bg-purple-500/15 text-purple-200' :
                card.rarity === 'R'   ? 'border-sky-500/35 bg-sky-500/15 text-sky-200' :
                card.rarity === 'UC' || card.rarity === 'U' ? 'border-yellow-500/55 bg-yellow-400/25 font-bold text-yellow-200' :
                card.rarity === 'C'   ? 'border-outline bg-surface-background text-on-surface-muted' :
                card.rarity === 'SEC' ? 'border-rose-500/40 bg-rose-500/15 text-rose-200' :
                card.rarity === 'P'   ? 'border-teal-500/35 bg-teal-500/15 text-teal-200' :
                'border-outline bg-surface-subtle text-on-surface'
              }`}>
                {card.rarity === 'L' ? '领袖' :
                 card.rarity === 'SR' ? '超稀有' :
                 card.rarity === 'R' ? '稀有' :
                 card.rarity === 'UC' ? '罕见' :
                card.rarity === 'U' ? '罕见' :
                 card.rarity === 'C' ? '普通' :
                 card.rarity === 'SEC' ? '隐藏稀有' :
                 card.rarity === 'P' ? '宣传' : card.rarity}
              </span>
            )}
            {card.subscript > 0 && (
              <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-xs font-semibold text-amber-200">
                角标 {card.subscript}
              </span>
            )}
          </div>

          {/* 属性 */}
          {card.property && (
            <p className="text-sm text-on-surface-muted">
              属性 <span className="font-semibold text-on-surface">{card.property}</span>
            </p>
          )}

          {/* 威力 */}
          {card.power > 0 && (
            <p className="text-sm">
              <span className="mr-1.5 text-on-surface-muted">威力</span>
              <span className="font-bold tabular-nums text-on-surface">{card.power.toLocaleString()}</span>
            </p>
          )}

          {/* 费用 */}
          {card.cost > 0 && (
            <p className="text-sm">
              <span className="mr-1.5 text-on-surface-muted">费用</span>
              <span className="font-bold tabular-nums text-on-surface">{card.cost}</span>
            </p>
          )}

          {/* 反击 */}
          {card.counter > 0 && (
            <p className="text-sm">
              <span className="mr-1.5 text-on-surface-muted">反击</span>
              <span className="font-bold tabular-nums text-on-surface">+{card.counter}</span>
            </p>
          )}

          {/* 关键词 */}
          {card.keyWords.length > 0 && (
            <div>
              <p className="mb-1.5 text-xs font-semibold text-on-surface-muted">特征</p>
              <div className="flex flex-wrap gap-1.5">
                {card.keyWords.map((k) => (
                  <span key={k} className="rounded-md border border-sky-500/25 bg-sky-500/12 px-2 py-0.5 text-xs font-medium text-sky-200">
                    {k}
                  </span>
                ))}
              </div>
            </div>
          )}

          {card.abilities.length > 0 && (
            <div>
              <p className="mb-1.5 text-xs font-semibold text-on-surface-muted">能力</p>
              <div className="flex flex-wrap gap-1.5">
                {card.abilities.map((ability) => (
                  <span
                    key={ability}
                    className="rounded-md border border-emerald-500/25 bg-emerald-500/12 px-2 py-0.5 text-xs font-medium text-emerald-200"
                  >
                    {ability}
                  </span>
                ))}
              </div>
            </div>
          )}

          <CardRulings number={card.number} />
          <CardReadingControls card={artwork} sprite={rawSprite} localFallback={image.localFallback} failed={image.failed} />
          <CardEffectText card={card} />
        </div>
      </div>
    </div>
  );
}
