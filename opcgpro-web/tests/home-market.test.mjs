import assert from "node:assert/strict";
import test from "node:test";
import { summarizeHomeMarket } from "../src/lib/homeMarket.ts";

function sample(leaderNumber, games, wins) {
  return { leaderNumber, games, wins, losses: games - wins, winRate: wins / games };
}

test("按原始胜率排序，同胜率按出场次数，门槛只影响胜率榜", () => {
  const items = [sample("A", 999, 500), sample("B", 1001, 501), sample("C", 100, 50),
    sample("D", 200, 100), sample("E", 99, 99), sample("F", 150, 30), sample("G", 20, 20)];
  const { topUsage, topWin, otherGames, otherCount, appearances } = summarizeHomeMarket(items);
  assert.deepEqual(topUsage.map(x => x.leaderNumber), ["B", "A", "D", "F", "C", "E", "G"]);
  assert.deepEqual(topWin.map(x => x.leaderNumber), ["A", "B", "D", "C", "F"]);
  assert.equal(otherGames, 0);
  assert.equal(otherCount, 0);
  assert.equal(appearances, 2569);
});

test("两榜独立取前十，使用率其余出场合计计入其他", () => {
  const leaders = Array.from({ length: 12 }, (_, i) => sample(String(i), 100 + i, 90 - i));
  const { topUsage, topWin, otherGames, otherCount, appearances } = summarizeHomeMarket(leaders);
  assert.deepEqual(topUsage.map(x => Number(x.leaderNumber)), [11,10,9,8,7,6,5,4,3,2]);
  assert.deepEqual(topWin.map(x => Number(x.leaderNumber)), [0,1,2,3,4,5,6,7,8,9]);
  assert.equal(otherGames, 201);
  assert.equal(otherCount, 2);
  assert.equal(appearances, 1266);
});

test("空环境、未满门槛和单一领航均按实际人数展示", () => {
  assert.deepEqual(summarizeHomeMarket([]), { topWin: [], topUsage: [], otherGames: 0, otherCount: 0, appearances: 0 });
  const below = summarizeHomeMarket([sample("A", 98, 49)]);
  assert.equal(below.topUsage.length, 1);
  assert.equal(below.topWin.length, 0);
  const qualified = summarizeHomeMarket([sample("A", 100, 100)]);
  assert.equal(qualified.topWin[0].winRate, 1);
  assert.equal(qualified.otherCount, 0);
});
