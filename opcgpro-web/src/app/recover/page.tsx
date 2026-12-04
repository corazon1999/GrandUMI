"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useLanguage } from "@/i18n/LanguageProvider";
import { authText, type AuthMessageKey } from "@/i18n/authMessages";
import { publicSiteActions, SiteHeader } from "@/components/home/SiteNavigation";
import styles from "@/components/home/Campaign.module.css";

const fieldClass =
  "mt-1.5 h-11 w-full rounded-lg border border-[var(--rule)] bg-[var(--wash)] px-3.5 text-base text-[var(--ink)] outline-none transition-colors placeholder:text-[var(--muted-ink)] focus:border-[var(--brand)] focus:bg-[var(--paper)] focus-visible:outline-2 focus-visible:outline-[var(--focus)]";
const linkClass = "inline-flex min-h-10 items-center text-sm font-semibold text-[var(--brand)] hover:underline";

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
          className="w-full max-w-md space-y-4 rounded-xl border border-[var(--rule)] border-t-4 border-t-[var(--brand)] bg-[var(--paper)] p-6 shadow-sm"
          aria-labelledby="recovery-title"
        >
          <h1 id="recovery-title" className="text-2xl font-black tracking-tight text-[var(--ink)]">
            {label(token ? "resetPassword" : "recoverTitle")}
          </h1>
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
                    <input className={fieldClass} name="password" type="password" autoComplete="new-password" minLength={8} maxLength={128} required />
                  </label>
                  <label className="block text-sm font-semibold text-[var(--ink)]">
                    {label("confirmPassword")}
                    <input className={fieldClass} name="confirmation" type="password" autoComplete="new-password" minLength={8} maxLength={128} required />
                  </label>
                </>
              ) : (
                <>
                  <p className="text-sm leading-6 text-[var(--muted-ink)]">{label("recoveryHelp")}</p>
                  <label className="block text-sm font-semibold text-[var(--ink)]">
                    {label("recoveryContact")}
                    <input className={fieldClass} name="contact" placeholder="注册邮箱或绑定的 QQ 号" autoCapitalize="none" spellCheck={false} maxLength={254} required />
                  </label>
                </>
              )}
              <button
                disabled={busy}
                className="min-h-11 w-full rounded-lg bg-[var(--brand-fill)] px-4 font-bold text-white [--fill-text:#fff] transition-colors hover:bg-[var(--cover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)] disabled:cursor-not-allowed disabled:opacity-55"
              >
                {label(busy ? "recoverBusy" : token ? "resetPassword" : "sendReset")}
              </button>
            </form>
          )}
          <div className="flex flex-wrap justify-between gap-3 border-t border-[var(--rule)] pt-3">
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
