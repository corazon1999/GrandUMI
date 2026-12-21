import { matchRecorder } from "@/data/matchRecorder";
import { browserRoute, UI_BASE_PATH } from "@/lib/uiRelease";
import { tournamentHref } from "@/lib/tournamentHref";
import { authErrorText } from "@/i18n/authMessages";
import { preloadDeckCards } from "@/data/CardLoader";
import { registerTournamentProtocols, clearTournamentClock } from "./TournamentClient";
/**
 * HomeProtocol.ts
 * 对应 C# HomeProtocol.cs（ProtocolManager 的大厅部分）
 *
 * 职责：
 *   - registerHomeProtocols() 注册所有大厅协议处理器（仅调用一次）
 *   - HomeRequest 对象暴露所有向服务器发送消息的方法
 *
 * 协议字段名与 C# LobbyMsg.cs [ProtoMember] 完全一致
 */

import { NetManager } from "./NetManager";
import { getWebSocketEndpoints } from "./wsEndpoint";
import { eventBus } from "./eventBus";
import { normalizeHunterCopy } from "@/lib/rankAffiliation";
import {
  clearSessionReplacedNotice,
  getClientInstanceId,
  getSessionReplacedNotice,
  rememberSessionReplacedNotice,
} from "./sessionReplacement";
import type {
  MsgBase,
  MsgSecret,
  MsgLogin,
  MsgPlayerData,
  MsgSaveDeck,
  MsgDeleteDeck,
  MsgSelectDeck,
  MsgUpdateProfile,
  MsgUpdateChampionTitle,
  MsgUpdateCardBack,
  MsgCardBackGallery,
  MsgUploadCardBack,
  MsgLikeCardBack,
  MsgDeleteCardBack,
  CardBackGallerySortOrder,
  MsgCardBackReviewQueue,
  MsgReviewCardBack,
  MsgImportDecks,
  MsgDeckPlazaList,
  MsgPublishDeckPlaza,
  MsgLikeDeckPlaza,
  MsgCopyDeckPlaza,
  MsgDeleteDeckPlaza,
  MsgAddAccount,
  MsgUpdatePs,
  MsgEnterMatch,
  MsgMatchEnvironment,
  MsgLeaderIntroQuotes,
  MsgEnterBotMatch,
  MsgCancelMatch,
  MsgSelectRankFaction,
  MsgEquipSeasonTitle,
  MsgSeasonTitleNotices,
  MsgAckSeasonTitleNotice,
  RankFaction,
  RankedMode,
  MatchQueueKind,
  MsgMatchFound,
  MsgRankSnapshot,
  MsgRankResult,
  MsgCreateRoom,
  MsgJoinRoom,
  MsgCancelRoom,
  MsgGameStart,
  MsgChatMsg,
  MsgGlobalAnnouncement,
  MsgUpdateBattleReportSettings,
  MsgOnlineCount,
  MsgPlayerList,
  MsgFriendList,
  MsgFriendSearch,
  MsgFriendRequest,
  MsgFriendRespond,
  MsgFriendRemove,
  MsgFriendCancel,
  MsgPlayerSafety,
  MsgLeaderLeaderboard,
  MsgLeaderChampionQuery,
  MsgLeaderMatchupMatrix,
  MsgLeaderMatchups,
  MsgPlayerProfileStats,
  LeaderboardPeriod,
  LeaderFilterTier,
  MsgInvitePlayer,
  MsgInviteNotify,
  MsgInviteResponse,
  MsgInviteResult,
  MsgFriendlyRoom,
  MsgFriendlySelectDeck,
  MsgFriendlyReady,
  MsgFriendlyLeave,
  MsgFriendlyLeft,
  MsgSpectateRoom,
  MsgLeaveSpectate,
  MsgUpdateSpectateSettings,
  SpectateMode,
  MsgRulesetState,
  MsgActivateRuleset,
  MsgAdminOperations,
  MsgAdminDeploy,
  MsgAdminHexCatalog,
  MsgAdminPlayerSearch,
  MsgAdminPlayerUpdate,
  MsgOperationsCases,
  MsgOperationsCaseDetail,
  MsgOperationsCaseUpdate,
  MsgOperationsCaseAppeal,
  MsgOperationsPenalty,
  MsgPrivilegedAudit,
  MsgConsistencyDoctor,
  MsgAdminApproval,
  OperationsCaseStatus,
  OperationsPenaltyKind,
  MsgQqAccessDenied,
  MsgRateLimited,
  MsgCloudReplayList,
  MsgCloudReplayLoad,
  MsgCloudReplayBookmark,
  MsgCloudReplayShare,
  MsgCloudReplayDelete,
  CloudReplaySharePolicy,
  CloudReplayOutcome,
  AdminDeploymentEnvironment,
  HexTierSnapshot,
} from "@/types/net";
import type { SavedDeck } from "@/types/deck";
import {
  useNetStore,
  type ChatDecorationExchangeAction,
  type ChatDecorationExchangeSnapshot,
  type ChatDecorationItem,
  type ChatDecorationSlot,
} from "@/store/netStore";
import { usePlayerIdentityStore, type PublicPlayerIdentity } from "@/store/playerIdentityStore";
import { useGameStore } from "@/store/gameStore";
import { useDeckStore } from "@/store/deckStore";
import { showMessage } from "@/components/ui/MessageBox";
import {
  loadLegacyDecksForMigration,
  markLegacyDecksMigrated,
  replaceAllDecks,
  setDeckStorageAccount,
  setSelectedDeckName,
} from "@/data/DeckMapper";
import { normalizeLeaderFilterTier } from "@/lib/leaderFilterTier";
import {
  CHAT_DECORATION_PURCHASE_PRICE_BERRIES,
  isCurrentChatDecorationPrice,
  isValidChatDecorationBerryAmount,
} from "@/lib/chatDecorationExchange.mjs";

// ── 协议注册 ────────────────────────────────────────────────────────────

let registered = false;
let operationsRequestSequence = 0;
function nextOperationsRequestId(prefix = "ops") {
  operationsRequestSequence += 1;
  return `${prefix}-${Date.now().toString(36)}-${operationsRequestSequence.toString(36)}`;
}
let spectateRequestTimer: ReturnType<typeof setTimeout> | null = null;
let roomRequestTimer: ReturnType<typeof setTimeout> | null = null;
const rankSnapshotRequestTimers: Partial<Record<RankedMode, {
  requestId: string;
  timer: ReturnType<typeof setTimeout>;
}>> = {};
let rankSnapshotRequestSequence = 0;
let chatDecorationExchangeRequestSequence = 0;
let chatDecorationExchangeRequestTimer: {
  requestId: string;
  timer: ReturnType<typeof setTimeout>;
} | null = null;
let leaderStatsRequestSequence = 0;
let pendingLeaderLeaderboardRequestId: string | null = null;
let pendingHomeLeaderboard: { id: string; response: Promise<MsgLeaderLeaderboard | null>; finish: (value: MsgLeaderLeaderboard | null) => void } | null = null;
let pendingLeaderMatchupMatrixRequestId: string | null = null;
const pendingLeaderMatchupRequestIds = new Map<string, string>();
let pendingLegacyImport: { account: string; selectedDeckName: string | null } | null = null;
const AUTH_ACCOUNT_KEY = "grandumi_auth_account";
const AUTH_TOKEN_KEY = "grandumi_auth_token";
const RANK_SNAPSHOT_REQUEST_TIMEOUT_MS = 8_000;
const CHAT_DECORATION_EXCHANGE_TIMEOUT_MS = 8_000;

function nextLeaderStatsRequestId(kind: string): string {
  leaderStatsRequestSequence += 1;
  return `leader-${kind}-${Date.now().toString(36)}-${leaderStatsRequestSequence.toString(36)}`;
}

function leaderStatsResponseKey(period: LeaderboardPeriod, filterTier: LeaderFilterTier): string {
  return `${period}:${filterTier}`;
}

interface MsgMaintenanceState extends MsgBase {
  proto: "MsgMaintenanceState";
  enabled: boolean;
  activeRoomCount: number;
  startedAt?: number | null;
  canManage?: boolean;
  result?: boolean;
  logStr?: string;
}

interface MsgSetMaintenance extends MsgBase {
  proto: "MsgSetMaintenance";
  enabled: boolean;
}

interface MsgChatDecorationExchange extends MsgBase {
  proto: "MsgChatDecorationExchange";
  action?: ChatDecorationExchangeAction;
  requestId?: string;
  result?: boolean;
  outcome?: string | null;
  replayed?: boolean;
  logStr?: string | null;
  walletMode?: string;
  walletRule?: string;
  seasonId?: string;
  balanceBerries?: number;
  items?: ChatDecorationItem[];
  decorationId?: string;
  slot?: ChatDecorationSlot;
  expectedPriceBerries?: number;
}

function readAuthToken(account: string): string | undefined {
  if (typeof window === "undefined") return undefined;
  if (sessionStorage.getItem(AUTH_ACCOUNT_KEY)?.toLocaleLowerCase("zh-CN") !== account.toLocaleLowerCase("zh-CN")) {
    return undefined;
  }
  return sessionStorage.getItem(AUTH_TOKEN_KEY) || undefined;
}

export function getSavedLoginAccount(): string | null {
  if (typeof window === "undefined") return null;
  try {
    if (getSessionReplacedNotice() || !sessionStorage.getItem(AUTH_TOKEN_KEY)) return null;
    return sessionStorage.getItem(AUTH_ACCOUNT_KEY);
  } catch {
    return null;
  }
}

function saveAuthToken(account: string, token?: string) {
  if (typeof window === "undefined" || !token) return;
  sessionStorage.setItem(AUTH_ACCOUNT_KEY, account);
  sessionStorage.setItem(AUTH_TOKEN_KEY, token);
}

function clearAuthToken(account?: string) {
  if (typeof window === "undefined") return;
  if (account !== undefined && sessionStorage.getItem(AUTH_ACCOUNT_KEY)?.toLocaleLowerCase("zh-CN") !== account.toLocaleLowerCase("zh-CN")) return;
  sessionStorage.removeItem(AUTH_ACCOUNT_KEY);
  sessionStorage.removeItem(AUTH_TOKEN_KEY);
}

function resetPlayerSession() {
  clearAuthToken();
  clearRoomRequestTimer();
  clearSpectateRequestTimer();
  for (const mode of ["standard", "wild"] as const) clearRankSnapshotRequestTimer(mode);
  clearChatDecorationExchangeRequestTimer();
  pendingLegacyImport = null;
  useGameStore.getState().resetGame();
  setDeckStorageAccount("");
  useNetStore.getState().reset();
}

export function logout() {
  const { account } = useNetStore.getState();
  const token = readAuthToken(account);
  NetManager.disconnect();
  resetPlayerSession();
  clearSessionReplacedNotice();
  clearTournamentClock();
  usePlayerIdentityStore.getState().reset();
  useDeckStore.getState().clearDeck();
  eventBus.emit("close");
  window.history.replaceState(null, "", UI_BASE_PATH + "/home");
  if (token) {
    // 退出不等待网络。仅通知服务端撤销本次会话，用户之后的新登录可正常使用。
    void fetch("/backend/auth/logout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ account, token }),
      credentials: "omit",
      redirect: "error",
      keepalive: true,
    }).catch(() => {});
  }
  NetManager.connect(getWebSocketEndpoints());
}

function clearSpectateRequestTimer() {
  if (spectateRequestTimer) clearTimeout(spectateRequestTimer);
  spectateRequestTimer = null;
}

function clearRoomRequestTimer() {
  if (roomRequestTimer) clearTimeout(roomRequestTimer);
  roomRequestTimer = null;
}

function clearRankSnapshotRequestTimer(mode: RankedMode, requestId?: string) {
  const pending = rankSnapshotRequestTimers[mode];
  if (!pending || (requestId && pending.requestId !== requestId)) return;
  clearTimeout(pending.timer);
  delete rankSnapshotRequestTimers[mode];
}

