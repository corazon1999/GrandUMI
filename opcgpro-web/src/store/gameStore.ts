/**
 * gameStore.ts — 游戏状态镜像（只读）
 *
 * 架构原则：
 *   store 是服务器权威状态的只读镜像
 *   syncFromServer 是唯一写入入口（immer 逐字段赋值）
 *   客户端不持有任何结算逻辑
 *
 * 历史方法（initFromDecks/executeAction/nextTurn 等）已删除。
 * 所有游戏动作通过 GameRequest 发到服务器，服务器结算后通过 MsgGameState 推回。
 */

import { create } from "zustand";
import { immer } from "zustand/middleware/immer";
import type { BattlePhase, GameMode } from "@/types/game";
import type { LogCardReference } from "@/types/net";
import type { EffectActivationSnapshot, GameCinematicPhraseEvent, GameCinematicTerminalEvent, HexModeSnapshot, MsgGameState, PlayerRankIdentitySnapshot, PlayerSnapshot, RevealSnapshot, StageSnapshot } from "@/types/net";
import {
  advanceGameCinematic,
  createInitialGameCinematicState,
  finishGameCinematicFallback,
  ingestGameCinematic,
  needsGameCinematicFallback,
  shouldIgnoreLiveGameStateSnapshot,
  shouldPreserveTerminalGameState,
} from "../lib/gameCinematic.mjs";

// ── 服务器快照中的字段（部分公开） ────────────────────────────────────────

export interface FieldCardView {
  id: string;
  number: string;
  isTapped: boolean;
  powerCurrent: number;
  cost: number;              // 当前费用（含持续光环，如 OP16-080 对方回合 +1）
  attachedDon: number;
  canDetachAllDon: boolean;
  gainedKeywords: string[];
  effectsNullified: boolean; // 当前角色效果是否处于无效状态
  cannotActivateNextReset: boolean;
  cannotBeRested: boolean;   // 无法被效果转为休息状态
  activatedUsedThisTurn: boolean;  // 本回合【启动主要】【每回合1次】是否已用（已用则隐藏启动按钮）
  oncePerTurnEffectAvailable: boolean; // 至少一项【每回合1次】效果本回合仍可发动
  turnPlayed: number;
  canAttack: boolean;        // 该角色当前是否可发起攻击（后端权威，对手/非我方回合恒 false）
  cannotAttack: boolean;     // 是否存在明确的“无法攻击”状态（不含横置、新登场等普通条件）
  canActivateEffect: boolean; // 当前是否可发动【启动主要】（后端权威）
}

export interface PlayerView {
  name: string;
  rankIdentity?: PlayerRankIdentitySnapshot | null;
  equippedSeasonTitle?: string | null;
  cardBackId?: string;         // 旧回放缺失时由卡背组件回退经典款
  spriteMap: Record<string, string>;
  donFaces?: PlayerSnapshot["donFaces"];
  handCardIds: string[];       // 仅己方有内容；用于本地展示顺序，不改变服务端手牌顺序
  handCardNumbers: string[];   // 仅己方有内容；对手为空数组
  handCardCosts: number[];     // 每张手牌的有效费用（含静态减费）；仅己方有内容
  handCardCounters: number[];  // 每张手牌的有效反击值（含静态光环）；仅己方有内容
  handCardCanPlay: boolean[];  // 每张手牌当前是否可从主要阶段打出（后端权威）
  handCardCanCounter?: boolean[]; // 每张手牌当前是否可发动反击效果
  handCount: number;
  fieldCards: FieldCardView[];
  stageNumber: string | null;
  stageId: string | null;
  stageTapped: boolean;
  stages: StageSnapshot[];
  trashNumbers: string[];
  deckCount: number;
  lifeCount: number;
  lifeNumbers: string[];       // 始终为空（生命牌不公开），由触发流程单独 prompt
  // 生命区每张牌的正反朝向（后端权威，顶→底）：faceUp 时 number 为公开番号，否则 null（背面占位）
  lifeFaceUp?: { faceUp: boolean; number: string | null }[];
  leaderId: string;
  leaderNumber: string;
  championLeaderNumber?: string | null;
  leaderTapped: boolean;
  leaderPower: number;
  leaderAttachedDon: number;
  leaderGainedKeywords: string[]; // 领袖动态获得的关键词（含持续效果）
  leaderCanAttack: boolean;   // 领袖当前是否可发起攻击（后端权威）
  leaderCannotAttack: boolean; // 领袖是否存在明确的“无法攻击”状态
  leaderEnterEffectNullified: boolean; // 【登场时】效果当前被无效
  leaderCanActivateEffect: boolean; // 领袖当前是否可发动【启动主要】（后端权威）
  stageCanActivateEffect: boolean;  // 舞台当前是否可发动【启动主要】（后端权威）
  leaderActivatedUsedThisTurn: boolean;  // 领袖【启动主要】【每回合1次】本回合是否已用
  stageActivatedUsedThisTurn: boolean;   // 舞台【启动主要】【每回合1次】本回合是否已用
  leaderOncePerTurnEffectAvailable: boolean; // 领袖的【每回合1次】效果本回合仍可发动
  stageOncePerTurnEffectAvailable: boolean;  // 舞台的【每回合1次】效果本回合仍可发动
  costActive: number;
  costRest: number;
  costAttached: number;
  costNextResetInactive: number;
  donDeckCount: number;
  hasReDraw: boolean;
  mulliganDone: boolean;
}

