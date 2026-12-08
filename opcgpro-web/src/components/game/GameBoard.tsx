"use client";

import styles from "@/components/home/Campaign.module.css";
import TournamentClockBanner from "./TournamentClockBanner";
import TournamentGameContacts from "./TournamentGameContacts";
import { RANK_AFFILIATION_NAMES, isHunterAffiliation } from "@/lib/rankAffiliation";
import { SeaNameBadge } from "@/components/ui/HunterIdentity";
import PlayerName from "@/components/ui/PlayerName";
import { snapshotSeasonTitle } from "@/lib/seasonTitles";

import { useState, useEffect, useRef, type MouseEvent as ReactMouseEvent } from "react";
import HandArea from "@/components/game/HandArea";
import CardBack from "@/components/ui/CardBack";
import FieldArea from "@/components/game/FieldArea";
import LeaderCard from "@/components/game/LeaderCard";
import LifeArea from "@/components/game/LifeArea";
import DonArea from "@/components/game/DonArea";
import DonDeckPile from "@/components/game/DonDeckPile";
import DeckPile from "@/components/game/DeckPile";
import TrashPile from "@/components/game/TrashPile";
import StageSlot from "@/components/game/StageSlot";
import GameLog from "@/components/game/GameLog";
import GameActions from "@/components/game/GameActions";
import AnimationLayer from "@/components/game/AnimationLayer";
import BattleRelationLayer from "@/components/game/BattleRelationLayer";
import EffectActivationLayer from "@/components/game/EffectActivationLayer";
import CardZoneTransitionLayer from "@/components/game/CardZoneTransitionLayer";
import RevealOverlay from "@/components/game/RevealOverlay";
import GameChatPanel from "@/components/game/GameChatPanel";
import { useGameStore } from "@/store/gameStore";
import { useSettingsStore } from "@/store/settingsStore";
import { elapsedMillisecondsFromServerSync } from "@/lib/serverCountdown.mjs";
import { useStageScale } from "@/hooks/useStageScale";
import { CardSizeOverride } from "@/hooks/useResponsive";
import { PHASE_LABELS } from "@/game/battle/BattlePhase";
import { LeaderChampionBadge } from "@/components/ui/LeaderChampionBadge";
import type { PlayerRankIdentitySnapshot, RankFaction } from "@/types/net";
import { GameRequest } from "@/net/GameRequest";
import { useLayoutQuarterTurn } from "@/components/ui/ResponsiveScope";
import TurnExtensionIcon from "@/components/game/TurnExtensionIcon";
import HexOwnedSlots from "@/components/game/HexOwnedPanel";
import { LeaderCinematicAnchor } from "@/components/game/GameCinematicLayer";

// 对战页固定设计画布尺寸：内容按此基准布局，整体等比缩放铺满视口
const STAGE_W = 1280;
const STAGE_H = 720;
const DESKTOP_STAGE_SIZES = {
  auto: { width: 1340, height: 768 },
  sm: { width: 1340, height: 768 },
  md: { width: 1540, height: 900 },
  lg: { width: 1740, height: 1130 },
};

function DesktopOpponentHand({ stageHeight, stageScale }: { stageHeight: number; stageScale: number }) {
  const opponent = useGameStore((state) => state.opponent);
  const count = opponent?.handCount ?? 0;
  return (
    <div
      className="pointer-events-none absolute inset-x-0 flex justify-center px-3"
      // 用视口高度抵消固定画布的居中留白，卡背贴齐屏幕上沿。
      style={{ top: `calc(${stageHeight / 2}px - 50cqh / ${stageScale || 1} - .75rem)` }}
    >
      <div data-zone="hand" data-zone-side="opponent" className="flex min-w-0 items-center gap-2">
        {count > 0 && (
          <div data-opponent-hand-cards aria-hidden="true" className="flex h-[2.45rem] min-w-0 gap-1 overflow-hidden">
            {Array.from({ length: count }, (_, index) => (
              <div key={index} className="relative h-full w-14 min-w-0 last:shrink-0">
                <div className="absolute bottom-0 left-0 h-[4.9rem] w-14 rounded-md">
                  <CardBack cardBackId={opponent?.cardBackId} side="opponent" decorative />
                </div>
              </div>
            ))}
          </div>
        )}
        <span data-opponent-hand-count title="对手手牌" className="shrink-0 whitespace-nowrap rounded-md border border-violet-200/25 bg-violet-400/10 px-2 py-1 text-xs font-bold text-violet-100">
          手牌 <span className="text-sm tabular-nums text-white">{count}</span>
        </span>
      </div>
    </div>
  );
}

