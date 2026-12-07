"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useLanguage } from "@/i18n/LanguageProvider";
import { authText, type AuthMessageKey } from "@/i18n/authMessages";
import { publicSiteActions, SiteHeader } from "@/components/home/SiteNavigation";
import { TextField } from "@/components/ui/FormControls";
import styles from "@/components/home/Campaign.module.css";

const linkClass = "inline-flex min-h-11 items-center text-label-sm text-primary hover:underline";

export default function PasswordRecoveryPage() {
  const { locale } = useLanguage();
  const label = (key: AuthMessageKey) => authText(key, locale);
  const [token, setToken] = useState("");
  const [result, setResult] = useState<"sent" | "changed" | null>(null);
  const [error, setError] = useState<AuthMessageKey | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const readLink = () => {
      const fragment = new URLSearchParams(location.hash.slice(1));
      if (!fragment.has("reset-password")) return;
      const value = fragment.get("reset-password") ?? "";
      setToken(value);
      setResult(null);
      setError(/^[A-Za-z0-9_-]{43}$/.test(value) ? null : "recoveryExpired");
      history.replaceState(history.state, "", location.pathname);
    };
    readLink();
    window.addEventListener("hashchange", readLink);
    return () => window.removeEventListener("hashchange", readLink);
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const password = String(fields.get("password") ?? "");
    if (token && password !== fields.get("confirmation")) {
      setError("passwordMismatch");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/backend/auth/recovery/" + (token ? "complete" : "start"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify(token ? { token, password } : { contact: String(fields.get("contact") ?? "").trim() }),
      });
      if (response.status === 204) {
        setResult(token ? "changed" : "sent");
        setToken("");
      } else if (response.status === 400) {
        setError(token ? "recoveryExpired" : "recoverInvalid");
      } else {
        setError(response.status === 429 ? "recoverLimited" : "recoverUnavailable");
      }
    } catch {
      setError("recoverUnavailable");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.workbench + " @container flex h-dvh flex-col overflow-hidden"}>
      <SiteHeader actions={publicSiteActions} guest />
      <main
        data-paper-ui
        className={styles.sitePanel + " flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-4 py-8"}
        data-no-i18n
      >
        <section
          aria-label="找回密码表单"
          className="flex w-full max-w-[460px] flex-col gap-5 rounded-[12px] border border-outline bg-surface p-6 shadow-sm sm:p-8"
          aria-labelledby="recovery-title"
        >
          <header className="flex flex-col gap-1 border-b border-outline pb-5">
            <p className="font-mono text-mono-sm uppercase tracking-widest text-on-surface-muted">ACCOUNT · PASSWORD RESET</p>
            <h1 id="recovery-title" className="font-display text-headline-lg text-on-surface">
              {label(token ? "resetPassword" : "recoverTitle")}
            </h1>
          </header>
          {error && (
            <p role="alert" className={styles.authAlert + " rounded-lg px-3 py-2 text-sm leading-5"}>
              {label(error)}
            </p>
          )}
          {result ? (
            <p role="status" className="rounded-lg border border-[var(--rule)] bg-[var(--wash)] px-3.5 py-3 text-sm leading-6 text-[var(--ink)]">
              {label(result === "sent" ? "recoverySent" : "passwordRecovered")}
            </p>
          ) : (
            <form onSubmit={submit} className="space-y-4" aria-busy={busy}>
              {token ? (
                <>
                  <p className="text-sm text-[var(--muted-ink)]">{label("passwordLength")}</p>
                  <label className="block text-sm font-semibold text-[var(--ink)]">
                    {label("newPassword")}
                    <TextField className="mt-1.5 min-h-11" name="password" type="password" autoComplete="new-password" minLength={8} maxLength={128} required />
                  </label>
                  <label className="block text-sm font-semibold text-[var(--ink)]">
                    {label("confirmPassword")}
                    <TextField className="mt-1.5 min-h-11" name="confirmation" type="password" autoComplete="new-password" minLength={8} maxLength={128} required />
                  </label>
                </>
              ) : (
                <>
                  <p className="text-sm leading-6 text-[var(--muted-ink)]">{label("recoveryHelp")}</p>
                  <label className="block text-sm font-semibold text-[var(--ink)]">
                    {label("recoveryContact")}
                    <TextField className="mt-1.5 min-h-11" name="contact" placeholder="注册邮箱或绑定的 QQ 号" autoCapitalize="none" spellCheck={false} maxLength={254} required />
                  </label>
                </>
              )}
              <button
                disabled={busy}
                className="min-h-11 w-full rounded-[8px] bg-primary px-4 font-label text-label-md text-on-primary shadow-sm transition-colors duration-state-change hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-55"
              >
                {label(busy ? "recoverBusy" : token ? "resetPassword" : "sendReset")}
              </button>
            </form>
          )}
          <div className="flex flex-wrap justify-between gap-3 border-t border-outline pt-4">
            <a href="/home#sign-in" className={linkClass}>{label("back")}</a>
            {(result === "sent" || error === "recoveryExpired") && (
              <a href="/recover" className={linkClass}>{label("retryRecovery")}</a>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
