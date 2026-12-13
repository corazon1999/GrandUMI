import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRequire } from "node:module";
import ts from "typescript";
import { createStore } from "zustand/vanilla";
import { localizeGameLogLine } from "../src/i18n/gameLog.mjs";
import { logCardTokens } from "../src/lib/logCardTokens.ts";
import { useGameStore } from "../src/store/gameStore.ts";

const first = { id: "同号甲", number: "OP05-007", slot: 0 };
const second = { id: "同号乙", number: "OP05-007", slot: 1 };

test("三语攻防和贴咚日志按卡名位置绑定实例，不把阻挡者关键词当卡名", () => {
  for (const locale of ["zh-CN", "en", "ja"]) {
    for (const [line, refs] of [
      ["[攻击] 我方【萨波】1000 vs 对手【萨波】2000", [first, second]],
      ["[咚] 我方为【领袖】附加 2 个咚", [first]],
      ["[阻挡] 对手用【萨波】宣言【阻挡者】", [first]],
    ]) {
      const { category, content } = localizeGameLogLine(line, locale);
      const tokens = logCardTokens(category, content, refs);
      assert.deepEqual(tokens.map((item) => item.reference), refs);
      for (const { index, label } of tokens) assert.equal(content.slice(index, index + label.length), label);
    }
  }
});

test("同号效果来源、提示文字和目标互不串位，旧录像只保留卡号大图", () => {
  const source = "[效果选择] 我方处理 【OP05-007 萨波】：“确认 OP05-007” → 【OP05-007 萨波】";
  for (const locale of ["zh-CN", "en", "ja"]) {
    const { category, content } = localizeGameLogLine(source, locale);
    const tokens = logCardTokens(category, content, [first, { ...second, slot: 2 }]);
    assert.deepEqual(tokens.map((item) => item.reference?.id), [first.id, undefined, second.id]);
    assert.equal(logCardTokens(category, content).filter((item) => item.reference).length, 0);
    assert.equal(logCardTokens(category, content).length, 3);
  }
  assert.equal(logCardTokens("出牌", "我方打出【OP02-102】", [first])[0].reference, undefined);
  assert.deepEqual(logCardTokens("攻击", "【萨波】1000 vs 【萨波】5000"), []);
});

test("高亮只命中指定实例，离场同号替补不命中，旧行卸载不清掉新行", async () => {
  const code = await readFile(new URL("../src/components/game/LogCardHighlight.tsx", import.meta.url), "utf8");
  const result = ts.transpileModule(code, { compilerOptions: {
    jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } });
  const mod = {};
  // 服务端静态渲染默认读取初始快照。这里用同一个真实仓库的当前值模拟客户端选择器。
  function create(initializer) {
    const store = createStore(initializer);
    return Object.assign((select) => select(store.getState()), store);
  }
  const require = createRequire(import.meta.url);
  new Function("exports", "require", result.outputText)(mod, (name) => name === "zustand" ? { create } : require(name));
  const marker = (card) => renderToStaticMarkup(createElement(mod.default, { ...card, tapped: true }));
  const refs = [first, second];
  mod.highlightLogCards(refs);
  assert.ok(marker(first) && marker(second));
  mod.highlightLogCards(refs, [second]);
  assert.equal(marker(first), "");
  assert.equal(marker({ ...second, number: "OP05-008" }), "");
  assert.match(marker(second), /rotate-90/);
  const next = [first];
  mod.highlightLogCards(next);
  mod.clearLogCards(refs);
  assert.ok(marker(first));
  mod.clearLogCards(next);
  assert.equal(marker(first), "");
});

test("日志随快照逐行对齐、同帧去重，回放倒退时移除未来引用", () => {
  const store = useGameStore.getState();
  store.resetGame();
  store.setMode("Playback");
  const frame = {
    tick: 7, turnCount: 3, logLines: ["无选择", "发动"],
    logCardRefs: [[], [first, { ...first, id: "手牌" }, { ...second, number: "OP05-008" }]],
    my: { fieldCards: [first] }, opponent: { fieldCards: [second], handCardIds: ["手牌"] },
  };
  store.syncFromServer(frame);
  store.syncFromServer(frame);
  assert.deepEqual(useGameStore.getState().logLines.map((line) => line.cards), [[], [first]]);
  store.syncFromServer({ ...frame, tick: 8, turnCount: 4, logLines: ["攻击"], logCardRefs: [[first, second]] });
  assert.equal(useGameStore.getState().logLines.at(-1).turn, 4);
  store.syncFromServer(frame);
  assert.deepEqual(useGameStore.getState().logLines.map((line) => line.id), ["7:0", "7:1"]);
  store.syncFromServer({ ...frame, tick: 9, logLines: undefined, logCardRefs: undefined, logLine: "旧录像" });
  assert.equal(useGameStore.getState().logLines.at(-1).cards, undefined);
  store.resetGame();
  store.setMode("Player");
});
