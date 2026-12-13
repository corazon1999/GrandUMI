"use client";

import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { AlertTriangle, ArrowLeft, ArrowRight, Megaphone, Radio, Trophy, Users } from "lucide-react";
import { SelectField, SearchField } from "@/components/ui/FormControls";
import { PillTabList } from "@/components/ui/PillTabList";
import { PageHeader, PageShell, TAB_ACTIVE, TAB_BASE, TAB_IDLE } from "@/components/ui/SiteChrome";
import { useRouter } from "next/navigation";
import { useNetStore } from "@/store/netStore";
import { importReplayDocument } from "@/data/matchHistoryDB";
import { downloadReplayFile, ReplayFileError, serializeReplayDocument, validateReplayDocument } from "@/data/matchReplayFile";
import { loadAllDecks, subscribeDecksUpdated } from "@/data/DeckMapper";
import { NetManager } from "@/net/NetManager";
import { HomeRequest } from "@/net/HomeProtocol";
import { applyTournamentParticipant, mergeTournamentRounds, requestTournament, TournamentAccessDeniedError } from "@/net/TournamentClient";
import Modal from "@/components/ui/Modal";
import TournamentPlayerName from "@/components/ui/TournamentPlayerName";
import SeriesScore from "./TournamentSeriesScore";
import { EventFields, EventOverview, EventReminders, EventSchedule, RegistrationButton } from "./TournamentEvents";
import { eventApplication } from "@/lib/tournamentEvents";
import { ResultControls, ResultsLink, resultActions } from "./TournamentResultControls";
import { isTournamentFinal, tableClockLabel, tableDeadline, tableOverdue, tableTimeLimit } from "@/lib/tournamentClock";
import { recommendedTournamentSchedule, tournamentCutLabel, tournamentFormatLabel, tournamentSeriesRules, tournamentStartSchedule, TOURNAMENT_CAPACITIES, TOURNAMENT_CUT_SIZES, TOURNAMENT_SWISS_ROUNDS } from "@/lib/tournamentSchedule";
import { TOURNAMENT_LIST_STATUS_KEYS, tournamentStatusMeta } from "@/lib/tournamentStatus";
import type { TournamentDetail, TournamentResponse, TournamentRound, TournamentSummary, TournamentTable } from "@/types/tournament";

