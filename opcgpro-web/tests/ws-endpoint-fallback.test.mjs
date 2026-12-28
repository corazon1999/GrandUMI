import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";
import mitt from "mitt";
import ts from "typescript";

const readSource = (path) => readFile(new URL(path, import.meta.url), "utf8");
const endpoints = ["wss://direct.grand-umi.com/ws", "wss://grand-umi.com/ws"];

async function createConnectionFixture(t, onWarn = () => {}, paired = false) {
  const compiled = new Map(await Promise.all(["NetManager", "eventBus", "endpointPreference", "sessionReplacement", "dualPathSocket"].map(async (name) => {
    const source = await readSource(`../src/net/${name}.ts`);
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    });
    return [`./${name}`, outputText];
  })));
  const sockets = [];
  class Socket {
    static OPEN = 1;
    static CLOSED = 3;
    readyState = 0;
    sent = [];
    pongDelay = 50;
    deferClose = false;

    constructor(url) {
      this.url = url;
      sockets.push(this);
    }

    open() {
      this.readyState = Socket.OPEN;
      this.onopen();
    }

    send(data) {
      if (paired) { this.sent.push(data); return; }
      const message = JSON.parse(data);
      this.sent.push(message);
      if (message.proto === "MsgPing" && this.pongDelay !== null) {
        setTimeout(() => this.receive(message), this.pongDelay);
      }
    }

    receive(message) {
      this.onmessage({ data: JSON.stringify(message) });
    }

    frame(data) {
      this.onmessage({ data });
    }

    close(code) {
      this.closeCode = code;
      if (this.deferClose) {
        this.readyState = 2;
        return;
      }
      this.finishClose(code);
    }

    finishClose(code) {
      this.readyState = 3;
      this.onclose({ code });
    }
  }

  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"] });
  const globals = {
    ...(paired ? { window: {}, MessageEvent, CloseEvent: class { constructor(_, init) { Object.assign(this, init); } } } : {}),
    WebSocket: Socket, Date, URL, setTimeout, clearTimeout, setInterval, clearInterval,
    document: { visibilityState: "visible" },
    console: { ...console, info() {}, log() {}, warn: onWarn },
  };
  const modules = new Map([["mitt", mitt]]);
  function load(name) {
    if (!modules.has(name)) {
      const module = { exports: {} };
      runInNewContext(`(function (require, module, exports) {${compiled.get(name)}\n})`, globals)(load, module, module.exports);
      modules.set(name, module.exports);
    }
    return modules.get(name);
  }

  return { ...load("./NetManager"), ...load("./eventBus"), sockets, document: globals.document };
}

const wire = (n, msg) => n + "\n" + JSON.stringify(msg);
async function pairedGame(t, pathProbeEnabled = false) {
  const fixture = await createConnectionFixture(t, undefined, true);
  const { NetManager: net, sockets, eventBus } = fixture;
  const messages = [];
  eventBus.on("message", msg => messages.push(msg));
  net.connect(endpoints);
  const a = sockets[0];
  assert.equal(a.url, endpoints[0] + "?transport=pair-v1");
  a.open();
  assert.equal(JSON.parse(a.sent[0]).proto, "MsgSecret");
  a.frame(wire(1, { proto: "MsgSecret", result: true, pathProbeEnabled }));
  a.frame(wire(2, { proto: "MsgLogin", result: true, account: "测试" }));
  assert.equal(sockets.length, 1);
  a.frame(wire(3, { proto: "MsgGameState", viewerKind: "player", roomId: "r", tick: 1 }));
  assert.equal(a.sent.at(-1), "@offer");
  const ticket = "A".repeat(64);
  a.frame("@ticket " + ticket);
  const b = sockets[1];
  assert.equal(b.url, endpoints[1] + "?transport=join-v1");
  b.open();
  assert.deepEqual(b.sent, [ticket]);
  b.frame("@linked");
  assert.ok(!JSON.stringify(messages).includes(ticket));
  return { ...fixture, net, a, b, messages };
}

test("两路静默先并行握手，旧线路在重叠期恢复保留原登录", async t => {
  const { net, a, b, sockets } = await pairedGame(t);
  t.mock.timers.tick(5000);
  const standby = sockets[2];
  standby.open();
  assert.equal(standby.sent.length, 1);
  assert.equal(JSON.parse(standby.sent[0]).proto, "MsgSecret");
  t.mock.timers.tick(6000);
  assert.equal(net.state, "connected");
  const ping = JSON.parse(b.sent.findLast(m => m.includes("MsgPing")).split("\n")[1]);
  b.frame(wire(4, ping));
  assert.equal(standby.readyState, 3);
  assert.equal(net.getDiagnostics().reconnectCount, 0);
  assert.equal(a.readyState, 1);
  assert.equal(b.readyState, 1);
  assert.equal(net.state, "connected");
});

test("两路都不回包时等待有上限，新握手完成后只接管一次并补报断前线路", async t => {
  const { net, a, b, sockets, eventBus } = await pairedGame(t, true);
  let recovered = 0;
  eventBus.on("reconnected", () => recovered++);
  t.mock.timers.tick(5000);
  const standby = sockets[2];
  standby.open();
  t.mock.timers.tick(5500);
  assert.equal(a.readyState, 1);
  standby.frame(wire(1, { proto: "MsgSecret", result: true }));
  assert.equal(recovered, 1);
  assert.equal(a.readyState, 3);
  assert.equal(b.readyState, 3);
  standby.frame(wire(2, { proto: "MsgLogin", result: true, account: "测试" }));
  const report = JSON.parse(standby.sent.findLast(m => m.includes("disconnectReason")).split("\n")[1]);
  assert.equal(report.disconnectPaired, true);
  assert.equal(report.disconnectPaths.length, 2);
  assert.ok(report.disconnectPaths.every(path => path.silentMs >= 10000));
  assert.equal(sockets.length, 3);
  assert.equal(net.getDiagnostics().reconnectCount, 1);
});

