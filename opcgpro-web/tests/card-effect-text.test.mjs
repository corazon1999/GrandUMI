import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";

const data = new URL("../public/data/", import.meta.url);
const descriptions = JSON.parse(await readFile(new URL("../src/data/cardEffects.zh-CN.json", import.meta.url), "utf8"));
const files = (await readdir(data)).filter((file) => /^[A-Z0-9]+\.json$/.test(file));
const cards = (await Promise.all(files.map(async (file) =>
  JSON.parse(await readFile(new URL(file, data), "utf8")),
))).flat();

test("当前所有卡号都有中文效果说明或明确的空正文", () => {
  assert.deepEqual(Object.keys(descriptions).sort(), cards.map((card) => card.number).sort());
  for (const card of cards) {
    const text = descriptions[card.number];
    assert.equal(typeof text, "string", card.number);
    if (text || card.effectTags.length || card.abilities.length) {
      assert.match(text, /\p{Script=Han}/u, card.number);
      assert.doesNotMatch(text, /(?:^|[。；\n]\s*)【触发】/, card.number);
    }
  }
});

test("保留多段效果、独立生命触发和无效果卡的区别", () => {
  assert.match(descriptions["EB02-035"], /【每回合1次】.*至少2张咚!!.*\n【登场时】.*抽1张牌/);
  assert.match(descriptions["EB02-030"], /^【反击】/);
  assert.match(cards.find((card) => card.number === "EB02-030").trigger, /抽取1张卡牌/);
  assert.equal(descriptions["ST36-003"], "");
  assert.match(cards.find((card) => card.number === "ST36-003").trigger, /7000/);
  assert.equal(descriptions["OP01-036"], "");
  assert.equal(cards.find((card) => card.number === "OP01-036").trigger, "");
});