function clonePlayerView(player: PlayerSnapshot | PlayerView | null): PlayerView | null {
  if (!player) return null;
  const legacyStages = player.stageId && player.stageNumber
    ? [{
        id: player.stageId,
        number: player.stageNumber,
        tapped: player.stageTapped ?? false,
        canActivateEffect: player.stageCanActivateEffect ?? false,
        activatedUsedThisTurn: player.stageActivatedUsedThisTurn ?? false,
        oncePerTurnEffectAvailable: player.stageOncePerTurnEffectAvailable ?? false,
      }]
    : [];
  return {
    ...player,
    spriteMap: { ...(player.spriteMap ?? {}) },
    // IndexedDB 中的旧回放可能缺少后来新增的手牌费用、反击值与可出牌标记等字段。
    // 在同步入口统一补齐，避免旧快照中断回放或让手牌区域无法渲染。
    handCardIds: [...(player.handCardIds ?? [])],
    handCardNumbers: [...(player.handCardNumbers ?? [])],
    handCardCosts: [...(player.handCardCosts ?? [])],
    handCardCounters: [...(player.handCardCounters ?? [])],
    handCardCanPlay: [...(player.handCardCanPlay ?? [])],
    handCardCanCounter: [...(player.handCardCanCounter ?? [])],
    fieldCards: (player.fieldCards ?? []).map((card) => ({
      ...card,
      gainedKeywords: [...(card.gainedKeywords ?? [])],
      canDetachAllDon: card.canDetachAllDon ?? false,
      effectsNullified: card.effectsNullified ?? false,
      canActivateEffect: card.canActivateEffect ?? false,
      oncePerTurnEffectAvailable: card.oncePerTurnEffectAvailable ?? false,
    })),
    stages: (player.stages?.length ? player.stages : legacyStages).map((stage) => ({ ...stage })),
    leaderGainedKeywords: [...(player.leaderGainedKeywords ?? [])],
    leaderCanActivateEffect: player.leaderCanActivateEffect ?? false,
    stageCanActivateEffect: player.stageCanActivateEffect ?? false,
    leaderOncePerTurnEffectAvailable: player.leaderOncePerTurnEffectAvailable ?? false,
    stageOncePerTurnEffectAvailable: player.stageOncePerTurnEffectAvailable ?? false,
    costNextResetInactive: player.costNextResetInactive ?? 0,
    trashNumbers: [...(player.trashNumbers ?? [])],
    lifeNumbers: [...(player.lifeNumbers ?? [])],
    lifeFaceUp: player.lifeFaceUp?.map((life) => ({ ...life })),
  };
}

function cloneHexModeSnapshot(hexState: HexModeSnapshot | null): HexModeSnapshot | null {
  if (!hexState) return null;
  return {
    ...hexState,
    tierSequence: [...(hexState.tierSequence ?? [])],
    draftOwnTurns: [...(hexState.draftOwnTurns ?? [1, 3, 6])],
    myOwned: hexState.myOwned.map((hex) => ({ ...hex })),
    opponentOwned: hexState.opponentOwned.map((hex) => ({ ...hex })),
    activeDraft: hexState.activeDraft
      ? {
          ...hexState.activeDraft,
          candidates: hexState.activeDraft.candidates?.map((hex) => ({ ...hex })) ?? null,
          refreshAvailableByCandidate: hexState.activeDraft.refreshAvailableByCandidate
            ? [...hexState.activeDraft.refreshAvailableByCandidate]
            : undefined,
          refreshedCandidateIndices: hexState.activeDraft.refreshedCandidateIndices
            ? [...hexState.activeDraft.refreshedCandidateIndices]
            : undefined,
        }
      : null,
  };
}

export interface PromptView {
  promptId: string;
  operationId?: string;
  kind: string;
  text: string;
  validChoices: string[];
  minChoose: number;
  maxChoose: number;
  allowZero?: boolean;
  ordered?: boolean;
  extra: Record<string, unknown>;
}

export interface BattleView {
  attackerPlayer: number;
  attackerCardId: string;
  targetIsLeader: boolean;
  targetCardId: string | null;
  blockerCardId: string | null;
  attackerBonus: number;
  defenderBonus: number;
}

export interface QueuedEffectActivation extends EffectActivationSnapshot {
  id: string;
}

