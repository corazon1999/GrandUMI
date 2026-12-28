import { eventBus, type ConnectionState } from "./eventBus";
import { EndpointPreferences } from "./endpointPreference";
import { createGameSocket, type GameSocket, type PathStats } from "./dualPathSocket";
import type { MsgBase, MsgGameState, MsgGameStateDelta, MsgLogin, MsgPing, MsgRequestState, MsgSecret } from "@/types/net";
import {
  DEFAULT_SESSION_REPLACED_NOTICE,
  SESSION_REPLACED_CLOSE_CODE,
} from "./sessionReplacement";

// 客户端版本号，与服务器 MsgSecret 握手时校验
export const CLIENT_VERSION = "0.999";

// WebSocket 服务器地址，通过环境变量配置
const DEFAULT_WS_URL = "ws://localhost:8080/ws";
const handshake: MsgSecret = {
  proto: "MsgSecret",
  vesion: CLIENT_VERSION,
  supportsFriendReceipt: true,
  supportsStateDelta: true,
  supportsOpeningPreparation: true,
};

interface StandbyConnection {
  socket: GameSocket;
  url: string;
  startedAt: number;
  purpose: "silence" | "latency" | "handshake";
  takeOverOnHandshake?: boolean;
  handshake?: { reply: MsgSecret; elapsedMs: number };
}

export interface NetworkDiagnostics {
  paths: PathStats[];
  endpointHost: string;
  connectionGeneration: number;
  handshakeMs: number | null;
  reconnectCount: number;
  endpointFailureCount: number;
  lastDisconnectReason: string | null;
  rttMs: number | null;
  rttP95Ms: number | null;
  parseMaxMs: number;
  handlerMaxMs: number;
  actionRoundTripMs: number | null;
  actionRoundTripP95Ms: number | null;
  maxMessageQueueDepth: number;
  stateDeltaEnabled: boolean;
  stateDeltaCount: number;
  fullStateCount: number;
}

interface PendingDisconnect {
  paths: PathStats[];
  paired: boolean;
  account: string;
  startedAt: number;
  disconnectReason: string;
  disconnectCode: number;
  disconnectHost: string;
  foreground: boolean;
  offline: boolean;
  retryFailures: number;
}

interface EndpointHealth {
  consecutiveFailures: number;
  totalFailures: number;
  circuitOpenUntil: number;
  lastSuccessAt: number;
}

class NetManagerClass {
  private ws: GameSocket | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private heartbeatDeadline: ReturnType<typeof setTimeout> | null = null;
  private warmupTimer: ReturnType<typeof setTimeout> | null = null;
  private standby: StandbyConnection | null = null;
  private probeTimeout: ReturnType<typeof setTimeout> | null = null;
  private nextProbeAt = 0;
  private nextWarmupAt = 0;
  private canSwitchForLatency: (() => boolean) | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectCountdownTimer: ReturnType<typeof setInterval> | null = null;
  private connectionTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
  private handshakeRaceTimer: ReturnType<typeof setTimeout> | null = null;
  private msgQueue: MsgBase[] = [];
  private isProcessing = false;
  private _state: ConnectionState = "disconnected";
  private url = DEFAULT_WS_URL;
  private endpoints = [DEFAULT_WS_URL];
  private endpointIndex = 0;
  private endpointFailuresInCycle = 0;
  private endpointHealth = new Map<string, EndpointHealth>();
  private endpointPreferences = new EndpointPreferences();
  private connectionStartedAt = 0;
  private handshakeMs: number | null = null;
  private reconnectCount = 0;
  private lastDisconnectReason: string | null = null;
  private authenticatedAccount: string | null = null;
  private pendingDisconnect: PendingDisconnect | null = null;
  private pathProbeEnabled = false;
  private rttReportedGeneration = 0;

  // 重连参数
  private reconnectAttempts = 0;
  private readonly RECONNECT_BASE_DELAY = 1500; // ms
  private readonly RECONNECT_MAX_DELAY = 5000; // 赛前房保留 30 秒，重试间隔不能膨胀到窗口之外
  private readonly HANDSHAKE_TIMEOUT_MS = 8_000;
  private readonly HANDSHAKE_RACE_MS = 3_000;
  private readonly LOGIN_RECOVERY_TIMEOUT_MS = 10_000;
  private readonly HEARTBEAT_INTERVAL_MS = 5_000;
  private readonly HEARTBEAT_TIMEOUT_MS = 8_000;
  private readonly STANDBY_LEAD_MS = 2_500;
  private readonly STANDBY_OVERLAP_MS = 3_000;
  private readonly RECOVERY_PROBE_COOLDOWN_MS = 120_000;
  private readonly SLOW_RTT_MS = 1_500;
  private readonly PROBE_RTT_MS = 350;
  private readonly FAST_RTT_MS = 500;
  private readonly CIRCUIT_FAILURE_THRESHOLD = 2;
  private readonly CIRCUIT_OPEN_MS = 45_000;
  /// 标记重连：握手完成后会自动触发 reconnected 事件，由 NetProvider 决定是否重新登录 + 请求状态
  private wasConnectedBefore = false;
  private manualClose = false;
  private socketGeneration = 0;
  private lossNotified = false;
  private lastHeartbeatAt = -Infinity;
  private pingSequence = 0;
  private pendingPings = new Map<string, number>();
  private rttSamples: number[] = [];
  private endpointRttSamples: number[] = [];
  private actionLatencySamples: number[] = [];
  private unsentActionSamples: number[] = [];
  private lastDiagnosticsAt = 0;
  private parseMaxMs = 0;
  private handlerMaxMs = 0;
  private maxMessageQueueDepth = 0;
  private stateBaseline: MsgGameState | null = null;
  private deltaResyncRequested = false;
  private resyncTimer: ReturnType<typeof setTimeout> | null = null;
  private stateDeltaEnabled = false;
  private stateDeltaCount = 0;
  private fullStateCount = 0;