function clearChatDecorationExchangeRequestTimer(requestId?: string) {
  const pending = chatDecorationExchangeRequestTimer;
  if (!pending || (requestId && pending.requestId !== requestId)) return;
  clearTimeout(pending.timer);
  chatDecorationExchangeRequestTimer = null;
}

function failPendingChatDecorationExchangeRequest(error: string) {
  const requestId = useNetStore.getState().chatDecorationExchange.pendingRequestId;
  if (!requestId) return;
  clearChatDecorationExchangeRequestTimer(requestId);
  useNetStore.getState().failChatDecorationExchangeRequest(requestId, error);
}

function failPendingRankSnapshotRequests(error: string) {
  const store = useNetStore.getState();
  for (const mode of ["standard", "wild"] as const) {
    const pending = rankSnapshotRequestTimers[mode];
    if (pending) clearRankSnapshotRequestTimer(mode, pending.requestId);
    store.failRankSnapshotRequest(mode, pending?.requestId ?? null, error);
  }
}

function armRoomRequestTimer() {
  clearRoomRequestTimer();
  roomRequestTimer = setTimeout(() => {
    roomRequestTimer = null;
    const store = useNetStore.getState();
    if (store.roomOperation === "idle") return;
    store.setRoomOperation("idle");
    showMessage("房间请求超时，请检查连接后重试", "error");
  }, 8_000);
}

/**
 * 注册所有大厅协议处理器
 * 对应 C# AddRoomListener() 中的所有 AddProtoListener 调用
 * 应在应用初始化时调用一次
 */
export function registerHomeProtocols() {
  if (registered) return;
  registered = true;
  registerTournamentProtocols();

  eventBus.on("message", (msg: MsgBase) => {
    switch (msg.proto) {
      case "MsgRateLimited": {
        const limited = msg as MsgRateLimited;
        const seconds = Math.max(1, Math.ceil((limited.retryAfterMs || 0) / 1_000));
        showMessage(`操作过于频繁，请在 ${seconds} 秒后重试。`, "error");
        break;
      }
      // 云回放页面按 requestId 管理超时、乱序和导入事务；全局协议层只登记兼容边界。
      case "MsgCloudReplayList":
      case "MsgCloudReplayLoad":
      case "MsgCloudReplayBookmark":
      case "MsgCloudReplayShare":
      case "MsgCloudReplayDelete":
        break;
      case "MsgSecret":
        handleSecret(msg as MsgSecret);
        break;
      case "MsgLogin":
        handleLogin(msg as MsgLogin);
        break;
      case "MsgQqAccessDenied":
        handleQqAccessDenied(msg as MsgQqAccessDenied);
        break;
      case "MsgPlayerData":
        handlePlayerData(msg as MsgPlayerData);
        break;
      case "MsgAddAccount":
        handleAddAccount(msg as MsgAddAccount);
        break;
      case "MsgUpdatePs":
        handleUpdatePs(msg as MsgUpdatePs);
        break;
      case "MsgEnterMatch":
        handleEnterMatch(msg as MsgEnterMatch);
        break;
      case "MsgMatchEnvironment":
        useNetStore.getState().setMatchEnvironment(msg as MsgMatchEnvironment);
        break;
      case "MsgLeaderIntroQuotes":
        useNetStore.getState().setLeaderIntroQuotes(msg as MsgLeaderIntroQuotes);
        break;
      case "MsgEnterBotMatch":
        handleEnterBotMatch(msg as MsgEnterBotMatch);
        break;
      case "MsgCancelMatch":
        handleCancelMatch(msg as MsgCancelMatch);
        break;
      case "MsgSelectRankFaction":
        handleSelectRankFaction(msg as MsgSelectRankFaction);
        break;
      case "MsgEquipSeasonTitle":
        handleEquipSeasonTitle(msg as MsgEquipSeasonTitle);
        break;
      case "MsgSeasonTitleNotices": {
        const store = useNetStore.getState();
        const { notices } = msg as MsgSeasonTitleNotices;
        if (store.loggedIn && Array.isArray(notices)) store.setSeasonTitleNotices(notices);
        break;
      }
      case "MsgPublicPlayerIdentities": {
        const identities = (msg as typeof msg & { identities?: PublicPlayerIdentity[] }).identities;
        if (Array.isArray(identities)) usePlayerIdentityStore.getState().merge(identities);
        break;
      }
      case "MsgEnterPractice": {
        const failure = msg as MsgBase & { logStr?: string };
        useNetStore.getState().setMatchState("idle");
        showMessage(failure.logStr || "无法开始练习", "error");
        break;
      }
      case "MsgMatchFound":
        handleMatchFound(msg as MsgMatchFound);
        break;
      case "MsgRankSnapshot":
        handleRankSnapshot(msg as MsgRankSnapshot);
        break;
      case "MsgRankResult":
        handleRankResult(msg as MsgRankResult);
        break;
      case "MsgChatDecorationExchange":
        handleChatDecorationExchange(msg as MsgChatDecorationExchange);
        break;
      case "MsgCreateRoom":
        handleCreateRoom(msg as MsgCreateRoom);
        break;
      case "MsgJoinRoom":
        handleJoinRoom(msg as MsgJoinRoom);
        break;
      case "MsgCancelRoom":
        handleCancelRoom(msg as MsgCancelRoom);
        break;
      case "MsgGameStart":
        handleGameStart(msg as MsgGameStart);
        break;
      case "MsgChatMsg":
        handleChatMsg(msg as MsgChatMsg);
        break;
      case "MsgGlobalAnnouncement":
        handleGlobalAnnouncement(msg as MsgGlobalAnnouncement);
        break;
      case "MsgUpdateBattleReportSettings":
        handleUpdateBattleReportSettings(msg as MsgUpdateBattleReportSettings);
        break;
      case "MsgMaintenanceState":
        handleMaintenanceState(msg as MsgMaintenanceState);
        break;
      case "MsgRulesetState":
        handleRulesetState(msg as MsgRulesetState);
        break;
      case "MsgAdminOperations":
        handleAdminOperations(msg as MsgAdminOperations);
        break;
      case "MsgAdminHexCatalog":
        handleAdminHexCatalog(msg as MsgAdminHexCatalog);
        break;
      case "MsgAdminPlayerSearch":
        handleAdminPlayerSearch(msg as MsgAdminPlayerSearch);
        break;
      case "MsgAdminPlayerUpdate":
        handleAdminPlayerUpdate(msg as MsgAdminPlayerUpdate);
        break;
      case "MsgOperationsCases":
        handleOperationsCases(msg as MsgOperationsCases);
        break;
      case "MsgOperationsCaseDetail":
        handleOperationsCaseDetail(msg as MsgOperationsCaseDetail);
        break;
      case "MsgOperationsCaseUpdate":
      case "MsgOperationsCaseAppeal":
        handleOperationsCaseMutation(msg as MsgOperationsCaseUpdate | MsgOperationsCaseAppeal);
        break;
      case "MsgOperationsPenalty":
        handleOperationsPenalty(msg as MsgOperationsPenalty);
        break;
      case "MsgPrivilegedAudit":
        handlePrivilegedAudit(msg as MsgPrivilegedAudit);
        break;
      case "MsgConsistencyDoctor":
        handleConsistencyDoctor(msg as MsgConsistencyDoctor);
        break;
      case "MsgAdminApproval":
        handleAdminApproval(msg as MsgAdminApproval);
        break;
      case "MsgOnlineCount":
        handleOnlineCount(msg as MsgOnlineCount);
        break;
      case "MsgPlayerList":
        handlePlayerList(msg as MsgPlayerList);
        break;
      case "MsgFriendList":
        handleFriendList(msg as MsgFriendList);
        break;
      case "MsgFriendSearch":
        handleFriendSearch(msg as MsgFriendSearch);
        break;
      case "MsgFriendRequest":
        handleFriendMutation(msg as MsgFriendRequest);
        break;
      case "MsgFriendRespond":
        handleFriendMutation(msg as MsgFriendRespond);
        break;
      case "MsgFriendRemove":
        handleFriendMutation(msg as MsgFriendRemove);
        break;
      case "MsgFriendCancel":
        handleFriendMutation(msg as MsgFriendCancel);
        break;
      case "MsgPlayerSafety":
        handlePlayerSafety(msg as MsgPlayerSafety);
        break;
      case "MsgLeaderLeaderboard":
        handleLeaderLeaderboard(msg as MsgLeaderLeaderboard);
        break;
      case "MsgLeaderChampionQuery":
        handleLeaderChampionQuery(msg as MsgLeaderChampionQuery);
        break;
      case "MsgLeaderMatchups":
        handleLeaderMatchups(msg as MsgLeaderMatchups);
        break;
      case "MsgLeaderMatchupMatrix":
        handleLeaderMatchupMatrix(msg as MsgLeaderMatchupMatrix);
        break;
      case "MsgPlayerProfileStats":
        handlePlayerProfileStats(msg as MsgPlayerProfileStats);
        break;
      case "MsgCardBackGallery":
        handleCardBackGallery(msg as MsgCardBackGallery);
        break;
      case "MsgLikeCardBack":
        handleCardBackLike(msg as MsgLikeCardBack);
        break;
      case "MsgCardBackReviewQueue":
        handleCardBackReviewQueue(msg as MsgCardBackReviewQueue);
        break;
      case "MsgDeckPlazaList":
        handleDeckPlazaList(msg as MsgDeckPlazaList);
        break;
      case "MsgPublishDeckPlaza":
      case "MsgLikeDeckPlaza":
      case "MsgCopyDeckPlaza":
      case "MsgDeleteDeckPlaza":
        handleDeckPlazaMutation(msg as MsgPublishDeckPlaza | MsgLikeDeckPlaza | MsgCopyDeckPlaza | MsgDeleteDeckPlaza);
        break;
      case "MsgInvitePlayer":
        handleInvitePlayer(msg as MsgInvitePlayer);
        break;
      case "MsgInviteNotify":
        handleInviteNotify(msg as MsgInviteNotify);
        break;
      case "MsgInviteResult":
        handleInviteResult(msg as MsgInviteResult);
        break;
      case "MsgFriendlyRoom":
        handleFriendlyRoom(msg as MsgFriendlyRoom);
        break;
      case "MsgFriendlyLeft":
        handleFriendlyLeft(msg as MsgFriendlyLeft);
        break;
      case "MsgSpectateRoom":
        handleSpectateRoom(msg as MsgSpectateRoom);
        break;
      case "MsgLeaveSpectate":
        handleLeaveSpectate(msg as MsgLeaveSpectate);
        break;
      case "MsgUpdateSpectateSettings":
        handleUpdateSpectateSettings(msg as MsgUpdateSpectateSettings);
        break;
    }
  });

  eventBus.on("sessionReplaced", ({ reason }) => {
    const notice = rememberSessionReplacedNotice(reason);
    resetPlayerSession();
    const store = useNetStore.getState();
    store.setError(notice);
    if (typeof window !== "undefined" && browserRoute() !== "/home") {
      store.setNavigateTo("/home");
    }
    showMessage(notice, "error");
  });

  eventBus.on("close", () => {
    const store = useNetStore.getState();
    failPendingRankSnapshotRequests("网络已断开，当前显示的榜单可能已过期，请重连后重试");
    failPendingChatDecorationExchangeRequest("网络已断开，未确认的交易不会在客户端显示为成功，请重连后刷新交易所");
    const { spectateState, spectateReturnTo, roomOperation } = store;
    if (roomOperation !== "idle") {
      clearRoomRequestTimer();
      store.setRoomOperation("idle");
      showMessage("网络已断开，房间请求尚未完成，请重连后重试", "error");
    }
    if (spectateState === "idle") return;

    clearSpectateRequestTimer();
    useNetStore.getState().setSpectate("idle");
    useGameStore.getState().resetGame();
    useGameStore.getState().setMode("Player");
    if (spectateState === "joining") {
      showMessage("网络已断开，无法进入观战", "error");
    } else {
      showMessage("观战连接已断开", "error");
      useNetStore.getState().setNavigateTo(spectateReturnTo);
    }
  });
}

