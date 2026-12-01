import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
const readSource = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("访客首页在登录前展示项目免责声明", async () => {
  const [guest, source] = await Promise.all([
    readSource("../src/components/home/GuestHome.tsx"),
    readSource("../src/components/home/HomeLanding.tsx"),
  ]);

  assert.match(guest, /view === "home" && \(\s*<HomeLanding/);
  assert.match(source, /<aside aria-label="项目免责声明"/);
  assert.match(source, /本项目为独立学术研究项目，与任何卡牌游戏的发行商、版权方或商标权利人均无隶属、授权或合作关系。/);
  assert.match(source, /相关商标、卡牌名称及美术素材归各自权利人所有。/);
  assert.match(source, /本平台不提供付费服务。/);
  assert.doesNotMatch(source, /<Modal/, "免责声明应在主页正文直接显示");
});

test("访客首页说明区域随正文滚动并使用布局安全区", async () => {
  const source = await readSource("../src/components/home/GuestHome.tsx");
  const landing = await readSource("../src/components/home/HomeLanding.tsx");

  assert.match(landing, /overflow-y-auto/);
  assert.match(source, /--layout-safe-top/);
  assert.match(source, /--layout-safe-bottom/);
});
