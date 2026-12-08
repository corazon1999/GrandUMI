"use client";

import { useCardArtVersion } from "@/hooks/useCardArtVersion";
import { useCallback, useEffect, useRef, useState } from "react";
import { advanceImageFallback, catalogImageSrcSet, displaySrc, thumbSrc } from "@/lib/sprite";

interface Props {
  art: string;
  fallbackImage?: string;
  alt: string;
  className?: string;
  /** 有分档的卡位传入布局宽度，小头像省略即可使用缩略图。 */
  sizes?: string;
  eager?: boolean;
  draggable?: boolean;
  /** 跳过 384w AVIF 上限，直接使用 960px /cards-webp/ 高清展示图。 */
  highRes?: boolean;
}

export default function CardArtImage({ art, fallbackImage, alt, className, sizes, eager, draggable, highRes }: Props) {
  useCardArtVersion();
  const [failedAvif, setFailedAvif] = useState<string>();
  const candidates = !highRes && sizes && failedAvif !== art ? catalogImageSrcSet(art) : undefined;
  const webp = highRes || sizes ? displaySrc(art) : thumbSrc(art);
  const imageRef = useRef<HTMLImageElement>(null);
  const handleFailure = useCallback((image: HTMLImageElement) => {
    if (image.currentSrc && image.currentSrc !== image.src && image.parentElement?.querySelector("source")) {
      setFailedAvif(art);
      return;
    }
    advanceImageFallback(image, [art, thumbSrc(art), fallbackImage]);
  }, [art, fallbackImage]);

  useEffect(() => {
    // 服务端输出的图片可能在 React 接管前就失败，补接这一次错误。
    const image = imageRef.current;
    if (image?.complete && image.currentSrc && !image.naturalWidth) handleFailure(image);
  }, [handleFailure]);

  return (
    <picture key={art} className="contents">
      {candidates && <source type="image/avif" srcSet={candidates} sizes={sizes} />}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={imageRef}
        src={webp}
        width={256}
        height={358}
        alt={alt}
        className={className}
        draggable={draggable}
        loading={eager ? "eager" : "lazy"}
        decoding="async"
        onError={({ currentTarget }) => handleFailure(currentTarget)}
      />
    </picture>
  );
}
