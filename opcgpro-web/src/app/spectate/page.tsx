"use client";

import { SiteHeader, publicSiteActions } from "@/components/home/SiteNavigation";
import styles from "@/components/home/Campaign.module.css";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { HomeRequest } from "@/net/HomeProtocol";
import { useNetStore } from "@/store/netStore";

/**
 * 观战入口页（M6）
 *
 * 用户输入房间 ID → 客户端发送 MsgSpectateRoom →
 * 服务端把客户端注册为 spectator，从此每次 BroadcastState 都会向其推送脱敏快照。
 */
export default function SpectatePage() {
  const [roomId, setRoomId] = useState("");
  const router = useRouter();
  const isJoining = useNetStore((s) => s.spectateState === "joining");

  const handleSpectate = () => {
    if (isJoining) return;
    HomeRequest.spectateRoom(roomId);
  };

  return (
    <div data-paper-ui className={styles.sitePanel + " @container flex h-[100dvh] flex-col pb-[env(safe-area-inset-bottom)]"}>
      <SiteHeader actions={publicSiteActions} />
      <main className="flex min-h-0 flex-1 items-center justify-center p-4">
      <div className={styles.paper + " w-full max-w-sm p-7 shadow-2xl"}>
        <h1 className={styles.heading + " mb-6 text-center text-2xl"}>观战</h1>
        <input
          className="mb-4 min-h-11 w-full min-w-0 rounded-none border-0 border-b border-outline bg-transparent px-0 py-2 text-body-md text-on-surface outline-none transition-colors placeholder:text-on-surface-muted focus:border-primary focus:ring-0"
          placeholder="输入房间 ID"
          value={roomId}
          disabled={isJoining}
          onChange={(e) => setRoomId(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleSpectate()}
        />
        <button
          onClick={handleSpectate}
          disabled={isJoining}
          aria-busy={isJoining}
          className={styles.control + " " + styles.primary + " min-h-11 w-full font-bold"}
        >
          {isJoining ? "正在进入…" : "开始观战"}
        </button>
        <button
          onClick={() => router.push("/home")}
          className={styles.control + " mt-2 min-h-11 w-full"}
        >
          返回大厅
        </button>
      </div>
      </main>
    </div>
  );
}
