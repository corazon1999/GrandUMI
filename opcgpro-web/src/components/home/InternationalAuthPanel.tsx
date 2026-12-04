"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLanguage } from "@/i18n/LanguageProvider";
import { authText, authErrorText, type AuthMessageKey } from "@/i18n/authMessages";
import { eventBus } from "@/net/eventBus";
import { HomeRequest } from "@/net/HomeProtocol";
import { NetManager } from "@/net/NetManager";
import { getWebSocketEndpoints } from "@/net/wsEndpoint";
import { useNetStore } from "@/store/netStore";
import type { MsgLogin } from "@/types/net";
import styles from "./Campaign.module.css";

export type InternationalAuthView = "email" | "verifyEmail" | "google" | "googleFailed";
type InternationalSession = { account: string; authToken: string };

const INPUT_CLASS =
  "h-11 w-full rounded-lg border border-[var(--rule)] bg-[var(--wash)] px-3.5 text-base text-[var(--ink)] outline-none transition-colors placeholder:text-[var(--muted-ink)] focus:border-[var(--brand)] focus:bg-[var(--paper)] focus-visible:outline-2 focus-visible:outline-[var(--focus)]";
const SUBMIT_CLASS =
  "min-h-11 w-full rounded-lg bg-[var(--brand-fill)] px-4 font-bold text-white [--fill-text:#fff] transition-colors hover:bg-[var(--cover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)] disabled:cursor-not-allowed disabled:opacity-55";

