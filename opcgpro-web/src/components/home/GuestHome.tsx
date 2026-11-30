"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import Modal from "@/components/ui/Modal";
import CardCatalogPanel from "./CardCatalogPanel";
import ChangelogModal from "./ChangelogModal";
import LayoutPreviewFrame from "./LayoutPreviewFrame";
import { useLayoutSettings } from "./LayoutSettingsProvider";
import LeaderLeaderboardPanel from "./LeaderLeaderboardPanel";
import LoginPanel, { type LoginMode } from "./LoginPanel";
import InternationalAuthPanel, { type InternationalAuthView } from "./InternationalAuthPanel";

const TEXT_BUTTON = "inline-flex min-h-11 items-center justify-center rounded-xl px-3 text-sm font-semibold text-slate-200 hover:bg-slate-800 hover:text-white focus-visible:outline-2 focus-visible:outline-orange-300";
const PRIMARY_BUTTON = "inline-flex min-h-11 items-center justify-center rounded-xl bg-orange-400 px-4 text-sm font-bold text-slate-950 transition-colors hover:bg-orange-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-300";
const NAV_BUTTON = `${TEXT_BUTTON} px-1 @[640px]:px-3 aria-[current=page]:bg-slate-800 aria-[current=page]:text-orange-200`;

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
  const [loginMode, setLoginMode] = useState<LoginMode | InternationalAuthView | null>(null);
  const [emailToken, setEmailToken] = useState("");
  const [authAvailability, setAuthAvailability] = useState({ email: false, google: false });
  const [showChangelog, setShowChangelog] = useState(false);
  const { mode, suppressSettingsTrigger } = useLayoutSettings();
  const modalOpen = loginMode !== null || showChangelog;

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
        <header className="shrink-0 border-b border-slate-800 bg-slate-950">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center px-3 @[760px]:min-h-16 @[760px]:flex-nowrap @[760px]:gap-5 @[760px]:pl-6 @[760px]:pr-[3.875rem]">
            <button
              type="button"
              onClick={() => setView("home")}
              aria-label="返回首页"
              className="flex min-h-11 shrink-0 items-center gap-2 rounded-lg font-black tracking-tight text-white focus-visible:outline-2 focus-visible:outline-orange-300"
            >
              <span aria-hidden="true" className="grid h-8 w-8 place-items-center rounded-[9px] bg-orange-400 text-sm text-slate-950">G</span>
              GrandUMI
            </button>
            <nav aria-label="访客导航" className="order-last grid w-full grid-cols-3 gap-1 pb-2 @[760px]:order-none @[760px]:flex @[760px]:w-auto @[760px]:items-center @[760px]:pb-0">
              <button type="button" onClick={() => setView("catalog")} aria-current={view === "catalog" ? "page" : undefined} className={NAV_BUTTON}>卡牌图鉴</button>
              <Link href="/deck-editor" className={NAV_BUTTON}>构建卡组</Link>
              <button type="button" onClick={() => setView("stats")} aria-current={view === "stats" ? "page" : undefined} className={NAV_BUTTON}>数据统计</button>
              <button type="button" onClick={() => setShowChangelog(true)} className={`${TEXT_BUTTON} hidden @[760px]:inline-flex`}>更新日志</button>
            </nav>
            <div className="ml-auto mr-[3.125rem] flex min-h-16 shrink-0 items-center gap-1 @[760px]:mr-0 @[760px]:gap-2">
              <button type="button" onClick={() => setLoginMode("signIn")} className={TEXT_BUTTON}>登录</button>
              <button type="button" onClick={() => setLoginMode("register")} className={PRIMARY_BUTTON}>注册</button>
            </div>
          </div>
        </header>

        {view !== "home" ? (
          <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            {view === "catalog" ? <CardCatalogPanel /> : <LeaderLeaderboardPanel publicStats />}
          </main>
        ) : (
          <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div className="mx-auto max-w-7xl px-4 py-5 @[640px]:px-6 @[640px]:py-8">
              <section className="relative isolate grid overflow-hidden rounded-3xl border border-slate-700 bg-[radial-gradient(ellipse_at_100%_58%,#66402c_0%,#233041_46%,#101827_83%)] @[780px]:grid-cols-[minmax(0,1fr)_minmax(240px,0.7fr)]">
                <div className="relative z-10 flex min-w-0 flex-col items-start px-5 py-8 @[640px]:px-10 @[640px]:py-14">
                  <h1 className="text-3xl font-black tracking-tight text-white @[640px]:text-5xl">在线卡牌对战</h1>
                  <p className="mt-4 max-w-md text-sm leading-6 text-slate-200 @[640px]:text-base">游客可浏览卡牌图鉴、构建卡组和查看数据统计。登录后可匹配对手或与好友开房。</p>
                  <div className="mt-6 flex flex-wrap gap-2">
                    <button type="button" onClick={() => setLoginMode("signIn")} className={PRIMARY_BUTTON}>登录开始对战</button>
                    <button type="button" onClick={() => setView("catalog")} className={`${TEXT_BUTTON} border border-slate-500 bg-slate-950/30`}>浏览卡牌图鉴</button>
                  </div>
                </div>
                <div aria-hidden="true" className="pointer-events-none relative hidden min-h-72 place-items-center @[780px]:grid">
                  <div className="absolute h-56 w-56 -translate-x-10 -rotate-[20deg] rounded-[32px] border border-orange-100/20" />
                  <div className="absolute h-56 w-56 translate-x-10 rotate-[20deg] rounded-[32px] border border-orange-100/20" />
                  <div className="relative grid h-44 w-32 rotate-[12deg] place-items-center rounded-xl border border-orange-300/45 bg-[radial-gradient(ellipse_at_top,#58413d,#1a2539_65%)] shadow-[0_20px_70px_#0b101b]">
                    <div className="absolute inset-2 rounded-lg border border-orange-200/25" />
                    <Image src="/icon.svg" alt="" width={72} height={72} className="relative opacity-90" />
                  </div>
                </div>
              </section>
              <footer className="mt-4">
                <button type="button" onClick={() => setShowChangelog(true)} className={`${TEXT_BUTTON} @[760px]:hidden`}>更新日志</button>
                <aside aria-label="项目免责声明" className="px-1 py-2 text-xs leading-5 text-slate-400 @[640px]:py-4">
                  本项目为独立学术研究项目，与任何卡牌游戏的发行商、版权方或商标权利人均无隶属、授权或合作关系。相关商标、卡牌名称及美术素材归各自权利人所有。本平台不提供付费服务。
                </aside>
              </footer>
            </div>
          </main>
        )}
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
