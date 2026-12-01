import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { HOME_DECK_TEMPLATES } from "../src/data/homeEditorial.mjs";

const compiled = JSON.parse(fs.readFileSync(new URL("../src/data/homeCatalog.generated.json", import.meta.url), "utf8"));
const bundle = JSON.parse(fs.readFileSync(new URL("../public/data/allCards.json", import.meta.url), "utf8"));

test("首页的收录量、卡集和卡牌状态来自当前卡库", () => {
  const records = new Map(bundle.cards.map(card => [card.number, card]));
  assert.equal(compiled.cardCount, records.size);
  assert.equal(compiled.setCount, new Set([...records.keys()].map(number => number.split("-")[0])).size);
  const pending = new Set(bundle.playability.cards.map(card => card.number));
  assert.equal(compiled.hero.length, 3);
  assert.equal(compiled.featured.length, 6);
  assert.ok(compiled.batches.length >= 3 && compiled.batches[0].cards.length >= 6);
  for (const card of compiled.batches.flatMap(batch => batch.cards)) {
    assert.equal(card.name, records.get(card.number).name);
    assert.equal(card.pending, pending.has(card.number));
  }
});

test("推荐卡组的预览曲线与可导入的 50 张一致", () => {
  assert.equal(HOME_DECK_TEMPLATES.length, 3);
  for (const template of HOME_DECK_TEMPLATES) {
    const preview = compiled.templates.find(deck => deck.id === template.id);
    assert.ok(preview);
    const total = template.entries.reduce((count, [, quantity]) => count + quantity, 0);
    assert.equal(total, 50);
    assert.equal(preview.total, total);
    assert.equal(preview.curve.reduce((count, quantity) => count + quantity, 0), total);
    assert.equal(preview.leader.number, template.leader);
    assert.deepEqual(preview.core.map(card => card.number), template.core);
  }
});
