import assert from "node:assert/strict";

export async function verifyAppearance(browser, baseUrl) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage();
    let allowMockLogin = false;
    let gameSocket;
    await context.routeWebSocket("**/*", socket => {
      if (!allowMockLogin) {
        socket.close();
        return;
      }
      socket.onMessage(data => {
        const message = JSON.parse(String(data));
        if (message.proto === "MsgSecret") {
          gameSocket = socket;
          socket.send(JSON.stringify({ proto: "MsgSecret", result: true }));
          socket.send(JSON.stringify({ proto: "MsgLogin", result: true, account: "appearance-fixture", name: "配色验证玩家" }));
        } else if (message.proto === "MsgPing") socket.send(JSON.stringify(message));
      });
    });
    await page.goto(baseUrl + "/home", { waitUntil: "domcontentloaded" });
    const dialog = page.getByRole("dialog", { name: "设置", exact: true });
    const open = async () => {
      await page.locator("[data-layout-settings-trigger]").click();
      await dialog.getByRole("button", { name: "通用", exact: true }).click();
    };
    const mode = (name) => dialog.getByRole("button", { name, exact: true });
    const background = (el) => getComputedStyle(el).backgroundColor;
    const header = page.locator("[data-site-header]");
    const gradient = (el) => getComputedStyle(el).backgroundImage;
    const picker = dialog.locator('input[type="color"]');
    const nav = header.locator("nav");
    const goTo = async (name) => {
      const link = nav.getByRole("button", { name, exact: true });
      await link.click();
      await link.and(nav.locator('[aria-current="page"]')).waitFor();
    };
    const close = () => dialog.getByRole("button", { name: "关闭弹窗", exact: true }).click();
    const verifyHeader = async (name, expected) => {
      await goTo(name);
      assert.equal(await header.evaluate(gradient), expected, `${name} 顶栏应保留主题色`);
      const selected = nav.getByRole("button", { name, exact: true });
    await selected.evaluate(async el => {
      await Promise.all(el.getAnimations().map(animation => animation.finished.catch(() => undefined)));
    });
    const selectedStyle = await selected.evaluate(el => {
      const css = getComputedStyle(el);
      const probe = document.createElement("span");
      probe.style.color = "var(--color-primary)";
      el.append(probe);
      const primary = getComputedStyle(probe).color;
      probe.remove();
      return { text: css.color, background: css.backgroundColor, primary };
    });
    assert.equal(selectedStyle.text, selectedStyle.primary);
    assert.equal(selectedStyle.background, "rgb(255, 255, 255)");
    };
    await open();
    assert.equal(await mode("日间模式").getAttribute("aria-pressed"), "true");
    assert.equal(await picker.inputValue(), "#563879");
    const dayPaper = await dialog.evaluate(background);
    const dayCover = await header.evaluate(gradient);
    await mode("海蓝").click();
    assert.equal(await picker.inputValue(), "#245d9a");
    const blueHome = await header.evaluate(gradient);
    assert.notEqual(blueHome, dayCover, "首页封面导航应采用选定的主题色");
    await close();
    await goTo("卡牌图鉴");
    const blueHeader = await header.evaluate(gradient);
    assert.match(blueHeader, /^linear-gradient/, "图鉴顶栏应使用主题渐变");
    await verifyHeader("构建卡组", blueHeader);
    await verifyHeader("数据统计", blueHeader);
    await verifyHeader("卡牌图鉴", blueHeader);
    await open();
    await picker.fill("#fffeeb");
    const customHeader = await header.evaluate(gradient);
    assert.notEqual(customHeader, blueHeader, "在图鉴中选色时，顶栏应立即更新");
    await close();
    await verifyHeader("构建卡组", customHeader);
    await open();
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
    await close();
    const brand = header.getByRole("button", { name: "返回首页", exact: true });
    await brand.click();
    await brand.and(header.locator('[aria-current="page"]')).waitFor();
    assert.equal(await header.evaluate(gradient), dayCover);

    await open();
    await mode("海蓝").click();
    await dialog.getByRole("button", { name: "对局", exact: true }).click();
    await dialog.getByRole("switch", { name: "动态特效", exact: true }).click();
    await close();
    allowMockLogin = true;
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "对战大厅", exact: true }).waitFor();
    gameSocket.send(JSON.stringify({ proto: "MsgGameStart", MainDeck: "OP15-001" }));
    await page.waitForURL(baseUrl + "/game");

    const surfaces = [
      ["牌桌背景", page.locator('[aria-hidden="true"][class*="boardSurface"]'), "rgb(32, 27, 49)"],
      ["操作面板", page.locator("[data-game-actions-panel]"), "rgba(33, 30, 47, 0.95)"],
      ["日志面板", page.getByRole("heading", { name: "对战日志", exact: true }).locator(".."), "rgba(33, 30, 47, 0.95)"],
      ["阶段栏", page.locator("[data-turn]"), "rgb(23, 20, 34)"],
    ];
    const verifyBoard = async (color) => {
      for (const [name, element, nightColor] of surfaces) {
        assert.equal(await element.evaluate(background), color ?? nightColor, `${name}应应用当前模式的配色`);
      }
    };
    await verifyBoard("rgb(36, 93, 154)");
    await page.getByRole("button", { name: "打开更多对局工具" }).click();
    await page.getByRole("dialog", { name: "更多对局工具" }).getByRole("button", { name: "设置", exact: true }).click();
    await dialog.getByRole("button", { name: "通用", exact: true }).click();
    await picker.fill("#fffeeb");
    await verifyBoard("rgb(255, 254, 235)");
    await mode("夜间模式").click();
    await verifyBoard();
    await mode("日间模式").click();
    await verifyBoard("rgb(255, 254, 235)");
  } finally {
    await context.close();
  }
}
