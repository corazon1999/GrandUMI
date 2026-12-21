"use client";
import { useCardArtVersion } from "@/hooks/useCardArtVersion";
import { ArrowUpRight, Flag, LogOut, MessageSquare, ShieldCheck } from "lucide-react";
import port from "./Campaign.module.css";
import styles from "./PlayerCollection.module.css";
import { isHunterAffiliation } from "@/lib/rankAffiliation";
import HunterDefeatCount from "@/components/ui/HunterDefeatCount";
import { AffiliationBadge } from "@/components/ui/HunterIdentity";
import { Field, TextField } from "@/components/ui/FormControls";
import { BTN_SECONDARY } from "@/components/ui/SiteChrome";
import SeasonTitleCenter from "./SeasonTitleCenter";
import ProfilePrivacy from "./ProfilePrivacy";
import { DailyRatingChart } from "./RankInsights";

import NextImage from "next/image";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import CardBack from "@/components/ui/CardBack";
import { DEFAULT_CARD_BACK_ID, FLAME_CARD_BACK_ID, FLAME_CARD_BACK_NAME } from "@/lib/cardBacks";
import { LeaderChampionBadge } from "@/components/ui/LeaderChampionBadge";
import { getCard, loadCardSet } from "@/data/CardLoader";
import { advanceImageFallback, thumbSrc } from "@/lib/sprite";
import { formatRankBounty } from "@/lib/rankBounty";
import { HomeRequest, logout } from "@/net/HomeProtocol";
import { eventBus } from "@/net/eventBus";
import { useNetStore } from "@/store/netStore";
import type { LeaderboardPeriod, MsgUpdatePs, PlayerLeaderStatsItem, RankFaction } from "@/types/net";

const PERIODS: Array<{ value: LeaderboardPeriod; label: string }> = [
  { value: "7d", label: "近 7 天" },
  { value: "30d", label: "近 30 天" },
  { value: "all", label: "全部" },
];


function rankLabel(tier: string, division: number | null, placementGames: number, placementRequired: number): string {
  if (placementGames < placementRequired) return `定级中 ${placementGames}/${placementRequired}`;
  return `${tier}${division ? ` ${["", "I", "II", "III"][division]}` : ""}`;
}

function dateLabel(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", dateStyle: "medium", timeStyle: "short" });
}

function percent(value: number | null | undefined): string {
  return value == null ? "—" : `${(value * 100).toFixed(1)}%`;
}

function formatMatchRating(value: number | undefined): string {
  return value === undefined ? "—" : value.toLocaleString("zh-CN", { maximumFractionDigits: 0 });
}

function latestLeaderSprite(card: ReturnType<typeof getCard>): string {
  if (card?.sprites?.length) return card.sprites[card.sprites.length - 1];
  return card?.sprite ?? "";
}

function maskedAccount(account: string): string {
  if (account.length <= 5) return account;
  return `${account.slice(0, 2)}•••${account.slice(-2)}`;
}

function LeaderPortrait({ item, featured = false }: { item: PlayerLeaderStatsItem; featured?: boolean }) {
  useCardArtVersion();
  const card = getCard(item.leaderNumber);
  const sprite = latestLeaderSprite(card);
  return (
    <div className={`relative shrink-0 overflow-hidden bg-gray-950 ${featured ? "aspect-[128/179] w-20 rounded-md" : "aspect-[128/179] w-11 rounded"}`}>
      {sprite ? (
        <NextImage
          src={thumbSrc(sprite)}
          alt={card?.name ?? item.leaderNumber}
          fill
          sizes={featured ? "80px" : "44px"}
          className="object-contain"
          onError={(event) => advanceImageFallback(event.currentTarget, [sprite, card?.image])}
        />
      ) : (
        <span className="flex h-full items-center justify-center px-1 text-center text-[10px] font-bold text-gray-500">
          {item.leaderNumber}
        </span>
      )}
    </div>
  );
}