  get state(): ConnectionState {
    return this._state;
  }

  get isConnected(): boolean {
    return this._state === "connected";
  }

  get isHandshaking(): boolean {
    return this._state === "handshaking";
  }

  /** 由对局层判断是否正处在可恢复的空闲阶段。默认禁止仅因高延迟主动切换。 */
  setLatencySwitchGuard(guard: (() => boolean) | null) {
    this.canSwitchForLatency = guard;
  }

  getDiagnostics(): NetworkDiagnostics {
    const health = this.getEndpointHealth(this.url);
    return {
      paths: this.pathProbeEnabled ? this.ws?.pathStats?.() ?? [] : [],
      endpointHost: endpointHost(this.url),
      connectionGeneration: this.socketGeneration,
      handshakeMs: this.handshakeMs,
      reconnectCount: this.reconnectCount,
      endpointFailureCount: health.totalFailures,
      lastDisconnectReason: this.lastDisconnectReason,
      rttMs: this.rttSamples.at(-1) ?? null,
      rttP95Ms: percentile(this.rttSamples, 0.95),
      parseMaxMs: this.parseMaxMs,
      handlerMaxMs: this.handlerMaxMs,
      actionRoundTripMs: this.actionLatencySamples.at(-1) ?? null,
      actionRoundTripP95Ms: percentile(this.actionLatencySamples, 0.95),
      maxMessageQueueDepth: this.maxMessageQueueDepth,
      stateDeltaEnabled: this.stateDeltaEnabled,
      stateDeltaCount: this.stateDeltaCount,
      fullStateCount: this.fullStateCount,
    };
  }

  recordActionLatency(elapsedMs: number) {
    pushBounded(this.actionLatencySamples, elapsedMs);
    pushBounded(this.unsentActionSamples, elapsedMs);
  }

  /** 新对局开始时丢弃上一局的增量快照基线，等待服务端首份完整状态。 */
  resetGameStateBaseline() {
    this.stateBaseline = null;
    this.finishResync();
  }

  private finishResync() {
    if (this.resyncTimer !== null) clearTimeout(this.resyncTimer);
    this.resyncTimer = null;
    this.deltaResyncRequested = false;
  }

  // 心跳只能证明连接存活，不能证明牌桌已经恢复。每个连接只保留一条恢复链。
  private requestFullState(socket: GameSocket, attempt = 0) {
    if (this.ws !== socket) return;
    if (attempt >= 4) {
      this.failOver(socket, 4003, "对局完整状态恢复超时");
      return;
    }
    this.deltaResyncRequested = true;
    const sent = this.sendOn(socket, { proto: "MsgRequestState" } as MsgRequestState);
    if (!this.deltaResyncRequested || this.ws !== socket) return;
    this.resyncTimer = setTimeout(() => {
      this.resyncTimer = null;
      if (this.deltaResyncRequested) this.requestFullState(socket, attempt + 1);
    }, Math.min(6000, (sent ? 1500 : 500) * 2 ** attempt));
  }

  recoverPendingAction() {
    if (this.ws && !this.deltaResyncRequested) this.requestFullState(this.ws);
  }

  connect(url: string | readonly string[] = DEFAULT_WS_URL) {
    if (["connecting", "handshaking", "connected", "reconnecting", "recovering"].includes(this._state)) {
      return;
    }
    this.endpoints = this.rankEndpoints(normalizeEndpoints(url));
    this.endpointIndex = 0;
    this.endpointFailuresInCycle = 0;
    this.url = this.endpoints[0];
    this.manualClose = false;
    this.reconnectAttempts = 0;
    this.clearTimers();
    this.openSocket(this.url);
  }

  /**
   * 跳过当前等待并立即换一条线路重试。
   * 用于浏览器恢复联网以及玩家主动重试；旧连接通过 generation 失效，
   * 它随后触发的 close/error 不会再启动第二套重连计时器。
   */
  retryNow(url?: string | readonly string[]) {
    const socketUsable = this.ws?.readyState === WebSocket.OPEN;
    if (socketUsable && this._state === "connected") return;
    this.restartConnectionNow(url, "立即切换线路重连");
  }

  /**
   * 操作发送失败说明连接状态与真实 WebSocket 已不一致，不能继续停留在“已连接”。
   * 此入口强制废弃旧 generation，并只启动一套新的恢复流程。
   */
  recoverAfterSendFailure(url?: string | readonly string[]) {
    if (["connecting", "handshaking", "reconnecting", "recovering"].includes(this._state)) return;
    this.restartConnectionNow(url, "操作发送失败，立即切换线路重连");
  }

  private restartConnectionNow(
    url: string | readonly string[] | undefined,
    closeReason: string,
  ) {
    if (url !== undefined) this.endpoints = this.rankEndpoints(normalizeEndpoints(url));
    this.endpointIndex = this.endpoints.indexOf(this.url);

    this.clearTimers();
    const socket = this.ws;
    this.ws = null;
    this.socketGeneration++;
    this.resetGameStateBaseline();
    this.pendingPings.clear();
    this.recordDisconnect(closeReason, 4002, socket);
    this.notifyConnectionLoss();
    try {
      socket?.close(4002, closeReason);
    } catch {
      // 浏览器可能已经回收异常连接；继续建立新连接即可。
    }

    this.manualClose = false;
    this.endpointFailuresInCycle = 0;
    this.endpointIndex = (this.endpointIndex + 1) % this.endpoints.length;
    this.url = this.endpoints[this.endpointIndex];
    this.openSocket(this.url);
  }

