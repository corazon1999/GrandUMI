import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const readSource = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("单人练习入口使用独立协议，保留旧客户端 Bot 协议", async () => {
  const [lobby, protocol, translations] = await Promise.all([
    readSource("../src/components/home/LobbyPanel.tsx"),
    readSource("../src/net/HomeProtocol.ts"),
    readSource("../src/i18n/core.mjs"),
  ]);

  assert.match(lobby, /HomeRequest\.enterPractice\(selectedDeck\.cards, practiceGoFirst, opponentCards\)/);
  assert.match(protocol, /proto: "MsgEnterPractice", deck, opponentDeck, goFirst/);
  assert.match(protocol, /enterBotMatch\(deck: string, goFirst: boolean = true, deckName\?: string\)/);
  assert.match(lobby, /一人控制双方 · 可回溯到任意一步/);
  assert.match(lobby, />\s*开始练习\s*</);
  assert.match(translations, /"AI 对战（实验）": "AI Battle \(Experimental\)"/);
  assert.match(translations, /"AI 对战（实验）": "AI対戦（実験）"/);
});

test("单人练习入口在手机竖屏保持可触控且不使用固定定位", async () => {
  const lobby = await readSource("../src/components/home/LobbyPanel.tsx");
  const section = lobby.match(/\{playMode === "practice" && \([\s\S]*?\{playMode === "friend" && \(/)?.[0];

  assert.ok(section, "应存在独立的练习操作区");
  assert.match(lobby, /useState<boolean \| undefined>\(undefined\)/);
  assert.match(section, /aria-pressed=\{practiceGoFirst === undefined\}[^>]*>投骰决定/);
  assert.match(section, /aria-pressed=\{practiceGoFirst === true\}/);
  assert.match(section, /aria-pressed=\{practiceGoFirst === false\}/);
  assert.match(section, /min-h-11/);
  assert.match(section, /h-12 w-full/);
  assert.doesNotMatch(section, /\bfixed\b|\bsticky\b|\babsolute\b/);
});
