import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const readData = (name) => JSON.parse(
  readFileSync(new URL(`../public/data/${name}.json`, import.meta.url), "utf8"),
);
const manifest = readData("imageManifest");
const bundle = readData("allCards");

// 简中官网 EB05 商品收录的本系列异画和旧卡号异画。
const eb05Variants = [
  "001_01", "004_01", "006_01", "006_02", "010_01", "010_02",
  "014_01", "014_02", "016_01", "016_02", "018_01", "021_01",
  "028_01", "031_01", "034_01", "037_01", "043_01", "046_01",
  "052_01", "055_01", "055_02", "055_03", "057_01", "061_01",
].map((suffix) => `EB05-${suffix}`);
const reprints = [
  "OP01-016_02", "EB03-001_02", "OP11-022_02", "OP11-041_03",
  "OP13-100_02", "OP14-033_03", "OP14-041_02", "OP15-039_02",
  "ST17-004_02", "OP17-081_01", "OP17-109_01",
];

test("EB05 官方异画以原卡号进入客户端聚合卡表", () => {
  const numbers = new Set(bundle.cards.map(({ number }) => number));
  for (const variant of [...eb05Variants, ...reprints]) {
    const [number] = variant.split("_");
    const set = number.split("-")[0].toLowerCase();
    const source = `/cards/${set}/${variant}.png`;
    assert.ok(numbers.has(number), `${variant} 缺少原卡`);
    assert.ok(!numbers.has(variant), `${variant} 被当成独立卡牌`);
    const matches = manifest[number].filter((sprite) => sprite.split("?")[0] === source);
    assert.equal(matches.length, 1, `${variant} 必须在原卡下唯一登记`);
    assert.match(matches[0], /\?v=[a-f0-9]{12}$/);
    assert.deepEqual(bundle.manifest[number], manifest[number]);
  }
});

test("EB05 的 61 张原卡保留默认卡面", () => {
  const cards = readData("EB05");
  assert.equal(cards.length, 61);
  assert.equal(cards.flatMap(({ number }) => manifest[number]).length, 85);
  for (const { number } of cards) {
    assert.equal(manifest[number][0].split("?")[0], `/cards/eb05/${number}.png`);
  }
});
