// 在已启动的本地开发副本执行。浏览器仅使用临时访客上下文，禁止外部资源和游戏连接。
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const origin = new URL(process.env.GRANDUMI_BROWSER_BASE_URL || "http://127.0.0.1:3000").origin;
assert.match(origin, /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/, "只允许验证本机页面");
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  for (const width of [1440, 390, 360]) {
    const page = await browser.newPage({
      viewport: { width, height: width === 360 ? 780 : 844 }, hasTouch: width < 768,
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(15_000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.routeWebSocket("**/*", socket => {
      if (socket.url().startsWith(origin.replace("http:", "ws:") + "/_next/")) socket.connectToServer();
    });
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname.startsWith("/backend/")) return route.fulfill({ json: {} });
      if (route.request().resourceType() === "image") return route.abort();
      return route.continue();
    });
    const button = (scope, name) => scope.getByRole("button", { name, exact: typeof name === "string" });
    for (const catalog of [true, false]) {
      await page.goto(origin + (catalog ? "/home?view=catalog" : "/home?view=builder&leader=OP18-001"),
        { waitUntil: "domcontentloaded", timeout: 90000 });
      const cards = page.locator(catalog ? '[data-card-catalog] button[aria-label^="查看 "]' : "[data-pool-card-art]");
      const search = page.getByRole("searchbox", { name: catalog ? "搜索卡名、卡号或关键词" : "搜索构筑牌池" });
      await cards.first().waitFor();
      await search.fill("根据此角色的力量适用以下效果");
      await page.locator(catalog ? 'button[aria-label*="OP18-004"]' : '[data-pool-card-art][aria-label*="OP18-004"]').first().waitFor();
      await search.fill("");
      if (!catalog && width < 768) await button(page, "展开或收起筛选").click();
      await button(page, catalog ? /^筛选/ : /^高级搜索/).click();
      const dialog = page.getByRole("dialog", { name: catalog ? "图鉴筛选面板" : "高级搜索" });
      const fields = dialog.locator("[data-advanced-card-filters]");
      if (catalog) await button(dialog, "高级搜索 ↓").click();
      await button(fields, "同时包含").click();
      for (const trait of ["动物", "阿拉巴斯坦王国"]) {
        await fields.getByLabel("查找特征").fill(trait);
        await button(fields, "包含特征 " + trait).click();
      }
      await fields.getByLabel("费用下限").fill("5");
      await fields.getByLabel("费用上限").fill("3");
      await fields.getByText("下限不能大于上限").waitFor();
      await fields.getByLabel("费用下限").fill("3");
      await fields.getByLabel("战力下限").fill("4000");
      await fields.getByLabel("反击上限").fill("1000");
      await fields.getByLabel("效果包含").fill("不可阻挡|流放");
      await fields.getByLabel("排除效果").fill("登场时");
      await button(fields, "有异画").click();
      await button(fields, "简中").click();
      await button(fields, "事件").click();
      const apply = button(dialog, catalog ? /应用筛选（1 张）/ : /查看 1 张/);
      await apply.waitFor();
      await button(fields, "速攻").click();
      await button(dialog, catalog ? /应用筛选（0 张）/ : /查看 0 张/).waitFor();
      await button(fields, "速攻").click();
      await apply.waitFor();
      await fields.getByLabel("查找特征").fill("动物");
      await button(fields, "排除特征 动物").click();
      await button(dialog, catalog ? /应用筛选（0 张）/ : /查看 0 张/).waitFor();
      await fields.getByLabel("查找特征").fill("动物");
      await button(fields, "包含特征 动物").click();
      assert.ok(await fields.evaluate(node => node.scrollWidth <= node.clientWidth + 1), "筛选内容横向溢出");
      await apply.click();
      await dialog.waitFor({ state: "hidden" });
      await cards.first().waitFor();
      assert.equal(await cards.count(), 1);
      assert.match(await cards.first().getAttribute("aria-label"), /OP18-004/);
      if (!catalog) {
        await cards.first().click();
        await page.reload({ waitUntil: "domcontentloaded" });
        await cards.first().waitFor();
        assert.equal(await cards.count(), 1, "刷新后从原草稿恢复筛选");
        assert.match(await cards.first().getAttribute("aria-label"), /OP18-004/);
        if (width < 768) await button(page, "展开或收起筛选").click();
      }
      await button(page, catalog ? "全部重置" : /^清除（/).click();
      await cards.nth(1).waitFor();
      console.log(width, catalog ? "图鉴" : "组卡", "效果、复合特征、区间、排除、关键词、异画、语言和重置通过");
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
