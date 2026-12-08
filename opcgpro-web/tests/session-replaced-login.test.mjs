import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const readSource = (path) => readFile(new URL(path, import.meta.url), "utf8");
const [homeProtocol, sessionReplacement] = await Promise.all([
  readSource("../src/net/HomeProtocol.ts"),
  readSource("../src/net/sessionReplacement.ts"),
].map(async (source) => ts.transpileModule(await source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText));

function loginFixture(session = new Map()) {
  const handlers = new Map();
  const sent = [];
  const net = {
    account: "", loggedIn: false, error: null,
    setError(value) { this.error = value; },
    setLoggedIn(value) { this.loggedIn = value; },
    reset() { this.account = ""; this.loggedIn = false; },
  };
  const manager = {
    startedRecoveries: 0,
    completedRecoveries: 0,
    send(message) { sent.push({ ...message }); return true; },
    startLoginRecovery() { this.startedRecoveries++; },
    finishRecovery() { this.completedRecoveries++; },
  };
  const browser = {
    window: { location: { pathname: "/home" } },
    sessionStorage: {
      getItem: (key) => session.get(key) ?? null,
      setItem: (key, value) => session.set(key, value),
      removeItem: (key) => session.delete(key),
    },
    localStorage: { getItem: () => "另一个标签页记住的账号" },
    crypto: { randomUUID: () => "原标签页编号" },
  };
  const replacementModule = { exports: {} };
  vm.runInNewContext(sessionReplacement, { ...browser, exports: replacementModule.exports });
  const dependencies = {
    "./TournamentClient": { registerTournamentProtocols() {} },
    "./NetManager": { NetManager: manager },
    "./eventBus": { eventBus: { on: (name, handler) => handlers.set(name, handler) } },
    "./sessionReplacement": replacementModule.exports,
    "@/lib/uiRelease": { browserRoute: () => browser.window.location.pathname },
    "@/store/netStore": { useNetStore: { getState: () => net } },
    "@/store/gameStore": { useGameStore: { getState: () => ({ resetGame() {} }) } },
    "@/components/ui/MessageBox": { showMessage() {} },
    "@/data/DeckMapper": { setDeckStorageAccount() {} },
  };
  const module = { exports: {} };
  vm.runInNewContext(homeProtocol, {
    ...browser, exports: module.exports, require: (name) => dependencies[name] ?? {},
  });
  module.exports.registerHomeProtocols();
  return { handlers, sent, manager, net, receive: (message) => handlers.get("message")(message) };
}

function savedSession() {
  return new Map([
    ["grandumi_auth_account", "已登录玩家"],
    ["grandumi_auth_token", "测试会话令牌"],
    ["grandumi_client_instance_id", "原标签页编号"],
  ]);
}

test("刷新后在握手成功时用本标签页的账号和令牌恢复登录", () => {
  const fixture = loginFixture(savedSession());
  assert.deepEqual(fixture.sent, []);
  fixture.receive({ proto: "MsgSecret", result: true });
  assert.deepEqual(fixture.sent, [{
    proto: "MsgLogin", account: "已登录玩家", authToken: "测试会话令牌",
    clientInstanceId: "原标签页编号", resume: true,
  }]);
  assert.equal(fixture.net.loggedIn, false, "需要等服务端确认登录");
  assert.equal(fixture.manager.startedRecoveries, 1);
  assert.equal(fixture.manager.completedRecoveries, 0);
});

test("只有记住的账号或握手被拒绝时不会自动登录", () => {
  const guest = loginFixture(new Map([["grandumi_auth_account", "已登录玩家"]]));
  guest.receive({ proto: "MsgSecret", result: true });
  assert.deepEqual(guest.sent, []);
  assert.equal(guest.manager.startedRecoveries, 0);
  assert.equal(guest.manager.completedRecoveries, 1);

  const rejectedHandshake = loginFixture(savedSession());
  rejectedHandshake.receive({ proto: "MsgSecret", result: false });
  assert.deepEqual(rejectedHandshake.sent, []);
});

test("令牌失效后清除会话凭据，再次刷新停留在访客状态", () => {
  const session = savedSession();
  const fixture = loginFixture(session);
  fixture.receive({ proto: "MsgSecret", result: true });
  fixture.receive({ proto: "MsgLogin", result: false, account: "已登录玩家", needsPassword: true });
  assert.equal(session.has("grandumi_auth_token"), false);
  assert.equal(session.has("grandumi_auth_account"), false);

  const reloaded = loginFixture(session);
  reloaded.receive({ proto: "MsgSecret", result: true });
  assert.deepEqual(reloaded.sent, []);
});

test("临时限流和数据库繁忙均保留原会话，下次连接可以继续恢复", () => {
  for (const errorCode of ["loginLimited", "databaseBusy", "accountChanging"]) {
    const session = savedSession();
    const fixture = loginFixture(session);
    fixture.receive({ proto: "MsgSecret", result: true });
    fixture.receive({ proto: "MsgLogin", result: false, account: "已登录玩家", needsPassword: errorCode !== "databaseBusy", errorCode });
    const reloaded = loginFixture(session);
    reloaded.receive({ proto: "MsgSecret", result: true });
    assert.deepEqual(reloaded.sent, fixture.sent);
    assert.equal(reloaded.sent[0].authToken, "测试会话令牌");
  }
});

test("异地登录替代时清除会话令牌，刷新也不会自动抢回登录", () => {
  const session = savedSession();
  const fixture = loginFixture(session);
  fixture.handlers.get("sessionReplaced")({ reason: "账号已在其他地方登录" });
  assert.equal(session.has("grandumi_auth_token"), false);
  assert.equal(fixture.net.error, "账号已在其他地方登录");

  const reloaded = loginFixture(session);
  reloaded.receive({ proto: "MsgSecret", result: true });
  assert.deepEqual(reloaded.sent, []);
});

test("旧版本留下的会话令牌和异地登录通知同时存在时仍保持退出", () => {
  const session = savedSession();
  session.set("grandumi_session_replaced_notice", "账号已在其他地方登录");
  const fixture = loginFixture(session);
  fixture.receive({ proto: "MsgSecret", result: true });
  assert.deepEqual(fixture.sent, []);
});

test("同账号新登录会向旧连接发送终止通知和专用关闭码", async () => {
  const server = await readSource("../../服务端WebSocket/WebSocketBridge.cs");
  const session = await readSource("../../服务端WebSocket/WsSession.cs");

  assert.match(server, /SessionReplacedCloseCode = 4009/);
  assert.match(server, /proto = "MsgSessionReplaced"/);
  assert.match(server, /if \(supersededSession is not null\)\s+SupersedeSession\(supersededSession\)/);
  assert.match(server, /IsSupersededClientInstance\(clientInstanceId\)/);
  assert.match(
    server,
    /!string\.Equals\((\w+)\.ClientInstanceId, clientInstanceId, StringComparison\.Ordinal\)\)\s+MarkClientInstanceSuperseded\(\1\.ClientInstanceId\)/,
  );
  assert.doesNotMatch(server, /superseded\.Socket\.Abort\(\)/);
  assert.match(session, /EnqueueTerminalAsync/);
});

