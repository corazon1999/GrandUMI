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
import styles from "./Campaign.module.css";
import {
  clearSessionReplacedNotice,
  getSessionReplacedNotice,
} from "@/net/sessionReplacement";

type AuthStep = "signIn" | "setUpPassword";
type SubmittedLogin = { id: string; password: string };

async function offerToSavePassword(login: SubmittedLogin) {
  if (!("PasswordCredential" in window) || !navigator.credentials?.store) return;
  try {
    const options: CredentialCreationOptions & { password: SubmittedLogin } = { password: login };
    const credential = await navigator.credentials.create(options);
    if (credential) await navigator.credentials.store(credential);
  } catch {
    // 浏览器或玩家可禁用密码保存，登录已经成功。
  }
}

const STATE_LABEL = {
  disconnected: "未连接服务器",
  connecting: "正在连接服务器…",
  handshaking: "正在握手…",
  connected: "已连接",
  reconnecting: "正在重连服务器…",
  recovering: "正在恢复会话…",
  failed: "服务器连接失败",
};

const INPUT_CLASS =
  "h-11 w-full rounded-lg border border-[var(--rule)] bg-[var(--wash)] px-3.5 text-base text-[var(--ink)] outline-none transition-colors placeholder:text-[var(--muted-ink)] focus:border-[var(--brand)] focus:bg-[var(--paper)] focus-visible:outline-2 focus-visible:outline-[var(--focus)]";

