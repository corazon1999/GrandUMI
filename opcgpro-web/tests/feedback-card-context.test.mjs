import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { feedbackReplayId } from "../src/data/cloudReplayLink.ts";
import {
  appendFeedbackContext, captureFeedbackCards, effectQuotes, feedbackContextText, possibleProtections,
} from "../src/lib/feedbackCards.ts";

const texts = JSON.parse(await readFile(new URL("../src/data/cardEffects.zh-CN.json", import.meta.url), "utf8"));
const quotesFor = (number) => effectQuotes(undefined, texts[number]);
const side = {
  leaderId: "领袖", leaderNumber: "ST01-001",
  fieldCards: [{ id: "甲", number: "OP05-007" }, { id: "乙", number: "OP05-007" }],
  stages: [{ id: "丙", number: "ST01-017" }], trashNumbers: ["OP02-118", "OP02-118"],
  handCardNumbers: ["秘密手牌"], lifeNumbers: ["秘密生命"], spriteMap: { 隐藏: "秘密卡组" },
};
const snapshot = captureFeedbackCards({
  tick: 24, turnCount: 5, my: null, opponent: side,
  logLines: [{ id: "12:1", tick: 12, turn: 3, text: "秘密提示", cards: [{ id: "丁", number: "OP05-007", slot: 1 }] }],
});

test("反馈只取公开场区、废弃区和日志实例，回放隐藏区与选择正文不会进入候选", () => {
  assert.doesNotMatch(JSON.stringify(snapshot), /秘密/);
  assert.deepEqual(snapshot.field.map((item) => item.id), ["领袖", "甲", "乙", "丙"]);
  assert.equal(snapshot.trash.length, 1);
  assert.match(feedbackContextText(snapshot, 5, snapshot.field[2]), /第 5 回合 · 快照 24 · 对手角色 2 OP05-007（实例 乙）/);
  assert.match(feedbackContextText(snapshot, 3, snapshot.history[0]), /第 3 回合 · 快照 12 .*实例 丁/);
  assert.doesNotMatch(feedbackContextText(snapshot, 3), /快照 24/);
  assert.equal(feedbackContextText(snapshot, null), "");
});

test("原句取本局版本优先，保留原标点、触发与空白卡面语义", () => {
  const quotes = effectQuotes({ effectEvent: "甲。乙！\n丙", trigger: "触发句。" }, "旧版说明");
  assert.deepEqual(quotes.map((q) => q.text), ["甲。", "乙！", "丙", "触发句。"]);
  assert.equal(quotes.at(-1).kind, "触发");
  assert.deepEqual(effectQuotes(undefined, ""), []);
  for (const quote of quotesFor("OP04-083")) assert.ok(texts["OP04-083"].includes(quote.text));
});

test("保护提示引自真实卡面，排除已无效、自身保护与不同阵营的无关来源", () => {
  const target = snapshot.field[2];
  const hints = possibleProtections([
    target,
    { ...target, id: "己方光环", number: "OP04-083" },
    { ...target, id: "已无效", number: "OP04-083", nullified: true },
    { ...target, id: "自身保护", number: "OP02-102" },
    { ...target, id: "对侧光环", number: "OP04-083", side: "我方" },
    { ...target, id: "另一方限制", number: "OP14-079", side: "我方" },
  ], target, quotesFor);
  assert.deepEqual(hints.map((hint) => hint.source.id), ["己方光环", "另一方限制"]);
  assert.deepEqual(possibleProtections([hints[0].source], snapshot.field[0], quotesFor), []);
  assert.deepEqual(possibleProtections([hints[0].source], snapshot.field[3], quotesFor), []);
  const quote = quotesFor(target.number)[0];
  const context = feedbackContextText(snapshot, 5, target, quote, hints[0]);
  assert.ok(context.includes(quote.text) && context.includes(hints[0].quote.text));
  assert.match(context, /可能的保护来源/);
  assert.ok(!context.includes(hints[1].quote.text));
});

test("插入保留现有草稿，恰好 4000 字可用，超限不截断原文", () => {
  assert.equal(appendFeedbackContext("描述", "上下文"), "描述\n上下文");
  assert.equal(appendFeedbackContext("甲".repeat(3998), "乙").length, 4000);
  assert.equal(appendFeedbackContext("甲".repeat(3999), "乙"), null);
});

test("优先使用云回放链接，本地录像仅在所有帧属于同一有效玩家房间时补齐", () => {
  const frame = { viewerKind: "player", roomId: "valid-room-0001" };
  assert.equal(feedbackReplayId("linked-0001", [frame]), "linked-0001");
  assert.equal(feedbackReplayId(null, [frame, frame]), frame.roomId);
  assert.equal(feedbackReplayId(null, [frame, { ...frame, roomId: "valid-room-0002" }]), null);
  assert.equal(feedbackReplayId(null, [{ ...frame, viewerKind: "spectator" }]), null);
  assert.equal(feedbackReplayId(null, [{ ...frame, roomId: "bad/room" }]), null);
  assert.equal(feedbackReplayId(null, []), null);
});
