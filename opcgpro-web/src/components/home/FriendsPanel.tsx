"use client";

import PlayerName from "@/components/ui/PlayerName";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import FriendChatView from "@/components/chat/FriendChatView";
import FriendRoster from "./FriendRoster";
import ProfilePrivacy from "./ProfilePrivacy";
import ChatPanel from "./ChatPanel";
import { Ban, MessageCircle, MessagesSquare, Search, UserPlus, Users } from "lucide-react";
import { SearchField } from "@/components/ui/FormControls";
import type { LucideIcon } from "lucide-react";
import Modal from "@/components/ui/Modal";
import { PillTabList } from "@/components/ui/PillTabList";
import { TAB_ACTIVE, TAB_BASE, TAB_IDLE } from "@/components/ui/SiteChrome";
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
  offline: { text: "离线", cls: "text-on-surface-muted" },
  idle: { text: "在线 · 空闲", cls: "text-success" },
  matching: { text: "在线 · 匹配中", cls: "text-warning" },
  playing: { text: "在线 · 对战中", cls: "text-error" },
  spectating: { text: "在线 · 观战中", cls: "text-primary" },
};

/** 悬浮好友栏的图标轨道顺序，与卡牌游戏右侧dock的习惯一致：先看人，再聊，再管理。 */
const RAIL_TABS: ReadonlyArray<{ tab: Tab; label: string; eyebrow: string; Icon: LucideIcon }> = [
  { tab: "roster", label: "好友列表", eyebrow: "FRIENDS", Icon: Users },
  { tab: "chat", label: "私聊", eyebrow: "DIRECT MESSAGE", Icon: MessageCircle },
  { tab: "requests", label: "好友申请", eyebrow: "REQUESTS", Icon: UserPlus },
  { tab: "search", label: "添加好友", eyebrow: "SEARCH PLAYER", Icon: Search },
  { tab: "blocked", label: "屏蔽名单", eyebrow: "BLOCKED", Icon: Ban },
  { tab: "lobby", label: "大厅聊天", eyebrow: "WORLD CHAT", Icon: MessagesSquare },
];

function PlayerAvatar({ name, online }: { name: string; online: boolean }) {
  return (
    <div className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-black text-on-primary ring-1 ring-outline @[1600px]:h-12 @[1600px]:w-12 @[1600px]:text-base @[1900px]:h-14 @[1900px]:w-14 @[1900px]:text-lg">
      {name.trim().slice(0, 1).toLocaleUpperCase("zh-CN") || "?"}
      <span
        className={`absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-surface ${online ? "bg-success" : "bg-outline-strong"}`}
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
        <p className="truncate text-sm font-bold text-on-surface @[1600px]:text-base @[1900px]:text-[1.0625rem]"><PlayerName name={name} /></p>
        <LeaderChampionBadgeList leaderNumbers={championLeaderNumbers} className="mt-1" />
        <p className="truncate text-[11px] text-on-surface-muted @[1600px]:text-xs @[1900px]:text-[0.8125rem]">@{account}</p>
        <p className={`mt-0.5 text-[10px] @[1600px]:text-[11.5px] @[1900px]:text-[13px] ${statusView.cls}`}>{statusView.text}</p>
      </div>
    </>
  );
}

function EmptyState({ children }: { children: string }) {
  return (
    <div className="flex min-h-40 items-center justify-center rounded-[12px] border border-dashed border-outline-strong bg-surface-background px-6 text-center text-body-md text-on-surface-muted @[1600px]:text-[15px]">
      {children}
    </div>
  );
}

function RailBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-error px-1 text-[10px] font-bold leading-none text-on-primary ring-2 ring-surface">
      {count > 99 ? "99+" : count}
    </span>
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

  const chatHeaderActions = selectedFriend && embedded ? (
    <>
      <ProfilePrivacy key={selectedFriend.account} friend={selectedFriend} />
      <PlayerSafetyActions targetAccount={selectedFriend.account} targetName={selectedFriend.name} compact />
    </>
  ) : selectedFriend ? (
    <>
      <ProfilePrivacy key={selectedFriend.account} friend={selectedFriend} />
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
          className="flex h-11 min-w-11 items-center justify-center rounded-[8px] bg-primary px-2 text-label-sm text-on-primary transition-colors duration-state-change hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-on-surface-muted"
        >
          对战
        </button>
      )}
      <button
        type="button"
        onClick={() => removeFriend(selectedFriend)}
        aria-label={removeConfirm === selectedFriend.account ? `确认删除好友 ${selectedFriend.name}` : `删除好友 ${selectedFriend.name}`}
        title={removeConfirm === selectedFriend.account ? "再次点击确认删除" : "删除好友"}
        className={`flex h-11 min-w-11 items-center justify-center rounded-[8px] border px-2 text-label-sm transition-colors duration-state-change ${removeConfirm === selectedFriend.account ? "border-error bg-error/10 text-error" : "border-outline bg-surface text-on-surface-muted hover:border-error/40 hover:bg-error/5 hover:text-error"}`}
      >
        {removeConfirm === selectedFriend.account ? "确认" : (
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13M10 11v5M14 11v5" /></svg>
        )}
      </button>
      <PlayerSafetyActions targetAccount={selectedFriend.account} targetName={selectedFriend.name} compact />
    </>
  ) : null;

  const tabClass = "min-h-11 pointer-fine:min-h-9 rounded-[8px] px-2 text-label-md text-on-surface-muted transition-colors duration-state-change hover:bg-surface-subtle hover:text-on-surface aria-pressed:bg-primary aria-pressed:text-on-primary";

  const tabBody: ReactNode = tab === "lobby" ? (
    <div className="min-h-0 flex-1"><ChatPanel lobbyOnly showHeader={false} /></div>
  ) : tab === "chat" ? (
    <div className="mt-3 min-h-0 flex-1 overflow-hidden rounded-[12px] border border-outline">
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
      {tab === "roster" && <div className="mb-3"><ProfilePrivacy /></div>}
      {tab === "roster" && <FriendRoster friends={friends} onChat={account => { selectFriend(account); switchTab("chat"); }} />}
      {tab === "requests" && (
        <div className="space-y-5">
          <section>
            <h3 className="mb-2 font-mono text-mono-sm uppercase tracking-wider text-on-surface-muted">收到的申请 · {incoming.length}</h3>
            <div className="flex flex-col gap-2">
              {incoming.length === 0 ? <EmptyState>暂无待处理的好友申请</EmptyState> : incoming.map((request: FriendRequestInfo) => (
                <div key={request.id} className="flex min-h-16 flex-wrap items-center gap-3 rounded-[12px] border border-outline bg-surface p-3">
                  <div className="min-w-0 flex-1"><PlayerIdentity name={request.name} account={request.account} online={request.online} /></div>
                  <button type="button" onClick={() => HomeRequest.respondFriendRequest(request.id, true)} className="min-h-11 pointer-fine:min-h-9 shrink-0 rounded-[8px] bg-success px-3 text-label-md text-on-primary transition-colors duration-state-change hover:opacity-90">接受</button>
                  <button type="button" onClick={() => HomeRequest.respondFriendRequest(request.id, false)} className="min-h-11 pointer-fine:min-h-9 rounded-[8px] border border-outline bg-surface px-3 text-label-md text-on-surface-muted transition-colors duration-state-change hover:border-error/40 hover:bg-error/5 hover:text-error">拒绝</button>
                </div>
              ))}
            </div>
          </section>
          <section>
            <h3 className="mb-2 font-mono text-mono-sm uppercase tracking-wider text-on-surface-muted">已发送 · {outgoing.length}</h3>
            <div className="flex flex-col gap-2">
              {outgoing.length === 0 ? <p className="rounded-[12px] border border-dashed border-outline-strong bg-surface-background px-3 py-5 text-center text-body-sm text-on-surface-muted">没有等待回应的申请</p> : outgoing.map((request) => (
                <div key={request.id} className="flex min-h-16 flex-wrap items-center gap-3 rounded-[12px] border border-outline bg-surface p-3">
                  <div className="min-w-0 flex-1"><PlayerIdentity name={request.name} account={request.account} online={request.online} /></div>
                  <span className="rounded-full border border-warning/30 bg-warning/10 px-2 py-1 text-[10px] font-bold text-warning">等待回应</span>
                  <button
                    type="button"
                    onClick={() => HomeRequest.cancelFriendRequest(request.id)}
                    className="min-h-11 pointer-fine:min-h-9 rounded-[8px] border border-outline bg-surface px-3 text-label-md text-on-surface-muted transition-colors duration-state-change hover:border-error/40 hover:bg-error/5 hover:text-error"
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
            <SearchField
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setHasSearched(false);
              }}
              placeholder="输入账号或昵称"
              aria-label="搜索好友账号或昵称"
              maxLength={32}
            />
            <button type="submit" disabled={!query.trim()} className="h-12 rounded-[12px] bg-primary px-5 text-label-lg text-on-primary shadow-sm transition-colors duration-state-change hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-on-surface-muted">
              搜索
            </button>
          </form>
          <div className="mt-3 flex flex-col gap-2">
            {searchResults.map((player: FriendSearchPlayer) => {
              const relationship = currentRelationships.get(player.account) ?? player.relationship;
              return (
                <div key={player.account} className="flex min-h-16 items-center gap-3 rounded-[12px] border border-outline bg-surface p-3">
                  <PlayerIdentity name={player.name} account={player.account} online={player.online} status={player.status} championLeaderNumbers={player.championLeaderNumbers} />
                  {relationship === "none" && <button type="button" onClick={() => HomeRequest.sendFriendRequest(player.account)} className="min-h-11 pointer-fine:min-h-9 rounded-[8px] bg-primary px-3 text-label-md text-on-primary transition-colors duration-state-change hover:bg-primary-hover">添加好友</button>}
                  {relationship === "friend" && <span className="text-xs font-bold text-success">已是好友</span>}
                  {relationship === "outgoing" && <span className="text-xs font-bold text-warning">已申请</span>}
                  {relationship === "incoming" && <button type="button" onClick={() => switchTab("requests")} className="min-h-11 pointer-fine:min-h-9 rounded-[8px] bg-success px-3 text-label-md text-on-primary transition-colors duration-state-change hover:opacity-90">去处理</button>}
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
            <div key={player.account} className="flex min-h-16 items-center gap-3 rounded-[12px] border border-outline bg-surface p-3">
              <PlayerIdentity name={player.name} account={player.account} online={false} />
              <button
                type="button"
                onClick={() => HomeRequest.unblockPlayer(player.account)}
                className="min-h-12 pointer-fine:min-h-9 rounded-[8px] border border-outline bg-surface px-3 text-label-md text-on-surface transition-colors duration-state-change hover:border-success/40 hover:bg-success/5 hover:text-success"
              >
                解除屏蔽
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  // 悬浮好友栏：整条白色 dock 贴住右缘并拉满可用高度，不再露出后面的灰底。
  // 宽度逐档收紧：对局里它是覆盖在牌桌上的，1920~1980 这一档每多 1rem 就多压住一列牌区，
  // 而列内固定 px 字号本来就在 1600 档跳了一次，够用即止；窄屏或矮屏改由 tab 演算折行。
  if (embedded) {
    const activeTab = RAIL_TABS.find(entry => entry.tab === tab) ?? RAIL_TABS[0];
    const badgeFor = (railTab: Tab) => railTab === "chat" ? totalFriendUnread : railTab === "requests" ? incoming.length : 0;
    return (
      // 窄屏铺满整条右缘：面板竖排（内容在上、图标轨道在下），避免 390 下会话区被侧轨再吃掉 56px。
      <div data-testid="friends-panel" className="pointer-events-auto flex h-full min-h-0 w-[100cqw] flex-col @[768px]:w-auto @[768px]:flex-row">
        <section
          aria-label="好友与聊天"
          className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-outline bg-surface text-on-surface @[768px]:h-full @[768px]:w-[min(20rem,calc(100cqw-5.5rem))] @[768px]:flex-none @[768px]:border-l @[768px]:shadow-[-18px_0_36px_-24px_rgba(24,24,27,0.4)] @[1600px]:w-[21rem] @[1900px]:w-[23rem] @[2300px]:w-[26rem]"
        >
          <header className="flex shrink-0 items-baseline gap-2 border-b border-outline px-3 py-2 @[1600px]:px-4 @[1600px]:py-2.5 @[1900px]:px-5 @[1900px]:py-3">
            <h2 className="truncate font-display text-headline-md text-on-surface @[1600px]:text-headline-lg @[1900px]:text-[1.75rem] @[1900px]:leading-9">{activeTab.label}</h2>
            <p className="truncate font-mono text-mono-sm uppercase tracking-widest text-on-surface-muted @[1600px]:text-mono-md @[1900px]:text-[0.9375rem]">{activeTab.eyebrow}</p>
          </header>
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-3 pb-3 pt-1 @[1600px]:px-4 @[1600px]:pb-4 @[1900px]:px-5 @[1900px]:pb-5">{tabBody}</div>
        </section>

        <nav
          aria-label="社交功能"
          className="flex w-full shrink-0 flex-row items-center gap-1 self-auto overflow-x-auto overscroll-x-contain border-t border-outline bg-surface p-1.5 [scrollbar-width:none] @[768px]:w-14 @[768px]:flex-col @[768px]:self-stretch @[768px]:overflow-y-auto @[768px]:overflow-x-visible @[768px]:border-l @[768px]:border-t-0 @[1600px]:w-16 @[1600px]:gap-1.5 @[1600px]:p-2 @[1900px]:w-[4.5rem] @[2300px]:w-[5rem]"
        >
          {RAIL_TABS.map(({ tab: railTab, label, Icon }) => (
            <button
              key={railTab}
              type="button"
              aria-pressed={tab === railTab}
              aria-label={label}
              title={label}
              onClick={() => {
                switchTab(railTab);
                if (railTab !== "chat") setFriendConversationOpen(false);
              }}
              className={`relative flex size-11 shrink-0 items-center justify-center rounded-[10px] transition-colors duration-state-change @[1600px]:size-12 @[1900px]:size-[3.25rem] @[2300px]:size-14 ${
                tab === railTab
                  ? "bg-primary text-on-primary shadow-sm"
                  : "text-on-surface-muted hover:bg-surface-subtle hover:text-on-surface"
              }`}
            >
              <Icon aria-hidden="true" className="size-5 @[1600px]:size-[1.375rem] @[1900px]:size-6 @[2300px]:size-7" />
              <RailBadge count={badgeFor(railTab)} />
            </button>
          ))}
          <button
            type="button"
            onClick={onClose}
            aria-label="收起好友与聊天"
            title="收起"
            className="flex size-11 shrink-0 items-center justify-center rounded-[10px] text-on-surface-muted transition-colors duration-state-change hover:bg-surface-subtle hover:text-on-surface @[768px]:mt-1 @[1600px]:size-12 @[1900px]:size-[3.25rem] @[2300px]:size-14"
          >
            <svg viewBox="0 0 24 24" className="size-5 rotate-90 @[1600px]:size-[1.375rem] @[1900px]:size-6 @[2300px]:size-7 @[768px]:rotate-0" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m9 6 6 6-6 6" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
        </nav>
      </div>
    );
  }

  const content = (
    <div className="flex h-[min(76cqh,40rem)] min-h-0 max-h-[calc(100cqh-7rem)] flex-col" data-testid="friends-panel">
      <PillTabList className="grid w-full grid-cols-2 min-[420px]:grid-cols-4" role="tablist" aria-label="好友与聊天">
        <button type="button" role="tab" aria-selected={tab === "chat"} onClick={() => switchTab("chat")} className={TAB_BASE + " relative whitespace-nowrap " + (tab === "chat" ? TAB_ACTIVE : TAB_IDLE)}>
          聊天 {friends.length > 0 ? `(${friends.length})` : ""}
          {totalFriendUnread > 0 && <span className="ml-1 rounded-full bg-error px-1.5 py-0.5 text-[10px] text-on-primary">{totalFriendUnread > 99 ? "99+" : totalFriendUnread}</span>}
        </button>
        <button type="button" role="tab" aria-selected={tab === "requests"} onClick={() => switchTab("requests")} className={TAB_BASE + " relative whitespace-nowrap " + (tab === "requests" ? TAB_ACTIVE : TAB_IDLE)}>
          申请
          {incoming.length > 0 && <span className="ml-1 rounded-full bg-error px-1.5 py-0.5 text-[10px] text-on-primary">{incoming.length}</span>}
        </button>
        <button type="button" role="tab" aria-selected={tab === "search"} onClick={() => switchTab("search")} className={TAB_BASE + " whitespace-nowrap " + (tab === "search" ? TAB_ACTIVE : TAB_IDLE)}>
          添加好友
        </button>
        <button type="button" role="tab" aria-selected={tab === "blocked"} onClick={() => switchTab("blocked")} className={TAB_BASE + " whitespace-nowrap " + (tab === "blocked" ? TAB_ACTIVE : TAB_IDLE)}>
          屏蔽
        </button>
      </PillTabList>
      {tabBody}
    </div>
  );
  return <Modal open={open} onClose={onClose} title="好友与聊天" size="drawer" mobileSheet desktopDrawer>{content}</Modal>;
}
