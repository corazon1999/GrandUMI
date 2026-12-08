import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";
import mitt from "mitt";
import ts from "typescript";

const readSource = (path) => readFile(new URL(path, import.meta.url), "utf8");
const endpoints = ["wss://direct.grand-umi.com/ws", "wss://grand-umi.com/ws"];

async function createConnectionFixture(t) {
  const compiled = new Map(await Promise.all(["NetManager", "eventBus", "endpointPreference", "sessionReplacement"].map(async (name) => {
    const source = await readSource(`../src/net/${name}.ts`);
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    });
    return [`./${name}`, outputText];
  })));
  const sockets = [];
  class Socket {
    static OPEN = 1;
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
      const message = JSON.parse(data);
      this.sent.push(message);
      if (message.proto === "MsgPing" && this.pongDelay !== null) {
        setTimeout(() => this.receive(message), this.pongDelay);
      }
    }

    receive(message) {
      this.onmessage({ data: JSON.stringify(message) });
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
    WebSocket: Socket, Date, URL, setTimeout, clearTimeout, setInterval, clearInterval,
    console: { ...console, info() {}, log() {}, warn() {} },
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

  return { ...load("./NetManager"), ...load("./eventBus"), sockets };
}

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
