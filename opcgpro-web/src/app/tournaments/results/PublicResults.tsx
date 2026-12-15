"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight, ChevronRight, Copy, Trophy } from "lucide-react";
import { publicSiteActions, SiteHeader } from "@/components/home/SiteNavigation";
import { BTN_PRIMARY, BTN_SECONDARY, PageShell } from "@/components/ui/SiteChrome";
import CardArtImage from "@/components/ui/CardArtImage";
import PracticeLink, { makeDeck } from "@/components/study/PracticeLink";
import Modal from "@/components/ui/Modal";
import { getCard, getGameCard, loadAllCards } from "@/data/CardLoader";
import { UI_BASE_PATH } from "@/lib/uiRelease";
import { tournamentHref } from "@/lib/tournamentHref";
import { matchWinner, resultFormat, resultsHref, roundTitle, type ResultDetail, type ResultPage,
  type ResultPlayer, type ResultSummary } from "@/lib/tournamentResults";
import styles from "./results.module.css";

const date = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", dateStyle: "medium" });
const stages = [["", "全部赛事"], ["swiss", "瑞士轮"], ["cut", "纯单败"]] as const;

export default function PublicResults() {
  const params = useSearchParams();
  const id = params.get("id");
  const stage = stages.find(([value]) => value === params.get("stage"))?.[0] ?? "";
  const requestedPage = Number(params.get("page"));
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const query = id === null ? new URLSearchParams({ stage, page: String(page) }) : new URLSearchParams({ id });
  return <div className={styles.shell} data-paper-ui>
    <SiteHeader guest actions={publicSiteActions}>
      <Link className="inline-flex min-h-11 items-center gap-2 px-2 text-label-md hover:underline" href={tournamentHref()}>
        <Trophy size={18} aria-hidden="true" />赛事大厅
      </Link>
    </SiteHeader>
    <main key={params.toString()} className="min-h-0 flex-1 overflow-y-auto">
      <PageShell className="space-y-6 py-6">
        {id !== null && <Link className={BTN_SECONDARY} href={resultsHref(undefined, stage, page)}>
          <ArrowLeft size={16} aria-hidden="true" />历届冠军
        </Link>}
        <ResultContent query={query.toString()} page={page} stage={stage} />
      </PageShell>
    </main>
  </div>;
}

