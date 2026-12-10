"use client";

import { memo, useRef, useState, type ImgHTMLAttributes, type Ref } from "react";
import { useCardArtVersion } from "@/hooks/useCardArtVersion";
import { useSlowImageFallback } from "@/hooks/useSlowImageFallback";
import { CARD_BACK_SRC, catalogImageSrcSet, displaySrc, nextCardImageSrc } from "@/lib/sprite";
import type { CardData } from "@/types/card";
import { localizedArt, type CardLanguage } from "./builderRules";

/**
 * 构筑页卡图：按实际显示宽度从 192/256/384 三档 AVIF 中挑选（约 10–20KB），
 * 只有浏览器不支持 AVIF 或派生图缺失时才回退到最大宽 960 的 WebP 大图。
 * 牌池网格和卡组卡面都只有一百多像素宽，不应再整批请求详情用的大图。
 */
export default memo(function CardArtImage(props: CardArtImageProps) {
  const artVersion = useCardArtVersion();
  const art = props.art ?? props.card.sprite ?? CARD_BACK_SRC;
  const source = localizedArt(props.card, props.language, art);
  // 一旦允许加载就锁定为已激活，避免已显示的卡片在开始高速滚动时卸载闪烁。
  const [activated, setActivated] = useState(!props.defer);
  if (!activated && !props.defer) setActivated(true);
  if (!activated) return null;
  // 换图、换语言或热更新图集时整体重建，避免沿用上一张图的回退状态。
  return <ArtImage key={`${source}|${artVersion}`} {...props} art={art} source={source} />;
});

interface CardArtImageProps extends Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "srcSet" | "sizes" | "alt"> {
  card: CardData;
  language: CardLanguage;
  /** 本地卡图路径，缺省为卡牌当前选中的卡面。 */
  art?: string;
  /** 显示宽度（CSS 像素），用于挑选 AVIF 档位。 */
  width: number;
  /** 高速滚动时暂缓挂载图片，停稳后再拉图。 */
  defer?: boolean;
  imageRef?: Ref<HTMLImageElement>;
}

function ArtImage({ card, art, source, width, imageRef, defer: _defer, ...rest }: CardArtImageProps & { art: string; source: string }) {
  const localized = source !== art;
  const [src, setSrc] = useState(() => (localized ? source : displaySrc(art)));
  const [avifFailed, setAvifFailed] = useState(false);
  const [useDirect, setUseDirect] = useState(false);
  const ownRef = useRef<HTMLImageElement | null>(null);
  const srcSet = localized || avifFailed ? undefined : catalogImageSrcSet(art, { direct: useDirect });
  useSlowImageFallback(ownRef, src, (direct) => {
    // 慢图回退到源站直连时保持 AVIF 分档，避免把 15KB AVIF 退化成 960px WebP 大图引发带宽雪崩。
    setUseDirect(true);
    setSrc(direct);
  });

  const setRefs = (node: HTMLImageElement | null) => {
    ownRef.current = node;
    if (typeof imageRef === "function") imageRef(node);
    else if (imageRef) (imageRef as { current: HTMLImageElement | null }).current = node;
  };

  const handleError = () => {
    // 先去掉 AVIF 候选，让 <img> 改用自身的 WebP 地址；仍失败再走统一回退链。
    if (srcSet) { setAvifFailed(true); return; }
    setSrc((current) => current === source && localized ? displaySrc(art) : nextCardImageSrc(current, art, card.image, "display"));
  };

  return (
    <picture className="contents">
      {srcSet && <source type="image/avif" srcSet={srcSet} sizes={`${Math.max(1, Math.round(width))}px`} />}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={setRefs}
        src={src}
        alt={card.name}
        decoding="async"
        draggable={false}
        onError={handleError}
        {...rest}
      />
    </picture>
  );
}
