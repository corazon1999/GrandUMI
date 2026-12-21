"use client";

import { useCardArtVersion } from "@/hooks/useCardArtVersion";
import { ArrowRight, Check, ChevronRight, CircleHelp, Gem, Layers, Plus, RotateCcw, Sparkles, Swords, Users, X } from "lucide-react";
import styles from "./Lobby.module.css";
import type { HomeBattleMode } from "./homeLocation";
import PlayerName from "@/components/ui/PlayerName";
import { RANK_AFFILIATION_NAMES } from "@/lib/rankAffiliation";

import { useEffect, useState } from "react";
import { useNetStore } from "@/store/netStore";
import { HomeRequest } from "@/net/HomeProtocol";
import { showMessage } from "@/components/ui/MessageBox";
import Modal from "@/components/ui/Modal";
import { LeaderChampionBadgeList } from "@/components/ui/LeaderChampionBadge";
import RankTierBadge from "@/components/ui/RankTierBadge";
import HunterSeasonPanel from "./HunterSeasonPanel";
import VolumeCoverCarousel from "./VolumeCoverCarousel";
import CopyCodeButton from "./CopyCodeButton";
import SpectateSettingsPanel from "./SpectateSettingsPanel";
import LearnEntry from "./LearnEntry";
import Link from "next/link";
import { takePlan, takeReplayPlan, type PracticePlan } from "@/components/study/PracticeLink";
import { FriendRoomRuleModal, MatchRuleModal, PracticeRuleModal } from "./LobbyRuleModals";
import { advanceImageFallback, CARD_BACK_SRC, thumbSrc } from "@/lib/sprite";
import { formatRankBounty } from "@/lib/rankBounty";
import { loadAllDecks, subscribeDecksUpdated } from "@/data/DeckMapper";
import { eventBus } from "@/net/eventBus";
import type { LobbyActivity, MatchQueueKind, MsgLobbyActivity, RankFaction, RankedMode } from "@/types/net";

const RANK_FACTIONS: ReadonlyArray<{ id: RankFaction; name: string; titles: readonly string[]; className: string }> = [
  { id: "pirate", name: "海贼阵营", titles: ["见习海贼", "海贼战斗员", "海贼干部", "副船长", "船长"], className: "border-error/40 bg-error/5 hover:border-error" },
  { id: "marine", name: "海军阵营", titles: ["海军三等兵", "海军少尉", "海军少校", "海军少将", "海军中将"], className: "border-primary/40 bg-primary-tint/50 hover:border-primary" },
  { id: "government", name: "世界政府阵营", titles: ["政府线人", "初级特工", "CP9 特工", "CP0 特工", "浅海契约"], className: "border-warning/40 bg-warning/5 hover:border-warning" },
];

const RANK_FACTION_NAMES = RANK_AFFILIATION_NAMES;

const LOBBY_MODES = [
  { id: "ranked", label: "排位模式", Icon: Swords },
  { id: "casual", label: "休闲模式", Icon: Layers },
  { id: "friend", label: "好友模式", Icon: Users },
  { id: "expansion", label: "新卡扩展模式", Icon: Sparkles },
  { id: "practice", label: "单人练习模式", Icon: RotateCcw },
  { id: "hex", label: "海克斯模式", Icon: Gem },
] as const;

type LobbyMode = typeof LOBBY_MODES[number]["id"];
type PublicLobbyMode = Exclude<LobbyMode, "friend" | "practice">;

const MATCH_POOL_RULES: Record<MatchQueueKind, string> = {
  ranked: "标准排位使用统一卡池，遵循标准轮换与禁限卡表。",
  rankedWild: "超限排位可使用角标 1 等已轮换卡牌，但仍执行官网禁卡表。",
  casualStandard: "标准休闲遵循当前环境禁限卡表。",
  casual: "超限休闲可使用角标 1 等已轮换卡牌，但仍执行官网禁卡表。",
  expansion: "新卡扩展使用全卡池与禁卡表。",
  hex: "海克斯使用全卡池，关闭禁卡表；每局随机生成 3 段可重复的银/金/棱彩品质序列，双方共享，并分别在自己的第 1、3、6 回合开始前私密三选一。每轮三个候选各可刷新 1 次，已向该玩家展示过的海克斯整局不会再次出现。",
};

function publicLobbyMode(queue: MatchQueueKind): PublicLobbyMode {
  if (queue === "ranked" || queue === "rankedWild") return "ranked";
  if (queue === "expansion" || queue === "hex") return queue;
  return "casual";
}

function ActivityLine({ mode, activity }: { mode: PublicLobbyMode; activity: LobbyActivity | undefined }) {
  const BanIcon = mode === "hex" ? X : Check;
  return (
    <span className={styles.activity}>
      <span>禁卡表 <BanIcon size={15} role="img" aria-label={mode === "hex" ? "未启用" : "已启用"} /></span>
      <span>房间 <strong>{activity?.rooms ?? "—"}</strong></span>
      <span>匹配中 <strong>{activity?.matching ?? "—"}</strong></span>
    </span>
  );
}

function ModeHeading({ title, helpLabel, onClick }: {
  title: string;
  helpLabel: string;
  onClick: () => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <h2>{title}</h2>
      <button type="button" className={styles.iconButton + " ml-auto"} title={helpLabel} aria-label={helpLabel}
        aria-haspopup="dialog" onClick={onClick}>
        <CircleHelp size={19} aria-hidden="true" />
      </button>
    </div>
  );
}