function ResultContent({ query, stage, page }: { query: string; stage: string; page: number }) {
  const [data, setData] = useState<ResultPage | ResultDetail>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [, setCatalogReady] = useState(false);
  useEffect(() => {
    void loadAllCards().then(() => setCatalogReady(true)).catch(() => { /* 缺图时仍可读卡号。 */ });
    let current: AbortController | undefined;
    let timeout: number | undefined;
    async function refresh() {
      if (document.hidden) return;
      current?.abort();
      window.clearTimeout(timeout);
      const controller = new AbortController();
      current = controller;
      const { signal } = controller;
      timeout = window.setTimeout(() => {
        controller.abort();
        setData(undefined);
        setError("读取赛果超时，请稍后重试。");
      }, 15_000);
      try {
        const response = await fetch(UI_BASE_PATH + "/api/tournament-results?" + query,
          { signal, cache: "no-store", credentials: "omit" });
        if (!response.ok) throw new Error(String(response.status));
        const result = await response.json();
        if (!signal.aborted) { setData(result); setError(""); }
      } catch (reason) {
        if (signal.aborted) return;
        setData(undefined);
        setError(reason instanceof Error && reason.message === "404"
          ? "找不到已公开的赛果，赛事可能尚未发布或已撤回。" : "赛果暂时无法加载，请稍后重试。");
      } finally {
        if (controller === current) window.clearTimeout(timeout);
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      current?.abort();
      window.clearTimeout(timeout);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [query, retry]);

  if (error) return <div className={styles.empty}>
    <p role="alert">{error}</p>
    <button className={BTN_SECONDARY} onClick={() => { setError(""); setRetry(retry + 1); }}>重试</button>
  </div>;
  if (!data) return <p role="status" className={styles.empty}>正在读取公开赛果…</p>;
  return "summary" in data ? <EventDetail data={data} /> : <History data={data} stage={stage} page={page} />;
}

function EventInfo({ event }: { event: ResultSummary }) {
  return <p className="text-body-sm text-on-surface-muted">
    {date.format(event.startsAt)} · {event.players} 人 · {resultFormat(event)}
  </p>;
}

function Card({ number, className }: { number: string | null; className: string }) {
  const card = number ? getGameCard(number) : undefined;
  if (!card?.sprite) return null;
  const local = "/sprites-thumb/" + card.number.split("-")[0] + "/" + card.number + ".webp";
  return <CardArtImage art={card.sprite} fallbackImage={local} alt={card.name} className={className} />;
}

function leaderLabel(number: string | null) {
  if (!number) return "领航未收录";
  const name = getCard(number)?.name;
  return name ? name + " · " + number : number;
}

function History({ data, page, stage }: { data: ResultPage; page: number; stage: string }) {
  return <>
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="mb-1 text-headline-lg font-black">历届冠军</h1>
        <p className="text-body-sm text-on-surface-muted">仅收录主办方公开的赛果。选择赛事查看名次、淘汰对阵和授权牌表。</p>
      </div>
      <nav aria-label="赛制筛选" className="flex flex-wrap gap-2">
        {stages.map(([value, label]) => <Link key={value} href={resultsHref(undefined, value)}
          aria-current={value === stage ? "page" : undefined}
          className={value === stage ? BTN_PRIMARY : BTN_SECONDARY}>{label}</Link>)}
      </nav>
    </div>
    {data.items.length === 0 && <div className={styles.empty}>
      <Trophy aria-hidden="true" size={40} /><p>暂无已公开的比赛</p>
      {stage && <Link href={resultsHref()} className={BTN_SECONDARY}>查看全部赛事</Link>}
    </div>}
    <ul className={styles.history}>
      {data.items.map(event => <li key={event.id}>
        <Link href={resultsHref(event.id, stage, page)} className={styles.event} prefetch={false}>
          <div className={styles.art}>
            {event.champion?.leader ? <Card number={event.champion.leader} className="w-full" /> : <Trophy aria-hidden="true" />}
          </div>
          <div className="min-w-0">
            <EventInfo event={event} />
            <h2 className="my-2 text-title-lg font-black">{event.name}</h2>
            <p className="flex items-center gap-2 text-title-md font-bold text-primary">
              <Trophy size={18} aria-hidden="true" className="shrink-0" />
              {event.champion ? "冠军 " + event.champion.name : "本届未产生冠军"}
            </p>
            {event.champion && <p className="mt-1 text-body-sm">{leaderLabel(event.champion.leader)}</p>}
          </div>
          <ChevronRight aria-hidden="true" className="ml-auto shrink-0" />
        </Link>
      </li>)}
    </ul>
    {(page > 1 || data.hasMore) && <nav aria-label="赛果分页" className="flex items-center justify-center gap-4">
      {page > 1 && <Link href={resultsHref(undefined, stage, page - 1)} className={BTN_SECONDARY}>上一页</Link>}
      <span>第 {page} 页</span>
      {data.hasMore && <Link href={resultsHref(undefined, stage, page + 1)} className={BTN_SECONDARY}>
        下一页<ArrowRight size={16} aria-hidden="true" />
      </Link>}
    </nav>}
  </>;
}

function EventDetail({ data }: { data: ResultDetail }) {
  const { summary: event, standings } = data;
  const [selected, setSelected] = useState<number>();
  const [feedback, setFeedback] = useState("");
  const player = standings.find(p => p.no === selected);
  const leaders = new Map<string, number>();
  for (const row of standings) if (row.leader) leaders.set(row.leader,(leaders.get(row.leader) || 0)+1);
  const popular = [...leaders.entries()].sort((a,b)=>b[1]-a[1]).slice(0,3)
    .map(([code,count])=>leaderLabel(code)+" × "+count).join("、");
  const champion = standings.find(row=>row.placement===1 && row.name===event.champion?.name);
  const report = [event.name+" · "+date.format(event.startsAt)+" · "+resultFormat(event)+" · "+event.players+" 人",
    event.champion ? "冠军 "+event.champion.name+" · "+leaderLabel(event.champion.leader) : "本届未产生冠军",
    champion && event.swissRounds ? "冠军瑞士轮 "+champion.wins+" 胜 "+champion.losses+" 负（含 "+champion.byes+" 次轮空）" : "",
    popular ? "已公开 "+leaders.size+" 种领航，出场较多的有 "+popular : "暂无公开领航资料",
    "授权获奖牌表 "+standings.filter(p=>p.deck?.length).length+" 份"].filter(Boolean).join("\n");
  async function copyReport() {
    try {
      await navigator.clipboard.writeText(report+"\n"+location.origin+resultsHref(event.id));
      setFeedback("已复制战报与赛果链接");
    } catch {setFeedback("请选中战报正文手动复制。");}
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(location.origin + resultsHref(event.id));
      setFeedback("已复制赛果链接");
    } catch { setFeedback("请复制浏览器地址栏中的链接。"); }
  };

  return <>
    <div className={styles.heading}>
      {event.champion && <Card number={event.champion.leader} className={styles.cover} />}
      <div className="min-w-0 flex-1">
        <EventInfo event={event} />
        <h1 className="my-2 text-headline-lg font-black">{event.name}</h1>
        <p className="flex flex-wrap items-center gap-2 font-bold text-primary"><Trophy size={19} aria-hidden="true" />
          {event.champion ? "冠军 " + event.champion.name + " · " + leaderLabel(event.champion.leader) : "本届未产生冠军"}
        </p>
      </div>
      <div>
        <button className={BTN_SECONDARY} type="button" onClick={copy}><Copy size={16} aria-hidden="true" />复制赛果链接</button>
        <p role="status" className="text-body-sm">{feedback}</p>
      </div>
    </div>
    <section className="space-y-3 rounded-2xl border border-outline bg-surface p-5">
      <h2 className={styles.title}>赛事战报</h2>
      <p className="whitespace-pre-line select-text leading-7">{report}</p>
      <div className="flex flex-wrap gap-3">
        <button className={BTN_SECONDARY} onClick={copyReport}>复制战报</button>
        <Link className={BTN_PRIMARY} href="/study?tab=train">练习反击 · 通用规则题</Link>
        {event.champion?.leader && <Link className={BTN_SECONDARY} href={"/card/"+event.champion.leader}>冠军领航</Link>}
      </div>
      <small>正文根据当前公开赛果生成。撤回后在线页面随刷新失效，已复制的文字无法收回。</small>
    </section>
    <section aria-label="选手名次">
      <h2 className={styles.title}>选手名次</h2>
      <p className="mb-3 text-body-sm text-on-surface-muted">
        {event.swissRounds ? "胜负统计取自瑞士轮。" : ""}胜场包含轮空。仅展示前三名（含并列）本人授权且主办方公开的牌表。
      </p>
      <div className={styles.tableBox}>
        <table>
          <thead><tr>{["名次", "选手", "领航", "胜 / 负", "轮空", "获奖牌表"].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>{standings.map((s, i) => <tr key={s.no}>
            <td className="font-black text-primary">
              {(standings[i - 1]?.placement === s.placement || standings[i + 1]?.placement === s.placement) && "并列 "}
              {s.placement}
            </td>
            <th scope="row">{s.name}</th>
            <td><div className="flex items-center gap-2">
              <Card number={s.leader} className="w-8 rounded-sm" />{leaderLabel(s.leader)}
            </div></td>
            <td>{s.wins} / {s.losses}</td><td>{s.byes}</td>
            <td>{s.deck ? <button type="button" className={BTN_SECONDARY} onClick={() => setSelected(s.no)}
              aria-label={"查看" + s.name + "的获奖牌表"}>查看牌表</button> : s.placement <= 3 ? "未公开" : "—"}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </section>
    {data.bracket.length > 0 && <Bracket data={data} />}
    {player?.deck && <AwardDeck player={player} close={() => setSelected(undefined)} />}
  </>;
}

function AwardDeck({ player, close }: { player: ResultPlayer; close: () => void }) {
  const cards = player.deck ?? [];
  return <Modal open title={player.name + " · 获奖牌表"} size="xl" onClose={close}>
    <p className="mb-4 text-body-sm">领航 {leaderLabel(player.leader)} · 主牌 {cards.reduce((sum, c) => sum + c.count, 0)} 张</p>
    {player.leader && cards.reduce((sum,c)=>sum+c.count,0)===50 &&
      <PracticeLink className={BTN_PRIMARY} plan={{deck:makeDeck(player.leader,"获奖牌表副本",
        cards.flatMap(c=>Array<string>(c.count).fill(c.number)),leaderLabel(player.leader))}}>带这套练</PracticeLink>}
    <ul className={styles.deck}>
      {player.leader && <li><Card number={player.leader} className="w-full" />{player.leader}<strong>领航</strong></li>}
      {cards.map(card => <li key={card.number}>
        <Card number={card.number} className="w-full" />{card.number}<strong>× {card.count}</strong>
        <span>{getCard(card.number)?.name}</span>
      </li>)}
    </ul>
  </Modal>;
}

function Bracket({ data }: { data: ResultDetail }) {
  const players = new Map(data.standings.map(p => [p.no, p]));
  const series = data.summary.bestOf === 3;
  const final = useRef<HTMLDivElement>(null);
  return <section aria-label="淘汰对阵">
    <div className="flex items-center justify-between gap-2">
      <h2 className={styles.title}>淘汰对阵</h2>
      {data.bracket.length > 3 && data.bracket.at(-1)?.tables.length === 1 &&
        <button className={BTN_SECONDARY} type="button" onClick={() => final.current?.scrollIntoView({ block: "center", inline: "center" })}>
          定位决赛<ArrowRight size={16} aria-hidden="true" />
        </button>}
    </div>
    {series && <p className="mb-3 text-body-sm text-on-surface-muted">局分只计实战胜局，晋级以每桌最终判定为准。</p>}
    <div className={styles.bracket} tabIndex={0}>
      {data.bracket.map(round => <div key={round.number} className={styles.round}>
        <h3>{roundTitle(round.tables.length)}</h3>
        {round.tables.map(table => {
          const winner = matchWinner(table);
          return <div key={table.number} className={styles.match}>
            <div ref={round.tables.length === 1 ? final : null}>
              <h4>第 {table.number} 桌 {table.outcome === "doubleLoss" ? "· 双败" : table.outcome === "void" ? "· 空桌" : ""}</h4>
              {[table.first, table.second].map((no, i) => {
                const won = no !== null && no === winner;
                const player = no !== null ? players.get(no) : null;
                return <p key={i} data-winner={won}>
                  <span title={player?.name}>{player?.name ?? (table.outcome === "bye" ? "轮空" : "—")}</span>
                  {won && <b>胜</b>}
                  {series && table.first && table.second && table.wins0 + table.wins1 > 0 &&
                    <strong>{i ? table.wins1 : table.wins0}</strong>}
                </p>;
              })}
            </div>
          </div>;
        })}
      </div>)}
    </div>
  </section>;
}
