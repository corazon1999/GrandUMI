"use client";

import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import Modal from "@/components/ui/Modal";
import { TextField } from "@/components/ui/FormControls";
import { BTN_PRIMARY, BTN_SECONDARY, EMPTY } from "@/components/ui/SiteChrome";
import { getAllCachedCards } from "@/data/CardLoader";
import { useContentVersion } from "@/hooks/useCardArtVersion";
import { useDeckStore, FORMAT_RULES, isCardAllowedByLeaderRule } from "@/store/deckStore";
import { colorMatch } from "@/lib/cardSearch";
import { COLOR_DISPLAY_NAMES, COLOR_STYLES, parseCardColors, type ColorDisplayName } from "@/lib/colorMap";
import { advanceImageFallback, thumbSrc } from "@/lib/sprite";
import type { CardData } from "@/types/card";

/**
 * 参考稿 31 · 更换领袖（920px）。
 * 当前领袖 + 颜色兼容提示、搜索与六色筛选、候选领袖网格都收进弹窗；
 * 选中先暂存，点「确认更换」才调用 deckStore.setLeader，取消不改动卡组。
 */
export default function ChangeLeaderModal({
  open,
  onClose,
  onOpenPool,
}: {
  open: boolean;
  onClose: () => void;
  onOpenPool: () => void;
}) {
  const contentVersion = useContentVersion();
  const format = useDeckStore((state) => state.format);
  const currentLeader = useDeckStore((state) => state.leader);
  const entries = useDeckStore((state) => state.entries);
  const setLeader = useDeckStore((state) => state.setLeader);
  const [query, setQuery] = useState("");
  const [color, setColor] = useState<ColorDisplayName | null>(null);
  const [pending, setPending] = useState<CardData | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setColor(null);
    setPending(currentLeader);
    setError("");
  }, [open, currentLeader]);

  const candidates = useMemo(() => {
    const whitelist = FORMAT_RULES[format].leaderSetWhitelist;
    const keyword = query.trim().toLocaleLowerCase();
    return getAllCachedCards().filter((card) =>
      card.type === "Leader" &&
      card.playability !== "pending" &&
      (!whitelist || whitelist.includes(card.number.split("-")[0])) &&
      (!color || parseCardColors(card.color).includes(color)) &&
      (!keyword ||
        card.name.toLocaleLowerCase().includes(keyword) ||
        card.number.toLocaleLowerCase().includes(keyword) ||
        card.keyWords.some((word) => word.toLocaleLowerCase().includes(keyword))),
    );
  }, [contentVersion, color, format, query]);

  // 换领袖会让颜色或领航规则不符的卡自动离场，提前把数量说清楚。
  const removedCount = pending
    ? entries.reduce(
      (count, entry) =>
        colorMatch(pending.color, entry.card.color) && isCardAllowedByLeaderRule(pending, entry.card).ok
          ? count
          : count + entry.count,
      0,
    )
    : 0;

  const confirm = () => {
    if (!pending) return;
    if (pending.number === currentLeader?.number) {
      onClose();
      return;
    }
    setLeader(pending);
    if (useDeckStore.getState().leader?.number === pending.number) {
      onClose();
      return;
    }
    setError(useDeckStore.getState().notice?.message ?? "该领袖暂时不可用，请换一位。");
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      eyebrow="DECK BUILDER · LEADER"
      title="更换领袖"
      size="xl"
      mobileSheet
      footer={
        <>
          {/* 尚未选过领袖时，牌池是手机端更顺手的入口，保留原跳转。 */}
          {!currentLeader && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenPool();
              }}
              className="mr-auto text-label-md text-primary transition-colors hover:underline"
            >
              在牌池中挑选
            </button>
          )}
          <button type="button" onClick={onClose} className={BTN_SECONDARY}>取消</button>
          <button type="button" onClick={confirm} disabled={!pending} className={BTN_PRIMARY}>确认更换</button>
        </>
      }
    >
      <div className="flex flex-col gap-6">
        <div className="grid grid-cols-1 items-center gap-4 border-b border-outline pb-6 md:grid-cols-12">
          <div className="flex items-center gap-4 md:col-span-5">
            <div
              className={
                "flex aspect-[5/7] w-14 shrink-0 items-center justify-center overflow-hidden rounded-[6px] bg-surface-background " +
                (currentLeader?.sprite ? "border border-primary" : "border border-dashed border-outline")
              }
            >
              {currentLeader?.sprite ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={thumbSrc(currentLeader.sprite)}
                  alt={currentLeader.name}
                  loading="lazy"
                  className="size-full object-cover object-top"
                  onError={(event) => advanceImageFallback(event.currentTarget, [currentLeader.sprite, currentLeader.image])}
                />
              ) : (
                <span className="text-label-sm text-primary">当前</span>
              )}
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <span className="text-label-sm text-on-surface-muted">当前领袖</span>
              <span className="truncate text-title-md text-on-surface">{currentLeader?.name ?? EMPTY}</span>
              <span className="font-mono text-mono-sm text-on-surface-muted">
                {currentLeader
                  ? `颜色 ${parseCardColors(currentLeader.color).join("/")} · 战力 ${currentLeader.power || EMPTY}`
                  : "尚未选择领袖"}
              </span>
            </div>
          </div>
          <p className="flex items-center gap-2 text-label-sm text-on-surface-muted md:col-span-7 md:border-l md:border-outline md:pl-6">
            <span
              aria-hidden="true"
              className={"size-2 shrink-0 rounded-full " + (removedCount ? "bg-warning" : "bg-success")}
            />
            {!pending
              ? "选择一位领袖后显示颜色兼容情况。"
              : removedCount
                ? `切换到该领袖将自动移除 ${removedCount} 张颜色或领航规则不符的卡牌。`
                : "当前卡组与该领袖颜色兼容，切换不会移除卡牌。"}
          </p>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="relative w-full sm:w-64">
            <Search size={18} aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-on-surface-muted" />
            <TextField
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索领袖名称或卡号"
              aria-label="搜索领袖"
              className="pl-9"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="按颜色筛选领袖">
            {COLOR_DISPLAY_NAMES.map((name) => {
              const active = color === name;
              return (
                <button
                  key={name}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setColor(active ? null : name)}
                  className={
                    "rounded-[4px] border px-2.5 py-1 text-label-sm transition-colors duration-state-change " +
                    (name === "黄" ? "text-on-surface " : "text-on-primary ") +
                    COLOR_STYLES[name].bg + " " +
                    (active ? "border-primary ring-2 ring-primary/40" : "border-outline")
                  }
                >
                  {name}
                </button>
              );
            })}
          </div>
        </div>

        {error && <p role="alert" className="text-label-sm text-error">{error}</p>}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {candidates.map((card) => {
            const selected = card.number === pending?.number;
            return (
              <button
                key={card.number}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  setPending(card);
                  setError("");
                }}
                className={
                  "flex flex-col gap-2 rounded-[8px] p-3 text-left transition-colors duration-state-change [contain-intrinsic-size:180px_280px] [content-visibility:auto] " +
                  (selected
                    ? "border-2 border-primary bg-surface"
                    : "border border-outline bg-surface hover:border-outline-strong")
                }
              >
                <span className="flex aspect-[5/7] w-full items-center justify-center overflow-hidden rounded-[4px] border border-outline bg-surface-background">
                  {card.sprite ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={thumbSrc(card.sprite)}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="size-full object-cover object-top"
                      onError={(event) => advanceImageFallback(event.currentTarget, [card.sprite, card.image])}
                    />
                  ) : (
                    <span className="font-mono text-mono-sm text-on-surface-muted">{EMPTY}</span>
                  )}
                </span>
                <span className="flex flex-col gap-0.5">
                  <span className={"truncate text-label-md " + (selected ? "text-primary" : "text-on-surface")}>{card.name}</span>
                  <span className="truncate font-mono text-mono-sm text-on-surface-muted">{selected ? "已选中" : card.number}</span>
                </span>
              </button>
            );
          })}
          {candidates.length === 0 && (
            <p className="col-span-2 py-8 text-center text-body-sm text-on-surface-muted sm:col-span-4">
              没有匹配的领袖，换个关键词或颜色试试。
            </p>
          )}
        </div>
      </div>
    </Modal>
  );
}
