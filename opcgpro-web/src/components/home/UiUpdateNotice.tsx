"use client";

import { useEffect, useState } from "react";
import { UI_BASE_PATH } from "@/lib/uiRelease";
import { useGameStore } from "@/store/gameStore";
import { useNetStore } from "@/store/netStore";

function idleLobby(s: ReturnType<typeof useNetStore.getState>) {
  return s.loggedIn && s.connState === "connected" && s.matchState === "idle"
    && s.roomOperation === "idle" && !s.roomCode && !s.friendlyRoom
    && !s.incomingInvite && !s.navigateTo && s.spectateState === "idle";
}

export default function UiUpdateNotice() {
  const idle = useNetStore(idleLobby);
  const roomId = useGameStore(s => s.roomId);
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    if (!idle || roomId || !UI_BASE_PATH) return;
    const controller = new AbortController();
    async function check() {
      if (document.visibilityState !== "visible") return;
      try {
        const response = await fetch("/ui-version.json", { cache: "no-store", signal: controller.signal });
        if (!response.ok) return;
        const { active } = await response.json();
        if (!controller.signal.aborted) setAvailable(/^[a-f0-9]{40}$/.test(active) && "/ui/" + active !== UI_BASE_PATH);
      } catch { /* 网络恢复后在下次大厅检查时重试。 */ }
    }
    void check();
    const timer = window.setInterval(check, 60000);
    document.addEventListener("visibilitychange", check);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [idle, roomId]);

  if (!idle || roomId || !available) return null;
  return <button type="button" className="w-full bg-sky-950 p-2 text-sm text-white" onClick={() => {
    if (!useGameStore.getState().roomId && idleLobby(useNetStore.getState())) window.location.assign("/home" + window.location.search);
  }}>界面已更新，点击使用新版</button>;
}
