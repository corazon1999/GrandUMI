"use client";

import Image from "next/image";
import { advanceImageFallback, displaySrc, thumbSrc } from "@/lib/sprite";

export interface HomeCardPreview {
  number: string;
  name: string;
  color: string;
  rarity: string;
  image: string;
  pending: boolean;
}

export default function HomeCardImage({ card, className, large = false, eager = false }: {
  card: HomeCardPreview;
  className?: string;
  large?: boolean;
  eager?: boolean;
}) {
  return (
    <Image
      src={large ? displaySrc(card.image) : thumbSrc(card.image)}
      width={256}
      height={358}
      alt=""
      loading={eager ? "eager" : "lazy"}
      sizes={large ? "(max-width: 600px) 34vw, 180px" : "(max-width: 600px) 42vw, 175px"}
      onError={(event) => advanceImageFallback(event.currentTarget, [card.image])}
      className={className}
    />
  );
}
