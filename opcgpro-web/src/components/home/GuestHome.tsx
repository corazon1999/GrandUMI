"use client";

import dynamic from "next/dynamic";
import type { HomeUpdates } from "@/data/changelog";

import { useEffect, useState } from "react";
import Modal from "@/components/ui/Modal";
import HomeLanding from "./HomeLanding";
import { useHomeLocation, type HomeLocation } from "./homeLocation";
import { SiteHeader, type PrimaryActions } from "./SiteNavigation";
import LayoutPreviewFrame from "./LayoutPreviewFrame";
import { useLayoutSettings } from "./LayoutSettingsProvider";
import styles from "./Campaign.module.css";
import type { LoginMode } from "./LoginPanel";
import type { InternationalAuthView } from "./InternationalAuthPanel";

const DeckEditorWorkspace = dynamic(() => import("@/components/deck-editor/DeckEditorWorkspace"));
const CardCatalogPanel = dynamic(() => import("./CardCatalogPanel"));
const LeaderLeaderboardPanel = dynamic(() => import("./LeaderLeaderboardPanel"));
const ChangelogModal = dynamic(() => import("./ChangelogModal"));
const LoginPanel = dynamic(() => import("./LoginPanel"));
const InternationalAuthPanel = dynamic(() => import("./InternationalAuthPanel"));


const PORT_BUTTON = styles.control + " inline-flex min-h-11 min-w-11 items-center justify-center px-3 text-sm font-bold";

const AUTH_TITLE: Record<LoginMode | InternationalAuthView, string> = {
  signIn: "登录 GrandUMI",
  register: "创建 GrandUMI 账号",
  email: "邮箱注册",
  verifyEmail: "设置海外账号",
  google: "Google 登录",
  googleFailed: "Google 登录",
};

export default function GuestHome({ updates }: { updates: HomeUpdates }) {
  const destination = useHomeLocation("home");
  const requestedView = destination.view === "deck" ? "builder" : destination.view;
  const view = requestedView === "catalog" || requestedView === "stats" || requestedView === "builder" ? requestedView : "home";
  const needsLogin = destination.view === "lobby" || destination.view === "tournaments";
  const [loginMode, setLoginMode] = useState<LoginMode | InternationalAuthView | null>(null);
  const [emailToken, setEmailToken] = useState("");
  const [authAvailability, setAuthAvailability] = useState({ email: false, google: false });
  const [changelogId, setChangelogId] = useState<string | null>(null);
  const showChangelog = changelogId !== null;
  const { mode, suppressSettingsTrigger } = useLayoutSettings();
  const modalOpen = loginMode !== null || showChangelog;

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
        if (status) setAuthAvailability({ email: status.email === true, google: status.google === true });
      }).catch(() => {
        // 国际注册服务不可用时，可继续使用原有账号入口。
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const handleAuthReturn = () => {
      const fragment = new URLSearchParams(location.hash.slice(1));
      const token = fragment.get("verify-email");
      const google = fragment.get("google");
      if (token && /^[A-Za-z0-9_-]{43}$/.test(token)) {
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

  const internationalActions = (authAvailability.email || authAvailability.google) && (
    <div className="mt-3 grid gap-2 border-t border-slate-800 pt-3">
      {authAvailability.email && (
        <button type="button" onClick={() => setLoginMode("email")} className={PORT_BUTTON}>邮箱注册</button>
      )}
      {authAvailability.google && (
        <a href="/backend/auth/google/start" className={PORT_BUTTON}>使用 Google 登录</a>
      )}
    </div>
  );

  return (
    <LayoutPreviewFrame mode={mode}>
      <div data-guest-home className={"flex h-full min-w-0 flex-col [padding-bottom:var(--layout-safe-bottom,0px)] [padding-left:var(--layout-safe-left,0px)] [padding-right:var(--layout-safe-right,0px)] [padding-top:max(var(--layout-safe-top,0px),var(--global-announcement-height,0px))] " + styles.workbench}>
        <SiteHeader active={view === "builder" ? "deck" : view} actions={navigation} guest>
          <button type="button" onClick={() => setLoginMode("signIn")} className={PORT_BUTTON}>登录</button>
          <button type="button" onClick={() => setLoginMode("register")} className={PORT_BUTTON + " " + styles.primary}>注册</button>
        </SiteHeader>

        <main data-paper-ui className={"min-h-0 min-w-0 flex-1 overflow-hidden " + (view === "home" || view === "builder" ? "" : styles.sitePanel)}>
          {view === "home" && (
            <HomeLanding
              updates={updates}
              playLabel="登录开始对战"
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
          open={loginMode !== null}
          onClose={() => { setLoginMode(null); setEmailToken(""); if (needsLogin) destination.open({ view: "home" }, true); }}
          title={loginMode ? AUTH_TITLE[loginMode] : undefined}
          maxWidthClass="max-w-md"
        >
          {(loginMode === "signIn" || loginMode === "register")
            ? <LoginPanel key={loginMode} mode={loginMode} onChangeMode={setLoginMode} internationalActions={internationalActions} />
            : loginMode && <InternationalAuthPanel key={loginMode} view={loginMode} emailToken={emailToken} onBack={() => { setEmailToken(""); setLoginMode("signIn"); }} />}
        </Modal>
        {showChangelog && <ChangelogModal open={showChangelog} entryId={changelogId ?? undefined} onClose={() => setChangelogId(null)} />}
      </div>
    </LayoutPreviewFrame>
  );
}