export interface GameCinematicPresentationState {
  matchId: string | null;
  seenOpeningEventIds: string[];
  openingBubbles: Array<GameCinematicPhraseEvent & { expiresAt: number }>;
  terminalEventId: string | null;
  terminal: GameCinematicTerminalEvent | null;
  phase: "idle" | "impact" | "victory" | "complete";
  phaseStartedAt: number;
  settlementReady: boolean;
}

interface GameStore {
  // 元信息
  mode: GameMode;
  practice: MsgGameState["practice"];
  isStart: boolean;
  tick: number;
  serverNowUtc: string | null;
  // 最近一份已接纳权威快照所属的连接世代。
  snapshotConnectionEpoch: number;
  currentTurn: boolean;
  canUndoAttachDon: boolean;
  undoAttachDonOperationId: string | null;
  undoAttachDonCount: number;
  undoAttachDonDepth: number;
  turnCount: number;
  firstPlayer: number;
  firstPlayerChosen: boolean;
  openingStage: NonNullable<MsgGameState["openingStage"]>;
  isFirstPlayer: boolean;
  canChooseFirstPlayer: boolean;
  diceWinnerIsMe: boolean;
  startingPlayerChoiceDeadlineUtc: string | null;
  startingDiceRolls: Array<{ my: number; opponent: number; tie: boolean }>;
  mulliganBothDone: boolean;
  mulliganDeadlineUtc: string | null;
  openingPreparationDeadlineUtc: string | null;
  roomId: string | null;
  contentRelease: string;
  artManifest: string;
  operationClockEnabled: boolean;
  myOperationTimeMs: number;
  opponentOperationTimeMs: number;
  myTurnOperationTimeMs: number;
  opponentTurnOperationTimeMs: number;
  myTurnExtensionUsed: boolean;
  opponentTurnExtensionUsed: boolean;
  inactivityActive: "my" | "opponent" | null;
  inactivityWarningActive: boolean;
  inactivityLossRemainingMs: number;
  inactivitySyncUtc: string | null;
  operationClockActive: "my" | "opponent" | null;
  operationClockSyncUtc: string | null;
  operationClockPaused: boolean;
  networkProtectionActive: boolean;
  matchKind: MsgGameState["matchKind"];
  hexState: HexModeSnapshot | null;
  phase: BattlePhase;
  viewerKind: "player" | "spectator";
  spectatorHandVisible: boolean;
  observerHandRequestStatus: "idle" | "pending" | "cooldown";
  observerHandRequestRetryAt: number;
  spectatorDetails: Array<{ account: string; name: string; viewingYou: boolean; handVisible: boolean; canKick?: boolean }>;
  spectatorHandRequests: Array<{ requestId: string; spectatorAccount: string; spectatorName: string }>;

  // 双方
  my: PlayerView | null;
  opponent: PlayerView | null;
  // 最近一份服务端权威副本，供乐观更新被拒绝时回滚。
  authoritativeMy: PlayerView | null;
  authoritativeBattle: BattleView | null;

  // 当前 prompt / 战斗
  pendingPrompt: PromptView | null;
  // 普通手牌满场出牌时的本地腾位选择；确认后与 PlayCard 合并为一次请求
  localOverflowHandIndex: number | null;
  battle: BattleView | null;

  // 动作驱动动画
  lastAction: string;
  lastActionPayloadObj: Record<string, unknown> | null;
  effectActivationQueue: QueuedEffectActivation[];
  lastEffectActivationTick: number;

  // 操作日志（按 tick 去重累积）
  logLines: { id: string; text: string; tick: number; turn: number; cards?: LogCardReference[] }[];
  lastLogTick: number;

  // 检索/公开牌瞬时展示（nonce 递增以便重复触发；由 RevealOverlay 计时清除）
  reveal: (RevealSnapshot & { nonce: number }) | null;

  // #241 选择/确认成功的瞬时提示（nonce 递增触发；由 PromptSuccessFlash 计时清除）
  promptFlash: number;

  // UI 暂态
  isPending: boolean;
  pendingRequestId: string | null;
  isGameOver: boolean;
  isDraw: boolean;
  winnerIsMe: boolean;
  gameOverReason: string;
  drawRequestPendingFromMe: boolean;
  drawRequestPendingFromOpponent: boolean;
  drawRequestDescription: string | null;
  drawRequestRejectionCount: number;
  drawRequestRejectionLimit: number;
  cinematic: GameCinematicPresentationState;

  // 选中（纯本地）
  selectedHandIndex: number | null;
  selectedFieldId: string | null;
  selectedDonIndex: number | null;

  // 名字
  myName: string;
  opponentName: string;
  spectatorNames: string[];

