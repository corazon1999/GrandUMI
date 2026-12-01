"use client";

import { useEffect, useMemo, useState } from "react";
import { HomeRequest } from "@/net/HomeProtocol";
import { useNetStore, type ChatDecorationItem, type ChatDecorationSlot } from "@/store/netStore";
import { useLanguage } from "@/i18n/LanguageProvider";
import { normalizeHunterCopy } from "@/lib/rankAffiliation";
import { orderOwnedChatDecorationItems } from "@/lib/chatDecorationExchange.mjs";

const CHAT_DECORATION_SLOTS: Array<{
  slot: ChatDecorationSlot;
  label: string;
}> = [
  { slot: "opening", label: "开场台词" },
  { slot: "victory", label: "胜利宣言" },
];

const CHAT_DECORATION_RARITY_LABELS: Record<ChatDecorationItem["rarity"], string> = {
  common: "普通",
  rare: "稀有",
  epic: "史诗",
  legendary: "传说",
};

function chatDecorationPreviewClass(styleToken: string): string {
  if (["sunset", "feast"].includes(styleToken))
    return "border-orange-300/70 from-orange-950 via-rose-950 to-slate-950 text-orange-50";
  if (["tide", "shock", "navy"].includes(styleToken))
    return "border-cyan-300/70 from-cyan-950 via-blue-950 to-slate-950 text-cyan-50";
  if (["gold", "wanted"].includes(styleToken))
    return "border-amber-200/75 from-amber-950 via-yellow-950 to-stone-950 text-amber-50";
  if (["haki", "emperor"].includes(styleToken))
    return "border-fuchsia-300/75 from-fuchsia-950 via-purple-950 to-slate-950 text-fuchsia-50";
  if (styleToken === "leaf")
    return "border-emerald-300/70 from-emerald-950 via-teal-950 to-slate-950 text-emerald-50";
  if (styleToken === "ember")
    return "border-red-300/75 from-red-950 via-orange-950 to-slate-950 text-red-50";
  return "border-slate-300/60 from-slate-700 via-slate-900 to-gray-950 text-slate-50";
}

