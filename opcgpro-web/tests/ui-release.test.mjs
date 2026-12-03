import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { once } from "node:events";
import scope from "../scripts/ui-release-scope.cjs";
import server from "../scripts/ui-server.cjs";

function scratch(t) {
  const base = process.env.GRANDUMI_TEST_TEMP_ROOT;
  assert.ok(base, "请指定项目验证目录 GRANDUMI_TEST_TEMP_ROOT");
  const dir = fs.mkdtempSync(path.join(base, "ui-release-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("纯展示门禁按完整树比较，覆盖协议依赖、混合提交和回退分叉", t => {
  const repo = scratch(t);
  const git = (...args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" }).trim();
  git("init", "-q");
  git("config", "user.name", "网页发布测试");
  git("config", "user.email", "test@localhost");
  const component = "opcgpro-web/src/components/Button.tsx";
  const write = (file, value) => {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), value);
    git("add", "--", file);
  };
  const commit = () => { git("commit", "-qm", "测试"); return git("rev-parse", "HEAD"); };
  write(component, 'export const Button = () => <button className="a">出牌</button>');
  const base = commit();
  write(component, 'export const Button = () => <button className="b">确认出牌</button>');
  write("opcgpro-web/src/components/x.module.css", ".b { padding: 4px; }");
  const pure = commit();
  scope.inspect(repo, base, pure);
  write(component, 'export const Button = () => <button onClick={() => fetch("/api/new")}>确认出牌</button>');
  const click = commit();
  assert.throws(() => scope.inspect(repo, pure, click), /Button\.tsx/);
  git("checkout", "-q", "--detach", pure);
  write("protocol/contracts/game.json", "{}");
  commit();
  write("opcgpro-web/src/components/x.module.css", ".b { padding: 8px; }");
  const mixed = commit();
  assert.throws(() => scope.inspect(repo, base, mixed), /protocol\/contracts/);
  assert.throws(() => scope.inspect(repo, click, mixed));
});

test("连续发布与回退仅切换新入口，已打开的版本仍处理页面和分块请求", async t => {
  const state = scratch(t);
  const [a, b, c] = ["a", "b", "c"].map(ch => ch.repeat(40));
  fs.mkdirSync(path.join(state, "available"));
  const sockets = new Map();
  for (const id of [b, c]) {
    fs.writeFileSync(path.join(state, "available", id), "");
    const socket = process.platform === "win32" ? "\\\\.\\pipe\\ui-" + randomUUID() : path.join(state, id[0] + ".sock");
    const handle = http.createServer((req, res) => res.end(id + req.url));
    handle.listen(socket);
    await once(handle, "listening");
    sockets.set(id, socket);
    t.after(() => handle.close());
  }
  const entry = http.createServer(server.gateway({ baseline: a, state, socketFor: id => sockets.get(id),
    render: (req, res) => res.end(a + req.url) }));
  entry.listen(0, "127.0.0.1");
  await once(entry, "listening");
  t.after(() => entry.close());
  const origin = "http://127.0.0.1:" + entry.address().port;
  for (const id of [a, b, c, b]) {
    fs.writeFileSync(path.join(state, "active"), id);
    const response = await fetch(origin + "/home?view=lobby", { redirect: "manual" });
    assert.equal(response.headers.get("location"), "/ui/" + id + "/home?view=lobby");
    assert.match(response.headers.get("cache-control"), /no-store/);
    const recover = await fetch(origin + "/recover", { redirect: "manual" });
    assert.equal(recover.headers.get("location"), "/ui/" + id + "/recover");
    assert.equal((await (await fetch(origin + "/ui-version.json")).json()).active, id);
    for (const pinned of [a, b, c]) {
      const route = "/ui/" + pinned + "/game?_rsc=abc";
      assert.equal(await (await fetch(origin + route, { headers: { rsc: "1" } })).text(), pinned + route);
      const chunk = "/ui/" + pinned + "/_next/static/chunks/lazy.js";
      assert.equal(await (await fetch(origin + chunk)).text(), pinned + chunk);
    }
  }
  assert.equal((await fetch(origin + "/ui/" + "4".repeat(40) + "/game")).status, 404);
});
