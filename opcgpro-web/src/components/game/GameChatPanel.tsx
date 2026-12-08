"use client";

import PlayerName from "@/components/ui/PlayerName";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import FriendsPanel from "@/components/home/FriendsPanel";
import GameOverlayPortal from "@/components/ui/GameOverlayPortal";
import { eventBus } from "@/net/eventBus";
import { GameRequest } from "@/net/GameRequest";
import { useNetStore } from "@/store/netStore";
import { useGameStore } from "@/store/gameStore";
import { useLayoutQuarterTurn } from "@/components/ui/ResponsiveScope";
import SpectatorArena from "@/components/game/SpectatorArena";
import GameMenu from "@/components/game/GameMenu";
import MobileTurnExtensionButton from "@/components/game/MobileTurnExtensionButton";
import { useLanguage } from "@/i18n/LanguageProvider";
import { useTournamentClock } from "@/net/TournamentClient";
import { appendGameChatMessage, gameChatChannels, gameChatChannelLabel, type GameChatChannel } from "@/lib/gameChatChannels";

/** 左下角局内聊天与独立好友中心入口。 */

const PRESETS = [
  "你好",
  "好牌！",
  "谢谢",
  "手下留情",
  "该你了",
  "认输吧",
  "GG",
  "网络卡了，稍等",
  "老板来了，等我一会",
];
const COOLDOWN_MS = 1300;

interface GameChatItem {
  code?: string | null;
  id: number;
  text: string;
  fromName: string;
  isSelf: boolean;
  fromRole: "player" | "spectator";
  channel: GameChatChannel;
}

interface ChatToast {
  code?: string | null;
  text: string;
  fromName: string;
  fromRole: "player" | "spectator";
  channel: GameChatChannel;
}

type ActiveControl = "chat" | "friends" | "spectators" | "more" | null;