function PlayerMat({
  side,
  isObserver,
  isPlayback,
  revealHands,
  revealObserverHand = false,
  handSortRequest = 0,
  desktop = false,
}: {
  side: "my" | "opponent";
  isObserver: boolean;
  isPlayback: boolean;
  revealHands: boolean;
  revealObserverHand?: boolean;
  handSortRequest?: number;
  desktop?: boolean;
}) {
  const isOpponent = side === "opponent";
  const leader = (
    <div className="relative">
      <LeaderCard side={side} />
      <LeaderCinematicAnchor side={side === "my" ? "self" : "opponent"} />
    </div>
  );
  const leaderStage = (
    <div className="flex items-end justify-center gap-4 md:gap-5">
      {leader}
      <StageSlot side={side} />
    </div>
  );
  // 回放快照同样携带双方费用区与咚卡组数量；保持可见才能完整复盘出牌和贴咚。
  const donZone = (
    <div className={desktop ? "flex shrink-0 items-center gap-2" : "flex w-full max-w-[32rem] items-center gap-2"}>
      <DonDeckPile side={side} />
      <div className="min-w-0 flex-1">
        <DonArea side={side} />
      </div>
    </div>
  );
  const fieldZone = (
    <div className="min-w-0 flex-1 self-stretch">
      <FieldArea side={side} />
    </div>
  );

  const hideMyHand = isObserver && !revealHands && !revealObserverHand;
  if (desktop) {
    const fieldRow = (
      <div data-desktop-field-row className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4">
        <LifeArea side={side} />
        {fieldZone}
        {isOpponent ? <TrashPile side={side} labelOnLeft /> : <DeckPile side={side} labelOnLeft />}
      </div>
    );
    const resourceRow = (
      <div data-desktop-resource-row className="flex min-w-0 items-center justify-between gap-3">
        {donZone}
        {isOpponent ? (
          <>
            <div className="flex flex-1 items-center justify-end gap-6">
              {leader}
              <StageSlot side={side} />
            </div>
            <DeckPile side={side} labelOnLeft />
          </>
        ) : (
          <>
            <div className="flex flex-1 justify-center">{leaderStage}</div>
            <TrashPile side={side} labelOnLeft />
          </>
        )}
      </div>
    );

    return (
      <section
        data-side={side}
        data-desktop-player-mat
        className={styles.fieldSide + " relative flex min-w-0 flex-col gap-3 p-3 " + (isOpponent ? "shrink-0" : "min-h-0 flex-1")}
      >
        {isOpponent ? <>{resourceRow}{fieldRow}</> : (
          <>
            {fieldRow}
            {resourceRow}
            <div className="relative min-w-0 shrink-0">
              <HandArea side={side} desktop showSort={!isObserver} hidden={hideMyHand} />
            </div>
          </>
        )}
      </section>
    );
  }

  return (
    <section
      data-side={side}
      className={styles.fieldSide + " relative min-h-0 min-w-0 flex-1"}
    >
      <div className={`absolute inset-x-0 ${isOpponent ? "bottom-0 h-px bg-red-300/20" : "top-0 h-px bg-sky-300/20"}`} />

      <div className={`absolute right-3 z-20 flex flex-col gap-2 ${isOpponent ? "top-1/2 -translate-y-1/2" : "top-[45%] -translate-y-1/2"}`}>
        <DeckPile side={side} />
        <TrashPile side={side} />
      </div>

      <div className="grid h-full min-w-0 grid-rows-[1fr_auto_1fr] gap-2 p-3 pr-32 md:pr-36">
        {isOpponent ? (
          <div className="relative min-h-0 min-w-0 pl-24 md:pl-28">
            <HandArea side={side} hidden={!isPlayback && !revealHands} />
          </div>
        ) : (
          <div className="relative flex min-h-0 min-w-0 items-stretch gap-4 pl-24 md:pl-28">
            <div className="absolute left-0 top-0 z-20">
              <LifeArea side={side} />
            </div>
            {fieldZone}
          </div>
        )}

        <div className="grid min-h-0 min-w-0 grid-cols-[minmax(14rem,0.9fr)_minmax(16rem,1.1fr)] items-center gap-4">
          <div className="min-w-0">{donZone}</div>
          <div className="justify-self-center">{leaderStage}</div>
        </div>

        {isOpponent ? (
          <div className="relative flex min-h-0 min-w-0 items-stretch gap-4 pl-24 md:pl-28">
            <div className="absolute left-0 top-0 z-20">
              <LifeArea side={side} />
            </div>
            {fieldZone}
          </div>
        ) : (
          <div className="relative -ml-[233px] min-h-0 min-w-0">
            <HandArea side={side} hidden={hideMyHand} sortRequest={handSortRequest} />
          </div>
        )}
      </div>
    </section>
  );
}

