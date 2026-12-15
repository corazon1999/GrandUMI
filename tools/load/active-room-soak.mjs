import { performance } from "node:perf_hooks";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

function localEndpoint(value) {
  const url = new URL(value);
  if (!["127.0.0.1", "[::1]"].includes(url.hostname)) throw new Error("持续动作场景需要隔离的本机服务。");
  return url;
}

/** 从指定玩家自己的快照选择合法操作。观战连接只消费公开状态。 */
function nextAction(state, playedTurn) {
  const { my, currentTurn, phase, pendingPrompt } = state;
  if (pendingPrompt) return { proto: "MsgPromptResponse", promptId: pendingPrompt.promptId,
    chosen: pendingPrompt.validChoices.slice(0, pendingPrompt.minChoose) };
  const action = (name, data = {}) => ({ proto: "MsgGameAction", action: name, data });
  if (state.canChooseFirstPlayer) return action("ChooseFirstPlayer", { goFirst: true });
  if (state.firstPlayerChosen && !my.mulliganDone) return action("Mulligan", { redraw: false });
  if (!state.mulliganBothDone) return null;
  if (!currentTurn && phase === "Block") return action("PassBlock");
  if (!currentTurn && phase === "Counter") {
    const index = my.handCardCounters.findIndex(value => value > 0);
    return index < 0 ? action("PassCounter") : action("PlayCounter", { handIndex: index, useCounterIcon: true });
  }
  if (!currentTurn || phase !== "Main") return null;
  const playable = my.handCardCanPlay.findIndex(Boolean);
  if (playedTurn !== state.turnCount && my.fieldCards.length < 5 && playable >= 0) return action("PlayCard", { handIndex: playable });
  if (my.leaderCanAttack) return action("Attack", { attackerId: my.leaderId, targetIsLeader: true });
  return action("EndTurn");
}

/** 仅在服务端明确要求重新匹配时等待，其他准入错误交给压测报告。 */
export function retryMatchAdmission(client, errorCode, now) {
  if (errorCode !== "terminal_finalizing" && errorCode !== "match_opponent_unavailable") return false;
  const attempts = client.admissionRetries ?? 0;
  if (attempts >= 10) return false;
  client.admissionRetries = attempts + 1;
  client.matchAfter = now + 2_000;
  client.joinedAt = 0;
  return true;
}

