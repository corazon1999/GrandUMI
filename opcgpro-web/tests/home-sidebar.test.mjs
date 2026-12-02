import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (file) => readFile(new URL("../src/components/home/" + file + ".tsx", import.meta.url), "utf8");
const [shared, guest, signedIn] = await Promise.all(["SiteNavigation", "GuestHome", "MainPanel"].map(read));

test("访客导航保留原入口，登录后从顶栏直达玩家功能", () => {
  assert.match(shared, /data-site-navigation="header"/);
  assert.match(shared, /sticky top-0/);
  assert.match(shared, /aria-current=\{current\}/);
  assert.match(guest, /<SiteHeader active=/);
  assert.match(guest, /view: "builder"/);
  assert.match(shared, /actions.tournaments \? playerEntries : publicEntries/);
  for (const label of ["主页", "卡牌图鉴", "构建卡组", "数据统计", "对战", "赛事", "排行榜"]) {
    assert.ok(shared.includes('label: "' + label + '"'), "缺少入口 " + label);
  }
  assert.doesNotMatch(shared, /label: "我的卡组"/);
  assert.match(signedIn, /deck: \(\) => setView\("builder"\)/);
  assert.match(signedIn, /stats: \(\) => setView\("leaderboard"\)/);
  assert.match(signedIn, /tournaments: \(\) => setView\("tournaments"\)/);
  assert.match(signedIn, /好友与聊天/);
  assert.match(signedIn, /aria-label="个人中心"/);
  assert.match(signedIn, /\["history", "对局记录"\]/);
  assert.doesNotMatch(signedIn, /账户与更多功能|changelogSeenKey|卡背广场|聊天装饰交易所/);
});
