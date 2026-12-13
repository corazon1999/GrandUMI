import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import ts from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRequire } from "node:module";
import { matchWinner, resultFormat, resultsHref, roundTitle } from "../src/lib/tournamentResults.ts";

test("分享链接只含赛事编号，列表支持分页和赛制筛选", () => {
  assert.equal(resultsHref(), "/tournaments/results");
  assert.equal(resultsHref("本届&stage=cut"), "/tournaments/results?id=%E6%9C%AC%E5%B1%8A%26stage%3Dcut");
  assert.equal(resultsHref(undefined, "cut", 2), "/tournaments/results?stage=cut&page=2");
  assert.equal(resultsHref(undefined, "swiss", 1), "/tournaments/results?stage=swiss");
  assert.equal(resultsHref(undefined, "未知", -1), resultsHref());
});

test("纯单败、瑞士轮直冠和瑞士轮后淘汰赛分开显示", () => {
  assert.equal(resultFormat({ swissRounds: 0, hasCut: true, bestOf: 3 }), "纯单败 · BO3");
  assert.equal(resultFormat({ swissRounds: 3, hasCut: false, bestOf: 1 }), "3 轮瑞士轮 · BO1");
  assert.equal(resultFormat({ swissRounds: 5, hasCut: true, bestOf: 3 }), "5 轮瑞士轮＋淘汰赛 · BO3");
  assert.deepEqual([4, 2, 1].map(roundTitle), ["8 强赛", "半决赛", "决赛"]);
});

test("实战局分与裁定不一致时按桌级结果标胜，空桌和双败不标胜", () => {
  const table = { number: 1, first: 7, second: 3, wins0: 2, wins1: 1 };
  assert.equal(matchWinner({ ...table, outcome: "p1" }), 3);
  assert.equal(matchWinner({ ...table, outcome: "p0" }), 7);
  assert.equal(matchWinner({ ...table, second: null, outcome: "bye" }), 7);
  for (const outcome of [null, "void", "doubleLoss"]) assert.equal(matchWinner({ ...table, outcome }), null);
});

const route = await readFile(new URL("../src/app/api/tournament-results/route.ts", import.meta.url), "utf8");
function handler(fetch) {
  const exports = {};
  const script = ts.transpileModule(route, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  vm.runInNewContext(script.outputText, {
    exports, URL, Response, fetch, require: () => ({ backendBaseUrl: () => "http://127.0.0.1:8080" }),
  });
  return exports.GET;
}

test("匿名代理仅转发公开查询参数，忽略登录凭证和私有字段且禁止缓存", async () => {
  let upstream;
  const get = handler(async (url, options) => { upstream = { url, options }; return Response.json({ items: [] }); });
  const response = await get(new Request("http://localhost/api/tournament-results?stage=swiss&page=2&account=隐藏&includeArchived=true",
    { headers: { Cookie: "token=hidden" } }));
  assert.equal(upstream.url.href, "http://127.0.0.1:8080/tournament-results?stage=swiss&page=2");
  assert.equal(upstream.options.headers, undefined);
  assert.equal(upstream.options.cache, "no-store");
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await response.json(), { items: [] });
});

test("撤回后不泄漏上游错误正文和头信息", async () => {
  for (const status of [400, 404, 500]) {
    const get = handler(async () => new Response("内部错误正文", { status, headers: { "Set-Cookie": "token=hidden" } }));
    const response = await get(new Request("http://localhost/api/tournament-results?id=test"));
    assert.equal(response.status, status === 500 ? 503 : status);
    assert.equal(response.headers.get("set-cookie"), null);
    assert.match(response.headers.get("cache-control"), /no-store/);
    assert.doesNotMatch(await response.text(), /内部错误正文/);
  }
});

test("发布选项和本人授权按钮按角色、名次和当前开放范围分别显示", async () => {
  const require = createRequire(import.meta.url);
  const source = await readFile(new URL("../src/components/home/TournamentResultControls.tsx", import.meta.url), "utf8");
  const exports = {};
  const script = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  } });
  const dependencies = {
    "@/components/ui/SiteChrome": {}, "@/components/ui/Modal": {}, "@/lib/tournamentResults": { resultsHref },
    "next/link": { default: ({ href, children }) => React.createElement("a", { href }, children) },
    "lucide-react": { Trophy: () => null },
  };
  vm.runInNewContext(script.outputText, { exports, require: name => dependencies[name] ?? require(name) });
  const render = values => renderToStaticMarkup(React.createElement(exports.ResultControls, {
    tournament: { id: "abc", standings: [], ...values }, busy: false, onAction() {},
  }));
  assert.equal(render({ canJudge: true }), "");
  const host = render({ canHost: true });
  assert.match(host, /仅公开赛果/);
  assert.match(host, /公开赛果和已授权牌表/);
  assert.doesNotMatch(host, /授权展示我的牌表|撤回赛果/);
  const own = { mine: { account: "p" }, standings: [{ account: "p", placement: 3, status: "eliminated" }] };
  assert.match(render(own), /授权展示我的牌表/);
  const granted = render({ ...own, sharingMyAwardDeck: true, resultVisibility: "decks" });
  assert.match(granted, /撤回牌表授权/);
  assert.match(granted, /tournaments\/results\?id=abc/);
  assert.doesNotMatch(granted, /撤回赛果/);
  assert.equal(render({ ...own, standings: [{ account: "p", placement: 4, status: "eliminated" }] }), "");
  assert.equal(render({ ...own, standings: [{ account: "p", placement: 3, status: "withdrawn" }] }), "");
});
