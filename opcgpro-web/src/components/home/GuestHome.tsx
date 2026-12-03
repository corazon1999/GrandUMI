"use client";

import dynamic from "next/dynamic";
import { UserRound } from "lucide-react";
import type { HomeUpdates } from "@/data/changelog";

import { useEffect, useState, useSyncExternalStore } from "react";
import { getSavedLoginAccount } from "@/net/HomeProtocol";
import { useNetStore } from "@/store/netStore";
import Modal from "@/components/ui/Modal";
import HomeLanding from "./HomeLanding";
import { useHomeLocation, type HomeLocation } from "./homeLocation";
import { SiteHeader, type PrimaryActions } from "./SiteNavigation";
import LayoutPreviewFrame from "./LayoutPreviewFrame";
import { useLayoutSettings } from "./LayoutSettingsProvider";
import styles from "./Campaign.module.css";
import type { InternationalAuthView } from "./InternationalAuthPanel";

const DeckEditorWorkspace = dynamic(() => import("@/components/deck-editor/DeckEditorWorkspace"));
const CardCatalogPanel = dynamic(() => import("./CardCatalogPanel"));
const LeaderLeaderboardPanel = dynamic(() => import("./LeaderLeaderboardPanel"));
const ChangelogModal = dynamic(() => import("./ChangelogModal"));
const LoginPanel = dynamic(() => import("./LoginPanel"));
const InternationalAuthPanel = dynamic(() => import("./InternationalAuthPanel"));


const PORT_BUTTON = styles.control + " inline-flex min-h-11 min-w-11 items-center justify-center px-3 text-sm font-bold";

const AUTH_TITLE: Record<"signIn" | InternationalAuthView, string> = {
  signIn: "登录 GrandUMI",
  email: "邮箱注册",
  verifyEmail: "设置玩家账号",
  google: "Google 登录",
  googleFailed: "Google 登录",
};