  private openSocket(url: string) {
    const isReconnectAttempt = this.wasConnectedBefore || this.reconnectAttempts > 0;
    this.setState(isReconnectAttempt ? "reconnecting" : "connecting");

    const generation = ++this.socketGeneration;
    const standby = this.takeStandby(url);
    this.connectionStartedAt = standby?.startedAt ?? now();
    this.resetConnectionMeasurements();
    let socket: GameSocket;

    try {
      socket = standby?.socket ?? createGameSocket(url, this.endpoints);
      this.ws = socket;
    } catch {
      this.onConnectionFailed();
      return;
    }

    this.startConnectionTimeout(socket, generation, "handshake");

    socket.onpaired = () => {
      if (this.isCurrentSocket(socket, generation)) this.scheduleHeartbeatDeadline(socket);
    };

    socket.onopen = () => {
      if (!this.isCurrentSocket(socket, generation)) return;
      if (!isReconnectAttempt) this.setState("handshaking");
      // 连接后立即发送握手消息（对应 C# ConnectCallback 中的 SecretRequest）
      this.sendOn(socket, handshake);
    };

    socket.onclose = (event) => {
      if (!this.isCurrentSocket(socket, generation)) return;
      this.ws = null;
      this.clearConnectionTimeout();
      this.stopHeartbeat();
      this.resetGameStateBaseline();
      this.pendingPings.clear();
      if (event.code === SESSION_REPLACED_CLOSE_CODE) {
        this.lastDisconnectReason = `WebSocket ${event.code}`;
        this.stopForSessionReplacement(event.reason);
        return;
      }
      if (this.manualClose) {
        this.setState("disconnected");
        return;
      }

      // 关闭帧原文由对端提供，诊断中只保留关闭码。
      this.recordDisconnect("连接关闭", event.code, socket);
      this.notifyConnectionLoss();
      this.onConnectionFailed();
    };

    socket.onerror = () => {
      if (!this.isCurrentSocket(socket, generation)) return;
      eventBus.emit("connectFail");
    };

    socket.onmessage = (e: MessageEvent<string>) => {
      if (!this.isCurrentSocket(socket, generation)) return;
      if (socket.activeUrl && socket.activeUrl !== this.url) {
        this.url = socket.activeUrl;
        this.endpointIndex = this.endpoints.indexOf(this.url);
        this.endpointRttSamples = [];
      }
      let stage = "解析";
      const parseStartedAt = now();
      try {
        let msg = JSON.parse(e.data) as MsgBase;
        const parseElapsed = now() - parseStartedAt;
        this.parseMaxMs = Math.max(this.parseMaxMs, parseElapsed);
        if (parseElapsed >= 8) {
          console.info(`[延迟] WebSocket JSON 解析 ${parseElapsed.toFixed(1)}ms，字节=${e.data.length}`);
        }

        stage = "还原快照";
        if (msg.proto === "MsgGameStateDelta") {
          const materialized = this.materializeStateDelta(socket, msg as MsgGameStateDelta);
          if (!materialized) return;
          msg = materialized;
          this.stateDeltaCount++;
        } else if (msg.proto === "MsgGameState") {
          const full = msg as MsgGameState;
          const base = this.stateBaseline;
          if (base && !full.practice && base.roomId === full.roomId &&
              base.cinematic?.matchId === full.cinematic?.matchId && full.tick < base.tick) return;
          this.stateBaseline = full;
          this.finishResync();
          this.fullStateCount++;
        }
        if (msg.proto === "MsgGameState") {
          const game = msg as MsgGameState;
          socket.setPlaying?.(game.viewerKind === "player" && !game.isGameOver && !game.practice);
        } else if (msg.proto === "MsgDuelOver") socket.setPlaying?.(false);
        stage = "分发";
        this.onMessage(msg);
      } catch {
        console.warn("[NetManager] 消息处理失败", { stage, length: e.data.length });
      }
    };

    // 预连接只缓存握手回包。接管后才允许正常分发，沿用原有登录和房间恢复流程。
    if (!isReconnectAttempt && standby?.socket.readyState === WebSocket.OPEN) this.setState("handshaking");
    if (standby?.handshake) this.onMessage(standby.handshake.reply, standby.handshake.elapsedMs);
  }

  private onMessage(msg: MsgBase, handshakeMs?: number) {
    if (msg.proto === "MsgSessionReplaced") {
      this.stopForSessionReplacement(
        (msg as { reason?: string; logStr?: string }).reason
          ?? (msg as { logStr?: string }).logStr,
      );
      return;
    }

    // 心跳回包：直接处理，不入队
    if (msg.proto === "MsgPing") {
      this.receiveHeartbeat(msg as MsgPing);
      return;
    }

    // 握手回包：更新状态后继续分发
    if (msg.proto === "MsgSecret") {
      if (this._state === "handshaking" || this._state === "reconnecting") {
        if ((msg as MsgSecret).result === false) {
          eventBus.emit("message", msg);
          if (this.ws) this.failOver(this.ws, 4004, "服务器拒绝协议握手");
          return;
        }
        this.clearConnectionTimeout();
        if (this.standby?.purpose === "handshake") this.discardStandby();
        this.endpointFailuresInCycle = 0;
        const isReconnect = this.wasConnectedBefore;
        this.handshakeMs = handshakeMs ?? Math.max(0, now() - this.connectionStartedAt);
        this.markEndpointSuccess(this.url);
        if (isReconnect) this.reconnectCount++;
        this.reconnectAttempts = 0;
        this.wasConnectedBefore = true;
        this.lossNotified = false;
        this.stateDeltaEnabled = Boolean((msg as { stateDeltaEnabled?: boolean }).stateDeltaEnabled);
        this.pathProbeEnabled = (msg as MsgSecret).pathProbeEnabled === true;
        if (!this.startHeartbeat()) return;
        this.setState(isReconnect ? "recovering" : "connected");
        eventBus.emit("connectSucc");
        if (isReconnect) eventBus.emit("reconnected");
        this.reportNetworkDiagnostics();
      }
    }

    if (msg.proto === "MsgLogin" && (msg as MsgLogin).result === true) {
      this.authenticatedAccount = (msg as MsgLogin).account || null;
      if (this.pendingDisconnect && this.pendingDisconnect.account !== this.authenticatedAccount)
        this.pendingDisconnect = null;
      // 刚从故障中恢复时，暂缓为了降低延迟而再次重登。真正失联仍可立即换线。
      if (this.pendingDisconnect && this.pendingDisconnect.disconnectCode !== 4005)
        this.nextProbeAt = now() + this.RECOVERY_PROBE_COOLDOWN_MS;
      if (this.pendingDisconnect) this.reportNetworkDiagnostics();
    }

    // 所有消息（含 MsgSecret）推入队列分发给协议处理器
    this.msgQueue.push(msg);
    this.maxMessageQueueDepth = Math.max(this.maxMessageQueueDepth, this.msgQueue.length);
    this.flushQueue();
  }

