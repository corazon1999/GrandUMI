"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useLanguage } from "@/i18n/LanguageProvider";
import { authText, authErrorText, type AuthMessageKey } from "@/i18n/authMessages";
import { HomeRequest } from "@/net/HomeProtocol";
import { useNetStore } from "@/store/netStore";
import { NetManager } from "@/net/NetManager";
import { eventBus } from "@/net/eventBus";
import { getWebSocketEndpoints } from "@/net/wsEndpoint";
import type { MsgLogin } from "@/types/net";
import { normalizeQq } from "@/lib/qqWhitelist.mjs";
import QqWhitelistImportPanel from "./QqWhitelistImportPanel";
import {
  clearSessionReplacedNotice,
  getSessionReplacedNotice,
} from "@/net/sessionReplacement";

export type LoginMode = "signIn" | "register";
type AuthStep = LoginMode | "setUpPassword" | "qq" | "bootstrap";

const STATE_LABEL = {
  disconnected: "未连接",
  connecting: "连接中...",
  handshaking: "握手中...",
  connected: "已连接",
  reconnecting: "正在重连...",
  recovering: "正在恢复...",
  failed: "连接失败",
};

const INPUT_CLASS = "h-12 w-full rounded-xl border border-slate-600 bg-slate-950 px-3.5 text-base text-white outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-400/25";