// ── 处理器实现 ──────────────────────────────────────────────────────────

/**
 * MsgSecret — 握手回包
 * C#: SecretRequest() 的回调
 * 服务器返回版本校验结果和 AES 密钥（WebSocket 版本不需要密钥，但需校验版本）
 */
function handleSecret(msg: MsgSecret) {
  if (msg.result === false) {
    showMessage("版本不一致，请下载最新版本", "error");
    useNetStore.getState().setError("版本不一致，请下载最新版本");
    return;
  }
  const store = useNetStore.getState();
  if (typeof window !== "undefined" && !getSessionReplacedNotice()) {
    store.setError(null);
    // 刷新前的登录态只取本标签页的会话凭据。断线重连仍沿用当前账号。
    const account = store.loggedIn ? store.account : getSavedLoginAccount();
    if (account && HomeRequest.login(account, undefined, true)) {
      NetManager.startLoginRecovery();
      return;
    }
  }
  NetManager.finishRecovery();
}

/**
 * MsgLogin — 登录回包
 * C#: LoginPanel.LoginCallBack(msg.result, msg.name)
 */
function handleLogin(msg: MsgLogin) {
  if (msg.result === true) usePlayerIdentityStore.getState().reset();
  const store = useNetStore.getState();
  if (msg.result === true) {
    const account = msg.account ?? "";
    const displayName = msg.name || account;
    // 优先保存会话，以免卡组缓存或账号预填写入失败后刷新丢失登录。
    saveAuthToken(account, msg.authToken);
    const legacyDecks = loadLegacyDecksForMigration(account);
    const legacySelectedDeck = typeof window !== "undefined"
      ? localStorage.getItem("grandumi_selected_deck")
      : null;

    applyPlayerData(
      account,
      displayName,
      msg.avatar ?? "",
      msg.cardBackId ?? "classic",
      msg.ownsFlameCardBack === true,
      msg.canChangeDisplayName ?? false,
      msg.selectedDeckName ?? null,
      Array.isArray(msg.championLeaderNumbers) ? msg.championLeaderNumbers : [],
      msg.equippedChampionLeaderNumber ?? null,
      msg.decks ?? [],
    );
    store.setLoggedIn(true, displayName, account, msg.showRankedBattleReports);
    store.setError(null);
    clearSessionReplacedNotice();
    NetManager.finishRecovery();
    // 持久化账号用于登录页预填。本标签页用会话令牌恢复登录。
    if (typeof window !== "undefined" && account) {
      localStorage.setItem("grandumi_account", account);
    }
    if (legacyDecks.length > 0) {
      pendingLegacyImport = { account, selectedDeckName: legacySelectedDeck };
      if (!HomeRequest.importDecks(legacyDecks)) pendingLegacyImport = null;
    } else {
      markLegacyDecksMigrated(account);
    }
    if (msg.logStr) showMessage(msg.logStr, "info");
  } else {
    NetManager.finishRecovery();
    // 服务端限流和认证资料变更也可能带 needsPassword，只有认证被拒绝才清除凭据。
    const retryable = ["loginLimited", "databaseBusy", "accountChanging"].includes(msg.errorCode ?? "");
    if (msg.needsPassword && !retryable) {
      clearAuthToken(msg.account ?? "");
      setDeckStorageAccount("");
      store.setLoggedIn(false);
      if (typeof window !== "undefined" && browserRoute() === "/game") {
        store.setNavigateTo("/home");
      }
    }
    if (msg.authChallenge) {
      store.setError(null);
    } else {
      store.setError(msg.logStr ?? "账号或密码错误", msg.errorCode);
      if (msg.logStr) {
        const locale = typeof document === "undefined" ? "zh-CN" : document.documentElement.lang;
        showMessage(authErrorText(msg.errorCode, locale, msg.logStr), "error");
      }
    }
  }
}

function handleQqAccessDenied(msg: MsgQqAccessDenied) {
  showMessage(msg.logStr ?? "当前会话没有执行该操作的权限", "error");
}

function applyPlayerData(
  account: string,
  displayName: string,
  avatar: string,
  cardBackId: string,
  ownsFlameCardBack: boolean,
  canChangeDisplayName: boolean,
  selectedDeckName: string | null,
  championLeaderNumbers: string[],
  equippedChampionLeaderNumber: string | null,
  decks: SavedDeck[],
) {
  setDeckStorageAccount(account);
  replaceAllDecks(decks);
  setSelectedDeckName(selectedDeckName);

  const store = useNetStore.getState();
  store.setProfile(displayName, avatar, cardBackId, canChangeDisplayName, ownsFlameCardBack);
  store.setChampionTitles(championLeaderNumbers, equippedChampionLeaderNumber);
  const selected = selectedDeckName
    ? decks.find((deck) => deck.name === selectedDeckName)
    : undefined;
  store.setSelectedDeck(selected ? {
    name: selected.name,
    leader: selected.leader,
    leaderName: selected.leaderName,
    leaderSprite: selected.leaderSprite,
    cards: [selected.leader, ...selected.cards].join("\n"),
  } : null);

  if (typeof window !== "undefined" && selected?.spriteMap) {
    sessionStorage.setItem("grandumi_spriteMap", JSON.stringify(selected.spriteMap));
  }
}

function handlePlayerData(msg: MsgPlayerData) {
  if (msg.result !== true) {
    showMessage(msg.logStr ?? "云端数据同步失败", "error");
    return;
  }

  const current = useNetStore.getState();
  const account = msg.account ?? current.account;
  if (!account || !msg.displayName || !msg.decks) {
    showMessage("服务端返回的玩家数据不完整", "error");
    return;
  }

  applyPlayerData(
    account,
    msg.displayName,
    msg.avatar ?? "",
    msg.cardBackId ?? current.cardBackId,
    msg.ownsFlameCardBack ?? current.ownsFlameCardBack,
    msg.canChangeDisplayName ?? current.canChangeDisplayName,
    msg.selectedDeckName ?? null,
    Array.isArray(msg.championLeaderNumbers) ? msg.championLeaderNumbers : [],
    msg.equippedChampionLeaderNumber ?? null,
    msg.decks,
  );

  if (pendingLegacyImport?.account === account) {
    const desiredSelection = pendingLegacyImport.selectedDeckName;
    pendingLegacyImport = null;
    markLegacyDecksMigrated(account);
    if (desiredSelection && msg.decks.some((deck) => deck.name === desiredSelection)) {
      HomeRequest.selectDeck(desiredSelection);
    }
  }

  if (msg.logStr) showMessage(msg.logStr, "info");
}

/**
 * MsgAddAccount — 注册回包（目前服务器无回包，仅预留）
 */
function handleAddAccount(_msg: MsgAddAccount) {}

/**
 * MsgUpdatePs — 修改密码回包
 * C#: PlayerPanel.OnUpdatePsCallBack()
 */
function handleUpdatePs(msg: MsgUpdatePs) {
  if (msg.result) {
    saveAuthToken(useNetStore.getState().account, msg.authToken);
    showMessage(msg.logStr ?? "密码修改成功", "info");
  } else {
    showMessage(msg.logStr ?? "密码修改失败", "error");
  }
}

/**
 * MsgEnterMatch — 匹配加入回包
 */
function handleEnterMatch(msg: MsgEnterMatch) {
  const state = useNetStore.getState().matchState;
  if ((msg.queueStatusReply && state !== "submitting") || state === "matched") return;
  if (msg.result === false) {
    useNetStore.getState().setMatchState("idle");
    if (handleActiveGameRecovery(msg)) return;
    showMessage(msg.logStr ?? "加入匹配失败", "error");
    return;
  }
  if (msg.queueKind) useNetStore.getState().setMatchQueueKind(msg.queueKind);
  useNetStore.getState().setMatchState("matching");
}

function handleActiveGameRecovery(msg: MsgEnterMatch | MsgEnterBotMatch): boolean {
  if (msg.errorCode !== "account_in_game"
    || msg.roomState !== "active_game"
    || msg.recoveryRequested !== true) return false;
  const store = useNetStore.getState();
  store.setMatchState("idle");
  // 立即发起路由，服务端补发的 MsgGameState 到达后由 GameProtocol 完成牌桌恢复。
  store.setNavigateTo("/game");
  showMessage(msg.logStr ?? "检测到尚未结束的对局，正在返回牌桌。", "info");
  return true;
}

/**
 * MsgEnterBotMatch — 单人测试开局回包（失败提示；成功后由 MsgMatchFound/MsgGameStart 进入对战）
 */
function handleEnterBotMatch(msg: MsgEnterBotMatch) {
  if (msg.result === false) {
    if (handleActiveGameRecovery(msg)) return;
    useNetStore.getState().setMatchState("idle");
    showMessage(msg.logStr ?? "人机对战开局失败", "error");
  }
}

/**
 * MsgCancelMatch — 取消匹配回包
 */
function handleCancelMatch(_msg: MsgCancelMatch) {
  useNetStore.getState().setMatchState("idle");
}

function handleEquipSeasonTitle(msg: MsgEquipSeasonTitle) {
  if (!msg.result) {
    showMessage(msg.logStr ?? "称号设置失败，请重试", "error");
    return;
  }
  const store = useNetStore.getState();
  usePlayerIdentityStore.getState().merge([{ name: store.playerName, equippedSeasonTitle: msg.title ?? null }]);
  for (const mode of ["standard", "wild"] as const) {
    const profile = msg.profiles?.[mode];
    if (profile) store.setRankProfile(mode, profile);
  }
  for (const snapshot of msg.snapshots ?? []) {
    store.setRankSnapshot(snapshot.mode, snapshot.profile, snapshot.leaderboard, snapshot.factionStandings, {
      snapshotVersion: snapshot.snapshotVersion, generatedAtUtc: snapshot.generatedAtUtc,
    });
  }
}

function handleSelectRankFaction(msg: MsgSelectRankFaction) {
  if (!msg.result || !msg.profile) {
    showMessage(normalizeHunterCopy(msg.logStr ?? "阵营选择失败"), "error");
    return;
  }
  const mode = msg.mode ?? "standard";
  const previousFaction = useNetStore.getState().rankProfiles[mode]?.faction;
  useNetStore.getState().setRankSnapshot(mode, msg.profile, msg.leaderboard ?? [], msg.factionStandings, {
    snapshotVersion: msg.snapshotVersion,
    generatedAtUtc: msg.generatedAtUtc,
    allowSameSeasonProfileRegression: true,
  });
  showMessage(msg.profile.seasonId === "S2"
    ? "海域已选定，准备启航！"
    : previousFaction && previousFaction !== msg.profile.faction
      ? "阵营已更换，排位进度已清空，请重新定级"
      : "阵营已选定", "info");
}

/**
 * MsgMatchFound — 匹配成功
 */
function handleMatchFound(msg: MsgMatchFound) {
  if (msg.queueKind) {
    useNetStore.getState().setMatchQueueKind(msg.queueKind);
    cacheGameEntry("grandumi_match_queue_kind", msg.queueKind);
  }
  useNetStore.getState().setOpponentName(msg.opponentName);
  useNetStore.getState().setMatchState("matched");
  showMessage(`匹配成功！对手：${msg.opponentName}`, "info");
}

