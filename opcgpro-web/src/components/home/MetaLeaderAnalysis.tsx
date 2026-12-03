"use client";

import Link from "next/link";

import { useEffect, useState, type ReactNode } from "react";
import { HOME_DECK_TEMPLATES } from "@/data/homeEditorial.mjs";
import { publishedMetaDecks, publishedDeckLink, type PublishedMetaDeck } from "@/lib/publishedMetaDeck";
import {
  type Decks,
  type Opening,
  type Overview,
  type LeaderRow,
  type Pair,
  type Navigate,
  type Report,
  nameOf,
  pct,
  ratio,
  sections,
  useReport,
} from "@/lib/metaStats";
import { CardLabel, Kpis, Select, Trend } from "./MetaStatsParts";
import { DeckGallery, MatchupGallery, StatCardArt } from "./MetaLeaderGallery";
import styles from "./MetaStats.module.css";

function DeckReport({ code, data }: { code: string; data: Decks }) {
  const [publicIds, setPublicIds] = useState<Record<string, string>>({});
  const templates = HOME_DECK_TEMPLATES.filter((t) => t.leader === code);
  const [publications, setPublications] = useState<PublishedMetaDeck[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    setPublications([]);
    void publishedMetaDecks(code, undefined, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setPublications(data);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [code]);
  useEffect(() => {
    let current = true;
    void Promise.all(
      HOME_DECK_TEMPLATES.filter((t) => t.leader === code).map(async (t) => {
        const key = t.entries
          .flatMap(([id, n]) => Array<string>(n).fill(id))
          .sort()
          .join(",");
        const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
        return [Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join(""), t.id];
      }),
    )
      .then((pairs) => {
        if (current) setPublicIds(Object.fromEntries(pairs));
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [code]);
  return (
    <>
      <DeckGallery data={data} />
      <h3>热门构筑</h3>
      <small>同一张数配置至少由 3 位玩家使用后计入。</small>
      {data.builds.length ? (
        <table>
          <thead>
            <tr>
              <th>构筑</th>
              <th>场数</th>
              <th>玩家数</th>
              <th>胜率</th>
            </tr>
          </thead>
          <tbody>
            {data.builds.map((b, i) => {
              const template = templates.find((t) => t.id === publicIds[b.signature]);
              const pub = publications.find((p) => p.signature === b.signature);
              const href = pub
                ? publishedDeckLink(code, b.signature)
                : template
                  ? "/home?view=builder&template=" + encodeURIComponent(template.id)
                  : null;
              return (
                <tr key={b.signature}>
                  <th>
                    {href ? (
                      <Link href={href}>{pub?.title ?? template?.title} · 在组卡器打开</Link>
                    ) : (
                      "构筑 " + (i + 1)
                    )}
                  </th>
                  <td>{b.games}</td>
                  <td>{b.players}</td>
                  <td>{ratio(b.wins, b.games)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <p>尚无达到展示人数的构筑。</p>
      )}
      {(templates.length > 0 || publications.length > 0) && (
        <>
          <h3>公开参考牌表</h3>
          {templates.map((t) => (
            <Link
              key={t.id}
              className={styles.link}
              href={"/home?view=builder&template=" + encodeURIComponent(t.id)}
            >
              {t.title} · 在组卡器打开
            </Link>
          ))}
          {publications.map((p) => (
            <Link key={p.signature} className={styles.link} href={publishedDeckLink(code, p.signature)}>
              {p.title} · 在组卡器打开
            </Link>
          ))}
        </>
      )}
    </>
  );
}

function OpeningReport({ data }: { data: Opening }) {
  const [first, setFirst] = useState(true);
  const [turn, setTurn] = useState(1);
  const t = data.turns.find((x) => x.turn === turn && x.first === first);
  return (
    <>
      <Kpis
        items={[
          ["最终起手样本", data.hands],
          ["换牌决定样本", data.samples],
          ["整手重抽率", ratio(data.redraws, data.samples)],
        ]}
      />
      <p>
        最终起手自 {data.handSince ?? "暂无记录"} · 换牌与出牌自 {data.since ?? "暂无记录"}
      </p>
      <h3>起手分布</h3>
      {data.cards.length ? (
        <table>
          <thead>
            <tr>
              <th>卡牌</th>
              <th>初始抓到率</th>
              <th title="初始抓到该牌的样本中，玩家保留整手的比例">含此卡时整手保留率</th>
              <th>最终起手出现率</th>
            </tr>
          </thead>
          <tbody>
            {data.cards.map((c) => (
              <tr key={c.code}>
                <th>
                  <CardLabel code={c.code} />
                </th>
                <td>{ratio(c.initial, data.samples)}</td>
                <td>{ratio(c.kept, c.initial)}</td>
                <td>{ratio(c.final, data.hands)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>该范围尚无起手样本。</p>
      )}
      <h3>逐回合出牌</h3>
      <div className={styles.controls}>
        <Select
          label="行动顺序"
          value={first ? "1" : "2"}
          options={{ 1: "先手", 2: "后手" }}
          change={(v) => setFirst(v === "1")}
        />
        <Select
          label="自己的回合"
          value={String(turn)}
          options={Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [n, "第 " + n + " 回合"]))}
          change={(v) => setTurn(+v)}
        />
      </div>
      {t ? (
        <>
          <p>到达本回合的样本 {t.samples} 份</p>
          <div className={styles.columns}>
            {[
              ["常用卡牌", t.cards],
              ["出牌组合", t.combos],
            ].map(([label, list]) => (
              <section key={String(label)}>
                <h4>{String(label)}</h4>
                {(list as typeof t.cards).length ? (
                  (list as typeof t.cards).map((c) => (
                    <div className={styles.line} key={c.code}>
                      <span>{c.code.split(" → ").map(nameOf).join(" → ")}</span>
                      <b>{ratio(c.count, t.samples)}</b>
                    </div>
                  ))
                ) : (
                  <p>没有记录到主动出牌。</p>
                )}
              </section>
            ))}
          </div>
        </>
      ) : (
        <p>该回合暂无出牌样本。</p>
      )}
    </>
  );
}

export function LeaderProfile({ leader }: { leader: LeaderRow }) {
  const metrics: [string, string, string?][] = [
    ["总胜率", pct(leader.rate), leader.upper == null ? undefined : "95% 区间 " + pct(leader.lower) + "–" + pct(leader.upper)],
    ["对手校正胜率", pct(leader.adjusted)],
    ["先手胜率", pct(leader.firstRate), leader.firstGames.toLocaleString() + " 场"],
    ["后手胜率", pct(leader.secondRate), leader.secondGames.toLocaleString() + " 场"],
    ["使用率", pct(leader.usage)],
    ["有效出场", leader.games.toLocaleString() + " 场", leader.players.toLocaleString() + " 位玩家"],
    ["平均对局长度", leader.averageTurns == null ? "—" : leader.averageTurns.toFixed(1) + " 回合"],
    ["攻击领航占比", pct(leader.atLeader), "环境 " + pct(leader.environmentAtLeader)],
  ];
  return <>
    <div className={styles.portrait}><StatCardArt code={leader.code} portrait /></div>
    <h3>{nameOf(leader.code)}</h3><small>{leader.code}</small>
    <dl className={styles.profileMetrics}>
      {metrics.map(([label, value, note]) => <div key={label}><dt>{label}</dt><dd>{value}</dd>{note && <small>{note}</small>}</div>)}
    </dl>
    {leader.distinctBuilds != null && <small title="按各牌表的出场占比计算，有效构筑数等于这些占比平方和的倒数。">
      {leader.distinctBuilds.toLocaleString()} 种牌表 · 有效构筑 {leader.effectiveBuilds?.toFixed(1) ?? "—"}</small>}
  </>;
}

function ReportContent<T>({ result, children }: {
  result: { report?: Report<T>; error?: string };
  children: (data: T) => ReactNode;
}) {
  if (result.error) return <p role="status">{result.error}</p>;
  if (!result.report) return <p role="status">正在读取统计快照…</p>;
  return result.report.data == null ? <p>当前范围暂无记录。</p> : children(result.report.data);
}

export default function MetaLeaderAnalysis({
  leader,
  tab,
  query,
  expired,
  navigate,
  onPair,
}: {
  leader: LeaderRow;
  tab: keyof typeof sections;
  query: string;
  expired: () => void;
  navigate: Navigate;
  onPair: (a: string, b: string) => void;
}) {
  const sectionQuery = (section: keyof typeof sections) => query + "&leader=" + encodeURIComponent(leader.code) + "&section=" + section;
  const showPairs = tab === "overview" || tab === "pairs";
  const showDecks = tab === "overview" || tab === "decks";
  const pairs = useReport<Pair[]>(showPairs ? sectionQuery("pairs") : null, expired);
  const decks = useReport<Decks>(showDecks ? sectionQuery("decks") : null, expired);
  const overview = useReport<Overview>(tab === "overview" ? sectionQuery("overview") : null, expired);
  const opening = useReport<Opening>(tab === "opening" ? sectionQuery("opening") : null, expired);
  return <div className={styles.analysisBody}>
    <nav className={styles.tabs} aria-label="Leader 分析栏目">
      {Object.entries(sections).map(([key, label]) =>
        <button key={key} aria-pressed={tab === key} onClick={() => navigate({ sub: key, opponent: null, from: null })}>{label}</button>)}
    </nav>
    {showPairs && <ReportContent result={pairs}>{data =>
      <MatchupGallery pairs={data} select={code => onPair(leader.code, code)} />}</ReportContent>}
    {showDecks && <ReportContent result={decks}>{data => <DeckReport code={leader.code} data={data} />}</ReportContent>}
    {tab === "overview" && <ReportContent result={overview}>{data => <div className={styles.columns}>
      <Trend rows={data.trend} metric="usage" title="每日使用率" />
      <Trend rows={data.trend} metric="rate" title="每日胜率" />
    </div>}</ReportContent>}
    {tab === "opening" && <ReportContent result={opening}>{data => <OpeningReport data={data} />}</ReportContent>}
  </div>;
}
