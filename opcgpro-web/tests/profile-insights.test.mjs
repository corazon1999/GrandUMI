import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import ts from "typescript";
import mitt from "mitt";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const require = createRequire(import.meta.url);
const source = path => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");

// 直接运行组件和消息订阅代码，仅替换网络、会话与测试夹具。
function load(path, deps) {
  const exports = {};
  const js = ts.transpileModule(source(path), {
    fileName: path,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  new Function("exports", "require", js)(exports, name => deps[name] ?? require(name));
  return exports;
}

function connection() {
  const eventBus = mitt();
  const state = { account: "本人" };
  const sent = [];
  const api = load("net/profileInsights.ts", {
    "./eventBus": { eventBus },
    "./NetManager": { NetManager: { send: message => Boolean(sent.push(message)) } },
    "@/store/netStore": { useNetStore: { getState: () => state } },
  });
  const respond = (index, data) => eventBus.emit("message", {
    proto: "MsgProfileInsights", requestId: sent[index].requestId, result: true, data,
  });
  return { api, eventBus, state, sent, respond };
}

test("不同模式回包乱序仍独立匹配，结算申请只上传房间编号", async () => {
  const { api, eventBus, sent, respond } = connection();
  const first = api.requestInsights("ratings", { mode: "standard" });
  const second = api.requestInsights("ratings", { mode: "wild" });
  const third = api.requestInsights("addOpponent", { roomId: "本局" });
  assert.deepEqual(Object.keys(sent[2]).sort(), ["action", "proto", "requestId", "roomId"]);
  respond(1, { days: ["超限"] });
  respond(0, { days: ["标准"] });
  respond(2, { accepted: false });
  assert.deepEqual(await first, { days: ["标准"] });
  assert.deepEqual(await second, { days: ["超限"] });
  assert.deepEqual(await third, { accepted: false });
  assert.equal(eventBus.all.get("message").length, 0);
});

test("退出、切换账号及取消查询时不接收旧好友资料", async () => {
  const { api, eventBus, state, respond } = connection();
  const first = api.requestInsights("friend", { friend: "好友" });
  state.account = "另一账号";
  respond(0, { links: ["不可见"] });
  await assert.rejects(first);
  const second = api.requestInsights("privacy", {});
  eventBus.emit("close");
  await assert.rejects(second);
  const controller = new AbortController();
  const third = api.requestInsights("ratings", { mode: "wild" }, controller.signal);
  controller.abort();
  await assert.rejects(third);
  assert.equal(eventBus.all.get("message").length, 0);
  assert.equal(eventBus.all.get("close").length, 0);
});

test("匹配分曲线展示有结算的日期，单日也可读，未参赛不造数据", () => {
  const days = [];
  const { DailyRatingChart } = load("components/home/RankInsights.tsx", {
    "@/net/profileInsights": { useProfileQuery: () => ({ data: { days } }) },
  });
  const render = () => renderToStaticMarkup(React.createElement(DailyRatingChart));
  assert.match(render(), /还没有排位结算/);
  days.push({ day: "2026-12-01", before: 1500, after: 1500, games: 2 });
  assert.doesNotMatch(render(), /NaN|Infinity/);
  days.push({ day: "2026-12-09", before: 1500, after: 1532.5, games: 3 });
  const html = render();
  assert.match(html, /2026-12-09 · 3 场/);
  assert.match(html, /\+32.5/);
  assert.doesNotMatch(html, /2026-12-02/);
});

test("地区筛选仍显示全服段位人数和占比，空榜可以退出筛选", () => {
  const { api } = connection();
  const { RankFilters } = load("components/home/RankInsights.tsx", { "@/net/profileInsights": api });
  const render = population => renderToStaticMarkup(React.createElement(RankFilters, {
    region: "CN", data: { regions: ["JP"], population },
  }));
  const html = render([{ tier: "船长", count: 2 }, { tier: "副船长", count: 198 }]);
  assert.match(html, /上榜 200 人/);
  assert.match(html, /99.0%/);
  assert.match(html, /中国/);
  assert.match(html, /日本/);
  assert.match(render([]), /全部地区/);
  assert.doesNotMatch(render([]), /NaN|Infinity/);
});