  private flushQueue() {
    if (this.isProcessing) return;
    this.isProcessing = true;
    while (this.msgQueue.length > 0) {
      const batch = this.msgQueue;
      this.msgQueue = [];
      for (const msg of batch) {
        const handlerStartedAt = now();
        try {
          eventBus.emit("message", msg);
        } catch {
          console.warn("[NetManager] 消息分发失败");
        } finally {
          const elapsed = now() - handlerStartedAt;
          this.handlerMaxMs = Math.max(this.handlerMaxMs, elapsed);
          if (elapsed >= 16) console.info(`[延迟] 协议处理 ${msg.proto} ${elapsed.toFixed(1)}ms`);
        }
      }
    }
    this.isProcessing = false;
  }

  // 发送消息（已连接或握手中均可发送）
  send(msg: MsgBase) {
    if (this.ws?.readyState !== WebSocket.OPEN) {
      console.warn("[NetManager] 发送失败，未连接:", msg.proto);
      return false;
    }
    return this.sendOn(this.ws, msg);
  }

  private sendOn(socket: GameSocket, msg: MsgBase) {
    try {
      socket.send(JSON.stringify(msg));
      return true;
    } catch {
      console.warn("[NetManager] 发送异常:", msg.proto);
      return false;
    }
  }

  startLoginRecovery() {
    const socket = this.ws;
    if (socket?.readyState !== WebSocket.OPEN) return;
    this.setState("recovering");
    this.startConnectionTimeout(socket, this.socketGeneration, "login");
  }

  finishRecovery() {
    if (this._state !== "recovering") return;
    this.clearConnectionTimeout();
    this.setState("connected");
  }

  /** 后台定时器可能被冻结，跨越后台的心跳不能用于判定失联或评估线路。 */
  handleBackground() {
    this.ws?.resetProbes?.();
    this.clearHeartbeatDeadline();
    this.discardStandby();
    this.pendingPings.clear();
    this.endpointRttSamples = [];
    this.lastHeartbeatAt = -Infinity;
  }

  /** 恢复时用新心跳验证旧连接，合并连续的联网、可见性和页面显示事件。 */
  handleForegroundResume(url?: string | readonly string[]) {
    if (this.manualClose || this._state === "disconnected") return;
    if (url !== undefined) {
      this.endpoints = this.rankEndpoints(normalizeEndpoints(url));
      this.endpointIndex = this.endpoints.indexOf(this.url);
      if (this.standby && !this.endpoints.includes(this.standby.url)) this.discardStandby();
    }
    const socket = this.ws;
    if (socket && socket.readyState <= WebSocket.OPEN) {
      if (this.lastHeartbeatAt === -Infinity) socket.resetProbes?.();
      if (this.isConnected && socket.readyState === WebSocket.OPEN) this.sendHeartbeat(socket);
      return;
    }
    if (this.reconnectTimer !== null) {
      this.clearReconnectTimers();
      if (this.endpointIndex < 0) this.endpointIndex = 0;
      this.url = this.endpoints[this.endpointIndex];
      this.openSocket(this.url);
      return;
    }
    this.retryNow(this.endpoints);
  }

  disconnect() {
    this.authenticatedAccount = null;
    this.pendingDisconnect = null;
    this.clearTimers();
    this.manualClose = true;
    this.reconnectAttempts = 0;
    this.endpointFailuresInCycle = 0;
    this.wasConnectedBefore = false;
    const socket = this.ws;
    this.ws = null;
    this.socketGeneration++;
    this.resetGameStateBaseline();
    this.pendingPings.clear();
    socket?.close(1000, "主动断开");
    this.setState("disconnected");
  }

  private stopForSessionReplacement(reason?: string | null) {
    this.authenticatedAccount = null;
    this.pendingDisconnect = null;
    const notice = reason?.trim() || DEFAULT_SESSION_REPLACED_NOTICE;
    this.clearTimers();
    this.manualClose = true;
    this.reconnectAttempts = 0;
    this.endpointFailuresInCycle = 0;
    this.wasConnectedBefore = false;
    const socket = this.ws;
    this.ws = null;
    this.socketGeneration++;
    this.resetGameStateBaseline();
    this.pendingPings.clear();
    try { socket?.close(1000, "会话已被新登录替代"); } catch { /* 关闭帧可能已经由服务端发出。 */ }
    this.setState("disconnected");
    eventBus.emit("sessionReplaced", { reason: notice });
  }

