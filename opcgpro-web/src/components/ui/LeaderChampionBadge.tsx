"use client";

import { useEffect, useMemo, useState } from "react";
import { getCard, loadCardSet } from "@/data/CardLoader";
import styles from "./LeaderChampionBadge.module.css";

/** 取角色名的最后一段：波特卡斯·D·艾斯 → 艾斯，多弗朗明哥保持完整。 */
export function leaderChampionName(leaderNumber: string): string {
  const name = getCard(leaderNumber)?.name?.trim();
  if (!name) return leaderNumber;
  const parts = name.split(/[·・.]/).map((part) => part.trim()).filter(Boolean);
  return parts.at(-1) || name;
}

export function LeaderChampionBadge({
  leaderNumber,
  className = "",
}: {
  leaderNumber?: string | null;
  className?: string;
}) {
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!leaderNumber || getCard(leaderNumber)) return;
    let active = true;
    void loadCardSet(leaderNumber.split("-")[0]).then(() => {
      if (active) setRevision((value) => value + 1);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [leaderNumber]);

  const title = useMemo(() => {
    void revision;
    return leaderNumber ? `最强${leaderChampionName(leaderNumber)}` : "";
  }, [leaderNumber, revision]);

  if (!leaderNumber) return null;
  return (
    <span
      data-leader-champion={leaderNumber}
      className={`${styles.badge} inline-flex max-w-full shrink-0 flex-col overflow-hidden rounded-md border px-1.5 py-0.5 leading-none shadow-[0_1px_8px_rgba(251,191,36,.25)] ${className}`}
      title={`${title}（${leaderNumber}）`}
    >
      <span className={`${styles.name} truncate font-black tracking-wide`}>
        <span className={`${styles.star} mr-0.5`} aria-hidden="true">✦</span>{title}
      </span>
      <span className={`${styles.number} mt-0.5 truncate font-mono font-bold tracking-[0.08em]`}>{leaderNumber}</span>
    </span>
  );
}

export function LeaderChampionBadgeList({
  leaderNumbers,
  maxVisible = 2,
  className = "",
}: {
  leaderNumbers?: string[];
  maxVisible?: number;
  className?: string;
}) {
  const unique = Array.from(new Set((leaderNumbers ?? []).filter(Boolean)));
  if (unique.length === 0) return null;
  const visible = unique.slice(0, maxVisible);
  const remaining = unique.length - visible.length;
  return (
    <span className={`${styles.list} flex min-w-0 flex-wrap items-center gap-1 ${className}`}>
      {visible.map((leaderNumber) => <LeaderChampionBadge key={leaderNumber} leaderNumber={leaderNumber} />)}
      {remaining > 0 && <span className="rounded bg-amber-500/15 px-1.5 py-1 text-[10px] font-bold text-amber-200">+{remaining}</span>}
    </span>
  );
}
