"use client";

import PlayerName from "@/components/ui/PlayerName";
import { PillTabList } from "@/components/ui/PillTabList";
import { TAB_ACTIVE, TAB_BASE, TAB_IDLE } from "@/components/ui/SiteChrome";

import { useEffect, useMemo, useRef, useState } from "react";
import FriendChatView from "@/components/chat/FriendChatView";
import { GameRequest } from "@/net/GameRequest";
import { HomeRequest } from "@/net/HomeProtocol";
import { friendAccountKey, useNetStore } from "@/store/netStore";

type ChatTab = "lobby" | "friends";

const FRIEND_CHAT_COOLDOWN_MS = 1300;

export default function ChatPanel({ showHeader = true, lobbyOnly = false }: { showHeader?: boolean; lobbyOnly?: boolean }) {
  const chatMessages = useNetStore((s) => s.chatMessages);
  const friendChatMessages = useNetStore((s) => s.friendChatMessages);
  const friends = useNetStore((s) => s.friends);
  const myAccount = useNetStore((s) => s.account);
  const playerName = useNetStore((s) => s.playerName);
  const connState = useNetStore((s) => s.connState);
  const friendChatUnreadByAccount = useNetStore((s) => s.friendChatUnreadByAccount);
  const markFriendChatRead = useNetStore((s) => s.markFriendChatRead);
  const [activeTab, setActiveTab] = useState<ChatTab>("lobby");
  const [lobbyInput, setLobbyInput] = useState("");
  const [friendInput, setFriendInput] = useState("");
  const [selectedFriendAccount, setSelectedFriendAccount] = useState("");
  const [friendConversationOpen, setFriendConversationOpen] = useState(false);
  const [friendChatCoolingDown, setFriendChatCoolingDown] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const cooldownTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const selectedFriend = useMemo(() => friends.find(
    (friend) => friendAccountKey(friend.account) === friendAccountKey(selectedFriendAccount),
  ), [friends, selectedFriendAccount]);

  const totalFriendUnread = Object.values(friendChatUnreadByAccount).reduce((total, count) => total + count, 0);

  useEffect(() => {
    if (!lobbyOnly) HomeRequest.requestFriendList();
    return () => {
      if (cooldownTimer.current) clearTimeout(cooldownTimer.current);
    };
  }, [lobbyOnly]);

  useEffect(() => {
    if (friends.length === 0) {
      setSelectedFriendAccount("");
      setFriendConversationOpen(false);
      return;
    }
    if (selectedFriendAccount && !selectedFriend) {
      setSelectedFriendAccount("");
      setFriendConversationOpen(false);
    }
  }, [friends.length, selectedFriend, selectedFriendAccount]);

  useEffect(() => {
    if (activeTab !== "friends" || !friendConversationOpen || !selectedFriendAccount) return;
    markFriendChatRead(selectedFriendAccount);
  }, [activeTab, friendChatMessages, friendConversationOpen, markFriendChatRead, selectedFriendAccount]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeTab, chatMessages, friendChatMessages, selectedFriendAccount]);

  const sendLobbyMessage = () => {
    const text = lobbyInput.trim();
    if (!text) return;
    HomeRequest.sendChat(text, playerName);
    setLobbyInput("");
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

  const selectFriend = (account: string) => {
    setSelectedFriendAccount(account);
    setFriendInput("");
    setFriendConversationOpen(true);
    markFriendChatRead(account);
  };

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="lobby-chat-panel">
      {showHeader && (
        <div className="border-b border-outline px-3 py-3">
          <h3 className="text-sm font-bold text-on-surface">聊天</h3>
        </div>
      )}

      {!lobbyOnly && <PillTabList className="grid w-full grid-cols-2" role="tablist" aria-label="聊天频道">
        <button
          type="button"
          role="tab"
          onClick={() => setActiveTab("lobby")}
          aria-selected={activeTab === "lobby"}
          className={TAB_BASE + " " + (activeTab === "lobby" ? TAB_ACTIVE : TAB_IDLE)}
        >
          大厅
        </button>
        <button
          type="button"
          role="tab"
          onClick={() => setActiveTab("friends")}
          aria-selected={activeTab === "friends"}
          className={TAB_BASE + " relative " + (activeTab === "friends" ? TAB_ACTIVE : TAB_IDLE)}
        >
          好友
          {totalFriendUnread > 0 && (
            <span className="ml-1 rounded-full bg-red-500 px-1.5 py-0.5 text-[9px] text-white">
              {totalFriendUnread > 9 ? "9+" : totalFriendUnread}
            </span>
          )}
        </button>
      </PillTabList>}

      {activeTab === "lobby" ? (
        <>
          <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3 py-3" aria-live="polite">
            {chatMessages.length === 0 && (
              <p className="my-auto text-center text-sm text-on-surface-muted">还没有消息，来打个招呼吧</p>
            )}
            {chatMessages.map((msg, i) => (
              <div key={i} className="min-w-0 break-all text-sm leading-5 @[1024px]:text-xs">
                <span className={msg.Name === playerName ? "text-primary" : "text-on-surface"}>
                  {msg.Name ? <PlayerName name={msg.Name} /> : "系统"}
                </span>
                <span data-no-i18n={msg.Name ? true : undefined} className="ml-1 text-on-surface">{msg.Msg}</span>
              </div>
            ))}
            <div ref={bottomRef} />
          </div>

          <ChatInput
            value={lobbyInput}
            onChange={setLobbyInput}
            onSend={sendLobbyMessage}
            disabled={connState !== "connected"}
            placeholder={connState === "connected" ? "输入大厅消息" : "等待服务器连接"}
          />
        </>
      ) : (
        <div className="min-h-0 flex-1">
          <FriendChatView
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
            onBack={() => setFriendConversationOpen(false)}
            onSend={sendFriendMessage}
            conversationOpen={friendConversationOpen}
            bottomRef={bottomRef}
          />
        </div>
      )}
    </div>
  );
}

function ChatInput({ value, onChange, onSend, disabled, placeholder }: {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  disabled: boolean;
  placeholder: string;
}) {
  return (
    <div className="flex gap-2 border-t border-outline bg-surface p-2">
      <input
        className="h-12 min-w-0 flex-1 rounded-none border-0 border-b border-outline bg-transparent px-0 text-base text-on-surface outline-none transition-colors placeholder:text-on-surface-muted focus:border-primary disabled:cursor-not-allowed disabled:opacity-60 @[1024px]:h-10 @[1024px]:text-sm"
        placeholder={placeholder}
        aria-label="聊天消息"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !disabled) onSend();
        }}
        disabled={disabled}
        maxLength={100}
      />
      <button
        type="button"
        onClick={onSend}
        disabled={disabled || !value.trim()}
        className="h-12 min-w-16 rounded-md bg-primary px-3 text-sm font-bold text-on-primary transition-colors hover:bg-primary-hover disabled:bg-surface-subtle disabled:text-on-surface-muted @[1024px]:h-10"
      >
        发送
      </button>
    </div>
  );
}
