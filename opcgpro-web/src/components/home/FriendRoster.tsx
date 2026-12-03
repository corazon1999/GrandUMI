"use client";

import { useRef, useState } from "react";
import { MessageCircle, Swords, UserMinus } from "lucide-react";
import PlayerName from "@/components/ui/PlayerName";
import { LeaderChampionBadgeList } from "@/components/ui/LeaderChampionBadge";
import { HomeRequest } from "@/net/HomeProtocol";
import { useNetStore } from "@/store/netStore";
import type { FriendInfo } from "@/types/net";
import SpectateJoinButton from "./SpectateJoinButton";
import styles from "./FriendRoster.module.css";

export default function FriendRoster({ friends, onChat }: { friends: FriendInfo[]; onChat: (account: string) => void }) {
  const canManage = useNetStore(s => s.maintenance.canManage);
  const [pending, setPending] = useState<FriendInfo | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      {friends.length === 0 && <p className="py-4 text-sm text-gray-500">暂无好友，可在申请页添加好友。</p>}
      <ul aria-label="好友列表">
        {[...friends].sort((a, b) =>
          (!a.online ? 2 : a.status === "playing" ? 1 : 0) -
          (!b.online ? 2 : b.status === "playing" ? 1 : 0),
        ).map(friend => {
          const status = !friend.online ? "离线" : friend.status === "playing" ? "对战中" : "在线";
          return <li key={friend.account} className={styles.friend}>
            <div className={styles.identity}>
              <span className={styles.dot} role="img" aria-label={status} data-state={status} />
              <div className="min-w-0"><PlayerName name={friend.name} /><LeaderChampionBadgeList leaderNumbers={friend.championLeaderNumbers} /></div>
            </div>
            <div className={styles.actions}>
              <button type="button" className={styles.action} aria-label={`私聊：${friend.name}`} title="私聊" onClick={() => onChat(friend.account)}><MessageCircle /></button>
              {friend.online && friend.status === "idle" &&
                <button type="button" className={styles.action} aria-label={`邀请对战：${friend.name}`} title="邀请对战" onClick={() => HomeRequest.invitePlayer(friend.account)}><Swords /></button>}
              {friend.online && friend.status === "playing" && friend.roomId && (friend.spectateMode !== "closed" || canManage) &&
                <SpectateJoinButton roomId={friend.roomId} seatIndex={friend.seatIndex ?? 0} mode={friend.spectateMode} isFriend iconOnly actionClass={styles.action} />}
              <button type="button" className={styles.action} aria-label={`删除好友：${friend.name}`} title="删除好友" onClick={() => {
                setPending(friend);
                dialog.current?.showModal();
              }}><UserMinus /></button>
            </div>
          </li>;
        })}
      </ul>
      <dialog ref={dialog} aria-labelledby="friend-remove-title" className={styles.confirm} onClose={() => setPending(null)}>
        <h3 id="friend-remove-title" className="font-bold">确认删除好友「{pending?.name}」？</h3>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" autoFocus className="min-h-11 px-3" onClick={() => dialog.current?.close()}>取消</button>
          <button type="button" className="min-h-11 rounded bg-red-700 px-3 text-white" onClick={() => {
            if (pending && friends.some(friend => friend.account === pending.account)) HomeRequest.removeFriend(pending.account);
            dialog.current?.close();
          }}>确认删除</button>
        </div>
      </dialog>
    </>
  );
}