function ProfileCardBacks() {
  const unlocked = useNetStore(state => state.ownsFlameCardBack);
  const selected = useNetStore(state => state.cardBackId);
  if (!unlocked) return (
    <>
      <h3 className="font-bold text-white">经典卡背</h3>
      <p className="mt-1 text-xs text-gray-400">手牌、主卡组和生命区统一使用默认卡背。</p>
      <div className="mt-4"><CardBackPreview /></div>
    </>
  );
  return (
    <>
      <h3 className="font-bold">我的卡背</h3>
      <p className="mt-1 text-xs text-gray-400">已获得地虎杯限定卡背，点选后下局生效。</p>
      <div className={styles.cardBackChoices}>
        {[[DEFAULT_CARD_BACK_ID, "经典"], [FLAME_CARD_BACK_ID, FLAME_CARD_BACK_NAME]].map(([id, name]) => (
          <button key={id} type="button" aria-label={`选用${name}卡背`} aria-pressed={selected === id}
            disabled={selected === id} onClick={() => HomeRequest.updateCardBack(id)}>
            <span className={styles.cardBackArt}><CardBack cardBackId={id} decorative /></span>
            <strong>{name}</strong>
            <span>{selected === id ? "已选用" : "选用"}</span>
          </button>
        ))}
      </div>
    </>
  );
}

function CardBackPreview() {
  return (
    <div className="relative h-44 overflow-hidden rounded-2xl border border-gray-700 bg-gray-950">
      <div className="absolute inset-5 rounded-full border border-dashed border-gray-700/70" />
      <div className="absolute right-6 top-6 h-24 w-[4.25rem] rounded-lg shadow-2xl">
        <div className="absolute inset-0 translate-x-1.5 -translate-y-1.5 rounded-lg border border-gray-500 bg-gray-950" />
        <CardBack className="relative" />
      </div>
      <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-end">
        {[-10, -3, 3, 10].map((rotate, index) => (
          <div
            key={rotate}
            className={`h-20 w-14 rounded-md shadow-xl ${index > 0 ? "-ml-4" : ""}`}
            style={{ transform: `rotate(${rotate}deg) translateY(${Math.abs(rotate) / 2}px)` }}
          >
            <CardBack decorative />
          </div>
        ))}
      </div>
    </div>
  );
}