  // ── 唯一写入路径 ─────────────────────────────────────────────────────
  syncFromServer: (msg: MsgGameState, connectionEpoch?: number) => void;
  clearReveal: () => void;
  shiftEffectActivation: () => void;
  flashPromptSuccess: () => void;
  openLocalOverflow: (handIndex: number) => void;
  clearLocalOverflow: () => void;
  optimisticTrashFieldCard: (cardId: string) => void;
  optimisticPlayCard: (handIndex: number) => void;
  optimisticAttachDon: (targetId: string, count: number) => void;
  optimisticAttack: (attackerId: string) => void;
  rollbackOptimistic: () => void;

  // 纯本地 UI 状态
  setPending: (v: boolean, requestId?: string) => void;
  setSelectedHand: (idx: number | null) => void;
  setSelectedField: (id: string | null) => void;
  setSelectedDon: (idx: number | null) => void;
  setSpectatorNames: (names: string[]) => void;
  setSpectatorDetails: (details: GameStore["spectatorDetails"]) => void;
  addSpectatorHandRequest: (request: GameStore["spectatorHandRequests"][number]) => void;
  removeSpectatorHandRequest: (requestId: string) => void;
  setObserverHandRequestStatus: (status: GameStore["observerHandRequestStatus"], retryAt?: number) => void;
  setMode: (m: GameMode) => void;
  advanceCinematic: (now: number, reducedMotion: boolean) => void;
  finishFromDuelOver: (isWin: boolean, description: string) => void;
  resetGame: () => void;
}

