"use client";

import { useCardArtVersion } from "@/hooks/useCardArtVersion";
import port from "./Campaign.module.css";
import MetaStatsWorkspace from "./MetaStatsWorkspace";
import PlayerName from "@/components/ui/PlayerName";
import { isHunterAffiliation } from "@/lib/rankAffiliation";
import { AffiliationBadge } from "@/components/ui/HunterIdentity";
import { displayedSeasonTitle } from "@/lib/seasonTitles";
import HunterDefeatCount, { HunterSkullIcon } from "@/components/ui/HunterDefeatCount";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { useLanguage } from "@/i18n/LanguageProvider";
import { HomeRequest } from "@/net/HomeProtocol";
import { leaderMatchupKey, useNetStore } from "@/store/netStore";
import { getCard, loadAllCards } from "@/data/CardLoader";
import { advanceImageFallback, CARD_BACK_SRC, thumbSrc } from "@/lib/sprite";
import { formatRankBounty } from "@/lib/rankBounty";
import { isRankSnapshotStale } from "@/lib/rankSnapshotState";
import { useProfileQuery } from "@/net/profileInsights";
import { RankFilters } from "./RankInsights";
import { LeaderChampionBadge, LeaderChampionBadgeList } from "@/components/ui/LeaderChampionBadge";
import RankTierBadge from "@/components/ui/RankTierBadge";
import Modal from "@/components/ui/Modal";
import { PillTabList } from "@/components/ui/PillTabList";
import { BTN_PRIMARY, TAB_ACTIVE, TAB_BASE, TAB_IDLE } from "@/components/ui/SiteChrome";
import { SearchField } from "@/components/ui/FormControls";
import {
  nextLeaderLeaderboardSort,
  sortLeaderLeaderboardItems,
  type LeaderLeaderboardSortKey,
  type LeaderLeaderboardSortState,
} from "@/lib/leaderLeaderboardSort";
import {
  DEFAULT_LEADER_FILTER_TIER,
  getLeaderFilterTierStorage,
  readLeaderFilterTier,
  writeLeaderFilterTier,
} from "@/lib/leaderFilterTier";
import {
  downloadLeaderMatchupMatrixImage,
  generateLeaderMatchupMatrixImage,
} from "@/lib/leaderMatchupMatrixExport";
import type { FactionStanding, LeaderboardPeriod, LeaderFilterTier, LeaderLeaderboardItem, RankFaction, RankedMode, RankLeaderboardItem } from "@/types/net";
import LeaderMatchupBreakdown from "./LeaderMatchupBreakdown";
import LeaderMatchupMatrix from "./LeaderMatchupMatrix";

const PERIODS: Array<{ value: LeaderboardPeriod; label: string }> = [
  { value: "7d", label: "近 7 天" },
  { value: "30d", label: "近 30 天" },
  { value: "all", label: "全部" },
];

const FILTER_TIERS: Array<{ value: LeaderFilterTier; label: string; title: string }> = [
  { value: "100", label: "100 场", title: "所选周期内至少 100 场" },
  { value: "300", label: "300 场", title: "所选周期内至少 300 场" },
  { value: "500", label: "500 场", title: "所选周期内至少 500 场" },
  { value: "1000", label: "1000 场", title: "所选周期内至少 1000 场" },
  { value: "3000", label: "3000 场", title: "所选周期内至少 3000 场" },
  { value: "all", label: "全部", title: "不按场次隐藏 Leader" },
];


function RankedMobileRow({ item, pinned = false }: { item: RankLeaderboardItem; pinned?: boolean }) {
  return (
    <li className={`p-3 ${pinned ? "bg-primary-tint ring-1 ring-inset ring-primary/40" : ""}`}>
      {pinned && <p className="mb-2 text-xs font-black tracking-[0.18em] text-primary">我的排名</p>}
      <div className="flex items-center gap-3">
        <span className={`w-9 shrink-0 text-center text-lg font-black ${item.rank <= 3 ? "text-primary" : "text-on-surface"}`}>#{item.rank}</span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <p className="min-w-0 text-sm font-bold text-on-surface"><PlayerName name={item.displayName} fallbackSeasonTitle={displayedSeasonTitle(item)} /></p>
            <LeaderChampionBadgeList leaderNumbers={item.championLeaderNumbers} maxVisible={1} />
          </div>
          <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-on-surface-muted">
            <span><AffiliationBadge faction={item.faction} /></span>
            <span aria-hidden="true">·</span>
            <RankTierBadge faction={item.faction} tier={item.tier} division={item.division} />
          </div>
          <p className="mt-1 break-words text-label-sm leading-4 text-on-surface/80">擅长 {item.favoriteLeader ? getCard(item.favoriteLeader)?.name ?? item.favoriteLeader : "暂无统计"}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="max-w-28 break-words text-label-md font-black leading-5 text-primary @[480px]:text-sm">{isHunterAffiliation(item.faction) ? <HunterDefeatCount value={item.rankPoints}/> : formatRankBounty(item.rankPoints)}</p>
          <p className="text-xs text-on-surface-muted">{isHunterAffiliation(item.faction) ? "累计击败数量" : "悬赏金"}</p>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-surface/90 px-3 py-2.5 text-center text-xs">
        <div><p className="font-bold text-on-surface">{item.games}</p><p className="mt-1 text-on-surface-muted">场次</p></div>
        <div><p><span className="text-success">{item.wins}</span><span className="mx-1 text-outline-strong">-</span><span className="text-error">{item.games - item.wins}</span></p><p className="mt-1 text-on-surface-muted">战绩</p></div>
        <div><p className="font-bold text-primary">{item.winRate.toFixed(1)}%</p><p className="mt-1 text-on-surface-muted">胜率</p></div>
      </div>
    </li>
  );
}

