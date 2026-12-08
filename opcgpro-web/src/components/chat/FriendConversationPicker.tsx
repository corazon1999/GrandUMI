"use client";

import PlayerName from "@/components/ui/PlayerName";

import { friendAccountKey } from "@/store/netStore";
import type { FriendInfo } from "@/types/net";

interface Props {
  friends: FriendInfo[];
  selectedAccount: string;
  unreadByAccount: Record<string, number>;
  onSelect: (account: string) => void;
}

export default function FriendConversationPicker({
  friends,
  selectedAccount,
  unreadByAccount,
  onSelect,
}: Props) {
  const selectedKey = friendAccountKey(selectedAccount);

  return (
    <div
      className="flex gap-2 overflow-x-auto overscroll-x-contain px-2 py-2"
      role="listbox"
      aria-label="选择聊天好友"
    >
      {[...friends].sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name, "zh-CN")).map((friend) => {
        const accountKey = friendAccountKey(friend.account);
        const unread = unreadByAccount[accountKey] ?? 0;
        const selected = accountKey === selectedKey;
        return (
          <button
            key={friend.account}
            type="button"
            role="option"
            aria-selected={selected}
            aria-label={`${friend.name}，${friend.online ? "在线" : "离线"}${unread ? `，${unread} 条未读消息` : ""}`}
            onClick={() => onSelect(friend.account)}
            className={`relative flex min-h-11 max-w-48 shrink-0 items-center gap-2 rounded-md border px-3 py-1.5 text-left transition-colors ${
              selected
                ? "border-primary bg-primary text-on-primary"
                : "border-outline bg-surface text-on-surface hover:border-outline-strong hover:bg-surface-subtle"
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-2 w-2 shrink-0 rounded-full ${friend.online ? "bg-success" : "bg-outline-strong"}`}
            />
            <span className="min-w-0">
              <span className="block truncate text-xs font-bold"><PlayerName name={friend.name} /></span>
              <span className={`block truncate text-[10px] ${selected ? "text-on-primary/80" : "text-on-surface-muted"}`}>
                @{friend.account}
              </span>
            </span>
            {unread > 0 && (
              <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-error px-1 text-[10px] font-black text-on-primary">
                {unread > 9 ? "9+" : unread}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
