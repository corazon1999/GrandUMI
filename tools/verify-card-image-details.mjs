import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

/** 派生图及异画缺失时，真实图鉴和详情应继续尝试仍可用的本地原图。 */
export async function verifyCardImageDetails(parentPage, baseUrl, viewport) {
  // 其它对局用例会持久化模拟登录状态；独立会话避免跨标签账号切换反复弹更新日志。
  const context = await parentPage.context().browser().newContext({
    viewport, isMobile: viewport.width < 600, hasTouch: viewport.width < 600, serviceWorkers: "block",
  });
  const page = await context.newPage();
  try {
    await verifyDetailsInSession(page, baseUrl, viewport);
  } catch (error) {
    if (process.env.GRANDUMI_TEST_TEMP_ROOT)
      await page.screenshot({ path: path.join(process.env.GRANDUMI_TEST_TEMP_ROOT, `feedback-card-image-failure-${viewport.width}.png`) });
    console.error(`卡图验证失败时页面：${(await page.locator("body").innerText()).slice(0, 1600)}`);
    throw error;
  } finally {
    await context.close();
  }
}

async function verifyDetailsInSession(page, baseUrl, viewport) {
  await page.bringToFront();
  const image = fs.readFileSync(path.resolve(import.meta.dirname,
    "../opcgpro-web/public/sprites-thumb/OP12/OP12-102.webp"));
  const errors = [];
  const requests = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route(/\/cards[^/]*(?:\/catalog-v1\/\d+)?\/op12\/OP12-102/, async route => {
    const pathname = new URL(route.request().url()).pathname;
    requests.push(pathname);
    // 只提供默认原图，真实走完缺失派生图、缺失异画到默认原图的回退链。
    if (pathname === "/cards/op12/OP12-102.png")
      await route.fulfill({ contentType: "image/webp", body: image });
    else await route.fulfill({ status: 404, body: "验证场景：图片不存在" });
  });
  const karooArt = fs.readFileSync(new URL("../opcgpro-web/public/sprites-thumb/EB02/EB02-001.webp", import.meta.url));
  await page.route(/\/cards[^/]*(?:\/catalog-v1\/\d+)?\/eb02\/EB02-001_alt2\./, route =>
    route.fulfill({ contentType: "image/webp", body: karooArt }));
  const friendActions = [];
  let onlineListRequests = 0;
  let sendCardBack;
  const roster = [
    { account: "idle-mate", name: "航海士", online: true, status: "idle" },
    { account: "busy-mate", name: "剑士", online: true, status: "playing", roomId: "fixture-room", seatIndex: 1, spectateMode: "password" },
    { account: "away-mate", name: "厨师", online: false, status: "offline" },
  ];
  await page.routeWebSocket("**/ws", socket => socket.onMessage(raw => {
    const message = JSON.parse(String(raw));
    if (message.proto === "MsgSecret") {
      sendCardBack = (cardBackId) => socket.send(JSON.stringify({
        proto: "MsgPlayerData", result: true, account: "card-image-fixture", displayName: "卡图验证",
        ownsFlameCardBack: true, cardBackId, decks: [],
      }));
      socket.send(JSON.stringify({ proto: "MsgSecret", result: true }));
      socket.send(JSON.stringify({ proto: "MsgLogin", result: true,
        account: "card-image-fixture", name: "卡图验证", decks: [], authToken: "card-image-fixture" }));
      socket.send(JSON.stringify({ proto: "MsgOnlineCount", count: 42 }));
    } else if (message.proto === "MsgUpdateCardBack") {
      sendCardBack(message.cardBackId);
    } else if (message.proto === "MsgPlayerList") {
      onlineListRequests++;
      socket.send(JSON.stringify({ proto: "MsgPlayerList", players: [{ account: "online-fixture", name: "在线名单验证玩家", status: "idle" }] }));
      socket.send(JSON.stringify({ proto: "MsgOnlineCount", count: 43 }));
    } else if (message.proto === "MsgFriendList") {
      socket.send(JSON.stringify({ proto: "MsgFriendList", friends: roster }));
    } else if (message.proto === "MsgFriendChat") {
      socket.send(JSON.stringify({ ...message, result: true, id: "social-fixture-msg", fromAccount: "card-image-fixture", fromName: "卡图验证", toName: "航海士", sentAt: Date.now() }));
    } else if (message.proto === "MsgInvitePlayer" || message.proto === "MsgFriendRemove") {
      friendActions.push(message);
    } else if (message.proto === "MsgPing") socket.send(JSON.stringify(message));
  }));
  const updatesDialog = page.getByRole("dialog", { name: "更新日志", exact: true });
  await page.goto(`${baseUrl}/home`, { waitUntil: "domcontentloaded" });
  const lobby = page.getByRole("heading", { name: "对战大厅", exact: true });
  await lobby.waitFor();
  assert.equal(await updatesDialog.count(), 0, "登录不应弹出更新日志");
  const header = page.locator("[data-site-header]");
  const mobile = viewport.width < 1200;
  const bottomNav = viewport.width < 768;
  const nav = page.getByRole("navigation", { name: "主要导航", exact: true });
  assert.equal(await nav.getAttribute("data-site-navigation"), bottomNav ? "bottom" : "header");
  const entries = ["卡牌图鉴", "构建卡组", "数据统计", "对战"];
  assert.deepEqual(await nav.locator(":scope > :visible").allTextContents(),
    bottomNav ? ["主页", ...entries] : [...entries, "赛事"]);
  const profile = header.getByRole("button", { name: "个人中心", exact: true });
  const siteEntry = (name) => (name === "赛事" ? header : nav).getByRole("button", { name, exact: true });
  for (const name of ["构建卡组", "赛事", "数据统计"]) await siteEntry(name).waitFor();
  const social = page.getByRole("complementary", { name: "好友与聊天" });
  if (mobile) await header.getByRole("button", { name: "好友与聊天" }).click();
  const socialNav = social.getByRole("navigation", { name: "社交功能" });
  await socialNav.waitFor();
  assert.deepEqual(await socialNav.getByRole("button").evaluateAll(buttons => buttons.map(button => button.getAttribute("aria-label"))),
    ["好友列表", "私聊", "好友申请", "添加好友", "屏蔽名单", "大厅聊天", "收起好友与聊天"]);
  const list = social.getByRole("group", { name: "好友列表" });
  await list.getByText("在线", { exact: true }).waitFor();
  await list.getByText("对战中", { exact: true }).waitFor();
  await list.getByText("离线", { exact: true }).waitFor();
  assert.equal(await social.getByText("在线玩家", { exact: true }).count(), 0);
  const coarsePointer = await page.evaluate(() => matchMedia("(pointer: coarse)").matches);
  async function invite() {
    if (coarsePointer) {
      await list.getByRole("button", { name: "更多操作：航海士" }).click();
      await list.getByRole("menuitem", { name: "邀请对战" }).click();
    } else {
      const action = list.getByRole("button", { name: "邀请对战：航海士" });
      await action.hover();
      const visuals = await action.evaluate(el => {
        const style = getComputedStyle(el);
        return { border: style.borderRadius, width: el.getBoundingClientRect().width };
      });
      assert.ok(parseFloat(visuals.border) > 0 && visuals.width > 0, "好友操作应显示新版按钮轮廓");
      await action.click();
    }
  }
  await invite();
  if (coarsePointer) await list.getByRole("button", { name: "更多操作：剑士" }).click();
  await list.getByRole("button", { name: /密码观战/ }).click();
  await page.getByRole("dialog", { name: "输入观战码" }).getByRole("button", { name: "取消" }).click();
  await list.getByRole("button", { name: "私聊：航海士" }).click();
  await social.getByRole("textbox", { name: "好友聊天消息" }).fill("好友会话验证");
  await social.getByRole("button", { name: "发送好友消息" }).click();
  await social.getByText("好友会话验证", { exact: true }).waitFor();
  await socialNav.getByRole("button", { name: "大厅聊天", exact: true }).click();
  await social.getByPlaceholder("输入大厅消息").waitFor();
  await socialNav.getByRole("button", { name: "私聊", exact: true }).click();
  await social.getByRole("option", { name: /航海士/ }).click();
  await social.getByText("好友会话验证", { exact: true }).waitFor();
  await socialNav.getByRole("button", { name: "好友列表", exact: true }).click();
  const remove = async () => {
    if (coarsePointer) {
      await list.getByRole("button", { name: "更多操作：厨师" }).click();
      await list.getByRole("menuitem", { name: "删除好友" }).click();
    } else {
      await list.getByRole("button", { name: "删除好友：厨师" }).click();
    }
  };
  await remove();
  const confirmation = page.getByRole("dialog", { name: /确认删除好友.*厨师/ });
  const cancel = confirmation.getByRole("button", { name: "取消" });
  assert.ok(await cancel.evaluate(el => el === document.activeElement), "删除确认应默认聚焦取消");
  await page.keyboard.press("Escape");
  await confirmation.waitFor({ state: "hidden" });
  await remove();
  await cancel.click();
  assert.equal(friendActions.filter(action => action.proto === "MsgFriendRemove").length, 0);
  await remove();
  await confirmation.getByRole("button", { name: "确认删除", exact: true }).click();
  await social.getByRole("button", { name: "收起好友与聊天" }).click();
  assert.ok(friendActions.some(action => action.proto === "MsgInvitePlayer" && action.toAccount === "idle-mate"));
  assert.equal(friendActions.filter(action => action.proto === "MsgFriendRemove" && action.account === "away-mate").length, 1);
  for (const [name, view] of [["构建卡组", "builder"], ["赛事", "tournaments"], ["数据统计", "stats"]]) {
    const entry = siteEntry(name);
    await entry.click();
    await page.waitForURL(url => url.searchParams.get("view") === view);
    await entry.and(page.locator('[aria-current="page"]')).waitFor();
  }
  const statsNav = page.getByRole("navigation", { name: "数据统计子导航" });
  await statsNav.getByRole("button", { name: "环境概览", pressed: true }).waitFor();
  const players = statsNav.getByRole("button", { name: "排行榜", exact: true });
  await players.click();
  const isPlayerPage = url => url.searchParams.get("view") === "stats" && url.searchParams.get("tab") === "players";
  await page.waitForURL(isPlayerPage);
  await page.getByRole("tab", { name: "标准", exact: true, selected: true }).waitFor();
  await page.getByRole("tab", { name: "超限", exact: true }).click();
  assert.equal(await nav.getByRole("button", { name: "数据统计" }).getAttribute("aria-current"), "page");
  await page.goBack();
  await statsNav.getByRole("button", { name: "环境概览", pressed: true }).waitFor();
  await page.goForward();
  await statsNav.getByRole("button", { name: "排行榜", pressed: true }).waitFor();
  await page.goto(baseUrl + "/home?view=leaderboard");
  await page.waitForURL(isPlayerPage);
  await statsNav.getByRole("button", { name: "排行榜", pressed: true }).waitFor();
  await profile.click();
  const profileNav = page.getByRole("navigation", { name: "个人中心" });
  await profileNav.getByRole("button", { name: "对局记录" }).click();
  await page.waitForURL(url => url.searchParams.get("view") === "history");
  assert.equal(await profile.getAttribute("aria-current"), "page");
  await profileNav.getByRole("button", { name: "个人资料" }).click();
  await page.getByRole("heading", { name: "经典卡背", exact: true }).waitFor();
  assert.equal(await page.locator("main img[src*=card-back-images]").count(), 0);
  const reward = page.getByRole("button", { name: "选用烧烧果实争夺战卡背", exact: true });
  assert.equal(await reward.count(), 0, "未获奖账号不出现限定卡背入口");
  sendCardBack("classic");
  await reward.waitFor();
  await reward.locator('img[data-card-back="flame-fruit"]').evaluate(img => img.decode());
  await reward.click();
  await page.getByRole("button", { name: "选用烧烧果实争夺战卡背", pressed: true }).waitFor();
  await page.getByRole("button", { name: "选用经典卡背" }).click();
  await page.getByRole("button", { name: "选用经典卡背", pressed: true }).waitFor();
  assert.equal(await page.getByRole("main").getByRole("button", { name: /在线玩家/ }).count(), 0);
  const home = header.getByRole("button", { name: "返回首页", exact: true });
  await home.click({ trial: true });
  const homeBox = await home.boundingBox();
  assert.ok(homeBox && homeBox.width >= 44 && homeBox.height >= 44, "主页入口触控范围不足。");
  await home.click();
  const landing = page.locator("[data-home-landing]");
  await landing.getByRole("heading", { name: "卡查，构筑，对战" }).waitFor();
  assert.equal(await home.getAttribute("aria-current"), "page");
  const onlinePlayers = header.getByRole("button", { name: "查看 42 名在线玩家", exact: true });
  await onlinePlayers.waitFor();
  assert.match((await onlinePlayers.textContent()).trim(), /^42(?:\s*人在线)?$/);
  const onlineBox = await onlinePlayers.boundingBox();
  const socialBox = await header.getByRole("button", { name: "好友与聊天" }).boundingBox();
  const onlineMinimumHeight = viewport.width >= 1200 ? 32 : 44;
  assert.ok(onlineBox && socialBox && onlineBox.width >= 44 && onlineBox.height >= onlineMinimumHeight
    && onlineBox.x >= 0 && onlineBox.x + onlineBox.width <= socialBox.x,
  "在线人数入口应在好友与聊天左侧，并保留完整的触控范围。");
  if (bottomNav) {
    const brandBox = await header.getByRole("button", { name: "返回首页", exact: true }).boundingBox();
    const tournamentBox = await header.getByRole("button", { name: "赛事", exact: true }).boundingBox();
    assert.ok(brandBox && tournamentBox && brandBox.width >= 44 && brandBox.x + brandBox.width <= tournamentBox.x,
      "窄屏站标应保留触控范围，并避开右侧操作入口。");
  }
  assert.equal(onlineListRequests, 0, "显示在线人数时不应主动拉取玩家名单。");
  await onlinePlayers.click();
  const onlineDialog = page.getByRole("dialog", { name: "在线玩家", exact: true });
  await onlineDialog.getByText("在线名单验证玩家", { exact: true }).waitFor();
  await onlineDialog.getByRole("button", { name: "关闭弹窗", exact: true }).click();
  await onlineDialog.waitFor({ state: "hidden" });
  assert.equal(onlineListRequests, 1);
  await header.getByRole("button", { name: "查看 43 名在线玩家", exact: true }).waitFor();
  await landing.getByRole("button", { name: /查看完整环境统计/ }).click();
  await page.getByRole("button", { name: "环境概览", exact: true, pressed: true }).waitFor();
  await home.click();
  await landing.getByRole("link", { name: /前往对战大厅/ }).click();
  await lobby.waitFor();
  const catalog = nav.getByRole("button", { name: "卡牌图鉴", exact: true });
  await catalog.click({ trial: true });
  const catalogBox = await catalog.boundingBox();
  const mainBox = await page.getByRole("main").boundingBox();
  assert.ok(catalogBox && mainBox && catalogBox.width >= 44 && catalogBox.height >= (viewport.width >= 1200 ? 30 : 44)
    && catalogBox.x >= 0 && catalogBox.y >= 0 && catalogBox.x + catalogBox.width <= viewport.width
    && (bottomNav ? catalogBox.y >= mainBox.y + mainBox.height - 1 : catalogBox.y + catalogBox.height <= mainBox.y + 1),
  "卡牌图鉴入口的位置或触控范围不正确。");
  const settings = page.getByRole("button", { name: "打开设置", exact: true });
  for (const control of [settings, profile]) {
    await control.click({ trial: true });
    const box = await control.boundingBox();
    assert.ok(box && (catalogBox.x + catalogBox.width <= box.x || box.x + box.width <= catalogBox.x
      || catalogBox.y + catalogBox.height <= box.y || box.y + box.height <= catalogBox.y),
    "卡牌图鉴入口与其他控件重叠。");
  }
  await settings.click();
  const settingsPanel = page.getByRole("dialog", { name: "设置", exact: true });
  await settingsPanel.waitFor();
  await page.waitForFunction(isMobile => {
    const panel = [...document.querySelectorAll("[data-modal-dialog]")].find(dialog => dialog.querySelector("[data-settings-layout]"));
    if (!panel) return false;
    const box = panel.getBoundingClientRect();
    return isMobile ? box.bottom >= innerHeight - 2 : box.right >= innerWidth - 25 && box.x > innerWidth / 2;
  }, mobile);
  await settingsPanel.getByRole("button", { name: "关闭弹窗" }).click();
  await settingsPanel.waitFor({ state: "hidden" });
  await catalog.click();
  await page.getByRole("heading", { name: "卡牌图鉴", exact: true }).waitFor();
  assert.equal(await catalog.getAttribute("aria-current"), "page");
  const catalogScroll = page.locator("[data-catalog-columns]");
  await catalogScroll.waitFor();
  if (bottomNav) await page.locator('[data-catalog-columns="2"]').waitFor();
  const catalogFilters = page.locator("[data-card-catalog] > header");
  await catalogScroll.getByRole("button", { name: /^查看.+详情$/ }).first().waitFor();
  const filterTop = await catalogFilters.evaluate(header => header.getBoundingClientRect().top);
  await catalogScroll.evaluate(scroll => { scroll.scrollTop = scroll.scrollHeight; });
  await page.waitForFunction(expectedTop => {
    const scroll = document.querySelector("[data-catalog-columns]");
    const frame = scroll.getBoundingClientRect();
    const filters = document.querySelector("[data-card-catalog] > header").getBoundingClientRect();
    const cards = scroll.querySelectorAll('button[aria-label^="查看"]');
    const lastCard = cards[cards.length - 1]?.getBoundingClientRect();
    return scroll.scrollTop > 0 && Math.abs(filters.top - expectedTop) <= 1
      && filters.bottom <= frame.top + 1
      && Math.abs(scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop) <= 1
      && lastCard?.top >= frame.top && lastCard.bottom <= frame.bottom + 1;
  }, filterTop);
  await catalogScroll.evaluate(scroll => { scroll.scrollTop = 0; });
  if (!mobile) {
    for (const width of [1280, 1920]) {
      await page.setViewportSize({ width, height: viewport.height });
      await page.locator('[data-catalog-columns="8"]').waitFor();
      assert.equal(await nav.getAttribute("data-site-navigation"), "header");
      assert.deepEqual(await nav.locator(":scope > :visible").allTextContents(), [...entries, "赛事"]);
    }
    await page.setViewportSize(viewport);
    const density = page.getByRole("group", { name: "每行卡牌数量", exact: true });
    const fiveColumns = density.getByRole("button", { name: "5列", exact: true });
    await fiveColumns.click();
    await page.locator('[data-catalog-columns="5"]').waitFor();
    assert.equal(await fiveColumns.getAttribute("aria-pressed"), "true");
  }
  await page.locator('input[type="search"]:visible').fill("OP12-102");
  const card = page.getByRole("button", { name: "查看 白星（OP12-102）详情", exact: true });
  await card.waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll('button[aria-label="查看 白星（OP12-102）详情"] img')]
    .some(element => element.complete && element.naturalWidth > 0 && element.src.includes("/cards/op12/OP12-102.png")),
  null, { timeout: 15_000 });
  assert.ok(requests.includes("/cards-thumb/op12/OP12-102_01.webp"));
  assert.ok(requests.some((pathname) => /^\/cards-thumb\/catalog-v1\/\d+\/op12\/OP12-102_01\.avif$/.test(pathname)));
  assert.ok(requests.includes("/cards/op12/OP12-102.png"));
  assert.doesNotMatch(await card.innerText(), /图片暂不可用/);
  await card.click();
  const dialog = page.getByRole("dialog", { name: "白星", exact: true });
  await dialog.waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll("[data-card-info-image] img")]
    .some(element => element.complete && element.naturalWidth > 0 && element.src.includes("/cards/op12/OP12-102.png")));
  const close = dialog.getByRole("button", { name: "关闭弹窗", exact: true });
  // 等弹窗缩放动画回到实际48像素，避免把进场中的0.9倍缩放当成触控区不足。
  await page.waitForFunction(() => {
    const button = document.querySelector('button[aria-label="关闭弹窗"]');
    const box = button?.getBoundingClientRect();
    return box && box.width >= 47.5 && box.height >= 47.5;
  });
  const bounds = await close.boundingBox();
  assert.ok(bounds && bounds.width >= 44 && bounds.height >= 44 && bounds.x >= -1 && bounds.y >= -1
    && bounds.x + bounds.width <= viewport.width + 1 && bounds.y + bounds.height <= viewport.height + 1,
  `卡牌详情关闭按钮越界或触控范围不足：${JSON.stringify(bounds)}`);
  if (process.env.GRANDUMI_TEST_TEMP_ROOT)
    await page.screenshot({ path: path.join(process.env.GRANDUMI_TEST_TEMP_ROOT, `feedback-card-image-${viewport.width}.png`) });
  await close.click();
  await dialog.waitFor({ state: "hidden" });
  await page.locator('input[type="search"]:visible').fill("EB02-001");
  const karoo = page.getByRole("button", { name: "查看 卡鲁（EB02-001）详情", exact: true });
  await karoo.waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll('button[aria-label="查看 卡鲁（EB02-001）详情"] img')]
    .some(element => element.complete && element.naturalWidth > 0 && element.src.includes("EB02-001_alt2")));
  await karoo.click();
  const karooDialog = page.getByRole("dialog", { name: "卡鲁", exact: true });
  await karooDialog.waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll("[data-card-info-image] img")]
    .some(element => element.complete && element.naturalWidth > 0 && element.src.includes("EB02-001_alt2")));
  if (process.env.GRANDUMI_TEST_TEMP_ROOT)
    await page.screenshot({ path: path.join(process.env.GRANDUMI_TEST_TEMP_ROOT, `qq-karoo-image-${viewport.width}.png`) });
  await karooDialog.getByRole("button", { name: "关闭弹窗", exact: true }).click();
  await karooDialog.waitFor({ state: "hidden" });
  await nav.getByRole("button", { name: "对战", exact: true }).click();
  await lobby.waitFor();
  assert.equal(await catalog.getAttribute("aria-current"), null);

  // 等候房与站内页面共用顶栏，浏览其他页签不会退出当前房间。
  await page.goto(`${baseUrl}/layout-verification/friendly-hex?view=room`, { waitUntil: "domcontentloaded" });
  const room = page.getByRole("heading", { name: "房间码友谊战", exact: true });
  const roomCode = page.getByText("HEX903", { exact: true });
  const battle = nav.getByRole("button", { name: "对战", exact: true });
  await room.waitFor();
  await roomCode.waitFor();
  assert.equal(await battle.getAttribute("aria-current"), "page");
  const roomHeader = await header.elementHandle();
  assert.ok(roomHeader, "友谊战等候房没有站内顶栏。");
  await home.click();
  await landing.getByRole("heading", { name: "卡查，构筑，对战" }).waitFor();
  await battle.click();
  await roomCode.waitFor();
  assert.ok(await roomHeader.evaluate(element => element === document.querySelector("[data-site-header]")));
  await roomHeader.dispose();

  assert.deepEqual(errors, []);
  console.log(`站点导航、经典卡背、图鉴密度和卡牌详情验证通过：${viewport.width}×${viewport.height}`);
}
