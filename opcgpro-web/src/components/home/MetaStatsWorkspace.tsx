"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Info } from "lucide-react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { loadAllCards } from "@/data/CardLoader";
import { HomeRequest } from "@/net/HomeProtocol";
import { useNetStore } from "@/store/netStore";
import {
  environments,
  formats,
  levels,
  matchesCode,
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
import { UsageRankCard, WinRateRankCard } from "./MetaRankCards";
import MetaLeaderAnalysis, { LeaderProfile } from "./MetaLeaderAnalysis";
import MetaLeaderPicker from "./MetaLeaderPicker";
import MetaMatchups from "./MetaMatchups";
import { CardLabel, PairDetail, Select, Trend } from "./MetaStatsParts";
import styles from "./MetaStats.module.css";
import { SelectField } from "@/components/ui/FormControls";
import { PillTabList } from "@/components/ui/PillTabList";
import { BTN_SECONDARY, EMPTY, FIELD_UNDERLINE, TAB_ACTIVE, TAB_BASE, TAB_IDLE } from "@/components/ui/SiteChrome";

const tabs = { ranking: "环境概览", leader: "Leader分析", matrix: "对阵一图流" };
const TITLE: Record<string, string> = { ranking: "数据统计 · 环境概览", leader: "数据统计 · Leader分析", matrix: "数据统计 · 对阵一图流", players: "数据统计 · 排行榜" };
const EYEBROW: Record<string, string> = {
  ranking: "Statistics · Meta Overview",
  leader: "Statistics · Leader Analysis",
  matrix: "Statistics · Matchup Matrix",
  players: "Statistics · Rankings",
};
const playerTabs = { ...tabs, players: "排行榜" };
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
const TierStudio = dynamic(() => import("../collection/TierStudio"));

export default function MetaStatsWorkspace(props: Parameters<typeof StatsContent>[0]) {
  const params = useSearchParams();
  if (params.get("tab") === "tiers") {
    const shared = params.get("sub");
    return <TierStudio key={shared} shared={shared} />;
  }
  return <StatsContent {...props} />;
}

function StatsContent({
  initialLeader,
  initialMatchups,
  playerRankings,
  onChampionRules,
}: {
  initialLeader?: string;
  initialMatchups?: boolean;
  playerRankings?: ReactNode;
  onChampionRules?: () => void;
}) {
  const loggedIn = useNetStore((s) => s.loggedIn);
  const championship = useNetStore((s) => s.leaderLeaderboard);
  const params = useSearchParams();
  const [boot, setBoot] = useState(false);
  const [, setCards] = useState(false);
  useEffect(() => {
    setBoot(true);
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
  const metaTab = valid(
    params.get("tab"),
    tabs,
    initialMatchups || params.get("matchups") === "1"
      ? "matrix"
      : initialLeader || params.has("leader")
        ? "leader"
        : "ranking",
  );
  const canViewPlayers = !!playerRankings && loggedIn;
  const viewingPlayers = canViewPlayers && (params.get("tab") === "players" || params.get("view") === "leaderboard");
  const tab = viewingPlayers ? "players" : metaTab;
  const sub = valid(params.get("sub"), sections, "overview");
  const period = valid(params.get("period"), periods, "30d");
  const rawEra = params.get("era") ?? "current";
  const era = /^[a-z0-9-]{1,32}$/.test(rawEra) ? rawEra : "current";
  const queue = valid(params.get("queue"), queues, "all"),
    format = valid(params.get("format"), formats, "all"),
    level = valid(params.get("level"), levels, "all");
  const minimum = valid(params.get("min"), minimums, "all");
  const sort = valid(params.get("sort"), sorts, "usage");
  const keyword = params.get("mq") ?? "";
  const scope = new URLSearchParams({ period, era, queue, format, level }).toString();
  const boardQuery =
    scope + "&section=board&refresh=" + revision + (version ? "&version=" + encodeURIComponent(version) : "");
  const raw = useReport<Board>(boot && !viewingPlayers ? boardQuery : null, refresh);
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
    !viewingPlayers && opponent && from && board
      ? query +
          "&section=pair&leader=" +
          encodeURIComponent(from) +
          "&opponent=" +
          encodeURIComponent(opponent)
      : null,
    refresh,
  );
  const [filtersOpen, setFiltersOpen] = useState(false);
  const changedFilters = [
    era !== "current" && (eraOptions[era] ?? era),
    queue !== "all" && queues[queue],
    format !== "all" && formats[format],
    level !== "all" && levels[level],
  ].filter(Boolean);
  const [share, setShare] = useState("");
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
  const sorted = ranked.slice(0, 30)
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

  const totalGames = board?.data?.total;
  const scopeNote = board?.data
    ? `${board.since ?? EMPTY} 至 ${board.until ?? EMPTY} · ${board.data.total.toLocaleString()} 场有效对局`
    : `读取中 ${EMPTY}`;
  const tabButton = (key: string, label: string) => (
    <button
      key={key}
      type="button"
      aria-pressed={tab === key}
      onClick={() => go({ tab: key, opponent: null, from: null })}
      className={TAB_BASE + " " + (tab === key ? TAB_ACTIVE : TAB_IDLE)}
    >
      {label}
    </button>
  );

  return (
    <section
      data-paper-ui
      data-testid="stats-page-scroll"
      ref={scroll}
      className={styles.page + (viewingPlayers ? " flex min-h-0 flex-col" : "")}
    >
      {/* 1) 页头：眉标 + 标题 + 同周期说明 */}
      <header className="shrink-0 border-b border-outline bg-surface">
        <div className="stitch-container flex flex-wrap items-end justify-between gap-2.5 px-page-margin pb-2.5 pt-3.5">
          <div className="flex min-w-0 flex-col gap-1 max-sm:w-full">
            <p className="hidden text-label-sm uppercase tracking-widest sm:block text-on-surface-muted">{EYEBROW[tab] ?? "Statistics"}</p>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h1 className="font-display text-headline-lg leading-tight text-on-surface sm:text-display-lg">{TITLE[tab] ?? "数据统计"}</h1>
              {!viewingPlayers && <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">{scopeNote}</span>}
            </div>
          </div>
          {!viewingPlayers && (
            <>
              <label className="flex shrink-0 items-center gap-2">
                <span className="whitespace-nowrap text-label-sm text-on-surface-muted">统计周期</span>
                <SelectField
                  id="stats-period"
                  aria-label="统计周期"
                  value={period === "all" && era !== "all" ? "era" : period}
                  onChange={(event) => {
                    const v = event.target.value;
                    if (v === "era") setFilter({ period: "all", era: era === "all" ? "current" : era });
                    else if (v === "all") setFilter({ period: "all", era: "all" });
                    else setFilter({ period: v as typeof period });
                  }}
                  className="w-auto min-w-[8rem] py-1.5 pl-2.5"
                  wrapperClassName="w-auto min-w-[8rem]"
                >
                  <option value="7d">近 7 天</option>
                  <option value="30d">近 30 天</option>
                  <option value="era">整个所选环境</option>
                  <option value="all">全部历史</option>
                </SelectField>
              </label>
              <button type="button" className={BTN_SECONDARY + " px-3 sm:hidden"} aria-controls="stats-filters"
                aria-expanded={filtersOpen} onClick={() => setFiltersOpen(open => !open)}>
                {filtersOpen ? "收起" : "筛选"}{changedFilters.length > 0 && " · " + changedFilters.length}
              </button>
            </>
          )}
        </div>

        {!viewingPlayers && changedFilters.length > 0 && (
          <div className="flex items-center justify-between gap-2 px-4 text-sm sm:hidden">
            <span className="min-w-0 break-words text-on-surface-muted">{changedFilters.join(" · ")}</span>
            <button type="button" className="min-h-11 shrink-0 px-1 font-semibold text-primary"
              onClick={() => setFilter({ era: null, queue: null, format: null, level: null, period: period === "all" ? null : period })}>
              重置筛选
            </button>
          </div>
        )}

        {/* 公共筛选：窄屏按两列等宽换行，宽屏同一行 */}
        {!viewingPlayers && (
          <div
            id="stats-filters" aria-label="公共筛选" data-open={filtersOpen}
            className="stitch-container hidden grid-cols-2 data-[open=true]:grid sm:grid lg:data-[open=true]:flex items-end gap-x-3 gap-y-2 px-page-margin pb-2.5 sm:grid-cols-3 lg:flex lg:flex-wrap"
          >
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
            <div className="col-span-2 flex flex-wrap items-center gap-2 sm:col-span-3 lg:col-span-1">
              <button type="button" onClick={refresh} className={BTN_SECONDARY + " px-3"}>刷新</button>
              <button type="button" onClick={shareView} className={BTN_SECONDARY + " px-3"}>分享当前视图</button>
              {showChampions && (
                <button type="button" onClick={onChampionRules} className={BTN_SECONDARY + " whitespace-nowrap px-3"}>最强使用者规则</button>
              )}
            </div>
            {share && <output className="col-span-2 w-full font-mono text-mono-sm text-on-surface-muted sm:col-span-3 lg:col-span-1">{share}</output>}
          </div>
        )}

        {/* 2) 统计子导航：原型为底色容器 + 主色胶囊选中态 */}
        <div className="stitch-container px-page-margin pb-3">
          <PillTabList
            as="nav"
            aria-label="数据统计子导航"
            className={styles.tabs + " w-fit"}
          >
            {Object.entries(canViewPlayers ? playerTabs : tabs).map(([k, v]) => tabButton(k, v))}
            <button type="button" className={TAB_BASE + " " + TAB_IDLE}
              onClick={() => go({ tab: "tiers", sub: null })}>自制强度榜</button>
          </PillTabList>
        </div>
      </header>

      {/* 3) 主内容。玩家排行榜自带内部滚动，单独占满剩余高度，不套统计页的内边距容器。 */}
      {viewingPlayers ? (
        <div className="min-h-0 flex-1">{playerRankings}</div>
      ) : (
        <div className="stitch-container flex min-h-0 flex-col gap-5 px-page-margin py-4">
          {raw.error ? (
              <p role="status" className="rounded-[12px] border border-error/40 bg-error/5 px-4 py-3 text-body-sm text-error">{raw.error}</p>
            ) : !board?.data ? (
              <p role="status" className="rounded-[12px] border border-outline bg-surface px-4 py-6 text-center text-body-sm text-on-surface-muted">
                正在读取统计快照… {EMPTY}
              </p>
            ) : (
              <>
                {opponent &&
                  from &&
                  (pair.error ? (
                    <p className="rounded-[12px] border border-error/40 bg-error/5 px-4 py-3 text-body-sm text-error">{pair.error}</p>
                  ) : pair.report ? (
                    <div className="rounded-[12px] border border-outline bg-surface p-6 shadow-sm">
                      <PairDetail
                        leader={from}
                        opponent={opponent}
                        pair={pair.report.data}
                        swap={() => go({ tab, from: opponent, opponent: from })}
                        close={() => go({ tab, opponent: null, from: null })}
                      />
                      <Link className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-primary px-5 font-bold text-on-primary"
                        href={"/study?tab=pair&leader="+encodeURIComponent(from)+"&opponent="+encodeURIComponent(opponent)}>
                        带这组对阵去练习 →
                      </Link>
                    </div>
                  ) : (
                    <p className="text-body-sm text-on-surface-muted">正在读取对阵详情… {EMPTY}</p>
                  ))}
                {tab === "ranking" ? (
                  <>
                    {/* 环境概览：双栏全宽「领袖使用率 / 领袖胜率」卡图饼图 + 排行 */}
                    <div className="grid min-w-0 grid-cols-1 gap-6">
                      <UsageRankCard
                        rows={sorted.map((x) => x.leader)}
                        totalGames={totalGames}
                        onOpenMatrix={() => go({ tab: "matrix", opponent: null, from: null })}
                        onSelectLeader={(code) => go({ tab: "leader", leader: code })}
                      />
                      <WinRateRankCard
                        rows={sorted.map((x) => x.leader)}
                        totalGames={totalGames}
                        onOpenMatrix={() => go({ tab: "matrix", opponent: null, from: null })}
                        onSelectLeader={(code) => go({ tab: "leader", leader: code })}
                      />
                    </div>
                    {/* 口径说明条 */}
                    <section
                      aria-label="口径说明"
                      className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-outline bg-surface px-5 py-3.5 shadow-sm"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <Info size={18} aria-hidden="true" className="text-primary" />
                        <span className="text-label-sm text-on-surface">口径说明：</span>
                        <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
                          {[
                            periods[period],
                            `样本量 ${(board.data.total ?? 0).toLocaleString()}`,
                            `更新于 ${board.version ? snapshotTime(board.version) : EMPTY}`,
                          ].join(" · ")}
                        </span>
                      </div>
                      <span className="text-label-sm text-on-surface-muted">有效公开对局 · 第 5 回合起计入，掉线结束的对局除外</span>
                    </section>
                    {/* 每日有效对局趋势 */}
                    <div className="rounded-[12px] border border-outline bg-surface p-5 shadow-sm">
                      <Trend rows={board.data.trend} title="每日有效对局" />
                    </div>
                    {/* 完整数据表：原型之外的明细，折叠保留 */}
                    <details className="min-w-0 max-w-full overflow-hidden rounded-[12px] border border-outline bg-surface shadow-sm">
                      <summary className="cursor-pointer px-5 py-3 text-label-md text-on-surface">完整数据表 · {sorted.length} 位 Leader</summary>
                      <section aria-label="排行筛选" className="flex flex-wrap items-center gap-3 border-t border-outline px-5 py-4">
                        <label className="flex min-w-[220px] flex-1 items-center gap-2">
                          <span className="sr-only">搜索排行榜</span>
                          <input
                            aria-label="搜索排行榜"
                            placeholder="搜索 Leader 名称、卡号或卡包"
                            value={keyword}
                            onChange={(e) => go({ tab, mq: e.target.value }, true)}
                            className={FIELD_UNDERLINE}
                          />
                        </label>
                        <Select
                          label="最低出场数"
                          value={String(minimum)}
                          options={minimums}
                          change={(v) => go({ tab, min: v })}
                        />
                        <Select label="排序" value={sort} options={sorts} change={(v) => go({ tab, sort: v })} />
                        <small className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
                          榜单前 30 · 当前 {sorted.length} 位 Leader
                        </small>
                      </section>
                      <div
                        className="max-w-full overflow-x-auto border-t border-outline"
                        data-period={period}
                        data-era={era}
                        data-snapshot={board.version}
                      >
                        <table className="w-full border-collapse text-left text-body-sm [&_tbody_tr:hover]:bg-surface-background [&_tbody_tr+tr]:border-t [&_tbody_tr+tr]:border-outline [&_td]:px-3 [&_td]:py-2.5 [&_td]:tabular-nums [&_th]:px-3 [&_th]:py-2.5 [&_thead]:border-b [&_thead]:border-outline [&_thead]:bg-surface-background [&_thead_th]:whitespace-nowrap [&_thead_th]:text-label-sm [&_thead_th]:text-on-surface-muted">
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
                                <td className="text-on-surface-muted">{rank}</td>
                                <th className="text-label-md text-on-surface">
                                  <button
                                    type="button"
                                    className="text-left text-primary hover:underline"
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
                                  <b className="text-on-surface">{pct(l.rate)}</b>
                                </td>
                                <td title={l.firstGames + " 场"}>{pct(l.firstRate)}</td>
                                <td title={l.secondGames + " 场"}>{pct(l.secondRate)}</td>
                                <td>{pct(l.lower)}</td>
                                <td>{pct(l.adjusted)}</td>
                                <td>{points(l.delta)}</td>
                                <td>{points(l.usageDelta)}</td>
                                {showChampions && <td>{champions.get(l.code) ?? EMPTY}</td>}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        {!sorted.length && <p className="px-5 pb-4 text-body-sm text-on-surface-muted">当前筛选下没有符合条件的 Leader。</p>}
                      </div>
                    </details>
                  </>
                ) : tab === "leader" ? (
                  <div className={styles.analysis}>
                    {/* 左侧 4 栏：领袖搜索 + 颜色筛选 + 卡网格（参考稿 aside） */}
                    <aside aria-label="领袖选择" className={styles.profile}>
                      <div className="rounded-[12px] border border-outline bg-surface p-4 shadow-sm">
                        <MetaLeaderPicker
                          key={scope}
                          leaders={leaders}
                          selected={selected?.code}
                          onSelect={(code) => go({ tab, leader: code, opponent: null, from: null })}
                        />
                      </div>
                    </aside>
                    {/* 右侧 8 栏：当前分析领袖 + 分析内容 */}
                    <div className={styles.analysisBody}>
                      {selected ? (
                        <>
                          <LeaderProfile leader={selected} />
                          <MetaLeaderAnalysis
                            key={query + selected.code}
                            leader={selected}
                            tab={sub}
                            query={query}
                            expired={refresh}
                            navigate={go}
                            onPair={openPair}
                          />
                        </>
                      ) : (
                        <section className="flex flex-col items-center gap-3 rounded-[12px] border border-outline bg-surface p-8 text-center shadow-sm">
                          <h2 className="font-display text-headline-md text-on-surface">所选范围内暂无该领袖的出场记录</h2>
                          <p className="text-body-sm text-on-surface-muted">调整上方环境、模式或统计周期后重试。</p>
                        </section>
                      )}
                    </div>
                  </div>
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
        </div>
      )}
    </section>
  );
}
