"use client";

import { useEffect, useState } from "react";
import Modal from "@/components/ui/Modal";
import CardCatalogPanel from "./CardCatalogPanel";
import ChangelogModal from "./ChangelogModal";
import HomeLanding from "./HomeLanding";
import { SiteHeader, SiteNavigation, type PrimaryActions } from "./SiteNavigation";
import LayoutPreviewFrame from "./LayoutPreviewFrame";
import { useLayoutSettings } from "./LayoutSettingsProvider";
import LeaderLeaderboardPanel from "./LeaderLeaderboardPanel";
import LoginPanel, { type LoginMode } from "./LoginPanel";
import InternationalAuthPanel, { type InternationalAuthView } from "./InternationalAuthPanel";

const BUTTON_STYLE = "min-h-11 min-w-11 items-center justify-center rounded-xl text-sm font-semibold text-slate-200 hover:bg-slate-800 hover:text-white focus-visible:outline-2 focus-visible:outline-orange-300";
const TEXT_BUTTON = `${BUTTON_STYLE} inline-flex px-3`;
const PRIMARY_BUTTON = "inline-flex min-h-11 items-center justify-center rounded-xl bg-orange-400 px-4 text-sm font-bold text-slate-950 transition-colors hover:bg-orange-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-300";

const AUTH_TITLE: Record<LoginMode | InternationalAuthView, string> = {
  signIn: "登录 GrandUMI",
  register: "创建 GrandUMI 账号",
  email: "邮箱注册",
  verifyEmail: "设置海外账号",
  google: "Google 登录",
  googleFailed: "Google 登录",
};

export default function GuestHome() {
  const [view, setView] = useState<"home" | "catalog" | "stats">("home");
  const [catalogQuery, setCatalogQuery] = useState("");
  const [loginMode, setLoginMode] = useState<LoginMode | InternationalAuthView | null>(null);
  const [emailToken, setEmailToken] = useState("");
  const [authAvailability, setAuthAvailability] = useState({ email: false, google: false });
  const [showChangelog, setShowChangelog] = useState(false);
  const { mode, suppressSettingsTrigger } = useLayoutSettings();
  const modalOpen = loginMode !== null || showChangelog;

  const openCatalog = (query = "") => {
    setCatalogQuery(query);
    setView("catalog");
  };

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
    home: () => setView("home"),
    catalog: () => openCatalog(),
    deck: "/deck-editor",
    stats: () => setView("stats"),
    lobby: () => setLoginMode("signIn"),
  };

  const internationalActions = (authAvailability.email || authAvailability.google) && (
    <div className="mt-3 grid gap-2 border-t border-slate-800 pt-3">
      {authAvailability.email && (
        <button type="button" onClick={() => setLoginMode("email")} className={`${TEXT_BUTTON} border border-slate-600`}>邮箱注册</button>
      )}
      {authAvailability.google && (
        <a href="/backend/auth/google/start" className={`${TEXT_BUTTON} border border-slate-600`}>使用 Google 登录</a>
      )}
    </div>
  );

  return (
    <LayoutPreviewFrame mode={mode}>
      <div data-guest-home className="flex h-full min-w-0 flex-col bg-slate-950 text-slate-100 [padding-bottom:var(--layout-safe-bottom,0px)] [padding-left:var(--layout-safe-left,0px)] [padding-right:var(--layout-safe-right,0px)] [padding-top:var(--layout-safe-top,0px)]">
        <SiteHeader active={view} actions={navigation} guest>
          <button type="button" onClick={() => setLoginMode("signIn")} className={TEXT_BUTTON}>登录</button>
          <button type="button" onClick={() => setLoginMode("register")} className={PRIMARY_BUTTON}>注册</button>
        </SiteHeader>

        <main className="min-h-0 min-w-0 flex-1 overflow-hidden">
          {view === "home" && (
            <HomeLanding
              playLabel="登录开始对战"
              onPlay={() => setLoginMode("signIn")}
              onOpenCatalog={openCatalog}
              onOpenStats={() => setView("stats")}
              onOpenChangelog={() => setShowChangelog(true)}
            />
          )}
          {view === "catalog" && <CardCatalogPanel key={catalogQuery} initialQuery={catalogQuery} />}
          {view === "stats" && <LeaderLeaderboardPanel publicStats />}
        </main>
        <SiteNavigation active={view} actions={navigation} placement="bottom" guest />
        <Modal
          open={loginMode !== null}
          onClose={() => { setLoginMode(null); setEmailToken(""); }}
          title={loginMode ? AUTH_TITLE[loginMode] : undefined}
          maxWidthClass="max-w-md"
        >
          {(loginMode === "signIn" || loginMode === "register")
            ? <LoginPanel key={loginMode} mode={loginMode} onChangeMode={setLoginMode} internationalActions={internationalActions} />
            : loginMode && <InternationalAuthPanel key={loginMode} view={loginMode} emailToken={emailToken} onBack={() => { setEmailToken(""); setLoginMode("signIn"); }} />}
        </Modal>
        <ChangelogModal open={showChangelog} onClose={() => setShowChangelog(false)} />
      </div>
    </LayoutPreviewFrame>
  );
}