test("旧客户端收到异地登录后停止重连并清空登录态", async () => {
  const manager = await readSource("../src/net/NetManager.ts");
  const protocol = await readSource("../src/net/HomeProtocol.ts");

  assert.match(manager, /msg\.proto === "MsgSessionReplaced"/);
  assert.match(manager, /event\.code === SESSION_REPLACED_CLOSE_CODE/);
  assert.match(manager, /this\.wasConnectedBefore = false/);
  assert.match(manager, /eventBus\.emit\("sessionReplaced"/);
  assert.match(protocol, /eventBus\.on\("sessionReplaced"[\s\S]*?resetPlayerSession\(\)/);
  assert.match(protocol, /HomeRequest\.login\(account, undefined, true\)/);
  assert.match(protocol, /clientInstanceId: getClientInstanceId\(\)/);
  assert.match(protocol, /resume,/);
  assert.match(protocol, /function resetPlayerSession\(\) \{[\s\S]*?useNetStore\.getState\(\)\.reset\(\)/);
  assert.match(protocol, /store\.setNavigateTo\("\/home"\)/);
});

test("登录面板会持续显示异地登录原因，直到玩家主动重新登录", async () => {
  const loginPanel = await readSource("../src/components/home/LoginPanel.tsx");
  const replacement = await readSource("../src/net/sessionReplacement.ts");

  assert.match(replacement, /账号已在其他地方登录，请重新登录。/);
  assert.match(loginPanel, /getSessionReplacedNotice\(\)/);
  assert.match(loginPanel, /clearSessionReplacedNotice\(\)/);
  assert.match(loginPanel, /role="alert"/);
});
