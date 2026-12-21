import assert from "node:assert/strict";
import test from "node:test";
import { boldRuns, changeEffect, readTranslation, toggleBold, wrapEffect } from "../card-translator/model.ts";

const draft = effect => ({ name: "路飞", traits: "", effect });
const marked = text => boldRuns(text.effect, text.bold).filter(r => r.bold).map(r => r.text);

test("多处加粗、混合选区与局部取消保留原文", () => {
  const text = draft("可以弃置：摸1张牌。");
  const two = toggleBold(toggleBold(text, 0, 4), 5, 8);
  assert.deepEqual(marked(two), ["可以弃置", "摸1张"]);
  assert.deepEqual(marked(toggleBold(two, 2, 4)), ["可以", "摸1张"]);
  const joined = toggleBold(two, 3, 6);
  assert.deepEqual(marked(joined), ["可以弃置：摸1张"]);
  assert.deepEqual(toggleBold(joined, 0, 8), text);
  assert.deepEqual(toggleBold(text, 0, 0), text);
});

test("插入关键词、修改前文及连续数字时保持指定范围", () => {
  const text = toggleBold(draft("力量1000"), 4, 5);
  assert.equal(changeEffect(text, "力量10000", 4).bold, "0000010");
  const prefixed = changeEffect(text, "【登场时】力量1000", 5);
  assert.equal(prefixed.bold, "00000000010");
  assert.deepEqual(changeEffect(prefixed, "力量1000", 0), text);
  const cost = toggleBold(draft("弃牌。"), 0, 2);
  assert.deepEqual(marked(changeEffect(cost, "弃1张牌。", 3)), ["弃1张牌"]);
  assert.deepEqual(changeEffect(cost, "摸1张牌。", 5), draft("摸1张牌。"));
});

test("旧稿和异常标记可安全读取，去掉首尾空格后保留加粗", () => {
  const text = draft("卡文");
  for (const bold of [undefined, {}, "1", "ab", "00"]) assert.deepEqual(readTranslation({ ...text, bold }), text);
  assert.deepEqual(readTranslation(toggleBold(draft("  卡文\n"), 3, 4)), { ...text, bold: "01" });
});

test("跨行和标签内局部加粗按实际字重计宽，数字词组不拆行", () => {
  const text = draft(" 【登场时】\n\n🍖最多1张 ");
  const b = toggleBold(toggleBold(text, 2, 4), text.effect.indexOf("1"), text.effect.indexOf("1") + 1);
  const rows = wrapEffect(text.effect, 5, (s, badge, bold, last) =>
    Array.from(s).length * (bold ? 2 : 1) + (badge && last ? 1 : 0), b.bold);
  assert.deepEqual(rows.map(row => row.map(w => w.text)), [["登场时"], [], ["🍖"], ["最多1张"]]);
  assert.equal(rows[0][0].width, 6);
  assert.deepEqual(rows.flat().flatMap(w => w.runs).filter(r => r.bold).map(r => r.text), ["登场", "1"]);
});
