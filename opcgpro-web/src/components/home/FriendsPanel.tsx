"use client";

import PlayerName from "@/components/ui/PlayerName";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import FriendChatView from "@/components/chat/FriendChatView";
import FriendRoster from "./FriendRoster";
import ChatPanel from "./ChatPanel";
import { X } from "lucide-react";
import Modal from "@/components/ui/Modal";
import { GameRequest } from "@/net/GameRequest";
import { HomeRequest } from "@/net/HomeProtocol";
import { LeaderChampionBadgeList } from "@/components/ui/LeaderChampionBadge";
import { friendAccountKey, useNetStore } from "@/store/netStore";
import type { FriendInfo, FriendPresenceStatus, FriendRequestInfo, FriendSearchPlayer } from "@/types/net";
import SpectateJoinButton from "./SpectateJoinButton";
import PlayerSafetyActions from "@/components/ui/PlayerSafetyActions";

type Tab = "chat" | "requests" | "search" | "blocked" | "roster" | "lobby";

const FRIEND_CHAT_COOLDOWN_MS = 1300;

const STATUS_LABEL: Record<FriendPresenceStatus, { text: string; cls: string }> = {
  offline: { text: "离线", cls: "text-gray-500" },
  idle: { text: "在线 · 空闲", cls: "text-emerald-400" },
  matching: { text: "在线 · 匹配中", cls: "text-amber-400" },
  playing: { text: "在线 · 对战中", cls: "text-red-400" },
  spectating: { text: "在线 · 观战中", cls: "text-purple-400" },
};

function PlayerAvatar({ name, online }: { name: string; online: boolean }) {
  return (
    <div className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-orange-500/80 to-red-700/80 text-sm font-black text-white ring-1 ring-white/10">
      {name.trim().slice(0, 1).toLocaleUpperCase("zh-CN") || "?"}
      <span
        className={`absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-gray-900 ${online ? "bg-emerald-400" : "bg-gray-600"}`}
        aria-hidden="true"
      />
    </div>
  );
}

function PlayerIdentity({ name, account, online, status, championLeaderNumbers }: {
  name: string;
  account: string;
  online: boolean;
  status?: FriendPresenceStatus;
  championLeaderNumbers?: string[];
}) {
  const statusView = STATUS_LABEL[status ?? (online ? "idle" : "offline")];
  return (
    <>
      <PlayerAvatar name={name} online={online} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold text-white"><PlayerName name={name} /></p>
        <LeaderChampionBadgeList leaderNumbers={championLeaderNumbers} className="mt-1" />
        <p className="truncate text-[11px] text-gray-500">@{account}</p>
        <p className={`mt-0.5 text-[10px] ${statusView.cls}`}>{statusView.text}</p>
      </div>
    </>
  );
}

function EmptyState({ children }: { children: string }) {
  return (
    <div className="flex min-h-40 items-center justify-center rounded-2xl border border-dashed border-gray-800 bg-gray-950/50 px-6 text-center text-sm text-gray-600">
      {children}
    </div>
  );
}