function RankFactionRules({ currentFaction }: { currentFaction?: RankFaction | null }) {
  return (
    <div id="rank-faction-rules" className="mt-2 rounded-xl border border-outline bg-surface-background p-3 text-xs leading-5 text-on-surface">
      <p className="font-bold text-primary">阵营只改变排位称号，不影响匹配范围或悬赏金结算。</p>
      <div className="mt-3 grid gap-2 @[640px]:grid-cols-3">
        {RANK_FACTIONS.map((faction) => (
          <section
            key={faction.id}
            className={`rounded-lg border p-2.5 ${faction.id === currentFaction ? "border-primary bg-primary-tint" : "border-outline bg-surface-background"}`}
          >
            <h3 className="font-black text-on-surface">{faction.name}{faction.id === currentFaction ? "（当前）" : ""}</h3>
            <p className="mt-1 text-on-surface-muted">{faction.titles.join("、")}</p>
          </section>
        ))}
      </div>
      <ul className="mt-3 list-disc space-y-1 pl-4 text-on-surface-muted">
        <li>先完成 5 场定级赛；定级结果最高为各阵营第三阶 I。</li>
        <li>每个称号分 III、II、I 三个小段；悬赏金每增加 1000万贝里变化一个小段，每增加 3000万贝里进入下一称号。</li>
        <li>悬赏金未达到 1亿5000万贝里时，基础胜负会增加或减少 200万贝里；11 连胜起奖励封顶 100万贝里，6 连败起保护封顶 50万贝里。</li>
        <li>低悬赏方每低 1000万贝里多加或少扣 10万贝里；未达到 1亿5000万贝里时，最多修正 50万贝里。高悬赏方按本档位的基础胜负分结算。</li>
        <li>悬赏金达到 1亿5000万但未达到 3亿贝里时，基础胜负增加或减少 400万贝里；连胜奖励、连败保护和分差修正上限分别最高为 200万、100万和 100万贝里。</li>
        <li>悬赏金达到 3亿但未达到 6亿贝里时，基础胜负增加或减少 800万贝里；连胜奖励、连败保护和分差修正上限分别最高为 400万、200万和 200万贝里。</li>
        <li>悬赏金达到 6亿但未达到 10亿贝里时，基础胜负增加或减少 1500万贝里；连胜奖励最高 750万贝里，连败保护和分差修正上限均为 380万贝里。</li>
        <li>悬赏金达到 10亿但未达到 20亿贝里时，基础胜负增加或减少 2500万贝里；连胜奖励最高 1250万贝里，连败保护和分差修正上限均为 630万贝里。</li>
        <li>悬赏金达到 20亿贝里后，基础胜负增加或减少 5000万贝里；连胜奖励最高 2500万贝里，连败保护和分差修正上限均为 1260万贝里。</li>
        <li>终结至少 3 连胜的玩家时，会按对方赛前悬赏金档位额外获得一次连胜赏金：1亿5000万、3亿、6亿、10亿和20亿档分别为 200万、400万、750万、1250万和2500万贝里。</li>
        <li>悬赏金达到 1亿5000万、3亿、6亿、10亿或 20亿贝里后，对应档位会成为永久保底线，之后不会再掉回上一档。</li>
        <li>第一阶不因失败降低显示悬赏金，第二、三阶拥有大段保护；每局结算会逐项展示悬赏金变化。</li>
        <li>进入新世界后，海贼、海军、世界政府普通玩家分别显示超新星、大将候补、神之骑士团；阵营前列玩家会获得海贼王、四皇、海军元帅、海军大将、世界之王或五老星称号。</li>
        <li>更换阵营会清空本赛季悬赏金、定级进度和战绩，并重新开始定级。</li>
      </ul>
    </div>
  );
}

// 从导出卡组码（exportDeckString 格式 A）统计主卡组张数：
// 卡牌行形如「<数量> <卡号>」，跳过「# 注释」与「领航:」行。
// 解析不出（返回 0）时按「未知」处理，调用方 fail-open，避免误拦合法卡组。
function countMainCards(deckStr: string): number {
  let total = 0;
  for (const line of deckStr.split("\n")) {
    const m = line.match(/^\s*(\d+)\s+[A-Za-z]/);
    if (m) total += parseInt(m[1], 10);
  }
  return total;
}