function handleRankSnapshot(msg: MsgRankSnapshot) {
  const mode = msg.mode ?? "standard";
  const store = useNetStore.getState();
  if (msg.result === false || msg.error || !msg.profile) {
    store.failRankSnapshotRequest(
      mode,
      msg.requestId ?? null,
      normalizeHunterCopy(msg.error ?? "排位榜返回了无效数据，请重试"),
      msg.retryable ?? true,
    );
    clearRankSnapshotRequestTimer(mode, msg.requestId);
    return;
  }
  store.setRankSnapshot(mode, msg.profile, msg.leaderboard ?? [], msg.factionStandings, {
    requestId: msg.requestId,
    snapshotVersion: msg.snapshotVersion,
    generatedAtUtc: msg.generatedAtUtc,
  });
  if (useNetStore.getState().rankSnapshotRequests[mode].requestId !== msg.requestId) {
    clearRankSnapshotRequestTimer(mode, msg.requestId);
  }
}

function handleRankResult(msg: MsgRankResult) {
  if (msg.error) {
    showMessage(normalizeHunterCopy(msg.error), "error");
    return;
  }
  const mode = msg.mode ?? "standard";
  const store = useNetStore.getState();
  if (msg.profile) {
    if (msg.leaderboard || msg.snapshotVersion != null || msg.generatedAtUtc) {
      store.setRankSnapshot(mode, msg.profile, msg.leaderboard ?? [], msg.factionStandings, {
        snapshotVersion: msg.snapshotVersion,
        generatedAtUtc: msg.generatedAtUtc,
      });
    } else {
      store.setRankProfile(mode, msg.profile);
    }
  }
  if (msg.leaderboardError) {
    const error = normalizeHunterCopy(msg.leaderboardError);
    store.failRankSnapshotRequest(mode, null, error);
    showMessage(error, "error");
  }
  if (msg.result) store.setLastRankResult(msg.result);
}

function parseChatDecorationExchangeSnapshot(
  msg: MsgChatDecorationExchange,
): ChatDecorationExchangeSnapshot | null {
  const validSlots = new Set<ChatDecorationSlot>([
    "opening",
    "victory",
  ]);
  const validRarities = new Set(["common", "rare", "epic", "legendary"]);
  if (
    msg.walletMode !== "season_peak_bounty"
    || typeof msg.walletRule !== "string" || !msg.walletRule
    || !msg.seasonId
    || !isValidChatDecorationBerryAmount(msg.balanceBerries)
    || !Array.isArray(msg.items)
  ) return null;

  const items = msg.items.filter((item): item is ChatDecorationItem => Boolean(
    item
    && typeof item.id === "string"
    && typeof item.name === "string"
    && typeof item.text === "string"
    && validRarities.has(item.rarity)
    && typeof item.styleToken === "string"
    && isCurrentChatDecorationPrice(item.priceBerries)
    && typeof item.owned === "boolean"
    && typeof item.availableForPurchase === "boolean"
    && Array.isArray(item.equippedSlots)
    && item.equippedSlots.every((slot) => validSlots.has(slot))
    && new Set(item.equippedSlots).size === item.equippedSlots.length
    && (item.owned || item.equippedSlots.length === 0)
    && (item.availableForPurchase || item.owned)
  ));
  const equippedSlotCount = items.reduce((count, item) => count + item.equippedSlots.length, 0);
  const equippedSlots = new Set(items.flatMap((item) => item.equippedSlots));
  if (
    items.length !== msg.items.length
    || items.length === 0
    || equippedSlots.size !== equippedSlotCount
  ) return null;
  return {
    walletMode: "season_peak_bounty",
    walletRule: normalizeHunterCopy(msg.walletRule),
    seasonId: msg.seasonId,
    balanceBerries: msg.balanceBerries!,
    items,
  };
}

function handleChatDecorationExchange(msg: MsgChatDecorationExchange) {
  const requestId = msg.requestId?.trim();
  if (!requestId) return;
  const store = useNetStore.getState();
  if (store.chatDecorationExchange.lastRequestId !== requestId) return;

  const snapshot = parseChatDecorationExchangeSnapshot(msg);
  if (!snapshot) {
    const error = normalizeHunterCopy(msg.logStr || "交易所返回了无效数据，请刷新后重试");
    clearChatDecorationExchangeRequestTimer(requestId);
    store.failChatDecorationExchangeRequest(requestId, error);
    showMessage(error, "error");
    return;
  }

  clearChatDecorationExchangeRequestTimer(requestId);
  store.acceptChatDecorationExchangeSnapshot(
    requestId,
    snapshot,
    msg.outcome,
    msg.replayed === true,
  );
  if (msg.logStr) showMessage(normalizeHunterCopy(msg.logStr), msg.result === false ? "error" : "info");
}

/**
 * MsgCreateRoom — 创建房间回包
 * 服务器返回房间码
 */
function handleCreateRoom(msg: MsgCreateRoom) {
  clearRoomRequestTimer();
  const store = useNetStore.getState();
  store.setRoomOperation("idle");
  if (msg.result === false) {
    store.setRoomCode(null);
    showMessage(msg.logStr ?? "创建房间失败", "error");
    return;
  }
  store.setRoomCode(msg.roomCode ?? null);
  showMessage("房间创建成功，等待对手加入", "info");
}

/**
 * MsgJoinRoom — 加入房间回包
 */
function handleJoinRoom(msg: MsgJoinRoom) {
  clearRoomRequestTimer();
  useNetStore.getState().setRoomOperation("idle");
  if (msg.result === false) {
    showMessage(msg.logStr ?? "加入房间失败", "error");
    return;
  }
  useNetStore.getState().setOpponentName(msg.opponentName ?? "");
  useNetStore.getState().setRoomCode(null);
  showMessage(`加入成功！对手：${msg.opponentName}`, "info");
}

/**
 * MsgCancelRoom — 取消房间回包
 */
function handleCancelRoom(_msg: MsgCancelRoom) {
  clearRoomRequestTimer();
  const store = useNetStore.getState();
  store.setRoomCode(null);
  store.setRoomOperation("idle");
}

/**
 * MsgGameStart — 游戏开始
 * 跳转到游戏场景
 */
function handleGameStart(msg: MsgGameStart) {
  clearTournamentClock();
  clearSpectateRequestTimer();
  useNetStore.getState().setSpectate("idle");
  const gameStore = useGameStore.getState();
  // MsgGameStart 是新对局的生命周期边界。必须在首份权威快照到达前清掉上一局终局状态，
  // 否则连续匹配时会先用旧的 isGameOver/牌桌镜像渲染新对局。
  gameStore.resetGame();
  matchRecorder.reset();
  NetManager.resetGameStateBaseline();
  // 先后手信息由服务端 MsgGameState 决定，这里仅切换为对战模式。
  gameStore.setMode("Player");
  if (msg.practice) {
    cacheGameEntry("isBotMatch", "0");
    useNetStore.getState().setMatchState("matched");
  }

  if (typeof window !== "undefined") {
    cacheGameEntry("myDeck", msg.MainDeck ?? "");
    cacheGameEntry("enemyDeck", msg.EnemyDeck ?? "");
    const net = useNetStore.getState();
    cacheGameEntry("myName", net.playerName);
    cacheGameEntry("opponentName", net.opponentName);
  }

  useNetStore.getState().setNavigateTo("/game");
}

/** 入场缓存只用于辅助显示，存储满或不可用时仍须继续处理权威开局消息。 */
function cacheGameEntry(key: string, value: string) {
  if (typeof window === "undefined") return;
  try { sessionStorage.setItem(key, value); }
  catch { console.warn(`[入场] 无法保存会话缓存：${key}，继续进入对局。`); }
}

/**
 * MsgChatMsg — 聊天消息
 */
function handleChatMsg(msg: MsgChatMsg) {
  useNetStore.getState().addChatMessage({
    Name: msg.Name ?? "未知",
    Msg: msg.Msg ?? "",
    type: msg.type ?? 0,
    time: Date.now(),
  });
}

function handleGlobalAnnouncement(msg: MsgGlobalAnnouncement) {
  if (msg.result === undefined) return;
  showMessage(msg.logStr ?? (msg.result ? "全服公告已发送" : "全服公告发送失败"), msg.result ? "info" : "error");
}

function handleUpdateBattleReportSettings(msg: MsgUpdateBattleReportSettings) {
  const { loggedIn, account } = useNetStore.getState();
  if (!loggedIn) return;
  if (msg.result === true && msg.account === account && typeof msg.showRankedBattleReports === "boolean") {
    useNetStore.setState({ showRankedBattleReports: msg.showRankedBattleReports });
  } else if (msg.result === false) {
    showMessage(msg.logStr ?? "保存滚动战报设置失败，请重试", "error");
  }
}

function handleMaintenanceState(msg: MsgMaintenanceState) {
  const store = useNetStore.getState();
  store.setMaintenance({
    enabled: msg.enabled === true,
    activeRoomCount: Math.max(0, Number(msg.activeRoomCount) || 0),
    startedAt: typeof msg.startedAt === "number" ? msg.startedAt : null,
    canManage: msg.canManage === true,
  });
  if (msg.enabled && (store.matchState === "matching" || store.matchState === "submitting")) store.setMatchState("idle");
  if (msg.logStr) showMessage(msg.logStr, msg.result === false ? "error" : "info");
}

function handleRulesetState(msg: MsgRulesetState) {
  const store = useNetStore.getState();
  if (msg.activeRulesetId && Array.isArray(msg.availableRulesets)) {
    store.setRulesets({
      activeRulesetId: msg.activeRulesetId,
      availableRulesets: msg.availableRulesets,
      activeRoomCounts: msg.activeRoomCounts ?? {},
    });
  }
  if (msg.logStr) showMessage(msg.logStr, msg.result === false ? "error" : "info");
}

function handleAdminOperations(msg: MsgAdminOperations) {
  const store = useNetStore.getState();
  if (msg.currentCommit && msg.test && msg.production) {
    store.setAdminOperations({
      currentCommit: msg.currentCommit,
      deploymentAvailable: msg.deploymentAvailable === true,
      onlineCount: typeof msg.onlineCount === "number" && Number.isFinite(msg.onlineCount) ? msg.onlineCount : null,
      peaks7: Array.isArray(msg.peaks7) ? msg.peaks7 : [],
      peaks30: Array.isArray(msg.peaks30) ? msg.peaks30 : [],
      dailyActive7: Array.isArray(msg.dailyActive7) ? msg.dailyActive7 : [],
      dailyActive30: Array.isArray(msg.dailyActive30) ? msg.dailyActive30 : [],
      playerTrafficUpdatedAt: typeof msg.playerTrafficUpdatedAt === "number" ? msg.playerTrafficUpdatedAt : null,
      matches7: Array.isArray(msg.matches7) ? msg.matches7 : [],
      matches30: Array.isArray(msg.matches30) ? msg.matches30 : [],
      matchesUpdatedAt: typeof msg.matchesUpdatedAt === "number" ? msg.matchesUpdatedAt : null,
      storage: msg.storage ?? null,
      test: msg.test,
      production: msg.production,
    });
  }
  if (msg.logStr) showMessage(msg.logStr, msg.result === false ? "error" : "info");
}

function handleAdminHexCatalog(msg: MsgAdminHexCatalog) {
  if (msg.test && msg.production) {
    useNetStore.getState().setAdminHexCatalog({
      deploymentAvailable: msg.deploymentAvailable === true,
      test: msg.test,
      production: msg.production,
    });
  }
  if (msg.logStr) showMessage(msg.logStr, msg.result === false ? "error" : "info");
}

function handleAdminPlayerSearch(msg: MsgAdminPlayerSearch) {
  if (msg.result !== true) {
    showMessage(msg.logStr ?? "搜索玩家失败", "error");
    return;
  }
  useNetStore.getState().setAdminPlayerSearchResults(Array.isArray(msg.players) ? msg.players : []);
}

