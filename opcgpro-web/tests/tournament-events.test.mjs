import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { eventApplication, tournamentCalendar } from "../src/lib/tournamentEvents.ts";
import { tournamentHref } from "../src/lib/tournamentHref.ts";

test("报名条件按卡号去重并保留原赛制字段", () => {
  const input = eventApplication({
    name: "测试主题赛", bestOf: "3", swissRounds: "0", entryCode: " 海风7788 ", autoStart: "on", hideLeaders: "on",
    allowedLeaders: " op15-001，OP01-001\nOP15-001", bannedLeaders: "ST37-001；P-117",
  });
  assert.deepEqual(input.allowedLeaders, ["OP15-001", "OP01-001"]);
  assert.deepEqual(input.bannedLeaders, ["ST37-001", "P-117"]);
  assert.equal(input.entryCode, "海风7788");
  assert.equal(input.hideLeaders, true);
  assert.equal(input.autoStart, true);
  assert.equal(input.bestOf, "3");
  assert.equal(input.swissRounds, "0");
  assert.equal(eventApplication({}).autoStart, false);
  assert.equal(eventApplication({ clearEntryCode: "on" }).clearEntryCode, true);
});

test("提交前拦截冲突名单和不完整口令", () => {
  assert.throws(() => eventApplication({ allowedLeaders: "OP15-001", bannedLeaders: "op15-001" }), /同时/);
  assert.throws(() => eventApplication({ allowedLeaders: "OP15" }), /卡号/);
  assert.throws(() => eventApplication({ entryCode: "123" }), /口令/);
  assert.throws(() => eventApplication({ entryCode: "1234", clearEntryCode: "on" }), /移除/);
});

test("日历只含公开时间、独立赛事链接与两次本地提醒，按字节折行并转义注入", () => {
  const t = {
    id: "event01", revision: 6, name: "主题赛,甲;乙\\分组\r\nEND:VEVENT\n" + "海风🏆".repeat(35),
    startsAt: Date.parse("2026-12-14T18:30:00+08:00"), entryCode: "不可公开", deckRaw: "OP15-001",
  };
  const url = new URL(tournamentHref(t.id), "https://local.example.test");
  const file = tournamentCalendar(t, url, Date.parse("2026-12-13T00:00:00Z"));
  assert.ok(file.endsWith("END:VCALENDAR\r\n"));
  for (const line of file.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75);
  const unfolded = file.replace(/\r\n /g, "");
  assert.ok(unfolded.includes("SUMMARY:主题赛\\,甲\\;乙\\\\分组\\nEND:VEVENT\\n" + "海风🏆".repeat(35)));
  assert.equal(unfolded.split("\r\nEND:VEVENT\r\n").length, 2);
  assert.ok(unfolded.includes("URL:https://local.example.test/home?view=tournaments&tournament=event01"));
  assert.ok(unfolded.includes("UID:event01@local.example.test\r\nSEQUENCE:6"));
  assert.ok(unfolded.includes("DTSTART:20261214T103000Z"));
  assert.ok(unfolded.includes("TRIGGER:-PT15M"));
  assert.ok(unfolded.includes("TRIGGER:PT0S"));
  assert.doesNotMatch(unfolded, /不可公开|OP15-001/);
});

function components() {
  const source = readFileSync(new URL("../src/components/home/TournamentEvents.tsx", import.meta.url), "utf8");
  const require = createRequire(import.meta.url);
  const exports = {};
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: {
    jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  } }).outputText, {
    exports, require: id => id.startsWith("@/") ? {} : require(id),
  });
  return exports;
}

test("主题赛表单和报名控件真实渲染，折叠口令且未授权时不自动订阅", () => {
  const ui = components();
  const tournament = {
    id: "event01", status: "approved", rounds: [], entrants: [{}], mine: { status: "registered" },
    eventRules: { requiresCode: true, autoStart: true, hideLeaders: true, allowedLeaders: ["OP15-001"], bannedLeaders: [] },
  };
  const render = (component, props) => renderToStaticMarkup(createElement(component, props));
  const fields = render(ui.EventFields, { initial: tournament });
  assert.match(fields, /留空保留原口令/);
  assert.match(fields, /名单已锁定/);
  assert.match(fields, /OP15-001/);
  const register = render(ui.RegistrationButton, { tournament });
  assert.match(register, /type="password"/);
  assert.match(register, /<button[^>]*disabled/);
  assert.match(render(ui.EventOverview, { tournament }), /加入日历/);
  assert.match(render(ui.EventSchedule, { tournament, now: 0 }), /关闭定时开赛/);
  assert.match(render(ui.EventReminders, { tournament, preview: true }), /当前无法接收邮件/);
  assert.equal(render(ui.EventReminders, { tournament: { ...tournament, mine: null } }), "");
});