const BUTTON = "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-[8px] border border-outline bg-surface px-4 py-2 text-label-md text-on-surface shadow-sm transition-colors duration-state-change hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-40";
const PRIMARY = "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-[8px] border border-primary bg-primary px-4 py-2 text-label-md text-on-primary shadow-sm transition-colors duration-state-change hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-40";
const INPUT = "min-h-11 w-full min-w-0 rounded-none border-0 border-b border-outline bg-transparent px-0 py-2 text-body-md text-on-surface transition-[border-color] duration-state-change placeholder:text-on-surface-muted hover:border-outline-strong focus:border-primary focus:outline-none focus:ring-0";
const HERO_PRIMARY = "inline-flex items-center justify-center rounded-[8px] bg-primary px-6 py-2 font-label text-label-md text-on-primary shadow-sm transition-colors duration-state-change hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-40";
const CARD = "flex flex-col gap-4 rounded-[12px] border border-outline bg-surface p-5 shadow-sm";
const CARD_HEADER = "flex items-start justify-between gap-3 border-b border-outline pb-3";
// 参考稿顶栏信息格：px-3.5 py-2、圆角 8px、浅底细描边。
const META_CELL = "flex items-center justify-between rounded-[8px] border border-outline bg-surface-background px-3.5 py-2";
const STATUS: Record<string, string> = { pending: "待审核", rejected: "未通过", approved: "报名与签到", swiss: "进行中 · 瑞士轮", cut: "进行中 · 淘汰赛", completed: "已结束", cancelled: "已取消", registered: "正式名额", waitlist: "候补", active: "参赛中", withdrawn: "已退赛", removed: "名额已释放", live: "进行中", manual: "待手动结算", settled: "本轮已结算", waiting: "等待落座", starting: "正在开局", playing: "对局中", finished: "已结算", blocked: "开局待处理", open: "待处理", resolved: "已处理" };
// 参考稿 07 的页内标签顺序与文案；「管理」仅对赛事工作人员可见，避免普通玩家进入空页签。
const detailSections = (t: TournamentDetail): [string, string][] => [
  ["overview", "介绍"], ["registration", "报名·签到"], ["rounds", "赛程"], ["standings", t.swissRounds === 0 ? "排名" : "积分"],
  ...(t.canHost || t.canManage || t.canJudge || t.canReview || t.canEdit ? [["manage", "管理"] as [string, string]] : []),
];
const OUTCOME: Record<string, string> = { p0: "甲方胜", p1: "乙方胜", doubleLoss: "双败", bye: "轮空胜", void: "空桌" };
const ACTION: Record<string, string> = { apply: "提交申请", edit: "修改并重审", approve: "审核通过", reject: "驳回申请", register: "报名或换卡组", checkin: "签到", withdraw: "退赛", openRound: "开启轮次", seat: "落座", endRound: "主动结束本轮", settle: "逐桌确认", correct: "改判", announce: "发布公告", appeal: "申诉", resolveAppeal: "处理申诉", cancel: "取消赛事", archive: "归档赛事", restoreArchive: "恢复赛事" };
const stamp = (value: number) => new Date(value).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
const localInput = (value: number) => { const date = new Date(value); return new Date(value - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
const accountList = (value: string) => value.split(/[,，\n]/).map(a => a.trim()).filter(Boolean);
Object.assign(STATUS, { disqualified: "已被移出", eliminated: "已完成参赛" });
Object.assign(ACTION, { removeEntrant: "调整参赛名单", reschedule: "调整开赛时间" });
Object.assign(ACTION, { scheduleStart: "设置定时开赛", scheduleStartFailed: "定时开赛未成功" });
Object.assign(ACTION, { adjustTableTime: "调整本桌计时", adjudicate: "人工判定本桌结果", timeExpired: "超时提醒" });
Object.assign(ACTION, resultActions);
const signedCount = (t: TournamentDetail) => Math.min(t.capacity, t.entrants.filter(e => e.checkedIn && ["registered", "waitlist"].includes(e.status)).length);
const startSchedule = (t: TournamentDetail) => tournamentStartSchedule(t, signedCount(t));
const POLL_DETAIL_INTERVAL = 4_000;
const POLL_LOBBY_INTERVAL = 10_000;
const FULL_DETAIL_INTERVAL = 30_000;

interface Props {
  preview?: TournamentDetail;
  previewItems?: TournamentSummary[];
  initialTab?: string;
  initialTournamentId?: string;
}

export default function TournamentPanel({ preview, previewItems, initialTab = "all", initialTournamentId }: Props) {
  const previewMode = Boolean(preview || previewItems);
  const account = useNetStore(s => s.account);
  const connected = useNetStore(s => s.connState === "connected");
  const [items, setItems] = useState<TournamentSummary[]>(previewItems ?? []);
  const [detail, setDetail] = useState<TournamentDetail | null>(preview ?? null);
  const [selected, setSelected] = useState<string | null>(preview?.id ?? initialTournamentId ?? null);
  const [filter, setFilter] = useState(initialTab);
  const [search, setSearch] = useState("");
  const [canReview, setCanReview] = useState(preview?.canReview ?? false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(!previewMode);
  const [feedback, setFeedback] = useState<{ text: string; error: boolean } | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [endConfirmation, setEndConfirmation] = useState<{ token: string; tournament: TournamentDetail } | null>(null);
  const [endReason, setEndReason] = useState("");
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [checkinOpen, setCheckinOpen] = useState(false);
  const [startConfirmation, setStartConfirmation] = useState<TournamentDetail | null>(null);
  const [removal, setRemoval] = useState<{ account: string; revision: number } | null>(null);
  const [removalReason, setRemovalReason] = useState("");
  const [asWithdrawal, setAsWithdrawal] = useState(false);
  const selectedRef = useRef(selected);
  const reading = useRef<AbortController | null>(null);
  const writing = useRef(false);
  const fullView = useRef<{ id: string; revision: number; readAt: number; roundCount: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [offset, setOffset] = useState(0);
  const [deckNames, setDeckNames] = useState<string[]>([]);
  const [deckName, setDeckName] = useState("");
  const [section, setSection] = useState(initialTournamentId ? "rounds" : "overview");
  // 提交按钮移到 Modal footer 后靠 form 属性关联表单，故表单 id 在持有 footer 的父组件生成。
  const applicationFormId = useId();

  useEffect(() => { selectedRef.current = selected; }, [selected]);
  useEffect(() => {
    const update = () => setDeckNames(Object.keys(loadAllDecks()));
    update(); return subscribeDecksUpdated(update);
  }, [account]);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const accept = useCallback((response: TournamentResponse) => {
    if (response.items) {
      const isAdmin = response.canReview === true;
      setItems(response.items);
      setCanReview(isAdmin);
      if (!isAdmin) setFilter(current => current === "archived" ? "all" : current);
    }
    if (response.tournament) {
      const tournament = response.tournament;
      const previous = fullView.current;
      if (previous?.id !== tournament.id || previous.revision <= tournament.revision) {
        const roundsFrom = response.roundsFrom ?? 0;
        fullView.current = { id: tournament.id, revision: tournament.revision, readAt: Date.now(), roundCount: roundsFrom + tournament.rounds.length };
        setDetail(current => mergeTournamentRounds(current, tournament, roundsFrom));
      }
    }
    const participant = response.participant;
    if (participant) setDetail(current => applyTournamentParticipant(current, participant));
    if (response.serverNow) setOffset(response.serverNow - Date.now());
  }, []);
  const cancelRead = useCallback(() => {
    const request = reading.current;
    reading.current = null;
    request?.abort();
  }, []);
  const refresh = useCallback(async (quiet = false) => {
    if (previewMode || writing.current || reading.current) return;
    const controller = new AbortController();
    reading.current = controller;
    const id = selectedRef.current;
    const previous = fullView.current;
    const known = quiet && previous?.id === id ? previous : null;
    const revision = known && Date.now() - known.readAt < FULL_DETAIL_INTERVAL ? known.revision : undefined;
    try {
      const response = await requestTournament(id ? "detail" : "list", id ? { id, revision, knownRoundCount: known?.roundCount } : { includeArchived: true }, controller.signal);
      if (reading.current === controller && id === selectedRef.current) accept(response);
    } catch (error) {
      if (reading.current === controller) {
        if (error instanceof TournamentAccessDeniedError) {
          fullView.current = null;
          setDetail(null);
          setFeedback({ text: error.message, error: true });
        } else if (!quiet) {
          setFeedback({ text: (error as Error).message, error: true });
        }
      }
    } finally {
      if (reading.current === controller) { reading.current = null; setLoading(false); }
    }
  }, [accept, previewMode]);
  useEffect(() => {
    if (previewMode || !connected) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const interval = selected ? POLL_DETAIL_INTERVAL : POLL_LOBBY_INTERVAL;
    const poll = async (initial = false) => {
      if (initial || !document.hidden) await refresh(!initial);
      if (!cancelled) timer = setTimeout(poll, interval + Math.random() * 2_000);
    };
    void poll(true);
    return () => { cancelled = true; clearTimeout(timer); cancelRead(); fullView.current = null; };
  }, [cancelRead, refresh, connected, selected, previewMode]);

  const mutate = async (action: string, values: Record<string, unknown> = {}) => {
    if (previewMode) { setFeedback({ text: "布局预览不执行赛事操作。", error: false }); return; }
    if (writing.current) return;
    writing.current = true;
    cancelRead();
    setBusy(true); setFeedback(null);
    let failed = false;
    try {
      const response = await requestTournament(action, { id: detail?.id, revision: detail?.revision, compactResponse: true, ...values });
      accept(response);
      if (response.tournament) { selectedRef.current = response.tournament.id; setSelected(response.tournament.id); }
      setFeedback({ text: `${ACTION[action] || "操作"}成功。`, error: false });
      return response;
    } catch (error) { failed = true; setFeedback({ text: (error as Error).message, error: true }); }
    finally { writing.current = false; setBusy(false); if (failed) void refresh(true); }
  };

  const choose = (id: string | null) => {
    if (id === null && initialTournamentId) {
      const url = new URL(window.location.href);
      url.searchParams.delete("tournament");
      window.history.replaceState(null, "", url);
    }
    cancelRead();
    fullView.current = null;
    selectedRef.current = id;
    setSelected(id);
    setDetail(null);
    setLoading(true);
    setSection("overview");
    setFeedback(null);
    setCheckinOpen(false);
    setWithdrawOpen(false);
  };
  const prepareEnd = async () => {
    if (!detail) return;
    if (previewMode) { setEndReason(""); setEndConfirmation({ token: "layout-preview", tournament: detail }); return; }
    if (writing.current) return;
    writing.current = true;
    cancelRead();
    setBusy(true);
    try {
      const response = await requestTournament("previewEnd", { id: detail.id });
      if (response.confirmationToken && response.tournament) {
        accept(response); setEndReason(""); setEndConfirmation({ token: response.confirmationToken, tournament: response.tournament });
      }
    } catch (error) { setFeedback({ text: (error as Error).message, error: true }); }
    finally { writing.current = false; setBusy(false); }
  };
  const current = detail?.rounds.at(-1);
  const ownTable = current?.tables.find(m => m.player0 === account || m.player1 === account);
  const time = now + offset;
  const overdueTables = current?.tables.filter(table => tableOverdue(current, table, time)) ?? [];
  const contact = (key: string) => detail?.contacts?.find(person => person.account.toLowerCase() === key.toLowerCase());
  const person = (key: string | null): ReactNode => key === null ? "轮空" : key === "system" ? "系统" :
    <TournamentPlayerName name={contact(key)?.name || detail?.entrants.find(e => e.account === key)?.name || key} qq={contact(key)?.qq ?? null} />;
  // 赛事详情「规则要点」与「奖励结构」按参考稿的短行形式呈现，数值全部来自现有字段。
  const ruleRows: [string, string][] = detail ? [
    ["报名时间", `${stamp(detail.registrationOpensAt)} 至 ${stamp(detail.registrationClosesAt)}`],
    ["对局制与轮次", tournamentFormatLabel(detail.swissRounds, detail.cutSize, detail.bestOf)],
    ["计时与超时", "每桌默认30分钟，决赛不限时"],
    ["可用卡池", `${detail.format === "wild" ? "平台超限" : "平台标准"} · 锁定卡组`],
  ] : [];
  const rewardRows: [string, string][] = (detail?.rewards || "").split(/\n/)
    .map(line => line.trim()).filter(Boolean)
    .map((line): [string, string] => { const at = line.search(/[:：]/); return at > 0 && at <= 10 ? [line.slice(0, at), line.slice(at + 1).trim()] : ["奖励", line]; });
  const filtered = items.filter(item => {
    if (search && !`${item.name} ${item.ownerName}`.toLowerCase().includes(search.toLowerCase())) return false;
    if (filter === "archived") return canReview && item.archivedAt != null;
    if (item.archivedAt != null) return false;
    if (filter === "mine") return item.mine || item.canManage;
    if (filter === "review") return item.status === "pending";
    if (filter === "active") return ["swiss", "cut"].includes(item.status);
    if (filter === "finished") return ["completed", "cancelled"].includes(item.status);
    if (filter === "open") return item.status === "approved";
    return true;
  });
  const openRooms = items.filter(item => item.status === "approved").length;
  const liveRooms = items.filter(item => ["swiss", "cut"].includes(item.status)).length;
  const reviewRooms = items.filter(item => item.status === "pending").length;

  const notices = <>
    {feedback && <p role="status" className={`rounded-[8px] border p-3 text-body-sm ${feedback.error ? "border-error/40 bg-error/10 text-error" : "border-success/40 bg-success/10 text-success"}`}>{feedback.text}</p>}
    {!connected && !previewMode && <p className="text-body-sm text-primary">网络未连接，连接后可查看最新赛事状态。</p>}
    {loading && !detail && <p className="py-10 text-center text-body-sm text-on-surface-muted">正在读取赛事…</p>}
  </>;
  // 参考稿 07：顶部白色 hero 带（返回/标题/信息格/页内标签），下方浅底内容区两栏。
  const heroMeta: [string, string][] = detail ? [
    ["日期", stamp(detail.startsAt)],
    ["赛制", tournamentFormatLabel(detail.swissRounds, detail.cutSize, detail.bestOf)],
    ["人数", `${detail.startedEntrantCount ?? detail.entrants.length}/${detail.capacity}`],
    ["地点", "线上"],
  ] : [];

  return <section data-paper-ui aria-label="赛事系统" className="tournament-panel-header h-full min-w-0 overflow-y-auto overscroll-contain bg-surface-background text-on-surface" style={{ paddingBottom: "max(24px, var(--layout-safe-bottom, 0px))" }}>
    {!selected && <PageShell className="flex flex-col gap-6 py-6">
      <PageHeader
        eyebrow="TOURNAMENTS · HALL"
        title="赛事大厅"
        meta={<span className="text-body-sm text-on-surface-muted">社区自办赛事，管理员审核后进行</span>}
        actions={<div className="flex flex-wrap gap-2"><ResultsLink /><button className={PRIMARY} disabled={busy || !connected && !previewMode} onClick={() => { setEditing(false); setFormOpen(true); }}>申请举办赛事</button></div>}
      />
      {notices}

      <section aria-label="赛事概览" className="grid grid-cols-2 gap-3 @[640px]:grid-cols-4">
        {([
          ["赛事总数", items.length, "全部收录的赛事"],
          ["报名中", { value: openRooms, tone: "text-primary" }, "接受报名与签到"],
          ["进行中", { value: liveRooms, tone: "text-success" }, "瑞士轮或淘汰赛"],
          ["待审核", { value: reviewRooms, tone: "text-warning" }, "等待平台审核"],
        ] as [string, number | { value: number; tone: string }, string][]).map(([label, value, hint]) => (
          <div key={label} className="rounded-[12px] border border-outline bg-surface px-4 py-3 shadow-sm">
            <p className="text-label-sm text-on-surface-muted">{label}</p>
            <p className={`mt-1 font-mono text-headline-md font-extrabold tabular-nums ${typeof value === "number" ? "text-on-surface" : value.tone}`}>{typeof value === "number" ? value : value.value}</p>
            <p className="mt-0.5 text-label-sm text-on-surface-muted">{hint}</p>
          </div>
        ))}
      </section>

      <section aria-label="赛事筛选与搜索" className="flex flex-col gap-4 rounded-[12px] border border-outline bg-surface p-4 shadow-sm @[1024px]:flex-row @[1024px]:items-center @[1024px]:justify-between">
        <div className="flex min-w-0 flex-col gap-3">
          <PillTabList role="tablist" aria-label="赛事分类" className="w-fit max-w-full">
            {[["all", "全部赛事"], ["open", "报名与签到"], ["active", "进行中"], ["mine", "我的赛事"], ["finished", "已结束"], ...(canReview ? [["archived", "已归档"], ["review", "待审核"]] : [])].map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={filter === key} onClick={() => setFilter(key)}
                className={TAB_BASE + " " + (filter === key ? TAB_ACTIVE : TAB_IDLE)}>{label}</button>
            ))}
          </PillTabList>
          <p className="text-label-sm text-on-surface-muted">申请经管理员审核后公开。可选瑞士轮或纯单败，支持一局定胜负和三局两胜。至少 2 人签到即可开赛。</p>
        </div>
        <div className="relative w-full shrink-0 @[1024px]:w-80">
          <label htmlFor="tournament-search" className="sr-only">搜索赛事或举办者</label>
          <SearchField
            id="tournament-search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="搜索赛事名称或举办者"
            className="pr-16"
          />
          <span className="pointer-events-none absolute inset-y-0 right-0 flex items-center font-mono text-mono-sm tabular-nums text-on-surface-muted">{filtered.length} 场</span>
        </div>
      </section>

      <div className="tournament-status-guide" aria-label="赛事状态颜色说明">
        <div className="min-w-40">
          <p className="text-label-md text-on-surface">状态颜色</p>
          <p className="mt-1 text-body-sm text-on-surface-muted">颜色块与文字同时标识赛事阶段</p>
        </div>
        <div className="grid min-w-0 flex-1 grid-cols-2 gap-2 @[640px]:flex @[640px]:flex-wrap @[640px]:justify-end">{TOURNAMENT_LIST_STATUS_KEYS.map(status => <StatusBadge key={status} status={status} compact />)}</div>
      </div>

      <div className="grid grid-cols-1 gap-4 @[768px]:grid-cols-2 @[1280px]:grid-cols-3 @[1800px]:grid-cols-4">{filtered.map(item => <TournamentSummaryCard key={item.id} item={item} onChoose={choose} />)}</div>
      {!loading && filtered.length === 0 && <section aria-label="赛事数据状态" className="flex flex-col items-center justify-center gap-2 rounded-[12px] border border-dashed border-outline-strong bg-surface px-5 py-12 text-center"><h2 className="font-headline text-title-md text-on-surface">暂无赛事数据</h2><p className="max-w-md text-body-sm text-on-surface-muted">暂时没有符合条件的赛事，可切换分类或清空搜索关键字。</p></section>}
    </PageShell>}

    {selected && !detail && <PageShell className="flex flex-col gap-4 py-6">
      <PageHeader eyebrow="TOURNAMENTS · DETAIL" title="赛事详情" actions={<button className={BUTTON} onClick={() => choose(null)}>返回赛事大厅</button>} />
      {notices}
      {loading && <div aria-label="正在读取赛事" className="flex flex-col gap-4 rounded-[12px] border border-outline bg-surface p-5 shadow-sm">
        <div className="h-7 w-1/2 animate-pulse rounded-[6px] bg-surface-subtle" />
        <div className="grid grid-cols-2 gap-3 @[640px]:grid-cols-4">
          {[0, 1, 2, 3].map(i => <div key={i} className="h-11 animate-pulse rounded-[8px] bg-surface-subtle" />)}
        </div>
        <div className="h-40 animate-pulse rounded-[8px] bg-surface-subtle" />
      </div>}
    </PageShell>}

    {detail && <>
    <section className="border-b border-outline bg-surface">
      <PageShell className="flex flex-col gap-5 py-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-2">
            <button type="button" className="inline-flex w-fit items-center gap-1 text-label-sm text-on-surface-muted transition-colors duration-state-change hover:text-primary" onClick={() => choose(null)}><ArrowLeft aria-hidden="true" className="size-4" />返回赛事大厅</button>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="min-w-0 break-words font-display text-display-lg-mobile @[640px]:text-display-lg text-on-surface">{detail.name}</h1>
              <StatusBadge status={detail.status} />
            </div>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-mono-sm text-on-surface-muted">
              <span>TOURNAMENT · DETAIL</span>
              <span aria-hidden="true" className="text-outline-strong">·</span>
              <span>{detail.format === "wild" ? "平台超限" : "平台标准"}</span>
              <span aria-hidden="true" className="text-outline-strong">·</span>
              <span>{tournamentFormatLabel(detail.swissRounds, detail.cutSize, detail.bestOf)}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className={META_CELL}><span className="text-label-sm text-on-surface-muted">签到</span><span className="font-mono text-mono-md tabular-nums text-on-surface">{signedCount(detail)}/{detail.capacity}</span></div>
            {detail.status === "approved"
              ? <button type="button" className={HERO_PRIMARY} onClick={() => setSection("registration")}>报名</button>
              : <button type="button" className={HERO_PRIMARY} onClick={() => setSection("rounds")}>查看赛程</button>}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 @[640px]:grid-cols-4">
          {heroMeta.map(([label, value]) => <div key={label} className={META_CELL}><span className="text-label-sm text-on-surface-muted">{label}</span><span className="font-mono text-mono-sm tabular-nums text-on-surface">{value}</span></div>)}
        </div>
        <PillTabList as="nav" aria-label="赛事详情导航" role="tablist" className="w-fit max-w-full">{detailSections(detail).map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={section === key} className={TAB_BASE + " " + (section === key ? TAB_ACTIVE : TAB_IDLE)} onClick={() => setSection(key)}>{label}</button>)}</PillTabList>
      </PageShell>
    </section>

    <PageShell className="flex flex-col gap-5 py-6">
      {notices}
      {detail.status === "completed" && detail.archivedAt == null &&
        <ResultControls key={detail.id} tournament={detail} busy={busy} onAction={mutate} />}
      {detail.announcement && <div className="rounded-[12px] border border-primary/30 bg-primary-tint/60 p-4 shadow-sm">
        <p className="flex items-center gap-1.5 text-label-sm font-bold text-primary"><Megaphone aria-hidden="true" className="size-4" />赛事公告</p>
        <p className="mt-2 whitespace-pre-wrap text-body-sm leading-6 text-on-surface">{detail.announcement}</p>
      </div>}
      {(detail.canHost || detail.canManage || detail.canJudge) && overdueTables.length > 0 && <div role="alert" data-tournament-overdue-alert className="space-y-3 rounded-[12px] border border-warning bg-warning/10 p-4 text-body-sm text-on-surface"><p className="flex items-start gap-1.5 font-bold text-warning"><AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />第{overdueTables.map(table => table.number).join("、")}桌已超时，等待人工处理。可安排继续比赛、调整时间或人工判定结果。</p>{detail.canManage && <button className={BUTTON} onClick={() => setSection("manage")}>处理超时对局</button>}</div>}
      {ownTable && <article className="rounded-[12px] border border-primary/50 bg-primary-tint p-4 shadow-sm" aria-label="我的当前对阵">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="inline-flex items-center gap-1.5 text-label-sm text-primary"><Radio aria-hidden="true" className="size-3.5" />{current?.stage === "swiss" ? "瑞士轮" : "淘汰赛"}第{current?.number}轮 · 第{ownTable.number}桌</p>
          <span className="rounded-full border border-primary/40 bg-surface px-2 py-0.5 font-mono text-mono-sm text-primary">{STATUS[ownTable.status]}</span>
        </div>
        <p className="mt-2 break-words font-headline text-title-md text-on-surface">{person(ownTable.player0)} 对 {person(ownTable.player1)}</p>
        <SeriesScore table={ownTable} bestOf={detail.bestOf} />
        <p className="mt-1 font-mono text-mono-sm tabular-nums text-on-surface-muted">{tableClockLabel(current!, ownTable, time)}{ownTable.confirmed ? ` · ${OUTCOME[ownTable.outcome || ""] || "已确认"}` : ""}</p>
        {ownTable.reason && <p className="mt-2 text-body-sm text-on-surface-muted">{ownTable.reason}</p>}
        {current?.status === "live" && ["waiting", "blocked"].includes(ownTable.status) && ownTable.player1 && <button className={`${PRIMARY} mt-3 w-full @[640px]:w-auto`} disabled={busy} onClick={() => void mutate("seat", { tableId: ownTable.id })}>{(ownTable.player0 === account ? ownTable.seated0 : ownTable.seated1) ? "已落座，等待对手" : ownTable.status === "blocked" ? "重新落座" : "落座"}</button>}
        {ownTable.status === "playing" && <button className={`${PRIMARY} mt-3 w-full @[640px]:w-auto`} onClick={() => { NetManager.send({ proto: "MsgRequestState" }); useNetStore.getState().setNavigateTo("/game"); }}>进入比赛</button>}
        {current?.status === "manual" && <p className="mt-3 text-body-sm text-primary">本轮已停止，等待赛事管理员逐桌确认结果。</p>}
      </article>}

      {section === "overview" && <div className="grid grid-cols-1 items-start gap-5 @[1024px]:grid-cols-12">
        <div className="flex flex-col gap-5 @[1024px]:col-span-8">
          <EventOverview tournament={detail} />
          <article className={CARD}>
            <header className={CARD_HEADER}>
              <div>
                <h2 className="font-headline text-title-md text-on-surface">赛事介绍</h2>
                <p className="mt-0.5 text-label-sm text-on-surface-muted">主办方 {person(detail.owner)}</p>
              </div>
              <span className="shrink-0 font-mono text-mono-sm uppercase tracking-widest text-on-surface-muted">SUMMARY</span>
            </header>
            {detail.description
              ? <p className="whitespace-pre-wrap font-body text-body-sm leading-7 text-on-surface">{detail.description}</p>
              : <div className="flex flex-col items-center justify-center gap-1.5 rounded-[8px] border border-dashed border-outline bg-surface-background p-6 text-center">
                <p className="text-label-md text-on-surface">赛事介绍占位文本区</p>
                <p className="text-body-sm text-on-surface-muted">主办方发布赛事详情后，将在此处展示赛制背景、参赛资格与注意事项。</p>
              </div>}
          </article>

          <article className={CARD}>
            <header className={CARD_HEADER}>
              <div>
                <h2 className="font-headline text-title-md text-on-surface">规则要点</h2>
                <p className="mt-0.5 text-label-sm text-on-surface-muted">报名、轮次、计时与卡池</p>
              </div>
              <span className="shrink-0 font-mono text-mono-sm uppercase tracking-widest text-on-surface-muted">RULES</span>
            </header>
            <dl className="flex flex-col divide-y divide-outline">{ruleRows.map(([label, value]) => <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5"><dt className="text-label-sm text-on-surface-muted">{label}</dt><dd className="text-right font-mono text-mono-sm text-on-surface">{value}</dd></div>)}</dl>
          </article>

          <article className={CARD}>
            <header className={CARD_HEADER}>
              <div>
                <h2 className="font-headline text-title-md text-on-surface">对局规则</h2>
                <p className="mt-0.5 text-label-sm text-on-surface-muted">赛制、计时与申诉约定</p>
              </div>
              <span className="shrink-0 font-mono text-mono-sm uppercase tracking-widest text-on-surface-muted">PLAY</span>
            </header>
            <p className="font-body text-body-sm leading-7 text-on-surface-muted">赛事时长随赛况和人工安排变化，请为不限时决赛、签到、落座、轮间休息及裁判处理预留时间。观战固定隐藏手牌，赛事结束后才可公开分享回放。</p>
            <p className="font-body text-body-sm leading-7 text-on-surface-muted">
              {tournamentSeriesRules(detail.bestOf)}全程使用锁定卡组。决赛默认不限时，其他桌默认30分钟。管理员可调整本桌剩余时间，超时提醒后由管理员裁定。
              {detail.swissRounds === 0 ? "签到选手直接进入单败淘汰赛。首轮按签位轮空，轮空选手直接晋级。"
                : "瑞士轮每桌胜1分、负0分，同分依次比较对手胜率、对手的对手胜率及固定抽签结果。奇数人数轮空胜1分，优先安排轮空次数较少、积分较低的选手。"}
              全部桌结算后，由管理员开启下一轮。
            </p>
            {detail.reviewReason && <p className="rounded-[8px] border border-primary/30 bg-primary-tint px-3 py-2 text-body-sm text-primary">审核说明：{detail.reviewReason}</p>}
            {detail.champion && <p className="flex items-center gap-2 rounded-[8px] border border-warning/40 bg-warning/10 px-3 py-2 text-headline-md font-black text-warning"><Trophy aria-hidden="true" className="size-5" />冠军　{person(detail.champion)}</p>}
            {detail.status === "completed" && !detail.champion && <p className="text-body-sm text-primary">赛事已结束，本届未产生冠军。</p>}
          </article>
        </div>

        <div className="flex flex-col gap-5 @[1024px]:col-span-4">
          <aside className={CARD}>
            <header className={CARD_HEADER}>
              <div>
                <h2 className="font-headline text-title-md text-on-surface">奖励结构</h2>
                <p className="mt-0.5 text-label-sm text-on-surface-muted">按名次发放</p>
              </div>
              <Trophy aria-hidden="true" className="size-5 shrink-0 text-primary" />
            </header>
            <dl className="flex flex-col divide-y divide-outline">
              {(rewardRows.length ? rewardRows : [["奖励", "未设置奖励"]] as [string, string][]).map(([label, value], i) => <div key={`${label}-${i}`} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2.5"><dt className="text-label-sm text-on-surface">{label}</dt><dd className="text-right font-mono text-mono-sm text-on-surface-muted">{value}</dd></div>)}
            </dl>
          </aside>

          <aside className={CARD}>
            <header className={CARD_HEADER}><div><h2 className="font-headline text-title-md text-on-surface">主办与人员</h2><p className="mt-0.5 text-label-sm text-on-surface-muted">联系方式在姓名旁展示 QQ</p></div></header>
            <dl className="flex flex-col divide-y divide-outline">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2.5"><dt className="text-label-sm text-on-surface-muted">举办者</dt><dd className="text-right text-mono-sm text-on-surface">{person(detail.owner)}</dd></div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2.5"><dt className="text-label-sm text-on-surface-muted">赛事管理员</dt><dd className="text-right text-mono-sm text-on-surface">{detail.managers.map(key => <span key={key} className="mr-2 inline-block max-w-full">{person(key)}</span>)}</dd></div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2.5"><dt className="text-label-sm text-on-surface-muted">裁判</dt><dd className="text-right text-mono-sm text-on-surface">{detail.judges.length ? detail.judges.map(key => <span key={key} className="mr-2 inline-block max-w-full">{person(key)}</span>) : "由赛事管理员处理"}</dd></div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2.5"><dt className="text-label-sm text-on-surface-muted">报名时间</dt><dd className="text-right font-mono text-mono-sm text-on-surface">{stamp(detail.registrationOpensAt)} 至 {stamp(detail.registrationClosesAt)}</dd></div>
            </dl>
          </aside>
        </div>
      </div>}


        {section === "registration" && <div className="grid grid-cols-1 items-start gap-5 @[1024px]:grid-cols-12">
          <div className="flex flex-col gap-5 @[1024px]:col-span-8">
            {detail.status === "approved" && <article className={CARD}>
              <header className={CARD_HEADER}>
                <div>
                  <h2 className="font-headline text-title-md text-on-surface">报名与签到</h2>
                  <p className="mt-0.5 text-label-sm text-on-surface-muted">报名后可提前签到，签到后退赛扣 15 信誉分</p>
                </div>
                <span className="shrink-0 font-mono text-mono-sm uppercase tracking-widest text-on-surface-muted">JOIN</span>
              </header>
              <p className="text-body-sm leading-6 text-on-surface-muted">正式名额满后进入候补；计划开赛前5分钟释放未签到名额。举办者可提前或未满员开赛，至少2名有效签到选手，实际开赛时锁定卡组和赛程。</p>
              <label className="block text-label-sm text-on-surface-muted">参赛卡组
                <SelectField wrapperClassName="mt-1.5" className={INPUT} value={deckName || detail.mine?.deckName || ""} onChange={e => setDeckName(e.target.value)}>
                  <option value="">请选择云端卡组</option>
                  {deckNames.map(name => <option key={name}>{name}</option>)}
                </SelectField>
              </label>
              <div className="flex flex-wrap gap-3">
                <RegistrationButton key={detail.id} tournament={detail} className={PRIMARY}
                  disabled={busy || detail.mine?.status === "disqualified" || time < detail.registrationOpensAt || time >= detail.registrationClosesAt || !deckNames.length}
                  onRegister={entryCode => mutate("register", { deckName: deckName || detail.mine?.deckName || "", entryCode })} />
                <button className={BUTTON} disabled={busy || !detail.mine || !["registered", "waitlist"].includes(detail.mine.status) || time < detail.registrationOpensAt || detail.mine.checkedIn} onClick={() => setCheckinOpen(true)}>{detail.mine?.checkedIn ? "已签到" : "签到"}</button>
              </div>
            </article>}

            <article className={CARD}>
              <header className={CARD_HEADER}>
                <div>
                  <h2 className="font-headline text-title-md text-on-surface">参赛名单</h2>
                  <p className="mt-0.5 text-label-sm text-on-surface-muted">共 {detail.entrants.length} 人 · 已签到 {detail.entrants.filter(e => e.checkedIn).length} 人</p>
                </div>
                <span className="shrink-0 font-mono text-mono-sm uppercase tracking-widest text-on-surface-muted">ENTRANTS</span>
              </header>
              {detail.entrants.length === 0
                ? <p className="rounded-[8px] border border-dashed border-outline bg-surface-background px-4 py-8 text-center text-body-sm text-on-surface-muted">还没有选手报名。</p>
                : <ul className="grid grid-cols-1 gap-2 @[640px]:grid-cols-2 @[1680px]:grid-cols-3">
                  {detail.entrants.map(entrant => <li key={entrant.account} className="min-w-0 rounded-[8px] border border-outline bg-surface-background p-3">
                    <div className="flex items-start justify-between gap-2">
                      <p className="min-w-0 break-words text-label-md text-on-surface">{person(entrant.account)}</p>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-label-sm ${entrant.checkedIn ? "bg-success/15 text-success" : "bg-surface-subtle text-on-surface-muted"}`}>{entrant.checkedIn ? "已签到" : "未签到"}</span>
                    </div>
                    <p className="mt-1 text-label-sm text-on-surface-muted">{STATUS[entrant.status]} · 领航 {entrant.leader || "开赛前隐藏"}</p>
                    {entrant.leaveReason && <p className="mt-2 break-words text-label-sm text-primary">退出或移出原因：{entrant.leaveReason}</p>}
                    {entrant.deckRaw && <details className="mt-1"><summary className="min-h-11 cursor-pointer py-3 text-label-sm text-primary">裁判查看锁定卡组</summary><pre className="max-h-48 overflow-auto whitespace-pre-wrap font-mono text-mono-sm text-on-surface">{entrant.deckRaw}</pre></details>}
                  </li>)}
                </ul>}
            </article>
          </div>

          <aside className="flex flex-col gap-5 @[1024px]:col-span-4">
            <EventOverview tournament={detail} />
            <EventReminders key={`${account}-${detail.id}`} tournament={detail} preview={previewMode} />
            {detail.mine && <article className={CARD}>
              <header className={CARD_HEADER}>
                <div>
                  <h2 className="font-headline text-title-md text-on-surface">我的参赛状态</h2>
                  <p className="mt-0.5 text-label-sm text-on-surface-muted">{STATUS[detail.mine.status]} · {detail.mine.checkedIn ? "已签到" : "未签到"}</p>
                </div>
                <span className="shrink-0 font-mono text-mono-sm uppercase tracking-widest text-on-surface-muted">ME</span>
              </header>
              <dl className="flex flex-col gap-2 text-label-sm">
                <div className="flex items-baseline justify-between gap-3"><dt className="text-on-surface-muted">参赛卡组</dt><dd className="break-all text-right text-mono-sm text-on-surface">{detail.mine.deckName || "未选择"}</dd></div>
                <div className="flex items-baseline justify-between gap-3"><dt className="text-on-surface-muted">信誉分</dt><dd className="font-mono text-mono-sm tabular-nums text-on-surface">{detail.reputation ?? 100}/100</dd></div>
              </dl>
              {detail.mine.leaveReason && <p className="break-words rounded-[8px] border border-primary/30 bg-primary-tint px-3 py-2 text-label-sm text-primary">退出或移出原因：{detail.mine.leaveReason}</p>}
              {["registered", "waitlist", "active"].includes(detail.mine.status) && ["approved", "swiss", "cut"].includes(detail.status) && <button className={BUTTON} disabled={busy} onClick={() => setWithdrawOpen(true)}>退出赛事</button>}
            </article>}

            <article className={CARD}>
              <header className={CARD_HEADER}>
                <div>
                  <h2 className="font-headline text-title-md text-on-surface">赛事信誉</h2>
                  <p className="mt-0.5 font-mono text-mono-sm tabular-nums text-on-surface-muted">{detail.reputation ?? 100} / 100</p>
                </div>
                <span className="shrink-0 font-mono text-mono-sm uppercase tracking-widest text-on-surface-muted">REP</span>
              </header>
              <div role="progressbar" aria-label="赛事信誉" aria-valuenow={detail.reputation ?? 100} aria-valuemin={0} aria-valuemax={100} className="h-1.5 w-full overflow-hidden rounded-full bg-outline/60">
                <span className="block h-full rounded-full bg-primary" style={{ width: `${Math.max(0, Math.min(100, detail.reputation ?? 100))}%` }} />
              </div>
              <p className="text-body-sm leading-6 text-on-surface-muted">初始100分。签到后主动退赛或由工作人员代办退赛，每次扣15分，最低0分；正常完成一场有实际胜负对局的赛事加5分，最高100分。未签到退赛、举办者单方面移出不扣分。当前信誉分不限制报名。</p>
              {!!detail.reputationHistory?.length && <details>
                <summary className="min-h-11 cursor-pointer py-3 text-label-sm text-primary">最近信誉明细</summary>
                <ul className="flex flex-col gap-2">{detail.reputationHistory.map((entry, i) => <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-outline pt-2 text-label-sm text-on-surface-muted"><span className="min-w-0 break-words">{entry.reason}</span><span className="shrink-0 font-mono tabular-nums">{entry.delta > 0 ? "+" : ""}{entry.delta} · {entry.score}</span></li>)}</ul>
              </details>}
            </article>
          </aside>
        </div>}

        {section === "rounds" && <div className="flex flex-col gap-4">
          {detail.rounds.length === 0 && <p className="rounded-[12px] border border-dashed border-outline-strong bg-surface px-5 py-10 text-center text-body-sm text-on-surface-muted">等待赛事管理员开启首轮。</p>}
          {detail.rounds.map(round => <details key={round.number} open={round.number === current?.number} className="rounded-[12px] border border-outline bg-surface shadow-sm">
            <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-2 px-4 py-3">
              <span className="text-title-md text-on-surface">{isTournamentFinal(round) ? "决赛" : `${round.stage === "swiss" ? "瑞士轮" : "淘汰赛"}第${round.number}轮`}</span>
              <span className="flex flex-wrap items-center gap-2 font-mono text-mono-sm text-on-surface-muted"><span>{STATUS[round.status]}</span><span aria-hidden="true" className="text-outline-strong">·</span><span className="tabular-nums">{round.tables.filter(m => m.confirmed).length}/{round.tables.length} 桌已确认</span></span>
            </summary>
            <div className="grid gap-3 border-t border-outline p-4 @[1024px]:grid-cols-2 @[1800px]:grid-cols-3">
              {round.tables.map(table => <article key={table.id} className="min-w-0 rounded-[8px] border border-outline bg-surface-background p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-mono text-mono-sm text-primary">第{table.number}桌</p>
                  <span className="rounded-full bg-surface px-2 py-0.5 text-label-sm text-on-surface-muted">{STATUS[table.status]}</span>
                </div>
                <div className="mt-2 flex flex-col gap-1">
                  <p className="flex items-baseline justify-between gap-2 break-words text-label-md text-on-surface"><span className="text-label-sm text-on-surface-muted">甲方</span><span className="text-right">{person(table.player0)}{table.seated0 && <span className="ml-1 text-success">✓</span>}</span></p>
                  <p className="flex items-baseline justify-between gap-2 break-words text-label-md text-on-surface"><span className="text-label-sm text-on-surface-muted">乙方</span><span className="text-right">{person(table.player1)}{table.seated1 && <span className="ml-1 text-success">✓</span>}</span></p>
                </div>
                <SeriesScore table={table} bestOf={detail.bestOf} />
                <p className="mt-2 border-t border-outline pt-2 font-mono text-mono-sm tabular-nums text-on-surface-muted">{table.confirmed ? OUTCOME[table.outcome || ""] : tableClockLabel(round, table, time)}</p>
                {table.reason && <p className="mt-1 text-label-sm leading-5 text-on-surface-muted">{table.reason}</p>}
                {table.status === "playing" && table.roomId && table.player0 !== account && table.player1 !== account && <button className={`${BUTTON} mt-3 w-full`} onClick={() => HomeRequest.spectateRoom(table.roomId!, 0, undefined, detail.id)}>观战本桌（隐藏手牌）</button>}
                {(detail.canHost || detail.canManage) && table.roomId && table.player0 && table.player1 && ["finished", "manual"].includes(table.status) &&
                  <TournamentReplayActions key={account} tournamentId={detail.id} table={table} />}
                {round.number === current?.number && (table.player0 === account || table.player1 === account) && ["swiss", "cut"].includes(detail.status) && <AppealForm busy={busy} onSubmit={reason => mutate("appeal", { tableId: table.id, reason })} />}
              </article>)}
            </div>
          </details>)}
        </div>}

        {section === "standings" && <div className="-mx-3 overflow-x-auto overscroll-x-contain rounded-[12px] border border-outline bg-surface shadow-sm [-webkit-overflow-scrolling:touch] @[640px]:mx-0">
          <table className="w-full min-w-[560px] text-left">
            <caption className="sr-only">{detail.swissRounds === 0 ? "淘汰赛排名" : "赛事积分榜"}</caption>
            <thead className="border-b border-outline bg-surface-background text-label-sm text-on-surface-muted">
              <tr>{(detail.swissRounds === 0 ? ["名次", "玩家", "胜/负", "轮空"] : ["排名", "玩家", "积分", "胜/负", "轮空", "对手胜率", "对手的对手"]).map(label => <th key={label} scope="col" className="px-3 py-2.5 font-semibold">{label}</th>)}</tr>
            </thead>
            <tbody>
              {detail.standings.length === 0
                ? <tr><td colSpan={detail.swissRounds === 0 ? 4 : 7} className="px-3 py-10 text-center text-body-sm text-on-surface-muted">暂无排名数据。</td></tr>
                : detail.standings.map(player => <tr key={player.account} className="border-b border-outline/70 last:border-0 hover:bg-surface-background">
                  <td className="px-3 py-2.5 font-mono text-mono-md tabular-nums text-on-surface-muted">{player.placement ?? (detail.swissRounds === 0 ? "待定" : player.rank)}</td>
                  <td className="max-w-44 break-words px-3 py-2.5 text-label-md text-on-surface">{person(player.account)}{["withdrawn", "disqualified", "eliminated"].includes(player.status) && <span className="ml-1.5 text-label-sm text-on-surface-muted">{STATUS[player.status]}</span>}</td>
                  {detail.swissRounds > 0 && <td className="px-3 py-2.5 font-mono text-mono-md font-bold tabular-nums text-primary">{player.points}</td>}
                  <td className="px-3 py-2.5 font-mono text-mono-sm tabular-nums text-on-surface">{player.wins}/{player.losses}</td>
                  <td className="px-3 py-2.5 font-mono text-mono-sm tabular-nums text-on-surface-muted">{player.byes}</td>
                  {detail.swissRounds > 0 && <td className="px-3 py-2.5 font-mono text-mono-sm tabular-nums text-on-surface-muted">{(player.omw * 100).toFixed(2)}%</td>}
                  {detail.swissRounds > 0 && <td className="px-3 py-2.5 font-mono text-mono-sm tabular-nums text-on-surface-muted">{(player.oomw * 100).toFixed(2)}%</td>}
                </tr>)}
            </tbody>
          </table>
        </div>}

        {section === "manage" && <div className="grid grid-cols-1 items-start gap-5 @[1024px]:grid-cols-12">
          <div className="flex flex-col gap-5 @[1024px]:col-span-8">
            {detail.canReview && detail.status === "pending" && <ReviewForm tournament={detail} busy={busy} onReview={(action, values) => mutate(action, values)} />}
            {(detail.canManage || detail.canHost && !current) && ["approved", "swiss", "cut"].includes(detail.status) && <RoundControls tournament={detail} busy={busy} onOpen={values => current ? mutate("openRound", values) : (setStartConfirmation(detail), Promise.resolve())} onEnd={() => void prepareEnd()} />}
            {(detail.canHost || detail.canManage) && detail.status === "approved" && !current &&
              <EventSchedule tournament={detail} busy={busy} now={time} onChange={autoStart => mutate("scheduleStart", { autoStart })} />}
            {(detail.canHost || detail.canManage) && detail.status === "approved" && !current && <RescheduleForm key={`${detail.id}-${detail.startsAt}-${detail.registrationClosesAt}`} tournament={detail} busy={busy} onSubmit={values => mutate("reschedule", values)} />}
            {detail.canManage && current?.status === "live" && ["swiss", "cut"].includes(detail.status) && <section data-tournament-table-management className="flex flex-col gap-4 rounded-[12px] border border-primary/40 bg-surface p-5 shadow-sm">
              <header className={CARD_HEADER}><div><h2 className="font-headline text-title-md text-on-surface">单桌计时与人工判定</h2><p className="mt-0.5 text-label-sm text-on-surface-muted">到时仅提醒，比赛继续</p></div></header>
              <p className="text-body-sm leading-6 text-on-surface-muted">可单独调整本桌剩余时间、设为不限时，或填写原因人工判定胜负与双败。</p>
              {current.tables.filter(table => !table.confirmed && table.player1).map(table => <div key={table.id} data-tournament-table-controls={table.id} className="min-w-0 space-y-3 rounded-[8px] border border-outline bg-surface-background p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="break-words text-label-md text-on-surface">第{table.number}桌　{person(table.player0)} 对 {person(table.player1)}</p>
                  <p className="font-mono text-mono-sm tabular-nums text-primary">{tableClockLabel(current, table, time)}</p>
                  <SeriesScore table={table} bestOf={detail.bestOf} />
                </div>
                <TableTimeEditor key={`${table.id}-${table.timeLimitMs}-${table.deadlineAt}`} round={current} table={table} now={time} busy={busy || table.player0 === account || table.player1 === account} onSubmit={(remainingSeconds, reason) => mutate("adjustTableTime", { tableId: table.id, remainingSeconds, reason })} />
                <details><summary className="min-h-11 cursor-pointer py-3 text-label-sm text-primary">人工判定第{table.number}桌结果</summary><ResultEditor table={table} stage={current.stage} label={<>第{table.number}桌人工判定</>} labelText={`第${table.number}桌`} busy={busy || table.player0 === account || table.player1 === account} mode="adjudicate" onSubmit={(outcome, reason) => mutate("adjudicate", { tableId: table.id, outcome, reason })} /></details>
              </div>)}
            </section>}
            {(detail.canHost || detail.canManage) && ["approved", "swiss", "cut"].includes(detail.status) && <section className="flex flex-col gap-4 rounded-[12px] border border-outline bg-surface p-5 shadow-sm">
              <header className={CARD_HEADER}><div><h2 className="font-headline text-title-md text-on-surface">参赛名单管理</h2><p className="mt-0.5 text-label-sm text-on-surface-muted">移出须填写原因</p></div></header>
              <p className="text-body-sm leading-6 text-on-surface-muted">选手可查看原因；代办退赛会按签到状态扣信誉分。已完成的战绩保留，未完成的本桌判对手胜；主动结束轮次后仍须逐桌确认。</p>
              <ul className="flex flex-col gap-2">{detail.entrants.filter(e => ["registered", "waitlist", "active"].includes(e.status)).map(e => <li key={e.account} className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-outline bg-surface-background p-3"><p className="min-w-0 break-words text-label-md text-on-surface">{person(e.account)} <span className="text-label-sm text-on-surface-muted">· {STATUS[e.status]}</span></p><button className={BUTTON} disabled={busy || e.account.toLowerCase() === account.toLowerCase()} onClick={() => { setRemovalReason(""); setAsWithdrawal(false); setRemoval({ account: e.account, revision: detail.revision }); }}>移出或代办退赛</button></li>)}</ul>
            </section>}
            {detail.canManage && current?.status === "manual" && <section className="flex flex-col gap-4 rounded-[12px] border border-primary/40 bg-surface p-5 shadow-sm">
              <header className={CARD_HEADER}><div><h2 className="font-headline text-title-md text-on-surface">逐桌手动结算</h2><p className="mt-0.5 font-mono text-mono-sm tabular-nums text-on-surface-muted">已确认 {current.tables.filter(m => m.confirmed).length}/{current.tables.length} 桌</p></div></header>
              <p className="text-body-sm text-on-surface-muted">包括已自然结束的桌，也需要逐桌确认。</p>
              {current.tables.map(table => <ResultEditor key={table.id} table={table} stage={current.stage} label={<>第{table.number}桌　{person(table.player0)} 对 {person(table.player1)}</>} labelText={`第${table.number}桌`} busy={busy} mode="settle" onSubmit={(outcome, reason) => mutate("settle", { tableId: table.id, outcome, reason })} />)}
            </section>}
            {detail.canJudge && current && ["swiss", "cut"].includes(detail.status) && current.tables.some(m => m.confirmed || m.status === "blocked") && <details className="rounded-[12px] border border-outline bg-surface p-4 shadow-sm"><summary className="min-h-11 cursor-pointer py-2 text-title-md text-on-surface">本轮结果裁定与改判</summary><div className="mt-2 flex flex-col gap-3">{current.tables.filter(m => m.confirmed || m.status === "blocked").map(table => <ResultEditor key={table.id} table={table} stage={current.stage} label={<>第{table.number}桌　{person(table.player0)} 对 {person(table.player1)}</>} labelText={`第${table.number}桌`} busy={busy} mode="correct" onSubmit={(outcome, reason) => mutate("correct", { tableId: table.id, outcome, reason })} />)}</div></details>}
            {detail.canJudge && detail.appeals.length > 0 && <section className="flex flex-col gap-3 rounded-[12px] border border-outline bg-surface p-5 shadow-sm"><h2 className="font-headline text-title-md text-on-surface">申诉与裁定</h2>{detail.appeals.map(appeal => <AppealResolution key={appeal.id} appeal={appeal} player={person(appeal.account)} busy={busy} onSubmit={reason => mutate("resolveAppeal", { appealId: appeal.id, reason })} />)}</section>}
          </div>

          <aside className="flex flex-col gap-5 @[1024px]:col-span-4">
            {detail.canEdit && <button className={BUTTON} disabled={busy} onClick={() => { setEditing(true); setFormOpen(true); }}>修改申请并重新审核</button>}
            {(detail.canHost || detail.canManage || detail.canEdit) && <AnnouncementForm initial={detail.announcement} busy={busy} onSubmit={announcement => mutate("announce", { announcement })} />}
            {(detail.canHost || detail.canEdit || detail.canManage) && !["completed", "cancelled"].includes(detail.status) && <CancelForm busy={busy} onSubmit={reason => mutate("cancel", { reason })} />}
            {detail.canReview && ["completed", "cancelled"].includes(detail.status) && <ArchiveForm key={`${detail.id}-${detail.archivedAt}`} archived={detail.archivedAt != null} busy={busy} onSubmit={reason => mutate(detail.archivedAt == null ? "archive" : "restoreArchive", { reason })} />}
            {detail.audit.length > 0 && <details className="rounded-[12px] border border-outline bg-surface p-4 shadow-sm"><summary className="min-h-11 cursor-pointer py-2 text-title-md text-on-surface">最近操作记录</summary><ol className="mt-3 flex flex-col gap-3 text-label-sm text-on-surface-muted">{[...detail.audit].reverse().map((entry, i) => <li key={`${entry.at}-${i}`} className="break-words border-t border-outline pt-2 first:border-0 first:pt-0"><span className="font-mono tabular-nums text-on-surface">{stamp(entry.at)}</span> · {person(entry.actor)} · {ACTION[entry.action] || entry.action} {entry.detail}</li>)}</ol></details>}
          </aside>
        </div>}
    </PageShell>
    </>}

    <Modal open={formOpen} onClose={busy ? undefined : () => setFormOpen(false)} eyebrow="TOURNAMENTS · HOST" title={editing ? "修改赛事并重新提交审核" : "申请举办赛事"} size="w900" mobileSheet
      footer={<>
        <button type="button" className={BUTTON} disabled={busy} onClick={() => setFormOpen(false)}>取消</button>
        <button type="submit" form={applicationFormId} className={PRIMARY} disabled={busy}>{busy ? "正在提交…" : "提交申请"}</button>
      </>}
    >
      {formOpen && <ApplicationForm formId={applicationFormId} initial={editing ? detail : null} account={account} onSubmit={async values => { const response = await mutate(editing ? "edit" : "apply", values); if (response) { setFormOpen(false); setSection("manage"); } }} />}
    </Modal>
    <Modal open={!!endConfirmation} onClose={busy ? undefined : () => setEndConfirmation(null)} title="确认结束当前瑞士轮" size="md" mobileSheet>
      {endConfirmation && <div className="space-y-4"><p className="text-sm leading-6 text-primary">即将结束第{endConfirmation.tournament.rounds.at(-1)?.number}轮。进行中{endConfirmation.tournament.rounds.at(-1)?.tables.filter(m => ["playing", "starting"].includes(m.status)).length}桌，未开赛{endConfirmation.tournament.rounds.at(-1)?.tables.filter(m => ["waiting", "blocked"].includes(m.status)).length}桌，共{endConfirmation.tournament.rounds.at(-1)?.tables.length}桌。</p><p className="text-sm leading-6 text-on-surface-muted">确认后立即停止本轮对局，每桌都需要手动结算。全部结果确认后，才能开启下一轮。</p><label className="block text-sm">结束原因<textarea className={`${INPUT} mt-2 min-h-24`} value={endReason} maxLength={500} onChange={e => setEndReason(e.target.value)} /></label><div className="grid grid-cols-2 gap-3"><button className={BUTTON} disabled={busy} onClick={() => setEndConfirmation(null)}>继续本轮</button><button className={`${BUTTON} border-error/40 bg-error/10 text-error`} disabled={busy || !endReason.trim()} onClick={async () => { const response = await mutate("endRound", { revision: endConfirmation.tournament.revision, confirmationToken: endConfirmation.token, reason: endReason }); if (response) { setEndConfirmation(null); setSection("manage"); } }}>结束并手动结算</button></div></div>}
    </Modal>
    <Modal open={checkinOpen} onClose={busy ? undefined : () => setCheckinOpen(false)} title="确认赛事签到" size="md" mobileSheet>
      <div className="space-y-4"><p className="text-sm leading-7 text-primary">签到后仍可退出，但每次退赛会扣15信誉分，最低0分；候补签到也适用。请确认能够参加比赛。</p><p className="text-sm leading-6 text-on-surface-muted">报名截止前仍可更新参赛卡组，更新不会撤销签到。提前开赛后立即锁定卡组。赛事中会在姓名旁展示绑定QQ，方便群内联系。</p><div className="grid grid-cols-1 gap-3 @[640px]:grid-cols-2"><button className={BUTTON} disabled={busy} onClick={() => setCheckinOpen(false)}>暂不签到</button><button className={PRIMARY} disabled={busy || detail?.mine?.checkedIn || detail?.status !== "approved" || !detail.mine || !["registered", "waitlist"].includes(detail.mine.status)} onClick={async () => { if (await mutate("checkin", { confirmCheckin: true })) setCheckinOpen(false); }}>我已了解，确认签到</button></div></div>
    </Modal>
    <Modal open={withdrawOpen} onClose={busy ? undefined : () => setWithdrawOpen(false)} title="确认退出赛事" size="sm" mobileSheet><div className="space-y-4"><p className="text-sm leading-6 text-primary">{detail?.mine?.checkedIn ? `你已签到，本次退赛扣15信誉分：${detail.reputation ?? 100} → ${Math.max(0, (detail.reputation ?? 100) - 15)}分。` : "你尚未签到，本次退出不扣信誉分。"}</p><p className="text-sm leading-6">开赛后退出将保留战绩，本桌尚未结束时判对手胜。已主动结束的轮次仍由管理员逐桌确认。</p><div className="grid grid-cols-1 gap-3 @[640px]:grid-cols-2"><button className={BUTTON} disabled={busy} onClick={() => setWithdrawOpen(false)}>继续参赛</button><button className={BUTTON} disabled={busy} onClick={async () => { if (await mutate("withdraw", { confirmWithdrawal: true })) setWithdrawOpen(false); }}>确认退赛</button></div></div></Modal>
    <Modal open={!!startConfirmation} onClose={busy ? undefined : () => setStartConfirmation(null)} title="确认立即开赛" size="md" mobileSheet>{startConfirmation && <div className="space-y-4"><p className="text-sm leading-7 text-primary">当前有效签到{signedCount(startConfirmation)}/{startConfirmation.capacity}人 · BO{startConfirmation.bestOf ?? 1}</p>
      <p className="text-sm leading-6">{startConfirmation.swissRounds === 0
        ? `纯单败，共${Math.log2(startSchedule(startConfirmation).cut)}轮，首轮${startSchedule(startConfirmation).cut - signedCount(startConfirmation)}人轮空晋级。`
        : `进行${startSchedule(startConfirmation).rounds}轮瑞士轮，${tournamentCutLabel(startSchedule(startConfirmation).cut)}。奇数人数自动轮空胜1分。`}</p>
      <p className="text-sm leading-6">确认后立即关闭报名和签到，锁定参赛卡组并公布首轮对阵。只纳入已签到正选及依序递补的已签到候补。</p>
      <div className="grid grid-cols-1 gap-3 @[640px]:grid-cols-2"><button className={BUTTON} disabled={busy} onClick={() => setStartConfirmation(null)}>暂不开赛</button><button className={PRIMARY} disabled={busy || signedCount(startConfirmation) < 2} onClick={async () => { if (await mutate("openRound", { revision: startConfirmation.revision, confirmStart: true })) setStartConfirmation(null); }}>确认开赛并锁定名单</button></div></div>}</Modal>
    <Modal open={!!removal} onClose={busy ? undefined : () => setRemoval(null)} title="确认调整参赛资格" size="md" mobileSheet>{removal && <div className="space-y-4"><p className="break-words text-sm">选手：{person(removal.account)}</p><label className="block text-sm">处理方式<SelectField wrapperClassName="mt-2" className={INPUT} value={asWithdrawal ? "withdraw" : "remove"} onChange={e => setAsWithdrawal(e.target.value === "withdraw")}><option value="remove">举办者移出（不自动扣信誉分）</option><option value="withdraw">选手申请，由工作人员代办退赛</option></SelectField></label><p className="text-sm leading-6 text-primary">{asWithdrawal ? "仅在选手明确要求退赛时代办；已签到者扣15信誉分，未签到者不扣。" : "移出后不能重新报名；原因会展示给选手，并保留操作记录。"} 未完成的对局判对手胜，人工结算阶段仍需逐桌确认。</p><label className="block text-sm">移出或退赛原因<textarea className={`${INPUT} mt-2 min-h-24`} maxLength={500} value={removalReason} onChange={e => setRemovalReason(e.target.value)} /></label><div className="grid grid-cols-1 gap-3 @[640px]:grid-cols-2"><button className={BUTTON} disabled={busy} onClick={() => setRemoval(null)}>保留参赛资格</button><button className={`${BUTTON} border-error/40 text-error`} disabled={busy || !removalReason.trim()} onClick={async () => { if (await mutate("removeEntrant", { targetAccount: removal.account, revision: removal.revision, reason: removalReason, withdrawEntrant: asWithdrawal, confirmWithdrawal: asWithdrawal })) setRemoval(null); }}>确认处理参赛资格</button></div></div>}</Modal>
  </section>;
}

function tournamentStatusStyle(status: string): CSSProperties {
  const meta = tournamentStatusMeta(status);
  return {
    "--tournament-status-accent": meta.accent,
    "--tournament-status-soft": meta.soft,
    "--tournament-status-strong": meta.strong,
  } as CSSProperties;
}

function StatusBadge({ status, compact = false }: { status: string; compact?: boolean }) {  const meta = tournamentStatusMeta(status);
  return <span className={`tournament-status-badge${compact ? " tournament-status-badge--compact" : ""}`} style={tournamentStatusStyle(status)}>
    <span className="tournament-status-badge__dot" aria-hidden="true" />{meta.label}
  </span>;
}

function TournamentSummaryCard({ item, onChoose }: { item: TournamentSummary; onChoose: (id: string) => void }) {
  const meta = tournamentStatusMeta(item.status);
  const filled = Math.min(1, item.capacity > 0 ? item.registered / item.capacity : 0);
  const mine = item.mine || item.canManage;
  return <article data-tournament-status={item.status} className="tournament-status-card group min-w-0" style={tournamentStatusStyle(item.status)}>
    <div className="tournament-status-card__content flex h-full flex-col gap-4">
      <header className="flex flex-col gap-2">
        <div className="flex items-start justify-between gap-3">
          <h2 className="min-w-0 break-words font-headline text-title-md leading-6 text-on-surface">{item.name}</h2>
          <StatusBadge status={item.status} />
        </div>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-body-sm text-on-surface-muted">
          <TournamentPlayerName name={item.ownerName} qq={item.ownerQq ?? null} />
          <span aria-hidden="true" className="text-outline-strong">·</span>
          <span>{item.format === "standard" ? "标准卡池" : "超限卡池"}</span>
          <span className="font-bold text-primary">{item.swissRounds === 0 ? "纯单败 · " : ""}BO{item.bestOf ?? 1}</span>
          {item.requiresCode && <span className="text-label-sm text-primary">口令赛</span>}
          {item.autoStart && item.status === "approved" && <span className="text-label-sm text-primary">定时开赛</span>}
          {mine && <span className="rounded-[4px] border border-primary/40 bg-primary-tint px-1.5 py-0.5 text-label-sm text-primary">我的赛事</span>}
        </p>
      </header>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 border-t border-outline/70 pt-3">
        <div className="min-w-0">
          <dt className="text-label-sm text-on-surface-muted">开赛时间</dt>
          <dd className="font-mono text-mono-sm tabular-nums text-on-surface">{stamp(item.startsAt)}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-label-sm text-on-surface-muted">报名 / 上限</dt>
          <dd className="font-mono text-mono-sm tabular-nums text-on-surface">{item.registered}<span className="text-on-surface-muted"> / {item.capacity}</span></dd>
        </div>
      </dl>

      <div className="flex flex-col gap-2">
        <div role="progressbar" aria-label={`${item.name} 报名进度`} aria-valuenow={item.registered} aria-valuemin={0} aria-valuemax={item.capacity}
          aria-valuetext={`${item.registered} / ${item.capacity} 人`}
          className="h-1.5 w-full overflow-hidden rounded-full bg-outline/60">
          <span className="block h-full rounded-full transition-[width] duration-card-lift" style={{ width: `${filled * 100}%`, background: meta.accent }} />
        </div>
        <p className="flex items-center justify-between gap-2 text-label-sm text-on-surface-muted">
          <span className="inline-flex min-w-0 items-center gap-1.5"><Users aria-hidden="true" className="size-3.5 shrink-0" />{filled >= 1 ? "名额已满" : `剩余 ${Math.max(0, item.capacity - item.registered)} 个名额`}</span>
          <span className="shrink-0 font-mono tabular-nums">{Math.round(filled * 100)}%</span>
        </p>
      </div>

      <button type="button" onClick={() => onChoose(item.id)}
        className="mt-auto inline-flex min-h-11 w-full items-center justify-between gap-2 rounded-[8px] border border-outline bg-surface px-3.5 text-label-md text-on-surface shadow-sm transition-colors duration-state-change hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
        查看详情
        <ArrowRight aria-hidden="true" className="size-4 transition-transform duration-card-lift group-hover:translate-x-0.5" />
      </button>
    </div>
  </article>;
}

function ApplicationForm({ formId, initial, account, onSubmit }: { formId: string; initial: TournamentDetail | null; account: string; onSubmit: (values: Record<string, unknown>) => Promise<void> }) {
  const [capacity, setCapacity] = useState(initial?.capacity || 8);
  const recommended = recommendedTournamentSchedule(capacity);
  const [singleElimination, setSingleElimination] = useState(initial?.swissRounds === 0);
  const [bestOf, setBestOf] = useState(initial?.bestOf ?? 1);
  const [swissRounds, setSwissRounds] = useState(initial?.swissRounds || recommended.rounds);
  const [cutSize, setCutSize] = useState(singleElimination ? recommended.cut : initial?.configuredCutSize ?? initial?.cutSize ?? recommended.cut);
  const [error, setError] = useState("");
  const start = Date.now() + 7_200_000;
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    let data: Record<string, unknown>;
    try { data = eventApplication(Object.fromEntries(new FormData(event.currentTarget))); }
    catch (err) { setError((err as Error).message); return; }
    const opens = new Date(String(data.registrationOpensAt)).getTime(); const closes = new Date(String(data.registrationClosesAt)).getTime(); const starts = new Date(String(data.startsAt)).getTime();
    if (![opens, closes, starts].every(Number.isFinite) || opens >= closes || closes > starts - 300_000) { setError("请检查时间，报名截止须早于开赛至少5分钟。"); return; }
    setError("");
    await onSubmit({ ...data, capacity, bestOf, swissRounds: singleElimination ? 0 : swissRounds, cutSize: singleElimination ? null : cutSize, managers: accountList(String(data.managers)), judges: accountList(String(data.judges)), registrationOpensAt: opens, registrationClosesAt: closes, startsAt: starts });
  };
  return <form id={formId} onSubmit={submit} className="flex flex-col gap-5">
    <div className="flex flex-col gap-4">
      <p className="font-mono text-mono-sm uppercase tracking-widest text-on-surface-muted">基本信息</p>
      <label className="block text-label-sm text-on-surface-muted">赛事名称<input className={`${INPUT} mt-1.5`} name="name" maxLength={60} required defaultValue={initial?.name} /></label>
      <div className="grid gap-4 @[640px]:grid-cols-2">
        <label className="block text-label-sm text-on-surface-muted">人数规格<SelectField wrapperClassName="mt-1.5" className={INPUT} name="capacity" value={capacity} onChange={e => { const next = Number(e.target.value); const schedule = recommendedTournamentSchedule(next); setCapacity(next); setSwissRounds(schedule.rounds); setCutSize(schedule.cut); }}>{TOURNAMENT_CAPACITIES.map(n => { const schedule = recommendedTournamentSchedule(n); return <option key={n} value={n}>{n}人{!singleElimination && `（推荐${schedule.rounds}轮 / ${schedule.cut}人出轮）`}</option>; })}</SelectField></label>
        <label className="block text-label-sm text-on-surface-muted">参赛卡池<SelectField wrapperClassName="mt-1.5" className={INPUT} name="format" defaultValue={initial?.format || "standard"}><option value="standard">平台标准</option><option value="wild">平台超限</option></SelectField></label>
      </div>
      <div className="grid gap-4 @[640px]:grid-cols-2">
        <label className="block text-label-sm text-on-surface-muted">比赛赛制<SelectField wrapperClassName="mt-1.5" className={INPUT} value={singleElimination ? "cut" : "swiss"} onChange={e => setSingleElimination(e.target.value === "cut")}>
          <option value="swiss">瑞士轮 · 按排名出轮</option><option value="cut">纯单败 · 直接淘汰赛</option>
        </SelectField></label>
        <label className="block text-label-sm text-on-surface-muted">每桌局制<SelectField wrapperClassName="mt-1.5" className={INPUT} name="bestOf" value={bestOf} onChange={e => setBestOf(Number(e.target.value))}>
          <option value={1}>BO1 · 一局定胜负</option><option value={3}>BO3 · 三局两胜</option>
        </SelectField></label>
        {!singleElimination && <>
        <label className="block text-label-sm text-on-surface-muted">瑞士轮轮次<SelectField wrapperClassName="mt-1.5" className={INPUT} name="swissRounds" value={swissRounds} onChange={e => setSwissRounds(Number(e.target.value))}>{TOURNAMENT_SWISS_ROUNDS.map(n => <option key={n} value={n}>{n}轮{n === recommended.rounds ? "（推荐）" : ""}</option>)}</SelectField></label>
        <label className="block text-label-sm text-on-surface-muted">出轮人数<SelectField wrapperClassName="mt-1.5" className={INPUT} name="cutSize" value={cutSize} onChange={e => setCutSize(Number(e.target.value))}>{TOURNAMENT_CUT_SIZES.map(n => <option key={n} value={n} disabled={n > capacity}>{n}人{n === recommended.cut ? "（推荐）" : ""}{n > capacity ? "（超过人数上限）" : ""}</option>)}</SelectField></label>
        </>}
      </div>
      <p className="rounded-[8px] border border-primary/30 bg-primary-tint px-3 py-2 text-label-sm leading-5 text-primary">
        {tournamentFormatLabel(singleElimination ? 0 : swissRounds, cutSize, bestOf)}。{tournamentSeriesRules(bestOf)}
      </p>
      <p className="text-label-sm leading-5 text-on-surface-muted">至少2人签到即可开赛。决赛默认不限时，其余每桌默认30分钟，超时由管理员处理。
        {singleElimination ? "选手直接进入淘汰赛，首轮按签到人数补齐空签，轮空直接晋级。" : "签到不足时出轮人数按实际人数缩减。无法避免重复交手时需裁判确认。"}
      </p>
    </div>

    <div className="flex flex-col gap-4 border-t border-outline pt-4">
      <p className="font-mono text-mono-sm uppercase tracking-widest text-on-surface-muted">时间安排</p>
      <div className="grid gap-4 @[640px]:grid-cols-3">
        {[["registrationOpensAt", "开放报名", initial?.registrationOpensAt ?? Date.now()], ["registrationClosesAt", "报名截止", initial?.registrationClosesAt ?? start - 600_000], ["startsAt", "正式开赛", initial?.startsAt ?? start]].map(([name, label, value]) => <label key={String(name)} className="block min-w-0 text-label-sm text-on-surface-muted">{label}<input className={`${INPUT} mt-1.5`} type="datetime-local" name={String(name)} required defaultValue={localInput(Number(value))} /></label>)}
      </div>
    </div>

    <EventFields initial={initial} />
    <div className="flex flex-col gap-4 border-t border-outline pt-4">
      <p className="font-mono text-mono-sm uppercase tracking-widest text-on-surface-muted">人员与说明</p>
      <div className="grid gap-4 @[640px]:grid-cols-2">
        <label className="block text-label-sm text-on-surface-muted">赛事管理员账号<input className={`${INPUT} mt-1.5`} name="managers" required defaultValue={initial?.managers.join("，") || account} placeholder="多个账号以逗号分隔" /></label>
        <label className="block text-label-sm text-on-surface-muted">裁判账号<input className={`${INPUT} mt-1.5`} name="judges" defaultValue={initial?.judges.join("，")} placeholder="可选，多个账号以逗号分隔" /></label>
      </div>
      <p className="text-label-sm leading-5 text-on-surface-muted">管理人员与裁判不参加自己管理的赛事。若举办者需要参赛，请指定其他账号管理。</p>
      <label className="block text-label-sm text-on-surface-muted">赛事简介<textarea className={`${INPUT} mt-1.5 min-h-24`} name="description" maxLength={4000} defaultValue={initial?.description} /></label>
      <label className="block text-label-sm text-on-surface-muted">奖励说明<textarea className={`${INPUT} mt-1.5 min-h-20`} name="rewards" maxLength={1000} defaultValue={initial?.rewards} /></label>
    </div>
    {error && <p role="alert" className="rounded-[8px] border border-error/40 bg-error/10 px-3 py-2 text-label-sm text-error">{error}</p>}
  </form>;
}

function TournamentReplayActions({ tournamentId, table }: { tournamentId: string; table: TournamentTable }) {
  const games = table.games ?? [];
  const hasExtraRoom = games.at(-1)?.roomId !== table.roomId;
  const [gameNumber, setGameNumber] = useState(hasExtraRoom ? 0 : games.length);
  const router = useRouter();
  const [pending, setPending] = useState<"watch" | "download" | null>(null);
  const [message, setMessage] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const open = async (action: "watch" | "download") => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(action);
    setMessage("");
    try {
      const { replay } = await requestTournament("replay", { id: tournamentId, tableId: table.id, gameNumber: gameNumber || undefined }, controller.signal);
      if (controller.signal.aborted) return;
      if (!replay) throw new Error("未收到本桌录像，请稍后重试。");
      if (action === "download") {
        const document = validateReplayDocument(replay);
        downloadReplayFile(serializeReplayDocument(document), document.meta);
        setMessage("已发起录像下载。");
      } else {
        const imported = await importReplayDocument(replay);
        if (!controller.signal.aborted) router.push(`/replay/${encodeURIComponent(imported.id)}`);
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setMessage(error instanceof ReplayFileError || (error instanceof Error && !(error instanceof DOMException))
          ? error.message
          : "无法读取录像，请确认浏览器允许本地存储后重试。");
      }
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setPending(null);
    }
  };

  return <div className="mt-3 space-y-2">
    {games.length + Number(hasExtraRoom) > 1 && <SelectField className={INPUT} aria-label={`第${table.number}桌录像局次`}
      disabled={pending !== null} value={gameNumber} onChange={event => { setGameNumber(Number(event.target.value)); setMessage(""); }}>
      {games.map((game, index) => <option key={game.roomId} value={index + 1}>第{index + 1}局 · {game.outcome === "draw" ? "平局" : OUTCOME[game.outcome]}</option>)}
      {hasExtraRoom && <option value={0}>最后一局 · 人工处理</option>}
    </SelectField>}
    <div className="flex flex-wrap gap-2" aria-busy={pending !== null}>
      <button type="button" className={BUTTON} disabled={pending !== null} onClick={() => void open("watch")}>
        {pending === "watch" ? "读取中…" : "观看回放"}
      </button>
      <button type="button" className={BUTTON} disabled={pending !== null} onClick={() => void open("download")}>
        {pending === "download" ? "读取中…" : "下载录像"}
      </button>
    </div>
    {message && <p role="status" className="break-words text-body-sm text-on-surface-muted">{message}</p>}
  </div>;
}

function RoundControls({ tournament: t, busy, onOpen, onEnd }: { tournament: TournamentDetail; busy: boolean; onOpen: (values: Record<string, unknown>) => Promise<unknown>; onEnd: () => void }) {
  const current = t.rounds.at(-1);
  const pending = current?.tables.filter(m => !m.confirmed).length || 0;
  const appeals = t.appeals.filter(a => a.status === "open").length;
  const [allowRepeat, setAllowRepeat] = useState(false); const [reason, setReason] = useState("");
  const ready = (!current ? signedCount(t) >= 2 : current.status === "settled") && !pending && !appeals;
  return <section className={CARD}>
    <header className={CARD_HEADER}>
      <div>
        <h2 className="font-headline text-title-md text-on-surface">轮次控制</h2>
        <p className="mt-0.5 text-label-sm text-on-surface-muted">{current ? `第${current.number}轮 · ${STATUS[current.status]} · 未结算${pending}桌 · 未决申诉${appeals}条` : `有效签到 ${signedCount(t)}/${t.capacity} 人，至少 2 人即可提前或未满员开赛`}</p>
      </div>
      <span className="shrink-0 font-mono text-mono-sm uppercase tracking-widest text-on-surface-muted">ROUND</span>
    </header>
    <p className="text-body-sm leading-6 text-on-surface-muted">{t.swissRounds === 0 ? "首轮按签到名单抽签。轮空直接晋级，其余桌决出胜者后可开启下一轮。" : "全部结果确定后可推进赛程。1人出轮时在瑞士轮结束后确认冠军。"}</p>
    <div className="flex flex-wrap gap-3">
      <button className={PRIMARY} disabled={busy || !ready || allowRepeat && !reason.trim()} onClick={() => void onOpen({ allowRepeat, reason })}>{!current ? "立即开赛并公布对阵" : current.stage === "swiss" && t.rounds.filter(r => r.stage === "swiss").length === t.swissRounds ? t.cutSize === 1 ? "确认冠军并结束赛事" : "确认晋级并开启淘汰赛" : "开启下一轮并公布对阵"}</button>
      {current?.stage === "swiss" && current.status === "live" && <button className={`${BUTTON} border-error/40 text-error`} disabled={busy} onClick={onEnd}>结束当前瑞士轮</button>}
    </div>
    {current?.stage === "swiss" && <details className="border-t border-outline pt-2">
      <summary className="min-h-11 cursor-pointer py-2 text-label-sm text-on-surface-muted">配对异常处理</summary>
      <label className="flex min-h-11 items-center gap-2 text-label-md text-on-surface"><input type="checkbox" className="size-4 accent-primary" checked={allowRepeat} onChange={e => setAllowRepeat(e.target.checked)} />裁判已确认必要的重复交手</label>
      {allowRepeat && <input aria-label="裁判确认重复交手说明" className={`${INPUT} mt-2`} value={reason} maxLength={500} onChange={e => setReason(e.target.value)} placeholder="填写必须重复交手的原因" />}
    </details>}
  </section>;
}

function RescheduleForm({ tournament: t, busy, onSubmit }: { tournament: TournamentDetail; busy: boolean; onSubmit: (values: Record<string, unknown>) => Promise<unknown> }) {
  const [error, setError] = useState("");
  return <form className={CARD} onSubmit={e => {
    e.preventDefault(); const data = new FormData(e.currentTarget);
    const startsAt = new Date(String(data.get("startsAt"))).getTime(); const registrationClosesAt = new Date(String(data.get("registrationClosesAt"))).getTime();
    if (!Number.isFinite(startsAt) || !Number.isFinite(registrationClosesAt) || startsAt <= Date.now() || registrationClosesAt <= t.registrationOpensAt || registrationClosesAt > startsAt - 300_000) { setError("开赛须在将来，报名截止须晚于开放时间且早于开赛至少5分钟。"); return; }
    setError(""); void onSubmit({ startsAt, registrationClosesAt, reason: String(data.get("reason")) });
  }}>
    <header className={CARD_HEADER}><div><h2 className="font-headline text-title-md text-on-surface">提前或推迟计划开赛</h2><p className="mt-0.5 text-label-sm text-on-surface-muted">保留已签到名单，无需重新审核</p></div><span className="shrink-0 font-mono text-mono-sm uppercase tracking-widest text-on-surface-muted">TIME</span></header>
    <p className="text-body-sm leading-6 text-on-surface-muted">只调整开赛和报名截止时间。需要现在开赛时，使用上方立即开赛。</p>
    <div className="grid min-w-0 gap-3 @[640px]:grid-cols-2">
      <label className="min-w-0 text-label-sm text-on-surface-muted">新的开赛时间<input className={`${INPUT} mt-1.5`} type="datetime-local" name="startsAt" required defaultValue={localInput(t.startsAt)} /></label>
      <label className="min-w-0 text-label-sm text-on-surface-muted">新的报名截止<input className={`${INPUT} mt-1.5`} type="datetime-local" name="registrationClosesAt" required defaultValue={localInput(t.registrationClosesAt)} /></label>
    </div>
    <label className="block text-label-sm text-on-surface-muted">调整时间原因<input className={`${INPUT} mt-1.5`} name="reason" required maxLength={500} /></label>
    {error && <p role="alert" className="text-label-sm text-error">{error}</p>}
    <button className={BUTTON}>保存并通知参赛者</button>
  </form>;
}

function TableTimeEditor({ round, table, now, busy, onSubmit }: { round: TournamentRound; table: TournamentTable; now: number; busy: boolean; onSubmit: (remainingSeconds: number, reason: string) => Promise<unknown> }) {
  const [unlimited, setUnlimited] = useState(tableTimeLimit(round, table) === 0);
  const [minutes, setMinutes] = useState(() => {
    const limit = tableTimeLimit(round, table); const deadline = tableDeadline(round, table);
    return String(limit === 0 ? 30 : Math.max(1, Math.ceil((deadline === null ? limit : deadline - now) / 60_000)));
  });
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  return <form className="flex flex-col gap-3 rounded-[8px] border border-outline bg-surface p-3" onSubmit={event => {
    event.preventDefault();
    const value = Number(minutes);
    if (!unlimited && (!Number.isInteger(value) || value < 1 || value > 1440)) { setError("剩余时间须为1至1440分钟。"); return; }
    setError(""); void onSubmit(unlimited ? 0 : value * 60, reason);
  }}>
    <div className="grid min-w-0 gap-3 @[640px]:grid-cols-2">
      <label className="min-w-0 text-label-sm text-on-surface-muted">计时方式<SelectField wrapperClassName="mt-1.5" className={INPUT} aria-label={`第${table.number}桌计时方式`} value={unlimited ? "unlimited" : "timed"} onChange={event => setUnlimited(event.target.value === "unlimited")}><option value="timed">限时</option><option value="unlimited">不限时</option></SelectField></label>
      {!unlimited && <label className="min-w-0 text-label-sm text-on-surface-muted">{table.startedAt === null ? "开局时长（分钟）" : "剩余时间（分钟）"}<input aria-label={`第${table.number}桌剩余分钟`} className={`${INPUT} mt-1.5`} type="number" min="1" max="1440" step="1" required value={minutes} onChange={event => setMinutes(event.target.value)} /></label>}
    </div>
    <input className={INPUT} aria-label={`第${table.number}桌调整计时原因`} placeholder="填写调整计时原因" required maxLength={500} value={reason} onChange={event => setReason(event.target.value)} />
    {error && <p role="alert" className="text-label-sm text-error">{error}</p>}
    <button type="submit" className={`${BUTTON} w-full`} disabled={busy || !reason.trim()}>保存本桌计时</button>
  </form>;
}

function ResultEditor({ table, stage, label, labelText, busy, mode, onSubmit }: { table: TournamentTable; stage: string; label: ReactNode; labelText: string; busy: boolean; mode: "settle" | "correct" | "adjudicate"; onSubmit: (outcome: string, reason: string) => Promise<unknown> }) {
  const [outcome, setOutcome] = useState(table.originalOutcome || table.outcome || (table.player1 ? "" : "bye"));
  const [reason, setReason] = useState(mode === "settle" && table.originalOutcome ? "确认原对局结果" : "");
  const locked = mode === "settle" && table.confirmed;
  return <form className="flex flex-col gap-3 rounded-[8px] border border-outline bg-surface p-3" onSubmit={event => { event.preventDefault(); void onSubmit(outcome, reason); }}>
    <p className="break-words text-label-md text-on-surface">{label}</p>
    {table.originalOutcome && <p className="text-label-sm text-on-surface-muted">原结果：{OUTCOME[table.originalOutcome]}</p>}
    {locked
      ? <p className="text-label-md text-success">已确认 · {OUTCOME[table.outcome || ""]}</p>
      : <>
        <label className="block text-label-sm text-on-surface-muted">最终结果<SelectField wrapperClassName="mt-1.5" className={INPUT} aria-label={`${labelText}最终结果`} required value={outcome} onChange={e => setOutcome(e.target.value)}><option value="">请选择结果</option>{(table.player1 ? ["p0", "p1", ...(stage === "swiss" || mode === "adjudicate" ? ["doubleLoss"] : [])] : ["bye"]).map(value => <option key={value} value={value}>{OUTCOME[value]}</option>)}</SelectField></label>
        <input className={INPUT} aria-label={`${labelText}结算原因`} placeholder={mode === "settle" ? "填写结算原因" : mode === "adjudicate" ? "填写人工判定原因" : "填写改判原因"} maxLength={500} value={reason} required onChange={e => setReason(e.target.value)} />
        <button className={`${BUTTON} w-full`} type="submit" disabled={busy || !outcome || !reason.trim()}>{mode === "settle" ? "确认本桌结果" : mode === "adjudicate" ? "确认本桌判定" : "提交改判"}</button>
      </>}
  </form>;
}

function ReviewForm({ tournament, busy, onReview }: { tournament: TournamentDetail; busy: boolean; onReview: (action: string, values: Record<string, unknown>) => Promise<unknown> }) {
  const [managers, setManagers] = useState(tournament.managers.join("，")); const [judges, setJudges] = useState(tournament.judges.join("，")); const [reason, setReason] = useState("");
  return <section className="flex flex-col gap-4 rounded-[12px] border border-primary/40 bg-surface p-5 shadow-sm">
    <header className={CARD_HEADER}><div><h2 className="font-headline text-title-md text-on-surface">平台审核</h2><p className="mt-0.5 text-label-sm text-on-surface-muted">审核通过后对外公开报名</p></div><span className="shrink-0 font-mono text-mono-sm uppercase tracking-widest text-on-surface-muted">REVIEW</span></header>
    <label className="block text-label-sm text-on-surface-muted">赛事管理员<input className={`${INPUT} mt-1.5`} value={managers} onChange={e => setManagers(e.target.value)} /></label>
    <label className="block text-label-sm text-on-surface-muted">裁判<input className={`${INPUT} mt-1.5`} value={judges} onChange={e => setJudges(e.target.value)} /></label>
    <label className="block text-label-sm text-on-surface-muted">审核说明<textarea className={`${INPUT} mt-1.5 min-h-20`} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} /></label>
    <div className="grid grid-cols-1 gap-3 @[640px]:grid-cols-2">
      <button className={PRIMARY} disabled={busy || !managers.trim()} onClick={() => void onReview("approve", { managers: accountList(managers), judges: accountList(judges), reason })}>审核通过</button>
      <button className={`${BUTTON} border-error/40 text-error`} disabled={busy || !reason.trim()} onClick={() => void onReview("reject", { reason })}>驳回并说明原因</button>
    </div>
  </section>;
}

function AppealForm({ busy, onSubmit }: { busy: boolean; onSubmit: (reason: string) => Promise<unknown> }) {
  const [reason, setReason] = useState("");
  return <details className="mt-2 border-t border-outline pt-1"><summary className="min-h-11 cursor-pointer py-2 text-label-sm text-primary">对本桌结果发起申诉</summary><form className="flex flex-col gap-2 pt-1" onSubmit={e => { e.preventDefault(); void onSubmit(reason); }}><textarea aria-label="申诉说明" className={`${INPUT} min-h-20`} maxLength={1000} required value={reason} onChange={e => setReason(e.target.value)} /><button className={`${BUTTON} self-start`} disabled={busy || !reason.trim()}>提交申诉</button></form></details>;
}
function AppealResolution({ appeal, player, busy, onSubmit }: { appeal: TournamentDetail["appeals"][number]; player: ReactNode; busy: boolean; onSubmit: (reason: string) => Promise<unknown> }) {
  const [reason, setReason] = useState("");
  return <form className="flex flex-col gap-3 rounded-[8px] border border-outline bg-surface-background p-3" onSubmit={e => { e.preventDefault(); void onSubmit(reason); }}><p className="break-words text-label-md text-on-surface">{player}：{appeal.description}</p>{appeal.status === "open" ? <><input aria-label="申诉裁定说明" className={INPUT} required maxLength={1000} value={reason} onChange={e => setReason(e.target.value)} /><button className={`${BUTTON} self-start`} disabled={busy || !reason.trim()}>确认处理申诉</button></> : <p className="text-label-md text-success">已处理：{appeal.resolution}</p>}</form>;
}
function AnnouncementForm({ initial, busy, onSubmit }: { initial: string; busy: boolean; onSubmit: (text: string) => Promise<unknown> }) {
  const [value, setValue] = useState(initial);
  return <form className="flex flex-col gap-3 rounded-[12px] border border-outline bg-surface p-4 shadow-sm" onSubmit={e => { e.preventDefault(); void onSubmit(value); }}><label className="block text-label-sm text-on-surface-muted">赛事公告<textarea className={`${INPUT} mt-1.5 min-h-24`} value={value} maxLength={2000} onChange={e => setValue(e.target.value)} /></label><button className={BUTTON} disabled={busy || !value.trim()}>发布赛事公告</button></form>;
}
function CancelForm({ busy, onSubmit }: { busy: boolean; onSubmit: (text: string) => Promise<unknown> }) {
  const [value, setValue] = useState("");
  return <details className="rounded-[12px] border border-outline bg-surface p-4 shadow-sm"><summary className="min-h-11 cursor-pointer py-2 text-label-md text-error">取消赛事</summary><form className="mt-2 flex flex-col gap-3" onSubmit={e => { e.preventDefault(); void onSubmit(value); }}><p className="text-label-sm leading-5 text-on-surface-muted">进行中的赛事须先结束并结算当前轮次。取消后不再接受报名或开启新轮次。</p><input className={INPUT} aria-label="取消赛事原因" placeholder="填写取消原因" required maxLength={1000} value={value} onChange={e => setValue(e.target.value)} /><button className={`${BUTTON} border-error/40 text-error`} disabled={busy || !value.trim()}>确认取消赛事</button></form></details>;
}

function ArchiveForm({ archived, busy, onSubmit }: { archived: boolean; busy: boolean; onSubmit: (reason: string) => Promise<unknown> }) {
  const [reason, setReason] = useState("");
  const action = archived ? "恢复赛事" : "归档赛事";
  return <details className="rounded-[12px] border border-outline bg-surface p-4 shadow-sm">
    <summary className="min-h-11 cursor-pointer py-2 text-label-md text-on-surface">{action}</summary>
    <form className="mt-2 flex flex-col gap-3" onSubmit={event => { event.preventDefault(); void onSubmit(reason.trim()); }}>
      <p className="text-label-sm leading-5 text-on-surface-muted">{archived ? "恢复后，卡片将重新显示在常用赛事列表。" : "归档后，仅平台管理员可在「已归档」中查看。"}</p>
      <label className="block text-label-sm text-on-surface-muted">操作原因
        <input className={INPUT} required maxLength={500} value={reason} onChange={event => setReason(event.target.value)} />
      </label>
      <button type="submit" className={BUTTON} disabled={busy || !reason.trim()}>确认{action}</button>
    </form>
  </details>;
}