function RankedDesktopRow({ item, pinned = false }: { item: RankLeaderboardItem; pinned?: boolean }) {
  return (
    <tr className={`transition-colors ${pinned ? "bg-primary-tint ring-1 ring-inset ring-primary/40" : "hover:bg-surface/80"}`}>
      <td className={`w-20 px-4 py-3 text-center font-black ${item.rank <= 3 ? "text-primary" : "text-on-surface"}`}>#{item.rank}</td>
      <td className="px-3 py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="min-w-0 text-sm font-bold text-on-surface"><PlayerName name={item.displayName} fallbackSeasonTitle={displayedSeasonTitle(item)} /></span>
          {pinned && <span className="shrink-0 rounded bg-primary/20 px-1.5 py-0.5 text-xs font-black text-primary">我</span>}
          <LeaderChampionBadgeList leaderNumbers={item.championLeaderNumbers} />
        </div>
      </td>
      <td className="px-3 py-3 text-sm text-on-surface"><AffiliationBadge faction={item.faction} /></td>
      <td className="px-3 py-3 text-sm text-on-surface"><RankTierBadge faction={item.faction} tier={item.tier} division={item.division} /></td>
      <td className="px-3 py-3 text-sm text-on-surface/80">{item.favoriteLeader ? getCard(item.favoriteLeader)?.name ?? item.favoriteLeader : "暂无统计"}</td>
      <td className="whitespace-nowrap px-3 py-3 text-right text-sm font-black text-primary">{isHunterAffiliation(item.faction) ? <HunterDefeatCount value={item.rankPoints}/> : formatRankBounty(item.rankPoints)}</td>
      <td className="px-3 py-3 text-right text-sm text-on-surface">{item.games}</td>
      <td className="px-3 py-3 text-right text-sm"><span className="text-success">{item.wins}</span><span className="mx-1 text-outline-strong">-</span><span className="text-error">{item.games - item.wins}</span></td>
      <td className="px-4 py-3 text-right text-sm font-bold text-primary">{item.winRate.toFixed(1)}%</td>
    </tr>
  );
}

function RankedTable({ items, isHunterSeason, pinned = false }: { items: RankLeaderboardItem[]; isHunterSeason: boolean; pinned?: boolean }) {
  return (
    <table className="hidden w-full min-w-[720px] table-fixed border-collapse text-left @[1024px]:table">
      {!pinned && <thead className="sticky top-0 z-10 bg-surface text-[13px] font-semibold uppercase tracking-wide text-on-surface-muted">
        <tr>
          <th className="w-20 whitespace-nowrap px-4 py-3 text-center">排名</th>
          <th className="w-[22%] whitespace-nowrap px-3 py-3">昵称</th>
          <th className="w-[10%] whitespace-nowrap px-3 py-3">{isHunterSeason ? "海域" : "阵营"}</th>
          <th className="w-[13%] whitespace-nowrap px-3 py-3">段位</th>
          <th className="w-[17%] whitespace-nowrap px-3 py-3">最擅长 Leader</th>
          <th className="w-[14%] whitespace-nowrap px-3 py-3 text-right">{isHunterSeason ? <span className="inline-flex items-center gap-1">累计 <HunterSkullIcon/><span className="sr-only">击败数量</span></span> : "悬赏金"}</th>
          <th className="w-[8%] whitespace-nowrap px-3 py-3 text-right">场次</th>
          <th className="w-[8%] whitespace-nowrap px-3 py-3 text-right">战绩</th>
          <th className="w-[8%] whitespace-nowrap px-4 py-3 text-right">胜率</th>
        </tr>
      </thead>}
      <tbody className="divide-y divide-outline/80">
        {items.map((item) => <RankedDesktopRow key={`${item.rank}-${item.displayName}-${pinned ? "mine" : "rank"}`} item={item} pinned={pinned} />)}
      </tbody>
    </table>
  );
}