  private onConnectionFailed() {
    this.markEndpointFailure(this.url);
    eventBus.emit("connectFail");
    // 恢复时已轮到最后一个入口，仍应接管先完成握手的连接，不能把它丢弃后再退避。
    const ready = this.standby?.purpose === "handshake" && this.standby.handshake
      && this.standby.socket.readyState === WebSocket.OPEN;
    if (ready || this.endpointFailuresInCycle < this.endpoints.length - 1) {
      this.endpointFailuresInCycle++;
      this.endpointIndex = this.findNextEndpointIndex();
      this.url = this.endpoints[this.endpointIndex];
      console.warn(`[NetManager] 当前线路不可用，切换备用线路：${this.url}`);
      this.openSocket(this.url);
      return;
    }

    this.endpointFailuresInCycle = 0;
    this.endpointIndex = this.findNextEndpointIndex();
    this.url = this.endpoints[this.endpointIndex];
    this.discardStandby();
    this.scheduleReconnect();
  }

  private recordDisconnect(reason: string, code: number, socket: GameSocket | null) {
    this.lastDisconnectReason = reason === "连接关闭" ? `WebSocket ${code}` : reason;
    // 同一次掉线后握手、登录可能反复失败，保留首次失联的线路和原因。
    if (this.pendingDisconnect) {
      this.pendingDisconnect.retryFailures++;
    } else if (this.authenticatedAccount) {
      this.pendingDisconnect = {
        paths: this.pathProbeEnabled ? socket?.pathStats?.() ?? [] : [],
        paired: socket?.paired === true,
        account: this.authenticatedAccount,
        startedAt: now(),
        disconnectReason: reason,
        disconnectCode: code,
        disconnectHost: endpointHost(this.url),
        foreground: isForeground(),
        offline: typeof navigator !== "undefined" && navigator.onLine === false,
        retryFailures: 0,
      };
    }
    this.authenticatedAccount = null;
  }

  private notifyConnectionLoss() {
    if (this.wasConnectedBefore && !this.lossNotified) {
      this.lossNotified = true;
      eventBus.emit("close");
    }
  }

  private startConnectionTimeout(socket: GameSocket, generation: number, phase: "handshake" | "login") {
    this.clearConnectionTimeout();
    const waitingForLogin = phase === "login";
    // 接管预连接时，握手预算包含已经等待的时间。
    const timeoutMs = waitingForLogin ? this.LOGIN_RECOVERY_TIMEOUT_MS
      : Math.max(0, this.HANDSHAKE_TIMEOUT_MS - (now() - this.connectionStartedAt));
    const reason = waitingForLogin ? "恢复登录超时" : "连接握手超时";
    // 首次前台恢复不必串行等完整个备用入口超时。只并行握手，不重复登录。
    const firstRecovery = this.pendingDisconnect?.foreground && this.pendingDisconnect.retryFailures === 0;
    if (!waitingForLogin && this.endpoints.length > 1 && (this.endpointFailuresInCycle === 0 || firstRecovery)) {
      this.handshakeRaceTimer = setTimeout(() => {
        if (this.isCurrentSocket(socket, generation) && isForeground()) this.prepareStandby("handshake");
      }, this.HANDSHAKE_RACE_MS);
    }
    this.connectionTimeoutTimer = setTimeout(() => {
      if (!this.isCurrentSocket(socket, generation)) return;
      this.failOver(socket, waitingForLogin ? 4004 : 4001, reason);
    }, timeoutMs);
  }

  private failOver(socket: GameSocket, code: number, reason: string) {
    if (this.ws !== socket) return;
    console.warn(`[NetManager] ${reason}，准备切换线路：${this.url}`);
    // 先脱离旧连接，网络中断时浏览器可能迟迟收不到关闭回执。
    this.ws = null;
    this.socketGeneration++;
    this.clearConnectionTimeout();
    this.stopHeartbeat();
    this.resetGameStateBaseline();
    this.pendingPings.clear();
    this.recordDisconnect(reason, code, socket);
    this.notifyConnectionLoss();
    try {
      // 已经握手的备用线路可以立即发送原账号恢复请求，尽量缩短服务端感知的离线时间。
      this.onConnectionFailed();
    } finally {
      try { socket.close(code, reason); } catch { /* 浏览器可能已经回收异常连接。 */ }
    }
  }

  private scheduleReconnect() {
    this.clearReconnectTimers();
    // 持续重试并封顶间隔，避免网络在房间宽限期内恢复后，客户端却因长退避或停止重试而必须刷新。
    const baseDelay = Math.min(
      this.RECONNECT_BASE_DELAY * Math.pow(2, Math.min(this.reconnectAttempts, 8)),
      this.RECONNECT_MAX_DELAY,
    );
    // 加入抖动，避免入口短暂恢复时大量玩家在同一毫秒重连形成惊群。
    const delay = Math.round(baseDelay * (0.75 + Math.random() * 0.5));
    this.reconnectAttempts++;
    console.log(`[NetManager] ${delay / 1000}s 后尝试第 ${this.reconnectAttempts} 次重连`);
    this.setState("reconnecting");
    eventBus.emit("reconnectCountdown", Math.ceil(delay / 1000));

    let remaining = Math.ceil(delay / 1000);
    this.reconnectCountdownTimer = setInterval(() => {
      remaining = Math.max(0, remaining - 1);
      eventBus.emit("reconnectCountdown", remaining);
    }, 1000);

    this.reconnectTimer = setTimeout(() => {
      this.clearReconnectTimers();
      this.openSocket(this.url);
    }, delay);
  }

  private startHeartbeat() {
    this.stopHeartbeat();
    const socket = this.ws;
    if (!socket) return false;
    this.pingTimer = setInterval(() => this.sendHeartbeat(socket), this.HEARTBEAT_INTERVAL_MS);
    this.sendHeartbeat(socket);
    return this.ws === socket;
  }

