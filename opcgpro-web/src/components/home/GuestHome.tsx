"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { ShipWheel, Trophy, UserRound } from "lucide-react";
import { resultsHref } from "@/lib/tournamentResults";
import type { HomeUpdates } from "@/data/changelog";

import { useEffect, useState, useSyncExternalStore } from "react";
import { getSavedLoginAccount } from "@/net/HomeProtocol";
import { useNetStore } from "@/store/netStore";
import Modal from "@/components/ui/Modal";
import { PillTabList } from "@/components/ui/PillTabList";
import { TAB_ACTIVE, TAB_BASE, TAB_IDLE } from "@/components/ui/SiteChrome";
import HomeLanding from "./HomeLanding";
import { useHomeLocation, type HomeLocation } from "./homeLocation";
import { publicSiteActions, SiteBottomNav, SiteHeader, type PrimaryActions } from "./SiteNavigation";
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


/* 访客态登录和注册入口均保留 44px 的可点击高度。 */
const PORT_BUTTON =
  "inline-flex h-11 min-w-11 items-center justify-center gap-2 rounded-[10px] border border-on-primary/16 bg-black/18 px-3.5 text-label-md " +
  "text-on-primary/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-sm transition-all duration-state-change hover:border-on-primary/28 hover:bg-on-primary/14 hover:text-on-primary " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-on-primary";