export default function LoginPanel({
  mode,
  onChangeMode,
  internationalActions,
}: {
  mode: LoginMode;
  onChangeMode: (mode: LoginMode) => void;
  internationalActions?: ReactNode;
}) {
  const [account, setAccount] = useState("");
  const [authStep, setAuthStep] = useState<AuthStep>(mode);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showRecovery, setShowRecovery] = useState(false);
  const [qq, setQq] = useState("");
  const [qqAuthToken, setQqAuthToken] = useState("");
  const [pending, setPending] = useState(false);
  const submittedAccount = useRef<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const qqInput = useRef<HTMLInputElement>(null);
  const connState = useNetStore((s) => s.connState);
  const { locale, t } = useLanguage();
  const label = (key: AuthMessageKey) => authText(key, locale);
  const errorCode = useNetStore((s) => s.authErrorCode);
  const error = useNetStore((s) => s.error);
  const canLogin = connState === "connected";
  const canRetry = ["failed", "disconnected", "reconnecting"].includes(connState);
  const confirmNewPassword = authStep === "register" || authStep === "setUpPassword";

  useEffect(() => {
    const focus = requestAnimationFrame(() => panel.current?.closest<HTMLElement>("[data-modal-dialog]")?.focus());
    if (mode === "signIn") {
      try {
        setAccount(localStorage.getItem("grandumi_account")?.trim() ?? "");
      } catch {
        // 禁用本地存储时可直接输入账号。
      }
    }
    const sessionReplacedNotice = getSessionReplacedNotice();
    useNetStore.getState().setError(sessionReplacedNotice);
    return () => cancelAnimationFrame(focus);
  }, [mode]);

  useEffect(() => {
    if (authStep === "qq") qqInput.current?.focus();
    if (authStep === "setUpPassword") passwordInput.current?.focus();
  }, [authStep]);

  useEffect(() => {
    const onMessage = (message: { proto: string }) => {
      if (message.proto !== "MsgLogin" || submittedAccount.current === null) return;
      const login = message as MsgLogin;
      const requestedAccount = submittedAccount.current;
      submittedAccount.current = null;
      setPending(false);
      if (login.result) return;

      if (login.needsQqWhitelistInitialization && login.canInitializeQqWhitelist) {
        setAccount(login.account || requestedAccount);
        setQqAuthToken(login.authToken ?? "");
        setAuthStep("bootstrap");
        setPassword("");
        setConfirmPassword("");
        HomeRequest.requestQqWhitelistStatus();
      } else if (login.needsQqBinding && login.authToken) {
        setAccount(login.account || requestedAccount);
        setQqAuthToken(login.authToken);
        setAuthStep("qq");
        setPassword("");
        setConfirmPassword("");
      } else if (login.authChallenge && login.needsPasswordSetup) {
        setAccount(login.account || requestedAccount);
        setAuthStep("setUpPassword");
        setPassword("");
        setConfirmPassword("");
        setShowPassword(false);
      }
    };
    const onClose = () => {
      submittedAccount.current = null;
      setPending(false);
    };
    eventBus.on("message", onMessage);
    eventBus.on("close", onClose);
    return () => {
      eventBus.off("message", onMessage);
      eventBus.off("close", onClose);
    };
  }, []);

  const handleLogin = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalizedAccount = account.trim();
    if (!canLogin || submittedAccount.current || !normalizedAccount || authStep === "bootstrap") return;
    clearSessionReplacedNotice();
    const store = useNetStore.getState();
    store.setError(null);
    if (confirmNewPassword && password !== confirmPassword) {
      store.setError("两次输入的密码不一致。", "passwordMismatch");
      return;
    }

    let sent: boolean;
    if (authStep === "qq") {
      let normalizedQq: string;
      try { normalizedQq = normalizeQq(qq); }
      catch (validationError) {
        store.setError(validationError instanceof Error ? validationError.message : "QQ 格式无效。");
        return;
      }
      sent = HomeRequest.login(normalizedAccount, undefined, false, normalizedQq, qqAuthToken);
    } else {
      sent = HomeRequest.login(normalizedAccount, password, false, undefined, undefined, authStep);
    }
    if (sent) {
      submittedAccount.current = normalizedAccount;
      setPending(true);
    }
  };

  const handleRetry = () => {
    if (!getSessionReplacedNotice()) useNetStore.getState().setError(null);
    if (connState === "reconnecting") NetManager.retryNow(getWebSocketEndpoints());
    else NetManager.connect(getWebSocketEndpoints());
  };

  const resetToSignIn = () => {
    setAuthStep("signIn");
    setPassword("");
    setConfirmPassword("");
    setShowPassword(false);
    setQq("");
    setQqAuthToken("");
    useNetStore.getState().setError(getSessionReplacedNotice());
    onChangeMode("signIn");
  };

  return (
    <div ref={panel} data-login-panel className="pb-1">
      {authStep === "bootstrap" ? (
        <div className="space-y-4">
          <p className="rounded-xl border border-amber-800/70 bg-amber-950/25 px-3 py-2 text-sm leading-6 text-amber-100">
            当前会话只能导入首份 QQ 白名单。导入完成后，你也必须绑定名单内 QQ 才能进入大厅或对局。
          </p>
          <QqWhitelistImportPanel bootstrap onImported={() => setAuthStep("qq")} />
          <button type="button" onClick={resetToSignIn} className="min-h-11 w-full text-sm text-orange-300">{label("back")}</button>
        </div>
      ) : (
        <form data-no-i18n onSubmit={handleLogin} className="space-y-4" aria-busy={pending}>
          {authStep === "qq" ? (
            <div className="space-y-3">
              <p className="break-words text-sm text-slate-300">{label("verifiedAccount")} <strong data-no-i18n className="text-white">{account}</strong></p>
              <label htmlFor="login-qq" className="block text-sm font-semibold text-slate-200">{label("bindQq")}</label>
              <input
                ref={qqInput}
                id="login-qq"
                className={INPUT_CLASS}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={qq}
                onChange={(event) => setQq(event.target.value.normalize("NFKC").replace(/[^0-9]/g, "").slice(0, 12))}
                maxLength={12}
                required
              />
              <p className="text-sm leading-6 text-slate-400">{label("qqInfo")}</p>
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                <label htmlFor="login-account" className="block text-sm font-semibold text-slate-200">
                  {label(authStep === "signIn" ? "accountOrEmail" : "account")}
                </label>
                <input
                  id="login-account"
                  name="username"
                  className={INPUT_CLASS}
                  value={account}
                  onChange={(event) => setAccount(event.target.value)}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={authStep === "signIn" ? 254 : 32}
                  readOnly={authStep === "setUpPassword"}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="login-password" className="block text-sm font-semibold text-slate-200">{label("password")}</label>
                <div className="relative">
                  <input
                    ref={passwordInput}
                    id="login-password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    className={`${INPUT_CLASS} pr-14`}
                    autoComplete={confirmNewPassword ? "new-password" : "current-password"}
                    minLength={confirmNewPassword ? 8 : undefined}
                    maxLength={128}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((visible) => !visible)}
                    aria-label={label(showPassword ? "hidePassword" : "showPassword")}
                    aria-pressed={showPassword}
                    className="absolute right-0.5 top-0.5 grid h-11 w-11 place-items-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white focus-visible:outline-2 focus-visible:outline-orange-400"
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5 fill-none stroke-current" strokeWidth="1.8">
                      <path d="M3 12c2-4.5 5-7 9-7s7 2.5 9 7c-2 4.5-5 7-9 7s-7-2.5-9-7Z" />
                      <circle cx="12" cy="12" r="2.5" />
                      {showPassword && <path d="m3 3 18 18" strokeLinecap="round" />}
                    </svg>
                  </button>
                </div>
              </div>
              {confirmNewPassword && (
                <div className="space-y-1.5">
                  <label htmlFor="login-password-confirm" className="block text-sm font-semibold text-slate-200">{label("confirmPassword")}</label>
                  <input
                    id="login-password-confirm"
                    name="password-confirmation"
                    type={showPassword ? "text" : "password"}
                    className={INPUT_CLASS}
                    autoComplete="new-password"
                    minLength={8}
                    maxLength={128}
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    required
                  />
                  <p className="text-xs leading-5 text-slate-400">{label("passwordLength")}</p>
                </div>
              )}
            </>
          )}
          {error && (
            <p role="alert" className="rounded-xl border border-red-800 bg-red-950/45 px-3 py-2 text-sm leading-5 text-red-200">
              {authErrorText(errorCode, locale, t(error))}
            </p>
          )}
          <button
            type="submit"
            disabled={!canLogin || pending}
            className="h-12 w-full rounded-xl bg-orange-400 font-bold text-slate-950 transition-colors hover:bg-orange-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-300 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-400"
          >
            {label(pending ? "verifying" : authStep)}
          </button>
        </form>
      )}
      {!canLogin && (
        <div className="mt-2 flex min-h-11 flex-wrap items-center justify-center gap-2 text-sm text-slate-300" aria-live="polite">
          <span>{STATE_LABEL[connState]}</span>
          {canRetry && (
            <button type="button" onClick={handleRetry} className="min-h-11 rounded-lg px-3 font-semibold text-orange-300 hover:bg-slate-800">
              {connState === "reconnecting" ? "立即换线重试" : "重新连接"}
            </button>
          )}
        </div>
      )}
      {authStep === "signIn" ? (
        <>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 border-t border-slate-800">
            <button type="button" disabled={pending} onClick={() => setShowRecovery((open) => !open)} aria-expanded={showRecovery} className="min-h-11 rounded-lg px-2 text-sm text-slate-300 hover:text-white">{label("forgot")}</button>
            <button type="button" disabled={pending} onClick={() => onChangeMode("register")} className="min-h-11 rounded-lg px-2 text-sm font-semibold text-orange-300 hover:bg-slate-800">{label("register")}</button>
          </div>
          {showRecovery && <p className="px-2 text-sm text-slate-400">{label("recovery")}</p>}
        </>
      ) : authStep !== "bootstrap" && (
        <button type="button" disabled={pending} onClick={resetToSignIn} className="mt-2 min-h-11 w-full rounded-lg text-sm font-semibold text-orange-300 hover:bg-slate-800">
          {label("back")}
        </button>
      )}
      {(authStep === "signIn" || authStep === "register") && !pending && internationalActions}
    </div>
  );
}
