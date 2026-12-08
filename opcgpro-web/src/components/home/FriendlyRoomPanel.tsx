"use client";

import { useCardArtVersion } from "@/hooks/useCardArtVersion";
import CopyCodeButton from "./CopyCodeButton";
import PlayerName from "@/components/ui/PlayerName";

import { useEffect, useState } from "react";
import { useNetStore } from "@/store/netStore";
import { HomeRequest } from "@/net/HomeProtocol";
import { loadAllDecks, getSpriteMap, subscribeDecksUpdated, type SavedDeck } from "@/data/DeckMapper";
import { advanceImageFallback, CARD_BACK_SRC, thumbSrc } from "@/lib/sprite";

export default function FriendlyRoomPanel() {
  useCardArtVersion();
  const room    = useNetStore((s) => s.friendlyRoom);
  const account = useNetStore((s) => s.account);
  const connState = useNetStore((s) => s.connState);
  const [decks, setDecks]     = useState<Record<string, SavedDeck>>({});
  const [picking, setPicking] = useState(false);

  useEffect(() => {
    const refresh = () => setDecks(loadAllDecks());
    refresh();
    return subscribeDecksUpdated(refresh);
  }, []);

  if (!room) return null;

  const myIndex  = room.players.findIndex((p) => p.account === account);
  const oppIndex = myIndex === 0 ? 1 : 0;
  const me  = room.players[myIndex];
  const opp = room.players[oppIndex];
  const myScore  = room.scores[myIndex] ?? 0;
  const oppScore = room.scores[oppIndex] ?? 0;

  const selectDeck = (name: string) => {
    const saved = loadAllDecks()[name];
    if (!saved) return;
    const cards = [saved.leader, ...saved.cards].join("\n");
    if (typeof window !== "undefined") {
      sessionStorage.setItem("grandumi_spriteMap", JSON.stringify(getSpriteMap(name)));
    }
    HomeRequest.friendlySelectDeck(cards, name);
    setPicking(false);
  };

  const toggleReady = () => HomeRequest.friendlyReady(!me?.ready);
  const leave = () => HomeRequest.friendlyLeave();
  const canReady = !!me?.deckName && !!opp && room.state === "lobby" && connState === "connected";

  const deckEntries = Object.entries(decks);

  return (
    <section
      aria-labelledby="friendly-room-title"
      className="flex h-full flex-col items-center gap-5 overflow-y-auto px-4 py-5 @[640px]:p-8"
    >
      <h1 id="friendly-room-title" className="text-center text-xl font-bold text-on-surface @[640px]:text-2xl">
        {room.origin === "roomCode" ? "房间码友谊战" : "友谊战房间"}
      </h1>

      <div
        data-friendly-room-gameplay={room.hexMode ? "hex" : "normal"}
        className={`flex min-h-11 w-full max-w-md items-center justify-between gap-3 rounded-xl border px-4 py-2.5 ${
          room.hexMode
            ? "border-primary/40 bg-primary-tint text-primary"
            : "border-outline bg-surface text-on-surface"
        }`}
      >
        <span className="text-sm font-black">{room.hexMode ? "海克斯模式" : "普通模式"}</span>
        <span className="text-xs opacity-75">禁卡表 {room.applyBanList ? "已启用" : "未启用"}</span>
      </div>

      {room.roomCode && (
        <div className="flex w-full max-w-md items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-primary-tint px-4 py-3">
          <div className="min-w-0">
            <p className="text-sm text-on-surface-muted">等待对手加入，房间码</p>
            <p className="select-all truncate font-mono text-2xl font-black tracking-widest text-primary">{room.roomCode}</p>
          </div>
          <CopyCodeButton code={room.roomCode} label="复制房间码" />
        </div>
      )}

      {connState !== "connected" && (
        <p role="status" className="w-full max-w-md rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm leading-5 text-warning">
          {connState === "recovering" ? "连接已恢复，正在同步房间状态…" : "连接中断，房间将保留 30 秒等待重连…"}
        </p>
      )}

      {/* 比分 */}
      <div className="flex w-full max-w-md items-center justify-center gap-3">
        <span className="min-w-0 flex-1 truncate text-right text-sm text-on-surface-muted">{me?.name ?? "我"}</span>
        <span className="text-3xl font-black text-primary">{myScore} : {oppScore}</span>
        <span className="min-w-0 flex-1 truncate text-sm text-on-surface-muted">{opp?.name ?? "对方"}</span>
      </div>

      {/* 双方状态卡 */}
      <div className="grid w-full max-w-md grid-cols-1 gap-3 @[640px]:grid-cols-2">
        <PlayerCard title="我"   name={me?.name}  deckName={me?.deckName}  ready={me?.ready} connected={me?.connected} mine />
        <PlayerCard title="对手" name={opp?.name} deckName={opp?.deckName} ready={opp?.ready} connected={opp?.connected} waiting={!opp} />
      </div>

      {/* 操作区 */}
      <div className="flex w-full max-w-md flex-col items-center gap-3">
        <button
          type="button"
          onClick={() => setPicking((v) => !v)}
          disabled={room.state !== "lobby" || connState !== "connected"}
          className="min-h-12 w-full rounded-xl border border-outline bg-surface-subtle px-3 text-sm text-on-surface transition-colors hover:border-primary disabled:text-on-surface-muted"
        >
          {me?.deckName ? `已选：${me.deckName}（点击更换）` : "选择卡组"}
        </button>

        {picking && (
          <div className="flex max-h-52 w-full flex-col gap-1 overflow-y-auto rounded-xl border border-outline bg-surface p-2">
            {deckEntries.length === 0 ? (
              <p className="text-on-surface-muted text-xs text-center py-3">还没有卡组，去「卡组」面板创建</p>
            ) : (
              deckEntries.map(([name, d]) => (
                <button
                  key={name}
                  onClick={() => selectDeck(name)}
                  className="flex min-h-12 items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-surface-subtle"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={thumbSrc(d.leaderSprite || CARD_BACK_SRC)}
                    alt={d.leaderName}
                    className="w-7 h-10 object-cover rounded border border-outline shrink-0"
                    onError={(e) => advanceImageFallback(e.currentTarget, [d.leaderSprite])}
                  />
                  <div className="min-w-0">
                    <p className="text-on-surface text-xs truncate">{name}</p>
                    <p className="text-on-surface-muted text-[10px] truncate">{d.leaderName}</p>
                  </div>
                </button>
              ))
            )}
          </div>
        )}

        <button
          type="button"
          onClick={toggleReady}
          disabled={!canReady}
          className={`min-h-12 w-full rounded-xl text-sm font-bold transition-[color,background-color,border-color,box-shadow,transform] ${
            !canReady
              ? "bg-surface-subtle text-on-surface-muted cursor-not-allowed"
              : me?.ready
                ? "bg-success text-on-primary hover:opacity-90"
                : "bg-primary text-on-primary hover:bg-primary-hover"
          }`}
        >
          {!opp ? "等待对手加入" : room.state === "starting" ? "正在创建对局…" : me?.ready ? "✓ 已准备（点击取消）" : "准备"}
        </button>

        {me?.ready && opp?.ready && (
          <p className="text-xs text-success">双方已准备，即将开始对战…</p>
        )}

        <button
          type="button"
          onClick={leave}
          className="mt-1 min-h-11 rounded-lg px-4 text-sm text-on-surface-muted transition-colors hover:bg-surface hover:text-error"
        >
          退出房间
        </button>
      </div>
    </section>
  );
}

function PlayerCard({ title, name, deckName, ready, connected, mine, waiting }: {
  title: string;
  name?: string;
  deckName?: string | null;
  ready?: boolean;
  connected?: boolean;
  mine?: boolean;
  waiting?: boolean;
}) {
  return (
    <div className={`flex w-full flex-col items-center gap-2 rounded-xl border-2 p-4 ${
      mine ? "border-primary/60 bg-primary/5" : "border-outline bg-surface"
    }`}>
      <span className="text-sm text-on-surface-muted">{title}</span>
      <p className="text-on-surface font-bold text-sm truncate w-full text-center">{waiting ? "等待加入…" : <PlayerName name={name ?? "?"} align="center" />}</p>
      <p className="text-on-surface-muted text-xs truncate w-full text-center">{waiting ? "房间码已开放" : (deckName ?? "未选卡组")}</p>
      <span className={`text-sm font-bold ${ready ? "text-success" : "text-on-surface-muted"}`}>
        {waiting ? "等待中" : connected === false ? "重连中" : ready ? "已准备" : "未准备"}
      </span>
    </div>
  );
}
