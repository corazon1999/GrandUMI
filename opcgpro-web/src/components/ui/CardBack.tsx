"use client";

import { Compass } from "lucide-react";
import styles from "@/components/home/Campaign.module.css";
import { clsx } from "clsx";
import Image from "next/image";
import { useState } from "react";
import { FLAME_CARD_BACK_ID, FLAME_CARD_BACK_NAME } from "@/lib/cardBacks";
import { useSettingsStore } from "@/store/settingsStore";
import flameArt from "./flame-fruit.png";

type CardBackProps = {
  cardBackId?: string | null;
  side?: "my" | "opponent";
  className?: string;
  decorative?: boolean;
  lazy?: boolean;
};

export default function CardBack(props: CardBackProps) {
  return props.cardBackId === FLAME_CARD_BACK_ID ? <FlameBack {...props} /> : <ClassicBack {...props} />;
}

function FlameBack({ side, className, decorative }: CardBackProps) {
  const hidden = useSettingsStore(state => side === "opponent" && state.hideOpponentCardBack);
  const [failed, setFailed] = useState(false);
  if (hidden || failed) return <ClassicBack className={className} decorative={decorative} />;
  return (
    <Image src={flameArt} unoptimized loading="eager" draggable={false}
      data-card-back={FLAME_CARD_BACK_ID} alt={decorative ? "" : FLAME_CARD_BACK_NAME + "卡背"}
      className={clsx("relative block h-full w-full rounded-[inherit] object-cover", className)}
      onError={() => setFailed(true)} />
  );
}

function ClassicBack({ className, decorative = false }: CardBackProps) {
  return (
    <div
      className={clsx(
        styles.classicBack,
        "relative h-full w-full overflow-hidden rounded-[inherit]",
        className,
      )}
      role={decorative ? undefined : "img"}
      aria-hidden={decorative || undefined}
      aria-label={decorative ? undefined : "经典卡背"}
      data-card-back="classic"
    >
      <Compass className={styles.classicCompass} strokeWidth={1.4} aria-hidden="true" />
    </div>
  );
}