async function postAuth(path: string, body: Record<string, string>): Promise<InternationalSession | null> {
  const result = await fetch(`/backend/auth/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  if (result.status === 429) throw new Error("操作过于频繁，请稍后重试。");
  if (!result.ok) {
    const payload = await result.json().catch(() => null);
    throw new Error(typeof payload?.message === "string" ? payload.message : "账号服务暂时不可用，请稍后再试。");
  }
  return result.status === 204 ? null : await result.json() as InternationalSession;
}

export default function InternationalAuthPanel({
  view,
  emailToken,
  onBack,
  showBackButton = true,
}: {
  view: InternationalAuthView;
  emailToken: string;
  onBack: () => void;
  showBackButton?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [emailSent, setEmailSent] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const { locale, t } = useLanguage();
  const label = (key: AuthMessageKey) => authText(key, locale);
  const [error, setError] = useState("");
  const [errorCode, setErrorCode] = useState<string>();
  const [session, setSession] = useState<InternationalSession | null>(null);
  const googleExchange = useRef<Promise<InternationalSession | null> | null>(null);
  const loginSent = useRef(false);
  const connState = useNetStore((state) => state.connState);

  useEffect(() => {
    if (view !== "google") return;
    let active = true;
    googleExchange.current ??= postAuth("google/complete", {});
    void googleExchange.current.then((result) => {
      if (active && result) setSession(result);
    }).catch(() => {
      if (active) setError("Google 登录已失效，请重试。");
    });
    return () => { active = false; };
  }, [view]);

  useEffect(() => {
    if (!session || connState !== "connected" || loginSent.current) return;
    loginSent.current = HomeRequest.login(session.account, undefined, false, session.authToken);
  }, [session, connState]);

  useEffect(() => {
    const onMessage = (message: { proto: string }) => {
      if (!loginSent.current || message.proto !== "MsgLogin") return;
      const login = message as MsgLogin;
      if (!login.result) {
        setSession(null);
        setErrorCode(login.errorCode);
        setError(login.logStr ?? "账号登录失败，请重试。");
      }
    };
    const onClose = () => { loginSent.current = false; };
    eventBus.on("message", onMessage);
    eventBus.on("close", onClose);
    return () => {
      eventBus.off("message", onMessage);
      eventBus.off("close", onClose);
    };
  }, []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setErrorCode(undefined);
    const fields = new FormData(event.currentTarget);
    const password = String(fields.get("password") ?? "");
    if (view === "verifyEmail" && password !== fields.get("confirmation")) {
      setErrorCode("passwordMismatch");
      setError("两次输入的密码不一致。");
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (view === "email") {
        await postAuth("email/start", { email: String(fields.get("email") ?? "") });
        setEmailSent(true);
      } else {
        const result = await postAuth("email/complete", {
          token: emailToken,
          account: String(fields.get("account") ?? ""),
          password,
        });
        if (result) setSession(result);
      }
    } catch (failure) {
      setError(failure instanceof Error && !(failure instanceof TypeError)
        ? failure.message : "账号服务暂时不可用，请稍后再试。");
    } finally {
      setBusy(false);
    }
  };

  const retryConnection = () => {
    if (connState === "reconnecting") NetManager.retryNow(getWebSocketEndpoints());
    else NetManager.connect(getWebSocketEndpoints());
  };

  return (
    <div data-international-auth className="space-y-4">
      {view === "googleFailed" && (
        <p role="alert" className={styles.authAlert + " rounded-lg px-3 py-2 text-sm leading-6"}>
          Google 登录失败。已有 Google 账号可重试，新玩家请使用邮箱注册。
        </p>
      )}
      {error && (
        <p role="alert" className={styles.authAlert + " rounded-lg px-3 py-2 text-sm leading-6"} data-no-i18n>
          {authErrorText(errorCode, locale, t(error))}
        </p>
      )}
      {session || (view === "google" && !error) ? (
        <div className="space-y-3" aria-live="polite">
          <p className="text-sm leading-6 text-[var(--ink)]">正在登录 GrandUMI…</p>
          {session && ["disconnected", "failed", "reconnecting"].includes(connState) && (
            <button type="button" className={SUBMIT_CLASS} onClick={retryConnection}>重新连接</button>
          )}
        </div>
      ) : emailSent ? (
        <p role="status" className="rounded-lg border border-[var(--rule)] bg-[var(--wash)] px-3.5 py-3 text-sm leading-6 text-[var(--ink)]">
          如果该邮箱可用于注册，你将收到一封验证邮件。请在 30 分钟内打开链接继续。
        </p>
      ) : (view === "email" || view === "verifyEmail") && (
        <form onSubmit={submit} className="space-y-4" aria-busy={busy}>
          {view === "email" ? (
            <div className="space-y-1.5">
              <label htmlFor="international-email" className="block text-sm font-semibold text-[var(--ink)]">邮箱地址</label>
              <input
                id="international-email"
                name="email"
                type="email"
                placeholder="name@example.com"
                className={INPUT_CLASS}
                required
                autoComplete="email"
                maxLength={254}
              />
              <p className="text-xs leading-5 text-[var(--muted-ink)]">我们将向该邮箱发送验证链接，用于创建玩家账号。</p>
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                <label htmlFor="international-account" className="block text-sm font-semibold text-[var(--ink)]" data-no-i18n>{label("account")}</label>
                <input
                  id="international-account"
                  name="account"
                  placeholder="设置游戏内玩家账号名"
                  className={INPUT_CLASS}
                  required
                  autoComplete="username"
                  autoCapitalize="none"
                  maxLength={32}
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="international-password" className="block text-sm font-semibold text-[var(--ink)]" data-no-i18n>{label("password")}</label>
                <div className="relative">
                  <input
                    id="international-password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    placeholder="请设置 8–128 位密码"
                    className={`${INPUT_CLASS} pr-12`}
                    required
                    autoComplete="new-password"
                    minLength={8}
                    maxLength={128}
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
              <div className="space-y-1.5">
                <label htmlFor="international-confirmation" className="block text-sm font-semibold text-[var(--ink)]" data-no-i18n>{label("confirmPassword")}</label>
                <input
                  id="international-confirmation"
                  name="confirmation"
                  type={showPassword ? "text" : "password"}
                  placeholder="请再次输入密码"
                  className={INPUT_CLASS}
                  required
                  autoComplete="new-password"
                  minLength={8}
                  maxLength={128}
                />
                <p className="text-xs leading-5 text-[var(--muted-ink)]">{label("passwordLength")}</p>
              </div>
            </>
          )}
          <button type="submit" className={SUBMIT_CLASS} disabled={busy}>
            {busy ? "处理中…" : view === "email" ? "发送验证邮件" : label("register")}
          </button>
        </form>
      )}
      {!session && showBackButton && (
        <button type="button" disabled={busy} onClick={onBack} className="min-h-10 w-full rounded-lg text-sm font-semibold text-[var(--brand)] hover:bg-[var(--wash)]">
          返回登录
        </button>
      )}
    </div>
  );
}
