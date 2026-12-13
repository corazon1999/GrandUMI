"use client";

import { useEffect, useState } from "react";
import { CalendarPlus, Clock, LockKeyhole, Mail } from "lucide-react";
import { requestTournament } from "@/net/TournamentClient";
import { tournamentCalendar } from "@/lib/tournamentEvents";
import { tournamentHref } from "@/lib/tournamentHref";
import type { TournamentDetail, TournamentResponse } from "@/types/tournament";

const CARD = "flex min-w-0 flex-col gap-3 rounded-[12px] border border-outline bg-surface p-5 text-body-sm text-on-surface shadow-sm";
const FIELD = "mt-1.5 min-h-11 w-full min-w-0 border-b border-outline bg-transparent py-2 text-body-md text-on-surface placeholder:text-on-surface-muted focus:border-primary focus:outline-none";
const BUTTON = "inline-flex min-h-11 items-center justify-center gap-2 rounded-[8px] border border-outline bg-surface px-3 py-2 text-label-md text-on-surface shadow-sm hover:bg-surface-subtle disabled:opacity-50";
const NOTE = "text-label-sm leading-5 text-on-surface-muted";

export function EventFields({ initial }: { initial: TournamentDetail | null }) {
  const rules = initial?.eventRules;
  const locked = !!initial?.entrants.length;
  const [clear, setClear] = useState(false);
  return <fieldset className="min-w-0 space-y-3 border-t border-outline pt-4">
    <legend className="pr-2 text-label-md text-on-surface">参赛限制与开赛安排</legend>
    <label className={`block ${NOTE}`}>{rules?.requiresCode ? "更换报名口令" : "报名口令"}
      <input type="password" autoComplete="new-password" name="entryCode" disabled={clear} minLength={4} maxLength={64} className={FIELD}
        placeholder={rules?.requiresCode ? "留空保留原口令" : "选填 4 至 64 个字符，留空公开报名"} />
    </label>
    {rules?.requiresCode && <label className="flex items-center gap-2 text-body-sm">
      <input type="checkbox" name="clearEntryCode" checked={clear} onChange={e => setClear(e.target.checked)} />移除口令，允许公开报名
    </label>}
    <div className="grid gap-4 @[640px]:grid-cols-2">
      <label className={NOTE}>禁用领航
        <textarea className={FIELD} rows={2} name="bannedLeaders" readOnly={locked} placeholder="例如 OP01-001，OP15-001" defaultValue={rules?.bannedLeaders.join("，")} />
      </label>
      <label className={NOTE}>仅限以下领航
        <textarea className={FIELD} rows={2} name="allowedLeaders" readOnly={locked} placeholder="留空不额外限定" defaultValue={rules?.allowedLeaders.join("，")} />
      </label>
    </div>
    <p className={NOTE}>{locked ? "已有报名记录，领航名单已锁定。" : "用逗号或换行分隔卡号。名单须符合本场卡池，首次报名后将锁定名单。"}</p>
    <label className="flex items-center gap-2 text-body-sm">
      <input type="checkbox" name="hideLeaders" defaultChecked={rules?.hideLeaders} disabled={locked && rules?.hideLeaders} />
      {locked && rules?.hideLeaders && <input type="hidden" name="hideLeaders" value="on" />}
      开赛前对其他人隐藏领航和卡组
    </label>
    <label className="flex items-center gap-2 text-body-sm">
      <input type="checkbox" name="autoStart" defaultChecked={rules?.autoStart} />按计划时间自动开启首轮
    </label>
    <p className={NOTE}>到点后有至少 2 名有效签到选手且通过复核，即使未满员也会开赛。未通过时由主办方处理。</p>
  </fieldset>;
}

export function RegistrationButton({ tournament: t, className, disabled, onRegister }: {
  tournament: TournamentDetail; className: string; disabled: boolean; onRegister: (entryCode?: string) => Promise<unknown>;
}) {
  const [code, setCode] = useState("");
  const required = t.eventRules?.requiresCode;
  return <>
    {required && <label className={`w-full ${NOTE}`}>报名或换卡组时请输入口令
      <input type="password" value={code} required autoComplete="off" maxLength={64} className={FIELD} placeholder="向主办方获取报名口令"
        onChange={e => setCode(e.target.value)} />
    </label>}
    <button type="button" className={className} disabled={disabled || required && code.trim().length < 4}
      onClick={async () => { if (await onRegister(required ? code.trim() : undefined)) setCode(""); }}>
      {required && <LockKeyhole className="size-4" aria-hidden />}{t.mine ? "更新参赛卡组" : "报名参赛"}
    </button>
  </>;
}