export default function FriendsPanel({ open, onClose, embedded = false }: { open: boolean; onClose: () => void; embedded?: boolean }) {
  const friends = useNetStore((state) => state.friends);
  const friendChatMessages = useNetStore((state) => state.friendChatMessages);
  const friendChatUnreadByAccount = useNetStore((state) => state.friendChatUnreadByAccount);
  const markFriendChatRead = useNetStore((state) => state.markFriendChatRead);
  const myAccount = useNetStore((state) => state.account);
  const connState = useNetStore((state) => state.connState);
  const incoming = useNetStore((state) => state.incomingFriendRequests);
  const outgoing = useNetStore((state) => state.outgoingFriendRequests);
  const searchResults = useNetStore((state) => state.friendSearchResults);
  const blockedPlayers = useNetStore((state) => state.blockedPlayers);
  const [tab, setTab] = useState<Tab>(embedded ? "roster" : "chat");
  const [query, setQuery] = useState("");
  const [hasSearched, setHasSearched] = useState(false);
  const [removeConfirm, setRemoveConfirm] = useState<string | null>(null);
  const [selectedFriendAccount, setSelectedFriendAccount] = useState("");
  const [friendConversationOpen, setFriendConversationOpen] = useState(false);
  const [friendInput, setFriendInput] = useState("");
  const [friendChatCoolingDown, setFriendChatCoolingDown] = useState(false);
  const chatBottomRef = useRef<HTMLDivElement>(null);
  const cooldownTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!open) return;
    HomeRequest.requestFriendList();
    HomeRequest.requestPlayerSafety();
  }, [open]);

  useEffect(() => () => {
    if (cooldownTimer.current) clearTimeout(cooldownTimer.current);
  }, []);

  const selectedFriend = useMemo(() => friends.find(
    (friend) => friendAccountKey(friend.account) === friendAccountKey(selectedFriendAccount),
  ), [friends, selectedFriendAccount]);

  const totalFriendUnread = Object.values(friendChatUnreadByAccount).reduce((total, count) => total + count, 0);

  useEffect(() => {
    if (!selectedFriendAccount || selectedFriend) return;
    setSelectedFriendAccount("");
    setFriendConversationOpen(false);
  }, [selectedFriend, selectedFriendAccount]);

  useEffect(() => {
    if (!open || tab !== "chat" || !friendConversationOpen || !selectedFriendAccount) return;
    markFriendChatRead(selectedFriendAccount);
  }, [friendChatMessages, friendConversationOpen, markFriendChatRead, open, selectedFriendAccount, tab]);

  useEffect(() => {
    if (!open || tab !== "chat") return;
    chatBottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [friendChatMessages, open, selectedFriendAccount, tab]);

  const currentRelationships = useMemo(() => {
    const relationships = new Map<string, FriendSearchPlayer["relationship"]>();
    for (const friend of friends) relationships.set(friend.account, "friend");
    for (const request of incoming) relationships.set(request.account, "incoming");
    for (const request of outgoing) relationships.set(request.account, "outgoing");
    return relationships;
  }, [friends, incoming, outgoing]);

  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    const normalized = query.trim();
    if (!normalized) return;
    setHasSearched(true);
    HomeRequest.searchFriends(normalized);
  };

  const removeFriend = (friend: FriendInfo) => {
    if (removeConfirm !== friend.account) {
      setRemoveConfirm(friend.account);
      return;
    }
    HomeRequest.removeFriend(friend.account);
    setRemoveConfirm(null);
  };

  const selectFriend = (account: string) => {
    setSelectedFriendAccount(account);
    setFriendInput("");
    setFriendConversationOpen(true);
    setRemoveConfirm(null);
    markFriendChatRead(account);
  };

  const sendFriendMessage = () => {
    const text = friendInput.trim();
    if (!text || !selectedFriend || friendChatCoolingDown || connState !== "connected") return;
    GameRequest.sendFriendChat(selectedFriend.account, text);
    setFriendInput("");
    setFriendChatCoolingDown(true);
    if (cooldownTimer.current) clearTimeout(cooldownTimer.current);
    cooldownTimer.current = setTimeout(() => setFriendChatCoolingDown(false), FRIEND_CHAT_COOLDOWN_MS);
  };

  const switchTab = (next: Tab) => {
    setTab(next);
    setRemoveConfirm(null);
  };

  const chatHeaderActions = selectedFriend && embedded ? <PlayerSafetyActions targetAccount={selectedFriend.account} targetName={selectedFriend.name} compact /> : selectedFriend ? (
    <>
      {selectedFriend.status === "playing" && selectedFriend.roomId ? (
        <SpectateJoinButton
          roomId={selectedFriend.roomId}
          seatIndex={selectedFriend.seatIndex ?? 0}
          mode={selectedFriend.spectateMode}
          isFriend
        />
      ) : (
        <button
          type="button"
          onClick={() => HomeRequest.invitePlayer(selectedFriend.account)}
          disabled={!selectedFriend.online || selectedFriend.status !== "idle"}
          aria-label={`邀请 ${selectedFriend.name} 对战`}
          title="邀请对战"
          className="flex h-11 min-w-11 items-center justify-center rounded-lg bg-orange-500 px-2 text-xs font-bold text-white transition-colors hover:bg-orange-400 disabled:cursor-not-allowed disabled:bg-gray-700 disabled:text-gray-500"
        >
          对战
        </button>
      )}
      <button
        type="button"
        onClick={() => removeFriend(selectedFriend)}
        aria-label={removeConfirm === selectedFriend.account ? `确认删除好友 ${selectedFriend.name}` : `删除好友 ${selectedFriend.name}`}
        title={removeConfirm === selectedFriend.account ? "再次点击确认删除" : "删除好友"}
        className={`flex h-11 min-w-11 items-center justify-center rounded-lg border px-2 text-xs font-bold transition-colors ${removeConfirm === selectedFriend.account ? "border-red-500 bg-red-950 text-red-300" : "border-gray-600 text-gray-400 hover:border-red-700 hover:text-red-400"}`}
      >
        {removeConfirm === selectedFriend.account ? "确认" : (
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13M10 11v5M14 11v5" /></svg>
        )}
      </button>
      <PlayerSafetyActions targetAccount={selectedFriend.account} targetName={selectedFriend.name} compact />
    </>
  ) : null;

  const friendSection = tab !== "chat" && tab !== "lobby";
  const tabClass = "min-h-11 px-2 text-sm font-bold aria-pressed:bg-violet-100 aria-pressed:text-violet-900";
  const content = (
      <div className={embedded ? "flex h-full min-h-0 flex-col" : "flex h-[min(76cqh,40rem)] min-h-0 max-h-[calc(100cqh-7rem)] flex-col"} data-testid="friends-panel">
        {embedded ? <>
          <div className="flex items-center justify-between"><h2 className="font-black">好友与聊天</h2><button type="button" onClick={onClose} aria-label="收起好友与聊天" className="grid h-11 w-11 place-items-center"><X size={18} /></button></div>
          <nav aria-label="社交功能" className="flex border-b">
            <button type="button" className={tabClass} aria-pressed={friendSection} onClick={() => switchTab("roster")}>好友</button>
            <button type="button" className={tabClass} aria-pressed={tab === "chat"} onClick={() => { switchTab("chat"); setFriendConversationOpen(false); setSelectedFriendAccount(""); }}>私聊{totalFriendUnread > 0 && <sup>{totalFriendUnread}</sup>}</button>
            <button type="button" className={tabClass} aria-pressed={tab === "lobby"} onClick={() => switchTab("lobby")}>大厅</button>
          </nav>
          {friendSection && <nav aria-label="好友管理" className="flex flex-wrap">
            <button type="button" className={tabClass} aria-pressed={tab === "roster"} onClick={() => switchTab("roster")}>好友列表</button>
            <button type="button" className={tabClass} aria-pressed={tab !== "roster"} onClick={() => switchTab("requests")}>申请{incoming.length > 0 && <sup>{incoming.length}</sup>}</button>
          </nav>}
        </> : (
        <div className="grid grid-cols-4 gap-1 rounded-xl bg-gray-950 p-1">
          <button type="button" onClick={() => switchTab("chat")} className={`relative min-h-12 rounded-lg text-sm font-bold transition-colors ${tab === "chat" ? "bg-emerald-600 text-white" : "text-gray-500 hover:bg-gray-800 hover:text-gray-200"}`}>
            聊天 {friends.length > 0 ? `(${friends.length})` : ""}
            {totalFriendUnread > 0 && <span className="ml-1 rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] text-white">{totalFriendUnread > 99 ? "99+" : totalFriendUnread}</span>}
          </button>
          <button type="button" onClick={() => switchTab("requests")} className={`relative min-h-12 rounded-lg text-sm font-bold transition-colors ${tab === "requests" ? "bg-emerald-600 text-white" : "text-gray-500 hover:bg-gray-800 hover:text-gray-200"}`}>
            申请
            {incoming.length > 0 && <span className="ml-1 rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] text-white">{incoming.length}</span>}
          </button>
          <button type="button" onClick={() => switchTab("search")} className={`min-h-12 rounded-lg text-sm font-bold transition-colors ${tab === "search" ? "bg-emerald-600 text-white" : "text-gray-500 hover:bg-gray-800 hover:text-gray-200"}`}>
            添加好友
          </button>
          <button type="button" onClick={() => switchTab("blocked")} className={`min-h-12 rounded-lg text-sm font-bold transition-colors ${tab === "blocked" ? "bg-emerald-600 text-white" : "text-gray-500 hover:bg-gray-800 hover:text-gray-200"}`}>
            屏蔽
          </button>
        </div>

        )}
        {tab === "lobby" ? <div className="min-h-0 flex-1"><ChatPanel lobbyOnly showHeader={false} /></div> : tab === "chat" ? (
          <div className="mt-3 min-h-0 flex-1 overflow-hidden rounded-xl border border-gray-800">
            <FriendChatView
              recentOnly={embedded}
              friends={friends}
              messages={friendChatMessages}
              myAccount={myAccount}
              selectedAccount={selectedFriendAccount}
              unreadByAccount={friendChatUnreadByAccount}
              input={friendInput}
              disabled={!selectedFriend || friendChatCoolingDown || connState !== "connected"}
              placeholder={connState !== "connected" ? "等待服务器连接" : selectedFriend?.online ? `发给 ${selectedFriend.name}` : `给 ${selectedFriend?.name ?? "好友"} 留言`}
              onInputChange={setFriendInput}
              onSelect={selectFriend}
              onBack={() => { setFriendConversationOpen(false); setRemoveConfirm(null); }}
              onSend={sendFriendMessage}
              conversationOpen={friendConversationOpen}
              bottomRef={chatBottomRef}
              headerActions={chatHeaderActions}
            />
          </div>
        ) : (
          <div className="mt-3 min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain pr-1 [-webkit-overflow-scrolling:touch]">

          {tab === "roster" && <FriendRoster friends={friends} onChat={account => { selectFriend(account); switchTab("chat"); }} />}
          {embedded && friendSection && tab !== "roster" && <div className="mb-3 flex flex-wrap gap-1">
            {([["requests", "好友申请"], ["search", "添加好友"], ["blocked", "屏蔽"]] as const).map(([key,label]) => <button type="button" className={tabClass} key={key} aria-pressed={tab === key} onClick={() => switchTab(key)}>{label}</button>)}
          </div>}
          {tab === "requests" && (
            <div className="space-y-5">
              <section>
                <h3 className="mb-2 text-xs font-black uppercase tracking-wider text-gray-500">收到的申请 · {incoming.length}</h3>
                <div className="flex flex-col gap-2">
                  {incoming.length === 0 ? <EmptyState>暂无待处理的好友申请</EmptyState> : incoming.map((request: FriendRequestInfo) => (
                    <div key={request.id} className="flex min-h-16 items-center gap-3 rounded-xl border border-gray-800 bg-gray-900/70 p-3">
                      <PlayerIdentity name={request.name} account={request.account} online={request.online} />
                      <button type="button" onClick={() => HomeRequest.respondFriendRequest(request.id, true)} className="min-h-11 rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-500">接受</button>
                      <button type="button" onClick={() => HomeRequest.respondFriendRequest(request.id, false)} className="min-h-11 rounded-lg border border-gray-700 px-3 text-xs font-bold text-gray-400 hover:border-red-800 hover:text-red-400">拒绝</button>
                    </div>
                  ))}
                </div>
              </section>
              <section>
                <h3 className="mb-2 text-xs font-black uppercase tracking-wider text-gray-500">已发送 · {outgoing.length}</h3>
                <div className="flex flex-col gap-2">
                  {outgoing.length === 0 ? <p className="rounded-xl bg-gray-950/50 px-3 py-5 text-center text-xs text-gray-600">没有等待回应的申请</p> : outgoing.map((request) => (
                    <div key={request.id} className="flex min-h-16 items-center gap-3 rounded-xl border border-gray-800 bg-gray-900/70 p-3">
                      <PlayerIdentity name={request.name} account={request.account} online={request.online} />
                      <span className="rounded-full bg-amber-950 px-2 py-1 text-[10px] font-bold text-amber-400">等待回应</span>
                      <button
                        type="button"
                        onClick={() => HomeRequest.cancelFriendRequest(request.id)}
                        className="min-h-11 rounded-lg border border-gray-700 px-3 text-xs font-bold text-gray-400 hover:border-red-800 hover:text-red-400"
                      >
                        撤回
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}

          {tab === "search" && (
            <div>
              <form onSubmit={submitSearch} className="flex gap-2">
                <input
                  type="search"
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setHasSearched(false);
                  }}
                  placeholder="输入账号或昵称"
                  aria-label="搜索好友账号或昵称"
                  maxLength={32}
                  className="h-12 min-w-0 flex-1 rounded-xl border border-gray-700 bg-gray-950 px-3 text-base text-white outline-none placeholder:text-gray-600 focus:border-orange-500"
                />
                <button type="submit" disabled={!query.trim()} className="h-12 rounded-xl bg-orange-500 px-5 text-sm font-black text-white hover:bg-orange-400 disabled:bg-gray-800 disabled:text-gray-600">
                  搜索
                </button>
              </form>
              <div className="mt-3 flex flex-col gap-2">
                {searchResults.map((player: FriendSearchPlayer) => {
                  const relationship = currentRelationships.get(player.account) ?? player.relationship;
                  return (
                    <div key={player.account} className="flex min-h-16 items-center gap-3 rounded-xl border border-gray-800 bg-gray-900/70 p-3">
                      <PlayerIdentity name={player.name} account={player.account} online={player.online} status={player.status} championLeaderNumbers={player.championLeaderNumbers} />
                      {relationship === "none" && <button type="button" onClick={() => HomeRequest.sendFriendRequest(player.account)} className="min-h-11 rounded-lg bg-orange-500 px-3 text-xs font-bold text-white hover:bg-orange-400">添加好友</button>}
                      {relationship === "friend" && <span className="text-xs font-bold text-emerald-400">已是好友</span>}
                      {relationship === "outgoing" && <span className="text-xs font-bold text-amber-400">已申请</span>}
                      {relationship === "incoming" && <button type="button" onClick={() => switchTab("requests")} className="min-h-11 rounded-lg bg-emerald-700 px-3 text-xs font-bold text-white hover:bg-emerald-600">去处理</button>}
                    </div>
                  );
                })}
                {hasSearched && searchResults.length === 0 && <EmptyState>没有找到匹配的玩家</EmptyState>}
              </div>
            </div>
          )}
          {tab === "blocked" && (
            <div className="space-y-2">
              {blockedPlayers.length === 0 ? <EmptyState>当前没有已屏蔽的玩家</EmptyState> : blockedPlayers.map((player) => (
                <div key={player.account} className="flex min-h-16 items-center gap-3 rounded-xl border border-gray-800 bg-gray-900/70 p-3">
                  <PlayerIdentity name={player.name} account={player.account} online={false} />
                  <button
                    type="button"
                    onClick={() => HomeRequest.unblockPlayer(player.account)}
                    className="min-h-12 rounded-lg border border-gray-600 px-3 text-xs font-bold text-gray-300 transition-colors hover:border-emerald-600 hover:text-emerald-300"
                  >
                    解除屏蔽
                  </button>
                </div>
              ))}
            </div>
          )}
          </div>
        )}
      </div>
  );
  if (embedded) return content;
  return <Modal open={open} onClose={onClose} title="好友中心" mobileSheet maxWidthClass="max-w-4xl">{content}</Modal>;
}