function handleAdminPlayerUpdate(msg: MsgAdminPlayerUpdate) {
  if (msg.result !== true) {
    showMessage(msg.logStr ?? "玩家账号操作失败", "error");
    return;
  }
  const store = useNetStore.getState();
  if (msg.player) {
    const next = store.adminPlayerSearchResults.map((player) =>
      player.account.toLocaleLowerCase("zh-CN") === msg.player!.account.toLocaleLowerCase("zh-CN")
        ? msg.player!
        : player);
    store.setAdminPlayerSearchResults(next);
  }
  store.setAdminTemporaryPassword(msg.temporaryPassword && msg.player
    ? { account: msg.player.account, password: msg.temporaryPassword }
    : null);
  showMessage(msg.logStr ?? "玩家账号操作已完成", "info");
}

function handleOperationsCases(msg: MsgOperationsCases) {
  if (msg.result !== true) {
    showMessage(msg.logStr ?? "读取 Case 列表失败", "error");
    return;
  }
  useNetStore.getState().setOperationsCases(
    Array.isArray(msg.items) ? msg.items : [],
    Math.max(0, Number(msg.total) || 0),
    msg.metrics ?? null,
  );
}

function handleOperationsCaseDetail(msg: MsgOperationsCaseDetail) {
  if (msg.result !== true || !msg.detail) {
    showMessage(msg.logStr ?? "读取 Case 详情失败", "error");
    return;
  }
  useNetStore.getState().setOperationsCaseDetail(msg.detail);
}

function handleOperationsCaseMutation(msg: MsgOperationsCaseUpdate | MsgOperationsCaseAppeal) {
  if (msg.result !== true || !msg.detail) {
    showMessage(msg.logStr ?? "Case 操作失败", "error");
    return;
  }
  useNetStore.getState().setOperationsCaseDetail(msg.detail);
  HomeRequest.requestOperationsCases();
  showMessage(msg.logStr ?? "Case 已更新", "info");
}

function handleOperationsPenalty(msg: MsgOperationsPenalty) {
  if (msg.result !== true || !msg.penalty) {
    showMessage(msg.logStr ?? "处罚操作失败", "error");
    return;
  }
  HomeRequest.requestOperationsCaseDetail(msg.penalty.caseId);
  HomeRequest.requestOperationsCases();
  showMessage(msg.logStr ?? "限时处罚已更新", "info");
}

function handlePrivilegedAudit(msg: MsgPrivilegedAudit) {
  if (msg.result !== true) {
    showMessage(msg.logStr ?? "读取特权审计失败", "error");
    return;
  }
  useNetStore.getState().setPrivilegedAudit(
    Array.isArray(msg.entries) ? msg.entries : [],
    msg.chainValid === true,
  );
}

function handleConsistencyDoctor(msg: MsgConsistencyDoctor) {
  if (msg.result !== true) {
    showMessage(msg.logStr ?? "一致性巡检失败", "error");
    return;
  }
  useNetStore.getState().setConsistencyDoctor(
    msg.snapshot ?? null,
    Array.isArray(msg.findings) ? msg.findings : [],
  );
}

function handleAdminApproval(msg: MsgAdminApproval) {
  if (msg.result !== true || !msg.operation || !msg.target || !msg.challengeId
      || !msg.confirmationToken || typeof msg.expiresAt !== "number") {
    showMessage(msg.logStr ?? "高风险操作确认失败", "error");
    return;
  }
  useNetStore.getState().setAdminApproval({
    operation: msg.operation,
    target: msg.target,
    challengeId: msg.challengeId,
    confirmationToken: msg.confirmationToken,
    expiresAt: msg.expiresAt,
  });
  showMessage("一次性确认凭证已生成，请核对目标后再次点击执行", "info");
}

/**
 * MsgOnlineCount — 在线人数广播
 * 服务器在有人登录/断开时推送，更新角落徽标
 */
function handleOnlineCount(msg: MsgOnlineCount) {
  useNetStore.getState().setOnlineCount(msg.count ?? 0);
}

/** MsgPlayerList — 在线玩家列表返回 */
function handlePlayerList(msg: MsgPlayerList) {
  useNetStore.getState().setPlayerList(msg.players ?? []);
}

function handleFriendList(msg: MsgFriendList) {
  if (msg.result === false) {
    showMessage(msg.logStr ?? "好友列表加载失败", "error");
    return;
  }
  useNetStore.getState().setFriendData(
    msg.friends ?? [],
    msg.incomingRequests ?? [],
    msg.outgoingRequests ?? [],
  );
  if (msg.logStr) showMessage(msg.logStr, "info");
}

function handleFriendSearch(msg: MsgFriendSearch) {
  if (msg.result === false) {
    useNetStore.getState().setFriendSearchResults([]);
    showMessage(msg.logStr ?? "搜索玩家失败", "error");
    return;
  }
  useNetStore.getState().setFriendSearchResults(msg.players ?? []);
}

function handleFriendMutation(msg: MsgFriendRequest | MsgFriendRespond | MsgFriendRemove | MsgFriendCancel) {
  showMessage(
    msg.logStr ?? (msg.result === false ? "好友操作失败" : "好友状态已更新"),
    msg.result === false ? "error" : "info",
  );
}

function handlePlayerSafety(msg: MsgPlayerSafety) {
  if (msg.result !== false) {
    const store = useNetStore.getState();
    const blockedPlayers = msg.blockedPlayers ?? [];
    const blockedKeys = new Set(blockedPlayers.map((player) => player.account.toLocaleLowerCase("zh-CN")));
    store.setBlockedPlayers(blockedPlayers);
    store.setPlayerList(store.playerList.filter(
      (player) => !blockedKeys.has(player.account.toLocaleLowerCase("zh-CN")),
    ));
    store.setFriendSearchResults(store.friendSearchResults.filter(
      (player) => !blockedKeys.has(player.account.toLocaleLowerCase("zh-CN")),
    ));
  }
  if (msg.result === false || msg.logStr) {
    showMessage(
      msg.logStr ?? "安全操作失败",
      msg.result === false ? "error" : "info",
    );
  }
}

/** MsgLeaderLeaderboard — 服务端 Leader 聚合榜单。 */
function handleLeaderLeaderboard(msg: MsgLeaderLeaderboard) {
  if (pendingHomeLeaderboard?.id && msg.requestId === pendingHomeLeaderboard.id) {
    pendingHomeLeaderboard.finish(msg);
    return;
  }
  if (!msg.requestId || msg.requestId !== pendingLeaderLeaderboardRequestId) return;
  msg.filterTier = normalizeLeaderFilterTier(msg.filterTier);
  pendingLeaderLeaderboardRequestId = null;
  useNetStore.getState().setLeaderLeaderboard(msg);
  if (msg.result === false && msg.error) showMessage(msg.error, "error");
}

function handleLeaderChampionQuery(msg: MsgLeaderChampionQuery) {
  useNetStore.getState().setLeaderChampionQuery(msg);
}

/** MsgLeaderMatchups — 指定 Leader 对阵当前周期榜前二十及起手留牌的统计。 */
function handleLeaderMatchups(msg: MsgLeaderMatchups) {
  msg.filterTier = normalizeLeaderFilterTier(msg.filterTier);
  const key = `${leaderStatsResponseKey(msg.period, msg.filterTier)}:${msg.leaderNumber}`;
  if (!msg.requestId || pendingLeaderMatchupRequestIds.get(key) !== msg.requestId) return;
  pendingLeaderMatchupRequestIds.delete(key);
  useNetStore.getState().setLeaderMatchups(msg);
}

/** MsgLeaderMatchupMatrix — 当前周期榜前十五的完整对阵矩阵。 */
function handleLeaderMatchupMatrix(msg: MsgLeaderMatchupMatrix) {
  if (!msg.requestId || msg.requestId !== pendingLeaderMatchupMatrixRequestId) return;
  msg.filterTier = normalizeLeaderFilterTier(msg.filterTier);
  pendingLeaderMatchupMatrixRequestId = null;
  useNetStore.getState().setLeaderMatchupMatrix(msg);
}

/** MsgPlayerProfileStats — 当前登录账号的周期战绩。 */
function handlePlayerProfileStats(msg: MsgPlayerProfileStats) {
  useNetStore.getState().setPlayerProfileStats(msg);
  if (msg.result === false && msg.error) showMessage(msg.error, "error");
}

function handleCardBackGallery(msg: MsgCardBackGallery) {
  const store = useNetStore.getState();
  const responseSortOrder = msg.sortOrder ?? "likesDesc";
  if (responseSortOrder !== store.cardBackGallerySortOrder) {
    if (msg.result !== false && !msg.cursor) {
      HomeRequest.requestCardBackGallery(store.cardBackGallerySortOrder);
    }
    return;
  }
  if (msg.result === false) {
    if (store.cardBackGallery === null) store.setCardBackGallery([]);
    store.setCardBackGalleryLoadingMore(false);
    showMessage(msg.logStr ?? "卡背广场操作失败", "error");
    return;
  }
  store.setCardBackGalleryPage({
    items: Array.isArray(msg.items) ? msg.items : [],
    ownedItems: Array.isArray(msg.ownedItems) ? msg.ownedItems : [],
    total: Math.max(0, msg.total ?? 0),
    nextCursor: msg.nextCursor ?? null,
    hasMore: Boolean(msg.hasMore),
    append: Boolean(msg.cursor),
  });
  if (msg.logStr) showMessage(msg.logStr, "info");
}

function handleCardBackLike(msg: MsgLikeCardBack) {
  if (msg.result === false || !msg.item) {
    showMessage(msg.logStr ?? "更新红心失败", "error");
    return;
  }
  useNetStore.getState().updateCardBackGalleryItem(msg.item);
}

function handleCardBackReviewQueue(msg: MsgCardBackReviewQueue) {
  if (msg.result === false) {
    const current = useNetStore.getState().cardBackReviewQueue;
    useNetStore.getState().setCardBackReviewQueue(current ? [...current] : []);
    showMessage(msg.logStr ?? "卡背审核操作失败", "error");
    return;
  }
  useNetStore.getState().setCardBackReviewQueue(Array.isArray(msg.items) ? msg.items : []);
  if (msg.logStr) showMessage(msg.logStr, "info");
}

function handleDeckPlazaList(msg: MsgDeckPlazaList) {
  if (msg.result === false) {
    showMessage(msg.logStr ?? "读取卡组广场失败", "error");
    return;
  }
  useNetStore.getState().setDeckPlazaPage({
    items: Array.isArray(msg.items) ? msg.items : [],
    page: msg.page ?? 1,
    pageSize: msg.pageSize ?? 20,
    total: msg.total ?? 0,
    hasMore: Boolean(msg.hasMore),
  });
}

function handleDeckPlazaMutation(
  msg: MsgPublishDeckPlaza | MsgLikeDeckPlaza | MsgCopyDeckPlaza | MsgDeleteDeckPlaza,
) {
  if (msg.result === false) {
    showMessage(msg.logStr ?? "卡组广场操作失败", "error");
    return;
  }
  if (msg.logStr) showMessage(msg.logStr, "info");
  useNetStore.getState().refreshDeckPlaza();
}

/** MsgInvitePlayer — 发起邀请的回执（给发起方） */
function handleInvitePlayer(msg: MsgInvitePlayer) {
  if (msg.result === false) {
    showMessage(msg.logStr ?? "邀请失败", "error");
    return;
  }
  showMessage(`已向 ${msg.toName ?? "对方"} 发送对战邀请，等待回应…`, "info");
}

/** MsgInviteNotify — 收到对战邀请（给被邀请方） */
function handleInviteNotify(msg: MsgInviteNotify) {
  useNetStore.getState().setIncomingInvite({ inviteId: msg.inviteId, fromName: msg.fromName });
}

/** MsgInviteResult — 邀请被拒/失效（接受成功走 MsgFriendlyRoom 进房间，不会到这里） */
function handleInviteResult(msg: MsgInviteResult) {
  if (!msg.accepted) {
    const text = msg.byName ? `${msg.byName} 拒绝了你的对战邀请` : (msg.logStr ?? "邀请未成功");
    showMessage(text, "info");
  }
}