function RankedLeaderboard({ items: globalItems, standings, isHunterSeason, mode, version }: {
  items: RankLeaderboardItem[]; standings: FactionStanding[]; isHunterSeason: boolean; mode: RankedMode; version: number | null;
}) {
  const [selectedFaction, setSelectedFaction] = useState<RankFaction | null>(null);
  const [region, setRegion] = useState("");
  const insights = useProfileQuery("rank", { mode, region }, String(version));
  const items = region ? insights.data?.players ?? [] : globalItems;
  const topItems = selectedFaction
    ? items
        .filter((item) => item.faction === selectedFaction && item.factionRank <= 100)
        .sort((a, b) => a.factionRank - b.factionRank)
        .map((item) => ({ ...item, rank: item.factionRank }))
    : items.filter((item) => item.rank <= 100);
  const currentPlayerSource = items.find((item) => item.isCurrentPlayer);
  const currentPlayer = currentPlayerSource
    && (!selectedFaction || currentPlayerSource.faction === selectedFaction)
    ? { ...currentPlayerSource, rank: selectedFaction ? currentPlayerSource.factionRank : currentPlayerSource.rank }
    : undefined;

  return (
    <div className="@[640px]:flex @[640px]:h-full @[640px]:min-h-0 @[640px]:flex-col">
      <div
        data-testid="ranked-leaderboard-scroll"
        className="overflow-visible @[640px]:min-h-0 @[640px]:flex-1 @[640px]:touch-pan-y @[640px]:overflow-y-auto @[640px]:overscroll-contain @[640px]:[-webkit-overflow-scrolling:touch]"
      >
        <div className="border-b border-outline bg-surface-background/90 p-2.5">
          <RankFilters region={region} onRegion={setRegion} {...insights} />
          <div className="grid grid-cols-2 gap-2 @[720px]:grid-cols-4">
            <button
              type="button"
              onClick={() => setSelectedFaction(null)}
              className={`min-h-11 rounded-lg border px-3 py-2 text-left text-sm ${selectedFaction === null ? "border-primary bg-primary-tint text-on-surface" : "border-outline bg-surface text-on-surface-muted"}`}
            >
              <strong className="block">{region ? "地区个人榜" : "全服个人榜"}</strong>
              <span className="mt-1 block text-xs text-on-surface-muted">{region ? "按地区排名查看" : "按全服排名查看"}</span>
            </button>
            {standings.map((standing) => (
              <button
                key={standing.faction}
                type="button"
                onClick={() => setSelectedFaction(standing.faction)}
                className={`min-h-11 rounded-lg border px-3 py-2 text-left text-sm ${selectedFaction === standing.faction ? "border-primary bg-primary-tint text-on-surface" : "border-outline bg-surface text-on-surface-muted"}`}
              >
                <span className="flex items-center justify-between gap-2"><strong><AffiliationBadge faction={standing.faction} /></strong><b className="text-warning">#{standing.rank}</b></span>
                <span className="mt-1 block text-xs text-on-surface-muted">{isHunterSeason ? <HunterDefeatCount value={standing.totalRankPoints}/> : formatRankBounty(standing.totalRankPoints)} · {standing.playerCount} 人</span>
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs leading-5 text-on-surface-muted">{isHunterSeason ? "海域总分为成员累计击败数量之和；击败结算前非零领先海域玩家，击败数量额外 +1。公共榜单每 10 分钟更新，奖励以实时总分为准。" : "阵营总赏金为已定级成员的悬赏金之和。公共榜单每 10 分钟更新。"}</p>
        </div>
        <div>
          {topItems.length === 0 && !currentPlayer && (!region || insights.data) && (
            <p className="py-16 text-center text-sm text-on-surface-muted">
              {region || selectedFaction ? "当前筛选条件下暂无上榜玩家。" : isHunterSeason ? "本赛季暂时还没有出海的猎人。" : "完成 5 场定级赛后即可上榜。"}
            </p>
          )}
          <ul className="divide-y divide-outline/80 @[1024px]:hidden">
            {topItems.map((item) => <RankedMobileRow key={`${item.rank}-${item.displayName}`} item={item} />)}
          </ul>
          <RankedTable items={topItems} isHunterSeason={isHunterSeason} />
        </div>
      </div>
      {currentPlayer && (
        <div className="shrink-0 border-t-2 border-primary/50 bg-surface-background shadow-lg">
          <ul className="@[1024px]:hidden"><RankedMobileRow item={currentPlayer} pinned /></ul>
          <RankedTable items={[currentPlayer]} pinned isHunterSeason={isHunterSeason} />
        </div>
      )}
    </div>
  );
}

function percent(value: number | null): string {
  return value == null ? "—" : `${(value * 100).toFixed(1)}%`;
}

function ChampionRulesModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      eyebrow="Ranking · Top User Rules"
      title="最强使用者规则"
      size="w680"
      mobileSheet
      footer={
        <button type="button" onClick={onClose} className={BTN_PRIMARY + " px-6"}>
          知道了
        </button>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline gap-3 border-b border-outline pb-3">
          <span className="text-label-sm text-on-surface-muted">称号评选说明</span>
        </div>
        <p className="text-body-sm leading-6 text-on-surface-muted">
          每个 Leader 都会单独评选一名全服最强使用者。评选固定采用<strong className="text-on-surface">近 30 日</strong>数据，
          不会随榜单当前选择的“近 7 天 / 近 30 天 / 全部”切换。
        </p>
        <ol className="flex list-decimal flex-col gap-3 pl-5 text-body-sm leading-6 text-on-surface-muted marker:font-bold marker:text-primary">
          <li>
            默认需使用该 Leader 完成至少 <strong className="text-on-surface">50 场</strong>有效公开对局；若该 Leader 近 30 日全服总场次少于
            <strong className="text-on-surface"> 1000 局</strong>，候选门槛降为 <strong className="text-on-surface">30 场</strong>。
            全服总场次按对局计，同 Leader 镜像局只算一局；个人场次按玩家实际出场计。
          </li>
          <li>
            候选人还需在至少 <strong className="text-on-surface">5 个 UTC+8 自然日</strong>参赛，并遇到至少
            <strong className="text-on-surface"> 15 名不同对手</strong>；对手仅以服务器匿名标识去重。
          </li>
          <li>
            只统计排位、休闲匹配和普通公开匹配；好友房、房间码及机器人对局不计入。
          </li>
          <li>
            少于 8 回合、掉线结束、没有明确胜负或同账号之间的对局不计入。
          </li>
          <li>
            候选人按 <strong className="text-on-surface">贝叶斯修正胜率</strong>排名。服务器先用该 Leader 近 30 日其他玩家战绩作为基准；
            计算某位候选时会排除其本人对局，镜像局会整局排除，再以 <strong className="text-on-surface">50 场、50% 胜率</strong>平滑基准。
            候选战绩最后按 <strong className="text-on-surface">20 场等效样本</strong>向该基准收缩，降低小样本连胜优势。
          </li>
          <li>
            得分相同时依次比较场次、胜场；仍相同时由服务器的稳定顺序选出唯一持有者。
          </li>
        </ol>
        <p className="rounded-[8px] border border-warning/30 bg-warning/5 px-3 py-2 text-label-sm leading-5 text-warning">
          称号会随最近 30 日战绩滚动更新，因此持有者可能发生变化。
        </p>
      </div>
    </Modal>
  );
}

function ChampionOwner({
  item,
  compact = false,
}: {
  item: LeaderLeaderboardItem;
  compact?: boolean;
}) {
  if (!item.champion) {
    return <span className="text-xs text-on-surface-muted">最强使用者待诞生</span>;
  }

  return (
    <div className={`flex min-w-0 items-center gap-2 ${compact ? "" : "py-1"}`}>
      <LeaderChampionBadge leaderNumber={item.leaderNumber} />
      <div className="min-w-0">
        <p className="truncate text-xs font-black text-on-surface"><PlayerName name={item.champion.displayName} /></p>
      </div>
    </div>
  );
}

function formatGeneratedAt(value: string | undefined, locale: string): string {
  if (!value) return "";
  try {
    return new Date(value).toLocaleString(locale, {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

/** 榜单统一展示当前已收录的最后一张异画，与卡组编辑器的默认异画规则一致。 */
function latestLeaderSprite(card: ReturnType<typeof getCard>): string {
  if (card?.sprites?.length) {
    return card.sprites[card.sprites.length - 1];
  }
  return card?.sprite ?? CARD_BACK_SRC;
}

function colorClasses(color?: string): string {
  if (color?.includes("红")) return "bg-error/15 text-error border-error/30";
  if (color?.includes("绿")) return "bg-green-500/15 text-green-300 border-green-500/30";
  if (color?.includes("蓝")) return "bg-blue-500/15 text-blue-300 border-blue-500/30";
  if (color?.includes("紫")) return "bg-purple-500/15 text-purple-300 border-purple-500/30";
  if (color?.includes("黑")) return "bg-tcg-black/10 text-on-surface border-tcg-black/30";
  if (color?.includes("黄")) return "bg-yellow-500/15 text-yellow-300 border-yellow-500/30";
  return "bg-surface-subtle text-on-surface-muted border-outline";
}

const SORT_LABELS: Record<LeaderLeaderboardSortKey, string> = {
  games: "场次",
  record: "战绩",
  winRate: "胜率",
  usageRate: "使用率",
  firstWinRate: "先攻",
  secondWinRate: "后攻",
};

function SortableHeader({
  column,
  sort,
  onSort,
  className = "px-3",
}: {
  column: LeaderLeaderboardSortKey;
  sort: LeaderLeaderboardSortState | null;
  onSort: (column: LeaderLeaderboardSortKey) => void;
  className?: string;
}) {
  const activeDirection = sort?.key === column ? sort.direction : null;
  const nextDirection = activeDirection === "desc" ? "从低到高" : activeDirection === "asc" ? "默认" : "从高到低";
  const label = SORT_LABELS[column];

  return (
    <th
      className={`${className} py-1 text-right`}
      aria-sort={activeDirection === "desc" ? "descending" : activeDirection === "asc" ? "ascending" : "none"}
    >
      <button
        type="button"
        onClick={() => onSort(column)}
        title={`${label}：${activeDirection === "desc" ? "从高到低" : activeDirection === "asc" ? "从低到高" : "默认顺序"}，点击切换为${nextDirection}`}
        className={`flex min-h-10 w-full items-center justify-end gap-1 rounded px-1 font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70 ${
          activeDirection ? "text-primary" : "text-on-surface-muted hover:text-on-surface"
        }`}
      >
        <span>{label}</span>
        <span className={`w-3 text-center text-xs ${activeDirection ? "text-primary" : "text-outline-strong"}`} aria-hidden="true">
          {activeDirection === "desc" ? "▼" : activeDirection === "asc" ? "▲" : "↕"}
        </span>
        <span className="sr-only">
          {activeDirection === "desc" ? "，当前从高到低" : activeDirection === "asc" ? "，当前从低到高" : "，当前默认顺序"}
        </span>
      </button>
    </th>
  );
}

export default function LeaderLeaderboardPanel(props: {
  publicStats?: boolean; initialLeader?: string; initialMatchups?: boolean;
}) {
  const [rulesOpen, setRulesOpen] = useState(false);
  return (
    <>
      <MetaStatsWorkspace initialLeader={props.initialLeader} initialMatchups={props.initialMatchups}
        playerRankings={props.publicStats ? undefined : <PlayerLeaderboardPanel />}
        onChampionRules={props.publicStats ? undefined : () => setRulesOpen(true)} />
      {!props.publicStats && <ChampionRulesModal open={rulesOpen} onClose={() => setRulesOpen(false)} />}
    </>
  );
}

export function PlayerLeaderboardPanel({
  publicStats = false,
  initialTab = "ranked",
  initialLeader,
  initialMatchups = false,
}: {
  publicStats?: boolean;
  initialTab?: "leader" | "ranked";
  initialLeader?: string;
  initialMatchups?: boolean;
}) {
  useCardArtVersion();
  const { locale } = useLanguage();
  const connState = useNetStore((s) => s.connState);
  const statsConnectionReady = !publicStats || connState === "connected";
  const leaderboard = useNetStore((s) => s.leaderLeaderboard);
  const rankProfiles = useNetStore((s) => s.rankProfiles);
  const rankLeaderboards = useNetStore((s) => s.rankLeaderboards);
  const factionStandingsByMode = useNetStore((s) => s.factionStandingsByMode);
  const rankSnapshotRequests = useNetStore((s) => s.rankSnapshotRequests);
  const leaderMatchups = useNetStore((s) => s.leaderMatchups);
  const leaderMatchupMatrix = useNetStore((s) => s.leaderMatchupMatrix);
  const [period, setPeriod] = useState<LeaderboardPeriod>("7d");
  const [filterTier, setFilterTier] = useState<LeaderFilterTier>(DEFAULT_LEADER_FILTER_TIER);
  const [filterTierRestored, setFilterTierRestored] = useState(false);
  const [search, setSearch] = useState(initialLeader ?? "");
  const [cardRevision, setCardRevision] = useState(0);
  const [selectedLeader, setSelectedLeader] = useState<string | null>(null);
  const rankingTab = publicStats ? "leader" : initialTab;
  const [rankedMode, setRankedMode] = useState<RankedMode>("standard");
  const [viewMode, setViewMode] = useState<"ranking" | "matrix">(initialMatchups ? "matrix" : "ranking");
  const [matrixExportState, setMatrixExportState] = useState<"idle" | "preparing" | "exporting" | "error" | "success">("idle");
  const [matrixExportError, setMatrixExportError] = useState<string | null>(null);
  const matrixExportSequence = useRef(0);
  const matrixExportResetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const currentMatrixSelection = `${period}:${filterTier}`;
  const currentMatrixSelectionRef = useRef(currentMatrixSelection);
  currentMatrixSelectionRef.current = currentMatrixSelection;
  const [sort, setSort] = useState<LeaderLeaderboardSortState | null>(null);
  const [championRulesOpen, setChampionRulesOpen] = useState(false);
  const [rankSnapshotClock, setRankSnapshotClock] = useState(() => Date.now());
  const rankProfile = rankProfiles[rankedMode];
  const rankLeaderboard = rankLeaderboards[rankedMode];
  const factionStandings = factionStandingsByMode[rankedMode];
  const rankSnapshotRequest = rankSnapshotRequests[rankedMode];
  const rankSnapshotStale = isRankSnapshotStale(rankSnapshotRequest.generatedAtUtc, rankSnapshotClock);

  const request = (nextPeriod: LeaderboardPeriod, nextFilterTier = filterTier) => {
    setSelectedLeader(null);
    HomeRequest.requestLeaderLeaderboard(nextPeriod, nextFilterTier);
  };

  const toggleMatchups = (leaderNumber: string) => {
    if (selectedLeader === leaderNumber) {
      setSelectedLeader(null);
      return;
    }
    setSelectedLeader(leaderNumber);
    HomeRequest.requestLeaderMatchups(period, leaderNumber, filterTier);
  };

  useEffect(() => {
    const restored = readLeaderFilterTier(getLeaderFilterTierStorage());
    setFilterTier(initialLeader ? "all" : restored);
    setFilterTierRestored(true);
  }, [initialLeader]);

  const chooseFilterTier = (filterTier: LeaderFilterTier) => {
    setFilterTier(filterTier);
    writeLeaderFilterTier(getLeaderFilterTierStorage(), filterTier);
  };

  useEffect(() => {
    let cancelled = false;
    loadAllCards()
      .then(() => {
        if (!cancelled) setCardRevision((value) => value + 1);
      })
      .catch(() => {
        // 卡牌总包不可用时仍展示卡号和统计，不阻断榜单。
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (rankingTab !== "leader" || !filterTierRestored || !statsConnectionReady) return;
    setSelectedLeader(null);
    HomeRequest.requestLeaderLeaderboard(period, filterTier);
  }, [filterTier, filterTierRestored, period, rankingTab, statsConnectionReady]);

  useEffect(() => {
    matrixExportSequence.current += 1;
    setMatrixExportState("idle");
    setMatrixExportError(null);
    if (matrixExportResetTimer.current) {
      clearTimeout(matrixExportResetTimer.current);
      matrixExportResetTimer.current = null;
    }
  }, [filterTier, period, rankingTab]);

  useEffect(() => () => {
    matrixExportSequence.current += 1;
    if (matrixExportResetTimer.current) clearTimeout(matrixExportResetTimer.current);
  }, []);

  useEffect(() => {
    if (rankingTab === "ranked" && !rankProfile) HomeRequest.requestRankSnapshot(rankedMode);
  }, [rankProfile, rankedMode, rankingTab]);

  useEffect(() => {
    if (rankingTab !== "ranked" || !rankSnapshotRequest.generatedAtUtc) return;
    setRankSnapshotClock(Date.now());
    const timer = setInterval(() => setRankSnapshotClock(Date.now()), 5_000);
    return () => clearInterval(timer);
  }, [rankSnapshotRequest.generatedAtUtc, rankingTab]);

  useEffect(() => {
    if (
      rankingTab === "leader"
      && (viewMode === "matrix" || matrixExportState === "preparing")
      && statsConnectionReady
      && leaderboard?.period === period
      && leaderboard.filterTier === filterTier
      && leaderboard.result === true
      && (leaderMatchupMatrix == null
        || leaderMatchupMatrix.period !== period
        || leaderMatchupMatrix.filterTier !== filterTier)
    ) {
      HomeRequest.requestLeaderMatchupMatrix(period, filterTier);
    }
  }, [filterTier, leaderboard, leaderMatchupMatrix, matrixExportState, period, rankingTab, statsConnectionReady, viewMode]);

  const items = useMemo(() => {
    const keyword = search.trim().toLocaleLowerCase("zh-CN");
    const source = leaderboard?.period === period && leaderboard.filterTier === filterTier
      ? leaderboard.items ?? []
      : [];
    const filtered = !keyword ? source : source.filter((item) => {
      const card = getCard(item.leaderNumber);
      return item.leaderNumber.toLocaleLowerCase("zh-CN").includes(keyword)
        || card?.name.toLocaleLowerCase("zh-CN").includes(keyword);
    });
    return sortLeaderLeaderboardItems(filtered, sort);
  }, [cardRevision, filterTier, leaderboard, period, search, sort]);

  const loading = leaderboard == null
    || leaderboard.period !== period
    || leaderboard.filterTier !== filterTier;
  const failed = !loading && leaderboard.result === false;
  const currentMatrix = leaderMatchupMatrix?.period === period
    && leaderMatchupMatrix.filterTier === filterTier
    ? leaderMatchupMatrix
    : null;
  const matrixExportRequestFailed = failed || currentMatrix?.result === false;
  const matrixExportUnavailable = !loading && !failed
    && !leaderboard.items?.some((item) => item.rank != null);
  const matrixViewActive = rankingTab === "leader" && viewMode === "matrix";
  const matrixExportBusy = matrixExportState === "preparing" || matrixExportState === "exporting";
  const matrixExportDisabled = !statsConnectionReady || loading || matrixExportBusy || matrixExportUnavailable;
  const selectedMatchups = selectedLeader
    ? leaderMatchups[leaderMatchupKey(period, selectedLeader, filterTier)]
    : undefined;

  const handleMatrixExport = () => {
    if (matrixExportDisabled) return;
    if (matrixExportResetTimer.current) clearTimeout(matrixExportResetTimer.current);
    setMatrixExportError(null);
    setMatrixExportState("preparing");
    if (failed) HomeRequest.requestLeaderLeaderboard(period, filterTier);
    else if (currentMatrix?.result === false) HomeRequest.requestLeaderMatchupMatrix(period, filterTier);
  };

  useEffect(() => {
    if (matrixExportState !== "preparing" || rankingTab !== "leader") return;
    if (matrixExportRequestFailed || matrixExportUnavailable) {
      setMatrixExportState("idle");
      return;
    }
    if (loading || !leaderboard?.items || currentMatrix?.result !== true) return;
    const exportPeriod = period;
    const exportFilterTier = filterTier;
    const sequence = ++matrixExportSequence.current;
    setMatrixExportState("exporting");
    void generateLeaderMatchupMatrixImage({
      period: exportPeriod,
      filterTier: exportFilterTier,
      leaderboardItems: leaderboard.items,
      matrix: currentMatrix,
      totalMatches: leaderboard.totalMatches ?? 0,
      minimumGames: leaderboard.minimumGames ?? 20,
    }).then((generated) => {
      if (sequence !== matrixExportSequence.current
        || currentMatrixSelectionRef.current !== `${exportPeriod}:${exportFilterTier}`) {
        return;
      }
      downloadLeaderMatchupMatrixImage(generated);
      setMatrixExportState("success");
      matrixExportResetTimer.current = setTimeout(() => {
        setMatrixExportState("idle");
        matrixExportResetTimer.current = null;
      }, 2_500);
    }).catch((error: unknown) => {
      if (sequence !== matrixExportSequence.current) return;
      console.error("导出 Leader 对阵一图流失败", error);
      setMatrixExportState("error");
      setMatrixExportError(error instanceof Error ? error.message : "PNG 导出失败，请稍后重试");
    });
  }, [currentMatrix, filterTier, leaderboard, loading, matrixExportRequestFailed, matrixExportState, matrixExportUnavailable, period, rankingTab]);

  return (
    <section
      data-paper-ui
      data-testid="leaderboard-page-scroll"
      className={`stitch-workbench h-full w-full min-h-0 p-3 [-webkit-overflow-scrolling:touch] @[640px]:flex @[640px]:flex-col @[640px]:overflow-hidden @[640px]:px-page-margin @[640px]:py-6 ${matrixViewActive ? "flex flex-col overflow-hidden" : "touch-pan-y overflow-y-auto overscroll-contain"}`}
    >
      <header className={port.paper + " mb-3 grid shrink-0 gap-3 p-3"}>
        <div>
          <h2 className={port.heading + " text-2xl tracking-tight @[1024px]:text-3xl"}>{publicStats || initialTab === "leader" ? "数据统计" : "排行榜"}</h2>
          <p className="mt-1 text-sm leading-5 text-on-surface-muted">
            {rankingTab === "leader"
              ? "统计全部真人对局；第 7 回合及以前或因掉线结束的对局不计入数据 · 支持排行榜与对阵一图流"
              : rankProfile?.seasonId === "S2" ? "四海猎人按累计击败数量排名。" : "本赛季排位按悬赏金排名。"}
          </p>
        </div>
        <div className="flex w-full flex-col gap-2 @[1200px]:flex-row @[1200px]:flex-wrap @[1200px]:items-center">
          {rankingTab === "ranked" && (
            <PillTabList role="tablist" aria-label="排位榜模式" className="w-full @[640px]:w-auto">
              <button
                type="button"
                role="tab"
                onClick={() => setRankedMode("standard")}
                aria-selected={rankedMode === "standard"}
                className={TAB_BASE + " flex-1 " + (rankedMode === "standard" ? TAB_ACTIVE : TAB_IDLE)}
              >
                标准
              </button>
              <button
                type="button"
                role="tab"
                onClick={() => setRankedMode("wild")}
                aria-selected={rankedMode === "wild"}
                data-pill-fill="#86198f"
                className={TAB_BASE + " flex-1 " + (rankedMode === "wild" ? "text-on-primary" : TAB_IDLE)}
              >
                超限
              </button>
            </PillTabList>
          )}
          {rankingTab === "leader" && (
            <div aria-label="数据统计筛选" className="flex w-full flex-col gap-2 rounded-xl border border-outline bg-surface-subtle p-2 @[900px]:w-auto @[900px]:flex-row @[900px]:items-start">
              <PillTabList
                className="grid w-full grid-cols-3 @[900px]:w-auto @[900px]:grid-cols-6"
                aria-label="Leader 榜场次筛选"
              >
                {FILTER_TIERS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    title={option.title}
                    aria-pressed={filterTier === option.value}
                    onClick={() => chooseFilterTier(option.value)}
                    className={TAB_BASE + " whitespace-nowrap px-2 @[900px]:px-2.5 " + (filterTier === option.value ? TAB_ACTIVE : TAB_IDLE)}
                  >
                    {option.label}
                  </button>
                ))}
              </PillTabList>
              <div className="w-full @[900px]:w-auto">
                <button
                  type="button"
                  onClick={handleMatrixExport}
                  disabled={matrixExportDisabled}
                  aria-busy={matrixExportBusy || undefined}
                  className="min-h-11 w-full whitespace-nowrap rounded-lg border border-primary/60 bg-primary/10 px-4 text-label-md font-bold text-primary transition-colors hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-wait disabled:border-outline disabled:bg-surface-background disabled:text-on-surface-muted @[900px]:w-auto"
                >
                  {matrixExportState === "exporting"
                    ? "正在导出…"
                    : matrixExportState === "success"
                      ? "已下载 PNG"
                      : matrixExportUnavailable
                        ? "暂无可导出数据"
                        : matrixExportRequestFailed || matrixExportState === "error"
                        ? "重试导出"
                        : matrixExportState === "preparing"
                          ? "准备导出数据…"
                          : "导出一图流"}
                </button>
                {(matrixExportError || matrixExportRequestFailed) && (
                  <p role="alert" className="mt-1 max-w-56 text-xs leading-4 text-error @[900px]:text-right">
                    {matrixExportError ?? (failed ? leaderboard?.error : currentMatrix?.error) ?? "对阵矩阵暂时不可用，请重试"}
                  </p>
                )}
              </div>
              <div className="grid grid-cols-[1fr_auto] items-center gap-2">
                <PillTabList role="group" aria-label="统计周期" className="grid grid-cols-3">
                  {PERIODS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={period === option.value}
                      onClick={() => setPeriod(option.value)}
                      className={TAB_BASE + " justify-center px-2 @[900px]:px-3 " + (period === option.value ? TAB_ACTIVE : TAB_IDLE)}
                    >
                      {option.label}
                    </button>
                  ))}
                </PillTabList>
                <button
                  type="button"
                  onClick={() => request(period)}
                  disabled={!statsConnectionReady}
                  className="min-h-11 min-w-11 rounded-lg border border-outline bg-surface-background px-3 text-sm text-on-surface-muted transition-colors hover:border-primary hover:text-on-surface disabled:opacity-50 @[900px]:text-xs"
                >
                  刷新
                </button>
              </div>
            </div>
          )}
        </div>
      </header>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-outline bg-surface/70 px-3 py-3 @[640px]:px-4">
        {rankingTab === "leader" ? <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-on-surface-muted">
          <span>
            有效对局 <strong className="ml-1 text-on-surface">{loading || failed ? "—" : leaderboard.totalMatches ?? 0}</strong>
          </span>
          <span>
            排名门槛 <strong className="ml-1 text-on-surface">{leaderboard?.minimumGames ?? 20} 场</strong>
          </span>
          <span className="text-on-surface-muted">对局统计每小时更新</span>
          {!publicStats && <span className="flex items-center gap-1.5">
            最强称号
            <button
              type="button"
              onClick={() => setChampionRulesOpen(true)}
              aria-label="查看最强称号规则"
              title="查看最强称号规则"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-warning/30 bg-warning/10 text-base transition-colors hover:border-warning hover:bg-warning/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warning @[640px]:h-11 @[640px]:w-11"
            >
              <span aria-hidden="true">❓️</span>
            </button>
          </span>}
          {leaderboard?.generatedAtUtc && (
            <span className="hidden text-on-surface-muted @[640px]:inline">
              更新于 {formatGeneratedAt(leaderboard.generatedAtUtc, locale)}
            </span>
          )}
        </div> : <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-on-surface-muted">
          <span>赛季 <strong className="ml-1 text-on-surface">{rankProfile?.seasonId ?? "加载中"}</strong></span>
          <span>已上榜 <strong className="ml-1 text-on-surface">{rankLeaderboard.length}</strong> 名玩家</span>
          <span className="text-success/80">个人积分实时</span>
          <span className="text-on-surface-muted">公共榜单每 10 分钟更新</span>
          {rankSnapshotRequest.generatedAtUtc && (
            <span className={rankSnapshotStale ? "font-bold text-warning" : "text-on-surface-muted"}>
              {rankSnapshotStale ? "当前显示上一版 · " : ""}
              更新于 {formatGeneratedAt(rankSnapshotRequest.generatedAtUtc, locale)}
            </span>
          )}
          {rankSnapshotRequest.phase === "loading" && <span className="text-primary">正在刷新…</span>}
        </div>}
        {rankingTab === "leader" && <div className="flex w-full flex-wrap items-center gap-2 @[640px]:w-auto">
          <PillTabList role="tablist" aria-label="数据统计视图" className="flex-1 @[640px]:flex-none">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "ranking"}
              onClick={() => setViewMode("ranking")}
              className={TAB_BASE + " " + (viewMode === "ranking" ? TAB_ACTIVE : TAB_IDLE)}
            >
              排行榜
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "matrix"}
              onClick={() => setViewMode("matrix")}
              className={TAB_BASE + " " + (viewMode === "matrix" ? TAB_ACTIVE : TAB_IDLE)}
            >
              对阵一图流
            </button>
          </PillTabList>
          {viewMode === "ranking" && (
            <SearchField
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="搜索 Leader 名称或卡号"
              aria-label="搜索 Leader 名称或卡号"
              wrapperClassName="w-full @[640px]:w-56"
            />
          )}
        </div>}
      </div>

      {rankingTab === "ranked" && rankProfile && (rankSnapshotRequest.phase === "error" || rankSnapshotStale) && (
        <div className="mb-3 flex flex-col gap-3 rounded-xl border border-warning/35 bg-warning/10 px-4 py-3 text-sm text-on-surface @[640px]:flex-row @[640px]:items-center @[640px]:justify-between @[640px]:text-xs">
          <p>
            {rankSnapshotRequest.phase === "error"
              ? rankSnapshotRequest.error
              : "公共榜单更新有延迟，当前继续显示上一版成功数据。"}
            <span className="ml-1 text-success">你的个人积分仍是实时数据。</span>
          </p>
          {rankSnapshotRequest.retryable && (
            <button
              type="button"
              onClick={() => HomeRequest.requestRankSnapshot(rankedMode)}
              className="min-h-11 min-w-11 shrink-0 rounded-lg border border-warning/50 px-4 font-bold text-on-surface transition-colors hover:bg-warning/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warning"
            >
              重试加载
            </button>
          )}
        </div>
      )}

      <div
        data-testid={matrixViewActive ? "leader-matchup-matrix-scroll" : undefined}
        role={matrixViewActive ? "region" : undefined}
        aria-label={matrixViewActive ? "Leader 对阵矩阵，可横向和纵向滚动" : undefined}
        tabIndex={matrixViewActive ? 0 : undefined}
        className={`min-h-0 flex-1 rounded-xl border border-outline bg-surface-background/60 ${rankingTab === "ranked" ? "overflow-clip @[640px]:overflow-hidden" : viewMode === "matrix" ? "touch-pan-x touch-pan-y overflow-auto overscroll-contain [-webkit-overflow-scrolling:touch]" : "overflow-clip @[640px]:touch-pan-y @[640px]:overflow-auto @[640px]:overscroll-contain @[640px]:[-webkit-overflow-scrolling:touch]"}`}
      >
        {rankingTab === "ranked" ? rankProfile ? <RankedLeaderboard items={rankLeaderboard} standings={factionStandings} mode={rankedMode} version={rankSnapshotRequest.snapshotVersion} key={`${rankedMode}:${rankProfile.seasonId}`} isHunterSeason={rankProfile.seasonId === "S2"} /> : rankSnapshotRequest.phase === "error" ? (
          <div className="px-4 py-16 text-center">
            <p className="text-sm font-bold text-error">{rankSnapshotRequest.error ?? "排位榜暂时不可用"}</p>
            <p className="mt-2 text-xs text-on-surface-muted">请确认网络已连接，然后重新请求。</p>
            {rankSnapshotRequest.retryable && (
              <button
                type="button"
                onClick={() => HomeRequest.requestRankSnapshot(rankedMode)}
                className="mt-4 min-h-11 min-w-11 rounded-lg border border-outline px-5 text-sm font-bold text-on-surface transition-colors hover:border-primary hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                重试
              </button>
            )}
          </div>
        ) : (
          <p className="py-16 text-center text-sm text-on-surface-muted">正在加载{rankedMode === "standard" ? "标准" : "超限"}排位榜…</p>
        ) : !statsConnectionReady ? (
          <p role="status" className="px-4 py-10 text-center text-sm text-on-surface-muted">
            {connState === "failed" ? "统计服务暂时无法连接，请刷新页面重试。" : "正在连接统计服务…"}
          </p>
        ) : loading ? (
          <p className="py-16 text-center text-sm text-on-surface-muted">正在加载排行榜…</p>
        ) : failed ? (
          <div className="py-16 text-center">
            <p className="text-sm text-error">{leaderboard.error ?? "排行榜暂时不可用"}</p>
            <button
              type="button"
              onClick={() => request(period)}
              className="mt-3 min-h-11 min-w-11 rounded-lg border border-outline px-4 text-xs text-on-surface hover:border-primary"
            >
              重试
            </button>
          </div>
        ) : viewMode === "matrix" ? (
          <LeaderMatchupMatrix
            data={currentMatrix}
            leaderboardItems={leaderboard.items ?? []}
            onRetry={() => HomeRequest.requestLeaderMatchupMatrix(period, filterTier)}
          />
        ) : items.length === 0 ? (
          <p className="py-16 text-center text-sm text-on-surface-muted">
            {search ? "没有符合搜索条件的 Leader" : "当前时间范围暂无有效对局"}
          </p>
        ) : (
          <>
          <ul className="divide-y divide-outline/80 @[1024px]:hidden">
            {items.map((item) => {
              const card = getCard(item.leaderNumber);
              const expanded = selectedLeader === item.leaderNumber;
              return (
                <li key={item.leaderNumber} className={`p-3 transition-colors ${expanded ? "bg-primary/[0.04]" : ""}`}>
                  <div
                    role="button"
                    tabIndex={0}
                    aria-expanded={expanded}
                    onClick={() => toggleMatchups(item.leaderNumber)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        toggleMatchups(item.leaderNumber);
                      }
                    }}
                    className="flex cursor-pointer items-center gap-3 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-primary/70"
                  >
                    <span className={`w-7 shrink-0 text-center text-lg font-black ${item.rank != null && item.rank <= 3 ? "text-primary" : "text-on-surface-muted"}`}>
                      {item.rank ?? "—"}
                    </span>
                    <div className="relative h-[62px] w-11 shrink-0 overflow-hidden rounded-md border border-outline bg-surface">
                      <Image
                        src={thumbSrc(latestLeaderSprite(card))}
                        alt={card?.name ?? item.leaderNumber}
                        fill
                        sizes="44px"
                        className="object-cover"
                        onError={(event) => advanceImageFallback(event.currentTarget, [latestLeaderSprite(card), card?.image])}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-on-surface">{card?.name ?? item.leaderNumber}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span className="text-xs text-on-surface-muted">{item.leaderNumber}</span>
                        {card?.color && <span className={`rounded border px-1.5 py-0.5 text-xs ${colorClasses(card.color)}`}>{card.color}</span>}
                        {item.insufficientSample && <span className="rounded bg-surface-subtle px-1.5 py-0.5 text-xs text-on-surface-muted">样本不足</span>}
                      </div>
                      {!publicStats && <div className="mt-2">
                        <ChampionOwner item={item} compact />
                      </div>}
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-lg font-black text-primary">{percent(item.winRate)}</p>
                      <p className="text-xs text-on-surface-muted">胜率 <span className="ml-1">{expanded ? "▴" : "▾"}</span></p>
                    </div>
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-surface px-3 py-2.5 text-center">
                    <div><p className="text-sm font-bold text-on-surface">{item.games}</p><p className="text-xs text-on-surface-muted">场次</p></div>
                    <div><p className="text-sm"><span className="text-success">{item.wins}</span><span className="mx-1 text-outline-strong">-</span><span className="text-error">{item.losses}</span></p><p className="text-xs text-on-surface-muted">战绩</p></div>
                    <div><p className="text-sm font-bold text-on-surface">{percent(item.usageRate)}</p><p className="text-xs text-on-surface-muted">使用率</p></div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-1 text-xs text-on-surface-muted">
                    <span>先攻 {percent(item.firstWinRate)} · {item.firstGames} 场</span>
                    <span>后攻 {percent(item.secondWinRate)} · {item.secondGames} 场</span>
                  </div>
                  {expanded && (
                    <div className="mt-3">
                      <LeaderMatchupBreakdown
                        data={selectedMatchups}
                        onRetry={() => HomeRequest.requestLeaderMatchups(period, item.leaderNumber, filterTier)}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <table className={`hidden w-full border-collapse text-left @[1024px]:table ${publicStats ? "min-w-[960px]" : "min-w-[1120px]"}`}>
            <thead className="sticky top-0 z-10 bg-surface text-[13px] font-semibold uppercase tracking-wide text-on-surface-muted">
              <tr>
                <th className="w-16 whitespace-nowrap px-4 py-3 text-center">排名</th>
                <th className="whitespace-nowrap px-3 py-3">Leader</th>
                {!publicStats && <th className="w-56 whitespace-nowrap px-3 py-3">最强使用者</th>}
                {(["games", "record", "winRate", "usageRate", "firstWinRate", "secondWinRate"] as const).map((column) => (
                  <SortableHeader
                    key={column}
                    column={column}
                    sort={sort}
                    onSort={(nextColumn) => setSort((current) => nextLeaderLeaderboardSort(current, nextColumn))}
                    className={column === "secondWinRate" ? "px-4" : "px-3"}
                  />
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-outline/80">
              {items.map((item) => {
                const card = getCard(item.leaderNumber);
                const expanded = selectedLeader === item.leaderNumber;
                return (
                  <Fragment key={item.leaderNumber}>
                  <tr
                    role="button"
                    tabIndex={0}
                    aria-expanded={expanded}
                    onClick={() => toggleMatchups(item.leaderNumber)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        toggleMatchups(item.leaderNumber);
                      }
                    }}
                    className={`cursor-pointer outline-none transition-colors hover:bg-surface/80 focus-visible:bg-surface ${expanded ? "bg-primary/[0.04]" : ""}`}
                  >
                    <td className="px-4 py-2.5 text-center">
                      {item.rank != null ? (
                        <span className={`font-black ${item.rank <= 3 ? "text-primary" : "text-on-surface"}`}>
                          {item.rank}
                        </span>
                      ) : (
                        <span className="text-xs text-outline-strong">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-3">
                        <div className="relative h-[62px] w-11 shrink-0 overflow-hidden rounded-md border border-outline bg-surface">
                          <Image
                            src={thumbSrc(latestLeaderSprite(card))}
                            alt={card?.name ?? item.leaderNumber}
                            fill
                            sizes="44px"
                            className="object-cover"
                            onError={(event) => advanceImageFallback(event.currentTarget, [latestLeaderSprite(card), card?.image])}
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-on-surface">
                            {card?.name ?? item.leaderNumber}
                          </p>
                          <div className="mt-1 flex items-center gap-1.5">
                            <span className="text-xs text-on-surface-muted">{item.leaderNumber}</span>
                            {card?.color && (
                              <span className={`rounded border px-1.5 py-0.5 text-xs ${colorClasses(card.color)}`}>
                                {card.color}
                              </span>
                            )}
                            {item.insufficientSample && (
                              <span className="rounded bg-surface-subtle px-1.5 py-0.5 text-xs text-on-surface-muted">
                                样本不足
                              </span>
                            )}
                          </div>
                        </div>
                        <span className={`ml-auto text-xs text-on-surface-muted transition-transform ${expanded ? "rotate-180" : ""}`} aria-hidden="true">▾</span>
                      </div>
                    </td>
                    {!publicStats && <td className="px-3 py-2.5">
                      <ChampionOwner item={item} />
                    </td>}
                    <td className="px-3 py-2.5 text-right text-sm font-semibold text-on-surface">{item.games}</td>
                    <td className="px-3 py-2.5 text-right text-sm">
                      <span className="text-success">{item.wins}</span>
                      <span className="mx-1 text-outline-strong">-</span>
                      <span className="text-error">{item.losses}</span>
                    </td>
                    <td className="px-3 py-2.5 text-right text-sm font-black text-primary">
                      {percent(item.winRate)}
                    </td>
                    <td className="px-3 py-2.5 text-right text-sm text-on-surface">{percent(item.usageRate)}</td>
                    <td className="px-3 py-2.5 text-right">
                      <p className="text-sm text-on-surface">{percent(item.firstWinRate)}</p>
                      <p className="text-xs text-on-surface-muted">{item.firstGames} 场</p>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <p className="text-sm text-on-surface">{percent(item.secondWinRate)}</p>
                      <p className="text-xs text-on-surface-muted">{item.secondGames} 场</p>
                    </td>
                  </tr>
                  {expanded && (
                    <tr className="bg-surface-background/80">
                      <td colSpan={publicStats ? 8 : 9} className="px-3 py-3">
                        <LeaderMatchupBreakdown
                          data={selectedMatchups}
                          onRetry={() => HomeRequest.requestLeaderMatchups(period, item.leaderNumber, filterTier)}
                        />
                      </td>
                    </tr>
                  )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          </>
        )}
      </div>
      <ChampionRulesModal open={championRulesOpen} onClose={() => setChampionRulesOpen(false)} />
    </section>
  );
}
