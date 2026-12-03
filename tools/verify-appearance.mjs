import assert from "node:assert/strict";

export async function verifyAppearance(browser, baseUrl) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage();
    await context.routeWebSocket("**/*", socket => socket.close());
    await page.goto(baseUrl + "/home", { waitUntil: "domcontentloaded" });
    const dialog = page.getByRole("dialog", { name: "设置", exact: true });
    const open = async () => {
      await page.locator('[data-layout-settings-trigger]').click();
      await dialog.getByRole("button", { name: /^通用设置/, expanded: false }).click();
    };
    const mode = (name) => dialog.getByRole("button", { name, exact: true });
    const background = (el) => getComputedStyle(el).backgroundColor;
    const header = page.locator("[data-site-header]");
    const gradient = (el) => getComputedStyle(el).backgroundImage;
    const picker = dialog.locator('input[type="color"]');
    await open();
    assert.equal(await mode("日间模式").getAttribute("aria-pressed"), "true");
    assert.equal(await picker.inputValue(), "#563879");
    const dayPaper = await dialog.evaluate(background);
    const dayCover = await header.evaluate(gradient);
    await mode("海蓝").click();
    assert.equal(await picker.inputValue(), "#245d9a");
    assert.notEqual(await header.evaluate(gradient), dayCover, "首页封面导航应采用选定的主题色");
    await picker.fill("#fffeeb");
    const contrast = await mode("日间模式").evaluate(el => {
      const css = getComputedStyle(el);
      const canvas = document.createElement("canvas").getContext("2d");
      const luminance = (color) => {
        canvas.fillStyle = color;
        canvas.fillRect(0, 0, 1, 1);
        const [r, g, b] = [...canvas.getImageData(0, 0, 1, 1).data].map(byte => {
          const channel = byte / 255;
          return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
        });
        return .2126 * r + .7152 * g + .0722 * b;
      };
      return (luminance(css.backgroundColor) + .05) / (luminance(css.color) + .05);
    });
    assert.ok(contrast >= 4.5, `浅色主题的选中文字对比度不足：${contrast}`);
    await mode("夜间模式").click();
    assert.equal(await picker.count(), 0);
    const nightPaper = await dialog.evaluate(background);
    assert.notEqual(nightPaper, dayPaper);
    await page.reload({ waitUntil: "domcontentloaded" });
    await open();
    assert.equal(await mode("夜间模式").getAttribute("aria-pressed"), "true");
    assert.equal(await dialog.evaluate(background), nightPaper);
    await mode("日间模式").click();
    assert.equal(await dialog.evaluate(background), dayPaper);
    assert.equal(await picker.inputValue(), "#fffeeb");
    await page.reload({ waitUntil: "domcontentloaded" });
    await open();
    assert.equal(await picker.inputValue(), "#fffeeb");
    await mode("经典紫").click();
    assert.equal(await header.evaluate(gradient), dayCover);
  } finally {
    await context.close();
  }
}