const PORT_BUTTON_PRIMARY =
  "hidden h-11 min-w-11 items-center justify-center gap-2 rounded-[10px] border border-on-primary/30 bg-on-primary px-4 text-label-md @[768px]:inline-flex " +
  "text-primary shadow-sm transition-all duration-state-change hover:bg-primary-tint " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-on-primary";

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
  const needsLogin = destination.view === "lobby" || destination.view === "tournaments" || destination.view === "history";
  const [loginReady, setLoginReady] = useState(false);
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
    if (next.view === "lobby" || next.view === "tournaments" || next.view === "history") setLoginMode("signIn");
  };

  useEffect(() => {
    setLoginReady(true);
  }, []);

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
    <div className="mt-4 space-y-3">
      <div className="flex items-center gap-3 text-xs text-[var(--muted-ink)]">
        <span className="h-px flex-1 bg-[var(--rule)]" />
        <span>或</span>
        <span className="h-px flex-1 bg-[var(--rule)]" />
      </div>
      <a
        href="/backend/auth/google/start"
        className="flex h-11 w-full items-center justify-center gap-2.5 rounded-lg border border-[var(--rule)] bg-[var(--paper)] px-4 text-sm font-bold text-[var(--ink)] transition-colors hover:bg-[var(--wash)] focus-visible:outline-2 focus-visible:outline-[var(--focus)]"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
          <path fill="#EA4335" d="M12 10.2v3.9h5.4c-.2 1.3-1.5 3.9-5.4 3.9-3.2 0-5.9-2.7-5.9-6s2.7-6 5.9-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.4 14.6 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12s4.3 9.5 9.5 9.5c5.5 0 9.1-3.9 9.1-9.3 0-.6-.1-1.1-.2-1.6H12Z" />
          <path fill="#34A853" d="M3.6 7.4l3.2 2.3C7.7 7.6 9.7 6 12 6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.4 14.6 2.5 12 2.5 8.3 2.5 5.2 4.6 3.6 7.4Z" opacity=".001" />
          <path fill="#4285F4" d="M21.1 12.2c0-.6-.1-1.1-.2-1.6H12v3.9h5.4c-.3 1.3-1 2.4-2.1 3.1l3.3 2.6c1.9-1.8 2.5-4.4 2.5-8Z" />
          <path fill="#FBBC05" d="M6.1 14c-.2-.6-.3-1.3-.3-2s.1-1.4.3-2L2.9 7.5C2.3 8.9 2 10.4 2 12s.3 3.1.9 4.5L6.1 14Z" />
          <path fill="#34A853" d="M12 21.5c2.6 0 4.8-.9 6.4-2.3l-3.3-2.6c-.9.6-2 1-3.1 1-2.4 0-4.4-1.6-5.1-3.8l-3.2 2.5c1.5 3 4.6 5.2 8.3 5.2Z" />
        </svg>
        <span>使用 Google 账号继续</span>
      </a>
    </div>
  );

  return (
    <LayoutPreviewFrame mode={mode} fillMobileViewport>
      <div data-guest-home className={"flex h-full min-w-0 flex-col [padding-bottom:var(--layout-safe-bottom,0px)] [padding-left:var(--layout-safe-left,0px)] [padding-right:var(--layout-safe-right,0px)] [padding-top:max(var(--layout-safe-top,0px),var(--global-announcement-height,0px))] " + styles.workbench}>
        <SiteHeader active={view === "builder" ? "deck" : view} actions={navigation} guest>
          <Link href={resultsHref()} prefetch={false} aria-label="公开赛果" title="公开赛果" className={PORT_BUTTON}>
            <Trophy size={18} aria-hidden="true" /><span className="hidden @[768px]:inline">公开赛果</span>
          </Link>
          {restoring ? (
            <div className="flex items-center gap-2 text-sm font-bold">
              <span role="status">{canRetry ? "登录恢复待重试" : "正在恢复登录…"}</span>
              {canRetry && <button type="button" className={PORT_BUTTON} onClick={() => window.location.reload()}>重新连接</button>}
            </div>
          ) : (
            <>
              <Link
                href={publicSiteActions.lobby}
                prefetch={false}
                aria-haspopup="dialog"
                onNavigate={(event) => { event.preventDefault(); setLoginMode("signIn"); }}
                className={PORT_BUTTON}
              >
                <UserRound size={20} aria-hidden="true" className="@[768px]:hidden" />
                <span className="sr-only @[768px]:hidden">登录或注册</span>
                <span className="hidden @[768px]:inline">登录</span>
              </Link>
              <button type="button" onClick={() => setLoginMode("email")} className={PORT_BUTTON_PRIMARY}>注册</button>
            </>
          )}
        </SiteHeader>

        <main data-paper-ui className={"min-h-0 min-w-0 flex-1 overflow-hidden " + (view === "home" || view === "builder" ? "" : styles.sitePanel)}>
          {needsLogin && !loginReady && (
            <p role="status" className="border-b border-outline bg-surface px-4 py-3 text-sm text-on-surface">
              正在加载登录界面。若长时间停在这里，请刷新网页或换用系统浏览器重试。
            </p>
          )}
          {view === "home" && (
            <HomeLanding
              restoring={restoring}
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
        {/* 底栏在 shell 内、主区之后：flex 子元素不会盖住内容，安全区已由 shell 承担。 */}
        <SiteBottomNav active={view === "builder" ? "deck" : view} actions={navigation} guest />
        <Modal
          open={authModalOpen}
          onClose={() => { setLoginMode(null); setEmailToken(""); if (needsLogin) destination.open({ view: "home" }, true); }}
          eyebrow={loginMode === "signIn" || loginMode === "email" ? "ACCOUNT · SIGN IN" : "ACCOUNT · REGISTER"}
          title={loginMode ? AUTH_TITLE[loginMode] : undefined}
          size={loginMode === "signIn" || loginMode === "email" ? "w520" : "w520"}
          footer={
            loginMode === "signIn" || loginMode === "email" ? (
              <p className="w-full text-center text-body-sm text-on-surface-muted">
                {loginMode === "signIn" ? "还没有账号？" : "已有账号？"}
                <button
                  type="button"
                  onClick={() => setLoginMode(loginMode === "signIn" ? "email" : "signIn")}
                  className="ml-1 inline-flex min-h-11 items-center px-1 font-label text-label-sm text-primary hover:underline pointer-fine:min-h-0 pointer-fine:px-0"
                >
                  {loginMode === "signIn" ? "去注册" : "去登录"}
                </button>
              </p>
            ) : undefined
          }
        >
          {(loginMode === "signIn" || loginMode === "email") && (
            <div className="mb-4 space-y-3">
              <div className="flex items-center gap-2.5 text-xs text-[var(--muted-ink)]">
                <ShipWheel size={18} aria-hidden="true" className="shrink-0 text-[var(--brand)]" />
                <span>登录以同步卡组、匹配对战与参与赛事</span>
              </div>
              <PillTabList role="tablist" aria-label="认证方式" className="grid w-full grid-cols-2">
                <button
                  type="button"
                  role="tab"
                  aria-selected={loginMode === "signIn"}
                  onClick={() => setLoginMode("signIn")}
                  className={TAB_BASE + " " + (loginMode === "signIn" ? TAB_ACTIVE : TAB_IDLE)}
                >
                  账号登录
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={loginMode === "email"}
                  onClick={() => setLoginMode("email")}
                  className={TAB_BASE + " " + (loginMode === "email" ? TAB_ACTIVE : TAB_IDLE)}
                >
                  邮箱注册
                </button>
              </PillTabList>
            </div>
          )}
          {loginMode === "signIn"
            ? <LoginPanel googleLogin={googleLogin} />
            : loginMode && (
              <InternationalAuthPanel
                key={loginMode}
                view={loginMode}
                emailToken={emailToken}
                showBackButton={loginMode !== "email"}
                onBack={() => { setEmailToken(""); setLoginMode("signIn"); }}
              />
            )}
        </Modal>
        {showChangelog && <ChangelogModal open={showChangelog} entryId={changelogId ?? undefined} onClose={() => setChangelogId(null)} />}
      </div>
    </LayoutPreviewFrame>
  );
}