/** MsgFriendlyRoom — 友谊战房间状态更新（进房/选卡组/准备/对局结束回房均经此） */
function handleFriendlyRoom(msg: MsgFriendlyRoom) {
  useNetStore.getState().setFriendlyRoom({
    roomId: msg.roomId,
    origin: msg.origin ?? "invite",
    roomCode: msg.roomCode ?? null,
    hexMode: msg.hexMode === true,
    applyBanList: msg.applyBanList === true,
    players: msg.players,
    scores: msg.scores,
    state: msg.state,
  });
  useNetStore.getState().setRoomCode(msg.roomCode ?? null);
  useNetStore.getState().setRoomOperation("idle");
  if (msg.error) showMessage(msg.error, "error");
}

/** MsgFriendlyLeft — 房间已解散/自己已退出 */
function handleFriendlyLeft(msg: MsgFriendlyLeft) {
  const store = useNetStore.getState();
  store.setFriendlyRoom(null);
  store.setRoomCode(null);
  store.setRoomOperation("idle");
  if (msg.logStr) showMessage(msg.logStr, "info");
}

/** MsgSpectateRoom — 服务端确认成功后才进入观战页，失败则留在原页面 */
function handleSpectateRoom(msg: MsgSpectateRoom) {
  const netStore = useNetStore.getState();
  clearSpectateRequestTimer();

  // 超时后才抵达的成功回包不能再把用户带入对局，同时主动清理服务端关系。
  if (netStore.spectateState !== "joining") {
    if (msg.result !== false) NetManager.send({ proto: "MsgLeaveSpectate" } as MsgLeaveSpectate);
    return;
  }

  if (msg.result === false) {
    netStore.setSpectate("idle");
    showMessage(msg.logStr ?? "无法进入观战", "error");
    return;
  }

  const roomId = msg.roomId || netStore.spectateRoomId;
  netStore.setSpectate("watching", roomId, netStore.spectateReturnTo);
  useGameStore.getState().setMode("Observer");
  netStore.setNavigateTo("/game");
}

/** MsgLeaveSpectate — 主动退出观战回执（服务端按幂等方式处理） */
function handleLeaveSpectate(msg: MsgLeaveSpectate) {
  // 主动退出时已清理状态，迟到的回执可能属于上一场观战。
  if (msg.result === false && msg.logStr) showMessage(msg.logStr, "error");
}

function handleUpdateSpectateSettings(msg: MsgUpdateSpectateSettings) {
  if (msg.result === false) {
    showMessage(msg.logStr ?? "观战设置保存失败", "error");
    return;
  }
  const mode = msg.mode ?? "open";
  const handsPublic = msg.handsPublic === true;
  useNetStore.getState().setSpectateSettings(mode, handsPublic, msg.spectateCode ?? null);
  if (typeof window !== "undefined") {
    localStorage.setItem("grandumi_spectate_settings", JSON.stringify({ mode, handsPublic }));
  }
}

function sendChatDecorationExchangeRequest(
  action: ChatDecorationExchangeAction,
  payload: Pick<MsgChatDecorationExchange, "decorationId" | "slot" | "expectedPriceBerries"> = {},
) {
  const store = useNetStore.getState();
  if (store.chatDecorationExchange.pendingRequestId) return false;

  clearChatDecorationExchangeRequestTimer();
  chatDecorationExchangeRequestSequence += 1;
  const requestId = `chat-exchange-${Date.now().toString(36)}-${chatDecorationExchangeRequestSequence.toString(36)}`;
  store.beginChatDecorationExchangeRequest(action, requestId);
  const sent = NetManager.send({
    proto: "MsgChatDecorationExchange",
    action,
    requestId,
    ...payload,
  } as MsgChatDecorationExchange);
  if (!sent) {
    store.failChatDecorationExchangeRequest(
      requestId,
      "交易所请求发送失败，请确认网络已重连后重试",
    );
    return false;
  }

  const timer = setTimeout(() => {
    if (chatDecorationExchangeRequestTimer?.requestId !== requestId) return;
    chatDecorationExchangeRequestTimer = null;
    useNetStore.getState().failChatDecorationExchangeRequest(
      requestId,
      "交易所响应超时，请刷新确认权威余额后再操作",
    );
  }, CHAT_DECORATION_EXCHANGE_TIMEOUT_MS);
  chatDecorationExchangeRequestTimer = { requestId, timer };
  return requestId;
}

// ── 请求发送 ────────────────────────────────────────────────────────────
// 对应 C# HomeProtocol.cs 中的各 Request 静态方法

