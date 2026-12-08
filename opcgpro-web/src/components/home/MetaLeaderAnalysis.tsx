"use client";

import Link from "next/link";

import { useEffect, useState, type ReactNode } from "react";
import { HOME_DECK_TEMPLATES } from "@/data/homeEditorial.mjs";
import { getCard } from "@/data/CardLoader";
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
import { EMPTY, PANEL } from "@/components/ui/SiteChrome";

/** 数据面板：白底、12px 圆角、细描边，与 Stitch 参考稿一致。 */
const SUB_PANEL = "min-w-0 rounded-[12px] border border-outline bg-surface p-5 shadow-sm";
const TABLE_CLASS =
  "w-full border-collapse text-left text-body-sm [&_tbody_tr+tr]:border-t [&_tbody_tr+tr]:border-outline " +
  "[&_td]:px-3 [&_td]:py-2.5 [&_td]:tabular-nums [&_th]:px-3 [&_th]:py-2.5 " +
  "[&_thead]:border-b [&_thead]:border-outline [&_thead]:bg-surface-background " +
  "[&_thead_th]:whitespace-nowrap [&_thead_th]:text-label-sm [&_thead_th]:text-on-surface-muted";
const SUB_TITLE = "font-display text-title-md text-on-surface";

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
      <section className={SUB_PANEL + " mt-4"}>
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-outline pb-3">
          <h3 className={SUB_TITLE}>热门构筑</h3>
          <span className="text-label-sm text-on-surface-muted">同一张数配置至少由 3 位玩家使用后计入</span>
        </div>
        {data.builds.length ? (
          <div className="mt-3 overflow-x-auto">
            <table className={TABLE_CLASS}>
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
                          <Link className="text-primary hover:underline" href={href}>
                            {pub?.title ?? template?.title} · 在组卡器打开
                          </Link>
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
          </div>
        ) : (
          <p className="mt-3 text-body-sm text-on-surface-muted">尚无达到展示人数的构筑。</p>
        )}
      </section>
      {(templates.length > 0 || publications.length > 0) && (
        <section className={SUB_PANEL + " mt-4"}>
          <h3 className={SUB_TITLE}>公开参考牌表</h3>
          <div className="mt-3 flex flex-wrap gap-2">
            {templates.map((t) => (
              <Link
                key={t.id}
                className="rounded-[6px] border border-outline bg-surface px-3 py-1.5 text-label-sm text-primary transition-colors hover:bg-surface-subtle"
                href={"/home?view=builder&template=" + encodeURIComponent(t.id)}
              >
                {t.title} · 在组卡器打开
              </Link>
            ))}
            {publications.map((p) => (
              <Link
                key={p.signature}
                className="rounded-[6px] border border-outline bg-surface px-3 py-1.5 text-label-sm text-primary transition-colors hover:bg-surface-subtle"
                href={publishedDeckLink(code, p.signature)}
              >
                {p.title} · 在组卡器打开
              </Link>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

function OpeningReport({ data }: { data: Opening }) {
  const [first, setFirst] = useState(true);
  const [turn, setTurn] = useState(1);
  const t = data.turns.find((x) => x.turn === turn && x.first === first);
  return (
    <div className="flex flex-col gap-4">
      <section className={SUB_PANEL}>
        <Kpis
          items={[
            ["最终起手样本", data.hands],
            ["换牌决定样本", data.samples],
            ["整手重抽率", ratio(data.redraws, data.samples)],
          ]}
        />
        <p className="mt-2 text-body-sm text-on-surface-muted">
          最终起手自 {data.handSince ?? "暂无记录"} · 换牌与出牌自 {data.since ?? "暂无记录"}
        </p>
      </section>
      <section className={SUB_PANEL}>
        <h3 className={SUB_TITLE}>起手分布</h3>
        {data.cards.length ? (
          <div className="mt-3 overflow-x-auto">
            <table className={TABLE_CLASS}>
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
          </div>
        ) : (
          <p className="mt-3 text-body-sm text-on-surface-muted">该范围尚无起手样本。</p>
        )}
      </section>
      <section className={SUB_PANEL}>
        <h3 className={SUB_TITLE}>逐回合出牌</h3>
        <div className="mt-3 flex flex-wrap items-center gap-3">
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
            <p className="mt-3 text-body-sm text-on-surface-muted">到达本回合的样本 {t.samples} 份</p>
            <div className="mt-3 grid gap-4 md:grid-cols-2">
              {[
                ["常用卡牌", t.cards],
                ["出牌组合", t.combos],
              ].map(([label, list]) => (
                <div key={String(label)} className="rounded-[8px] border border-outline bg-surface-background/60 p-3">
                  <h4 className="text-label-md text-on-surface">{String(label)}</h4>
                  {(list as typeof t.cards).length ? (
                    (list as typeof t.cards).map((c) => (
                      <div
                        key={c.code}
                        className="flex items-center justify-between border-t border-outline py-2 text-body-sm first:border-t-0"
                      >
                        <span className="min-w-0 truncate text-on-surface">
                          {c.code.split(" → ").map(nameOf).join(" → ")}
                        </span>
                        <b className="ml-2 shrink-0 font-mono text-mono-sm text-primary tabular-nums">
                          {ratio(c.count, t.samples)}
                        </b>
                      </div>
                    ))
                  ) : (
                    <p className="mt-2 text-body-sm text-on-surface-muted">没有记录到主动出牌。</p>
                  )}
                </div>
              ))}
            </div>
          </>
        ) : (
          <p className="mt-3 text-body-sm text-on-surface-muted">该回合暂无出牌样本。</p>
        )}
      </section>
    </div>
  );
}

/**
 * 当前分析领袖卡：对齐参考稿顶部「当前分析领袖」横条。
 * 左为卡图（2:3），右侧眉标 + 领袖名 + 卡号·颜色。
 */
export function LeaderProfile({ leader }: { leader: LeaderRow }) {
  const card = getCard(leader.code);
  const kpis: [string, string, string?][] = [
    ["出场率", pct(leader.usage), leader.games.toLocaleString() + " 场"],
    ["胜率", pct(leader.rate), leader.upper == null ? undefined : pct(leader.lower) + "–" + pct(leader.upper) + "（95% 区间）"],
    ["先手胜率", pct(leader.firstRate), leader.firstGames.toLocaleString() + " 场"],
    ["后手胜率", pct(leader.secondRate), leader.secondGames.toLocaleString() + " 场"],
  ];
  const details: [string, string][] = [
    ["对手校正胜率", pct(leader.adjusted)],
    ["独立玩家", leader.players.toLocaleString()],
    ["有效出场", leader.games.toLocaleString() + " 场"],
    ["平均对局长度", leader.averageTurns == null ? EMPTY : leader.averageTurns.toFixed(1) + " 回合"],
    ["攻击领航占比", pct(leader.atLeader) + "（环境 " + pct(leader.environmentAtLeader) + "）"],
    [
      "构筑多样性",
      leader.distinctBuilds == null
        ? EMPTY
        : leader.distinctBuilds.toLocaleString() + " 种 · 有效 " + (leader.effectiveBuilds?.toFixed(1) ?? EMPTY),
    ],
  ];
  return (
    <div className="flex flex-col gap-4">
      <section className={PANEL + " flex flex-wrap items-center justify-between gap-4 p-5 shadow-sm"}>
        <div className="flex items-center gap-4">
          <div className="w-16 shrink-0 overflow-hidden rounded-[8px] border border-outline bg-surface-background" style={{ aspectRatio: "2 / 3" }}>
            <StatCardArt code={leader.code} portrait />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <span className="text-label-sm uppercase tracking-widest text-on-surface-muted">当前分析领袖</span>
            <h2 className="truncate font-display text-headline-md text-on-surface">{nameOf(leader.code)}</h2>
            <span className="font-mono text-mono-sm text-on-surface-muted">
              卡号 {leader.code} · 颜色 {card?.color ?? EMPTY}
            </span>
          </div>
        </div>
        <dl className="grid w-full grid-cols-2 gap-3 sm:w-auto sm:grid-cols-4">
          {kpis.map(([label, value, note]) => (
            <div key={label} className="rounded-[8px] border border-outline bg-surface px-4 py-3">
              <dt className="text-label-sm text-on-surface-muted">{label}</dt>
              <dd className="mt-1 font-display text-headline-md leading-none text-on-surface tabular-nums">{value}</dd>
              {note && <dd className="mt-1 font-mono text-mono-sm text-on-surface-muted tabular-nums">{note}</dd>}
            </div>
          ))}
        </dl>
      </section>
      <section className={PANEL + " p-5 shadow-sm"}>
        <h3 className="text-label-md text-on-surface">细分指标</h3>
        <dl className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
          {details.map(([label, value]) => (
            <div key={label} className="flex items-baseline justify-between gap-3 border-b border-outline py-1.5 last:border-b-0">
              <dt className="text-label-sm text-on-surface-muted">{label}</dt>
              <dd className="font-mono text-mono-sm text-on-surface tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}

function ReportContent<T>({
  result,
  children,
}: {
  result: { report?: Report<T>; error?: string };
  children: (data: T) => ReactNode;
}) {
  if (result.error)
    return (
      <p role="status" className="rounded-[12px] border border-error/40 bg-error/5 px-4 py-3 text-body-sm text-error">
        {result.error}
      </p>
    );
  if (!result.report)
    return (
      <p role="status" className="rounded-[12px] border border-outline bg-surface px-4 py-6 text-center text-body-sm text-on-surface-muted">
        正在读取统计快照… {EMPTY}
      </p>
    );
  return result.report.data == null ? (
    <p className="rounded-[12px] border border-outline bg-surface px-4 py-6 text-center text-body-sm text-on-surface-muted">
      当前范围暂无记录。
    </p>
  ) : (
    <>{children(result.report.data)}</>
  );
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
  const sectionQuery = (section: keyof typeof sections) =>
    query + "&leader=" + encodeURIComponent(leader.code) + "&section=" + section;
  const showPairs = tab === "overview" || tab === "pairs";
  const showDecks = tab === "overview" || tab === "decks";
  const pairs = useReport<Pair[]>(showPairs ? sectionQuery("pairs") : null, expired);
  const decks = useReport<Decks>(showDecks ? sectionQuery("decks") : null, expired);
  const overview = useReport<Overview>(tab === "overview" ? sectionQuery("overview") : null, expired);
  const opening = useReport<Opening>(tab === "opening" ? sectionQuery("opening") : null, expired);
  return (
    <div className="mt-4 flex min-w-0 flex-col gap-4">
      <nav
        aria-label="Leader 分析栏目"
        className="inline-flex w-fit flex-wrap items-center gap-2 rounded-[12px] border border-outline bg-surface-background p-1.5"
      >
        {Object.entries(sections).map(([key, label]) => (
          <button
            key={key}
            aria-pressed={tab === key}
            onClick={() => navigate({ sub: key, opponent: null, from: null })}
            className={
              "rounded-[6px] px-4 py-1.5 text-label-md transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary " +
              (tab === key ? "bg-primary text-on-primary shadow-sm" : "text-on-surface hover:bg-surface-subtle")
            }
          >
            {label}
          </button>
        ))}
      </nav>
      {showPairs && (
        <div className={SUB_PANEL}>
          <ReportContent result={pairs}>
            {(data) => <MatchupGallery pairs={data} select={(code) => onPair(leader.code, code)} />}
          </ReportContent>
        </div>
      )}
      {showDecks && (
        <ReportContent result={decks}>{(data) => <DeckReport code={leader.code} data={data} />}</ReportContent>
      )}
      {tab === "overview" && (
        <ReportContent result={overview}>
          {(data) => (
            <div className="grid gap-4 md:grid-cols-2">
              <div className={SUB_PANEL}>
                <Trend rows={data.trend} metric="usage" title="每日使用率" />
              </div>
              <div className={SUB_PANEL}>
                <Trend rows={data.trend} metric="rate" title="每日胜率" />
              </div>
            </div>
          )}
        </ReportContent>
      )}
      {tab === "opening" && <ReportContent result={opening}>{(data) => <OpeningReport data={data} />}</ReportContent>}
    </div>
  );
}
