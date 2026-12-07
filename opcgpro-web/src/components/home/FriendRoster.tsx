"use client";

import { useEffect, useRef, useState } from "react";
import { EllipsisVertical, MessageCircle, Swords, UserMinus } from "lucide-react";
import PlayerName from "@/components/ui/PlayerName";
import { LeaderChampionBadgeList } from "@/components/ui/LeaderChampionBadge";
import { HomeRequest } from "@/net/HomeProtocol";
import { useNetStore } from "@/store/netStore";
import type { FriendInfo } from "@/types/net";
import SpectateJoinButton from "./SpectateJoinButton";
import styles from "./FriendRoster.module.css";

const PRESENCE_TEXT = { idle: "在线", matching: "匹配中", playing: "对战中", spectating: "观战中", offline: "离线" } as const;

/** 头像取昵称首字，并按账号散列固定在品牌色系内，避免每个好友都同色。 */
const AVATAR_TINTS = ["#563879", "#1f6f8b", "#2b6f4f", "#8a5a1e", "#7a2f52", "#3b4a94"];

function avatarTint(account: string) {
  const sum = Array.from(account).reduce((total, char) => total + char.charCodeAt(0), 0);
  return AVATAR_TINTS[sum % AVATAR_TINTS.length];
}

function FriendAvatar({ friend }: { friend: FriendInfo }) {
  const online = friend.online && friend.status !== "offline";
  return (
    <span aria-hidden="true" className={styles.avatar} data-online={online} style={{ background: avatarTint(friend.account) }}>
      {friend.name.trim().slice(0, 1).toLocaleUpperCase("zh-CN") || "友"}
      {friend.status === "playing" && <span className={styles.busyMark}>⚔</span>}
    </span>
  );
}

export default function FriendRoster({ friends, onChat }: { friends: FriendInfo[]; onChat: (account: string) => void }) {
  const canManage = useNetStore(s => s.maintenance.canManage);
  const [pending, setPending] = useState<FriendInfo | null>(null);
  const [menuAccount, setMenuAccount] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuAccount) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent && event.key !== "Escape") return;
      if (event.type === "mousedown" && menuRef.current?.contains(event.target as Node)) return;
      setMenuAccount(null);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [menuAccount]);

  const askRemove = (friend: FriendInfo) => {
    setMenuAccount(null);
    setPending(friend);
    dialog.current?.showModal();
  };

  // 在线组沿用原顺序：空闲、匹配、观战在前，对战中在后。离线仍单独成组，排在后面。
  const online = friends
    .filter(friend => friend.online && friend.status !== "offline")
    .sort((a, b) => Number(a.status === "playing") - Number(b.status === "playing"));
  const offline = friends.filter(friend => !friend.online || friend.status === "offline");
  const groups: ReadonlyArray<{ key: string; title: string; members: FriendInfo[] }> = [
    { key: "online", title: "在线好友", members: online },
    { key: "offline", title: "离线好友", members: offline },
  ];

  const canInvite = (friend: FriendInfo) => friend.online && friend.status === "idle";
  const canSpectate = (friend: FriendInfo) => friend.online && friend.status === "playing" && Boolean(friend.roomId) && (friend.spectateMode !== "closed" || canManage);

  const row = (friend: FriendInfo) => {
    const presence = friend.online ? friend.status : "offline";
    const menuOpen = menuAccount === friend.account;
    return <li key={friend.account} className={styles.friend} data-state={PRESENCE_TEXT[presence]}>
      <FriendAvatar friend={friend} />
      <div className={styles.names}>
        <PlayerName name={friend.name} className={styles.name} />
        <span className={styles.meta}>
          <span className={styles.presence} data-state={presence}>{PRESENCE_TEXT[presence]}</span>
          <LeaderChampionBadgeList leaderNumbers={friend.championLeaderNumbers} className={styles.badges} />
        </span>
      </div>
      <div className={styles.actions} ref={menuOpen ? menuRef : undefined}>
        <button type="button" className={styles.action} aria-label={`私聊：${friend.name}`} title="私聊" onClick={() => onChat(friend.account)}><MessageCircle /></button>
        {canInvite(friend) &&
          <button type="button" className={`${styles.action} ${styles.fineOnly}`} aria-label={`邀请对战：${friend.name}`} title="邀请对战" onClick={() => HomeRequest.invitePlayer(friend.account)}><Swords /></button>}
        {canSpectate(friend) && friend.roomId &&
          <SpectateJoinButton roomId={friend.roomId} seatIndex={friend.seatIndex ?? 0} mode={friend.spectateMode} isFriend iconOnly actionClass={`${styles.action} ${styles.fineOnly}`} />}
        <button type="button" className={`${styles.action} ${styles.danger} ${styles.fineOnly}`} aria-label={`删除好友：${friend.name}`} title="删除好友" onClick={() => askRemove(friend)}><UserMinus /></button>
        <div className={styles.more}>
          <button
            type="button"
            className={`${styles.action} ${styles.coarseOnly}`}
            aria-label={`更多操作：${friend.name}`}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuAccount(menuOpen ? null : friend.account)}
          ><EllipsisVertical /></button>
          {menuOpen && (
            <div role="menu" aria-label={`${friend.name} 的操作`} className={styles.menu}>
              {canInvite(friend) && (
                <button type="button" role="menuitem" onClick={() => { setMenuAccount(null); HomeRequest.invitePlayer(friend.account); }}>
                  <Swords aria-hidden="true" />邀请对战
                </button>
              )}
              {canSpectate(friend) && friend.roomId &&
                <SpectateJoinButton
                  roomId={friend.roomId}
                  seatIndex={friend.seatIndex ?? 0}
                  mode={friend.spectateMode}
                  isFriend
                  actionClass={styles.menuItem}
                />}
              <button type="button" role="menuitem" className={styles.menuDanger} onClick={() => askRemove(friend)}>
                <UserMinus aria-hidden="true" />删除好友
              </button>
            </div>
          )}
        </div>
      </div>
    </li>;
  };

  return (
    <>
      {friends.length === 0 && <p className={styles.empty}>暂无好友，可在申请页添加好友。</p>}
      <div className={styles.groups} role="group" aria-label="好友列表">
        {groups.filter(group => group.members.length > 0).map(group => (
          <section key={group.key} className={styles.group} aria-label={`${group.title} ${group.members.length}`}>
            <h3 className={styles.groupTitle}>
              {group.title}
              <span className={styles.groupCount}>{group.members.length}</span>
            </h3>
            <ul aria-label={group.title} className={styles.list}>{group.members.map(row)}</ul>
          </section>
        ))}
      </div>
      <dialog ref={dialog} aria-labelledby="friend-remove-title" className={styles.confirm} onClose={() => setPending(null)}>
        <h3 id="friend-remove-title" className="font-bold">确认删除好友「{pending?.name}」？</h3>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" autoFocus className="min-h-11 px-3" onClick={() => dialog.current?.close()}>取消</button>
          <button type="button" className="min-h-11 rounded-md border border-outline px-3 text-error hover:border-error/40 hover:bg-error/5" onClick={() => {
            if (pending && friends.some(friend => friend.account === pending.account)) HomeRequest.removeFriend(pending.account);
            dialog.current?.close();
          }}>确认删除</button>
        </div>
      </dialog>
    </>
  );
}