export async function runActiveRooms({ wsUrl, metricsUrl, deck, players, duration, runId,
  singleRoomSpectators = Number(process.env.SINGLE_ROOM_SPECTATORS ?? 0) }) {
  const remote = process.argv.includes("--active-shard-lab");
  const endpoint = remote ? new URL(wsUrl) : localEndpoint(wsUrl);
  const metrics = remote ? new URL(metricsUrl) : localEndpoint(metricsUrl);
  if (remote && (!/^wss:\/\/154\.94\.235\.179:28641\/[a-f0-9]{32}\/(edge|direct)\/ws$/.test(endpoint.href)
      || metrics.href !== endpoint.href.replace("wss:", "https:").replace(/\/ws$/, "/metrics")
      || !process.env.NODE_EXTRA_CA_CERTS || process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0"))
    throw new Error("跨机压测只允许本轮隔离实例的加密入口");
  if (endpoint.host !== metrics.host) throw new Error("指标与对局需要来自同一个隔离实例。");
  if (!Number.isSafeInteger(singleRoomSpectators) || singleRoomSpectators < 0 || (singleRoomSpectators && players !== 2))
    throw new Error("单房间压测需要两名对局玩家和正整数名观众");
  const spectators = singleRoomSpectators || Math.min(Math.floor(players / 2), Math.max(1, Math.floor(players * 0.3)));
  const clients = [];
  const counts = new Map();
  const buckets = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, Infinity];
  const timings = buckets.map(() => 0);
  const samples = [];
  const steady = [];
  let steadySince = Infinity;
  let initialFailures;
  let setup = 0;
  let stopping = false;
  let failure;
  let reconnects = 0;
  let restored = 0;
  let spectatorFrames = 0;
  let lobbyReplies = 0;
  let deltaFrames = 0;
  let completed = false;
  let generation = 0;
  let minimumRooms = Infinity;
  let ticks = 0;
  const send = (c, msg) => c.socket.send(JSON.stringify(msg));

  async function connect(c, resume) {
    const socket = new WebSocket(endpoint);
    c.socket = socket;
    c.latest = null;
    c.inFlight = null;
    let loggedIn;
    let rejectLogin;
    const ready = new Promise((resolve, reject) => { loggedIn = resolve; rejectLogin = reject; });
    const timeout = setTimeout(() => rejectLogin(new Error("测试账号握手或登录超时")), 30_000);
    socket.onopen = () => send(c, { proto: "MsgSecret", vesion: "0.999", supportsStateDelta: c.supportsDelta });
    socket.onerror = () => rejectLogin(new Error("测试连接建立失败"));
    socket.onclose = () => {
      if (!stopping && c.socket === socket && !c.replacing) failure ??= new Error("意外断线：" + c.role);
    };
    socket.onmessage = event => {
      if (stopping || c.socket !== socket) return;
      let m = JSON.parse(event.data);
      if (m.proto === "MsgGameStateDelta") {
        const base = c.latest;
        if (!c.supportsDelta || !base || base.tick !== m.baseTick || m.tick <= base.tick) {
          failure ??= new Error("收到无法按上一条快照重建的增量");
          return;
        }
        const { changes, tick } = m;
        m = { ...base, ...changes, proto: "MsgGameState", tick,
          my: { ...base.my, ...changes.my }, opponent: { ...base.opponent, ...changes.opponent } };
        deltaFrames++;
        if (c.role === "观战") c.deltas = (c.deltas ?? 0) + 1;
      }
      if (m.proto === "MsgSecret") send(c, { proto: "MsgLogin", account: c.account,
        ...(resume ? { authToken: c.token, resume: true } : { password: "load-test", intent: "signIn" }) });
      else if (m.proto === "MsgLogin") {
        if (!m.result) { rejectLogin(new Error(m.logStr)); return; }
        c.token = m.authToken ?? c.token;
        loggedIn();
        if (resume) send(c, { proto: "MsgRequestState" });
      } else if (m.proto === "MsgLobbyActivity" && m.modes?.casual) {
        lobbyReplies++;
        c.waitingForLobby = 0;
      } else if (m.proto === "MsgSpectatorList" && c.role === "观战") {
        if ("details" in m) failure ??= new Error("公开观战名单包含权限详情");
        c.viewerCount = m.spectators?.length;
        c.listUpdates = (c.listUpdates ?? 0) + 1;
      } else if (m.proto === "MsgGameState") {
        if (c.role === "观战") {
          if (m.my.handCardNumbers.length || m.opponent.handCardNumbers.length) {
            if (!m.isGameOver) failure ??= new Error("公开观战快照包含手牌");
          }
          spectatorFrames++;
          c.frames = (c.frames ?? 0) + 1;
        }
        if (c.resumeRoom && m.roomId === c.resumeRoom) { c.resumeRoom = null; restored++; }
        if (c.inFlight && m.requestId === c.inFlight.id) {
          const ms = performance.now() - c.inFlight.at;
          timings[buckets.findIndex(b => ms <= b)]++;
          samples.push(ms);
          if (c.inFlight.at >= steadySince) steady.push(ms);
          counts.set(c.inFlight.action, (counts.get(c.inFlight.action) ?? 0) + 1);
          c.inFlight = null;
        }
        if (m.roomId !== c.latest?.roomId) { c.playedTurn = -1; c.lastStateKey = ""; }
        c.latest = m;
        if (!m.isGameOver) {
          c.joinedAt = 0;
          c.admissionRetries = 0;
        }
      } else if (m.proto === "MsgActionRejected") {
        if (m.requestId === c.inFlight?.id) c.inFlight = null;
        counts.set("拒绝", (counts.get("拒绝") ?? 0) + 1);
      } else if ((m.proto === "MsgEnterMatch" || m.proto === "MsgSpectateRoom") && m.result === false) {
        if (c.role === "对局") {
          if (!retryMatchAdmission(c, m.errorCode, performance.now())) failure ??= new Error(m.logStr || "测试匹配失败");
        } else c.joinedAt = 0;
      }
    };
    try { await ready; } finally { clearTimeout(timeout); }
  }

  function update(c, time) {
    if (c.replacing || c.socket.readyState !== WebSocket.OPEN) return;
    if (time >= c.nextPing) { send(c, { proto: "MsgPing", id: "soak" }); c.nextPing = time + 15_000; }
    if (c.role === "大厅") {
      if (c.waitingForLobby && time - c.waitingForLobby > 10_000) throw new Error("大厅统计响应超时");
      if (!c.waitingForLobby && time >= (c.nextLobby ?? 0)) {
        send(c, { proto: "MsgLobbyActivity" });
        c.waitingForLobby = time;
        c.nextLobby = time + 5_000;
      }
      return;
    }
    const state = c.latest;
    if (!state || state.isGameOver) {
      if (time < c.matchAfter || c.resumeRoom || (c.joinedAt && time - c.joinedAt < 60_000)) return;
      if (c.role === "观战") {
        const target = clients[c.target]?.latest;
        if (!target || target.isGameOver) return;
        send(c, { proto: "MsgSpectateRoom", roomId: target.roomId, viewPlayerIndex: 0 });
      } else send(c, { proto: "MsgEnterMatch", deck });
      c.joinedAt = time;
      return;
    }
    if (c.role !== "对局" || time < c.nextAction) return;
    c.nextAction = time + 1_500 + Math.random() * 2_000;
    if (c.inFlight && time - c.inFlight.at < 5_000) return;
    const msg = nextAction(state, c.playedTurn);
    if (!msg) return;
    const action = msg.action ?? msg.proto;
    const key = [state.roomId, state.tick, state.phase, state.pendingPrompt?.promptId, action].join("/");
    if (key === c.lastStateKey) return;
    if (action === "PlayCard") c.playedTurn = state.turnCount;
    c.lastStateKey = key;
    const id = randomUUID();
    c.inFlight = { id, at: time, action };
    send(c, { ...msg, requestId: id });
  }

  async function stats(timeout = 5000) {
    const response = await fetch(metrics, { signal: AbortSignal.timeout(timeout) });
    if (!response.ok) throw new Error("隔离实例指标不可用");
    const output = await response.text();
    const values = {};
    for (const match of output.matchAll(/^(grandumi_(?:rooms|connections|ready|room_action_queue_depth|websocket_dropped_messages_total|room_journal_dropped_total|matchlog_dropped_total)) ([\d.eE+-]+)$/gm)) values[match[1]] = Number(match[2]);
    const rooms = [...output.matchAll(/^shard_lab_rooms\{shard="(\d+)"\} (\d+)$/gm)];
    if (rooms.length) {
      values.分片房间 = rooms.map(m => Number(m[2]));
      for (const match of output.matchAll(/^shard_lab_(routes|online|failures|backend_connections|spectates|reclaims) (\d+)$/gm))
        values[match[1]] = Number(match[2]);
    }
    const queueBuckets = [...output.matchAll(/^grandumi_observation_value_bucket\{stage="WebSocket 发送队列",unit="ms",le="([^"]+)"\} (\d+)$/gm)];
    const total = Number(queueBuckets.at(-1)?.[2] || 0);
    if (total) values.sendQueueP99UpperMs = queueBuckets.find(([, , count]) => Number(count) >= total * 0.99)?.[1];
    return values;
  }

  let keepAlive;
  try {
    const baseline = await stats();
    initialFailures = baseline.failures;
    if (baseline.grandumi_ready !== 1) throw new Error("隔离实例尚未就绪，请查看 /ready 的原因。");
    if (baseline.grandumi_connections || baseline.grandumi_rooms) throw new Error("请使用空闲的隔离实例。");
    // 预留与对局人数相适应的观战及大厅连接，分批建连。
    const total = players + spectators + Math.floor(players * 0.3);
    const setupStarted = performance.now();
    keepAlive = setInterval(() => {
      for (const c of clients) {
        if (c.socket?.readyState === WebSocket.OPEN && performance.now() >= c.nextPing) {
          send(c, { proto: "MsgPing", id: "soak" });
          c.nextPing = performance.now() + 15_000;
        }
      }
    }, 1000);
    for (let offset = 0; offset < total; offset += 16) {
      await Promise.all(Array.from({ length: Math.min(16, total - offset) }, (_, index) => {
        const i = offset + index;
        const c = { account: "soak_" + runId + "_" + i, role: i < players ? "对局" : i < players + spectators ? "观战" : "大厅",
          supportsDelta: i >= players || i % 2 === 0,
          target: singleRoomSpectators ? 0 : (i - players) * 2, joinedAt: 0, nextAction: 0, nextPing: performance.now() + Math.random() * 15_000 };
        clients.push(c);
        return connect(c, false);
      }));
    }
    clearInterval(keepAlive);
    const warmup = performance.now();
    for (const c of clients) c.matchAfter = warmup + Math.random() * Math.min(20_000, players * 20);
    let start = 0, nextReport = warmup, nextReconnect = Infinity;
    while (!start || performance.now() - start < duration * 1000) {
      if (failure) throw failure;
      const now = performance.now();
      for (const c of clients) update(c, now);
      if (!start && clients.slice(0, players).every(c => c.latest?.mulliganBothDone || c.everReady)) {
        start = now;
        setup = Math.round(now - setupStarted);
        steadySince = now;
        nextReport = now;
        nextReconnect = now + Math.min(300_000, duration * 500);
      }
      for (const c of clients) if (c.latest?.mulliganBothDone) c.everReady = true;
      if (!start && now - warmup > 180_000) throw new Error("对局就绪超时");
      if (now >= nextReconnect) {
        nextReconnect = now + 300_000;
        const active = clients.slice(0, players).filter(c => c.latest && !c.latest.isGameOver && !c.resumeRoom);
        const take = Math.max(1, Math.floor(players / 10));
        for (let j = 0; j < Math.min(take,active.length); j++) {
          const c = active[(generation + j) % active.length];
          c.replacing = true; c.resumeRoom = c.latest.roomId;
          c.socket.close(1000, "reconnect-test");
          reconnects++;
          void connect(c, true).catch(e => { failure ??= e; }).finally(() => { c.replacing = false; });
        }
        generation += take;
      }
      if (now >= nextReport) {
        const current = await stats();
        if (start) { minimumRooms = Math.min(minimumRooms, current.grandumi_rooms); ticks++; }
        console.log(JSON.stringify({ 已运行秒: start ? Math.round((now-start)/1000) : 0, ...current, 操作: Object.fromEntries(counts), 重连: [restored,reconnects], 观战帧: spectatorFrames }));
        for (const key of ["grandumi_websocket_dropped_messages_total","grandumi_room_journal_dropped_total","grandumi_matchlog_dropped_total"]) {
          if (current[key] > baseline[key]) throw new Error("压测中出现丢弃：" + key);
        }
        nextReport = now + 30_000;
      }
      await delay(100);
    }
    const final = await stats();
    for (const key of ["grandumi_websocket_dropped_messages_total", "grandumi_room_journal_dropped_total", "grandumi_matchlog_dropped_total"]) {
      if (final[key] > baseline[key]) throw new Error("压测中出现丢弃：" + key);
    }
    if (final.分片房间) {
      if (final.failures !== baseline.failures || final.reclaims - baseline.reclaims !== restored ||
          final.routes !== final.grandumi_rooms || clients.some(c => c.role === "观战" && !c.frames))
        throw new Error("网关连接、重连、观战或房间归属未通过校验");
    }
    samples.sort((a, b) => a - b);
    steady.sort((a, b) => a - b);
    const quantile = (p, values = samples) => values.length ? Number(values[Math.ceil(values.length * p) - 1].toFixed(2)) : null;
    const sampleCount = timings.reduce((a,b) => a+b,0);
    let cumulative = 0;
    const p95 = buckets[timings.findIndex(n => (cumulative += n) >= sampleCount * 0.95)];
    console.log(JSON.stringify({ 完成秒数: duration, 全部开局毫秒: setup, 分片房间: final.分片房间,
      开局后样本: steady.length, 开局后P95毫秒: quantile(0.95, steady), 开局后P99毫秒: quantile(0.99, steady),
      动作P50毫秒: quantile(0.50), 动作P95毫秒: quantile(0.95), 动作P99毫秒: quantile(0.99), 玩家: players, 总连接: total, 采样次数: ticks, 最少同时房间: ticks ? minimumRooms : final.grandumi_rooms, 发送排队P99上界毫秒: final.sendQueueP99UpperMs, 样本: sampleCount, 动作P95上界毫秒: p95,
      操作: Object.fromEntries(counts), 恢复: [restored,reconnects], 观战帧: spectatorFrames, 大厅回包: lobbyReplies, 增量帧: deltaFrames }));
    if (failure) throw failure;
    if (!deltaFrames) throw new Error("没有收到增量快照");
    if (clients.some(c => c.role === "大厅") && !lobbyReplies) throw new Error("没有收到大厅统计");
    if (!sampleCount || !spectatorFrames || !reconnects || restored !== reconnects) throw new Error("动作、观战或重连恢复样本不完整");
    if (singleRoomSpectators) {
      const viewers = clients.filter(c => c.role === "观战");
      if (viewers.some(c => !c.frames || !c.deltas || c.viewerCount !== spectators))
        throw new Error("部分观众未得到公开快照、增量或完整观战名单");
      console.log(JSON.stringify({ 收到完整名单的观众: viewers.length,
        名单消息总数: viewers.reduce((n, c) => n + c.listUpdates, 0),
        每人最少增量帧: Math.min(...viewers.map(c => c.deltas)),
        每人最少公开帧: Math.min(...viewers.map(c => c.frames)) }));
    }
    completed = true;
  } finally {
    clearInterval(keepAlive);
    stopping = true;
    const cleanupStarted = performance.now();
    const endedRooms = new Set();
    for (const c of clients) {
      const state = c.latest;
      if (c.role !== "对局" || c.socket?.readyState !== WebSocket.OPEN || !state || state.isGameOver || endedRooms.has(state.roomId)) continue;
      endedRooms.add(state.roomId);
      send(c, { proto: "MsgGameAction", action: "Surrender", data: {}, requestId: randomUUID() });
      if (endedRooms.size % 16 === 0) await delay(100);
    }
    await delay(1000);
    for (let i = 0; i < clients.length; i += 32) {
      for (const c of clients.slice(i, i + 32)) c.socket?.close();
      await delay(100);
    }
    if (completed) {
      for (;;) {
        const current = await stats(60_000);
        const elapsed = performance.now() - cleanupStarted;
        if (elapsed > 60_000) throw new Error("集中结算后房间或连接未清空");
        if (current.grandumi_connections === 0 && current.grandumi_rooms === 0 &&
            !current.backend_connections && !current.online && !current.routes) {
          console.log(JSON.stringify({ 清理房间: endedRooms.size, 清理毫秒: Math.round(elapsed), ...current }));
          if (current.grandumi_ready !== 1 || current.failures !== initialFailures || current.grandumi_websocket_dropped_messages_total ||
              current.grandumi_room_journal_dropped_total ||
              current.grandumi_matchlog_dropped_total) throw new Error("集中结算后服务未就绪或发生日志丢弃");
          break;
        }
        await delay(250);
      }
    }
  }
}
