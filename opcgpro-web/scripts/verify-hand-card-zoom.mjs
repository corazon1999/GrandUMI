// 以 GRANDUMI_LAYOUT_VERIFICATION=1 启动本地前端，再运行本脚本。
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, devices } from "playwright-core";

const origin = new URL(process.env.GRANDUMI_VERIFY_ORIGIN ?? "http://127.0.0.1:3010");
const browser = await chromium.launch({ headless: true, ...(process.platform === "win32" ? { channel: "msedge" } : {}) });

try {
  for (const viewport of [{ width: 390, height: 844 }, { width: 360, height: 780 }]) {
    const context = await browser.newContext({ ...devices["Pixel 7"], viewport });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) => new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort());
    await page.goto(new URL("/layout-verification/card-sort?device=mobile", origin).href, { waitUntil: "domcontentloaded" });
    const board = page.locator("[data-card-sort-verification]");
    const handCard = page.locator('[data-hand-order-id="sort-hand-0"] [data-game-board-interactive]');
    const close = page.getByRole("button", { name: "关闭卡牌详情", exact: true });
    const client = await context.newCDPSession(page);
    const hold = async (target) => {
      await target.waitFor();
      const box = await target.boundingBox();
      assert.ok(box, "长按目标应当可见");
      await client.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) }],
      });
      await delay(650);
      await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };

    await hold(handCard);
    await page.locator("[data-card-effect-text]").filter({ hasText: "查看己方卡组顶的5张牌" }).waitFor();
    assert.equal(await page.locator("[data-layout-preview]").getAttribute("data-layout-rotated"), "true");
    await hold(close);
    await close.waitFor({ state: "detached", timeout: 2000 });
    assert.equal(await board.getAttribute("data-card-sort-selected"), "", "查看详情不得选中手牌");

    await page.locator("[data-verification-counter]").evaluate((button) => button.click());
    await hold(handCard);
    await close.waitFor();
    await page.touchscreen.tap(6, 6);
    await close.waitFor({ state: "detached", timeout: 2000 });
    assert.equal(await board.getAttribute("data-card-sort-request"), "", "轻点遮罩关闭详情不得提交手牌反击");
    await handCard.tap();
    assert.equal(await board.getAttribute("data-card-sort-request"), "反击:0", "正常轻点手牌仍应提交反击");
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`${viewport.width}×${viewport.height} 旋转对局手牌详情触控验证通过`);
  }
} finally {
  await browser.close();
}
