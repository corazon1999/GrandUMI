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
  assert.deepEqual(Object.keys(compiled).sort(), ["batches", "cardCount", "leaders", "setCount"]);
  assert.ok(compiled.batches.length >= 3 && compiled.batches[0].cards.length >= 6);
  for (const card of compiled.batches.flatMap(batch => batch.cards)) {
    assert.equal(card.name, records.get(card.number).name);
    assert.equal(card.pending, pending.has(card.number));
  }
});

test("已分享的构筑模板包含有效领航与完整的 50 张主卡", () => {
  assert.equal(HOME_DECK_TEMPLATES.length, 3);
  for (const template of HOME_DECK_TEMPLATES) {
    assert.equal(compiled.leaders[template.leader]?.number, template.leader);
    assert.equal(template.entries.reduce((total, [, count]) => total + count, 0), 50);
    for (const core of template.core) assert.ok(template.entries.some(([number]) => number === core));
  }
});

test("所有首页卡位共用图鉴清单中的正面版本与缓存地址", () => {
  const cards = [
    ...Object.values(compiled.leaders),
    ...compiled.batches.flatMap(batch => batch.cards),
  ];
  const records = new Map(bundle.cards.map(card => [card.number, card]));
  for (const card of cards) {
    const source = records.get(card.number);
    const local = bundle.manifest[card.number]?.[0];
    const baseArt = `/cards/${card.number.split("-")[0].toLowerCase()}/${card.number}.png`;
    assert.equal(card.image, local || baseArt, card.number);
    if (source.image?.startsWith("https://")) assert.equal(card.fallbackImage, source.image);
  }
});
