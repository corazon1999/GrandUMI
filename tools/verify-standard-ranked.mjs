import assert from "node:assert/strict";

export async function verifyLobbyModeExpansion(page) {
  const modes = page.getByRole("group", { name: "对战模式", exact: true });
  const scenarios = [
    ["ranked", "开始标准排位匹配"],
    ["casual", "开始标准休闲匹配"],
    ["friend", "创建房间"],
    ["expansion", "开始新卡扩展匹配"],
    ["practice", "开始练习"],
    ["hex", "开始海克斯匹配"],
    ["ranked", "开始标准排位匹配"],
  ];
  for (const [mode, action] of scenarios) {
    const trigger = modes.locator(`button[data-mode="${mode}"]`);
    await trigger.click();
    assert.equal(await trigger.getAttribute("aria-expanded"), "true", `${mode} 未展开。`);
    assert.equal(await modes.locator('button[data-mode][aria-expanded="true"]').count(), 1, "上一个模式未收起。");
    const panelId = await trigger.getAttribute("aria-controls");
    const panel = page.locator(`[id="${panelId}"]`);
    await panel.getByRole("button", { name: action, exact: true }).waitFor({ state: "visible" });
    assert.ok(await trigger.evaluate((button, id) => {
      const panel = document.getElementById(id);
      const group = button.parentElement;
      const bar = group.getBoundingClientRect();
      const body = panel.getBoundingClientRect();
      const options = [...group.querySelectorAll("button[data-mode]")].map(b => b.getBoundingClientRect());
      return group.parentElement === panel.parentElement && options.length === 6 &&
        options.every(b => b.width >= 44 && b.height >= 44) &&
        (bar.width > 250
          ? Math.abs(bar.bottom - body.top) <= 1 && new Set(options.map(b => b.y)).size === 2
          : Math.abs(bar.right - body.left) <= 1 && new Set(options.map(b => b.x)).size === 1);
    }, panelId), mode + " 的入口尺寸、排列或设置区位置不正确。");
    assert.equal(await page.locator("[data-lobby-workspace] section[id^=lobby-mode-]:visible").count(), 1, "存在多个可见的模式面板。");
  }
}

/** 验证新旧卡组从同一个入口入队，以及排位操作的触控布局。 */
export async function verifyStandardRanked(page, baseUrl, viewport) {
  const requests = [];
  await page.routeWebSocket("**/ws", socket => socket.onMessage(raw => {
    const message = JSON.parse(String(raw));
    if (message.proto === "MsgSecret") socket.send(JSON.stringify({ proto: "MsgSecret", result: true }));
    else if (message.proto === "MsgPing") socket.send(JSON.stringify(message));
    else if (message.proto === "MsgEnterMatch") {
      requests.push(message);
      socket.send(JSON.stringify({ proto: "MsgEnterMatch", result: true, queueKind: message.queueKind }));
    } else if (message.proto === "MsgCancelMatch") socket.send(JSON.stringify({ proto: "MsgCancelMatch" }));
  }));

  const lobbyUrl = `${baseUrl}/layout-verification/hunters?view=lobby`;
  // 模拟更新前已选实卡环境的玩家。
  await page.evaluate(() => localStorage.setItem("grandumi_standard_ranked_card_pool_v1:account:hunter", "real"));
  const start = page.getByRole("button", { name: "开始标准排位匹配", exact: true });
  const modes = page.locator('div[aria-label="排位模式"]');
  const rules = page.locator("[data-matchmaking-rules]");

  async function checkTouchTarget(button) {
    await button.scrollIntoViewIfNeeded();
    const box = await button.boundingBox();
    assert.ok(box && box.width >= 44 && box.height >= 44 && box.x >= -1 && box.y >= -1
      && box.x + box.width <= viewport.width + 1 && box.y + box.height <= viewport.height + 1,
    `排位操作超出视口或触控区不足：${JSON.stringify(box)}`);
    await button.click({ trial: true });
  }

  for (const [url, leader] of [[lobbyUrl, "OP01-001"], [`${lobbyUrl}&deck=preview`, "ST38-001"]]) {
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await start.waitFor();
    const help = page.getByRole("button", { name: "匹配规则", exact: true });
    assert.equal(await rules.isVisible(), false);
    await help.click();
    await rules.waitFor();
    assert.match(await rules.innerText(), /标准排位使用统一卡池/);
    await page.getByRole("dialog").getByRole("button", { name: "关闭", exact: true }).click();
    await rules.waitFor({ state: "hidden" });
    assert.equal(await page.locator('[aria-label="标准排位卡池选择"]').count(), 0);
    assert.ok(await start.isEnabled(), "新旧卡组都应可直接排位。");
    await checkTouchTarget(start);
    await start.click();
    await page.getByText("正在寻找标准排位对手…", { exact: true }).waitFor();
    const request = requests.at(-1);
    assert.equal(request?.queueKind, "ranked");
    assert.match(request?.deck ?? "", new RegExp(`^(?:领航: )?${leader}(?:\\r?\\n|$)`));
    assert.equal(Object.hasOwn(request, "cardPool"), false);
    const cancel = page.getByRole("button", { name: "取消匹配", exact: true });
    await checkTouchTarget(cancel);
    await cancel.click();
    await start.waitFor();
  }

  const wild = modes.getByRole("button", { name: "超限", exact: true });
  const standard = modes.getByRole("button", { name: "标准", exact: true });
  await checkTouchTarget(wild);
  await wild.click();
  await page.getByRole("button", { name: "开始超限排位匹配", exact: true }).waitFor();
  await checkTouchTarget(standard);
  await standard.click();
  await start.waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "排位界面出现横向溢出。");
  await page.goto(lobbyUrl, { waitUntil: "domcontentloaded" });
  await start.waitFor();
  await verifyLobbyModeExpansion(page);
  console.log(`标准排位统一入队与触控布局通过：${viewport.width}×${viewport.height}`);
}