// 回合五阶段（平时显示）
const TURN_FLOW = ["Reset", "Draw", "Don", "Main", "End"];
// 战斗子流程（攻击宣言后显示后端真实的 4 个步骤）
const BATTLE_FLOW = ["Attack", "Block", "Counter", "Damage"];
const BATTLE_PHASES = new Set(BATTLE_FLOW);

function PhaseTrack({
  currentTurn,
  phase,
}: {
  currentTurn: boolean;
  phase: string;
}) {
  const inBattle = BATTLE_PHASES.has(phase);
  const flow = inBattle ? BATTLE_FLOW : TURN_FLOW;
  return (
    <div data-turn={currentTurn ? "my" : "opponent"} className={styles.phaseBar + " flex shrink-0 items-center justify-center gap-2 py-0.5"}>
      <span
        className={[
          "shrink-0 rounded-md px-2.5 py-1 text-[11px] font-black",
          currentTurn
            ? "bg-sky-500/20 text-sky-200 ring-1 ring-sky-400/40"
            : "bg-red-500/20 text-red-200 ring-1 ring-red-400/40",
        ].join(" ")}
      >
        {currentTurn ? "我的回合" : "对手回合"}
        {inBattle ? " · 战斗中" : ""}
      </span>
      <div className="flex items-center gap-1.5">
        {flow.map((p) => {
          const isActive = p === phase;
          return (
            <div
              key={p}
              aria-current={isActive ? "step" : undefined}
              className={[
                "rounded-md px-2.5 py-1 text-[11px] font-black transition-colors",
                isActive
                  ? currentTurn
                    ? "bg-sky-500 text-white shadow shadow-sky-500/40"
                    : "bg-red-500 text-white shadow shadow-red-500/40"
                  : "border border-white/10 bg-slate-800/60 text-slate-400",
              ].join(" ")}
            >
              {PHASE_LABELS[p] ?? p}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function LeftRail() {
  return (
    <aside className="flex h-full min-h-0 w-52 shrink-0 flex-col pb-28">
      <section className={styles.battlePanel + " relative min-h-0 flex-1 overflow-y-auto p-3"}>
        <h2 className="text-xs font-black text-slate-300">对战日志</h2>
        <GameLog />
      </section>
    </aside>
  );
}

const RANK_FACTION_NAMES = RANK_AFFILIATION_NAMES;

function rankTierLabel(rank: PlayerRankIdentitySnapshot): string {
  if (rank.placementGames < rank.placementRequired) {
    return `定级 ${rank.placementGames}/${rank.placementRequired}`;
  }
  return `${rank.tier}${rank.division ? ` ${["", "I", "II", "III"][rank.division]}` : ""}`;
}

function PlayerRankIdentity({ rank }: { rank?: PlayerRankIdentitySnapshot | null }) {
  if (!rank) return null;
  const label = `${RANK_FACTION_NAMES[rank.faction]} · ${rankTierLabel(rank)}`;
  return (
    <p
      className="mt-0.5 truncate text-[10px] font-bold leading-4 text-violet-200"
      title={label}
      aria-label={`排位身份：${label}`}
    >
      {isHunterAffiliation(rank.faction) ? <><SeaNameBadge sea={rank.faction} /> · {rankTierLabel(rank)}</> : label}
    </p>
  );
}

function RightRail({
  myName,
  opponentName,
  mySeasonTitle,
  opponentSeasonTitle,
  myRankIdentity,
  opponentRankIdentity,
  myChampionLeaderNumber,
  opponentChampionLeaderNumber,
  isObserver,
  isPlayback,
}: {
  myName: string;
  opponentName: string;
  mySeasonTitle?: string | null;
  opponentSeasonTitle?: string | null;
  myRankIdentity?: PlayerRankIdentitySnapshot | null;
  opponentRankIdentity?: PlayerRankIdentitySnapshot | null;
  myChampionLeaderNumber?: string | null;
  opponentChampionLeaderNumber?: string | null;
  isObserver: boolean;
  isPlayback: boolean;
}) {
  const matchKind = useGameStore((state) => state.matchKind);
  const hexState = useGameStore((state) => state.hexState);
  // 旧快照可能没有 matchKind；只要仍携带海克斯公开状态，就继续展示双方槽位。
  const showHexSlots = matchKind === "Hex" || hexState?.enabled === true;

  return (
    <aside
      data-game-right-rail
      className="relative z-40 flex h-full min-h-0 w-52 shrink-0 flex-col gap-3 overflow-x-clip [padding-bottom:var(--layout-safe-bottom,0px)] [padding-right:var(--layout-safe-right,0px)] [padding-top:var(--layout-safe-top,0px)]"
    >
      {!isPlayback && matchKind === "Tournament" && <TournamentClockBanner />}
      <section className={styles.battlePanel + " shrink-0 p-3"}>
        <div
          data-player-info-card="opponent"
          className="relative grid min-h-11 grid-cols-[minmax(0,1fr)_auto] items-start gap-1"
        >
          <div className="min-w-0">
            <p className="text-xs font-black text-slate-300">对手</p>
            <p className="mt-1 text-sm font-black text-white"><PlayerName name={opponentName || "对手"} seasonTitle={opponentSeasonTitle} /></p>
            <PlayerRankIdentity rank={opponentRankIdentity} />
          </div>
          {showHexSlots && (
            <HexOwnedSlots side="opponent" label="对方" items={hexState?.opponentOwned ?? []} />
          )}
        </div>
        <LeaderChampionBadge leaderNumber={opponentChampionLeaderNumber} className="mt-1" />
        <OperationClock side="opponent" allowExtension={false} />
        <div className="my-3 h-px bg-white/10" />
        <div
          data-player-info-card="my"
          className="relative grid min-h-11 grid-cols-[minmax(0,1fr)_auto] items-start gap-1"
        >
          <div className="min-w-0">
            <p className="text-xs font-black text-slate-300">我</p>
            <p className="mt-1 text-sm font-black text-sky-100"><PlayerName name={myName || "我"} seasonTitle={mySeasonTitle} /></p>
            <PlayerRankIdentity rank={myRankIdentity} />
          </div>
          {showHexSlots && (
            <HexOwnedSlots side="my" label="我方" items={hexState?.myOwned ?? []} />
          )}
        </div>
        <LeaderChampionBadge leaderNumber={myChampionLeaderNumber} className="mt-1" />
        <OperationClock side="my" allowExtension={!isObserver && !isPlayback} />
      </section>
      <div className="mt-auto flex min-h-0 flex-1 flex-col justify-end">
        {!isObserver && !isPlayback && (
          <section
            data-game-actions-panel
            className={styles.battlePanel + " flex min-h-0 max-h-full flex-col p-3"}
          >
            <h2 className="mb-2 shrink-0 text-xs font-black text-slate-300">操作</h2>
            <GameActions />
          </section>
        )}
      </div>
    </aside>
  );
}

function formatOperationTime(milliseconds: number): string {
  const safe = Math.max(0, milliseconds);
  const minutes = Math.floor(safe / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1000);
  if (safe < 10_000) return `${minutes}:${String(seconds).padStart(2, "0")}.${Math.floor((safe % 1000) / 100)}`;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function monotonicNow(): number {
  return typeof performance === "undefined" ? 0 : performance.now();
}

function OperationClock({
  side,
  allowExtension,
}: {
  side: "my" | "opponent";
  allowExtension: boolean;
}) {
  const rotateQuarterTurn = useLayoutQuarterTurn();
  const enabled = useGameStore((s) => s.operationClockEnabled);
  const totalBase = useGameStore((s) => side === "my" ? s.myOperationTimeMs : s.opponentOperationTimeMs);
  const turnBase = useGameStore((s) => side === "my" ? s.myTurnOperationTimeMs : s.opponentTurnOperationTimeMs);
  const active = useGameStore((s) => s.operationClockActive);
  const syncUtc = useGameStore((s) => s.operationClockSyncUtc);
  const serverNowUtc = useGameStore((s) => s.serverNowUtc);
  const paused = useGameStore((s) => s.operationClockPaused);
  const extensionUsed = useGameStore((s) => side === "my" ? s.myTurnExtensionUsed : s.opponentTurnExtensionUsed);
  const matchKind = useGameStore((s) => s.matchKind);
  const [anchor, setAnchor] = useState(() => ({ syncUtc, serverNowUtc, receivedAt: monotonicNow() }));
  const [now, setNow] = useState(() => monotonicNow());

  useEffect(() => {
    const receivedAt = monotonicNow();
    setAnchor({ syncUtc, serverNowUtc, receivedAt });
    setNow(receivedAt);
  }, [serverNowUtc, syncUtc]);

  useEffect(() => {
    if (!enabled || active !== side || paused) return;
    setNow(monotonicNow());
    const timer = window.setInterval(() => setNow(monotonicNow()), Math.min(totalBase, turnBase) < 12_000 ? 100 : 500);
    return () => window.clearInterval(timer);
  }, [active, enabled, paused, side, syncUtc, totalBase, turnBase]);

  if (!enabled) return null;
  const anchorMatchesSnapshot = anchor.syncUtc === syncUtc && anchor.serverNowUtc === serverNowUtc;
  const elapsed = active === side && !paused && syncUtc
    ? elapsedMillisecondsFromServerSync(
        syncUtc,
        serverNowUtc,
        anchorMatchesSnapshot ? now - anchor.receivedAt : 0,
      )
    : 0;
  const totalRemaining = Math.max(0, totalBase - elapsed);
  const turnRemaining = Math.min(totalRemaining, Math.max(0, turnBase - elapsed));
  const urgent = Math.min(totalRemaining, turnRemaining) <= 60_000;
  return (
    <div className={`mt-1.5 grid grid-cols-[auto_1fr] items-center gap-x-2 rounded border px-2 py-1 font-mono font-black tabular-nums ${
      active === side && !paused
        ? urgent ? "border-red-400/70 bg-red-500/20 text-red-200" : "border-sky-400/60 bg-sky-500/15 text-sky-100"
        : "border-white/10 bg-black/20 text-slate-400"
    }`}>
      <span className="text-[9px] font-bold tracking-wide">{
        matchKind === "Hex" ? "海克斯"
          : matchKind === "NewCardExpansion" ? "新卡扩展"
          : matchKind === "RankedWild" ? "超限排位"
          : matchKind === "Ranked" ? "标准排位"
            : matchKind === "CasualWild" ? "超限休闲"
              : matchKind === "CasualStandard" ? "标准休闲"
                : "休闲"
      }</span>
      <span className="justify-self-end text-sm" aria-label={`本回合剩余 ${formatOperationTime(turnRemaining)}`}>
        回合 {formatOperationTime(turnRemaining)}
      </span>
      <span className="col-span-2 justify-self-end text-[9px] font-bold opacity-75" aria-label={`总操作剩余 ${formatOperationTime(totalRemaining)}`}>
        总计 {formatOperationTime(totalRemaining)}
      </span>
      {allowExtension && !rotateQuarterTurn && side === "my" && active === "my" && !paused && !extensionUsed && (
        <button
          type="button"
          onClick={() => GameRequest.requestTurnExtension()}
          className="col-span-2 mt-1 flex h-11 w-11 min-h-11 min-w-11 items-center justify-center justify-self-end rounded-full border border-amber-300/50 bg-amber-400/15 text-amber-100 transition-colors hover:bg-amber-400/25 focus-visible:outline-2 focus-visible:outline-amber-200"
          aria-label="使用本局唯一一次回合加时，增加两分钟"
          title="回合加时 +2:00"
        >
          <TurnExtensionIcon />
        </button>
      )}
      {extensionUsed && (
        <span className="col-span-2 justify-self-end text-[9px] font-bold text-amber-200/75">加时已用</span>
      )}
    </div>
  );
}

/**
 * GameBoard — 牌桌渲染（对战页与回放页共用）
 *
 * 纯展示层：从 gameStore 读取镜像状态并按固定 1280×720 画布 scale-to-fit 渲染。
 * 不含玩家专属浮层（轮抽/Prompt/菜单等）与结算弹窗——那些由各页面自行叠加。
 * 回放页传 isPlayback 即可复用同一套牌桌。
 */
export default function GameBoard({
  isObserver,
  isPlayback,
  onOpenFeedback,
}: {
  isObserver: boolean;
  isPlayback: boolean;
  onOpenFeedback?: () => void;
}) {
  const currentTurn = useGameStore((s) => s.currentTurn);
  const phase = useGameStore((s) => s.phase);
  const isGameOver = useGameStore((s) => s.isGameOver);
  const spectatorHandVisible = useGameStore((s) => s.spectatorHandVisible);
  const myName = useGameStore((s) => s.myName);
  const opponentName = useGameStore((s) => s.opponentName);
  const mySeasonTitle = useGameStore((s) => snapshotSeasonTitle(s.my));
  const opponentSeasonTitle = useGameStore((s) => snapshotSeasonTitle(s.opponent));
  const myRankIdentity = useGameStore((s) => s.my?.rankIdentity);
  const opponentRankIdentity = useGameStore((s) => s.opponent?.rankIdentity);
  const myChampionLeaderNumber = useGameStore((s) => s.my?.championLeaderNumber);
  const opponentChampionLeaderNumber = useGameStore((s) => s.opponent?.championLeaderNumber);
  const selectedDonIndex = useGameStore((s) => s.selectedDonIndex);
  const setSelectedDon = useGameStore((s) => s.setSelectedDon);
  const cinematicPhase = useGameStore((s) => s.cinematic.phase);
  const [handSortRequest, setHandSortRequest] = useState(0);

  const rotateQuarterTurn = useLayoutQuarterTurn();
  const preferredCardSize = useSettingsStore((state) => state.cardSize);
  // 回放和结算后仍可查看已经公开的双方手牌。
  const desktop = !rotateQuarterTurn && !isPlayback && !isGameOver;
  const { width: stageWidth, height: stageHeight } = desktop
    ? DESKTOP_STAGE_SIZES[preferredCardSize]
    : { width: STAGE_W, height: STAGE_H };
  const viewportRef = useRef<HTMLDivElement>(null);
  const stageScale = useStageScale(stageWidth, stageHeight, viewportRef);
  const stageRef = useRef<HTMLDivElement>(null);

  const handleBoardBlankClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (selectedDonIndex === null || !(event.target instanceof Element)) return;

    // 卡牌、按钮等真实操作目标继续处理自身点击；只有牌桌空白区域取消待依附的咚。
    const interactiveTarget = event.target.closest(
      "button, a, input, textarea, select, [role='button'], [data-game-board-interactive='true']",
    );
    if (interactiveTarget) return;

    setSelectedDon(null);
  };

  return (
    <TournamentGameContacts>
      <div aria-hidden="true" className={styles.boardSurface + " absolute inset-0"} />

      <AnimationLayer />
      <RevealOverlay />

      {/* 固定设计画布 + 整体等比缩放居中（scale-to-fit），保证任何宽高比下比例恒定、不裁切 */}
      <div
        ref={viewportRef}
        className={`absolute inset-0 z-10 flex items-center justify-center ${desktop ? "[container-type:size]" : ""}`}
        onClick={handleBoardBlankClick}
      >
        <CardSizeOverride.Provider value="sm">
          <div
            ref={stageRef}
            className="relative shrink-0"
            style={{
              width: stageWidth,
              height: stageHeight,
              transform: `scale(${stageScale})`,
              transformOrigin: "center",
            }}
          >
            <div
              data-game-cinematic-board
              className={`absolute inset-0 ${cinematicPhase === "impact" ? "game-cinematic-board-impact" : ""}`}
            >
              <BattleRelationLayer />
              <EffectActivationLayer />
              <CardZoneTransitionLayer />
              <div className="absolute inset-3 flex gap-3">
                <LeftRail />

                <main className={`relative z-0 flex min-w-0 flex-1 flex-col gap-2 ${desktop ? "pt-9" : ""}`}>
                  {desktop && <DesktopOpponentHand stageHeight={stageHeight} stageScale={stageScale} />}
                  <PlayerMat
                    side="opponent"
                    desktop={desktop}
                    isObserver={isObserver}
                    isPlayback={isPlayback}
                    revealHands={isGameOver}
                  />

                  <PhaseTrack
                    currentTurn={currentTurn}
                    phase={phase}
                  />

                  <PlayerMat
                    side="my"
                    desktop={desktop}
                    isObserver={isObserver}
                    isPlayback={isPlayback}
                    revealHands={isGameOver}
                    revealObserverHand={isObserver && spectatorHandVisible}
                    handSortRequest={handSortRequest}
                  />
                </main>

                <RightRail
                  myName={myName}
                  opponentName={opponentName}
                  mySeasonTitle={mySeasonTitle}
                  opponentSeasonTitle={opponentSeasonTitle}
                  myRankIdentity={myRankIdentity}
                  opponentRankIdentity={opponentRankIdentity}
                  myChampionLeaderNumber={myChampionLeaderNumber}
                  opponentChampionLeaderNumber={opponentChampionLeaderNumber}
                  isObserver={isObserver}
                  isPlayback={isPlayback}
                />
              </div>
            </div>
          </div>
        </CardSizeOverride.Provider>
      </div>

      {/* 局内聊天（固定屏幕角，不随画布缩放；回放模式内部自隐） */}
      <GameChatPanel
        isPlayback={isPlayback}
        isObserver={isObserver}
        onOpenFeedback={onOpenFeedback}
        onSortHand={desktop ? undefined : () => setHandSortRequest((request) => request + 1)}
      />
    </TournamentGameContacts>
  );
}
