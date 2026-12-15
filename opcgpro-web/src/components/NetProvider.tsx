"use client";

import { UI_BASE_PATH, browserRoute } from "@/lib/uiRelease";

import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useNetBootstrap } from "@/hooks/useNet";
import { useNetStore } from "@/store/netStore";
import GlobalAnnouncementBanner from "@/components/ui/GlobalAnnouncementBanner";
import MessageBox from "@/components/ui/MessageBox";
import SeasonTitleNoticeModal from "@/components/home/SeasonTitleNoticeModal";
import { GameRequest } from "@/net/GameRequest";
import { getSavedLoginAccount } from "@/net/HomeProtocol";
import { NetManager } from "@/net/NetManager";
import { startGameEntryRecovery } from "@/net/gameEntryRecovery";
import { currentContentVersion, selectCardContent } from "@/lib/sprite";
import { prepareCardCatalog } from "@/data/CardLoader";
import { useGameStore } from "@/store/gameStore";

const LOBBY_CONTENT_POLL_MS = 60_000;
const ROOM_CONTENT_POLL_MS = 15_000;

function CardContentSubscription({ pathname }: { pathname: string | null }) {
  const roomRelease = useGameStore(s => s.contentRelease);
  const roomArt = useGameStore(s => s.artManifest);
  useEffect(() => {
    let cancelled = false;
    let loading = false;
    const isRoomRoute = /^\/(game|spectate|replay)(\/|$)/.test(pathname ?? "");
    async function refresh() {
      if (loading || document.hidden) return;
      loading = true;
      try {
        if (isRoomRoute) {
          await prepareCardCatalog(roomRelease, currentContentVersion);
          if (!cancelled) await selectCardContent("room", roomRelease, roomArt);
        } else {
          const response = await fetch("/backend/version", { cache: "no-store" });
          if (!response.ok) return;
          const value = await response.json();
          if (!cancelled && value.contentRelease) {
            await prepareCardCatalog(value.contentRelease, currentContentVersion);
            if (!cancelled) await selectCardContent("lobby", value.contentRelease, value.artManifest);
          }
        }
      } catch { /* 断网或图集尚未到达时，下一次重试。 */ }
      finally { loading = false; }
    }
    void refresh();
    const timer = window.setInterval(refresh, isRoomRoute ? ROOM_CONTENT_POLL_MS : LOBBY_CONTENT_POLL_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => { cancelled = true; window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [pathname, roomRelease, roomArt]);
  return null;
}

export default function NetProvider({ children }: { children: ReactNode }) {
  useNetBootstrap();
  const router = useRouter();
  const pathname = usePathname();
  const navigateTo = useNetStore((s) => s.navigateTo);
  const loggedIn = useNetStore((s) => s.loggedIn);
  const connState = useNetStore((s) => s.connState);
  const matchState = useNetStore((s) => s.matchState);
  const requiresLogin = pathname === "/game" || pathname === "/spectate";
  const enteringGame = loggedIn && pathname !== "/game"
    && (navigateTo === "/game" || (matchState === "matched" && !navigateTo));

  useEffect(() => {
    if (loggedIn) router.prefetch("/game");
  }, [loggedIn, router]);

  useEffect(() => {
    if (!loggedIn || matchState !== "submitting" || connState !== "connected") return;
    const timer = window.setInterval(() => {
      if (useNetStore.getState().matchState === "submitting") GameRequest.checkMatchQueue();
    }, 5_000);
    return () => window.clearInterval(timer);
  }, [loggedIn, matchState, connState]);

  useEffect(() => {
    if (!requiresLogin || loggedIn) return;
    if (pathname !== "/game" || !getSavedLoginAccount()) router.replace("/home");
  }, [loggedIn, requiresLogin, pathname, router]);

  useEffect(() => {
    // 路由停滞后的整页恢复会先挂载页面，再收到登录和原桌快照。此时抢先跳大厅
    // 会与恢复并发，甚至在牌桌已显示后才完成跳转。等待窗口跨越登录成功这一帧。
    if (pathname !== "/game" || useNetStore.getState().loggedIn || !getSavedLoginAccount()) return;
    const deadline = window.setTimeout(() => {
      const net = useNetStore.getState();
      if (browserRoute() !== "/game" || net.navigateTo && net.navigateTo !== "/game") return;
      if (!net.loggedIn || !useGameStore.getState().roomId) router.replace("/home");
    }, 8000);
    return () => window.clearTimeout(deadline);
  }, [pathname, router]);

  useEffect(() => {
    if (navigateTo) {
      // push 只发起异步导航；到达目标页面前保留请求，避免加载停滞后失去恢复依据。
      const [targetPath, query] = navigateTo.split("?", 2);
      if (pathname === targetPath) {
        if (query && window.location.search !== "?" + query) {
          window.history.replaceState(null, "", UI_BASE_PATH + navigateTo);
        }
        useNetStore.getState().setNavigateTo(null);
      } else router.push(navigateTo);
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
      {!loggedIn && pathname==="/game" && <div className="flex h-dvh items-center justify-center bg-slate-950 text-white" role="status">正在恢复原牌桌…</div>}
      <CardContentSubscription pathname={pathname} />
      <GlobalAnnouncementBanner />
      {loggedIn && pathname !== "/game" && navigateTo !== "/game" && <SeasonTitleNoticeModal />}
      <MessageBox />
    </>
  );
}