function saveCalendar(t: TournamentDetail) {
  const content = tournamentCalendar(t, new URL(tournamentHref(t.id), window.location.origin), Date.now());
  const href = URL.createObjectURL(new Blob([content], { type: "text/calendar;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = href;
  link.download = `GrandUMI-${t.id}.ics`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 30_000);
}

export function EventOverview({ tournament: t }: { tournament: TournamentDetail }) {
  const r = t.eventRules;
  const waiting = !t.rounds.length && t.status !== "cancelled";
  if (!waiting && !r?.requiresCode && !r?.bannedLeaders.length && !r?.allowedLeaders.length) return null;
  return <article className={CARD}>
    <h2 className="flex items-center gap-2 font-headline text-title-md"><Clock aria-hidden className="size-5 text-primary" />参赛安排</h2>
    <div className="flex flex-wrap gap-2 text-label-sm text-primary">
      {r?.requiresCode && <span>口令报名</span>}
      {waiting && <span>{r?.autoStart ? "定时开赛" : "主办方手动开赛"}</span>}
      {r?.hideLeaders && waiting && <span>赛前隐藏领航</span>}
    </div>
    {!!r?.allowedLeaders.length && <p className="break-words">限定领航　{r.allowedLeaders.join("、")}</p>}
    {!!r?.bannedLeaders.length && <p className="break-words">禁用领航　{r.bannedLeaders.join("、")}</p>}
    {r?.startFailure && waiting && <p role="status" className="text-warning">定时开赛未成功，请等待主办方处理。</p>}
    {t.status === "approved" && <>
      <button type="button" className={`${BUTTON} self-start`} onClick={() => saveCalendar(t)}>
        <CalendarPlus aria-hidden className="size-4 text-primary" />加入日历
      </button>
      <p className={NOTE}>导入日历文件后可在开赛前 15 分钟和计划开赛时收到提醒。改期后请重新导入，以赛事页为准。</p>
    </>}
  </article>;
}

export function EventSchedule({ tournament: t, busy, now, onChange }: {
  tournament: TournamentDetail; busy: boolean; now: number; onChange: (autoStart: boolean) => Promise<unknown>;
}) {
  const enabled = !!t.eventRules?.autoStart;
  return <article className={CARD}>
    <h2 className="font-headline text-title-md">定时开赛 · {enabled ? "已开启" : "未开启"}</h2>
    <p className={NOTE}>首轮按计划时间自动配对。至少需 2 名有效签到选手，可未满员开赛。改期会同步调整定时开赛。</p>
    {t.eventRules?.startFailure && <p role="alert" className="text-warning">{t.eventRules.startFailure} 请手动开赛或调整时间。</p>}
    <button type="button" className={`${BUTTON} self-start`} disabled={busy || (!enabled && now >= t.startsAt)}
      onClick={() => void onChange(!enabled)}>{enabled ? "关闭定时开赛" : "确认按计划自动开赛"}</button>
  </article>;
}

export function EventReminders({ tournament: t, preview }: { tournament: TournamentDetail; preview: boolean }) {
  if (!t.mine || !["registered", "waitlist", "active"].includes(t.mine.status) || !["approved", "swiss", "cut"].includes(t.status)) return null;
  return <MailSettings id={t.id} preview={preview} />;
}

function MailSettings({ id, preview }: { id: string; preview: boolean }) {
  const [status, setStatus] = useState<TournamentResponse["reminders"]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (preview) return;
    const controller = new AbortController();
    requestTournament("reminderStatus", { id }, controller.signal)
      .then(reply => setStatus(reply.reminders))
      .catch(() => { if (!controller.signal.aborted) setError("读取提醒设置失败，请重试。"); });
    return () => controller.abort();
  }, [id, preview]);
  const change = async (action: string) => {
    setBusy(true);
    setError("");
    try { setStatus((await requestTournament(action, { id })).reminders); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  return <article className={CARD}>
    <h2 className="flex items-center gap-2 font-headline text-title-md"><Mail aria-hidden className="size-5 text-primary" />签到与落座提醒</h2>
    <p className={NOTE}>在线时会收到站内提醒。授权后即使关闭网页，本场赛事也会向注册邮箱或绑定的 QQ 邮箱发送提醒，退赛或赛事结束后自动停止。</p>
    {status?.subscribed && <p className="text-success" role="status">已授权本场邮件提醒</p>}
    {(status?.available || status?.subscribed) && <button type="button" className={BUTTON} disabled={busy}
      onClick={() => void change(status.subscribed ? "disableReminders" : "enableReminders")}>
      {status.subscribed ? "关闭邮件提醒" : "同意接收本场提醒邮件"}
    </button>}
    {(preview || status && !status.available) && <p className={NOTE}>当前无法接收邮件提醒，可使用日历提醒。</p>}
    {error && <p role="alert" className="text-error">{error}</p>}
    {error && !status && <button type="button" className={BUTTON} disabled={busy} onClick={() => void change("reminderStatus")}>重试</button>}
  </article>;
}