export default function LoginPanel({
  onRegister,
  googleLogin,
}: {
  onRegister?: () => void;
  googleLogin?: ReactNode;
}) {
  const [account, setAccount] = useState("");
  const [authStep, setAuthStep] = useState<AuthStep>("signIn");
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const submittedLogin = useRef<SubmittedLogin | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const accountInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const connState = useNetStore((s) => s.connState);
  const { locale, t } = useLanguage();
  const label = (key: AuthMessageKey) => authText(key, locale);
  const errorCode = useNetStore((s) => s.authErrorCode);
  const error = useNetStore((s) => s.error);
  const canLogin = connState === "connected";
  const canRetry = ["failed", "disconnected", "reconnecting"].includes(connState);
  const confirmNewPassword = authStep === "setUpPassword";

  useEffect(() => {
    const focus = requestAnimationFrame(() => panel.current?.closest<HTMLElement>("[data-modal-dialog]")?.focus());
    try {
      if (accountInput.current && !accountInput.current.value) {
        accountInput.current.value = localStorage.getItem("grandumi_account")?.trim() ?? "";
      }
    } catch {
      // 禁用本地存储时可直接输入账号。
    }
    const sessionReplacedNotice = getSessionReplacedNotice();
    useNetStore.getState().setError(sessionReplacedNotice);
    return () => cancelAnimationFrame(focus);
  }, []);

  useEffect(() => {
    if (authStep === "setUpPassword") passwordInput.current?.focus();
  }, [authStep]);

  useEffect(() => {
    const onMessage = (message: { proto: string }) => {
      if (message.proto !== "MsgLogin" || submittedLogin.current === null) return;
      const login = message as MsgLogin;
      const submitted = submittedLogin.current;
      submittedLogin.current = null;
      setPending(false);
      if (login.result) {
        void offerToSavePassword(submitted);
        return;
      }

      if (login.authChallenge && login.needsPasswordSetup) {
        setAccount(login.account || submitted.id);
        setAuthStep("setUpPassword");
        setShowPassword(false);
      }
    };
    const onClose = () => {
      submittedLogin.current = null;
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
    // 密码管理器可能直接填入表单而不触发输入事件，提交时读取浏览器中的实际值。
    const fields = new FormData(event.currentTarget);
    const normalizedAccount = String(fields.get("username") ?? "").trim();
    const password = String(fields.get("password") ?? "");
    if (!canLogin || submittedLogin.current || !normalizedAccount) return;
    clearSessionReplacedNotice();
    const store = useNetStore.getState();
    store.setError(null);
    if (confirmNewPassword && password !== fields.get("password-confirmation")) {
      store.setError("两次输入的密码不一致。", "passwordMismatch");
      return;
    }

    const sent = HomeRequest.login(normalizedAccount, password, false, undefined, authStep);
    if (sent) {
      submittedLogin.current = { id: normalizedAccount, password };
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
    setShowPassword(false);
    useNetStore.getState().setError(getSessionReplacedNotice());
  };

  return (
    <div ref={panel} data-login-panel className="pb-1">
      <form key={authStep} id="grandumi-login" method="post" data-no-i18n onSubmit={handleLogin} className="space-y-4" aria-busy={pending}>
        <div className="space-y-1.5">
          <label htmlFor="login-account" className="block text-sm font-semibold text-[var(--ink)]">
            {label(authStep === "signIn" ? "email" : "account")}
          </label>
          <input
            id="login-account"
            name="username"
            className={INPUT_CLASS}
            ref={accountInput}
            defaultValue={account}
            placeholder={authStep === "signIn" ? "请输入玩家账号或绑定邮箱" : undefined}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={authStep === "signIn" ? 254 : 32}
            readOnly={authStep === "setUpPassword"}
            required
          />
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="login-password" className="block text-sm font-semibold text-[var(--ink)]">{label("password")}</label>
            {authStep === "signIn" && (
              <a href="/recover" className="text-xs font-semibold text-[var(--brand)] hover:underline">
                {label("forgot")}
              </a>
            )}
          </div>
          <div className="relative">
            <input
              ref={passwordInput}
              id="login-password"
              name="password"
              type={showPassword ? "text" : "password"}
              placeholder={confirmNewPassword ? "请设置 8–128 位密码" : "请输入密码"}
              className={`${INPUT_CLASS} pr-12`}
              autoComplete={confirmNewPassword ? "new-password" : "current-password"}
              minLength={confirmNewPassword ? 8 : undefined}
              maxLength={128}
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((visible) => !visible)}
              aria-label={label(showPassword ? "hidePassword" : "showPassword")}
              aria-pressed={showPassword}
              className="absolute right-0.5 top-0.5 grid h-10 w-10 place-items-center rounded-md text-[var(--muted-ink)] transition-colors hover:bg-[var(--rule)]/40 hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-[var(--focus)]"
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
            <label htmlFor="login-password-confirm" className="block text-sm font-semibold text-[var(--ink)]">{label("confirmPassword")}</label>
            <input
              id="login-password-confirm"
              name="password-confirmation"
              type={showPassword ? "text" : "password"}
              placeholder="请再次输入新密码"
              className={INPUT_CLASS}
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              required
            />
            <p className="text-xs leading-5 text-[var(--muted-ink)]">{label("passwordLength")}</p>
          </div>
        )}
        {error && (
          <p role="alert" className={styles.authAlert + " rounded-lg px-3 py-2 text-sm leading-5"}>
            {authErrorText(errorCode, locale, t(error))}
          </p>
        )}
        {!canLogin && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--rule)] bg-[var(--wash)] px-3 py-2 text-xs text-[var(--muted-ink)]" aria-live="polite">
            <span>{STATE_LABEL[connState]}</span>
            {canRetry && (
              <button type="button" onClick={handleRetry} className="font-bold text-[var(--brand)] hover:underline">
                {connState === "reconnecting" ? "立即换线重试" : "重新连接"}
              </button>
            )}
          </div>
        )}
        <button
          type="submit"
          disabled={!canLogin || pending}
          className="h-11 w-full rounded-lg bg-[var(--brand-fill)] font-bold text-white [--fill-text:#fff] transition-colors hover:bg-[var(--cover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)] disabled:cursor-not-allowed disabled:opacity-55"
        >
          {!canLogin ? STATE_LABEL[connState] : label(pending ? "verifying" : authStep)}
        </button>
      </form>
      {authStep === "signIn" ? (
        onRegister && (
          <p className="mt-3 text-center text-xs text-[var(--muted-ink)]">
            还没有账号？
            <button type="button" disabled={pending} onClick={onRegister} className="ml-1 font-bold text-[var(--brand)] hover:underline">
              {t("邮箱注册")}
            </button>
          </p>
        )
      ) : (
        <button type="button" disabled={pending} onClick={resetToSignIn} className="mt-3 min-h-10 w-full rounded-lg text-sm font-semibold text-[var(--brand)] hover:bg-[var(--wash)]">
          {label("back")}
        </button>
      )}
      {authStep === "signIn" && !pending && googleLogin}
    </div>
  );
}
