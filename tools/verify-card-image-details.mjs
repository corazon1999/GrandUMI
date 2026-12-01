import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

/** 派生图及异画缺失时，真实图鉴和详情应继续尝试仍可用的本地原图。 */
export async function verifyCardImageDetails(parentPage, baseUrl, viewport) {
  // 其它对局用例会持久化模拟登录状态；独立会话避免跨标签账号切换反复弹更新日志。
  const context = await parentPage.context().browser().newContext({
    viewport, isMobile: viewport.width < 600, hasTouch: viewport.width < 600,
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
  await page.routeWebSocket("**/ws", socket => socket.onMessage(raw => {
    const message = JSON.parse(String(raw));
    if (message.proto === "MsgSecret") {
      socket.send(JSON.stringify({ proto: "MsgSecret", result: true }));
      socket.send(JSON.stringify({ proto: "MsgLogin", result: true,
        account: "card-image-fixture", name: "卡图验证", decks: [], authToken: "card-image-fixture" }));
    } else if (message.proto === "MsgPing") socket.send(JSON.stringify(message));
  }));
  const acknowledge = page.getByRole("button", { name: "我知道了", exact: true });
  await page.goto(`${baseUrl}/home`, { waitUntil: "domcontentloaded" });
  const lobby = page.getByRole("heading", { name: "开始对战", exact: true });
  await lobby.waitFor();
  await acknowledge.waitFor({ state: "visible" });
  await acknowledge.click();
  await acknowledge.waitFor({ state: "hidden" });
  const header = page.locator("[data-site-header]");
  const mobile = viewport.width < 1200;
  const nav = header.getByRole("navigation", { name: "主要导航", exact: true });
  assert.equal(await nav.getAttribute("data-site-navigation"), "header");
  const utilitiesButton = header.getByRole("button", { name: "账户与更多功能" });
  await utilitiesButton.click();
  const utilities = page.getByRole("dialog", { name: "账户与更多功能" });
  for (const name of ["个人中心", "赛事", "排行榜", "对局记录", "好友", "聊天", "更新日志"]) {
    await utilities.getByRole("button", { name, exact: true }).waitFor();
  }
  assert.doesNotMatch(await utilities.innerText(), /交易所|卡背广场/);
  await utilities.getByRole("button", { name: "个人中心", exact: true }).click();
  await utilities.waitFor({ state: "hidden" });
  await page.getByRole("heading", { name: "经典卡背", exact: true }).waitFor();
  assert.equal(await page.locator("main img[src*=card-back-images]").count(), 0);
  const home = nav.getByRole("button", { name: "主页", exact: true });
  await home.click({ trial: true });
  const homeBox = await home.boundingBox();
  assert.ok(homeBox && homeBox.width >= 44 && homeBox.height >= 44, "主页入口触控范围不足。");
  await home.click();
  const landing = page.locator("[data-home-landing]");
  await landing.getByRole("heading", { name: "卡查，构筑，对战" }).waitFor();
  assert.equal(await home.getAttribute("aria-current"), "page");
  await landing.getByRole("button", { name: /查看完整数据/ }).click();
  await page.getByRole("button", { name: "Leader榜", exact: true, pressed: true }).waitFor();
  await home.click();
  await landing.getByRole("button", { name: "前往对战大厅", exact: true }).click();
  await lobby.waitFor();
  const catalog = nav.getByRole("button", { name: "卡牌图鉴", exact: true });
  await catalog.click({ trial: true });
  const catalogBox = await catalog.boundingBox();
  const mainBox = await page.getByRole("main").boundingBox();
  assert.ok(catalogBox && mainBox && catalogBox.width >= 44 && catalogBox.height >= 44
    && catalogBox.x >= 0 && catalogBox.y >= 0 && catalogBox.x + catalogBox.width <= viewport.width
    && catalogBox.y + catalogBox.height <= mainBox.y + 1,
  "卡牌图鉴入口的位置或触控范围不正确。");
  const settings = page.getByRole("button", { name: "打开设置", exact: true });
  for (const control of [settings, utilitiesButton]) {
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
  await page.locator(`[data-catalog-columns="${mobile ? 2 : 7}"]`).waitFor();
  if (!mobile) {
    for (const width of [1280, 1920]) {
      await page.setViewportSize({ width, height: viewport.height });
      await page.locator("[data-catalog-columns=\"7\"]").waitFor();
      assert.equal(await nav.getAttribute("data-site-navigation"), "header");
    }
    await page.setViewportSize(viewport);
    await page.getByLabel("每行卡牌数量").selectOption("6");
    await page.locator('[data-catalog-columns="6"]').waitFor();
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
  await nav.getByRole("button", { name: "主页", exact: true }).click();
  await landing.getByRole("heading", { name: "卡查，构筑，对战" }).waitFor();
  await battle.click();
  await roomCode.waitFor();
  assert.ok(await roomHeader.evaluate(element => element === document.querySelector("[data-site-header]")));
  await roomHeader.dispose();

  assert.deepEqual(errors, []);
  console.log(`站点导航、经典卡背、图鉴密度和卡牌详情验证通过：${viewport.width}×${viewport.height}`);
}
