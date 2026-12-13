"use client";

import { useState } from "react";
import { UserPlus } from "lucide-react";
import { requestInsights } from "@/net/profileInsights";
import { useGameStore } from "@/store/gameStore";
import { useNetStore } from "@/store/netStore";

export default function SettlementFriendButton() {
  const roomId = useGameStore(s => s.roomId);
  const practice = useGameStore(s => Boolean(s.practice));
  const connected = useNetStore(s => s.connState === "connected" && Boolean(s.account));
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<{ room: string; message: string; done: boolean }>();
  if (practice || !roomId) return null;
  const current = notice?.room === roomId ? notice : undefined;
  const add = async () => {
    setPending(true);
    try {
      const { accepted } = await requestInsights("addOpponent", { roomId });
      setNotice({ room: roomId, message: accepted ? "已成为好友" : "好友申请已发送", done: true });
    } catch (e) {
      setNotice({ room: roomId, message: (e as Error).message, done: false });
    } finally { setPending(false); }
  };
  return (
    <div className="flex flex-col items-center gap-1">
      <button type="button" onClick={add} disabled={!connected || pending || current?.done}
        className="inline-flex h-12 items-center gap-2 rounded-full border border-violet-300 bg-violet-900 px-5 font-bold text-white hover:bg-violet-800 disabled:opacity-70">
        <UserPlus size={18} aria-hidden="true" />
        {pending ? "正在发送…" : current?.done ? current.message : "加对手为好友"}
      </button>
      {current && !current.done && <p role="status" className="max-w-60 text-center text-xs text-amber-200">{current.message}</p>}
    </div>
  );
}
