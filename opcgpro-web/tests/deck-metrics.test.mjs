import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as colors from "../src/lib/colorMap.ts";
import * as search from "../src/lib/advancedCardSearch.ts";

const source = readFileSync(new URL("../src/components/deck-editor/deckMetrics.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const metrics = {};
Function("exports", "require", compiled)(metrics, id => ({
  "@/lib/colorMap": colors, "@/lib/advancedCardSearch": search,
})[id]);

function entry(cost, count, counter = 0, type = "Character") {
  return { count, card: { number: "费用" + cost, cost, type, color: "蓝/黑", keyWords: ["十字公会"], counter } };
}

test("构筑统计按投入数量计算，0 和 1 分列，10 费以上分桶但均费保留实际费用", () => {
  const cards = [entry(0, 1, 0, "Event"), entry(1, 2, 1000), entry(8, 3, 2000), entry(9, 1), entry(10, 2), entry(12, 1)];
  const stats = metrics.summarize(cards);
  assert.deepEqual(stats.curve, [1,2,0,0,0,0,0,0,3,1,3]);
  assert.equal(stats.average, "6.7");
  assert.equal(stats.groups.颜色.get("蓝"), 10);
  assert.equal(stats.groups.颜色.get("黑"), 10);
  assert.equal(stats.groups.类型.get("角色"), 9);
  assert.equal(stats.groups.反击.get("无反击"), 5);
  assert.equal(stats.groups.反击.get("2000"), 3);
  assert.equal(stats.groups.特征.get("十字公会"), 10);
  assert.equal(metrics.summarize([]).average, "0.0");
});

test("联动开关只替换对应筛选，10+ 和无反击匹配范围与图表一致", () => {
  const filters = { 费用区间: ["0","2"], 类型: ["角色"], 特征: ["海军"] };
  const next = metrics.linkFacet(filters, "费用", "10+");
  assert.deepEqual(next, { 类型: ["角色"], 特征: ["海军"], 费用: ["10+"] });
  assert.deepEqual(metrics.linkFacet(next, "费用", "10+"), { 类型: ["角色"], 特征: ["海军"] });
  assert.ok(metrics.matchesBucket(entry(11, 3).card, "费用", "10+"));
  assert.ok(!metrics.matchesBucket(entry(9, 2).card, "费用", "10+"));
  assert.ok(metrics.matchesBucket(entry(2, 1, 0, "Stage").card, "反击", "无反击"));
  assert.ok(!metrics.matchesBucket(entry(2, 1, 1000).card, "反击", "无反击"));
  assert.deepEqual(metrics.linkFacet({ 排除特征: ["海军"] }, "特征", "海军"), { 特征: ["海军"], 排除特征: [] });
});

test("版本比较涵盖新增、移除、数量变化与同卡号换画，忽略显示顺序", () => {
  const before = [entry(2, 2), entry(3, 1), entry(4, 4), entry(5, 1)];
  const after = [entry(1, 2), entry(3, 3), entry(5, 1), entry(4, 4)];
  after[3].card.sprite = "另一张卡面";
  assert.deepEqual(metrics.compareEntries(before, after).map(x => [x.card.number, x.delta, x.art]), [
    ["费用2", -2, false], ["费用3", 2, false], ["费用4", 0, true], ["费用1", 2, false],
  ]);
});
