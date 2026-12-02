import assert from "node:assert/strict";
import test from "node:test";
import { CHANGELOG, getChangelogDate, getHomeUpdates, getRecentChangelog } from "../src/data/changelog.ts";

test("日志在北京时间零点切换日期，跨年也使用同一规则", () => {
  assert.equal(getChangelogDate(Date.parse("2026-12-31T15:59:59.999Z")), "2026-12-31");
  assert.equal(getChangelogDate(Date.parse("2026-12-31T16:00:00Z")), "2027-01-01");
});

test("近 30 天包含当天和第 30 个自然日，排除更早及未来的版本", () => {
  const recent = getRecentChangelog("2026-11-29");
  assert.ok(recent.some(entry => entry.date === "2026-10-31"));
  assert.ok(getRecentChangelog("2026-11-30").every(entry => entry.date > "2026-10-31"));
  const sameDay = getRecentChangelog("2026-11-10");
  assert.deepEqual(sameDay, CHANGELOG.filter(entry => entry.date >= "2026-10-12" && entry.date <= "2026-11-10"));
  assert.ok(sameDay.filter(entry => entry.date === "2026-11-10").length >= 2);
});

test("首页只取范围内前三条摘要，近期没有记录时列表和摘要都为空", () => {
  for (const day of ["2026-12-02", "2026-12-16", "2000-01-01"]) {
    const expected = CHANGELOG.filter(({ date }) => {
      const age = (Date.parse(day) - Date.parse(date)) / 86_400_000;
      return age >= 0 && age < 30;
    });
    assert.deepEqual(getRecentChangelog(day), expected);
    assert.deepEqual(getHomeUpdates(day).map(entry => entry.id), expected.slice(0, 3).map(entry => entry.id));
  }
});
