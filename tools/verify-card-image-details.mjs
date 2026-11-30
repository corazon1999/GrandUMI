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
  await page.route("**/cards*/op12/OP12-102*", async route => {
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
  const header = page.getByRole("banner");
  const catalog = header.getByRole("navigation", { name: "顶部导航" })
    .getByRole("button", { name: "卡牌图鉴", exact: true });
  await catalog.click({ trial: true });
  const catalogBox = await catalog.boundingBox();
  const mainBox = await page.getByRole("main").boundingBox();
  assert.ok(catalogBox && mainBox && catalogBox.width >= 44 && catalogBox.height >= 44
    && catalogBox.x >= 0 && catalogBox.y >= 0 && catalogBox.x + catalogBox.width <= viewport.width
    && catalogBox.y + catalogBox.height <= mainBox.y,
  `顶部卡牌图鉴入口越界或触控范围不足：${JSON.stringify(catalogBox)}`);

  const mobile = viewport.width < 1024;
  const adjacent = [page.getByRole("button", { name: "打开设置", exact: true })];
  if (mobile) {
    adjacent.push(...["打开聊天", "打开好友中心", "更换头像"].map(name =>
      header.getByRole("button", { name, exact: true })));
  }
  for (const control of adjacent) {
    await control.click({ trial: true });
    const box = await control.boundingBox();
    assert.ok(box && (catalogBox.x + catalogBox.width <= box.x || box.x + box.width <= catalogBox.x
      || catalogBox.y + catalogBox.height <= box.y || box.y + box.height <= catalogBox.y),
    "顶部卡牌图鉴入口与其他控件重叠。");
  }
  await catalog.click();
  await page.getByRole("heading", { name: "卡牌图鉴", exact: true }).waitFor();
  assert.equal(await catalog.getAttribute("aria-current"), "page");
  await page.locator('input[type="search"]:visible').fill("OP12-102");
  const card = page.getByRole("button", { name: "查看 白星（OP12-102）详情", exact: true });
  await card.waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll('button[aria-label="查看 白星（OP12-102）详情"] img')]
    .some(element => element.complete && element.naturalWidth > 0 && element.src.includes("/cards/op12/OP12-102.png")),
  null, { timeout: 15_000 });
  assert.ok(requests.includes("/cards-thumb/op12/OP12-102_01.webp"));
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
  const otherNav = page.getByRole("navigation", { name: mobile ? "主要导航" : "桌面主要导航", exact: true });
  await otherNav.getByRole("button", { name: mobile ? "对战" : "大厅", exact: true }).click();
  await lobby.waitFor();
  assert.equal(await catalog.getAttribute("aria-current"), null);
  assert.deepEqual(errors, []);
  console.log(`顶部卡牌图鉴入口、卡图回退和卡牌详情验证通过：${viewport.width}×${viewport.height}`);
}