export default function ProfilePanel({
  profileEditor,
  onOpenAdmin,
  onOpenSettings,
  onOpenFeedback,
  onEquipSeasonTitle,
}: {
  onEquipSeasonTitle?: (title: string | null) => string | null;
  profileEditor: ReactNode;
  onOpenAdmin?: () => void;
  onOpenSettings: () => void;
  onOpenFeedback: () => void;
}) {
  const account = useNetStore((state) => state.account);
  const stats = useNetStore((state) => state.playerProfileStats);
  const rankProfile = useNetStore((state) => state.rankProfile);
  const wildMatchRating = useNetStore((state) => state.rankProfiles.wild?.matchRating);
  const isHunterSeason = rankProfile?.seasonId === "S2";
  const connected = useNetStore((state) => state.connState === "connected");
  const championLeaderNumbers = useNetStore((state) => state.championLeaderNumbers);
  const equippedChampionLeaderNumber = useNetStore((state) => state.equippedChampionLeaderNumber);
  const leaderChampionQuery = useNetStore((state) => state.leaderChampionQuery);
  const [period, setPeriod] = useState<LeaderboardPeriod>("30d");
  const [selectedLeaderNumber, setSelectedLeaderNumber] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [savingChampionTitle, setSavingChampionTitle] = useState<string | null>(null);
  const [championQueryInput, setChampionQueryInput] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [, setCardVersion] = useState(0);

  useEffect(() => {
    HomeRequest.requestPlayerProfileStats(period);
  }, [period]);

  useEffect(() => {
    if (connected && account) HomeRequest.requestRankSnapshot("wild");
  }, [account, connected]);

  const topLeaders = useMemo(
    () => Array.isArray(stats?.topLeaders)
      ? stats.topLeaders.filter((item) => typeof item?.leaderNumber === "string" && item.leaderNumber.length > 0)
      : [],
    [stats?.topLeaders],
  );
  const trend = useMemo(
    () => Array.isArray(stats?.trend)
      ? stats.trend.filter((point) => typeof point?.label === "string")
      : [],
    [stats?.trend],
  );

  useEffect(() => {
    setSelectedLeaderNumber(topLeaders[0]?.leaderNumber ?? "");
    const setNames = [...new Set(topLeaders.map((item) => item.leaderNumber.split("-")[0]).filter(Boolean))];
    if (setNames.length === 0) return;
    let active = true;
    Promise.all(setNames.map((setName) => loadCardSet(setName).catch(() => undefined))).then(() => {
      if (active) setCardVersion((value) => value + 1);
    });
    return () => { active = false; };
  }, [topLeaders]);

  useEffect(() => {
    setSavingChampionTitle(null);
  }, [equippedChampionLeaderNumber, championLeaderNumbers]);

  useEffect(() => {
    const onMessage = (message: { proto: string; result?: boolean }) => {
      if (message.proto === "MsgPlayerData" && message.result === false) {
        setSavingChampionTitle(null);
        return;
      }
      if (message.proto !== "MsgUpdatePs") return;
      const result = message as MsgUpdatePs;
      setSavingPassword(false);
      if (result.result) {
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
        setPasswordError("");
      } else {
        setPasswordError(result.logStr ?? "密码修改失败，请重试。");
      }
    };
    eventBus.on("message", onMessage);
    return () => eventBus.off("message", onMessage);
  }, []);

  const favoriteLeader = topLeaders[0];
  const selectedLeader = topLeaders.find((item) => item.leaderNumber === selectedLeaderNumber) ?? topLeaders[0];
  const selectedLeaderCard = selectedLeader ? getCard(selectedLeader.leaderNumber) : undefined;
  const selectedLeaderName = selectedLeaderCard?.name ?? selectedLeader?.leaderNumber ?? "暂无数据";
  const dataReady = stats?.result === true && stats.period === period;

  const equipChampionTitle = (leaderNumber: string) => {
    if (leaderNumber === equippedChampionLeaderNumber) return;
    setSavingChampionTitle(leaderNumber);
    if (!HomeRequest.updateChampionTitle(leaderNumber)) setSavingChampionTitle(null);
  };

  const queryChampionTitle = () => {
    const leaderNumber = championQueryInput.trim().toUpperCase();
    if (!leaderNumber) return;
    setChampionQueryInput(leaderNumber);
    HomeRequest.requestLeaderChampion(leaderNumber);
  };

  const changePassword = () => {
    setPasswordError("");
    if (!currentPassword) {
      setPasswordError("请输入当前密码。");
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      setPasswordError("新密码长度需为 8–128 个字符。");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("两次输入的新密码不一致。");
      return;
    }
    if (currentPassword === newPassword) {
      setPasswordError("新密码不能与当前密码相同。");
      return;
    }

    setSavingPassword(true);
    if (!HomeRequest.updatePassword(currentPassword, newPassword)) {
      setSavingPassword(false);
      setPasswordError("网络未连接，请稍后再试。");
    }
  };

  const shortcutClass = port.panel + " flex min-h-20 items-center justify-between gap-2 p-3 text-left hover:border-violet-700";

  return (
    <section data-paper-ui className={styles.scroller} aria-labelledby="profile-title">
      <div className={styles.page + " " + styles.profileGrid}>
        <div className={styles.identity}>
          <header className={styles.passCover}>
            <h1 id="profile-title">个人中心</h1>
            <p><span className={styles.statusDot} data-online={connected} />{connected ? "服务器在线" : "服务器未连接"}</p>
          </header>
          <div className={styles.passBody}>
            {profileEditor}
            <div className={styles.accountLine + " flex-wrap justify-between"}>
              <span className="flex min-w-0 items-center gap-2">
                <ShieldCheck size={15} className="shrink-0" aria-hidden="true" />
                账号 {maskedAccount(account)}
              </span>
              <button type="button" onClick={logout} className={BTN_SECONDARY}>
                <LogOut size={16} aria-hidden="true" />
                退出登录
              </button>
            </div>
            <div className={styles.favorite}>
              {favoriteLeader ? <LeaderPortrait item={favoriteLeader} featured /> : <span className={styles.noLeader}><Flag size={26} aria-hidden="true" /></span>}
              <div>
                <p>最爱玩的领航</p>
                <strong>{favoriteLeader ? getCard(favoriteLeader.leaderNumber)?.name ?? favoriteLeader.leaderNumber : "暂无数据"}</strong>
                <small>{favoriteLeader?.leaderNumber ?? "完成有效对局后生成"}</small>
              </div>
            </div>
            <div className="mt-3"><ProfilePrivacy /></div>
            <button type="button" data-testid="profile-feedback-button" onClick={onOpenFeedback} aria-label="打开 Bug 和建议反馈" className={styles.feedback}>
              <MessageSquare size={16} aria-hidden="true" />反馈 Bug 和建议<ArrowUpRight size={15} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className={styles.results}>
          <section aria-label="胜率概览" className={styles.panel + " p-4 @[720px]:p-5"}>
            <div className="flex flex-col gap-3 @[640px]:flex-row @[640px]:items-end @[640px]:justify-between">
              <div>
                <h2 className={styles.sectionTitle}>胜率概览</h2>
                <p className="mt-1 max-w-3xl text-xs leading-5 text-gray-500">
                  仅统计正常决出胜负且达到第 5 回合的真人公开匹配，无回合上限。合并休闲/排位与标准/超限，好友房、房间码、人机及断线结束不计入。
                </p>
              </div>
              <div className="grid grid-cols-3 gap-1 @[640px]:flex @[640px]:shrink-0 @[640px]:flex-wrap">
                {PERIODS.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    aria-pressed={period === item.value}
                    onClick={() => setPeriod(item.value)}
                    className={port.control + " min-h-11 rounded-lg px-3 text-xs font-bold"}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className={styles.metrics}>
              {[
                ["总场次", dataReady ? stats.games ?? 0 : "—", "场"],
                ["胜场", dataReady ? stats.wins ?? 0 : "—", "胜"],
                ["负场", dataReady ? stats.losses ?? 0 : "—", "负"],
                ["综合胜率", dataReady ? percent(stats.winRate) : "—", ""],
              ].map(([label, value, unit]) => (
                <div key={label}>
                  <p className="text-xs text-gray-500">{label}</p>
                  <p className={styles.metricValue}>{value}<span className="ml-1 text-xs font-normal text-gray-600">{unit}</span></p>
                </div>
              ))}
            </div>
          </section>

          <article
            data-testid="profile-ranked-info"
            aria-labelledby="profile-rank-heading"
            className={styles.panel + " p-4 @[720px]:p-5"}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 id="profile-rank-heading" className={styles.sectionTitle}>排位信息</h2>
                <p className="mt-1 text-xs text-gray-400">{isHunterSeason ? "本赛季海域、击败数量与战绩" : "本赛季阵营、悬赏金与战绩"}</p>
              </div>
              {rankProfile && (
                <span className="rounded border border-gray-700 bg-gray-950 px-2 py-1 font-mono text-xs font-bold">
                  {rankProfile.seasonId}
                </span>
              )}
            </div>

            {!rankProfile ? (
              <div className="mt-4 rounded-xl border border-dashed border-violet-800/60 bg-gray-900/75 px-4 py-6 text-center text-sm text-gray-500">
                正在读取排位信息…
              </div>
            ) : !rankProfile.faction ? (
              <div className="mt-4 rounded-xl border border-dashed border-gray-700 bg-gray-950 px-4 py-5">
                <p className="font-bold text-violet-100">{isHunterSeason ? "尚未选择出海海域" : "尚未选择排位阵营"}</p>
                <p className="mt-1 text-xs leading-5 text-gray-400">{isHunterSeason ? "前往大厅的排位匹配选择海域。" : "前往大厅选择排位阵营并完成 5 场定级赛。"}</p>
              </div>
            ) : (
              <>
                <div className="mt-4 grid gap-2 @[560px]:grid-cols-3">
                  <section className="rounded-xl border border-gray-800 bg-gray-950 p-4">
                    <p className="text-xs font-bold text-violet-300">当前段位</p>
                    <p className="mt-2 text-xl font-black text-white">
                      {rankLabel(rankProfile.tier, rankProfile.division, rankProfile.placementGames, rankProfile.placementRequired)}
                    </p>
                    <p className="mt-1 text-xs font-bold text-violet-300">
                      {isHunterAffiliation(rankProfile.faction) ? <HunterDefeatCount value={rankProfile.rankPoints}/> : `悬赏金 ${formatRankBounty(rankProfile.rankPoints)}`}
                    </p>
                  </section>
                  <section className="rounded-xl border border-gray-800 bg-gray-950/45 p-4">
                    <p className="text-xs text-gray-500">{isHunterSeason ? "出海海域" : "排位阵营"}</p>
                    <p className={styles.affiliation}><AffiliationBadge faction={rankProfile.faction} /></p>
                  </section>
                  <section className="rounded-xl border border-gray-800 bg-gray-950/45 p-4">
                    <p className="text-xs text-gray-500">本赛季战绩</p>
                    <p className="mt-2 text-base font-black text-white">{rankProfile.wins} 胜 / {rankProfile.losses} 负</p>
                  </section>
                </div>
                <p className="mt-3 text-xs text-gray-500">北京时间 {dateLabel(rankProfile.seasonEndsAtUtc)} 截止</p>
              </>
            )}
            <section aria-labelledby="profile-mmr-heading" className="mt-3 rounded-xl border border-gray-800 bg-gray-950/45 p-4">
              <h3 id="profile-mmr-heading" className="text-xs font-bold text-violet-300">隐藏分（MMR）</h3>
              <dl className="mt-2 grid grid-cols-2 gap-2">
                <div>
                  <dt className="text-xs text-gray-400">标准排位</dt>
                  <dd className="font-bold tabular-nums text-white">{formatMatchRating(rankProfile?.matchRating)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-gray-400">超限排位</dt>
                  <dd className="font-bold tabular-nums text-white">{formatMatchRating(wildMatchRating)}</dd>
                </div>
              </dl>
            </section>
            <DailyRatingChart />
            <SeasonTitleCenter profile={rankProfile} onEquip={onEquipSeasonTitle} />
          </article>

          <article className={styles.panel + " p-4 @[720px]:p-5"}>
            <div className="flex flex-col gap-2 @[480px]:flex-row @[480px]:items-start @[480px]:justify-between @[480px]:gap-4">
              <div><h3 className="font-bold text-white">近期胜率趋势</h3><p className="mt-1 text-xs text-gray-500">空白日期表示没有符合条件的对局</p></div>
              <div className="flex gap-3 text-xs text-gray-500 @[480px]:shrink-0 @[480px]:flex-col @[480px]:gap-0 @[480px]:text-right">
                <p className="text-sm font-bold text-orange-300">先攻 {dataReady ? percent(stats.firstWinRate) : "—"}</p>
                <p className="@[480px]:mt-1">后攻 {dataReady ? percent(stats.secondWinRate) : "—"}</p>
              </div>
            </div>
            <div className="mt-5 flex h-40 items-end gap-1.5 border-b border-gray-700 px-1" role="img" aria-label="个人胜率趋势图">
              {(dataReady ? trend : []).map((point) => {
                const height = point.winRate == null ? 5 : Math.max(12, point.winRate * 100);
                return (
                  <div key={point.label} className="flex h-full min-w-0 flex-1 items-end">
                    <div
                      className={`w-full rounded-t-sm ${point.winRate == null ? "bg-gray-800" : "bg-gradient-to-t from-violet-900 to-violet-400"}`}
                      style={{ height: `${height}%` }}
                      title={`${point.label} · ${point.games} 场 · 胜率 ${percent(point.winRate)}`}
                    />
                  </div>
                );
              })}
              {!dataReady && <div className="m-auto text-sm text-gray-600">正在读取统计…</div>}
              {dataReady && trend.length === 0 && <div className="m-auto text-sm text-gray-600">当前周期暂无有效对局</div>}
            </div>
            {dataReady && trend.length > 0 && (
              <div className="mt-2 flex justify-between text-[10px] text-gray-600"><span>{trend[0]?.label}</span><span>{trend.at(-1)?.label}</span></div>
            )}
          </article>

          <article
            data-testid="player-leader-win-rates"
            className={styles.panel + " p-4 @[720px]:p-5"}
          >
            <div><h3 className="font-bold text-white">按领袖个人胜率</h3><p className="mt-1 text-xs text-gray-500">按所选周期内使用场次排序；点击领袖查看详细战绩</p></div>
            {selectedLeader ? (
              <>
                <div className="mt-4 flex flex-col gap-4 border-b border-gray-800 pb-4 @[480px]:flex-row @[480px]:items-center">
                  <LeaderPortrait item={selectedLeader} featured />
                  <div className="min-w-0 flex-1">
                    <h4 className="break-words font-bold text-white">{selectedLeaderName}</h4>
                    <p className="mt-1 text-xs text-gray-500">{selectedLeader.leaderNumber}</p>
                    <div className="mt-3 grid grid-cols-2 gap-2 text-center @[560px]:grid-cols-5">
                      <div><p className="font-bold text-white">{selectedLeader.games}</p><p className="text-[10px] text-gray-600">场次</p></div>
                      <div><p className="font-bold text-white">{selectedLeader.wins}胜/{selectedLeader.losses}负</p><p className="text-[10px] text-gray-600">战绩</p></div>
                      <div><p className="font-bold text-white">{percent(selectedLeader.usageRate)}</p><p className="text-[10px] text-gray-600">使用占比</p></div>
                      <div><p className="font-bold text-orange-300">{percent(selectedLeader.winRate)}</p><p className="text-[10px] text-gray-600">胜率</p></div>
                      <div className="col-span-2 @[560px]:col-span-1"><p className="font-bold text-white">{percent(selectedLeader.firstWinRate)} / {percent(selectedLeader.secondWinRate)}</p><p className="text-[10px] text-gray-600">先攻 / 后攻</p></div>
                    </div>
                  </div>
                </div>
                <div className="mt-3 grid gap-2 @[560px]:grid-cols-3">
                  {topLeaders.map((item, index) => {
                    const card = getCard(item.leaderNumber);
                    const active = item.leaderNumber === selectedLeader.leaderNumber;
                    return (
                      <button
                        key={item.leaderNumber}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setSelectedLeaderNumber(item.leaderNumber)}
                        className={`flex min-w-0 items-center gap-2 rounded-xl border p-2 text-left transition-colors ${active ? "border-violet-700 bg-violet-500/10" : "border-gray-800 bg-gray-950/50 hover:border-gray-600"}`}
                      >
                        <LeaderPortrait item={item} />
                        <span className="min-w-0"><span className="block break-words text-xs font-bold text-gray-200">{index + 1}. {card?.name ?? item.leaderNumber}</span><span className="mt-1 block text-[10px] text-gray-600">{item.games} 场 · {percent(item.winRate)}</span></span>
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="mt-4 rounded-xl border border-dashed border-gray-700 py-10 text-center text-sm text-gray-600">完成一场真人有效对局后，这里会自动生成偏好</div>
            )}
          </article>

          <article
            data-testid="champion-title-management"
            aria-labelledby="champion-title-heading"
            className={styles.panel + " p-4 @[720px]:p-5"}
          >
            <div>
              <h2 id="champion-title-heading" className={styles.sectionTitle}>最强称号管理</h2>
              <p className="mt-1 text-xs leading-5 text-gray-400">装备后会在所有对局中展示，不再要求使用称号对应的 Leader。称号资格仍按近 30 日战绩滚动更新。</p>
            </div>
            <div className="mt-4 grid gap-4 @[760px]:grid-cols-2">
              <section className="min-w-0 rounded-xl border border-gray-800 bg-gray-950/50 p-3">
                <h3 className="text-sm font-bold text-amber-100">我持有的称号</h3>
                {championLeaderNumbers.length > 0 ? (
                  <div className="mt-3 grid gap-2">
                    {championLeaderNumbers.map((leaderNumber) => {
                      const equipped = leaderNumber === equippedChampionLeaderNumber;
                      const saving = savingChampionTitle === leaderNumber;
                      return (
                        <button
                          key={leaderNumber}
                          type="button"
                          aria-pressed={equipped}
                          onClick={() => equipChampionTitle(leaderNumber)}
                          disabled={savingChampionTitle !== null}
                          className={`flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left transition-colors ${equipped ? "border-amber-400 bg-amber-500/15" : "border-gray-700 bg-gray-950/45 hover:border-amber-600"} disabled:cursor-wait`}
                        >
                          <LeaderChampionBadge leaderNumber={leaderNumber} />
                          <span className={`shrink-0 text-xs font-bold ${equipped ? "text-amber-200" : "text-gray-500"}`}>
                            {saving ? "装备中…" : equipped ? "已装备" : "装备"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="mt-3 rounded-xl border border-dashed border-amber-900/60 px-3 py-6 text-center text-xs leading-5 text-gray-500">
                    当前还没有持有“最强”称号。达到动态场次、活跃日和对手数门槛后，系统会自动授予。
                  </div>
                )}
                <p className="mt-3 text-[11px] leading-5 text-gray-500">为延续现有展示行为，持有称号时不可卸下；所选称号失效后会自动展示仍持有的第一枚称号。</p>
              </section>

              <section className="min-w-0 rounded-xl border border-gray-800 bg-gray-900/75 p-3">
                <h3 className="text-sm font-bold text-white">称号战绩查询</h3>
                <p className="mt-1 text-xs leading-5 text-gray-500">输入 Leader 编号，匿名查看当前称号持有者近 30 日的总场次和原始胜率。</p>
                <form
                  className="mt-3 flex flex-col gap-2 @[480px]:flex-row"
                  onSubmit={(event) => { event.preventDefault(); queryChampionTitle(); }}
                >
                  <TextField
                    aria-label="Leader 编号"
                    value={championQueryInput}
                    onChange={(event) => setChampionQueryInput(event.target.value.toUpperCase())}
                    maxLength={32}
                    autoCapitalize="characters"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder="例如 OP01-001"
                    className="min-w-0 flex-1 font-mono uppercase placeholder:font-sans"
                  />
                  <button
                    type="submit"
                    disabled={!championQueryInput.trim() || (leaderChampionQuery?.leaderNumber === championQueryInput.trim().toUpperCase() && leaderChampionQuery.result === undefined)}
                    className="min-h-11 shrink-0 rounded-xl bg-amber-500 px-5 text-sm font-black text-gray-950 transition-colors hover:bg-amber-400 disabled:cursor-wait disabled:bg-gray-700 disabled:text-gray-500"
                  >
                    查询
                  </button>
                </form>
                {leaderChampionQuery && (
                  <div className="mt-3 min-h-20 rounded-xl border border-gray-800 bg-gray-950/55 p-3" aria-live="polite">
                    {leaderChampionQuery.result === undefined ? (
                      <p className="text-sm text-gray-500">正在查询 {leaderChampionQuery.leaderNumber}…</p>
                    ) : leaderChampionQuery.result === false ? (
                      <p role="alert" className="text-sm text-red-300">{leaderChampionQuery.error ?? "查询失败，请稍后重试。"}</p>
                    ) : leaderChampionQuery.champion ? (
                      <div>
                        <p className="font-mono text-xs font-bold text-amber-200">{leaderChampionQuery.leaderNumber}</p>
                        <div className="mt-2 grid grid-cols-2 gap-2 text-center">
                          <div className="rounded-lg bg-gray-900 p-2"><p className="text-lg font-black text-white">{leaderChampionQuery.champion.games}</p><p className="text-[10px] text-gray-600">近 30 日总场次</p></div>
                          <div className="rounded-lg bg-gray-900 p-2"><p className="text-lg font-black text-amber-300">{percent(leaderChampionQuery.champion.winRate)}</p><p className="text-[10px] text-gray-600">原始胜率</p></div>
                        </div>
                      </div>
                    ) : (
                      <p className="text-sm leading-6 text-gray-500">{leaderChampionQuery.leaderNumber} 当前暂无满足资格门槛的称号持有者。</p>
                    )}
                  </div>
                )}
              </section>
            </div>
          </article>
        </div>

        <div className={styles.accountTools}>
          <article className={styles.panel + " p-4"}>
            <ProfileCardBacks />
          </article>

          <article className={styles.panel + " p-4"}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-bold text-white">账户安全</h3>
                <p className="mt-1 text-xs text-gray-500">修改后，其他已登录会话将失效</p>
              </div>
              <span className="shrink-0 whitespace-nowrap rounded-full border border-success/40 bg-success/10 px-2.5 py-1 text-sm font-bold text-success">密码已保护</span>
            </div>
            <div className="mt-4 grid gap-3">
              <Field label="当前密码">
                <TextField
                  type="password"
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  autoComplete="current-password"
                  maxLength={128}
                  invalid={Boolean(passwordError)}
                />
              </Field>
              <div className="grid gap-3">
                <Field label="新密码">
                  <TextField
                    type="password"
                    value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)}
                    autoComplete="new-password"
                    maxLength={128}
                    placeholder="8–128 个字符"
                    invalid={Boolean(passwordError)}
                  />
                </Field>
                <Field label="确认新密码">
                  <TextField
                    type="password"
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    onKeyDown={(event) => event.key === "Enter" && changePassword()}
                    autoComplete="new-password"
                    maxLength={128}
                    invalid={Boolean(passwordError)}
                  />
                </Field>
              </div>
            </div>
            {passwordError && <p role="alert" className="mt-3 text-xs text-red-300">{passwordError}</p>}
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={changePassword}
                disabled={savingPassword}
                className={port.control + " " + port.primary + " min-h-11 w-full px-4 text-sm font-bold @[480px]:w-auto"}
              >
                {savingPassword ? "修改中…" : "修改密码"}
              </button>
            </div>
          </article>

          <article className={styles.panel + " p-4"}>
            <h3 className="font-bold text-white">更多</h3>
            <div className="mt-3 grid grid-cols-1 gap-2 @[420px]:grid-cols-2">
              <button type="button" onClick={onOpenSettings} className={shortcutClass}><span><strong className="block text-gray-200">设置</strong><span className="mt-1 block text-xs text-gray-500">界面布局</span></span><span className="text-gray-600">›</span></button>
              {onOpenAdmin && <button type="button" onClick={onOpenAdmin} className={shortcutClass}>管理中心<span aria-hidden="true">›</span></button>}
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
