import assert from "node:assert/strict";

/** 使用独立会话检查首页、桌面安装和浏览器全屏，不向设备安装任何应用。 */
export async function verifyMobileDisplay(browser, baseUrl) {
  const scenarios = ["fullscreen", "install", "iphone", "standalone"];
  for (const scenario of scenarios) {
    const viewport = scenario === "fullscreen" ? { width: 390, height: 844 } : { width: 360, height: 780 };
    const context = await browser.newContext({
      viewport, isMobile: true, hasTouch: true, locale: "zh-CN",
      ...(scenario === "iphone" ? { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1" } : {}),
    });
    try {
      const page = await context.newPage();
      await page.routeWebSocket("**", () => {});
      await page.route("**/*", route => route.request().resourceType() === "image" ? route.abort() : route.continue());
      await page.addInitScript(mode => {
        if (mode === "standalone") Object.defineProperty(navigator, "standalone", { value: true });
        if (mode === "iphone") {
          Object.defineProperty(Element.prototype, "requestFullscreen", { value: undefined });
          Object.defineProperty(Element.prototype, "webkitRequestFullscreen", { value: undefined });
        }
      }, scenario);
      await page.goto(baseUrl + "/home", { waitUntil: "domcontentloaded" });
      const button = (root, name) => root.getByRole("button", { name, exact: true });
      const header = page.locator("[data-site-header]");
      const enter = button(header, "进入全屏");
      const hint = page.locator("[data-install-hint]");
      const settings = page.getByRole("dialog", { name: "设置", exact: true });
      await page.locator("[data-home-landing]").waitFor();
      if (scenario === "standalone") {
        await button(header, "打开设置").tap();
        await settings.waitFor();
        assert.equal(await enter.count(), 0);
        assert.equal(await hint.count(), 0);
        assert.equal(await button(settings, "安装到桌面").count(), 0);
        continue;
      }
      await hint.waitFor();
      for (const control of [enter, button(hint, "安装到桌面"), button(hint, "关闭安装提示")]) {
        const box = await control.boundingBox();
        assert.ok(box && box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x + box.width <= viewport.width,
          `首页全屏或安装按钮越界或过小 ${JSON.stringify(box)}`);
        await control.tap({ trial: true });
      }
      if (scenario === "fullscreen") {
        await button(hint, "关闭安装提示").tap();
        await page.reload({ waitUntil: "domcontentloaded" });
        await enter.waitFor();
        assert.equal(await hint.count(), 0, "已关闭的安装提示不应重复出现");
        await enter.tap();
        await page.waitForFunction(() => document.fullscreenElement === document.documentElement);
        await enter.waitFor({ state: "hidden" });
        const navigation = page.locator('[data-site-navigation="bottom"]');
        await navigation.getByText("卡牌图鉴", { exact: true }).tap();
        await page.locator("#grandumi-hero-search").waitFor({ state: "hidden" });
        assert.ok(await page.evaluate(() => !!document.fullscreenElement), "站内切换不应退出全屏");
        await button(header, "打开设置").tap();
        await button(settings, "退出全屏").tap();
        await enter.waitFor();
        assert.equal(await page.evaluate(() => !!document.fullscreenElement), false);
        await button(header, "打开设置").tap();
        await button(settings, "安装到桌面").tap();
        await page.getByRole("dialog", { name: "安装到桌面" }).getByText(/打开浏览器菜单/).waitFor();
      } else if (scenario === "iphone") {
        await enter.tap();
        const help = page.getByRole("dialog", { name: "全屏显示" });
        await help.getByText(/Safari/).waitFor();
        await button(help, "我知道了").tap();
        await help.waitFor({ state: "hidden" });
      } else {
        const deferred = await page.evaluate(() => {
          const event = new Event("beforeinstallprompt", { cancelable: true });
          event.prompt = async () => {
            document.body.dataset.installRequested = navigator.userActivation.isActive ? "点击" : "自动";
          };
          event.userChoice = Promise.resolve({ outcome: "dismissed" });
          window.dispatchEvent(event);
          return event.defaultPrevented;
        });
        assert.equal(deferred, true, "应保存安装请求直到用户主动点击");
        await button(hint, "安装到桌面").tap();
        assert.equal(await page.locator("body").getAttribute("data-install-requested"), "点击");
        await button(header, "打开设置").tap();
        await button(settings, "安装到桌面").tap();
        const help = page.getByRole("dialog", { name: "安装到桌面" });
        await help.waitFor();
        await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
        await help.waitFor({ state: "hidden" });
        await button(header, "打开设置").tap();
        await settings.waitFor();
        assert.equal(await button(settings, "安装到桌面").count(), 0);
      }
    } finally {
      await context.close();
    }
  }
  console.log("首页全屏、站内切换、安装触发与取消、苹果设备引导和桌面启动通过。");
}