export default function LobbyPanel({ onGoToDeck, initialMode = "match" }: { onGoToDeck: (mode: HomeBattleMode) => void; initialMode?: HomeBattleMode }) {
  useCardArtVersion();
  const matchState    = useNetStore((s) => s.matchState);
  const regularDeck = useNetStore((s) => s.selectedDeck);
  const opponentName  = useNetStore((s) => s.opponentName);
  const matchQueueKind = useNetStore((s) => s.matchQueueKind);
  const environment = useNetStore((s) => s.matchQueueKind === "hex" || s.matchQueueKind === "expansion" ? null : s.matchEnvironment?.queues[s.matchQueueKind]);
  const rankedMode: RankedMode = matchQueueKind === "rankedWild" || matchQueueKind === "casual" ? "wild" : "standard";
  const rankProfile = useNetStore((s) => s.rankProfiles[rankedMode]);
  const isHunterSeason = rankProfile?.seasonId === "S2";
  const playerName    = useNetStore((s) => s.playerName);
  const roomCode      = useNetStore((s) => s.roomCode);
  const roomOperation = useNetStore((s) => s.roomOperation);
  const connState     = useNetStore((s) => s.connState);
  const maintenance   = useNetStore((s) => s.maintenance);

  const [roomMode, setRoomMode] = useState<"none" | "create" | "join">("none");
  const [playMode, setPlayMode] = useState<"match" | "friend" | "practice">(
    initialMode === "bot" ? "practice" : initialMode,
  );
  const [activity, setActivity] = useState<MsgLobbyActivity | null>(null);
  const queueActivity = connState !== "connected" ? undefined
    : matchQueueKind === "hex" || matchQueueKind === "expansion" ? activity?.modes[matchQueueKind]
    : activity?.queues?.[matchQueueKind];
  const [joinInput, setJoinInput] = useState("");
  const [applyBanList, setApplyBanList] = useState(false);
  const [friendHexMode, setFriendHexMode] = useState(false);
  const [opponentDeckName, setOpponentDeckName] = useState("");
  const [savedDecks, setSavedDecks] = useState<ReturnType<typeof loadAllDecks>>({});
  const [computer, setComputer] = useState(initialMode === "bot");
  const [difficulty, setDifficulty] = useState<"normal" | "hard" | "expert">("normal");
  const [timed, setTimed] = useState(false);
  const [practiceGoFirst, setPracticeGoFirst] = useState<boolean | undefined>(undefined);
  const [plan, setPlan] = useState<PracticePlan>();
  const [fork,setFork]=useState<ReturnType<typeof takeReplayPlan>>();
  const selectedDeck = playMode==="practice" && plan ? plan.deck : regularDeck;
  const plannedOpponent = plan?.opponent;
  const opponentLabel = opponentDeckName===":copy:" ? plannedOpponent?.name : opponentDeckName;
  useEffect(() => {
    const url = new URL(location.href);
    const queue = url.searchParams.get("queue");
    const store = useNetStore.getState();
    if (store.matchState !== "idle" || store.roomOperation !== "idle" || store.roomCode) return;
    if (queue==="ranked" || queue==="casualStandard" || queue==="expansion" || queue==="hex")
      store.setMatchQueueKind(queue);
    if (url.searchParams.has("plan") && initialMode==="practice") {
      const copy = takePlan();
      if (copy) {
        setPlan(copy);
        setPracticeGoFirst(copy.goFirst);
        if (copy.opponent) setOpponentDeckName(":copy:");
      } else showMessage("练习副本已失效，请重新选择卡组", "error");
    }
    if (url.searchParams.has("fork") && initialMode==="practice") {
      setFork(takeReplayPlan());
      url.searchParams.delete("fork");
      history.replaceState(history.state,"",url);
    }
    if (queue || url.searchParams.has("plan")) {
      url.searchParams.delete("queue");
      url.searchParams.delete("plan");
      history.replaceState(history.state,"",url);
    }
  }, [initialMode]);
  const [pendingFaction, setPendingFaction] = useState<RankFaction | null>(null);
  const [factionEditorOpen, setFactionEditorOpen] = useState(false);
  const [rankRulesOpen, setRankRulesOpen] = useState(false);
  const [matchRuleOpen, setMatchRuleOpen] = useState(false);
  const [friendRuleOpen, setFriendRuleOpen] = useState(false);
  const [practiceRuleOpen, setPracticeRuleOpen] = useState(false);

  // 主卡组须恰好 50 张（后端 DeckValidator 强制，不满会被拒，bug #183）。
  // 张数不符时提供更换卡组入口。
  // mainCount === 0 表示解析失败/未知，fail-open 不拦截，交由后端校验兜底。
  const mainCount     = selectedDeck ? countMainCards(selectedDeck.cards) : 0;
  const deckIncomplete = mainCount > 0 && mainCount !== 50;
  const canEnter      = !!selectedDeck && !deckIncomplete && connState === "connected" && roomOperation === "idle" && !maintenance.enabled;
  const isRanked = matchQueueKind === "ranked" || matchQueueKind === "rankedWild";
  const isHex = matchQueueKind === "hex";
  const isExpansion = matchQueueKind === "expansion";
  const activeMode = playMode === "match" ? publicLobbyMode(matchQueueKind) : playMode;

  const selectMode = (mode: LobbyMode) => {
    if (mode === "friend" || mode === "practice") {
      setPlayMode(mode);
      return;
    }
    setPlayMode("match");
    if (mode === publicLobbyMode(matchQueueKind)) return;
    const queue = mode === "ranked" ? (rankedMode === "wild" ? "rankedWild" : "ranked")
      : mode === "casual" ? (rankedMode === "wild" ? "casual" : "casualStandard")
      : mode;
    useNetStore.getState().setMatchQueueKind(queue);
  };

  useEffect(() => {
    if (connState !== "connected" || playMode !== "match") return;
    const onMessage = (msg: { proto: string }) => {
      if (msg.proto === "MsgLobbyActivity") setActivity(msg as MsgLobbyActivity);
    };
    eventBus.on("message", onMessage);
    HomeRequest.requestLobbyActivity();
    const interval = window.setInterval(() => HomeRequest.requestLobbyActivity(), 5000);
    return () => {
      eventBus.off("message", onMessage);
      window.clearInterval(interval);
    };
  }, [connState, playMode]);
  const matchQueueLabel = matchQueueKind === "hex"
    ? "海克斯"
    : isExpansion ? "新卡扩展"
    : matchQueueKind === "rankedWild"
    ? "超限排位"
    : matchQueueKind === "ranked"
      ? "标准排位"
      : matchQueueKind === "casual"
        ? "超限休闲"
        : "标准休闲";
  const canQueue = canEnter && (!isRanked || Boolean(rankProfile?.faction));

  useEffect(() => {
    if (activeMode === "ranked" && !rankProfile) HomeRequest.requestRankSnapshot(rankedMode);
  }, [activeMode, rankProfile, rankedMode]);

  useEffect(() => {
    if (roomMode === "create" && roomOperation === "idle" && !roomCode) {
      setRoomMode("none");
    }
  }, [roomCode, roomMode, roomOperation]);

  const handleMatch = () => {
    if (!selectedDeck) return;
    if (isRanked && !rankProfile?.faction) {
      showMessage(isHunterSeason ? "开始排位前请先选择出海海域" : "开始排位前请先选择排位阵营", "error");
      return;
    }
    const sent = HomeRequest.enterMatch(selectedDeck.cards, selectedDeck.name, matchQueueKind);
    if (!sent) {
      showMessage("服务器未连接，请稍后重试", "error");
    }
  };

  const requestFactionChange = (faction: RankFaction) => {
    if (!rankProfile?.faction) {
      HomeRequest.selectRankFaction(faction, false, rankedMode);
      return;
    }
    if (rankProfile.faction !== faction) setPendingFaction(faction);
  };

  const confirmFactionChange = () => {
    if (!pendingFaction) return;
    HomeRequest.selectRankFaction(pendingFaction, true, rankedMode);
    setPendingFaction(null);
  };

  const handleCancelMatch = () => {
    HomeRequest.cancelMatch();
  };

  useEffect(() => {
    if (playMode !== "practice") return;
    const refresh = () => setSavedDecks(loadAllDecks());
    refresh();
    return subscribeDecksUpdated(refresh);
  }, [playMode]);

  const handlePractice = () => {
    if (!selectedDeck) return;
    const opponentDeck = opponentDeckName ? savedDecks[opponentDeckName] : undefined;
    const opponentCards = opponentDeckName===":copy:" ? plannedOpponent?.cards :
      opponentDeck ? [opponentDeck.leader, ...opponentDeck.cards].join("\n") : undefined;
    const sent = computer
      ? HomeRequest.startSparring(selectedDeck.cards, selectedDeck.name, difficulty, timed || difficulty !== "normal",
          practiceGoFirst, opponentCards, opponentLabel || undefined)
      : HomeRequest.enterPractice(selectedDeck.cards, practiceGoFirst, opponentCards);
    if (!sent) {
      showMessage("服务器未连接，请稍后重试", "error");
    }
  };

  const handleCreateRoom = () => {
    if (!selectedDeck) return;
    setRoomMode("create");
    useNetStore.getState().setRoomOperation("creating");
    const sent = HomeRequest.createRoom(selectedDeck.cards, selectedDeck.name, friendHexMode, applyBanList);
    if (!sent) {
      showMessage("服务器未连接，请稍后重试", "error");
      useNetStore.getState().setRoomOperation("idle");
      setRoomMode("none");
    }
  };

  const handleJoinRoom = () => {
    if (!selectedDeck) return;
    setRoomMode("join");
  };

  const confirmJoinRoom = () => {
    const code = joinInput.trim().toUpperCase();
    if (code.length < 6 || !selectedDeck) return;
    useNetStore.getState().setRoomOperation("joining");
    const sent = HomeRequest.joinRoom(code, selectedDeck.cards, selectedDeck.name);
    if (!sent) {
      useNetStore.getState().setRoomOperation("idle");
      showMessage("服务器未连接，房间码已保留，请重连后重试", "error");
    }
  };

  const handleCancelRoom = () => {
    HomeRequest.cancelRoom();
    useNetStore.getState().setRoomOperation("idle");
    setRoomMode("none");
    setJoinInput("");
  };

  const modeLocked = matchState !== "idle" || roomOperation !== "idle" || Boolean(roomCode);
  const entryHint = !selectedDeck
    ? "请先选择一副卡组"
    : deckIncomplete
      ? `卡组需正好 50 张，当前 ${mainCount} 张`
      : maintenance.enabled
        ? "维护更新中，暂时无法开始新的对局"
      : connState !== "connected"
        ? "服务器连接恢复后即可开始"
        : "";

  const chooseDeck = () => onGoToDeck(playMode === "practice" && computer ? "bot" : playMode);
  const chooseAction = !selectedDeck || deckIncomplete
    ? <button type="button" onClick={chooseDeck} className={styles.primary + " h-12 w-full"}>
        {selectedDeck ? "更换卡组" : "选择卡组"} <ArrowRight size={18} aria-hidden />
      </button>
    : null;

  const modeContent = (
    <>
      {playMode === "match" && (
        <div className="flex flex-col gap-3">
          {matchState === "idle" && (
            <>
              <ModeHeading title={isRanked ? "排位赛制" : isHex ? "海克斯匹配" : isExpansion ? "新卡扩展匹配" : "休闲赛制"} helpLabel="匹配规则" onClick={() => setMatchRuleOpen(true)} />
              {!isHex && !isExpansion && <div className={styles.choices + " grid grid-cols-2"} aria-label={isRanked ? "排位模式" : "休闲模式"}>
                  <button
                    type="button"
                    onClick={() => useNetStore.getState().setMatchQueueKind(isRanked ? "ranked" : "casualStandard")}
                    aria-pressed={rankedMode === "standard"}
                    className="min-h-11 rounded-lg px-3 text-sm font-black"
                  >
                    标准
                  </button>
                  <button
                    type="button"
                    onClick={() => useNetStore.getState().setMatchQueueKind(isRanked ? "rankedWild" : "casual")}
                    aria-pressed={rankedMode === "wild"}
                    className="min-h-11 rounded-lg px-3 text-sm font-black"
                  >
                    超限
                  </button>
                </div>}

              {environment && <details className="rounded-lg border border-outline/40 px-3 text-sm">
                <summary className="py-2 font-bold text-primary" data-match-environment aria-live="polite">
                  当前环境 {environment.name}
                </summary>
                <dl className="grid gap-2 pb-3 text-xs leading-5 text-on-surface-muted">
                  <div>
                    <dt className="font-bold">可用卡集</dt>
                    <dd>{environment.allowedSets.join("、") || "按当前模式规则开放"}</dd>
                  </div>
                  <div>
                    <dt className="font-bold">额外禁卡</dt>
                    <dd>{environment.bannedCards.join("、") || "无"}</dd>
                  </div>
                </dl>
              </details>}

              {isRanked && rankProfile && (isHunterSeason ? <HunterSeasonPanel profile={rankProfile} mode={rankedMode} /> : (
                <div className="rounded-xl border border-primary/30 bg-primary-tint/40 p-3">
                  {!rankProfile.faction ? (
                    <div>
                      <p className="text-sm font-black text-primary">{rankProfile.seasonId} · 选择你的排位阵营</p>
                      <p className="mt-1 text-xs leading-5 text-on-surface-muted">阵营只影响称号和阵营榜名次，不影响悬赏金结算或匹配；之后可更换，但会清空本赛季排位进度。</p>
                      <div className="mt-3 grid gap-2 @[640px]:grid-cols-3">
                        {RANK_FACTIONS.map((faction) => (
                          <button
                            key={faction.id}
                            type="button"
                            onClick={() => requestFactionChange(faction.id)}
                            className={`min-h-16 rounded-lg border px-3 py-2 text-left transition-colors ${faction.className}`}
                          >
                            <span className="block text-sm font-black text-on-surface">{faction.name}</span>
                            <span className="mt-1 block text-[11px] text-on-surface">完成定级后获得对应阵营称号</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <>
                      <div>
                        <p className="text-xs font-bold text-primary">{RANK_FACTION_NAMES[rankProfile.faction]} · {rankProfile.seasonId}</p>
                        <p className="mt-1 text-[11px] font-bold text-on-surface-muted">当前段位</p>
                        <div className="mt-0.5 flex min-h-7 min-w-0 flex-wrap items-center gap-2">
                          {rankProfile.placementGames < rankProfile.placementRequired
                            ? <span className="text-lg font-black text-on-surface">定级中 {rankProfile.placementGames}/{rankProfile.placementRequired}</span>
                            : <RankTierBadge faction={rankProfile.faction} tier={rankProfile.tier} division={rankProfile.division} className="text-sm" />}
                          <LeaderChampionBadgeList leaderNumbers={rankProfile.championLeaderNumbers} maxVisible={2} />
                        </div>
                        <p className="mt-1 text-xs font-bold text-primary">悬赏金 {formatRankBounty(rankProfile.rankPoints)}</p>
                      </div>
                      <p className="mt-2 text-xs text-on-surface-muted">战绩 {rankProfile.wins} 胜 / {rankProfile.losses} 负 · 北京时间 {new Date(rankProfile.seasonEndsAtUtc).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", dateStyle: "medium", timeStyle: "short" })} 截止</p>
                      <div className="mt-2 grid grid-cols-2 border-y border-outline" aria-label="排位阵营操作">
                        <button
                          type="button"
                          aria-expanded={factionEditorOpen}
                          aria-controls="rank-faction-editor"
                          onClick={() => {
                            setFactionEditorOpen((open) => !open);
                            setRankRulesOpen(false);
                          }}
                          className="min-h-11 px-2 text-left text-sm font-bold text-primary transition-colors hover:bg-primary/10/30"
                        >
                          更换阵营
                        </button>
                        <button
                          type="button"
                          aria-expanded={rankRulesOpen}
                          aria-controls="rank-faction-rules"
                          onClick={() => {
                            setRankRulesOpen((open) => !open);
                            setFactionEditorOpen(false);
                          }}
                          title="阵营规则" className={styles.iconButton + " justify-self-end"}
                        >
                          <CircleHelp size={18} aria-hidden="true" /><span className="sr-only">阵营规则</span>
                        </button>
                      </div>
                      {factionEditorOpen && (
                        <div id="rank-faction-editor" className="mt-2">
                          <p className="mb-2 text-xs leading-5 text-on-surface-muted">更换后将清空本赛季悬赏金、定级进度和战绩，并从头定级。</p>
                          <div className="grid gap-2 @[640px]:grid-cols-3">
                            {RANK_FACTIONS.map((faction) => (
                              <button
                                key={faction.id}
                                type="button"
                                disabled={faction.id === rankProfile.faction}
                                onClick={() => requestFactionChange(faction.id)}
                                className={`min-h-16 rounded-lg border px-3 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${faction.className}`}
                              >
                                <span className="block text-sm font-black text-on-surface">{faction.id === rankProfile.faction ? `${faction.name}（当前）` : faction.name}</span>
                                <span className="mt-1 block text-[11px] text-on-surface">{faction.id === rankProfile.faction ? `当前段位：${rankProfile.tier}${rankProfile.division ? ` ${["", "I", "II", "III"][rankProfile.division]}` : ""}` : "更换后重新参加定级赛"}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      {rankRulesOpen && <RankFactionRules currentFaction={rankProfile.faction} />}
                    </>
                  )}
                </div>
              ))}
              <div className={styles.action}>
                {chooseAction ?? <button
                  type="button"
                  onClick={handleMatch}
                  disabled={!canQueue}
                  className={styles.primary + " h-12 w-full"}
                >
                  开始{matchQueueLabel}匹配
                </button>}
              </div>
            </>
          )}
          {matchState === "submitting" && (
            <p role="status" className="py-2 text-center font-bold text-primary">正在提交匹配…</p>
          )}
          {matchState === "matching" && (
            <div className="flex flex-col items-center gap-3 py-2" role="status">
              <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
              <p className="font-bold text-primary">正在寻找{matchQueueLabel}对手…</p>
              {rankedMode === "wild" && queueActivity?.matching === 1 &&
                <p className="text-sm text-on-surface-muted">当前队列仅你一人，标准模式单独匹配。</p>}
              {environment && <p className="text-sm text-on-surface-muted">当前环境 {environment.name}</p>}
              <button type="button" onClick={handleCancelMatch} className="min-h-11 rounded-lg px-4 text-sm text-on-surface-muted hover:bg-surface-subtle hover:text-on-surface">
                取消匹配
              </button>
            </div>
          )}
          {matchState === "matched" && (
            <div className="py-2 text-center" role="status">
              <p className="font-bold text-success">匹配成功</p>
              <p className="mt-2 text-sm text-on-surface">对手：<strong className="text-on-surface"><PlayerName name={opponentName} /></strong></p>
              <p className="mt-1 text-sm text-on-surface-muted">正在进入牌桌…</p>
            </div>
          )}
        </div>
      )}

      {playMode === "practice" && (
        <div className={styles.practice}>
          <ModeHeading title="练习方式" helpLabel="单人练习说明" onClick={() => setPracticeRuleOpen(true)} />
          {fork && <section className="grid gap-2 rounded-xl border border-amber-300/50 bg-slate-950/90 p-3 text-sm text-white">
            <b>录像续局 · 第 {fork.turn} 回合 · {fork.phase}</b>
            <p>使用本人的云录像，一号位为自己。按当前规则模拟，未知手牌、生命和牌堆重新抽样。历史临时效果可能不同。独立练习不计战绩。</p>
            <button type="button" className={styles.primary+" min-h-12"} disabled={modeLocked || connState!=="connected" || maintenance.enabled}
              onClick={()=>{if(!HomeRequest.forkPractice(fork.replayId,fork.tick)) showMessage("请登录原参赛账号并确认连接正常","error");}}>进入模拟桌</button>
            <button type="button" className="underline" onClick={()=>setFork(undefined)}>取消</button>
          </section>}
          <div className={styles.choices + " grid grid-cols-2"} role="group" aria-label="练习方式">
            <button type="button" className="min-h-11 rounded-lg text-sm font-bold" aria-pressed={!computer} onClick={() => setComputer(false)}>双控练习</button>
            <button type="button" className="min-h-11 rounded-lg text-sm font-bold" aria-pressed={computer} onClick={() => setComputer(true)}>AI 对战</button>
          </div>
          {computer && <fieldset className="grid min-w-0 gap-2">
            <legend className="mb-2 text-sm text-on-surface-muted">电脑难度</legend>
            <div className={styles.choices + " grid grid-cols-3"}>
              {(["normal", "hard", "expert"] as const).map((id,index) =>
                <button key={id} type="button" className="min-h-11 rounded-lg text-sm font-bold"
                  aria-pressed={difficulty === id} onClick={() => setDifficulty(id)}>{["普通", "困难", "专家"][index]}</button>)}
            </div>
            <p className="text-xs leading-5 text-on-surface-muted">{difficulty === "normal" ? "适合熟悉出牌和攻击流程，可关闭计时。" : difficulty === "hard" ? "电脑会选择阻挡时机并使用反击牌。" : "电脑会组合反击、保留手牌并优先争取终局。"}</p>
          </fieldset>}
          {!computer && <p className="text-body-sm text-on-surface-muted">一人控制双方 · 可回溯到任意一步</p>}
          <details className={styles.practiceOptions}>
            <summary>
              <strong>更多设置</strong>
              <span>{practiceGoFirst === undefined ? "投骰" : practiceGoFirst ? "一号位先手" : "二号位先手"}
                {computer && (difficulty !== "normal" ? " · 强制计时" : timed ? " · 计时" : " · 不计时")}
                {" · "}{opponentLabel || "当前卡组"}</span>
              <ChevronRight size={16} aria-hidden />
            </summary>
            {computer && <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" className="size-5" checked={timed || difficulty !== "normal"} disabled={difficulty !== "normal"}
                onChange={(event) => setTimed(event.target.checked)} />启用对局计时
              {difficulty !== "normal" && <small>困难和专家需计时</small>}
            </label>}
            <div>
              <p className="mb-2 text-sm text-on-surface-muted">先手方</p>
              <div className={styles.choices + " grid grid-cols-3"} role="group" aria-label="练习先手方">
                <button type="button" onClick={() => setPracticeGoFirst(undefined)} aria-pressed={practiceGoFirst === undefined} className="min-h-11 rounded-lg text-sm font-bold">投骰决定</button>
                <button type="button" onClick={() => setPracticeGoFirst(true)} aria-pressed={practiceGoFirst === true} className="min-h-11 rounded-lg text-sm font-bold">一号位</button>
                <button type="button" onClick={() => setPracticeGoFirst(false)} aria-pressed={practiceGoFirst === false} className="min-h-11 rounded-lg text-sm font-bold">二号位</button>
              </div>
            </div>
            <label className="mt-3 grid gap-2 text-sm text-on-surface-muted">
              {computer ? "电脑卡组" : "二号位卡组"}
              <select
                className="min-h-11 rounded-lg border border-outline bg-surface px-3 text-on-surface"
                value={opponentDeckName}
                onChange={(event) => setOpponentDeckName(event.target.value)}
              >
                <option value="">使用当前卡组</option>
                {plannedOpponent && <option value=":copy:">{plannedOpponent.name}（副本）</option>}
                {Object.entries(savedDecks).filter(([, deck]) => deck.cards.length === 50).map(([name]) =>
                  <option key={name} value={name}>{name}</option>)}
              </select>
            </label>
          </details>
          <div className={styles.action}>
            {chooseAction ?? <button type="button" onClick={handlePractice} disabled={!canEnter || matchState !== "idle"} className={styles.primary + " h-12 w-full"}>
              {computer ? "开始 AI 对战" : <>开始练习</>}
            </button>}
          </div>
          {!computer && <button type="button" className={styles.secondary + " min-h-11 w-full"}
            disabled={modeLocked || connState!=="connected" || maintenance.enabled}
            onClick={() => { if (!HomeRequest.resumePractice()) showMessage("暂时无法恢复练习", "error"); }}>
            从私人存档模拟续局
          </button>}
          <div className={styles.learn}><LearnEntry /></div>
        </div>
      )}

      {playMode === "friend" && (
        <div className="flex flex-col gap-4">
          {roomMode === "none" && !roomCode && (
            <>
              <ModeHeading title="好友房" helpLabel="好友房规则" onClick={() => setFriendRuleOpen(true)} />
              <div className={styles.choices + " grid grid-cols-2"} role="group" aria-label="好友房玩法">
                <button type="button" onClick={() => setFriendHexMode(false)} aria-pressed={!friendHexMode} className="min-h-11 px-3 text-sm font-bold">普通模式</button>
                <button type="button" onClick={() => setFriendHexMode(true)} aria-pressed={friendHexMode} className="min-h-11 px-3 text-sm font-bold">海克斯模式</button>
              </div>
              <label className={styles.roomRules}>
                <input type="checkbox" checked={applyBanList} onChange={(event) => setApplyBanList(event.target.checked)} />
                创建房间时应用禁卡表
              </label>
              {chooseAction ?? <div className="grid grid-cols-2 gap-3">
                <button type="button" onClick={handleCreateRoom} disabled={!canEnter} className={styles.primary}><Plus size={17} aria-hidden="true" />创建房间</button>
                <button type="button" onClick={handleJoinRoom} disabled={!canEnter} className={styles.secondary}><ArrowRight size={17} aria-hidden="true" />加入房间</button>
              </div>}
            </>
          )}

          {!roomCode && roomMode === "create" && roomOperation === "creating" && (
            <div className="flex flex-col items-center gap-3 py-2" role="status">
              <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
              <p className="font-bold text-primary">正在创建房间…</p>
              <button type="button" onClick={handleCancelRoom} className={styles.secondary}>取消</button>
            </div>
          )}

          {roomCode && roomMode === "create" && (
            <div className="flex flex-col items-center gap-3 py-1" role="status">
              <div className={styles.codeRow}>
                <span>房间码</span>
                <strong className="select-all font-mono text-2xl tracking-widest">{roomCode}</strong>
                <CopyCodeButton code={roomCode} label="复制房间码" />
              </div>
              <button type="button" onClick={handleCancelRoom} className={styles.secondary}>取消房间</button>
              <p className="text-sm text-on-surface-muted">等待对手加入…</p>
            </div>
          )}

          {roomMode === "join" && !roomCode && (
            <div className="flex flex-col gap-3">
              <label htmlFor="join-room-code" className="text-sm font-medium text-on-surface">房间码</label>
              <input
                id="join-room-code"
                value={joinInput}
                onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
                placeholder="输入 6 位房间码"
                maxLength={6}
                autoCapitalize="characters"
                className="h-12 w-full rounded-none border-0 border-b border-outline bg-transparent px-0 text-center font-mono text-lg tracking-[0.2em] text-on-surface outline-none transition-[border-color] focus:border-primary focus:ring-0"
                onKeyDown={(e) => e.key === "Enter" && confirmJoinRoom()}
              />
              <div className="grid grid-cols-2 gap-3">
                <button type="button" onClick={handleCancelRoom} className={styles.secondary}>取消</button>
                <button
                  type="button"
                  onClick={confirmJoinRoom}
                  disabled={joinInput.trim().length < 6 || roomOperation === "joining" || connState !== "connected"}
                  className={styles.primary}
                >
                  {roomOperation === "joining" ? "正在加入…" : "加入房间"}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {!chooseAction && entryHint && matchState === "idle" && roomOperation === "idle" && (
        <p className={styles.hint}>{entryHint}</p>
      )}
    </>
  );

  return (
    <div data-paper-ui data-lobby-workspace className="h-full">
      <div className="h-full min-w-0 overflow-y-auto px-4 py-3 [scrollbar-gutter:stable_both-edges] @[640px]:p-6">
        <div className={styles.content}>
          <div className={styles.mobileHeader + " @[768px]:hidden"}>
            <h1>对战大厅</h1>
            <button
              type="button"
              onClick={chooseDeck}
              className="flex min-h-11 w-full items-center gap-3 rounded-[10px] bg-surface-background p-2 text-left"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={thumbSrc(selectedDeck?.leaderSprite || CARD_BACK_SRC)}
                alt=""
                width={34}
                height={47}
                className="h-12 w-[34px] shrink-0 rounded-[4px] object-cover"
                onError={(event) => advanceImageFallback(event.currentTarget, [selectedDeck?.leaderSprite])}
              />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-label-sm text-on-surface-muted">当前卡组</span>
                <strong className="truncate text-title-md text-on-surface">
                  {selectedDeck ? selectedDeck.name : "还没有选择卡组"}
                </strong>
                <span className="truncate text-label-sm text-on-surface-muted">
                  {selectedDeck ? `领航：${selectedDeck.leaderName}` : "先准备一副完整的 50 张卡组"}
                </span>
              </span>
              <span className="shrink-0 text-label-md font-bold text-primary">
                {selectedDeck ? "更换 ›" : "去选择"}
              </span>
            </button>
          </div>

          <div className="hidden @[768px]:block">
            <header className={styles.hero}>
              <VolumeCoverCarousel placement="lobby" paused={modeLocked} />
              <div className={styles.heroIntro}>
                <p className="text-label-sm uppercase tracking-widest text-white/85">Battle · Lobby</p>
                <h1>对战大厅</h1>
              </div>
              <button type="button" onClick={chooseDeck} className={styles.deck}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={thumbSrc(selectedDeck?.leaderSprite || CARD_BACK_SRC)}
                  alt=""
                  width={42}
                  height={59}
                  onError={(event) => advanceImageFallback(event.currentTarget, [selectedDeck?.leaderSprite])}
                />
                <span className={styles.deckInfo}>
                  <small>当前卡组</small>
                  <strong>{selectedDeck ? selectedDeck.name : "还没有选择卡组"}</strong>
                  {selectedDeck ? <span>领航：{selectedDeck.leaderName}</span> : <span>先准备一副完整的 50 张卡组</span>}
                </span>
                <span className={styles.deckAction}>{selectedDeck ? "更换 ›" : "去选择"}</span>
              </button>
            </header>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-sm font-bold text-primary">
            <Link href="/study">公开大厅</Link>
            <Link href="/study?tab=train">决策训练</Link>
            <Link href="/study?tab=author">我的题谱</Link>
            {playMode==="practice" && plan && <span>练习副本 · {plan.deck.leader} · 不计战绩</span>}
          </div>
          {deckIncomplete && (
            <p role="alert" className="rounded-xl border border-error/40 bg-error/5 px-3 py-2.5 text-body-sm text-error">
              卡组需正好 50 张，当前 {mainCount} 张。请补满后再开始对战。
            </p>
          )}

          <div className={styles.playPanel}>
            <div className={styles.modeBar} role="group" aria-label="对战模式">
              {LOBBY_MODES.map(({ id, label, Icon }) => (
                <button key={id} type="button" className={styles.modeOption} data-mode={id}
                  onClick={() => selectMode(id)} disabled={modeLocked && activeMode !== id}
                  aria-label={label} aria-expanded={activeMode === id} aria-controls={"lobby-mode-" + id + "-content"}>
                  <Icon size={19} aria-hidden />
                  <span>{label.replace(/模式$/, "")}</span>
                  {activeMode === id && <Check className={styles.modeStatus} size={14} aria-hidden />}
                </button>
              ))}
            </div>
            {LOBBY_MODES.map(({ id }) => (
              <section key={id} id={`lobby-mode-${id}-content`} className={styles.playBody} aria-label="对战设置" hidden={id !== activeMode}>
                {id === activeMode && <>
                  {id !== "friend" && id !== "practice" &&
                    <ActivityLine mode={id} activity={queueActivity} />}
                  {modeContent}
                </>}
              </section>
            ))}
            <SpectateSettingsPanel locked={modeLocked} />
          </div>
          <aside aria-label="平台声明" className="px-1 pb-3 text-xs leading-5 text-on-surface-muted">
            平台声明：本平台仅供技术学习与交流使用，不提供商品、服务或任何商业交易，亦不参与或支持任何形式的商业行为。
          </aside>
        </div>
      </div>

      <MatchRuleModal
        open={matchRuleOpen}
        onClose={() => setMatchRuleOpen(false)}
        onConfirm={() => { setMatchRuleOpen(false); handleMatch(); }}
        canStart={canQueue}
        queueLabel={`${matchQueueLabel}匹配`}
        poolRule={MATCH_POOL_RULES[matchQueueKind]}
      />

      <PracticeRuleModal
        open={practiceRuleOpen}
        onClose={() => setPracticeRuleOpen(false)}
      />

      <FriendRoomRuleModal
        open={friendRuleOpen}
        onClose={() => setFriendRuleOpen(false)}
        onCreate={() => { setFriendRuleOpen(false); handleCreateRoom(); }}
        canStart={canEnter}
        hexMode={friendHexMode}
        onHexModeChange={setFriendHexMode}
        applyBanList={applyBanList}
        onApplyBanListChange={setApplyBanList}
        roomCodeLabel={roomCode ? `房间号 ${roomCode}` : "房间号 —"}
        modeNote={friendHexMode
          ? "海克斯模式会在对局中进行三轮私密强化选择；房间创建后玩法锁定。"
          : "普通模式不启用海克斯强化。加入房间时沿用房主锁定的玩法。"}
      />

      <Modal
        open={Boolean(pendingFaction)}
        onClose={() => setPendingFaction(null)}
        title="确认更换排位阵营"
        mobileSheet
        maxWidthClass="max-w-md"
      >
        <p className="text-sm leading-6 text-on-surface">确认改为{pendingFaction ? RANK_FACTION_NAMES[pendingFaction] : "新阵营"}吗？此操作会清空本赛季的悬赏金、定级进度和战绩，且无法恢复。</p>
        <div className="mt-5 grid grid-cols-2 gap-3">
          <button type="button" onClick={() => setPendingFaction(null)} className="min-h-11 rounded-xl bg-surface-subtle px-4 text-sm font-bold text-on-surface hover:bg-surface-subtle">取消</button>
          <button type="button" onClick={confirmFactionChange} className="min-h-11 rounded-xl bg-primary px-4 text-label-md font-bold text-on-primary hover:bg-primary-hover">确认更换并清空</button>
        </div>
      </Modal>
    </div>
  );
}