  private sendHeartbeat(socket: GameSocket) {
    if (this.ws !== socket || socket.readyState !== WebSocket.OPEN) return;
    const sentAt = now();
    if (sentAt - this.lastHeartbeatAt < 2_000) return;
    const id = `${this.socketGeneration}-${++this.pingSequence}`;
    if (!this.sendOn(socket, { proto: "MsgPing", id } as MsgPing)) {
      this.failOver(socket, 4000, "心跳发送失败");
      return;
    }
    // 后台仍保活，但不把浏览器节流时间计入线路延迟。
    if (!isForeground()) return;
    if (this.pathProbeEnabled) socket.probePaths?.(id);
    this.lastHeartbeatAt = sentAt;
    this.pendingPings.set(id, sentAt);
    if (this.pendingPings.size === 1) this.scheduleHeartbeatDeadline(socket);
  }

  private receiveHeartbeat({ id }: MsgPing) {
    const socket = this.ws;
    if (!socket || !id) return;
    const startedAt = this.pendingPings.get(id);
    if (startedAt === undefined) return;
    // 新心跳已经往返，之前漏回的心跳也不再代表失联。
    for (const pendingId of this.pendingPings.keys()) {
      this.pendingPings.delete(pendingId);
      if (pendingId === id) break;
    }
    if (this.standby?.purpose === "silence") this.discardStandby();
    this.scheduleHeartbeatDeadline(socket);
    if (!isForeground()) return;
    const rtt = now() - startedAt;
    pushBounded(this.rttSamples, rtt);
    pushBounded(this.endpointRttSamples, rtt, 5);
    if (!socket.protecting)
      this.endpointPreferences.recordRtt(this.url, percentile(this.endpointRttSamples, 0.5) ?? rtt);
    const hasNewSamples = socket.protecting || this.unsentActionSamples.length > 0 || rtt >= this.SLOW_RTT_MS;
    if (this.rttReportedGeneration !== this.socketGeneration
      || (hasNewSamples && now() - this.lastDiagnosticsAt >= 60_000)) {
      this.rttReportedGeneration = this.socketGeneration;
      this.reportNetworkDiagnostics();
    }
    if (rtt >= 80) console.info(`[延迟] WebSocket RTT ${rtt.toFixed(1)}ms`);
    if (now() >= this.nextProbeAt && this.shouldProbeLatency()) this.prepareStandby("latency");
  }

  private scheduleHeartbeatDeadline(socket: GameSocket) {
    this.clearHeartbeatDeadline();
    const oldest = this.pendingPings.values().next().value;
    if (oldest === undefined || !isForeground()) return;
    // 高延迟下若第一包丢了，下一次心跳只有三秒可用。给它留出最近一次实测往返和一秒抖动，
    // 最多多等一个心跳间隔。截止时刻仍从最早未回包计时，持续失联无法无限续期。
    // 单次迟到不改变超时策略。首次采样使用本连接的握手耗时交叉判断。
    const lastRtt = Math.min(this.endpointRttSamples.at(-1) ?? 0,
      this.endpointRttSamples.at(-2) ?? this.handshakeMs ?? 0);
    // 双路同时静默时给第二轮心跳留出机会，仍从最早未回包计时。
    const timeout = Math.min(this.HEARTBEAT_TIMEOUT_MS + this.HEARTBEAT_INTERVAL_MS,
      Math.max(socket.paired ? 10_000 : this.HEARTBEAT_TIMEOUT_MS, this.HEARTBEAT_INTERVAL_MS + lastRtt + 1_000));
    const remaining = timeout - (now() - oldest);
    const established = this.isConnected && !!this.authenticatedAccount && this.endpointRttSamples.length > 0;
    if (this.endpoints.length > 1 && remaining > 0) {
      // 已登录且有心跳记录时提前试连，给跨线路握手留足时间。
      const lead = established || socket.paired ? this.HEARTBEAT_INTERVAL_MS : this.STANDBY_LEAD_MS;
      this.warmupTimer = setTimeout(() => {
        if (this.ws === socket && isForeground() && (socket.paired || now() >= this.nextWarmupAt))
          this.prepareStandby("silence");
      }, Math.max(0, remaining - lead));
    }
    this.heartbeatDeadline = setTimeout(() => {
      if (this.ws !== socket || !isForeground()) return;
      const standby = this.standby;
      if ((established || socket.paired) && standby?.purpose === "silence" && !standby.handshake
          && standby.socket.readyState <= WebSocket.OPEN) {
        // 两线一起卡顿时保留旧会话，原心跳先到就取消探测，备用先完成则立即接管。
        const extra = oldest + timeout + this.STANDBY_OVERLAP_MS - now();
        if (extra > 0) {
          standby.takeOverOnHandshake = true;
          this.heartbeatDeadline = setTimeout(() => {
            if (this.ws === socket && isForeground()) this.failOver(socket, 4000, "心跳超时");
          }, extra);
          return;
        }
      }
      this.failOver(socket, 4000, "心跳超时");
    }, Math.max(0, remaining));
  }

  private clearHeartbeatDeadline() {
    if (this.heartbeatDeadline !== null) clearTimeout(this.heartbeatDeadline);
    if (this.warmupTimer !== null) clearTimeout(this.warmupTimer);
    this.heartbeatDeadline = this.warmupTimer = null;
  }

  private shouldProbeLatency(): boolean {
    return !this.ws?.protecting && this.endpoints.length > 1 && this.isConnected && isForeground() && !this.deltaResyncRequested
      && this.endpointRttSamples.length >= 3
      && this.endpointRttSamples.slice(-3).every(rtt => rtt >= this.PROBE_RTT_MS)
      && this.canSwitchForLatency?.() === true;
  }

