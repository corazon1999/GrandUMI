import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { CARD_RELEASES, rankedPool, revealPercent, unlockTime, unlockCountdown } from "../src/data/cardReleases.ts";
import { CHANGELOG } from "../src/data/changelog.ts";
import { HOME_CARD_BATCHES, selectHomeBatchCards } from "../src/data/homeEditorial.mjs";

const cards = JSON.parse(readFileSync(new URL("../public/data/allCards.json", import.meta.url), "utf8")).cards;
const logs = new Map(CHANGELOG.map(log => [log.version, log]));

test("新卡预告按卡号计数，每弹的收录日期和总数可回查对应版本", () => {
  for (const set of HOME_CARD_BATCHES.flatMap(batch => batch.sets)) {
    const { record, total } = CARD_RELEASES[set];
    const log = logs.get(record.version);
    assert.equal(log.date, record.date);
    const notes = log.sections.flatMap(section => section.items);
    assert.ok(notes.some(note => note.includes(set) && note.includes(String(total ?? 15))), set);
    const { count } = selectHomeBatchCards({ sets: [set] }, cards);
    if (total) {
      assert.equal(count, total);
      assert.equal(revealPercent(count, total), 100);
    } else {
      assert.equal(set, "EB06");
      assert.ok(count >= 15);
      assert.equal(revealPercent(count, total), null);
    }
  }
});

test("新卡热更按卡号去重，预览条数和最高编号不参与比例分母", () => {
  const addition = { number: "EB06-999", subscript: 5 };
  const batch = { sets: ["EB06"], previewPerSet: 1 };
  const before = selectHomeBatchCards(batch, cards);
  const after = selectHomeBatchCards(batch, [...cards, addition, addition]);
  assert.equal(after.count, before.count + 1);
  assert.equal(after.cards.length, 1);
  assert.equal(revealPercent(after.count, CARD_RELEASES.EB06.total), null);
  assert.equal(revealPercent(0, 17), 0);
  assert.equal(revealPercent(16, 17), 94);
  assert.equal(revealPercent(18, 17), null);
  assert.equal(revealPercent(undefined, 17), null);
});

test("排位环境未知时不声称可用，白名单、额外禁卡和默认开放分别判定", () => {
  const queue = { name: "标准排位", allowedSets: ["ST38"], bannedCards: ["ST38-001", "OP18-001"] };
  assert.equal(rankedPool("EB06"), "卡池未知");
  assert.equal(rankedPool("EB06", queue), "卡集未开放");
  assert.equal(rankedPool("ST38", queue), "卡集开放，另禁 1 张");
  assert.equal(rankedPool("ST37", { ...queue, allowedSets: [] }), "按当前规则开放");
});

test("解禁倒计时只接受含时区的排期，跨日、最后一秒和到点均不推断开放状态", () => {
  assert.equal(unlockTime(), null);
  assert.equal(unlockTime("2026-12-14"), null);
  assert.equal(unlockTime("2026-12-14T12:00:00"), null);
  assert.equal(unlockTime("2026-13-01T00:00:00Z"), null);
  assert.equal(unlockTime("2027-02-29T00:00:00+08:00"), null);
  const time = unlockTime("2027-01-01T00:00:00+08:00");
  assert.equal(time, Date.parse("2026-12-31T16:00:00Z"));
  assert.equal(unlockCountdown(time, time - 90061000), "距预定解禁 1 天 01:01:01");
  assert.equal(unlockCountdown(time, time - 1), "距预定解禁 00:00:01");
  for (const now of [time, time + 1000]) assert.match(unlockCountdown(time, now), /以当前卡池为准/);
});
