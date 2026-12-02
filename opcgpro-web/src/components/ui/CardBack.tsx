"use client";

import { Compass } from "lucide-react";
import styles from "@/components/home/Campaign.module.css";
import { clsx } from "clsx";

export default function CardBack({ className, decorative = false }: {
  cardBackId?: string | null;
  side?: "my" | "opponent";
  className?: string;
  decorative?: boolean;
  lazy?: boolean;
}) {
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
