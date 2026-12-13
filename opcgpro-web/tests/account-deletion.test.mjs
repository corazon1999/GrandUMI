import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { webcrypto } from "node:crypto";
import mitt from "mitt";
import ts from "typescript";

const source = readFileSync(new URL("../src/net/AccountDeletionClient.ts", import.meta.url), "utf8");
const client = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;

function fixture(online = true) {
  const bus = mitt();
  const sent = [];
  const results = [];
  const timers = new Set();
  const api = {};
  const dependencies = {
    "@/net/eventBus": { eventBus: bus },
    "@/net/NetManager": { NetManager: { send: message => { sent.push(message); return online; } } },
  };
  vm.runInNewContext(client, {
    exports: api, require: key => dependencies[key], crypto: webcrypto,
    window: {
      setTimeout(callback) { timers.add(callback); return callback; },
      clearTimeout(callback) { timers.delete(callback); },
    },
  });
  return {
    bus, sent, results, timers,
    request(fields = { action: "status" }) {
      const controller = new AbortController();
      api.requestAccountDeletion("test01", fields, controller.signal, (value, error) => results.push({ value, error }));
      return controller;
    },
    reply(fields, request = sent.at(-1)) {
      bus.emit("message", {
        proto: "MsgAccountDeletion", requestId: request.requestId, result: true,
        mode: "rehearsal", state: "idle", revision: "a".repeat(32), ...fields,
      });
    },
    checkClean() {
      assert.equal(timers.size, 0);
      assert.equal(bus.all.get("message")?.length, 0);
      assert.equal(bus.all.get("close")?.length, 0);
    },
  };
}

test("查询不带密码，关闭重开后拒绝前一请求的迟到响应", () => {
  const f = fixture();
  f.request().abort();
  f.checkClean();
  f.request();
  assert.deepEqual(Object.keys(f.sent[1]).sort(), ["account", "action", "proto", "requestId"]);
  assert.equal(f.sent[1].account, "test01");
  assert.match(f.sent[1].requestId, /^[0-9a-f]{32}$/);
  assert.notEqual(f.sent[0].requestId, f.sent[1].requestId);
  f.reply({}, f.sent[0]);
  assert.equal(f.results.length, 0);
  f.reply({});
  assert.equal(f.results[0].value.state, "idle");
  assert.equal(f.results[0].error, "");
  f.checkClean();
});

test("申请保留服务端版本和明确的演练确认，撤销依据最新申请编号", () => {
  const f = fixture();
  f.request({ action: "apply", mode: "rehearsal", revision: "a".repeat(32),
    accepted: true, confirmation: "确认演练", currentPassword: "仅测试" });
  assert.equal(f.sent[0].confirmation, "确认演练");
  assert.equal(f.sent[0].accepted, true);
  assert.equal(f.sent[0].mode, "rehearsal");
  f.reply({ revision: "b".repeat(32), state: "pending", serverNow: 1000, dueAt: 31000 });
  const pending = f.results[0].value;
  assert.equal(pending.dueAt - pending.serverNow, 30_000);
  f.request({ action: "cancel", revision: pending.revision, mode: pending.mode, currentPassword: "仅测试" });
  assert.equal(f.sent[1].revision, "b".repeat(32));
  f.reply({ state: "cancelled" });
  assert.equal(f.results[1].value.state, "cancelled");
  f.checkClean();
});

test("未知环境、无效期限、缺少版本及越权回包均不开放表单", () => {
  for (const fields of [
    { mode: "disabled", result: false, logStr: "共享账号受保护" },
    { mode: "production" }, { state: "pending" }, { state: "pending", dueAt: 1e22, serverNow: 1 },
    { revision: null }, { state: "completed", mode: "standalone" },
  ]) {
    const f = fixture();
    f.request();
    f.reply(fields);
    assert.equal(f.results[0].value, null);
    assert.ok(f.results[0].error);
    f.checkClean();
  }
});

test("超时、断线和发送失败清理订阅，不自动重试敏感请求", () => {
  for (const reason of ["超时", "断线", "发送失败"]) {
    const f = fixture(reason !== "发送失败");
    f.request({ action: "cancel", currentPassword: "仅测试" });
    if (reason === "超时") [...f.timers][0]();
    if (reason === "断线") f.bus.emit("close");
    f.reply({ state: "cancelled" });
    assert.equal(f.sent.length, 1);
    assert.equal(f.results.length, 1);
    assert.equal(f.results[0].value, null);
    assert.match(f.results[0].error, /刷新/);
    f.checkClean();
  }
});
