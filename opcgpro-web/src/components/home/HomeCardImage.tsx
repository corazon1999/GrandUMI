"use client";

import CardArtImage from "@/components/ui/CardArtImage";

export interface HomeCardPreview {
  number: string;
  name: string;
  color: string;
  rarity: string;
  image: string;
  fallbackImage?: string;
  pending: boolean;
}

export default function HomeCardImage({ card, className, sizes, eager, highRes }: {
  card: HomeCardPreview;
  className?: string;
  sizes?: string;
  eager?: boolean;
  highRes?: boolean;
}) {
  return <CardArtImage art={card.image} fallbackImage={card.fallbackImage} alt="" className={className} sizes={sizes} eager={eager} highRes={highRes} />;
}