export const HomeRequest = {
  login(
    account: string,
    password?: string,
    resume = false,
    authTokenOverride?: string,
    intent?: MsgLogin["intent"],
  ) {
    return NetManager.send({
      proto: "MsgLogin",
      account,
      clientInstanceId: getClientInstanceId(),
      resume,
      ...(password === undefined
        ? { authToken: authTokenOverride ?? readAuthToken(account) }
        : { password }),
      ...(intent === undefined ? {} : { intent }),
    } as MsgLogin);
  },

  addAccount(id: string, password: string, name: string) {
    NetManager.send({
      proto: "MsgAddAccount",
      id,
      password,
      name,
    } as MsgAddAccount);
  },

  updatePassword(currentPassword: string, newPassword: string) {
    return NetManager.send({
      proto: "MsgUpdatePs",
      currentPassword,
      newPassword,
    } as MsgUpdatePs);
  },

  saveDeck(deck: SavedDeck) {
    return NetManager.send({ proto: "MsgSaveDeck", deck } as MsgSaveDeck);
  },

  deleteDeck(name: string) {
    return NetManager.send({ proto: "MsgDeleteDeck", name } as MsgDeleteDeck);
  },

  selectDeck(name: string | null) {
    return NetManager.send({ proto: "MsgSelectDeck", name } as MsgSelectDeck);
  },

  updateProfile(displayName: string, avatar: string) {
    return NetManager.send({ proto: "MsgUpdateProfile", displayName, avatar } as MsgUpdateProfile);
  },

  updateBattleReportSettings(showRankedBattleReports: boolean) {
    const request: MsgUpdateBattleReportSettings = { proto: "MsgUpdateBattleReportSettings", showRankedBattleReports };
    if (!NetManager.send(request)) {
      showMessage("保存滚动战报设置失败，请重试", "error");
    }
  },

  updateChampionTitle(leaderNumber: string) {
    return NetManager.send({ proto: "MsgUpdateChampionTitle", leaderNumber } as MsgUpdateChampionTitle);
  },

  updateCardBack(cardBackId: string) {
    return NetManager.send({ proto: "MsgUpdateCardBack", cardBackId } as MsgUpdateCardBack);
  },

  requestCardBackGallery(sortOrder: CardBackGallerySortOrder = "likesDesc", cursor?: string | null) {
    const store = useNetStore.getState();
    if (cursor && sortOrder !== store.cardBackGallerySortOrder) return false;
    store.setCardBackGallerySortOrder(sortOrder);
    if (cursor) store.setCardBackGalleryLoadingMore(true);
    else store.setCardBackGallery(null);
    const sent = NetManager.send({
      proto: "MsgCardBackGallery",
      cursor: cursor ?? null,
      pageSize: 40,
      sortOrder,
    } as MsgCardBackGallery);
    if (!sent && cursor) store.setCardBackGalleryLoadingMore(false);
    return sent;
  },

  uploadCardBack(name: string, mimeType: MsgUploadCardBack["mimeType"], imageBase64: string, sortOrder: CardBackGallerySortOrder) {
    return NetManager.send({ proto: "MsgUploadCardBack", name, mimeType, imageBase64, sortOrder } as MsgUploadCardBack);
  },

  toggleCardBackLike(cardBackId: string) {
    return NetManager.send({ proto: "MsgLikeCardBack", cardBackId } as MsgLikeCardBack);
  },

  deleteCardBack(cardBackId: string, sortOrder: CardBackGallerySortOrder) {
    return NetManager.send({ proto: "MsgDeleteCardBack", cardBackId, sortOrder } as MsgDeleteCardBack);
  },

  requestCardBackReviewQueue() {
    useNetStore.getState().setCardBackReviewQueue(null);
    return NetManager.send({ proto: "MsgCardBackReviewQueue" } as MsgCardBackReviewQueue);
  },

  reviewCardBack(cardBackId: string, approved: boolean, reason?: string) {
    return NetManager.send({ proto: "MsgReviewCardBack", cardBackId, approved, reason } as MsgReviewCardBack);
  },

  importDecks(decks: SavedDeck[]) {
    return NetManager.send({ proto: "MsgImportDecks", decks } as MsgImportDecks);
  },

  requestDeckPlaza(options: {
    page?: number;
    pageSize?: number;
    sort?: MsgDeckPlazaList["sort"];
    query?: string;
    color?: string;
    mineOnly?: boolean;
  } = {}) {
    useNetStore.getState().setDeckPlazaPage(null);
    return NetManager.send({ proto: "MsgDeckPlazaList", ...options } as MsgDeckPlazaList);
  },

  publishDeckPlaza(sourceDeckName: string, title: string, publicationId?: string) {
    return NetManager.send({
      proto: "MsgPublishDeckPlaza",
      sourceDeckName,
      title,
      publicationId,
    } as MsgPublishDeckPlaza);
  },

  toggleDeckPlazaLike(publicationId: string) {
    return NetManager.send({ proto: "MsgLikeDeckPlaza", publicationId } as MsgLikeDeckPlaza);
  },

  copyDeckPlaza(publicationId: string) {
    return NetManager.send({ proto: "MsgCopyDeckPlaza", publicationId } as MsgCopyDeckPlaza);
  },

  deleteDeckPlaza(publicationId: string) {
    return NetManager.send({ proto: "MsgDeleteDeckPlaza", publicationId } as MsgDeleteDeckPlaza);
  },

  forkPractice(replayId:string, tick:number) {
    const store = useNetStore.getState();
    if (store.matchState !== "idle" || !store.loggedIn) return false;
    const sent = NetManager.send({proto:"MsgEnterPractice",study:"fork",replayId,tick} as MsgBase);
    if (sent) store.setMatchState("submitting");
    return sent;
  },

  resumePractice() {
    const store = useNetStore.getState();
    if (store.matchState !== "idle") return false;
    const sent = NetManager.send({ proto: "MsgEnterPractice", study: "resume" } as MsgBase);
    if (sent) store.setMatchState("submitting");
    return sent;
  },

  enterPractice(deck: string, goFirst?: boolean, opponentDeck?: string) {
    const store = useNetStore.getState();
    if (store.matchState !== "idle") return true;
    const sent = NetManager.send({ proto: "MsgEnterPractice", deck, opponentDeck, goFirst } as MsgBase);
    if (sent) {
      store.setMatchState("submitting");
      void preloadDeckCards(deck).catch(() => {});
      if (opponentDeck) void preloadDeckCards(opponentDeck).catch(() => {});
    }
    return sent;
  },

  requestLobbyActivity() {
    return NetManager.send({ proto: "MsgLobbyActivity" });
  },

  enterMatch(deck: string, deckName?: string, queueKind: MatchQueueKind = "casualStandard") {
    const store = useNetStore.getState();
    if (store.matchState !== "idle") return true;
    store.setMatchState("submitting");
    const sent = NetManager.send({
      proto: "MsgEnterMatch",
      deck,
      deckName,
      queueKind,
    } as MsgEnterMatch);
    if (sent) {
      store.setMatchQueueKind(queueKind);
      store.setLastRankResult(null);
      cacheGameEntry("isBotMatch", "0");
      void preloadDeckCards(deck).catch(() => {});
    } else {
      store.setMatchState("idle");
    }
    return sent;
  },

  startSparring(deck: string, deckName: string, difficulty: NonNullable<MsgEnterBotMatch["difficulty"]>,
      timed: boolean, goFirst?: boolean, opponentDeck?: string, opponentDeckName?: string) {
    const store = useNetStore.getState();
    if (store.matchState !== "idle") return false;
    void preloadDeckCards(deck).catch(() => {});
    if (opponentDeck) void preloadDeckCards(opponentDeck).catch(() => {});
    cacheGameEntry("isBotMatch", "0");
    store.setMatchState("submitting");
    const sent = NetManager.send({
      proto: "MsgEnterBotMatch", deck, deckName, opponentDeck, opponentDeckName,
      goFirst: goFirst ?? Math.random() < 0.5, difficulty, timed,
    } as MsgEnterBotMatch);
    if (!sent) store.setMatchState("idle");
    return sent;
  },

  enterBotMatch(deck: string, goFirst: boolean = true, deckName?: string) {
    void preloadDeckCards(deck).catch(() => {});
    // AI 对战：标记本局为 Bot 房间，对战页据此显示测试辅助入口。
    if (typeof window !== "undefined") sessionStorage.setItem("isBotMatch", "1");
    return NetManager.send({
      proto: "MsgEnterBotMatch",
      deck,
      goFirst,
      deckName,
    } as MsgEnterBotMatch);
  },

  cancelMatch() {
    NetManager.send({
      proto: "MsgCancelMatch",
    } as MsgCancelMatch);
  },

  requestRankSnapshot(mode: RankedMode = "standard") {
    clearRankSnapshotRequestTimer(mode);
    const requestId = `rank-${mode}-${Date.now().toString(36)}-${(++rankSnapshotRequestSequence).toString(36)}`;
    const store = useNetStore.getState();
    store.beginRankSnapshotRequest(mode, requestId);
    const sent = NetManager.send({ proto: "MsgRankSnapshot", mode, requestId } as MsgRankSnapshot);
    if (!sent) {
      store.failRankSnapshotRequest(mode, requestId, "排位榜请求发送失败，请确认网络已重连后重试");
      return false;
    }
    const timer = setTimeout(() => {
      const pending = rankSnapshotRequestTimers[mode];
      if (!pending || pending.requestId !== requestId) return;
      delete rankSnapshotRequestTimers[mode];
      useNetStore.getState().failRankSnapshotRequest(
        mode,
        requestId,
        "排位榜加载超时，网络或服务器响应较慢，请重试",
      );
    }, RANK_SNAPSHOT_REQUEST_TIMEOUT_MS);
    rankSnapshotRequestTimers[mode] = { requestId, timer };
    return true;
  },

  requestChatDecorationExchangeSnapshot() {
    return sendChatDecorationExchangeRequest("snapshot");
  },

  purchaseChatDecoration(decorationId: string, expectedPriceBerries: number) {
    if (expectedPriceBerries !== CHAT_DECORATION_PURCHASE_PRICE_BERRIES) return false;
    return sendChatDecorationExchangeRequest("purchase", { decorationId, expectedPriceBerries });
  },

  equipChatDecoration(decorationId: string, slot: ChatDecorationSlot) {
    return sendChatDecorationExchangeRequest("equip", { decorationId, slot });
  },

  selectRankFaction(faction: RankFaction, resetRankProgress = false, mode: RankedMode = "standard") {
    return NetManager.send({
      proto: "MsgSelectRankFaction",
      faction,
      resetRankProgress,
      mode,
    } as MsgSelectRankFaction);
  },

  equipSeasonTitle(title: string | null) {
    const requestId = `season-title-${Date.now().toString(36)}-${(++rankSnapshotRequestSequence).toString(36)}`;
    return NetManager.send({ proto: "MsgEquipSeasonTitle", title, requestId } as MsgEquipSeasonTitle) ? requestId : null;
  },

  acknowledgeSeasonTitleNotice(id: string) {
    return NetManager.send({ proto: "MsgAckSeasonTitleNotice", id } as MsgAckSeasonTitleNotice);
  },

  createRoom(deck: string, deckName: string, hexMode = false, applyBanList = false) {
    if (typeof window !== "undefined") sessionStorage.setItem("isBotMatch", "0");
    const sent = NetManager.send({
      proto: "MsgCreateRoom",
      deck,
      deckName,
      hexMode,
      applyBanList,
    } as MsgCreateRoom);
    if (sent) armRoomRequestTimer();
    return sent;
  },

  joinRoom(roomCode: string, deck: string, deckName: string) {
    if (typeof window !== "undefined") sessionStorage.setItem("isBotMatch", "0");
    const sent = NetManager.send({
      proto: "MsgJoinRoom",
      roomCode,
      deck,
      deckName,
    } as MsgJoinRoom);
    if (sent) armRoomRequestTimer();
    return sent;
  },

  cancelRoom() {
    clearRoomRequestTimer();
    return NetManager.send({
      proto: "MsgCancelRoom",
    } as MsgCancelRoom);
  },

  sendChat(content: string, playerName: string) {
    NetManager.send({
      proto: "MsgChatMsg",
      type: 0,
      Name: playerName,
      Msg: content,
    } as MsgChatMsg);
  },

  sendGlobalAnnouncement(content: string) {
    return NetManager.send({
      proto: "MsgGlobalAnnouncement",
      content,
    } as MsgGlobalAnnouncement);
  },

  requestMaintenanceState() {
    return NetManager.send({ proto: "MsgMaintenanceState" } as MsgMaintenanceState);
  },

  setMaintenance(enabled: boolean) {
    return NetManager.send({ proto: "MsgSetMaintenance", enabled } as MsgSetMaintenance);
  },

  requestRulesetState() {
    return NetManager.send({ proto: "MsgRulesetState" } as MsgRulesetState);
  },

  activateRuleset(rulesetId: string) {
    return NetManager.send({ proto: "MsgActivateRuleset", rulesetId,
      expectedRelease: useNetStore.getState().rulesets.activeRulesetId, requestId: nextOperationsRequestId("card-release") } as MsgActivateRuleset);
  },

  requestAdminOperations() {
    return NetManager.send({ proto: "MsgAdminOperations" } as MsgAdminOperations);
  },

  requestAdminHexCatalog() {
    return NetManager.send({
      proto: "MsgAdminHexCatalog",
      action: "get",
      environment: "test",
      requestId: nextOperationsRequestId("hex-get"),
    } as MsgAdminHexCatalog);
  },

  saveAdminHexCatalog(
    environment: AdminDeploymentEnvironment,
    expectedDraftRevision: number,
    expectedActiveRevision: number,
    tiers: Array<{ id: number; tier: HexTierSnapshot }>,
  ) {
    return NetManager.send({
      proto: "MsgAdminHexCatalog",
      action: "save",
      environment,
      requestId: nextOperationsRequestId("hex-save"),
      expectedDraftRevision,
      expectedActiveRevision,
      tiers,
    } as MsgAdminHexCatalog);
  },

  publishAdminHexCatalog(
    environment: AdminDeploymentEnvironment,
    draftRevision: number,
    draftDigest: string,
    approval: { challengeId: string; confirmationToken: string },
  ) {
    return NetManager.send({
      proto: "MsgAdminHexCatalog",
      action: "publish",
      environment,
      requestId: nextOperationsRequestId("hex-publish"),
      draftRevision,
      draftDigest,
      challengeId: approval.challengeId,
      confirmationToken: approval.confirmationToken,
    } as MsgAdminHexCatalog);
  },

  deployLatest(
    environment: AdminDeploymentEnvironment,
    approval?: { challengeId: string; confirmationToken: string },
  ) {
    return NetManager.send({
      proto: "MsgAdminDeploy",
      environment,
      requestId: nextOperationsRequestId("deploy"),
      challengeId: approval?.challengeId,
      confirmationToken: approval?.confirmationToken,
    } as MsgAdminDeploy);
  },

  requestAdminApproval(
    operation: NonNullable<MsgAdminApproval["operation"]>,
    target: string,
  ) {
    useNetStore.getState().setAdminApproval(null);
    return NetManager.send({
      proto: "MsgAdminApproval",
      operation,
      target,
      requestId: nextOperationsRequestId("approval"),
    } as MsgAdminApproval);
  },

  requestOperationsCases(filters: Pick<MsgOperationsCases, "status" | "source" | "assignee" | "account"> = {}) {
    return NetManager.send({
      proto: "MsgOperationsCases",
      ...filters,
      requestId: nextOperationsRequestId("cases"),
      offset: 0,
      limit: 100,
    } as MsgOperationsCases);
  },

  requestOperationsCaseDetail(caseId: string) {
    return NetManager.send({
      proto: "MsgOperationsCaseDetail",
      caseId,
      requestId: nextOperationsRequestId("case"),
    } as MsgOperationsCaseDetail);
  },

  updateOperationsCase(
    caseId: string,
    toStatus: OperationsCaseStatus,
    values: { assignee?: string; disposition?: string; note?: string } = {},
  ) {
    return NetManager.send({
      proto: "MsgOperationsCaseUpdate",
      caseId,
      toStatus,
      ...values,
      requestId: nextOperationsRequestId("case-update"),
    } as MsgOperationsCaseUpdate);
  },

  appealOperationsCase(caseId: string, appealText: string) {
    return NetManager.send({
      proto: "MsgOperationsCaseAppeal",
      caseId,
      appealText,
      requestId: nextOperationsRequestId("appeal"),
    } as MsgOperationsCaseAppeal);
  },

  applyOperationsPenalty(
    caseId: string,
    account: string,
    kind: OperationsPenaltyKind,
    expiresAt: number,
    reason: string,
  ) {
    return NetManager.send({
      proto: "MsgOperationsPenalty",
      action: "apply",
      caseId,
      account,
      kind,
      expiresAt,
      reason,
      requestId: nextOperationsRequestId("penalty"),
    } as MsgOperationsPenalty);
  },

  revokeOperationsPenalty(penaltyId: string, reason: string) {
    return NetManager.send({
      proto: "MsgOperationsPenalty",
      action: "revoke",
      penaltyId,
      reason,
      requestId: nextOperationsRequestId("penalty-revoke"),
    } as MsgOperationsPenalty);
  },

  requestPrivilegedAudit() {
    return NetManager.send({
      proto: "MsgPrivilegedAudit",
      requestId: nextOperationsRequestId("audit"),
      offset: 0,
      limit: 200,
    } as MsgPrivilegedAudit);
  },

  requestConsistencyDoctor() {
    return NetManager.send({
      proto: "MsgConsistencyDoctor",
      action: "snapshot",
      requestId: nextOperationsRequestId("doctor"),
    } as MsgConsistencyDoctor);
  },

  repairConsistencyFinding(
    findingId: number,
    approval: { challengeId: string; confirmationToken: string },
  ) {
    return NetManager.send({
      proto: "MsgConsistencyDoctor",
      action: "repair",
      findingId,
      challengeId: approval.challengeId,
      confirmationToken: approval.confirmationToken,
      requestId: nextOperationsRequestId("doctor-repair"),
    } as MsgConsistencyDoctor);
  },

  searchAdminPlayers(query: string, searchBy: "player" | "qq" = "player") {
    useNetStore.getState().setAdminTemporaryPassword(null);
    return NetManager.send({ proto: "MsgAdminPlayerSearch", query, searchBy } as MsgAdminPlayerSearch);
  },

  renameAdminPlayer(targetAccount: string, displayName: string) {
    useNetStore.getState().setAdminTemporaryPassword(null);
    return NetManager.send({
      proto: "MsgAdminPlayerUpdate",
      action: "rename",
      targetAccount,
      displayName,
    } as MsgAdminPlayerUpdate);
  },

  resetAdminPlayerPassword(
    targetAccount: string,
    approval?: { challengeId: string; confirmationToken: string },
  ) {
    useNetStore.getState().setAdminTemporaryPassword(null);
    return NetManager.send({
      proto: "MsgAdminPlayerUpdate",
      action: "resetPassword",
      targetAccount,
      requestId: nextOperationsRequestId("password-reset"),
      challengeId: approval?.challengeId,
      confirmationToken: approval?.confirmationToken,
    } as MsgAdminPlayerUpdate);
  },

  setAdminPlayerQq(
    targetAccount: string,
    qq: string,
    expectedBindingRevision: number,
    requestId: string,
  ) {
    useNetStore.getState().setAdminTemporaryPassword(null);
    return NetManager.send({
      proto: "MsgAdminPlayerUpdate",
      action: "setQq",
      targetAccount,
      qq,
      expectedBindingRevision,
      requestId,
    } as MsgAdminPlayerUpdate);
  },

  unbindAdminPlayerQq(
    targetAccount: string,
    expectedBindingRevision: number,
    requestId: string,
  ) {
    useNetStore.getState().setAdminTemporaryPassword(null);
    return NetManager.send({
      proto: "MsgAdminPlayerUpdate",
      action: "unbindQq",
      targetAccount,
      expectedBindingRevision,
      requestId,
    } as MsgAdminPlayerUpdate);
  },

  requestPlayerList(offset = 0, limit = 200) {
    return NetManager.send({ proto: "MsgPlayerList", offset, limit } as MsgPlayerList);
  },

  requestFriendList() {
    return NetManager.send({ proto: "MsgFriendList" } as MsgFriendList);
  },

  searchFriends(query: string) {
    useNetStore.getState().setFriendSearchResults([]);
    return NetManager.send({ proto: "MsgFriendSearch", query } as MsgFriendSearch);
  },

  sendFriendRequest(toAccount: string) {
    return NetManager.send({ proto: "MsgFriendRequest", toAccount } as MsgFriendRequest);
  },

  sendOpponentFriendRequest() {
    return NetManager.send({ proto: "MsgFriendRequest", currentOpponent: true } as MsgFriendRequest);
  },

  respondFriendRequest(requestId: number, accept: boolean) {
    return NetManager.send({ proto: "MsgFriendRespond", requestId, accept } as MsgFriendRespond);
  },

  cancelFriendRequest(requestId: number) {
    return NetManager.send({ proto: "MsgFriendCancel", requestId } as MsgFriendCancel);
  },

  removeFriend(account: string) {
    return NetManager.send({ proto: "MsgFriendRemove", account } as MsgFriendRemove);
  },

  requestPlayerSafety() {
    return NetManager.send({ proto: "MsgPlayerSafety", action: "list" } as MsgPlayerSafety);
  },

  blockPlayer(targetAccount?: string, currentOpponent = false) {
    return NetManager.send({
      proto: "MsgPlayerSafety",
      action: "block",
      targetAccount,
      currentOpponent,
    } as MsgPlayerSafety);
  },

  unblockPlayer(targetAccount: string) {
    return NetManager.send({
      proto: "MsgPlayerSafety",
      action: "unblock",
      targetAccount,
    } as MsgPlayerSafety);
  },

  reportPlayer(
    description: string,
    category: MsgPlayerSafety["category"] = "harassment",
    targetAccount?: string,
    currentOpponent = false,
  ) {
    return NetManager.send({
      proto: "MsgPlayerSafety",
      action: "report",
      targetAccount,
      currentOpponent,
      category,
      description,
      requestId: nextOperationsRequestId("player-report"),
    } as MsgPlayerSafety);
  },

  requestHomeLeaderboard(): Promise<MsgLeaderLeaderboard | null> {
    if (pendingHomeLeaderboard) return pendingHomeLeaderboard.response;
    const id = nextLeaderStatsRequestId("home-leaderboard");
    let resolveResponse!: (value: MsgLeaderLeaderboard | null) => void;
    const response = new Promise<MsgLeaderLeaderboard | null>((resolve) => { resolveResponse = resolve; });
    const finish = (value: MsgLeaderLeaderboard | null) => {
      if (pendingHomeLeaderboard?.id !== id) return;
      clearTimeout(timeout);
      pendingHomeLeaderboard = null;
      resolveResponse(value);
    };
    const timeout = setTimeout(() => finish(null), 7000);
    pendingHomeLeaderboard = { id, response, finish };
    if (!NetManager.send({ proto: "MsgLeaderLeaderboard", period: "7d", filterTier: "all", requestId: id } as MsgLeaderLeaderboard)) finish(null);
    return response;
  },

  requestLeaderLeaderboard(period: LeaderboardPeriod, filterTier: LeaderFilterTier = "500") {
    const normalizedFilterTier = normalizeLeaderFilterTier(filterTier);
    const requestId = nextLeaderStatsRequestId("leaderboard");
    pendingLeaderLeaderboardRequestId = requestId;
    pendingLeaderMatchupMatrixRequestId = null;
    pendingLeaderMatchupRequestIds.clear();
    const store = useNetStore.getState();
    store.setLeaderLeaderboard(null);
    store.clearLeaderMatchups();
    store.setLeaderMatchupMatrix(null);
    return NetManager.send({
      proto: "MsgLeaderLeaderboard",
      period,
      filterTier: normalizedFilterTier,
      requestId,
    } as MsgLeaderLeaderboard);
  },

  requestLeaderChampion(leaderNumber: string) {
    const store = useNetStore.getState();
    store.setLeaderChampionQuery({
      proto: "MsgLeaderChampionQuery",
      leaderNumber,
    });
    const sent = NetManager.send({ proto: "MsgLeaderChampionQuery", leaderNumber } as MsgLeaderChampionQuery);
    if (!sent) store.setLeaderChampionQuery({
      proto: "MsgLeaderChampionQuery",
      leaderNumber,
      result: false,
      error: "网络未连接，请稍后再试。",
    });
    return sent;
  },

  requestLeaderMatchups(
    period: LeaderboardPeriod,
    leaderNumber: string,
    filterTier: LeaderFilterTier = "500",
  ) {
    const normalizedFilterTier = normalizeLeaderFilterTier(filterTier);
    const requestId = nextLeaderStatsRequestId("matchups");
    const key = `${leaderStatsResponseKey(period, normalizedFilterTier)}:${leaderNumber}`;
    pendingLeaderMatchupRequestIds.set(key, requestId);
    useNetStore.getState().setLeaderMatchups({
      proto: "MsgLeaderMatchups",
      period,
      filterTier: normalizedFilterTier,
      requestId,
      leaderNumber,
    });
    return NetManager.send({
      proto: "MsgLeaderMatchups",
      period,
      filterTier: normalizedFilterTier,
      requestId,
      leaderNumber,
    } as MsgLeaderMatchups);
  },

  requestLeaderMatchupMatrix(period: LeaderboardPeriod, filterTier: LeaderFilterTier = "500") {
    const normalizedFilterTier = normalizeLeaderFilterTier(filterTier);
    const requestId = nextLeaderStatsRequestId("matrix");
    pendingLeaderMatchupMatrixRequestId = requestId;
    useNetStore.getState().setLeaderMatchupMatrix({
      proto: "MsgLeaderMatchupMatrix",
      period,
      filterTier: normalizedFilterTier,
      requestId,
    });
    return NetManager.send({
      proto: "MsgLeaderMatchupMatrix",
      period,
      filterTier: normalizedFilterTier,
      requestId,
    } as MsgLeaderMatchupMatrix);
  },

  requestPlayerProfileStats(period: LeaderboardPeriod) {
    useNetStore.getState().setPlayerProfileStats(null);
    return NetManager.send({ proto: "MsgPlayerProfileStats", period } as MsgPlayerProfileStats);
  },

  requestCloudReplays(options: {
    requestId: string;
    opponent?: string;
    outcome?: CloudReplayOutcome;
    matchKind?: string;
    bookmarkedOnly?: boolean;
    from?: number;
    to?: number;
    offset?: number;
    limit?: number;
  }) {
    return NetManager.send({ proto: "MsgCloudReplayList", ...options } as MsgCloudReplayList);
  },

  loadCloudReplay(requestId: string, replayId: string, shareToken?: string) {
    return NetManager.send({
      proto: "MsgCloudReplayLoad",
      requestId,
      replayId,
      ...(shareToken ? { shareToken } : {}),
    } as MsgCloudReplayLoad);
  },

  bookmarkCloudReplay(requestId: string, replayId: string, bookmarked: boolean) {
    return NetManager.send({
      proto: "MsgCloudReplayBookmark",
      requestId,
      replayId,
      bookmarked,
    } as MsgCloudReplayBookmark);
  },

  shareCloudReplay(
    requestId: string,
    replayId: string,
    enabled: boolean,
    sharePolicy: CloudReplaySharePolicy,
  ) {
    return NetManager.send({
      proto: "MsgCloudReplayShare",
      requestId,
      replayId,
      enabled,
      sharePolicy,
    } as MsgCloudReplayShare);
  },

  deleteCloudReplay(requestId: string, replayId: string) {
    return NetManager.send({
      proto: "MsgCloudReplayDelete",
      requestId,
      replayId,
    } as MsgCloudReplayDelete);
  },

  invitePlayer(toAccount: string) {
    return NetManager.send({ proto: "MsgInvitePlayer", toAccount } as MsgInvitePlayer);
  },

  respondInvite(inviteId: string, accept: boolean) {
    if (accept && typeof window !== "undefined") sessionStorage.setItem("isBotMatch", "0");
    return NetManager.send({ proto: "MsgInviteResponse", inviteId, accept } as MsgInviteResponse);
  },

  friendlySelectDeck(deck: string, deckName: string) {
    if (typeof window !== "undefined") sessionStorage.setItem("isBotMatch", "0");
    return NetManager.send({ proto: "MsgFriendlySelectDeck", deck, deckName } as MsgFriendlySelectDeck);
  },

  friendlyReady(ready: boolean) {
    return NetManager.send({ proto: "MsgFriendlyReady", ready } as MsgFriendlyReady);
  },

  friendlyLeave() {
    return NetManager.send({ proto: "MsgFriendlyLeave" } as MsgFriendlyLeave);
  },

  /** 申请观战指定房间（观战者由后端注册，随后每帧收到脱敏快照） */
  spectateRoom(roomId: string, viewPlayerIndex: 0 | 1 = 0, spectateCode?: string, tournamentId?: string) {
    const normalizedRoomId = roomId.trim();
    if (!normalizedRoomId) {
      showMessage("请输入有效的房间 ID", "error");
      return false;
    }

    const netStore = useNetStore.getState();
    if (netStore.spectateState === "joining") return false;

    netStore.setSpectate("joining", normalizedRoomId, tournamentId ? tournamentHref(tournamentId) : "/home");
    const sent = NetManager.send({
      proto: "MsgSpectateRoom",
      roomId: normalizedRoomId,
      viewPlayerIndex,
      spectateCode: spectateCode?.trim(),
    } as MsgSpectateRoom);
    if (!sent) {
      netStore.setSpectate("idle");
      showMessage("网络未连接，无法进入观战", "error");
      return false;
    }

    clearSpectateRequestTimer();
    spectateRequestTimer = setTimeout(() => {
      const current = useNetStore.getState();
      if (current.spectateState !== "joining" || current.spectateRoomId !== normalizedRoomId) return;
      current.setSpectate("idle");
      showMessage("进入观战超时，请确认对局仍在进行后重试", "error");
    }, 8_000);
    return sent;
  },

  updateSpectateSettings(mode: SpectateMode, handsPublic: boolean, regenerateCode = false) {
    useNetStore.getState().setSpectateSettings(mode, handsPublic, mode === "password"
      ? useNetStore.getState().spectateCode
      : null);
    return NetManager.send({
      proto: "MsgUpdateSpectateSettings",
      mode,
      handsPublic,
      regenerateCode,
    } as MsgUpdateSpectateSettings);
  },

  /** 主动退出观战并立即清理客户端状态。 */
  leaveSpectate() {
    clearSpectateRequestTimer();
    const sent = NetManager.send({ proto: "MsgLeaveSpectate" } as MsgLeaveSpectate);
    useNetStore.getState().setSpectate("idle");
    return sent;
  },
};