export const useGameStore = create<GameStore>()(
  immer((set) => ({
    mode: "Player",
    practice: undefined,
    isStart: false,
    tick: 0,
    serverNowUtc: null,
    snapshotConnectionEpoch: 0,
    currentTurn: false,
    canUndoAttachDon: false,
    undoAttachDonOperationId: null,
    undoAttachDonCount: 0,
    undoAttachDonDepth: 0,
    turnCount: 0,
    firstPlayer: -1,
    firstPlayerChosen: false,
    openingStage: "NotStarted",
    isFirstPlayer: false,
    canChooseFirstPlayer: false,
    diceWinnerIsMe: false,
    startingPlayerChoiceDeadlineUtc: null,
    startingDiceRolls: [],
    mulliganBothDone: false,
    mulliganDeadlineUtc: null,
    openingPreparationDeadlineUtc: null,
    roomId: null,
    contentRelease: "",
    artManifest: "builtin",
    operationClockEnabled: false,
    myOperationTimeMs: 1_200_000,
    opponentOperationTimeMs: 1_200_000,
    myTurnOperationTimeMs: 360_000,
    opponentTurnOperationTimeMs: 360_000,
    myTurnExtensionUsed: false,
    opponentTurnExtensionUsed: false,
    inactivityActive: null,
    inactivityWarningActive: false,
    inactivityLossRemainingMs: 240_000,
    inactivitySyncUtc: null,
    operationClockActive: null,
    operationClockSyncUtc: null,
    operationClockPaused: false,
    networkProtectionActive: false,
    matchKind: "UnknownHuman",
    hexState: null,
    phase: "Main",
    viewerKind: "player",
    spectatorHandVisible: false,
    observerHandRequestStatus: "idle",
    observerHandRequestRetryAt: 0,
    my: null,
    opponent: null,
    authoritativeMy: null,
    authoritativeBattle: null,
    pendingPrompt: null,
    localOverflowHandIndex: null,
    battle: null,
    lastAction: "",
    lastActionPayloadObj: null,
    effectActivationQueue: [],
    lastEffectActivationTick: -1,
    logLines: [],
    lastLogTick: -1,
    reveal: null,
    promptFlash: 0,
    isPending: false,
    pendingRequestId: null,
    isGameOver: false,
    isDraw: false,
    winnerIsMe: false,
    gameOverReason: "",
    drawRequestPendingFromMe: false,
    drawRequestPendingFromOpponent: false,
    drawRequestDescription: null,
    drawRequestRejectionCount: 0,
    drawRequestRejectionLimit: 3,
    cinematic: createInitialGameCinematicState() as GameCinematicPresentationState,
    selectedHandIndex: null,
    selectedFieldId: null,
    selectedDonIndex: null,
    myName: "",
    opponentName: "",
    spectatorNames: [],
    spectatorDetails: [],
    spectatorHandRequests: [],

    syncFromServer: (msg, connectionEpoch = 0) =>
      set((s) => {
        const selectedFieldBefore = s.selectedFieldId;
        // 贴咚与撤回的权威回包保留仍在场的己方目标，便于紧接着攻击；
        // 新回合、换房间、战斗或效果提示仍清空选择，避免沿用过期目标。
        const preserveDonSelection =
          (msg.lastAction === "AttachDon" || msg.lastAction === "UndoAttachDon") &&
          s.currentTurn && msg.currentTurn && s.phase === "Main" && msg.phase === "Main" &&
          s.turnCount === msg.turnCount && s.roomId !== null && s.roomId === msg.roomId &&
          !msg.isGameOver && !msg.pendingPrompt && !msg.battle && selectedFieldBefore !== null &&
          (msg.my?.leaderId === selectedFieldBefore ||
            msg.my?.fieldCards.some((card) => card.id === selectedFieldBefore) === true);
        const previousTick = s.tick;
        const incomingTick = msg.tick ?? previousTick + 1;
        if (msg.practice && s.practice && s.roomId === msg.roomId) {
          if (msg.practice.revision <= s.practice.revision) return;
          // 练习允许从终局回到任一分支，切换后不能保留旧路线的结算和公开信息。
          if (!msg.requestId && msg.practice.tree?.current !== s.practice.tree?.current) {
            s.cinematic = createInitialGameCinematicState() as GameCinematicPresentationState;
            s.effectActivationQueue = [];
            s.logLines = [];
            s.reveal = null;
          }
        }
        // 回放主动倒退后要重建本地演出游标，才能在再次越过触发帧时重播；
        // 在线模式绝不能走这条路径，否则迟到快照会造成重复演出。
        if (s.mode === "Playback" && incomingTick < previousTick) {
          s.cinematic = createInitialGameCinematicState() as GameCinematicPresentationState;
        }
        const previousMatchId = s.cinematic.matchId;
        const incomingMatchId = msg.cinematic?.matchId ?? null;
        if (shouldIgnoreLiveGameStateSnapshot({
          mode: s.mode,
          previousTick,
          incomingTick,
          previousMatchId,
          incomingMatchId,
        })) return;
        const preserveTerminal = shouldPreserveTerminalGameState({
          mode: s.mode,
          previousIsGameOver: s.isGameOver,
          incomingIsGameOver: msg.isGameOver ?? false,
          previousTick,
          incomingTick,
          previousMatchId,
          incomingMatchId,
        });
        const previousTerminal = preserveTerminal
          ? {
              isDraw: s.isDraw,
              winnerIsMe: s.winnerIsMe,
              gameOverReason: s.gameOverReason,
            }
          : null;
        const firstPlayer = msg.firstPlayer ?? -1;
        const my = clonePlayerView(msg.my ?? null);
        const opponent = clonePlayerView(msg.opponent ?? null);
        s.tick = incomingTick;
        s.practice = msg.practice;
        s.serverNowUtc = msg.serverNowUtc ?? null;
        s.snapshotConnectionEpoch = connectionEpoch;
        s.phase = (msg.phase as BattlePhase) ?? "Main";
        s.currentTurn = msg.currentTurn;
        s.canUndoAttachDon = msg.canUndoAttachDon ?? false;
        s.undoAttachDonOperationId = msg.undoAttachDonOperationId ?? null;
        s.undoAttachDonCount = msg.undoAttachDonCount ?? 0;
        s.undoAttachDonDepth = msg.undoAttachDonDepth ?? 0;
        s.turnCount = msg.turnCount;
        s.firstPlayer = firstPlayer;
        // firstPlayerChosen 是骰点流程上线后新增的字段。旧回放虽没有该字段，
        // 但 firstPlayer 已是 0/1；据此兼容推断，避免 HandArea 把整局手牌隐藏。
        s.firstPlayerChosen = msg.firstPlayerChosen ?? (firstPlayer === 0 || firstPlayer === 1);
        s.openingStage = msg.openingStage ?? (s.firstPlayerChosen ? "Mulligan" : "NotStarted");
        s.isFirstPlayer = msg.isFirstPlayer ?? false;
        s.canChooseFirstPlayer = msg.canChooseFirstPlayer ?? false;
        s.diceWinnerIsMe = msg.diceWinnerIsMe ?? false;
        s.startingPlayerChoiceDeadlineUtc = msg.startingPlayerChoiceDeadlineUtc ?? null;
        s.startingDiceRolls = msg.startingDiceRolls ?? [];
        s.mulliganBothDone = msg.mulliganBothDone ?? false;
        s.mulliganDeadlineUtc = msg.mulliganDeadlineUtc ?? null;
        s.openingPreparationDeadlineUtc = msg.openingPreparationDeadlineUtc ?? null;
        s.roomId = msg.roomId ?? s.roomId;
        s.contentRelease = msg.contentRelease ?? msg.rulesetId ?? "";
        s.artManifest = msg.artManifest ?? "builtin";
        s.operationClockEnabled = msg.operationClockEnabled ?? false;
        s.myOperationTimeMs = msg.myOperationTimeMs ?? 1_200_000;
        s.opponentOperationTimeMs = msg.opponentOperationTimeMs ?? 1_200_000;
        s.myTurnOperationTimeMs = msg.myTurnOperationTimeMs ?? Math.min(360_000, s.myOperationTimeMs);
        s.opponentTurnOperationTimeMs = msg.opponentTurnOperationTimeMs ?? Math.min(360_000, s.opponentOperationTimeMs);
        s.myTurnExtensionUsed = msg.myTurnExtensionUsed ?? false;
        s.opponentTurnExtensionUsed = msg.opponentTurnExtensionUsed ?? false;
        s.inactivityActive = msg.inactivityActive ?? null;
        s.inactivityWarningActive = msg.inactivityWarningActive ?? false;
        s.inactivityLossRemainingMs = msg.inactivityLossRemainingMs ?? 240_000;
        s.inactivitySyncUtc = msg.inactivitySyncUtc ?? null;
        s.operationClockActive = msg.operationClockActive ?? null;
        s.operationClockSyncUtc = msg.operationClockSyncUtc ?? null;
        s.operationClockPaused = msg.operationClockPaused ?? false;
        s.networkProtectionActive = msg.networkProtectionActive === true && !msg.isGameOver;
        s.matchKind = msg.matchKind ?? "UnknownHuman";
        s.hexState = cloneHexModeSnapshot(msg.hexState ?? null);
        s.isGameOver = preserveTerminal || (msg.isGameOver ?? false);
        s.isDraw = previousTerminal?.isDraw ?? msg.isDraw ?? false;
        s.winnerIsMe = previousTerminal?.winnerIsMe ?? msg.winnerIsMe ?? false;
        s.gameOverReason = previousTerminal?.gameOverReason ?? msg.gameOverReason ?? "";
        s.drawRequestPendingFromMe = msg.drawRequestPendingFromMe ?? false;
        s.drawRequestPendingFromOpponent = msg.drawRequestPendingFromOpponent ?? false;
        s.drawRequestDescription = msg.drawRequestDescription ?? null;
        s.drawRequestRejectionCount = msg.drawRequestRejectionCount ?? 0;
        s.drawRequestRejectionLimit = msg.drawRequestRejectionLimit ?? 3;
        if (msg.cinematic) {
          s.cinematic = ingestGameCinematic(
            s.cinematic,
            msg.cinematic,
            Date.now(),
          ) as GameCinematicPresentationState;
        }
        if (needsGameCinematicFallback(s.cinematic, s.isGameOver)) {
          s.cinematic = finishGameCinematicFallback(
            s.cinematic,
            Date.now(),
          ) as GameCinematicPresentationState;
        }
        s.viewerKind = (msg.viewerKind as "player" | "spectator") ?? "player";
        s.spectatorHandVisible = msg.spectatorHandVisible ?? false;
        if (s.spectatorHandVisible) {
          s.observerHandRequestStatus = "idle";
          s.observerHandRequestRetryAt = 0;
        }
        s.my = my;
        s.opponent = opponent;
        s.authoritativeMy = clonePlayerView(my);
        s.pendingPrompt = s.isGameOver ? null : (msg.pendingPrompt ?? null);
        s.localOverflowHandIndex = null;
        s.battle = msg.battle ?? null;
        s.authoritativeBattle = msg.battle ? { ...msg.battle } : null;
        s.lastAction = msg.lastAction ?? "";
        s.lastActionPayloadObj = msg.actionPayload
          ? (() => {
              try { return JSON.parse(msg.actionPayload as string) as Record<string, unknown>; }
              catch { return null; }
            })()
          : null;
        // 回放倒退或同 Tick 重放时先丢弃旧的本地播放队列，确保重新向前播放仍能看到特效。
        if (incomingTick <= previousTick) {
          s.effectActivationQueue = [];
          s.lastEffectActivationTick = incomingTick - 1;
        }
        if (incomingTick > s.lastEffectActivationTick) {
          (msg.effectActivations ?? []).forEach((activation, index) => {
            s.effectActivationQueue.push({
              ...activation,
              id: `${incomingTick}:${index}:${activation.sourceId}`,
            });
          });
          // 防止极端连锁或后台标签页积累无限队列；保留最近 40 次表现。
          if (s.effectActivationQueue.length > 40) {
            s.effectActivationQueue.splice(0, s.effectActivationQueue.length - 40);
          }
          s.lastEffectActivationTick = incomingTick;
        }
        // 操作日志：同一快照可携带多条效果选择记录；仍按 tick 去重，避免重连重复追加。
        {
          if (s.mode === "Playback" && s.tick < s.lastLogTick) {
            s.logLines = s.logLines.filter((line) => line.tick < s.tick);
            s.lastLogTick = s.tick - 1;
          }
          const lines = msg.logLines?.length
            ? msg.logLines
            : (msg.logLine ? [msg.logLine] : []);
          if (s.tick > s.lastLogTick) {
            // 本地导入的录像也只采纳这一帧中能在公开场区核对的引用。
            const visible = (ref: LogCardReference) => {
              if (!ref?.id || !ref.number || !Number.isInteger(ref.slot) || ref.slot < 0) return false;
              const matches = (item: { id: string; number: string }) => item.id === ref.id && item.number === ref.number;
              return [my, opponent].some((player) => player && (
                (player.leaderId === ref.id && player.leaderNumber === ref.number)
                || player.fieldCards.some(matches) || player.stages.some(matches)
              ));
            };
            lines.forEach((text, index) => {
              const cards = msg.logCardRefs?.[index];
              if (text) s.logLines.push({
                id: `${s.tick}:${index}`, text, tick: s.tick, turn: s.turnCount,
                cards: Array.isArray(cards) ? cards.filter(visible) : undefined,
              });
            });
            if (s.logLines.length > 200) {
              s.logLines.splice(0, s.logLines.length - 200);
            }
          }
          if (s.tick > s.lastLogTick) s.lastLogTick = s.tick;
        }
        // 检索公开：仅在快照携带 reveal 时写入（递增 nonce 触发展示）；
        // 不携带时保持原值不动，交由 RevealOverlay 的计时器清除，避免被紧随的普通快照瞬间抹掉
        if (msg.reveal) {
          s.reveal = { ...msg.reveal, nonce: (s.reveal?.nonce ?? 0) + 1 };
        }
        if (!s.pendingRequestId || msg.requestId === s.pendingRequestId ||
            msg.isGameOver || msg.lastAction === "Resync" ||
            (previousMatchId && incomingMatchId && previousMatchId !== incomingMatchId)) {
          s.isPending = false;
          s.pendingRequestId = null;
        }
        s.myName = my?.name ?? "";
        s.opponentName = opponent?.name ?? "";
        // 除贴咚后的合法场上目标外，收到新快照后清掉选中。
        s.selectedHandIndex = null;
        s.selectedFieldId = preserveDonSelection ? selectedFieldBefore : null;
        s.selectedDonIndex = null;
      }),

    clearReveal: () => set((s) => { s.reveal = null; }),
    shiftEffectActivation: () => set((s) => { s.effectActivationQueue.shift(); }),
    flashPromptSuccess: () => set((s) => { s.promptFlash = s.promptFlash + 1; }),
    openLocalOverflow: (handIndex) => set((s) => { s.localOverflowHandIndex = handIndex; }),
    clearLocalOverflow: () => set((s) => { s.localOverflowHandIndex = null; }),
    // 只做即时视觉反馈；下一份服务端快照会覆盖为权威状态。
    optimisticTrashFieldCard: (cardId) => set((s) => {
      if (!s.my) return;
      const index = s.my.fieldCards.findIndex((c) => c.id === cardId);
      if (index < 0) return;
      const [card] = s.my.fieldCards.splice(index, 1);
      s.my.trashNumbers.push(card.number);
    }),
    optimisticPlayCard: (handIndex) => set((s) => {
      if (!s.my || handIndex < 0 || handIndex >= s.my.handCardNumbers.length) return;
      s.my.handCardNumbers.splice(handIndex, 1);
      s.my.handCardIds.splice(handIndex, 1);
      s.my.handCardCosts.splice(handIndex, 1);
      s.my.handCardCounters.splice(handIndex, 1);
      s.my.handCardCanPlay.splice(handIndex, 1);
      s.my.handCardCanCounter?.splice(handIndex, 1);
      s.my.handCount = Math.max(0, s.my.handCount - 1);
    }),
    optimisticAttachDon: (targetId, count) => set((s) => {
      if (!s.my) return;
      const actual = Math.max(0, Math.min(count, s.my.costActive));
      if (actual === 0) return;
      // 咚!!只在持有者回合提供力量；暂存贴咚尚未送达服务端时，也要立即反映基础力量变化。
      const powerBonus = s.currentTurn ? actual * 1_000 : 0;
      s.my.costActive -= actual;
      s.my.costAttached += actual;
      if (targetId === "leader" || targetId === s.my.leaderId) {
        s.my.leaderAttachedDon += actual;
        s.my.leaderPower += powerBonus;
      } else {
        const target = s.my.fieldCards.find((c) => c.id === targetId);
        if (target) {
          target.attachedDon += actual;
          target.powerCurrent += powerBonus;
        }
      }
    }),
    optimisticAttack: (attackerId) => set((s) => {
      if (!s.my) return;
      if (attackerId === s.my.leaderId) s.my.leaderTapped = true;
      else {
        const attacker = s.my.fieldCards.find((c) => c.id === attackerId);
        if (attacker) attacker.isTapped = true;
      }
    }),
    rollbackOptimistic: () => set((s) => {
      s.my = clonePlayerView(s.authoritativeMy);
      s.battle = s.authoritativeBattle ? { ...s.authoritativeBattle } : null;
    }),

    setPending: (v, requestId) => set((s) => {
      s.isPending = v;
      s.pendingRequestId = v ? requestId ?? null : null;
    }),
    setSelectedHand: (idx) => set((s) => {
      s.selectedHandIndex = idx;
      s.selectedFieldId = null;
      s.selectedDonIndex = null;
    }),
    setSelectedField: (id) => set((s) => {
      s.selectedFieldId = id;
      s.selectedHandIndex = null;
      s.selectedDonIndex = null;
    }),
    setSelectedDon: (idx) => set((s) => {
      s.selectedDonIndex = idx;
      s.selectedHandIndex = null;
      s.selectedFieldId = null;
    }),
    setSpectatorNames: (names) => set((s) => { s.spectatorNames = names; }),
    setSpectatorDetails: (details) => set((s) => { s.spectatorDetails = details; }),
    addSpectatorHandRequest: (request) => set((s) => {
      if (!s.spectatorHandRequests.some((item) => item.requestId === request.requestId)) {
        s.spectatorHandRequests.push(request);
      }
    }),
    removeSpectatorHandRequest: (requestId) => set((s) => {
      s.spectatorHandRequests = s.spectatorHandRequests.filter((item) => item.requestId !== requestId);
    }),
    setObserverHandRequestStatus: (status, retryAt = 0) => set((s) => {
      s.observerHandRequestStatus = status;
      s.observerHandRequestRetryAt = retryAt;
    }),
    setMode: (m) => set((s) => { s.mode = m; }),
    advanceCinematic: (now, reducedMotion) => set((s) => {
      s.cinematic = advanceGameCinematic(
        s.cinematic,
        now,
        reducedMotion,
      ) as GameCinematicPresentationState;
    }),
    finishFromDuelOver: (isWin, description) => set((s) => {
      s.isPending = false;
      s.pendingRequestId = null;
      s.pendingPrompt = null;
      s.localOverflowHandIndex = null;
      s.selectedHandIndex = null;
      s.selectedFieldId = null;
      s.selectedDonIndex = null;
      s.isGameOver = true;
      s.isDraw = false;
      s.winnerIsMe = isWin;
      s.gameOverReason = description;
      s.cinematic = finishGameCinematicFallback(
        s.cinematic,
        Date.now(),
      ) as GameCinematicPresentationState;
    }),
    resetGame: () => set((s) => {
      s.isStart = false;
      s.tick = 0;
      s.practice = undefined;
      s.serverNowUtc = null;
      s.snapshotConnectionEpoch = 0;
      s.currentTurn = false;
      s.canUndoAttachDon = false;
      s.undoAttachDonOperationId = null;
      s.undoAttachDonCount = 0;
      s.undoAttachDonDepth = 0;
      s.turnCount = 0;
      s.firstPlayer = -1;
      s.firstPlayerChosen = false;
      s.openingStage = "NotStarted";
      s.isFirstPlayer = false;
      s.canChooseFirstPlayer = false;
      s.diceWinnerIsMe = false;
      s.startingPlayerChoiceDeadlineUtc = null;
      s.startingDiceRolls = [];
      s.mulliganBothDone = false;
      s.mulliganDeadlineUtc = null;
      s.openingPreparationDeadlineUtc = null;
      s.roomId = null;
      s.contentRelease = "";
      s.artManifest = "builtin";
      s.operationClockEnabled = false;
      s.myOperationTimeMs = 1_200_000;
      s.opponentOperationTimeMs = 1_200_000;
      s.myTurnOperationTimeMs = 360_000;
      s.opponentTurnOperationTimeMs = 360_000;
      s.myTurnExtensionUsed = false;
      s.opponentTurnExtensionUsed = false;
      s.inactivityActive = null;
      s.inactivityWarningActive = false;
      s.inactivityLossRemainingMs = 240_000;
      s.inactivitySyncUtc = null;
      s.operationClockActive = null;
      s.operationClockSyncUtc = null;
      s.operationClockPaused = false;
      s.networkProtectionActive = false;
      s.matchKind = "UnknownHuman";
      s.hexState = null;
      s.phase = "Main";
      s.my = null;
      s.opponent = null;
      s.authoritativeMy = null;
      s.authoritativeBattle = null;
      s.pendingPrompt = null;
      s.localOverflowHandIndex = null;
      s.battle = null;
      s.lastAction = "";
      s.lastActionPayloadObj = null;
      s.effectActivationQueue = [];
      s.lastEffectActivationTick = -1;
      s.logLines = [];
      s.lastLogTick = -1;
      s.reveal = null;
      s.isPending = false;
      s.pendingRequestId = null;
      s.isGameOver = false;
      s.isDraw = false;
      s.winnerIsMe = false;
      s.gameOverReason = "";
      s.drawRequestPendingFromMe = false;
      s.drawRequestPendingFromOpponent = false;
      s.drawRequestDescription = null;
      s.drawRequestRejectionCount = 0;
      s.drawRequestRejectionLimit = 3;
      s.cinematic = createInitialGameCinematicState() as GameCinematicPresentationState;
      s.selectedHandIndex = null;
      s.selectedFieldId = null;
      s.selectedDonIndex = null;
      s.myName = "";
      s.opponentName = "";
      s.spectatorNames = [];
      s.spectatorDetails = [];
      s.spectatorHandRequests = [];
      s.spectatorHandVisible = false;
      s.observerHandRequestStatus = "idle";
      s.observerHandRequestRetryAt = 0;
    }),
  })),
);
