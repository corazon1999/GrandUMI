"use client";

import { UI_BASE_PATH, browserRoute } from "@/lib/uiRelease";

import { useEffect, useLayoutEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useNet } from "@/hooks/useNet";
import { useNetStore } from "@/store/netStore";
import GlobalAnnouncementBanner from "@/components/ui/GlobalAnnouncementBanner";
import MessageBox from "@/components/ui/MessageBox";
import { getSessionReplacedNotice } from "@/net/sessionReplacement";
import { GameRequest } from "@/net/GameRequest";
import { NetManager } from "@/net/NetManager";
import { startGameEntryRecovery } from "@/net/gameEntryRecovery";
import { selectCardContent } from "@/lib/sprite";
import { useGameStore } from "@/store/gameStore";

const GAME_REFRESH_RESUME_KEY = "grandumi_resume_game_after_refresh";

function CardContentSubscription({ pathname }: { pathname: string | null }) {
  const roomRelease = useGameStore(s => s.contentRelease);
  const roomArt = useGameStore(s => s.artManifest);
  useLayoutEffect(() => {
    let cancelled = false;
    let loading = false;
    async function refresh() {
      if (loading || document.hidden) return;
      loading = true;
      try {
        if (/^\/(game|spectate|replay)(\/|$)/.test(pathname ?? "")) {
          await selectCardContent("room", roomRelease, roomArt);
        } else {
          const response = await fetch("/backend/version", { cache: "no-store" });
          if (!response.ok) return;
          const value = await response.json();
          if (!cancelled && value.contentRelease) await selectCardContent("lobby", value.contentRelease, value.artManifest);
        }
      } catch { /* 断网或图集尚未到达时，下一次重试。 */ }
      finally { loading = false; }
    }
    void refresh();
    const timer = window.setInterval(refresh, 5000);
    document.addEventListener("visibilitychange", refresh);
    return () => { cancelled = true; window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [pathname, roomRelease, roomArt]);
  return null;
}

export default function NetProvider({ children }: { children: ReactNode }) {
  useNet();
  const router = useRouter();
  const pathname = usePathname();
  const navigateTo = useNetStore((s) => s.navigateTo);
  const loggedIn = useNetStore((s) => s.loggedIn);
  const matchState = useNetStore((s) => s.matchState);
  const requiresLogin = pathname === "/game" || pathname === "/spectate";
  const enteringGame = loggedIn && pathname !== "/game"
    && (navigateTo === "/game" || (matchState === "matched" && !navigateTo));

  useEffect(() => {
    if (loggedIn) router.prefetch("/game");
  }, [loggedIn, router]);

  useEffect(() => {
    // 对局页整页刷新会重建内存登录态；先留下仅本标签页生效的一次性恢复标记，
    // 握手完成后再用已保存账号自动登录，由服务端按账号找回原房间。
    if (!loggedIn && requiresLogin) {
      if (pathname === "/game") {
        const savedAccount = localStorage.getItem("grandumi_account")?.trim();
        if (savedAccount && !getSessionReplacedNotice()) {
          sessionStorage.setItem(GAME_REFRESH_RESUME_KEY, "1");
        } else {
          sessionStorage.removeItem(GAME_REFRESH_RESUME_KEY);
        }
      }
      router.replace("/home");
    }
  }, [loggedIn, pathname, requiresLogin, router]);

  useEffect(() => {
    if (navigateTo) {
      // push 只发起异步导航；到达目标页面前保留请求，避免加载停滞后失去恢复依据。
      if (pathname === navigateTo) useNetStore.getState().setNavigateTo(null);
      else router.push(navigateTo);
    }
  }, [navigateTo, pathname, router]);

  useEffect(() => {
    if (!enteringGame) return;
    return startGameEntryRecovery({
      isPending: () => {
        const net = useNetStore.getState();
        return net.loggedIn && browserRoute() !== "/game"
          && (net.navigateTo === "/game" || (net.matchState === "matched" && !net.navigateTo));
      },
      isConnected: () => NetManager.isConnected,
      requestState: () => { GameRequest.refreshStateSnapshot(); },
      retryNavigation: () => {
        if (useNetStore.getState().navigateTo === "/game") router.replace("/game");
      },
      reloadGame: () => {
        console.warn("[入场] 页面跳转超时，重新加载对局页并恢复原房间。");
        window.location.replace(UI_BASE_PATH + "/game");
      },
    });
  }, [enteringGame, router]);

  return (
    <>
      {(loggedIn || !requiresLogin) && children}
      <CardContentSubscription pathname={pathname} />
      <GlobalAnnouncementBanner />
      <MessageBox />
    </>
  );
}