  private prepareStandby(purpose: StandbyConnection["purpose"]) {
    if ((this.ws?.paired && purpose !== "silence") || this.standby || this.endpoints.length < 2) return;
    const url = this.endpoints[this.findNextEndpointIndex()];
    if (url === this.url || this.getEndpointHealth(url).circuitOpenUntil > Date.now()) return;
    const startedAt = now();
    // 连续慢回包时，限制探测次数，避免重复建连进一步占用弱网带宽。
    if (purpose === "latency") this.nextProbeAt = startedAt + 60_000;
    else if (purpose === "silence") this.nextWarmupAt = startedAt + 30_000;
    let socket: GameSocket;
    try { socket = createGameSocket(url, this.endpoints); } catch { return; }
    const standby: StandbyConnection = { socket, url, startedAt, purpose };
    this.standby = standby;
    const cancel = () => {
      if (this.standby === standby) this.discardStandby();
    };
    socket.onclose = socket.onerror = cancel;
    socket.onopen = () => {
      if (this.standby === standby && !this.sendOn(socket, handshake)) cancel();
    };

    // 探测阶段不分发业务消息，不发送凭据。无回包时的预连接由原心跳截止时间管理。
    if (purpose === "latency") this.probeTimeout = setTimeout(cancel, 4_000);
    let count = 0;
    let pingAt = 0;
    socket.onmessage = event => {
      if (this.standby !== standby) return;
      let msg: MsgSecret | MsgPing;
      try { msg = JSON.parse(event.data); } catch { cancel(); return; }
      if (msg?.proto === "MsgSecret" && !standby.handshake) {
        if (msg.result !== true) return cancel();
        standby.handshake = { reply: msg, elapsedMs: now() - startedAt };
        if (purpose === "silence") {
          if (standby.takeOverOnHandshake && this.ws && isForeground()
            && this.endpoints[this.findNextEndpointIndex()] === url)
            this.failOver(this.ws, 4000, "心跳超时");
          return;
        }
        if (purpose === "handshake") {
          const current = this.ws;
          if (!current || !isForeground() || this.endpoints[this.findNextEndpointIndex()] !== url
            || !["connecting", "handshaking", "reconnecting"].includes(this._state)) return cancel();
          // 仅接管已完成协议校验的连接。主线路的迟到回包由连接代际过滤。
          this.failOver(current, 4001, "备用线路先完成握手");
          return;
        }
      } else if (purpose === "latency" && standby.handshake && msg?.proto === "MsgPing" && msg.id === `probe-${count}`) {
        // 要求每次试探都比当前线路最近三次中最快的一次至少快一倍，避免小幅波动触发重登。
        const limit = Math.min(this.FAST_RTT_MS, Math.min(...this.endpointRttSamples.slice(-3)) / 2);
        if (now() - pingAt > limit || !this.shouldProbeLatency()) return cancel();
        if (++count === 3) {
          // 三次往返均明显更快才接管。若清单顺序在探测中改变，不能切到未测量的线路。
          const primary = this.ws;
          if (!primary || primary.readyState !== WebSocket.OPEN || socket.readyState !== WebSocket.OPEN
            || this.endpoints[this.findNextEndpointIndex()] !== url) return cancel();
          this.failOver(primary, 4005, "网络持续高延迟");
          // 接管会重置连接测量状态，切换后仍需要冷却，避免来回换线。
          this.nextProbeAt = now() + 60_000;
          return;
        }
      } else return;
      pingAt = now();
      if (!this.sendOn(socket, { proto: "MsgPing", id: `probe-${count}` } as MsgPing)) cancel();
    };
  }

  private takeStandby(url: string): StandbyConnection | null {
    const standby = this.standby;
    if (!standby || standby.url !== url || standby.socket.readyState > WebSocket.OPEN) {
      this.discardStandby();
      return null;
    }
    this.standby = null;
    if (this.probeTimeout !== null) clearTimeout(this.probeTimeout);
    this.probeTimeout = null;
    return standby;
  }

  private discardStandby() {
    const standby = this.standby;
    this.standby = null;
    if (this.probeTimeout !== null) clearTimeout(this.probeTimeout);
    this.probeTimeout = null;
    try { standby?.socket.close(1000, "备用线路探测结束"); } catch { /* 连接可能已关闭。 */ }
  }

  private getEndpointHealth(url: string): EndpointHealth {
    let health = this.endpointHealth.get(url);
    if (!health) {
      health = { consecutiveFailures: 0, totalFailures: 0, circuitOpenUntil: 0, lastSuccessAt: 0 };
      this.endpointHealth.set(url, health);
    }
    return health;
  }

  private markEndpointFailure(url: string) {
    const health = this.getEndpointHealth(url);
    health.consecutiveFailures++;
    health.totalFailures++;
    if (health.consecutiveFailures >= this.CIRCUIT_FAILURE_THRESHOLD) {
      health.circuitOpenUntil = Date.now() + this.CIRCUIT_OPEN_MS;
    }
  }

  private markEndpointSuccess(url: string) {
    const health = this.getEndpointHealth(url);
    health.consecutiveFailures = 0;
    health.circuitOpenUntil = 0;
    health.lastSuccessAt = Date.now();
    this.endpointPreferences.recordSuccess(url);
  }

  private rankEndpoints(endpoints: string[]): string[] {
    const ranked = this.endpointPreferences.rank(endpoints);
    return [...ranked].sort((a, b) => {
      const aOpen = this.getEndpointHealth(a).circuitOpenUntil > Date.now() ? 1 : 0;
      const bOpen = this.getEndpointHealth(b).circuitOpenUntil > Date.now() ? 1 : 0;
      if (aOpen !== bOpen) return aOpen - bOpen;
      return ranked.indexOf(a) - ranked.indexOf(b);
    });
  }

