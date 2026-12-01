"use client";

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
        "relative h-full w-full overflow-hidden rounded-[inherit] border-2 border-sky-200/55 bg-linear-to-br from-sky-950 via-blue-950 to-slate-950 shadow-inner",
        className,
      )}
      role={decorative ? undefined : "img"}
      aria-hidden={decorative || undefined}
      aria-label={decorative ? undefined : "经典卡背"}
      data-card-back="classic"
    >
      <div className="absolute inset-[7%] rounded-[10%] border border-sky-300/30" />
      <div className="absolute inset-0 opacity-45 [background-image:repeating-linear-gradient(135deg,transparent_0_9px,rgba(255,255,255,0.12)_10px_11px,transparent_12px_20px)]" />
      <div
        className="absolute left-1/2 top-1/2 grid aspect-square w-[58%] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full ring-1 bg-sky-300/15 ring-sky-200/35"
      >
        <span className="font-black tracking-tighter text-sky-100 drop-shadow">G</span>
      </div>
      <span className="absolute left-1/2 top-[13%] h-[2px] w-[36%] -translate-x-1/2 rounded-full bg-sky-300/30" />
      <span className="absolute bottom-[13%] left-1/2 h-[2px] w-[36%] -translate-x-1/2 rounded-full bg-sky-300/30" />
    </div>
  );
}