test("两路和预连接都无回包，最多等待十三秒进入恢复", async t => {
  const { net, sockets } = await pairedGame(t);
  t.mock.timers.tick(5000);
  sockets[2].open();
  t.mock.timers.tick(7999);
  assert.equal(net.state, "connected");
  t.mock.timers.tick(1);
  assert.equal(net.state, "reconnecting");
});

test("逐路原路探针独立测量慢副本，重复回包不污染数据，后台清除旧采样", async t => {
  const { net, a, b } = await pairedGame(t, true);
  a.frame(wire(4, JSON.parse(a.sent.find(m => m.includes("MsgPing")).split("\n")[1])));
  t.mock.timers.tick(5000);
  const probe = a.sent.at(-1);
  assert.match(probe, /^@probe /);
  assert.equal(probe, b.sent.at(-1));
  t.mock.timers.tick(60);
  a.frame(probe);
  t.mock.timers.tick(400);
  b.frame(probe);
  a.frame(probe);
  const [first, second] = net.getDiagnostics().paths;
  assert.equal(first.rttMs, 60);
  assert.equal(first.silentMs, 400);
  assert.equal(second.rttMs, 460);
  assert.equal(second.silentMs, 0);
  net.handleBackground();
  assert.ok(net.getDiagnostics().paths.every(p => p.rttMs === null));
});

test("直连只能收不能发时不会被代理的业务回包掩盖，单独修复直连", async t => {
  const { net, a, b, sockets } = await pairedGame(t, true);
  a.frame(wire(4, JSON.parse(a.sent.find(m => m.includes("MsgPing")).split("\n")[1])));
  for (let i = 0; i < 4; i++) {
    t.mock.timers.tick(5000);
    const ack = wire(5 + i, JSON.parse(b.sent.findLast(m => m.includes("MsgPing")).split("\n")[1]));
    a.frame(ack);
    b.frame(ack);
    b.frame(b.sent.at(-1));
  }
  assert.equal(net.state, "connected");
  assert.equal(a.readyState, 3);
  assert.equal(b.readyState, 1);
  assert.ok(net.getDiagnostics().paths[0].misses >= 2);
  t.mock.timers.tick(2100);
  b.frame("@ticket " + "C".repeat(64));
  sockets[2].open();
  sockets[2].frame("@linked");
  assert.equal(net.getDiagnostics().paths[0].recoveries, 1);
  assert.equal(net.getDiagnostics().reconnectCount, 0);
});

test("并行线路共用一次登录、动作和快照，直连断开后保持对局并修复线路", async t => {
  const { net, a, b, sockets, messages, eventBus } = await pairedGame(t);
  let losses = 0;
  eventBus.on("close", () => losses++);
  const action = { proto: "MsgGameAction", requestId: "操作一" };
  assert.ok(net.send(action));
  assert.equal(a.sent.at(-1), b.sent.at(-1));
  assert.ok(b.sent.at(-1).endsWith(JSON.stringify(action)));
  const delta = wire(4, { proto: "MsgGameStateDelta", baseTick: 1, tick: 2, changes: { currentTurn: true } });
  const ack = wire(5, { proto: "MsgActionAccepted", requestId: "操作一" });
  b.frame(ack);
  assert.equal(messages.at(-1).tick, 1);
  a.frame(delta);
  b.frame(delta);
  a.frame(ack);
  assert.deepEqual(messages.slice(-2).map(m => m.proto), ["MsgGameState", "MsgActionAccepted"]);
  assert.equal(messages.filter(m => m.tick === 2).length, 1);
  a.finishClose(1006);
  b.frame(wire(6, { proto: "MsgGameStateDelta", baseTick: 2, tick: 3, changes: {} }));
  assert.equal(messages.at(-1).tick, 3);
  assert.equal(net.state, "connected");
  assert.equal(losses, 0);
  assert.equal(net.getDiagnostics().endpointHost, "grand-umi.com");
  t.mock.timers.tick(2100);
  assert.equal(b.sent.at(-1), "@offer");
  b.frame("@ticket " + "B".repeat(64));
  assert.equal(sockets[2].url, endpoints[0] + "?transport=join-v1");
  sockets[2].open();
  sockets[2].frame("@linked");
  b.finishClose(1006);
  assert.equal(losses, 0);
  sockets[2].finishClose(1006);
  assert.equal(losses, 1);
  assert.equal(sockets.length, 4);
});

test("一条线路无回应时另一条继续提供心跳，不重登也不重复下发操作", async t => {
  const { net, a, b, sockets } = await pairedGame(t);
  for (let i = 0; i < 5; i++) {
    const ping = b.sent.toReversed().find(m => m.includes('"MsgPing"'))
      ?? a.sent.find(m => m.includes('"MsgPing"'));
    const msg = JSON.parse(ping.split("\n")[1]);
    b.frame(wire(4 + i, msg));
    if (i < 4) t.mock.timers.tick(5000);
  }
  assert.equal(net.state, "connected");
  assert.equal(a.readyState, 3);
  assert.equal(b.readyState, 1);
  assert.equal(sockets.length, 2);
  assert.equal(net.getDiagnostics().reconnectCount, 0);
});

test("主路静默时从另一路收到结算，保留有回包的线路且不再申请副线", async t => {
  const { net, a, b, sockets } = await pairedGame(t);
  net.handleBackground();
  t.mock.timers.tick(9000);
  b.frame(wire(4, { proto: "MsgDuelOver" }));
  assert.equal(a.readyState, 3);
  assert.equal(b.readyState, 1);
  assert.equal(net.state, "connected");
  t.mock.timers.tick(3000);
  assert.equal(sockets.length, 2);
  assert.ok(!b.sent.includes("@offer"));
});

test("双路收到不连续的消息时先等待补包，超时只触发一次重连", async t => {
  const { a, b, eventBus, messages } = await pairedGame(t);
  let losses = 0;
  eventBus.on("close", () => losses++);
  a.frame(wire(5, { proto: "MsgDuelOver" }));
  b.frame(wire(5, { proto: "MsgDuelOver" }));
  t.mock.timers.tick(2999);
  assert.equal(losses, 0);
  t.mock.timers.tick(1);
  assert.equal(losses, 1);
  assert.ok(!messages.some(m => m.proto === "MsgDuelOver"));
});

