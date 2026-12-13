"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useNetStore } from "@/store/netStore";
import { requestAccountDeletion, type MsgAccountDeletion, type DeletionAction } from "@/net/AccountDeletionClient";

const button = "min-h-11 rounded-md border border-outline bg-surface px-3 text-sm font-bold text-on-surface hover:border-primary disabled:opacity-50";
const input = "mt-1 block min-h-11 w-full rounded-md border border-outline bg-surface px-3 font-normal text-on-surface focus:border-primary";

export default function AccountDeletionSettings() {
  const account = useNetStore((s) => s.loggedIn && s.connState === "connected" ? s.account : "");
  return account ? <DeletionPanel key={account} account={account} /> : null;
}

function DeletionPanel({ account }: { account: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState<MsgAccountDeletion | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const password = useRef<HTMLInputElement>(null);
  const waiting = useRef<AbortController | null>(null);
  const rehearsal = status?.mode === "rehearsal";
  const pending = status?.state === "pending";
  const phrase = rehearsal ? "确认演练" : "确认注销";

  const send = useCallback((fields: DeletionAction) => {
    if (waiting.current) return;
    waiting.current = new AbortController();
    setBusy(true);
    setError("");
    setConfirmation("");
    setAccepted(false);
    if (password.current) password.current.value = "";
    requestAccountDeletion(account, fields, waiting.current.signal, (reply, errorMessage) => {
      waiting.current = null;
      setBusy(false);
      setStatus(reply);
      setError(errorMessage);
    });
  }, [account]);

  useEffect(() => () => waiting.current?.abort(), []);
  useEffect(() => {
    if (!open || !rehearsal || !pending || !status?.dueAt || !status.serverNow) return;
    const timer = window.setTimeout(() => send({ action: "status" }), Math.max(0, status.dueAt - status.serverNow) + 300);
    return () => window.clearTimeout(timer);
  }, [open, rehearsal, pending, status, send]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!status || !password.current?.value || (!pending && (!accepted || confirmation !== phrase))) return;
    send({
      action: pending ? "cancel" : "apply",
      mode: status.mode,
      revision: status.revision,
      currentPassword: password.current.value,
      ...(!pending && { confirmation, accepted }),
    });
  }

  return (
    <section className="col-span-full border-t border-outline pt-4 text-sm leading-6 text-on-surface" aria-labelledby="deletion-title">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="font-bold" id="deletion-title">账号注销</h3>
          <p className="mt-1 text-xs leading-5 text-on-surface-muted">查看开放范围、申请进度或撤销申请。</p>
        </div>
        <button type="button" className={button + " shrink-0"} disabled={busy} aria-expanded={open}
          onClick={() => {
            setOpen(!open);
            setStatus(null);
            if (!open) send({ action: "status" });
          }}>
          {open ? "收起" : "查看详情"}
        </button>
      </div>
      {open && (
        <div className="mt-3 space-y-3 rounded-md border border-outline bg-surface p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 break-all font-bold" data-no-i18n>{account}</span>
            <button type="button" disabled={busy} className={button + " shrink-0"} onClick={() => send({ action: "status" })}>
              刷新状态
            </button>
          </div>
          {busy && <p role="status">正在向服务器核对…</p>}
          {error && <p role="alert" className="text-error">{error}</p>}
          {status && (
            <>
              {rehearsal ? (
                <p className="rounded-md bg-primary-tint p-2 font-bold text-primary">
                  固定测试账号演练 · 30 秒后模拟完成。仅在内存中记录进度，重启后清空。账号、战绩和共享数据均不变。
                </p>
              ) : (
                <div className="space-y-2">
                  <p className="font-bold text-error">仅注销本独立环境账号。执行后无法恢复。</p>
                  <p>将删除登录凭证、绑定、个人资料、卡组、好友关系、个人云回放、排位资产与称号。所有登录会话将失效。</p>
                  <p>历史比赛结果、赛事席位和对手视角的云回放将匿名保留。安全审计、备份、他人另存的内容及本机文件不在删除范围内。</p>
                  <p>提交后有 24 小时冷静期。期满后在下次安全启动时执行，未结束的赛事或对局恢复会推迟执行。执行前可在这里撤销，更改密码也会使申请失效。</p>
                </div>
              )}
              <div role="status" className="font-bold">
                {status.state === "completed" && "注销演练已完成，未删除任何数据。"}
                {status.state === "cancelled" && "申请已撤销。"}
                {status.state === "invalidated" && "认证信息已变更，原申请已失效。"}
                {pending && status.dueAt && (
                  <p>{rehearsal ? "演练预计完成" : "冷静期结束"}时间为 <time dateTime={new Date(status.dueAt).toISOString()}>
                    {new Date(status.dueAt).toLocaleString("zh-CN", { hour12: false })}
                  </time>（本地时间）。</p>
                )}
                {(pending || status.state === "completed") && (
                  <p className="mt-1 break-all font-mono text-xs font-normal text-on-surface-muted">申请编号 {status.revision}</p>
                )}
              </div>
              <form className="space-y-3" onSubmit={submit}>
                {!pending && (
                  <>
                    <label className="flex min-h-11 items-center gap-2">
                      <input type="checkbox" checked={accepted} disabled={busy} className="h-5 w-5 shrink-0 accent-primary"
                        onChange={(e) => setAccepted(e.target.checked)} />
                      {rehearsal ? "我已了解本次仅为演练" : "我已了解删除范围和不可恢复的后果"}
                    </label>
                    <label className="block">输入“<strong data-no-i18n>{phrase}</strong>”继续
                      <input className={input} required autoComplete="off" value={confirmation} disabled={busy}
                        onChange={(e) => setConfirmation(e.target.value)} />
                    </label>
                  </>
                )}
                <label className="block">重新输入当前登录密码
                  <input type="password" className={input} autoComplete="current-password" required maxLength={128}
                    ref={password} disabled={busy} />
                </label>
                <button type="submit" disabled={busy || (!pending && (!accepted || confirmation !== phrase))}
                  className={"min-h-11 w-full rounded-md px-3 font-bold text-on-primary disabled:cursor-not-allowed disabled:opacity-50 "
                    + (pending || rehearsal ? "bg-primary" : "bg-error")}>
                  {pending ? (rehearsal ? "撤销演练" : "撤销注销申请") : (rehearsal ? "开始注销演练" : "提交注销申请")}
                </button>
              </form>
            </>
          )}
        </div>
      )}
    </section>
  );
}
