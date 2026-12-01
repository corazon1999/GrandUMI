import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (file) => readFile(new URL("../src/components/home/" + file + ".tsx", import.meta.url), "utf8");
const [shared, guest, signedIn] = await Promise.all(["SiteNavigation", "GuestHome", "MainPanel"].map(read));

test("访客和登录后共用常驻的五项主导航", () => {
  assert.match(shared, /data-site-navigation="header"/);
  assert.match(shared, /sticky top-0/);
  assert.match(shared, /row-start-2[^"]*grid-cols-5/);
  assert.match(shared, /aria-current=\{current\}/);
  for (const label of ["主页", "卡牌图鉴", "构建卡组", "数据统计", "对战"]) {
    assert.ok(shared.includes('label: "' + label + '"'), "缺少入口 " + label);
  }
  for (const page of [guest, signedIn]) {
    assert.match(page, /<SiteHeader active=/);
    assert.match(page, /deck: \(\) => destination\.open\(\{ view: "builder" \}\)/);
  }
});

test("登录后仍可从账户菜单进入个人中心、赛事、聊天和对局记录", () => {
  for (const label of ["个人中心", "赛事", "聊天", "对局记录", "更新日志"]) {
    assert.ok(signedIn.includes('label: "' + label + '"'), "缺少入口 " + label);
  }
  assert.doesNotMatch(signedIn, /卡背广场|聊天装饰交易所|CardBackPlazaPanel|ChatDecorationExchangePanel/);
});