export function ChatDecorationExchangePanel() {
  const { locale, t } = useLanguage();
  const connState = useNetStore((state) => state.connState);
  const exchange = useNetStore((state) => state.chatDecorationExchange);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const snapshot = exchange.snapshot;
  const items = useMemo(
    () => orderOwnedChatDecorationItems(snapshot?.items ?? []),
    [snapshot],
  );
  const selected = items.find((item) => item.id === selectedId)
    ?? items[0]
    ?? null;
  const equippedBySlot = new Map<ChatDecorationSlot, ChatDecorationItem>(
    items.flatMap((item) => item.equippedSlots.map((slot) => [slot, item] as const)),
  );
  const numberLocale = locale === "zh-CN" ? "zh-CN" : locale;

  useEffect(() => {
    if (connState === "connected") HomeRequest.requestChatDecorationExchangeSnapshot();
  }, [connState]);

  const runSelectedAction = () => {
    if (!selected || exchange.pendingRequestId) return;
    if (selected.owned || !selected.availableForPurchase) return;
    HomeRequest.purchaseChatDecoration(selected.id, selected.priceBerries);
  };

  const equipSelected = (slot: ChatDecorationSlot) => {
    if (!selected?.owned || exchange.pendingRequestId || selected.equippedSlots.includes(slot)) return;
    HomeRequest.equipChatDecoration(selected.id, slot);
  };

  const selectedActionLabel = t(!selected
    ? "请选择装饰"
    : exchange.pendingAction === "purchase"
      ? "购买确认中…"
      : exchange.pendingAction === "equip"
        ? "装配确认中…"
        : exchange.pendingAction === "snapshot"
          ? "同步余额中…"
          : !selected.availableForPurchase
            ? "历史拥有 · 已下架"
            : selected.owned
              ? "已永久拥有"
              : snapshot && snapshot.balanceBerries < selected.priceBerries
                ? "额度不足"
                : "永久购买");
  const selectedActionDisabled = !selected
    || Boolean(exchange.pendingRequestId)
    || !selected.availableForPurchase
    || selected.owned
    || (!selected.owned && Boolean(snapshot && snapshot.balanceBerries < selected.priceBerries));

  return (
    <section
      data-chat-decoration-exchange
      className="h-full overflow-y-auto overscroll-contain bg-[radial-gradient(circle_at_top_right,rgba(120,53,15,0.2),transparent_42%)] px-3 py-4 pb-[max(1rem,var(--layout-safe-bottom,env(safe-area-inset-bottom)))] @[640px]:px-5 @[640px]:py-5"
    >
      <div className="mx-auto max-w-7xl space-y-4">
        <header className="flex flex-col gap-3 rounded-2xl border border-amber-300/20 bg-slate-950/80 p-4 shadow-xl shadow-black/20 @[720px]:flex-row @[720px]:items-center @[720px]:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span aria-hidden="true" className="text-2xl">☠️</span>
              <div>
                <h1 className="text-xl font-black text-white">{t("聊天装饰交易所")}</h1>
                <p className="text-xs text-slate-400">{t("永久拥有后，可分别设为自动开场台词和胜利宣言。")}</p>
              </div>
            </div>
            {snapshot && <p className="mt-2 max-w-2xl text-[11px] leading-relaxed text-slate-500">{t(normalizeHunterCopy(snapshot.walletRule))}</p>}
          </div>
          <div className="flex min-w-[15rem] items-center justify-between gap-3 rounded-xl border border-amber-300/25 bg-amber-950/25 px-4 py-3">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.16em] text-amber-300">{t("本赛季语录额度")}</p>
              <p className="mt-1 text-2xl font-black tabular-nums text-amber-50">
                <span data-chat-decoration-wallet-balance={snapshot?.balanceBerries ?? undefined}>
                  {snapshot ? snapshot.balanceBerries.toLocaleString(numberLocale) : "—"}
                </span>
                <span className="ml-1 text-sm text-amber-300">{t("贝里")}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => HomeRequest.requestChatDecorationExchangeSnapshot()}
              disabled={Boolean(exchange.pendingRequestId) || connState !== "connected"}
              className="min-h-14 min-w-14 rounded-xl border border-amber-300/20 bg-slate-900 px-3 text-xs font-bold text-amber-100 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {t("刷新")}
            </button>
          </div>
        </header>

        {exchange.error && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-400/30 bg-red-950/25 px-4 py-3 text-sm text-red-200">
            <span>{exchange.error}</span>
            <button
              type="button"
              onClick={() => HomeRequest.requestChatDecorationExchangeSnapshot()}
              disabled={Boolean(exchange.pendingRequestId) || connState !== "connected"}
              className="min-h-14 rounded-lg bg-red-800 px-4 text-xs font-bold text-white disabled:opacity-50"
            >
              {t("重新同步")}
            </button>
          </div>
        )}

        {!snapshot ? (
          <div className="grid min-h-72 place-items-center rounded-2xl border border-slate-800 bg-slate-950/60 p-8 text-center text-sm text-slate-500">
            <div>
              <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-2 border-slate-700 border-t-amber-300" />
              <p>{t(exchange.error ? "等待重新同步交易所…" : "正在读取交易所目录与权威余额…")}</p>
            </div>
          </div>
        ) : selected ? (
          <>
            <div className="grid gap-4 rounded-2xl border border-slate-800 bg-slate-950/70 p-4 @[760px]:grid-cols-[minmax(0,1fr)_minmax(17rem,0.7fr)] @[760px]:items-center">
              <div>
                <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded-full bg-violet-950 px-2.5 py-1 font-bold text-violet-200">
                    {t(CHAT_DECORATION_RARITY_LABELS[selected.rarity])}
                  </span>
                  {selected.owned && <span className="rounded-full bg-emerald-950 px-2.5 py-1 font-bold text-emerald-200">{t("已拥有")}</span>}
                  {!selected.availableForPurchase && <span className="rounded-full bg-slate-800 px-2.5 py-1 font-bold text-slate-300">{t("历史拥有 · 已下架")}</span>}
                  {selected.equippedSlots.length > 0 && <span className="rounded-full bg-amber-950 px-2.5 py-1 font-bold text-amber-200">{t("已装配")}</span>}
                </div>
                <h2 className="text-2xl font-black text-white">{t(selected.name)}</h2>
                <p className="mt-1 text-xs text-slate-500">
                  {selected.availableForPurchase
                    ? t("永久所有权 · 同一句语录可同时用于开场与胜利")
                    : t("历史藏品仍可装配和演出，不再开放购买。")}
                </p>
                {selected.owned && (
                  <fieldset data-chat-decoration-equip-actions className="mt-4">
                    <legend className="mb-2 text-[10px] font-black uppercase tracking-[0.16em] text-slate-500">
                      {t("自动触发位置")}
                    </legend>
                    <div className="grid gap-2 @[520px]:grid-cols-2">
                      {CHAT_DECORATION_SLOTS.map((option) => {
                        const equipped = equippedBySlot.get(option.slot);
                        const isSelectedEquipped = selected.equippedSlots.includes(option.slot);
                        return (
                          <div key={option.slot} className="rounded-xl border border-slate-700 bg-slate-900/85 p-2.5">
                            <div className="mb-2 flex items-center justify-between gap-2">
                              <span className="text-xs font-black text-slate-200">{t(option.label)}</span>
                              <span className="max-w-[9rem] truncate text-[10px] text-slate-500">
                                {equipped ? t(equipped.name) : t("未设置")}
                              </span>
                            </div>
                            <button
                              type="button"
                              data-chat-decoration-equip-slot={option.slot}
                              onClick={() => equipSelected(option.slot)}
                              disabled={Boolean(exchange.pendingRequestId) || isSelectedEquipped}
                              aria-pressed={isSelectedEquipped}
                              className={`min-h-14 w-full rounded-lg px-3 text-xs font-black transition-colors ${
                                isSelectedEquipped
                                  ? "bg-emerald-900/70 text-emerald-200 ring-1 ring-emerald-400/30"
                                  : "bg-amber-400 text-slate-950 hover:bg-amber-300 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400"
                              }`}
                            >
                              {t(isSelectedEquipped ? `已设为${option.label}` : `设为${option.label}`)}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </fieldset>
                )}
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <div>
                    {selected.availableForPurchase ? (
                      <p className="text-xl font-black tabular-nums text-amber-200">{selected.priceBerries.toLocaleString(numberLocale)} {t("贝里")}</p>
                    ) : (
                      <p className="text-sm font-black text-slate-400">{t("历史藏品 · 已下架")}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    data-chat-decoration-purchase
                    onClick={runSelectedAction}
                    disabled={selectedActionDisabled}
                    className="min-h-14 min-w-[10rem] rounded-xl bg-gradient-to-r from-orange-500 to-amber-400 px-5 text-sm font-black text-slate-950 shadow-lg shadow-orange-950/30 hover:from-orange-400 hover:to-amber-300 disabled:cursor-not-allowed disabled:from-slate-700 disabled:to-slate-700 disabled:text-slate-400 disabled:shadow-none"
                  >
                    {selectedActionLabel}
                  </button>
                </div>
              </div>
              <div>
                <p className="mb-2 text-[10px] font-black uppercase tracking-[0.16em] text-slate-500">{t("领袖语录气泡预览")}</p>
                <div
                  data-chat-decoration-preview
                  data-style-token={selected.styleToken}
                  className={`relative rounded-2xl border bg-gradient-to-br px-5 py-4 text-sm font-bold leading-relaxed shadow-2xl ring-1 ring-white/10 ${chatDecorationPreviewClass(selected.styleToken)}`}
                >
                  <span className="mb-1 block text-[10px] font-black uppercase tracking-wider opacity-65">{t(selected.name)}</span>
                  {t(selected.text)}
                  <span aria-hidden="true" className="absolute -right-2 top-1/2 h-4 w-4 -translate-y-1/2 rotate-45 border-r border-t border-current bg-slate-950/80" />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 @[620px]:grid-cols-2 @[1080px]:grid-cols-3">
              {items.map((item) => {
                const active = item.id === selected.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-chat-decoration-item={item.id}
                    data-chat-decoration-owned={item.owned ? "true" : "false"}
                    onClick={() => {
                      setSelectedId(item.id);
                    }}
                    aria-pressed={active}
                    className={`min-h-36 rounded-2xl border p-4 text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 ${
                      active
                        ? "border-amber-300/70 bg-amber-950/25 shadow-lg shadow-amber-950/20"
                        : "border-slate-800 bg-slate-950/65 hover:border-slate-600 hover:bg-slate-900"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-base font-black text-white">{t(item.name)}</p>
                        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-400">{t(item.text)}</p>
                      </div>
                      <span className="shrink-0 rounded-full bg-slate-800 px-2 py-1 text-[10px] font-bold text-slate-300">
                        {t(CHAT_DECORATION_RARITY_LABELS[item.rarity])}
                      </span>
                    </div>
                    <div className="mt-4 flex items-end justify-between gap-2">
                      <span className={`text-sm font-black tabular-nums ${item.availableForPurchase ? "text-amber-200" : "text-slate-500"}`}>
                        {item.availableForPurchase
                          ? `${item.priceBerries.toLocaleString(numberLocale)} ${t("贝里")}`
                          : t("历史藏品 · 已下架")}
                      </span>
                      <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${
                        item.equippedSlots.length > 0
                          ? "bg-amber-950 text-amber-200"
                          : item.owned
                            ? "bg-emerald-950 text-emerald-200"
                            : "bg-slate-800 text-slate-400"
                      }`}>
                        {item.equippedSlots.length > 0
                          ? item.equippedSlots.map((slot) => t(CHAT_DECORATION_SLOTS.find((option) => option.slot === slot)?.label ?? slot)).join(" / ")
                          : t(item.owned ? "已拥有" : "未拥有")}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-10 text-center text-sm text-slate-500">{t("暂无聊天装饰。")}</div>
        )}
      </div>
    </section>
  );
}