  private findNextEndpointIndex(): number {
    const nowMs = Date.now();
    for (let offset = 1; offset <= this.endpoints.length; offset++) {
      const candidate = (this.endpointIndex + offset) % this.endpoints.length;
      if (this.getEndpointHealth(this.endpoints[candidate]).circuitOpenUntil <= nowMs) return candidate;
    }
    // 全部熔断时仍选择最早允许半开探测的一条，避免永久停止恢复。
    let best = 0;
    for (let index = 1; index < this.endpoints.length; index++) {
      if (this.getEndpointHealth(this.endpoints[index]).circuitOpenUntil
          < this.getEndpointHealth(this.endpoints[best]).circuitOpenUntil) best = index;
    }
    return best;
  }

  private reportNetworkDiagnostics() {
    const diagnostics = this.getDiagnostics();
    const loss = this.authenticatedAccount ? this.pendingDisconnect : null;
    const sent = this.send({
      proto: "MsgNetworkDiagnostics",
      endpointHost: diagnostics.endpointHost,
      dualPath: this.ws?.paired === true,
      paths: diagnostics.paths,
      actionWindowP95Ms: percentile(this.unsentActionSamples, 0.95),
      actionSampleCount: this.unsentActionSamples.length,
      handshakeMs: diagnostics.handshakeMs,
      rttMs: diagnostics.rttMs,
      rttP95Ms: diagnostics.rttP95Ms,
      reconnectCount: diagnostics.reconnectCount,
      endpointFailureCount: diagnostics.endpointFailureCount,
      // 显式选择字段，不发送本地账号或关闭帧文本。账号由服务端从当前会话确定。
      ...(loss && {
        disconnectPaired: loss.paired,
        disconnectPaths: loss.paths,
        disconnectReason: loss.disconnectReason,
        disconnectCode: loss.disconnectCode,
        disconnectHost: loss.disconnectHost,
        foreground: loss.foreground,
        offline: loss.offline,
        retryFailures: loss.retryFailures,
        recoveryMs: Math.max(0, Math.round(now() - loss.startedAt)),
      }),
    } as MsgBase);
    if (sent) {
      if (loss) this.pendingDisconnect = null;
      this.lastDiagnosticsAt = now();
      this.unsentActionSamples = [];
    }
  }

  private stopHeartbeat() {
    this.clearHeartbeatDeadline();
    this.lastHeartbeatAt = -Infinity;
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private clearTimers() {
    this.clearConnectionTimeout();
    this.stopHeartbeat();
    this.discardStandby();
    this.clearReconnectTimers();
  }

  private clearConnectionTimeout() {
    if (this.handshakeRaceTimer !== null) clearTimeout(this.handshakeRaceTimer);
    this.handshakeRaceTimer = null;
    if (this.connectionTimeoutTimer) {
      clearTimeout(this.connectionTimeoutTimer);
      this.connectionTimeoutTimer = null;
    }
  }

  private clearReconnectTimers() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.reconnectCountdownTimer) {
      clearInterval(this.reconnectCountdownTimer);
      this.reconnectCountdownTimer = null;
    }
  }

  private isCurrentSocket(socket: GameSocket, generation: number) {
    return this.ws === socket && this.socketGeneration === generation;
  }

  private setState(state: ConnectionState) {
    this._state = state;
    eventBus.emit("stateChange", state);
  }

  private materializeStateDelta(socket: GameSocket, delta: MsgGameStateDelta): MsgGameState | null {
    const baseline = this.stateBaseline;
    if (!baseline || baseline.tick !== delta.baseTick) {
      if (!this.deltaResyncRequested) this.requestFullState(socket);
      console.warn(`[NetManager] 增量快照基线不匹配，本地=${baseline?.tick ?? "无"}，服务端=${delta.baseTick}`);
      return null;
    }

    if (!baseline.practice && delta.tick <= baseline.tick) return null;
    const changes = delta.changes;
    const next = {
      ...baseline,
      ...changes,
      proto: "MsgGameState" as const,
      tick: delta.tick,
      my: changes.my ? { ...baseline.my, ...changes.my } : baseline.my,
      opponent: changes.opponent ? { ...baseline.opponent, ...changes.opponent } : baseline.opponent,
    } as MsgGameState;
    this.stateBaseline = next;
    return next;
  }

  private resetConnectionMeasurements() {
    this.resetGameStateBaseline();
    this.stateDeltaEnabled = false;
    this.pendingPings.clear();
    this.pingSequence = 0;
    this.nextWarmupAt = 0;
    this.handshakeMs = null;
    this.rttSamples = [];
    this.actionLatencySamples = [];
    this.endpointRttSamples = [];
    this.unsentActionSamples = [];
    this.lastDiagnosticsAt = 0;
  }
}

export const NetManager = new NetManagerClass();

function isForeground() {
  return typeof document === "undefined" || document.visibilityState === "visible";
}

function normalizeEndpoints(url: string | readonly string[]): string[] {
  const endpoints = (typeof url === "string" ? [url] : url).filter(Boolean);
  return [...new Set(endpoints.length > 0 ? endpoints : [DEFAULT_WS_URL])];
}

function endpointHost(raw: string): string {
  try { return new URL(raw).host; } catch { return "unknown"; }
}

function now(): number {
  return typeof performance === "undefined" ? Date.now() : performance.now();
}

function pushBounded(values: number[], value: number, limit = 120) {
  values.push(value);
  if (values.length > limit) values.splice(0, values.length - limit);
}

function percentile(values: number[], ratio: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * ratio) - 1)];
}
