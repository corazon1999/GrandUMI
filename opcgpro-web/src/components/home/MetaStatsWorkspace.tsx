"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { loadAllCards } from "@/data/CardLoader";
import { HomeRequest } from "@/net/HomeProtocol";
import { useNetStore } from "@/store/netStore";
import {
  environments,
  formats,
  levels,
  matchesCode,
  nameOf,
  pct,
  periods,
  points,
  queues,
  sections,
  snapshotTime,
  useReport,
  type Board,

  type Navigate,
  type Pair,
} from "@/lib/metaStats";
import {
  getLeaderFilterTierStorage,
  readLeaderFilterTier,
  writeLeaderFilterTier,
} from "@/lib/leaderFilterTier";
import type { LeaderFilterTier } from "@/types/net";
import MetaLeaderAnalysis from "./MetaLeaderAnalysis";
import MetaMatchups from "./MetaMatchups";
import { CardLabel, PairDetail, Select, Trend } from "./MetaStatsParts";
import styles from "./MetaStats.module.css";
import port from "./Campaign.module.css";

const tabs = { ranking: "环境排行", leader: "Leader 分析", matrix: "对阵一图流" };
const sorts = { usage: "使用率", rate: "总胜率", lower: "胜率下限", adjusted: "对手校正胜率" };
const minimums = {
  all: "不限场数",
  "100": "≥100 场",
  "300": "≥300 场",
  "500": "≥500 场",
  "1000": "≥1000 场",
  "3000": "≥3000 场",
};
function valid<T extends Record<string, string>>(v: string | null, options: T, fallback: keyof T): keyof T {
  return v != null && Object.prototype.hasOwnProperty.call(options, v) ? v : fallback;
}
export default function MetaStatsWorkspace({
  initialLeader,
  initialMatchups,
  onChampionRules,
}: {
  initialLeader?: string;
  initialMatchups?: boolean;
  onChampionRules?: () => void;
}) {
  const loggedIn = useNetStore((s) => s.loggedIn);
  const championship = useNetStore((s) => s.leaderLeaderboard);
  const params = useSearchParams();
  const [boot, setBoot] = useState(false);
  const [, setCards] = useState(false);
  const [storedTier, setStoredTier] = useState<LeaderFilterTier>("500");
  useEffect(() => {
    setBoot(true);
    setStoredTier(readLeaderFilterTier(getLeaderFilterTierStorage()));
    void loadAllCards()
      .then(() => setCards(true))
      .catch(() => {});
  }, []);
  const [revision, setRevision] = useState(0);
  const [version, setVersion] = useState("");
  const refresh = useCallback(() => {
    setVersion("");
    setRevision((n) => n + 1);
  }, []);
  useEffect(() => {
    const id = setInterval(refresh, 3600000);
    return () => clearInterval(id);
  }, [refresh]);
  const scroll = useRef<HTMLElement>(null),
    positions = useRef(new Map<string, number>());
  const tab = valid(
    params.get("tab"),
    tabs,
    initialMatchups || params.get("matchups") === "1"
      ? "matrix"
      : initialLeader || params.has("leader")
        ? "leader"
        : "ranking",
  );
  const sub = valid(params.get("sub"), sections, "overview");
  const period = valid(params.get("period"), periods, "7d");
  const rawEra = params.get("era") ?? "current";
  const era = /^[a-z0-9-]{1,32}$/.test(rawEra) ? rawEra : "current";
  const queue = valid(params.get("queue"), queues, "all"),
    format = valid(params.get("format"), formats, "all"),
    level = valid(params.get("level"), levels, "all");
  const minimum = valid(params.get("min"), minimums, storedTier);
  const sort = valid(params.get("sort"), sorts, "usage");
  const keyword = params.get("mq") ?? "";
  const scope = new URLSearchParams({ period, era, queue, format, level }).toString();
  const boardQuery =
    scope + "&section=board&refresh=" + revision + (version ? "&version=" + encodeURIComponent(version) : "");
  const raw = useReport<Board>(boot ? boardQuery : null, refresh);
  // 首次响应直接保留，固定版本号不会让首屏再次进入加载状态。
  const seed = useRef<{ scope: string; revision: number; report: NonNullable<typeof raw.report> } | null>(
    null,
  );
  useEffect(() => {
    if (raw.report && !version) {
      seed.current = { scope, revision, report: raw.report };
      setVersion(raw.report.version);
    }
  }, [scope, revision, version, raw.report]);
  const board =
    raw.report ??
    (seed.current?.scope === scope && seed.current.revision === revision ? seed.current.report : undefined);
  const query = scope + "&version=" + encodeURIComponent(board?.version ?? "");
  const showChampions = !!onChampionRules && loggedIn;
  useEffect(() => {
    if (showChampions && board?.version) HomeRequest.requestLeaderLeaderboard("all", "all");
  }, [showChampions, board?.version]);
  const champions = new Map(championship?.items?.map((row) => [row.leaderNumber, row.champion?.displayName]));
  const eraOptions = { ...environments, ...board?.environments };
  if (board?.currentEra && eraOptions[board.currentEra])
    eraOptions.current = "当前 · " + eraOptions[board.currentEra];
  const leaders = board?.data?.items ?? [];
  const requested = params.get("leader") ?? initialLeader;
  const selected = requested ? leaders.find((l) => l.code === requested) : leaders[0];
  const opponent = params.get("opponent"),
    from = params.get("from") ?? selected?.code ?? "";
  const pair = useReport<Pair>(
    opponent && from && board
      ? query +
          "&section=pair&leader=" +
          encodeURIComponent(from) +
          "&opponent=" +
          encodeURIComponent(opponent)
      : null,
    refresh,
  );
  const [leaderSearch, setLeaderSearch] = useState(""),
    [share, setShare] = useState("");
  const scrollKey = [scope, tab, sub, tab === "leader" ? selected?.code : "", opponent ?? ""].join("/");
  useLayoutEffect(() => {
    const el = scroll.current;
    if (!el) return;
    el.scrollTop = positions.current.get(scrollKey) ?? 0;
    const remember = () => positions.current.set(scrollKey, el.scrollTop);
    el.addEventListener("scroll", remember);
    return () => el.removeEventListener("scroll", remember);
  }, [scrollKey, !!board]);
  const go: Navigate = (patch, replace = false) => {
    const url = new URL(window.location.href);
    url.searchParams.set("view", "stats");
    url.searchParams.delete("matchups");
    for (const [k, v] of Object.entries(patch)) {
      if (v == null || v === "") url.searchParams.delete(k);
      else url.searchParams.set(k, v);
    }
    if (url.href !== location.href) window.history[replace ? "replaceState" : "pushState"](null, "", url);
    setShare("");
  };
  const openPair = (a: string, b: string) => go({ tab, from: a, opponent: b });
  const setFilter = (patch: Record<string, string | null>) =>
    go({ ...patch, opponent: null, from: null, tab });
  const ranked = leaders
    .filter((l) => l.games >= (minimum === "all" ? 0 : Number(minimum)))
    .sort((a, b) => (b[sort] ?? -1) - (a[sort] ?? -1) || b.games - a.games || a.code.localeCompare(b.code));
  const sorted = ranked
    .map((leader, index) => ({ leader, rank: index + 1 }))
    .filter((row) => matchesCode(row.leader.code, keyword));
  async function shareView() {
    const url = new URL(location.href);
    for (const [key, value] of Object.entries({ view: "stats", tab, sub, period, era, queue, format, level, min: minimum, sort })) {
      url.searchParams.set(key, value);
    }
    if (tab === "leader" && selected) url.searchParams.set("leader", selected.code);
    try {
      await navigator.clipboard.writeText(url.href);
      setShare("链接已复制");
    } catch {
      setShare(url.href);
    }
  }
  return (
    <section data-paper-ui className={styles.page} data-testid="leaderboard-page-scroll" ref={scroll}>
      <header className={port.paper + " " + styles.mast}>
        <div>
          <h2 className={port.heading}>数据统计</h2>
          <p>有效公开对局 · 第 8 回合起计入，掉线结束的对局除外</p>
        </div>
        <div className={styles.stamp}>
          <strong>{board?.data ? board.data.total.toLocaleString() + " 场" : "读取中…"}</strong>
          <small>{board?.since && board.since + " 至 " + board.until}</small>
          <small>{board ? "更新时间 " + snapshotTime(board.version) + "（北京时间）" : "每小时更新"}</small>
        </div>
      </header>
      <section className={styles.controls} aria-label="公共筛选">
        <Select
          label="统计周期"
          value={period === "all" && era !== "all" ? "era" : period}
          options={{ "7d": "近 7 天", "30d": "近 30 天", era: "整个所选环境", all: "全部历史" }}
          change={(v) =>
            v === "era"
              ? setFilter({ period: "all", era: era === "all" ? "current" : era })
              : v === "all"
                ? setFilter({ period: "all", era: "all" })
                : setFilter({ period: v })
          }
        />
        <Select label="环境" value={era} options={eraOptions} change={(v) => setFilter({ era: v })} />
        <Select
          label="对局模式"
          value={queue}
          options={queues}
          change={(v) => setFilter({ queue: v, level: v === "casual" ? "all" : level })}
        />
        <Select label="赛制" value={format} options={formats} change={(v) => setFilter({ format: v })} />
        <Select
          label="玩家水平"
          value={level}
          options={levels}
          change={(v) => setFilter({ level: v, queue: v === "elite" ? "ranked" : queue })}
        />
        <button onClick={refresh}>刷新</button>
        <button onClick={shareView}>分享当前视图</button>
        {share && <output>{share}</output>}
        {showChampions && (
          <>
            <button onClick={onChampionRules}>最强使用者规则</button>
            <a className={styles.link} href="/home?view=leaderboard">
              玩家排位榜
            </a>
          </>
        )}
      </section>
      <nav className={styles.tabs} aria-label="统计栏目">
        {Object.entries(tabs).map(([k, v]) => (
          <button key={k} aria-pressed={tab === k} onClick={() => go({ tab: k, opponent: null, from: null })}>
            {v}
          </button>
        ))}
      </nav>
      <section className={styles.panel}>
        {raw.error ? (
          <p role="status">{raw.error}</p>
        ) : !board?.data ? (
          <p role="status">正在读取统计快照…</p>
        ) : (
          <>
            {opponent &&
              from &&
              (pair.error ? (
                <p>{pair.error}</p>
              ) : pair.report ? (
                <PairDetail
                  leader={from}
                  opponent={opponent}
                  pair={pair.report.data}
                  swap={() => go({ tab, from: opponent, opponent: from })}
                  close={() => go({ tab, opponent: null, from: null })}
                />
              ) : (
                <p>正在读取对阵详情…</p>
              ))}
            {tab === "ranking" ? (
              <>
                <Trend rows={board.data.trend} title="每日有效对局" />
                <div className={styles.controls}>
                  <input
                    aria-label="搜索排行榜"
                    placeholder="搜索 Leader 名称、卡号或卡包"
                    value={keyword}
                    onChange={(e) => go({ tab, mq: e.target.value }, true)}
                  />
                  <Select
                    label="最低出场数"
                    value={String(minimum)}
                    options={minimums}
                    change={(v) => {
                      setStoredTier(v as LeaderFilterTier);
                      writeLeaderFilterTier(getLeaderFilterTierStorage(), v as LeaderFilterTier);
                      go({ tab, min: v });
                    }}
                  />
                  <Select label="排序" value={sort} options={sorts} change={(v) => go({ tab, sort: v })} />
                  <small>{sorted.length} 位 Leader</small>
                </div>
                <div className={styles.tableWrap} data-period={period} data-era={era} data-snapshot={board.version}>
                  <table>
                    <thead>
                      <tr>
                        <th>排名</th>
                        <th>Leader</th>
                        <th>出场数</th>
                        <th>独立玩家</th>
                        <th>使用率</th>
                        <th>总胜率</th>
                        <th>先手胜率</th>
                        <th>后手胜率</th>
                        <th title="95% 威尔逊区间下界">胜率下限</th>
                        <th title="总胜率加上所遇对手的加权平均胜率与 50% 的差，排除镜像">对手校正</th>
                        <th title="与上一等长周期的胜率差，单位为百分点">胜率变化</th>
                        <th>使用率变化</th>
                        {showChampions && <th>最强使用者</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {sorted.map(({ leader: l, rank }) => (
                        <tr key={l.code}>
                          <td>{rank}</td>
                          <th>
                            <button
                              onClick={() =>
                                go({
                                  tab: "leader",
                                  leader: l.code,
                                  sub: "overview",
                                  opponent: null,
                                  from: null,
                                })
                              }
                            >
                              <CardLabel code={l.code} />
                            </button>
                          </th>
                          <td>{l.games.toLocaleString()}</td>
                          <td>{l.players.toLocaleString()}</td>
                          <td>{pct(l.usage)}</td>
                          <td>
                            <b>{pct(l.rate)}</b>
                          </td>
                          <td title={l.firstGames + " 场"}>{pct(l.firstRate)}</td>
                          <td title={l.secondGames + " 场"}>{pct(l.secondRate)}</td>
                          <td>{pct(l.lower)}</td>
                          <td>{pct(l.adjusted)}</td>
                          <td>{points(l.delta)}</td>
                          <td>{points(l.usageDelta)}</td>
                          {showChampions && <td>{champions.get(l.code) ?? "—"}</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!sorted.length && <p>当前筛选下没有符合条件的 Leader。</p>}
              </>
            ) : tab === "leader" ? (
              <>
                <div className={styles.controls}>
                  <input
                    aria-label="查找 Leader"
                    placeholder="输入 Leader 名称或卡号"
                    value={leaderSearch}
                    onChange={(e) => setLeaderSearch(e.target.value)}
                  />
                  <label className={styles.field}>
                    选择 Leader
                    <select
                      value={selected?.code ?? ""}
                      onChange={(e) => go({ tab, leader: e.target.value, opponent: null, from: null })}
                    >
                      {!selected && <option value="">请选择</option>}
                      {leaders
                        .filter((l) => l.code === selected?.code || matchesCode(l.code, leaderSearch))
                        .map((l) => (
                          <option key={l.code} value={l.code}>
                            {nameOf(l.code)} · {l.code}
                          </option>
                        ))}
                    </select>
                  </label>
                </div>
                {selected ? (
                  <MetaLeaderAnalysis
                    leader={selected}
                    tab={sub}
                    query={query}
                    expired={refresh}
                    navigate={go}
                    onPair={openPair}
                  />
                ) : (
                  <p>所选范围内暂无该 Leader 的出场记录。</p>
                )}
              </>
            ) : (
              <MetaMatchups
                board={board}
                query={query}
                expired={refresh}
                label={[periods[period], eraOptions[era], queues[queue], formats[format], levels[level]].join(
                  " · ",
                )}
                period={period}
                pinned={params.get("pin") ?? ""}
                onPin={(code) => go({ tab, pin: code })}
                onPair={openPair}
              />
            )}
          </>
        )}
      </section>
    </section>
  );
}