test("会话被顶替时两路同时失效，迟到副本不能夺回登录", async t => {
  const { net, a, b, sockets } = await pairedGame(t);
  b.finishClose(4009);
  a.frame(wire(4, { proto: "MsgLogin", result: true, account: "测试" }));
  t.mock.timers.tick(31_000);
  assert.equal(a.readyState, 3);
  assert.equal(net.state, "disconnected");
  assert.equal(sockets.length, 2);
});

test("旧服务端不回序号时，全程兼容普通单连接", async t => {
  const { NetManager: net, sockets } = await createConnectionFixture(t, undefined, true);
  net.connect(endpoints);
  sockets[0].open();
  sockets[0].receive({ proto: "MsgSecret", result: true });
  sockets[0].receive({ proto: "MsgGameState", viewerKind: "player", roomId: "r", tick: 1 });
  net.send({ proto: "MsgRequestState" });
  assert.equal(sockets.length, 1);
  assert.equal(JSON.parse(sockets[0].sent.at(-1)).proto, "MsgRequestState");
});

test("新正式主域、直连域和切换前旧域均优先香港直连，新主域作为兜底", async () => {
  const source = await readSource("../src/net/wsEndpoint.ts");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const preferences = ts.transpileModule(await readSource("../src/net/endpointPreference.ts"), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const asModule = code => "data:text/javascript;base64," + Buffer.from(code).toString("base64");
  const moduleUrl = asModule(compiled.replace('"./endpointPreference"', JSON.stringify(asModule(preferences))));
  const { buildWebSocketEndpoints } = await import(moduleUrl);

  assert.deepEqual(
    buildWebSocketEndpoints("wss://ygo.grand-umi.com/ws", "ygo.grand-umi.com", "https:"),
    ["wss://direct.grand-umi.com/ws", "wss://ygo.grand-umi.com/ws"],
  );
  assert.deepEqual(
    buildWebSocketEndpoints("wss://ygo.grand-umi.com/ws", "direct.grand-umi.com", "https:"),
    ["wss://direct.grand-umi.com/ws", "wss://ygo.grand-umi.com/ws"],
  );
  assert.deepEqual(
    buildWebSocketEndpoints("wss://ygo.grand-umi.com/ws", "grand-umi.com", "https:"),
    ["wss://direct.grand-umi.com/ws", "wss://grand-umi.com/ws"],
  );
  assert.deepEqual(
    buildWebSocketEndpoints("wss://test.grand-umi.com/ws", "test.grand-umi.com", "https:"),
    ["wss://test.grand-umi.com/ws"],
  );
});

test("弱网握手可在首选线路完成，握手完全无回包仍会切换备用线路", async (t) => {
  const { NetManager, sockets } = await createConnectionFixture(t);
  NetManager.connect(endpoints);
  sockets[0].open();
  t.mock.timers.tick(2_800);
  assert.equal(sockets.length, 1);
  sockets[0].receive({ proto: "MsgSecret", result: true });
  assert.equal(NetManager.state, "connected");
  t.mock.timers.tick(5_201);
  assert.equal(sockets[0].closeCode, undefined);

  sockets[0].close(1006);
  sockets[1].open();
  t.mock.timers.tick(8_000);
  assert.equal(sockets[1].closeCode, 4001);
  t.mock.timers.tick(2_000);
  assert.equal(sockets[2].url, endpoints[0]);
});

test("直连握手停滞三秒后并行探测，先握手成功的备用连接只登录一次", async t => {
  const { NetManager, eventBus, sockets } = await createConnectionFixture(t);
  eventBus.on("message", m => {
    if (m.proto === "MsgSecret") NetManager.send({ proto: "MsgLogin", resume: true });
  });
  NetManager.connect(endpoints);
  t.mock.timers.tick(2_999);
  assert.equal(sockets.length, 1);
  t.mock.timers.tick(1);
  const [primary, backup] = sockets;
  backup.open();
  assert.deepEqual(backup.sent.map(m => m.proto), ["MsgSecret"]);
  backup.receive({ proto: "MsgSecret", result: true });
  assert.equal(primary.closeCode, 4001);
  assert.equal(NetManager.state, "connected");
  assert.equal(NetManager.getDiagnostics().endpointHost, "grand-umi.com");
  primary.receive({ proto: "MsgSecret", result: true });
  t.mock.timers.tick(5_100);
  assert.equal(sockets.length, 2);
  assert.equal(backup.sent.filter(m => m.proto === "MsgLogin").length, 1);
});

test("直连先握手成功时撤销探测，备用迟到消息无效", async t => {
  const { NetManager, sockets } = await createConnectionFixture(t);
  NetManager.connect(endpoints);
  sockets[0].open();
  t.mock.timers.tick(3_000);
  sockets[1].open();
  sockets[0].receive({ proto: "MsgSecret", result: true });
  sockets[1].receive({ proto: "MsgSecret", result: true });
  assert.equal(sockets[1].readyState, 3);
  assert.equal(NetManager.getDiagnostics().endpointHost, "direct.grand-umi.com");
  assert.equal(NetManager.state, "connected");
});

test("主连接先关闭时接管已发握手的探测连接，不重复发送握手", async t => {
  const { NetManager, sockets } = await createConnectionFixture(t);
  NetManager.connect(endpoints);
  t.mock.timers.tick(3_000);
  sockets[1].open();
  sockets[0].close(1006);
  sockets[1].receive({ proto: "MsgSecret", result: true });
  assert.equal(NetManager.state, "connected");
  assert.equal(sockets[1].sent.filter(m => m.proto === "MsgSecret").length, 1);
});

test("对局心跳超时立即换线恢复，旧连接迟迟未关闭也不会卡住或重复重连", async (t) => {
  const { NetManager, eventBus, sockets } = await createConnectionFixture(t);
  let losses = 0;
  let resumed = 0;
  eventBus.on("close", () => losses++);
  eventBus.on("reconnected", () => {
    resumed++;
    assert.equal(NetManager.send({ proto: "MsgLogin", resume: true }), true);
    NetManager.startLoginRecovery();
  });
  eventBus.on("message", ({ proto }) => {
    if (proto === "MsgLogin") NetManager.finishRecovery();
  });

  NetManager.connect(endpoints);
  const original = sockets[0];
  original.pongDelay = null;
  original.deferClose = true;
  original.open();
  original.receive({ proto: "MsgSecret", result: true });
  t.mock.timers.tick(5_000);
  t.mock.timers.tick(5_000);

  assert.equal(original.readyState, 2);
  assert.equal(original.closeCode, 4000);
  assert.deepEqual(sockets.map(({ url }) => url), endpoints);
  assert.equal(NetManager.state, "reconnecting");
  assert.equal(losses, 1);

  const backup = sockets[1];
  backup.open();
  backup.receive({ proto: "MsgSecret", result: true });
  assert.equal(resumed, 1);
  assert.equal(NetManager.state, "recovering");
  assert.ok(backup.sent.some(({ proto, resume }) => proto === "MsgLogin" && resume));
  original.receive({ proto: "MsgSessionReplaced" });
  original.finishClose(4000);
  assert.equal(NetManager.state, "recovering");
  backup.receive({ proto: "MsgLogin", result: true });
  assert.equal(NetManager.state, "connected");
  assert.equal(sockets.length, 2);
  assert.equal(losses, 1);
});

test("心跳超时后只在原账号恢复时补报一次，保留原线路且不发送账号", async (t) => {
  const { NetManager, sockets } = await createConnectionFixture(t);
  const login = { proto: "MsgLogin", result: true, account: "测试玩家" };
  NetManager.connect(endpoints);
  const primary = sockets[0];
  primary.pongDelay = null;
  primary.open();
  primary.receive({ proto: "MsgSecret", result: true });
  primary.receive(login);
  t.mock.timers.tick(8_000);
  const backup = sockets[1];
  backup.open();
  backup.receive({ proto: "MsgSecret", result: true });
  t.mock.timers.tick(50);
  const reports = () => backup.sent.filter(m => m.disconnectReason);
  assert.equal(reports().length, 0);
  backup.receive(login);
  backup.receive(login);
  assert.equal(reports().length, 1);
  const [report] = reports();
  assert.equal(report.proto, "MsgNetworkDiagnostics");
  assert.equal(report.disconnectReason, "心跳超时");
  assert.equal(report.disconnectCode, 4000);
  assert.equal(report.disconnectHost, "direct.grand-umi.com");
  assert.equal(report.endpointHost, "grand-umi.com");
  assert.equal(report.foreground, true);
  assert.equal(report.recoveryMs, 50);
  assert.equal(report.retryFailures, 0);
  assert.ok(!JSON.stringify(report).includes(login.account));
});

test("前台断线后备用入口握手卡住，三秒后并行重试原入口，先恢复者只登录一次", async t => {
  const { NetManager, sockets, eventBus } = await createConnectionFixture(t);
  NetManager.connect(endpoints);
  const login = { proto: "MsgLogin", result: true, account: "测试玩家" };
  sockets[0].open();
  sockets[0].receive({ proto: "MsgSecret", result: true });
  sockets[0].receive(login);
  eventBus.on("reconnected", () => NetManager.send({ proto: "MsgLogin", resume: true }));
  sockets[0].finishClose(1006);
  sockets[1].open();
  t.mock.timers.tick(2_999);
  assert.equal(sockets.length, 2);
  t.mock.timers.tick(1);
  assert.equal(sockets[2]?.url, endpoints[0]);
  sockets[2].open();
  sockets[2].receive({ proto: "MsgSecret", result: true });
  sockets[1].receive({ proto: "MsgSecret", result: true });
  sockets[2].receive(login);
  NetManager.finishRecovery();
  t.mock.timers.tick(8_000);
  assert.equal(NetManager.state, "connected");
  assert.equal(sockets.length, 3);
  assert.equal(sockets.flatMap(s => s.sent).filter(m => m.proto === "MsgLogin").length, 1);
  assert.equal(sockets[2].sent.find(m => m.disconnectReason)?.disconnectCode, 1006);
});

test("后台异常关闭后握手重试失败仍记录最初的关闭码，不上传关闭帧原文", async (t) => {
  const { NetManager, sockets, document } = await createConnectionFixture(t);
  const login = { proto: "MsgLogin", result: true, account: "测试玩家" };
  NetManager.connect(endpoints);
  sockets[0].open();
  sockets[0].receive({ proto: "MsgSecret", result: true });
  sockets[0].receive(login);
  document.visibilityState = "hidden";
  sockets[0].onclose({ code: 1006, reason: "敏感文本" });
  document.visibilityState = "visible";
  sockets[1].open();
  t.mock.timers.tick(8_000);
  t.mock.timers.tick(2_000);
  sockets[2].open();
  sockets[2].receive({ proto: "MsgSecret", result: true });
  sockets[2].receive(login);
  const report = sockets[2].sent.find(m => m.disconnectReason);
  assert.equal(report.disconnectReason, "连接关闭");
  assert.equal(report.disconnectCode, 1006);
  assert.equal(report.foreground, false);
  assert.equal(report.retryFailures, 1);
  assert.ok(!JSON.stringify(sockets[2].sent).includes("敏感文本"));
});

test("切换账号后不补报其他玩家的掉线", async (t) => {
  const { NetManager, sockets } = await createConnectionFixture(t);
  NetManager.connect(endpoints);
  sockets[0].open();
  sockets[0].receive({ proto: "MsgSecret", result: true });
  sockets[0].receive({ proto: "MsgLogin", result: true, account: "甲" });
  sockets[0].close(1006);
  sockets[1].open();
  sockets[1].receive({ proto: "MsgSecret", result: true });
  sockets[1].receive({ proto: "MsgLogin", result: true, account: "乙" });
  assert.ok(sockets[1].sent.every(m => !m.disconnectReason));
});

test("已建立的连接给慢心跳完整的回包时间", async (t) => {
  const { NetManager, sockets } = await createConnectionFixture(t);
  NetManager.connect(endpoints);
  const socket = sockets[0];
  socket.open();
  socket.receive({ proto: "MsgSecret", result: true });
  t.mock.timers.tick(50);
  socket.pongDelay = 7_800;
  t.mock.timers.tick(4_950);
  t.mock.timers.tick(5_000);
  assert.equal(sockets.length, 1);
  assert.equal(socket.closeCode, undefined);
  t.mock.timers.tick(2_800);
  assert.equal(NetManager.state, "connected");
  assert.equal(NetManager.getDiagnostics().rttMs, 7_800);
});

test("三秒延迟下丢失一包后等到下一次心跳，但持续失联仍有截止时间", async t => {
  const { NetManager, sockets } = await createConnectionFixture(t);
  NetManager.connect([endpoints[0]]);
  const socket = sockets[0];
  socket.pongDelay = 3_000;
  socket.open();
  t.mock.timers.tick(3_000);
  socket.receive({ proto: "MsgSecret", result: true });
  t.mock.timers.tick(3_000);
  socket.pongDelay = null;
  t.mock.timers.tick(2_000);
  socket.pongDelay = 3_500;
  t.mock.timers.tick(5_000);
  t.mock.timers.tick(3_500);
  assert.equal(NetManager.getDiagnostics().rttMs, 3_500);
  assert.equal(socket.closeCode, undefined);
  socket.pongDelay = null;
  t.mock.timers.tick(1_500);
  t.mock.timers.tick(8_999);
  assert.equal(socket.closeCode, undefined);
  t.mock.timers.tick(1);
  assert.equal(socket.closeCode, 4000);
});

test("前台心跳失联按实际八秒截止，提前握手的备用线路只在接管后恢复一次账号", async (t) => {
  const { NetManager, sockets, eventBus } = await createConnectionFixture(t);
  const messages = [];
  eventBus.on("message", ({ proto }) => {
    messages.push(proto);
    if (proto === "MsgSecret") NetManager.send({ proto: "MsgLogin", resume: true });
  });
  NetManager.connect(endpoints);
  const primary = sockets[0];
  primary.open();
  primary.receive({ proto: "MsgSecret", result: true });
  t.mock.timers.tick(50);
  primary.pongDelay = null;
  t.mock.timers.tick(4_950);
  t.mock.timers.tick(5_500);
  const standby = sockets[1];
  assert.equal(standby?.url, endpoints[1]);
  standby.open();
  standby.receive({ proto: "MsgSecret", result: true });
  standby.receive({ proto: "MsgGameState", tick: 99 });
  t.mock.timers.tick(2_499);
  assert.deepEqual(messages, ["MsgSecret"]);
  assert.deepEqual(standby.sent.map(m => m.proto), ["MsgSecret"]);
  assert.equal(primary.closeCode, undefined);
  t.mock.timers.tick(1);
  assert.equal(primary.closeCode, 4000);
  assert.equal(sockets.length, 2);
  assert.equal(standby.sent.filter(m => m.proto === "MsgSecret").length, 1);
  assert.equal(standby.sent.filter(m => m.proto === "MsgLogin" && m.resume).length, 1);
  assert.equal(NetManager.getDiagnostics().rttMs, null);
  assert.equal(NetManager.getDiagnostics().reconnectCount, 1);
  primary.receive({ proto: "MsgSessionReplaced" });
  assert.equal(NetManager.state, "recovering");
});

test("慢回包赶在截止前返回会撤销预连接，旧心跳和重复回包不影响新探测", async (t) => {
  const { NetManager, sockets } = await createConnectionFixture(t);
  NetManager.connect(endpoints);
  const primary = sockets[0];
  primary.pongDelay = null;
  primary.open();
  primary.receive({ proto: "MsgSecret", result: true });
  const firstPing = primary.sent.find(m => m.proto === "MsgPing");
  t.mock.timers.tick(5_500);
  const standby = sockets[1];
  standby.open();
  standby.receive({ proto: "MsgSecret", result: true });
  t.mock.timers.tick(2_300);
  primary.receive(primary.sent.filter(m => m.proto === "MsgPing").at(-1));
  assert.equal(standby.readyState, 3);
  t.mock.timers.tick(2_200);
  assert.equal(NetManager.state, "connected");
  t.mock.timers.tick(7_900);
  primary.receive(firstPing);
  t.mock.timers.tick(100);
  assert.equal(primary.closeCode, 4000);
});

async function stalledSession(t) {
  const fixture = await createConnectionFixture(t);
  const { NetManager, sockets } = fixture;
  NetManager.connect(endpoints);
  const primary = sockets[0];
  primary.open();
  primary.receive({ proto: "MsgSecret", result: true });
  primary.receive({ proto: "MsgLogin", result: true, account: "测试玩家" });
  t.mock.timers.tick(50);
  primary.pongDelay = null;
  t.mock.timers.tick(4_950);
  t.mock.timers.tick(3_000);
  const standby = sockets[1];
  assert.equal(standby?.url, endpoints[1]);
  return { ...fixture, primary, standby };
}

test("双线同时卡顿时原线路先恢复，保留登录且不通知掉线", async t => {
  const { NetManager, primary, standby, eventBus } = await stalledSession(t);
  let losses = 0;
  eventBus.on("close", () => losses++);
  t.mock.timers.tick(5_500);
  assert.equal(primary.closeCode, undefined);
  primary.receive(primary.sent.filter(m => m.proto === "MsgPing").at(-1));
  assert.equal(standby.readyState, 3);
  t.mock.timers.tick(3_000);
  assert.equal(NetManager.state, "connected");
  assert.equal(losses, 0);
});

test("心跳截止后备用线路先握手，立即接管且只重登一次", async t => {
  const { primary, standby, eventBus } = await stalledSession(t);
  let resumed = 0;
  eventBus.on("reconnected", () => resumed++);
  t.mock.timers.tick(5_500);
  assert.equal(primary.closeCode, undefined);
  standby.open();
  standby.receive({ proto: "MsgSecret", result: true });
  assert.equal(primary.closeCode, 4000);
  t.mock.timers.tick(3_000);
  assert.equal(resumed, 1);
  assert.equal(standby.closeCode, undefined);
});

test("双线均无响应时额外等待最多三秒，不会无限延长", async t => {
  const { primary } = await stalledSession(t);
  t.mock.timers.tick(7_999);
  assert.equal(primary.closeCode, undefined);
  t.mock.timers.tick(1);
  assert.equal(primary.closeCode, 4000);
});

test("掉线恢复后两分钟内不因一般延迟主动切回，失联仍立即启动备用线路", async t => {
  const { NetManager, sockets } = await createConnectionFixture(t);
  NetManager.setLatencySwitchGuard(() => true);
  NetManager.connect(endpoints);
  const login = { proto: "MsgLogin", result: true, account: "测试玩家" };
  sockets[0].open();
  sockets[0].receive({ proto: "MsgSecret", result: true });
  sockets[0].receive(login);
  sockets[0].finishClose(1006);
  const backup = sockets[1];
  backup.pongDelay = 450;
  backup.open();
  backup.receive({ proto: "MsgSecret", result: true });
  backup.receive(login);
  NetManager.finishRecovery();
  for (let i = 0; i < 20; i++) {
    t.mock.timers.tick(450);
    t.mock.timers.tick(4_550);
  }
  assert.equal(sockets.length, 2);
  backup.finishClose(1006);
  assert.equal(sockets[2].url, endpoints[0]);
});

test("页面切回前台先验证原连接，重复唤醒不会中断握手或重复发送心跳", async (t) => {
  const { NetManager, sockets, document } = await createConnectionFixture(t);
  NetManager.connect(endpoints);
  const primary = sockets[0];
  primary.open();
  NetManager.handleForegroundResume(endpoints);
  assert.equal(sockets.length, 1);
  primary.receive({ proto: "MsgSecret", result: true });
  t.mock.timers.tick(50);
  document.visibilityState = "hidden";
  NetManager.handleBackground();
  primary.pongDelay = null;
  t.mock.timers.tick(30_000);
  const before = primary.sent.length;
  document.visibilityState = "visible";
  primary.pongDelay = 100;
  NetManager.handleForegroundResume(endpoints);
  NetManager.handleForegroundResume(endpoints);
  assert.equal(primary.sent.length, before + 1);
  t.mock.timers.tick(100);
  assert.equal(sockets.length, 1);
  assert.equal(NetManager.getDiagnostics().rttMs, 100);
  assert.equal(NetManager.state, "connected");
});

async function slowGame(t, rtt = 1_600, routes = endpoints) {
  const fixture = await createConnectionFixture(t);
  const { NetManager, sockets } = fixture;
  const game = {
    mode: "Player", viewerKind: "player", roomId: "网络验证", openingStage: "Playing",
    currentTurn: false, snapshotConnectionEpoch: 3,
  };
  const net = { loggedIn: true, account: "验证账号", spectateState: "idle", roomOperation: "idle", matchState: "matched", connectionEpoch: 3 };
  const hook = ts.transpileModule(await readSource("../src/hooks/useNet.ts"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const deps = {
    "@/net/HomeProtocol": { getSavedLoginAccount: () => "验证账号" },
    "@/store/netStore": { useNetStore: { getState: () => net } },
    "@/store/gameStore": { useGameStore: { getState: () => game } },
  };
  const guard = runInNewContext(hook + "\ncanSwitchForLatency", {
    exports: {}, require: name => deps[name] ?? {},
  });
  NetManager.setLatencySwitchGuard(guard);
  NetManager.connect(routes);
  const primary = sockets[0];
  primary.pongDelay = rtt;
  primary.open();
  primary.receive({ proto: "MsgSecret", result: true });
  t.mock.timers.tick(rtt);
  t.mock.timers.tick(5_000 - rtt);
  t.mock.timers.tick(rtt);
  assert.equal(sockets.length, 1, "一两次卡顿不应触发探测");
  t.mock.timers.tick(5_000 - rtt);
  t.mock.timers.tick(rtt);
  return { ...fixture, primary, game, net, guard };
}

test("持续 450 毫秒时可切回实测 60 毫秒的直连，接管后保留冷却期", async t => {
  const { NetManager, sockets, primary } = await slowGame(t, 450, [...endpoints].reverse());
  const direct = sockets[1];
  direct.pongDelay = 60;
  direct.open();
  direct.receive({ proto: "MsgSecret", result: true });
  for (let i = 0; i < 3; i++) t.mock.timers.tick(60);
  assert.equal(primary.closeCode, 4005);
  assert.equal(NetManager.getDiagnostics().endpointHost, "direct.grand-umi.com");
  NetManager.finishRecovery();
  direct.pongDelay = 500;
  for (let i = 0; i < 5; i++) {
    t.mock.timers.tick(500);
    t.mock.timers.tick(4_500);
  }
  assert.equal(sockets.length, 2);
});

test("450 毫秒与 300 毫秒的差距不足以切线，稳定直连不额外建连", async t => {
  const { sockets, primary } = await slowGame(t, 450);
  sockets[1].pongDelay = 300;
  sockets[1].open();
  sockets[1].receive({ proto: "MsgSecret", result: true });
  t.mock.timers.tick(300);
  assert.equal(sockets[1].readyState, 3);
  assert.equal(primary.closeCode, undefined);
  primary.pongDelay = 60;
  for (let i = 0; i < 15; i++) {
    t.mock.timers.tick(4_940);
    t.mock.timers.tick(60);
  }
  assert.equal(sockets.length, 2);
});

test("持续高延迟且正在等待对手，备用线路实测三次明显更快才接管", async (t) => {
  const { NetManager, eventBus, sockets, primary } = await slowGame(t);
  let losses = 0;
  eventBus.on("close", () => losses++);
  eventBus.on("reconnected", () => NetManager.send({ proto: "MsgLogin", resume: true }));
  const standby = sockets[1];
  standby.open();
  standby.receive({ proto: "MsgSecret", result: true });
  for (let i = 0; i < 3; i++) {
    assert.equal(primary.closeCode, undefined);
    assert.ok(!standby.sent.some(m => m.proto === "MsgLogin"));
    t.mock.timers.tick(50);
  }
  assert.equal(primary.closeCode, 4005);
  assert.equal(losses, 1);
  assert.equal(NetManager.getDiagnostics().endpointHost, "grand-umi.com");
  assert.equal(standby.sent.filter(m => m.proto === "MsgLogin").length, 1);
  NetManager.finishRecovery();
  t.mock.timers.tick(50);
  assert.equal(NetManager.getDiagnostics().rttP95Ms, 50);
  assert.equal(sockets.length, 2);
});

test("备用线路也慢时保留原连接，短时间内不反复测速", async (t) => {
  const { NetManager, sockets, primary } = await slowGame(t);
  const standby = sockets[1];
  standby.pongDelay = 750;
  standby.open();
  standby.receive({ proto: "MsgSecret", result: true });
  t.mock.timers.tick(750);
  assert.equal(standby.readyState, 3);
  t.mock.timers.tick(2_650);
  t.mock.timers.tick(1_600);
  assert.equal(sockets.length, 2);
  assert.equal(primary.closeCode, undefined);
  assert.equal(NetManager.state, "connected");
});

test("探测无响应时关闭备用连接，不影响原线路心跳和登录状态", async (t) => {
  const { NetManager, sockets, primary } = await slowGame(t);
  const standby = sockets[1];
  standby.open();
  t.mock.timers.tick(4_000);
  assert.equal(standby.readyState, 3);
  standby.receive({ proto: "MsgSecret", result: true });
  assert.equal(primary.closeCode, undefined);
  assert.equal(NetManager.state, "connected");
  assert.equal(NetManager.getDiagnostics().reconnectCount, 0);
});

test("单线路失联仍按退避重试，网络恢复只打断等待一次", async (t) => {
  const { NetManager, sockets } = await createConnectionFixture(t);
  NetManager.connect(endpoints[0]);
  const primary = sockets[0];
  primary.pongDelay = null;
  primary.open();
  primary.receive({ proto: "MsgSecret", result: true });
  t.mock.timers.tick(8_000);
  assert.equal(primary.closeCode, 4000);
  assert.equal(sockets.length, 1);
  NetManager.handleForegroundResume(endpoints[0]);
  NetManager.handleForegroundResume(endpoints[0]);
  t.mock.timers.tick(2_000);
  assert.equal(sockets.length, 2);
  assert.equal(sockets[1].url, endpoints[0]);
  assert.equal(sockets[1].closeCode, undefined);
});

test("测速期间轮到自己、需要响应或观战等情形均不允许主动换线", async (t) => {
  const { NetManager, sockets, primary, net, game, guard } = await slowGame(t);
  for (const key of ["battle", "isPending", "pendingPrompt", "practice", "isGameOver", "currentTurn"]) {
    game[key] = true;
    assert.equal(guard(), false, key);
    game[key] = false;
  }
  net.connectionEpoch++;
  assert.equal(guard(), false);
  net.connectionEpoch--;
  net.spectateState = "watching";
  assert.equal(guard(), false);
  net.spectateState = "idle";
  net.account = "其他账号";
  assert.equal(guard(), false);
  net.account = "验证账号";
  const standby = sockets[1];
  standby.open();
  standby.receive({ proto: "MsgSecret", result: true });
  t.mock.timers.tick(50);
  t.mock.timers.tick(50);
  game.currentTurn = true;
  t.mock.timers.tick(50);
  assert.equal(standby.readyState, 3);
  assert.equal(primary.closeCode, undefined);
  assert.equal(NetManager.state, "connected");
});

test("异地登录会同时销毁预连接，迟到的握手和唤醒事件不会夺回会话", async (t) => {
  const { NetManager, sockets, primary } = await slowGame(t);
  const standby = sockets[1];
  standby.open();
  primary.receive({ proto: "MsgSessionReplaced" });
  standby.receive({ proto: "MsgSecret", result: true });
  NetManager.handleForegroundResume(endpoints);
  t.mock.timers.tick(15_000);
  assert.equal(NetManager.state, "disconnected");
  assert.equal(standby.readyState, 3);
  assert.equal(sockets.length, 2);
  assert.deepEqual(standby.sent.map(m => m.proto), ["MsgSecret"]);
});

test("心跳正常但登录回包丢失时自动换线，迟到回包和旧计时器不影响新会话", async (t) => {
  const { NetManager, eventBus, sockets } = await createConnectionFixture(t);
  eventBus.on("message", ({ proto }) => {
    if (proto === "MsgSecret" && NetManager.send({ proto: "MsgLogin", resume: true })) NetManager.startLoginRecovery();
    if (proto === "MsgLogin") NetManager.finishRecovery();
  });

  NetManager.connect(endpoints);
  sockets[0].open();
  sockets[0].receive({ proto: "MsgSecret", result: true });
  assert.equal(NetManager.state, "recovering");
  t.mock.timers.tick(5_001);
  t.mock.timers.tick(4_998);
  assert.equal(NetManager.state, "recovering");
  assert.ok(sockets[0].sent.filter(({ proto }) => proto === "MsgPing").length >= 2);
  t.mock.timers.tick(1);
  assert.equal(sockets[0].closeCode, 4004);
  assert.equal(sockets[1].url, endpoints[1]);
  sockets[1].open();
  sockets[1].receive({ proto: "MsgSecret", result: true });
  sockets[0].receive({ proto: "MsgLogin", result: true });
  assert.equal(NetManager.state, "recovering");
  sockets[1].receive({ proto: "MsgLogin", result: true });
  assert.equal(NetManager.state, "connected");
  t.mock.timers.tick(5_051);
  t.mock.timers.tick(5_051);
  assert.equal(sockets.length, 2);
});

test("重连等待可以由玩家或浏览器恢复联网事件立即打断", async () => {
  const [manager, hook, login, overlay] = await Promise.all([
    readSource("../src/net/NetManager.ts"),
    readSource("../src/hooks/useNet.ts"),
    readSource("../src/components/home/LoginPanel.tsx"),
    readSource("../src/components/game/ReconnectOverlay.tsx"),
  ]);

  assert.match(manager, /retryNow\(url\?: string \| readonly string\[\]\)/);
  assert.match(manager, /restartConnectionNow\(url, "立即切换线路重连"\)/);
  assert.match(manager, /socket\?\.close\(4002, closeReason\)/);
  assert.match(hook, /window\.addEventListener\("online", onBrowserOnline\)/);
  assert.match(hook, /window\.removeEventListener\("online", onBrowserOnline\)/);
  assert.match(login, /立即换线重试/);
  assert.match(overlay, /立即换线重试/);
});

test("首次连接与登录重试共用端点选择逻辑", async () => {
  const [hook, login] = await Promise.all([
    readSource("../src/hooks/useNet.ts"),
    readSource("../src/components/home/LoginPanel.tsx"),
  ]);

  assert.match(hook, /refreshWebSocketEndpoints\(\)\.then\(\(endpoints\)/);
  assert.match(hook, /NetManager\.connect\(endpoints\)/);
  assert.doesNotMatch(hook, /NetManager\.connect\(getWebSocketEndpoints\(\)\)/);
  assert.match(login, /NetManager\.connect\(getWebSocketEndpoints\(\)\)/);
});

test("线路清单支持运行时刷新且失败时回退缓存", async () => {
  const source = await readSource("../src/net/wsEndpoint.ts");

  assert.match(source, /fetch\(`\$\{RUNTIME_CONFIG_PATH\}\?t=\$\{Date\.now\(\)\}`/);
  assert.match(source, /cache: "no-store"/);
  assert.match(source, /RUNTIME_CACHE_TTL_MS = 10 \* 60 \* 1000/);
  assert.match(source, /window\.location\.protocol !== "https:" \|\| url\.protocol === "wss:"/);
});

test("连接恢复包含抖动、线路熔断、成功线路记忆和前台唤醒探测", async () => {
  const [manager, hook] = await Promise.all([
    readSource("../src/net/NetManager.ts"),
    readSource("../src/hooks/useNet.ts"),
  ]);

  assert.match(manager, /CIRCUIT_FAILURE_THRESHOLD = 2/);
  assert.match(manager, /CIRCUIT_OPEN_MS = 45_000/);
  assert.match(manager, /0\.75 \+ Math\.random\(\) \* 0\.5/);
  assert.match(manager, /this\.endpointPreferences\.rank\(endpoints\)/);
  assert.match(manager, /handleForegroundResume/);
  assert.match(hook, /visibilitychange/);
  assert.match(hook, /pageshow/);
  assert.match(hook, /refreshWebSocketEndpoints/);
});

test("增量断档首次发送失败会重试，完整包到达时取消等待", async t => {
  const { NetManager: net, sockets, eventBus } = await createConnectionFixture(t);
  const ticks = [];
  eventBus.on("message", m => { if (m.proto === "MsgGameState") ticks.push(m.tick); });
  net.connect(endpoints);
  const socket = sockets[0];
  socket.open();
  socket.receive({proto:"MsgSecret",result:true});
  const send = socket.send.bind(socket);
  let attempts = 0;
  socket.send = data => {
    if (JSON.parse(data).proto === "MsgRequestState" && ++attempts === 1) throw Error("模拟中断");
    send(data);
  };
  const full = tick => socket.receive({proto:"MsgGameState",roomId:"同一局",tick});
  const delta = baseTick => socket.receive({proto:"MsgGameStateDelta",baseTick,tick:baseTick+1,changes:{}});
  full(1);
  delta(3);
  delta(4);
  assert.equal(attempts,1);
  t.mock.timers.tick(600);
  assert.equal(attempts,2);
  full(5);
  full(3);
  delta(5);
  t.mock.timers.tick(3200);
  assert.deepEqual(ticks,[1,5,6]);
  assert.equal(attempts,2);
  net.disconnect();
});

test("握手明确拒绝时不通知连接成功", async t => {
  const {NetManager:net, sockets, eventBus} = await createConnectionFixture(t);
  let connected = 0;
  eventBus.on("connectSucc",()=>connected++);
  net.connect(endpoints);
  sockets[0].open();
  sockets[0].receive({proto:"MsgSecret",result:false});
  assert.equal(connected,0);
  assert.notEqual(net.state,"connected");
  net.disconnect();
});

test("解析和分发故障只记录阶段和长度，不打印原始正文", async t => {
  const log = [];
  const {NetManager:net, sockets, eventBus} = await createConnectionFixture(t, (...line)=>log.push(JSON.stringify(line)));
  net.connect(endpoints);
  const socket = sockets[0];
  socket.open();
  socket.receive({proto:"MsgSecret",result:true});
  socket.onmessage({data:"测试正文"});
  socket.receive({proto:"MsgGameState",tick:1});
  socket.receive({proto:"MsgGameStateDelta",baseTick:1,tick:2,changes:null,text:"测试正文"});
  eventBus.on("message", () => { throw Error("测试正文"); });
  socket.receive({proto:"MsgFriendChat", text:"测试正文"});
  assert.match(log.join(" "),/解析.*还原快照.*分发/);
  assert.doesNotMatch(log.join(" "),/测试正文/);
  net.disconnect();
});