export default function GameChatPanel({
  isPlayback,
  isObserver,
  onOpenFeedback,
  onSortHand,
}: {
  isPlayback: boolean;
  isObserver: boolean;
  onOpenFeedback?: () => void;
  onSortHand?: () => void;
}) {
  const rotateQuarterTurn = useLayoutQuarterTurn();
  const { t } = useLanguage();
  const myAccount = useNetStore((s) => s.account);
  const friendChatUnreadByAccount = useNetStore(
    (s) => s.friendChatUnreadByAccount,
  );
  const incomingFriendCount = useNetStore(
    (s) => s.incomingFriendRequests.length,
  );
  const opponentName = useGameStore((s) => s.opponentName);
  const roomId = useGameStore((s) => s.roomId);
  const tournament = useGameStore((s) => s.matchKind === "Tournament");
  const channelGrants = useTournamentClock((s) => s.clock?.roomId === roomId ? s.clock?.chatChannels?.join(",") : undefined);
  const channels = useMemo(() => gameChatChannels(tournament, isObserver, channelGrants?.split(",")), [tournament, isObserver, channelGrants]);
  const [requestedChannel, setRequestedChannel] = useState<GameChatChannel>(isObserver ? "spectators" : "players");
  const sendChannel = channels.includes(requestedChannel) ? requestedChannel : channels[0];
  const bothChannels = channels.length === 2;
  const canSortHand = useGameStore((s) => s.firstPlayerChosen && !!s.my && s.my.handCount > 1
    && s.my.handCardIds.length === s.my.handCount && s.my.handCardNumbers.length === s.my.handCount);
  const spectatorNames = useGameStore((s) => s.spectatorNames);
  const spectatorDetails = useGameStore((s) => s.spectatorDetails);
  const spectatorHandRequests = useGameStore((s) => s.spectatorHandRequests);
  const spectatorHandVisible = useGameStore((s) => s.spectatorHandVisible);
  const observerHandRequestStatus = useGameStore(
    (s) => s.observerHandRequestStatus,
  );
  const observerHandRequestRetryAt = useGameStore(
    (s) => s.observerHandRequestRetryAt,
  );
  const [activeControl, setActiveControl] = useState<ActiveControl>(null);
  const [muted, setMuted] = useState(false);
  const [gameInput, setGameInput] = useState("");
  const [gameMessages, setGameMessages] = useState<GameChatItem[]>([]);
  const [coolingDown, setCoolingDown] = useState(false);
  const [gameUnread, setGameUnread] = useState(0);
  const [spectatorHovered, setSpectatorHovered] = useState(false);
  const [toast, setToast] = useState<ChatToast | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [kickConfirm, setKickConfirm] = useState("");

  const open = activeControl === "chat";
  const friendsOpen = activeControl === "friends";
  const spectatorPinned = activeControl === "spectators";

  const idRef = useRef(0);
  const mutedRef = useRef(muted);
  const accountRef = useRef(myAccount);
  const openRef = useRef(open);
  const chatContextRef = useRef({ roomId, tournament, channels });
  const listRef = useRef<HTMLDivElement>(null);
  const presetsRef = useRef<HTMLDivElement>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cooldownTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const totalFriendUnread = Object.values(friendChatUnreadByAccount).reduce(
    (total, count) => total + count,
    0,
  );
  const friendAlertCount = totalFriendUnread + incomingFriendCount;

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);
  useEffect(() => {
    accountRef.current = myAccount;
  }, [myAccount]);
  useEffect(() => {
    openRef.current = open;
  }, [open]);
  useEffect(() => {
    chatContextRef.current = { roomId, tournament, channels };
  }, [roomId, tournament, channels]);
  useEffect(() => {
    setGameMessages([]);
    setGameUnread(0);
    setGameInput("");
    setToast(null);
  }, [roomId]);
  useEffect(() => {
    if (spectatorNames.length === 0 && activeControl === "spectators") {
      setActiveControl(null);
    }
  }, [activeControl, spectatorNames.length]);

  useEffect(() => {
    if (observerHandRequestStatus !== "cooldown") {
      setCooldownSeconds(0);
      return;
    }
    const update = () => {
      const remaining = Math.max(
        0,
        Math.ceil((observerHandRequestRetryAt - Date.now()) / 1000),
      );
      setCooldownSeconds(remaining);
      if (remaining === 0)
        useGameStore.getState().setObserverHandRequestStatus("idle");
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [observerHandRequestRetryAt, observerHandRequestStatus]);

  const showToast = (nextToast: ChatToast) => {
    setToast(nextToast);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 4000);
  };

  useEffect(() => {
    const handler = (message: {
      code?: string | null;
      text: string;
      fromAccount?: string;
      fromName: string;
      fromRole: "player" | "spectator";
      displaySide?: "self" | "opponent" | null;
      channel?: GameChatChannel;
      roomId?: string | null;
    }) => {
      const context = chatContextRef.current;
      if (message.roomId && context.roomId && message.roomId !== context.roomId) return;
      const channel = message.channel ?? (context.tournament ? message.fromRole === "player" ? "players" : "spectators" : "room");
      const isSelf =
        !!message.fromAccount && message.fromAccount === accountRef.current;
      if (mutedRef.current && !isSelf) return;
      const item: GameChatItem = {
        id: ++idRef.current,
        code: message.code,
        text: message.text,
        fromName: message.fromName,
        isSelf,
        fromRole: message.fromRole,
        channel,
      };
      setGameMessages((previous) => appendGameChatMessage(previous, item));
      if (!isSelf && !openRef.current) {
        if (!context.channels.includes(channel)) return;
        setGameUnread((count) => count + 1);
        showToast({
          code: item.code,
          text: item.text,
          fromName: item.fromName,
          fromRole: item.fromRole,
          channel,
        });
      }
    };
    eventBus.on("gameChat", handler);
    return () => {
      eventBus.off("gameChat", handler);
      if (toastTimer.current) clearTimeout(toastTimer.current);
      if (cooldownTimer.current) clearTimeout(cooldownTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!open || !listRef.current) return;
    listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [gameMessages, open]);

  useEffect(() => {
    const rail = presetsRef.current;
    const bar = rail?.parentElement;
    if (!open || isPlayback || !rail || !bar) return;

    const handleWheel = (event: WheelEvent) => {
      if (event.ctrlKey || rail.scrollWidth <= rail.clientWidth) return;
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY)
        ? event.deltaX : event.deltaY;
      if (!delta) return;
      const unit = event.deltaMode === 1 ? 16
        : event.deltaMode === 2 ? rail.clientWidth : 1;
      event.preventDefault();
      rail.scrollLeft += delta * unit;
    };

    // 使用非被动监听器，避免横向浏览快捷语时同时滚动聊天记录或牌桌。
    bar.addEventListener("wheel", handleWheel, { passive: false });
    return () => bar.removeEventListener("wheel", handleWheel);
  }, [open, isPlayback]);

  if (isPlayback) return null;

  const spectatorDetailsForViewer = isObserver ? [] : spectatorDetails;
  const showSpectatorIndicator = spectatorNames.length > 0;
  const showSpectatorList =
    showSpectatorIndicator && (spectatorHovered || spectatorPinned);

  const fireCooldown = () => {
    setCoolingDown(true);
    if (cooldownTimer.current) clearTimeout(cooldownTimer.current);
    cooldownTimer.current = setTimeout(
      () => setCoolingDown(false),
      COOLDOWN_MS,
    );
  };

  const sendPreset = (text: string) => {
    if (coolingDown) return;
    GameRequest.sendGameChat(text, "preset", sendChannel);
    fireCooldown();
  };

  const showMorePresets = () => {
    const rail = presetsRef.current;
    if (!rail) return;
    const atEnd = rail.scrollWidth - rail.clientWidth - rail.scrollLeft <= 1;
    rail.scrollTo({
      left: atEnd ? 0 : rail.scrollLeft + Math.max(48, rail.clientWidth - 48),
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  };

  const sendGameMessage = () => {
    const text = gameInput.trim();
    if (!text || coolingDown) return;
    GameRequest.sendGameChat(text, undefined, sendChannel);
    setGameInput("");
    fireCooldown();
  };

  const requestHand = () => {
    if (observerHandRequestStatus !== "idle") return;
    if (GameRequest.requestSpectatorHand()) {
      useGameStore.getState().setObserverHandRequestStatus("pending");
    }
  };

  const respondHandRequest = (requestId: string, accept: boolean) => {
    GameRequest.respondSpectatorHand(requestId, accept);
    useGameStore.getState().removeSpectatorHandRequest(requestId);
  };

  const kickSpectator = (account: string) => {
    if (kickConfirm !== account) {
      setKickConfirm(account);
      return;
    }
    GameRequest.kickSpectator(account);
    setKickConfirm("");
  };

  const handleMoreOpenChange = useCallback((nextOpen: boolean) => {
    setActiveControl((current) => nextOpen ? "more" : current === "more" ? null : current);
  }, []);

  return (
    <>
      {showSpectatorIndicator && (
        <SpectatorArena
          spectatorNames={spectatorNames}
          spectatorDetails={spectatorDetailsForViewer}
          muted={muted}
          onKick={kickSpectator}
          kickConfirm={kickConfirm}
        />
      )}
      <div
        data-game-chat-root
        data-layout-rotated={rotateQuarterTurn ? "true" : "false"}
        data-visual-anchor="left-bottom"
        className="pointer-events-none fixed z-50"
        style={{
          ...(rotateQuarterTurn
            ? {
                right:
                  "max(0.75rem, var(--layout-safe-right, env(safe-area-inset-right)))",
              }
            : {
                left: "calc(0.75rem + var(--layout-safe-left, env(safe-area-inset-left)))",
              }),
          bottom:
            "calc(0.75rem + var(--layout-safe-bottom, env(safe-area-inset-bottom)))",
        }}
      >
        <div
          data-game-chat-popovers
          className={`absolute flex flex-col gap-2 ${
            rotateQuarterTurn
              ? "bottom-0 right-[calc(100%+0.5rem)] items-end"
              : "bottom-[calc(100%+0.5rem)] left-0 items-start"
          }`}
        >
        {!isObserver &&
          spectatorHandRequests.map((request) => (
            <div
              key={request.requestId}
              className="pointer-events-auto w-72 max-w-[calc(100cqw-1.5rem-var(--layout-safe-left,0px)-var(--layout-safe-right,0px))] rounded-xl border border-purple-400/30 bg-slate-900/95 p-3 text-xs text-white shadow-2xl"
            >
              <p className="font-bold text-purple-200">
                <PlayerName name={request.spectatorName} /> 申请查看你的手牌
              </p>
              <p className="mt-1 text-slate-400">
                只会向这名观战者公开你当前及后续手牌。
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => respondHandRequest(request.requestId, false)}
                  className="min-h-12 rounded-lg bg-slate-700 font-bold text-slate-200 hover:bg-slate-600"
                >
                  拒绝
                </button>
                <button
                  type="button"
                  onClick={() => respondHandRequest(request.requestId, true)}
                  className="min-h-12 rounded-lg bg-emerald-700 font-bold text-white hover:bg-emerald-600"
                >
                  同意公开
                </button>
              </div>
            </div>
          ))}
        {!open && toast && (
          <div
            data-game-chat-toast
            className={`pointer-events-none max-w-[240px] rounded-lg bg-black/80 px-3 py-1.5 text-xs text-white shadow-lg ring-1 ring-white/15 ${toast.fromRole === "spectator" && toast.channel !== "players" && !isObserver ? "md:hidden" : ""}`}
            style={
              rotateQuarterTurn
                ? {
                    width:
                      "min(15rem, calc(100cqw - 5.25rem - var(--layout-safe-left, 0px) - var(--layout-safe-right, 0px)))",
                  }
                : undefined
            }
          >
            <span className="font-bold text-amber-300"><PlayerName name={toast.fromName} />：</span>
            {tournament && <span className="mr-1 text-sky-200">[{gameChatChannelLabel(toast.channel)}]</span>}
            <span data-no-i18n>{toast.code ? t(toast.text) : toast.text}</span>
          </div>
        )}

        {open && (
          <div
            data-game-chat-dialog
            className={`pointer-events-auto flex flex-col overflow-hidden rounded-xl bg-slate-900/95 shadow-2xl ring-1 ring-white/15 ${
              rotateQuarterTurn ? "" : "w-80"
            }`}
            style={
              rotateQuarterTurn
                ? {
                    width:
                      "min(20rem, calc(100cqw - 5.25rem - var(--layout-safe-left, 0px) - var(--layout-safe-right, 0px)))",
                    height:
                      "min(22rem, calc(100cqh - 1.5rem - var(--layout-safe-top, 0px) - var(--layout-safe-bottom, 0px)))",
                  }
                : undefined
            }
          >
            <div className="flex items-center justify-between border-b border-white/10 px-3 py-1.5">
              <span className="text-xs font-bold text-slate-200">{bothChannels ? "赛事聊天 · 双频道" : gameChatChannelLabel(sendChannel)}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMuted((value) => !value)}
                  className={`min-h-12 px-1 text-xs ${muted ? "text-rose-400" : "text-slate-400 hover:text-slate-200"}`}
                  title={
                    muted
                      ? "已静音局内其他玩家（点击取消）"
                      : "静音局内其他玩家"
                  }
                >
                  {muted ? "🔇 已静音" : "🔊"}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveControl(null)}
                  aria-label="收起局内聊天"
                  className="flex h-12 w-12 items-center justify-center rounded-md text-slate-400 hover:bg-white/5 hover:text-white"
                  title="收起"
                >
                  ✕
                </button>
              </div>
            </div>

            {bothChannels && (
              <div data-game-chat-channel-controls role="group" aria-label="选择发送频道，两个频道消息同时显示" className="flex shrink-0 gap-1 border-b border-white/10 px-2 py-1">
                {channels.map(channel => (
                  <button key={channel} type="button" aria-pressed={sendChannel === channel}
                    onClick={() => setRequestedChannel(channel)}
                    className={`min-h-12 min-w-12 flex-1 rounded-lg px-2 text-xs font-bold ${sendChannel === channel ? "bg-sky-800 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"}`}>
                    发至{gameChatChannelLabel(channel)}
                  </button>
                ))}
              </div>
            )}

            <div
              ref={listRef}
              data-game-chat-message-list
              className={`${rotateQuarterTurn ? "min-h-0 flex-1" : "h-40"} overflow-y-auto overscroll-contain px-3 py-2 text-xs`}
            >
              {gameMessages.filter(message => channels.includes(message.channel)).length === 0 && (
                <div className="text-slate-500">还没有消息。发个招呼吧～</div>
              )}
              {gameMessages.filter(message => channels.includes(message.channel)).map((message) => (
                <div
                  key={message.id}
                  data-game-chat-channel={message.channel}
                  className="mb-1 leading-snug"
                >
                  {bothChannels && <span className={`mr-1 rounded px-1 ${message.channel === "players" ? "bg-sky-950 text-sky-200" : "bg-purple-950 text-purple-200"}`}>{gameChatChannelLabel(message.channel)}</span>}
                  <span
                    className={`font-bold ${message.isSelf ? "text-sky-300" : message.fromRole === "spectator" ? "text-slate-400" : "text-amber-300"}`}
                  >
                    <PlayerName name={message.fromName} />
                    {message.fromRole === "spectator" ? "(观战)" : ""}：
                  </span>
                  <span data-no-i18n className="text-slate-100">{message.code ? t(message.text) : message.text}</span>
                </div>
              ))}
            </div>
            <div
              data-game-chat-preset-bar
              className="flex min-w-0 shrink-0 items-start gap-1 border-t border-white/10 px-2 py-1.5"
            >
              <div
                ref={presetsRef}
                data-game-chat-presets
                role="group"
                aria-label="快捷聊天"
                className="flex min-w-0 flex-1 flex-nowrap gap-1 touch-pan-x overflow-x-auto overscroll-x-contain [scrollbar-color:#475569_transparent] [scrollbar-width:thin] [&::-webkit-scrollbar]:h-1 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-600"
              >
                {PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => sendPreset(preset)}
                    onFocus={(event) => event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" })}
                    disabled={coolingDown}
                    className="min-h-12 min-w-12 rounded-full shrink-0 whitespace-nowrap bg-slate-700/80 px-2 py-0.5 text-[11px] text-slate-100 hover:bg-slate-600 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-sky-300 disabled:opacity-40"
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <button
                type="button"
                data-game-chat-preset-next
                onClick={showMorePresets}
                aria-label="查看更多快捷语"
                title="查看更多快捷语（末尾再次点击返回开头）"
                className="flex min-h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-slate-800 text-2xl text-sky-200 ring-1 ring-inset ring-white/10 hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-sky-300"
              >
                <span aria-hidden="true">›</span>
              </button>
            </div>
            <ChatInput
              value={gameInput}
              onChange={setGameInput}
              onSend={sendGameMessage}
              disabled={coolingDown}
              placeholder={tournament ? `输入${gameChatChannelLabel(sendChannel)}消息…` : "输入局内消息…"}
            />
          </div>
        )}
        </div>

        <div
          data-game-control-dock
          className={`pointer-events-auto flex gap-1 ${rotateQuarterTurn ? "flex-col items-end" : "items-center"}`}
        >
          {!isObserver && onSortHand && (
            <button
              type="button"
              data-sort-hand
              onClick={onSortHand}
              disabled={!canSortHand}
              title="整理手牌：按卡面费用升序，相同卡号放在一起；仍可拖动调整"
              aria-label="整理手牌"
              className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-sky-100 focus-visible:outline-2 focus-visible:outline-sky-300 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-sky-950/90 shadow-lg ring-1 ring-sky-300/30 transition-colors hover:bg-sky-800">
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 5h6M4 9h9M4 13h6M4 17h9M17 5v14m-3-3 3 3 3-3" />
                </svg>
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setActiveControl((current) => current === "chat" ? null : "chat");
              if (!open) setGameUnread(0);
            }}
            className="relative flex h-12 w-12 items-center justify-center rounded-full text-base focus-visible:outline-2 focus-visible:outline-sky-300"
            title="局内聊天"
            aria-label="打开局内聊天"
            aria-expanded={open}
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-800/90 shadow-lg ring-1 ring-white/15 transition-colors hover:bg-slate-700">
              💬
            </span>
            {!open && gameUnread > 0 && (
              <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white ring-2 ring-slate-900">
                {gameUnread > 9 ? "9+" : gameUnread}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveControl((current) => current === "friends" ? null : "friends");
            }}
            className="relative flex h-12 w-12 items-center justify-center rounded-full text-emerald-50 focus-visible:outline-2 focus-visible:outline-emerald-300"
            title={friendsOpen ? "收起好友中心" : "好友中心"}
            aria-label={`打开好友中心${totalFriendUnread ? `，${totalFriendUnread} 条好友消息` : ""}${incomingFriendCount ? `，${incomingFriendCount} 条新申请` : ""}`}
            aria-expanded={friendsOpen}
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-800/90 shadow-lg ring-1 ring-emerald-300/25 transition-colors hover:bg-emerald-700">
              <svg
                viewBox="0 0 24 24"
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="9" cy="8" r="3" />
                <path d="M3.5 19c.6-3.5 2.4-5 5.5-5s4.9 1.5 5.5 5M16 8h5M18.5 5.5v5" />
              </svg>
            </span>
            {friendAlertCount > 0 && (
              <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white ring-2 ring-slate-900">
                {friendAlertCount > 9 ? "9+" : friendAlertCount}
              </span>
            )}
          </button>

          {showSpectatorIndicator && (
            <div
              className="relative md:hidden"
              onMouseEnter={() => setSpectatorHovered(true)}
              onMouseLeave={() => setSpectatorHovered(false)}
            >
              {showSpectatorList && (
                <div className={`absolute bottom-full ${rotateQuarterTurn ? "right-0" : "left-0"} mb-2 w-52 rounded-xl bg-slate-900/95 p-3 text-xs text-white shadow-2xl ring-1 ring-purple-300/25`}>
                  <p className="mb-2 font-bold text-purple-200">
                    {spectatorNames.length} 人正在观战
                  </p>
                  <div className="max-h-40 space-y-1 overflow-y-auto">
                    {(spectatorDetailsForViewer.length > 0
                      ? spectatorDetailsForViewer
                      : spectatorNames.map((name) => ({
                          account: name,
                          name,
                          viewingYou: false,
                          handVisible: false,
                          canKick: false,
                        }))
                    ).map((spectator, index) => (
                      <div
                        key={`${spectator.account}:${index}`}
                        className="flex min-h-12 items-center gap-2 rounded-md bg-white/5 px-2 py-1 text-slate-200"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate"><PlayerName name={spectator.name} /></p>
                          {spectator.viewingYou && (
                            <p className="text-[10px] text-purple-300">
                              主视角：你
                              {spectator.handVisible ? " · 已公开手牌" : ""}
                            </p>
                          )}
                        </div>
                        {spectatorDetailsForViewer.length > 0 && spectator.canKick !== false && (
                          <button
                            type="button"
                            onClick={() => kickSpectator(spectator.account)}
                            className={`min-h-12 min-w-12 rounded-md px-2 text-[10px] font-bold ${kickConfirm === spectator.account ? "bg-red-700 text-white" : "bg-slate-700 text-slate-300 hover:bg-red-900 hover:text-red-200"}`}
                          >
                            {kickConfirm === spectator.account
                              ? "确认踢出"
                              : "踢出"}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <button
                type="button"
                data-mobile-spectator-trigger
                onClick={() => {
                  setActiveControl((current) => current === "spectators" ? null : "spectators");
                }}
                className="relative flex h-12 w-12 items-center justify-center rounded-full text-purple-100 focus-visible:outline-2 focus-visible:outline-purple-300"
                title={`${spectatorNames.length} 人正在观战`}
                aria-label={`查看正在观战的 ${spectatorNames.length} 人`}
                aria-expanded={showSpectatorList}
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-purple-900/90 shadow-lg ring-1 ring-purple-300/30 transition-colors hover:bg-purple-800">
                  <svg
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                    className="h-4 w-4 fill-none stroke-current stroke-2"
                  >
                    <path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z" />
                    <circle cx="12" cy="12" r="2.75" />
                  </svg>
                </span>
                <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-purple-500 px-1 text-[10px] font-bold text-white ring-2 ring-slate-900">
                  {spectatorNames.length > 99 ? "99+" : spectatorNames.length}
                </span>
              </button>
            </div>
          )}
          {onOpenFeedback && (
            <GameMenu
              open={activeControl === "more"}
              onOpenChange={handleMoreOpenChange}
              onOpenFeedback={onOpenFeedback}
              targetName={opponentName || "对手"}
              playerToolsEnabled={!isObserver}
            />
          )}
          {!isObserver && <MobileTurnExtensionButton />}
          {isObserver && !spectatorHandVisible && (
            <button
              type="button"
              onClick={requestHand}
              disabled={observerHandRequestStatus !== "idle"}
              className="min-h-12 rounded-full bg-purple-900/90 px-4 text-xs font-bold text-purple-100 shadow-lg ring-1 ring-purple-300/30 transition-colors hover:bg-purple-800 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
            >
              {observerHandRequestStatus === "pending"
                ? "等待玩家同意…"
                : observerHandRequestStatus === "cooldown"
                  ? `${cooldownSeconds || 1} 秒后可再申请`
                  : "申请查看主视角手牌"}
            </button>
          )}
        </div>
      </div>
      <GameOverlayPortal>
        <DockOverlay
          open={friendsOpen}
          onClose={() => setActiveControl((current) => current === "friends" ? null : current)}
        >
          <FriendsPanel open={friendsOpen} embedded onClose={() => setActiveControl(null)} />
        </DockOverlay>
      </GameOverlayPortal>
    </>
  );
}

/**
 * 局内好友栏的挂载层：贴住画布右缘、左缘留出固定图标轨道，只让面板本身接收指针。
 * 挂到 game overlay host 内，跟随对局画布一起缩放，避免固定像素面板在 1980 宽下压住牌桌。
 */
function DockOverlay({ open, onClose, children }: { open: boolean; onClose: () => void; children: React.ReactNode }) {
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      closeRef.current();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  return (
    <div className="pointer-events-none absolute inset-0 z-50 overflow-clip">
      <div
        data-game-friends-dock
        data-open={open ? "true" : "false"}
        inert={!open}
        className={"absolute inset-y-0 right-0 flex justify-end transition-transform duration-200 ease-out " +
          (open ? "translate-x-0" : "translate-x-full")}
      >
        {children}
      </div>
    </div>
  );
}

function ChatInput({
  value,
  onChange,
  onSend,
  disabled,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  disabled: boolean;
  placeholder: string;
}) {
  return (
    <div className="flex items-center gap-1 border-t border-white/10 p-2">
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") onSend();
        }}
        disabled={disabled}
        maxLength={100}
        placeholder={placeholder}
        className="min-h-12 min-w-0 flex-1 rounded-md bg-slate-800 px-2 py-1.5 text-xs text-white outline-none ring-1 ring-white/10 placeholder:text-slate-500 focus:ring-sky-400 disabled:cursor-not-allowed disabled:opacity-60"
      />
      <button
        type="button"
        onClick={onSend}
        disabled={disabled || !value.trim()}
        className="min-h-12 rounded-md bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-500 disabled:bg-slate-700 disabled:opacity-50"
      >
        发送
      </button>
    </div>
  );
}
