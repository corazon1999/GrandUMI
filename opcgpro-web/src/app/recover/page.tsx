"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useLanguage } from "@/i18n/LanguageProvider";
import { authText, type AuthMessageKey } from "@/i18n/authMessages";

const fieldClass = "mt-1 min-h-12 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 text-base text-white focus:border-orange-400";
const linkClass = "inline-flex min-h-11 items-center font-semibold text-orange-300 hover:underline";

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
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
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
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 py-6 text-slate-100" data-no-i18n>
      <section className="space-y-4 rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-xl" aria-labelledby="recovery-title">
        <h1 id="recovery-title" className="text-2xl font-bold">{label(token ? "resetPassword" : "recoverTitle")}</h1>
        {error && <p role="alert" className="text-sm text-red-300">{label(error)}</p>}
        {result ? <p role="status">{label(result === "sent" ? "recoverySent" : "passwordRecovered")}</p> : (
          <form onSubmit={submit} className="space-y-4" aria-busy={busy}>
            {token ? <>
              <p className="text-sm text-slate-300">{label("passwordLength")}</p>
              <label className="block">{label("newPassword")}<input className={fieldClass} name="password" type="password" autoComplete="new-password" minLength={8} maxLength={128} required /></label>
              <label className="block">{label("confirmPassword")}<input className={fieldClass} name="confirmation" type="password" autoComplete="new-password" minLength={8} maxLength={128} required /></label>
            </> : <>
              <p className="text-sm leading-6 text-slate-300">{label("recoveryHelp")}</p>
              <label className="block">{label("recoveryContact")}<input className={fieldClass} name="contact" autoCapitalize="none" spellCheck={false} maxLength={254} required /></label>
            </>}
            <button disabled={busy} className="min-h-12 w-full rounded-xl bg-orange-400 px-4 font-bold text-slate-950 disabled:opacity-60">
              {label(busy ? "recoverBusy" : token ? "resetPassword" : "sendReset")}
            </button>
          </form>
        )}
        <div className="flex flex-wrap justify-between gap-3">
          <a href="/home#sign-in" className={linkClass}>{label("back")}</a>
          {(result === "sent" || error === "recoveryExpired") && <a href="/recover" className={linkClass}>{label("retryRecovery")}</a>}
        </div>
      </section>
    </main>
  );
}