export default function GuestHome({ updates }: { updates: HomeUpdates }) {
  const restoring = Boolean(useSyncExternalStore(useNetStore.subscribe, getSavedLoginAccount, () => null));
  const connectionState = useNetStore((s) => s.connState);
  const error = useNetStore((s) => s.error);
  const [slowRecovery, setSlowRecovery] = useState(false);
  useEffect(() => {
    if (!restoring) return;
    const timer = window.setTimeout(() => setSlowRecovery(true), 8000);
    return () => window.clearTimeout(timer);
  }, [restoring]);
  const canRetry = slowRecovery || error || connectionState === "reconnecting" || connectionState === "failed";
  const destination = useHomeLocation("home");
  const requestedView = destination.view === "deck" ? "builder" : destination.view;
  const view = requestedView === "catalog" || requestedView === "stats" || requestedView === "builder" ? requestedView : "home";
  const needsLogin = destination.view === "lobby" || destination.view === "tournaments";
  const [loginMode, setLoginMode] = useState<"signIn" | InternationalAuthView | null>(null);
  const [emailToken, setEmailToken] = useState("");
  const [googleAvailable, setGoogleAvailable] = useState(false);
  const [changelogId, setChangelogId] = useState<string | null>(null);
  const showChangelog = changelogId !== null;
  const { mode, suppressSettingsTrigger } = useLayoutSettings();
  const authModalOpen = loginMode !== null && !(restoring && loginMode === "signIn");
  const modalOpen = authModalOpen || showChangelog;

  const openDestination = (next: HomeLocation) => {
    destination.open(next);
    if (next.view === "lobby" || next.view === "tournaments") setLoginMode("signIn");
  };

  useEffect(() => {
    if (needsLogin) setLoginMode((current) => current ?? "signIn");
  }, [needsLogin]);

  useEffect(() => {
    if (modalOpen) return suppressSettingsTrigger();
  }, [modalOpen, suppressSettingsTrigger]);

  useEffect(() => {
    try {
      // 旧版曾在当前域名保存密码。升级后交给浏览器密码管理器。
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith("grandumi_password:")) localStorage.removeItem(key);
      }
    } catch {
      // 本地存储不可用时仍可浏览首页和手动登录。
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/backend/auth/status", { cache: "no-store", signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((status) => {
        if (status) setGoogleAvailable(status.google === true);
      }).catch(() => {
        // 登录方式查询失败时，仍可打开邮箱注册或使用账号密码登录。
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const handleAuthReturn = () => {
      const fragment = new URLSearchParams(location.hash.slice(1));
      const token = fragment.get("verify-email");
      const google = fragment.get("google");
      if (location.hash === "#sign-in") {
        setLoginMode("signIn");
      } else if (token && /^[A-Za-z0-9_-]{43}$/.test(token)) {
        setEmailToken(token);
        setLoginMode("verifyEmail");
      } else if (google === "complete" || google === "failed") {
        setLoginMode(google === "complete" ? "google" : "googleFailed");
      } else {
        return;
      }
      history.replaceState(history.state, "", location.pathname + location.search);
    };
    handleAuthReturn();
    window.addEventListener("hashchange", handleAuthReturn);
    return () => window.removeEventListener("hashchange", handleAuthReturn);
  }, []);

  const navigation: PrimaryActions = {
    home: () => destination.open({ view: "home" }),
    catalog: () => destination.open({ view: "catalog" }),
    deck: () => destination.open({ view: "builder" }),
    stats: () => destination.open({ view: "stats" }),
    lobby: () => openDestination({ view: "lobby" }),
  };

  const googleLogin = googleAvailable && (
    <div className="mt-3 grid border-t border-slate-800 pt-3">
      <a href="/backend/auth/google/start" className={PORT_BUTTON}>使用 Google 登录</a>
    </div>
  );

  return (
    <LayoutPreviewFrame mode={mode} fillMobileViewport>
      <div data-guest-home className={"flex h-full min-w-0 flex-col [padding-bottom:var(--layout-safe-bottom,0px)] [padding-left:var(--layout-safe-left,0px)] [padding-right:var(--layout-safe-right,0px)] [padding-top:max(var(--layout-safe-top,0px),var(--global-announcement-height,0px))] " + styles.workbench}>
        <SiteHeader active={view === "builder" ? "deck" : view} actions={navigation} guest>
          {restoring ? (
            <div className="flex items-center gap-2 text-sm font-bold">
              <span role="status">{canRetry ? "登录恢复待重试" : "正在恢复登录…"}</span>
              {canRetry && <button type="button" className={PORT_BUTTON} onClick={() => window.location.reload()}>重新连接</button>}
            </div>
          ) : (
            <>
              <button type="button" aria-haspopup="dialog" onClick={() => setLoginMode("signIn")} className={PORT_BUTTON}>
                <UserRound size={20} aria-hidden="true" className="@[768px]:hidden" />
                <span className="sr-only @[768px]:hidden">登录或注册</span>
                <span className="hidden @[768px]:inline">登录</span>
              </button>
              <button type="button" onClick={() => setLoginMode("email")} className={PORT_BUTTON + " " + styles.desktopRegister + " " + styles.primary}>注册</button>
            </>
          )}
        </SiteHeader>

        <main data-paper-ui className={"min-h-0 min-w-0 flex-1 overflow-hidden " + (view === "home" || view === "builder" ? "" : styles.sitePanel)}>
          {view === "home" && (
            <HomeLanding
              updates={updates}
              playLabel={restoring ? "开始对战" : "登录开始对战"}
              onNavigate={openDestination}
              onOpenChangelog={(id) => setChangelogId(id ?? "")}
              onOpenFeedback={() => setLoginMode("signIn")}
            />
          )}
          {view === "builder" && <DeckEditorWorkspace draft={destination.builder} />}
          {view === "catalog" && <CardCatalogPanel key={JSON.stringify(destination.catalog)} initialFilters={destination.catalog} />}
          {view === "stats" && <LeaderLeaderboardPanel publicStats initialLeader={destination.leader} initialMatchups={destination.matchups} />}
        </main>
        <Modal
          open={authModalOpen}
          onClose={() => { setLoginMode(null); setEmailToken(""); if (needsLogin) destination.open({ view: "home" }, true); }}
          title={loginMode ? AUTH_TITLE[loginMode] : undefined}
          maxWidthClass="max-w-md"
        >
          {loginMode === "signIn"
            ? <LoginPanel onRegister={() => setLoginMode("email")} googleLogin={googleLogin} />
            : loginMode && <InternationalAuthPanel key={loginMode} view={loginMode} emailToken={emailToken} onBack={() => { setEmailToken(""); setLoginMode("signIn"); }} />}
        </Modal>
        {showChangelog && <ChangelogModal open={showChangelog} entryId={changelogId ?? undefined} onClose={() => setChangelogId(null)} />}
      </div>
    </LayoutPreviewFrame>
  );
}
