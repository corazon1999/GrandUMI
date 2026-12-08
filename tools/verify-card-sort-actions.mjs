import assert from "node:assert/strict";
import path from "node:path";

/** 复现时钟、双行昵称、撤回贴咚同时出现时，整理手牌挤走回合结束的反馈。 */
export async function verifyCardSortActions(page, baseUrl, viewport) {
  const mobile = viewport.width < 500;
  const address = `${baseUrl}/layout-verification/card-sort?crowded=1${mobile ? "&device=mobile" : ""}`;
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(address, { waitUntil: "domcontentloaded" });
  const sort = page.getByRole("button", { name: "整理手牌", exact: true });
  const end = page.getByRole("button", { name: "结束回合", exact: true });
  await sort.waitFor({ state: "visible" });
  await end.waitFor({ state: "visible" });
  async function clickable(button) {
    const bounds = await button.boundingBox();
    assert.ok(bounds && bounds.width >= 43.5 && bounds.height >= 43.5
      && bounds.x >= -1 && bounds.y >= -1
      && bounds.x + bounds.width <= viewport.width + 1
      && bounds.y + bounds.height <= viewport.height + 1,
    `操作超出视口或触控区不足：${await button.getAttribute("aria-label") || await button.innerText()} ${JSON.stringify(bounds)}`);
    const clear = await button.evaluate(element => {
      const r = element.getBoundingClientRect();
      return [0.2, 0.5, 0.8].every(x => [0.2, 0.5, 0.8].every(y => {
        const hit = document.elementFromPoint(r.x + r.width * x, r.y + r.height * y);
        return hit === element || element.contains(hit);
      }));
    });
    assert.equal(clear, true, `操作被遮挡：${await button.getAttribute("aria-label") || await button.innerText()}`);
  }
  await clickable(end);
  const sortContainer = mobile ? "[data-game-control-dock]" : "[data-hand-toolbar]";
  assert.equal(await sort.evaluate((element, selector) => !!element.closest(selector), sortContainer), true,
    "整理入口应位于对应布局的工具栏");
  await clickable(sort);
  if (!mobile) {
    assert.equal(await sort.innerText(), "sort");
    const label = await sort.locator("span").evaluate(element => ({ width: element.offsetWidth, height: element.offsetHeight }));
    assert.ok(label.width <= 42 && label.height <= 22, "整理按钮的可见尺寸应收紧");
    await verifyDesktopResourceAlignment(page, 1);
  }
  assert.equal(await page.locator("[data-game-chat-root]").getAttribute("data-layout-rotated"), String(mobile));
  const before = await page.locator("[data-hand-order-id]").evaluateAll(cards => cards.map(card => card.dataset.handOrderId));
  assert.equal(before.length, 5);
  await sort.click();
  await page.waitForFunction(() => document.querySelector("[data-hand-order-id]")?.getAttribute("data-hand-order-id") === "sort-hand-1");
  const after = await page.locator("[data-hand-order-id]").evaluateAll(cards => cards.map(card => card.dataset.handOrderId));
  assert.deepEqual(after, ["sort-hand-1", "sort-hand-3", "sort-hand-0", "sort-hand-4", "sort-hand-2"]);
  if (!mobile) {
    await page.locator("[data-hand-order-id='sort-hand-1']").locator("[data-card-cost]").click();
    assert.equal(await page.locator("[data-card-sort-verification]").getAttribute("data-card-sort-selected"), "1");
    const restore = page.getByRole("button", { name: "恢复手牌原顺序", exact: true });
    assert.equal(await restore.innerText(), "sort");
    await restore.click();
    assert.deepEqual(await page.locator("[data-hand-order-id]").evaluateAll(cards => cards.map(card => card.dataset.handOrderId)), before);
  }
  const dockButtons = page.locator("[data-game-control-dock] button:visible");
  for (const button of await dockButtons.all()) await clickable(button);
  const dockBounds = await page.locator("[data-game-control-dock]").boundingBox();
  const endBounds = await end.boundingBox();
  assert.ok(dockBounds.x + dockBounds.width <= endBounds.x
    || endBounds.x + endBounds.width <= dockBounds.x
    || dockBounds.y + dockBounds.height <= endBounds.y
    || endBounds.y + endBounds.height <= dockBounds.y, "侧边工具栏与回合结束重叠");
  if (process.env.GRANDUMI_SCREENSHOT_DIR) {
    await page.screenshot({ path: path.join(process.env.GRANDUMI_SCREENSHOT_DIR, `hand-sort-${viewport.width}.png`) });
  }
  await end.click();
  const confirm = page.getByRole("button", { name: "确认结束", exact: true });
  const cancel = page.getByRole("button", { name: "取消", exact: true });
  await clickable(confirm);
  await clickable(cancel);
  await confirm.click();
  await page.waitForFunction(() => document.querySelector("[data-card-sort-verification]")?.getAttribute("data-card-sort-request") === "结束回合");
  await page.goto(`${address}&observer=1`, { waitUntil: "domcontentloaded" });
  await page.locator("[data-game-right-rail]").waitFor({ state: "visible" });
  assert.equal(await page.locator("[data-sort-hand]").count(), 0, "观战不得显示整理他人手牌的入口");
  if (!mobile) await verifyDesktopHandCosts(page, baseUrl, viewport);
  assert.deepEqual(errors, [], "整理与回合控制出现浏览器异常");
  console.log(`整理手牌与回合结束回归通过：${viewport.width}×${viewport.height}，旋转=${mobile}。`);
}

async function verifyDesktopResourceAlignment(page, opponentStageCount) {
  const [opponent, mine] = await page.locator("[data-desktop-resource-row]").evaluateAll(rows => rows.map(row => {
    const box = element => element.getBoundingClientRect();
    const leaderSlot = row.querySelector("[data-battle-card-id]");
    const stageGroup = row.querySelector("[data-stage-slot-group]");
    const leader = box(leaderSlot);
    const stages = [...stageGroup.children].map(box);
    const scale = leader.width / leaderSlot.offsetWidth;
    const gap = parseFloat(getComputedStyle(stageGroup.parentElement).columnGap);
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const stageOffset = ((stages[0].left - leader.right) / scale - gap) / rem;
    return { leader, stages, stageOffset, pileLabel: box(row.querySelector("[data-pile-label]")) };
  }));
  assert.equal(opponent.stages.length, opponentStageCount);
  assert.ok(Math.abs(opponent.leader.left - mine.leader.left) < 1, "双方 Leader 应纵向对齐");
  assert.ok(Math.abs(opponent.stages[0].left - mine.stages[0].left) < 1, "双方首个 Stage 应纵向对齐");
  if (opponentStageCount > 1) {
    assert.ok(opponent.stages[1].left > opponent.stages[0].right
      && opponent.stages[1].right < opponent.pileLabel.left, "额外 Stage 应向右展开并与牌库分开");
  } else {
    assert.ok(Math.abs(opponent.stageOffset - 3.875) < 0.08, `单 Stage 应向右移约 62 个设计像素，实际为 ${opponent.stageOffset}rem`);
  }
}

async function verifyDesktopHandCosts(page, baseUrl, viewport) {
  await page.goto(`${baseUrl}/layout-verification/card-sort?dense=1`, { waitUntil: "domcontentloaded" });
  const cards = page.locator("[data-hand-order-id]");
  await cards.nth(16).waitFor({ state: "visible" });
  await page.mouse.move(0, 0);
  assert.equal(await cards.count(), 17);
  const opponentHand = page.locator("[data-zone='hand'][data-zone-side='opponent']");
  assert.equal(await opponentHand.locator("[data-zone-index], [data-hand-order-id], button").count(), 0);
  assert.equal(await opponentHand.locator("[data-opponent-hand-count]").innerText(), "手牌 7");
  const backs = opponentHand.locator("[data-opponent-hand-cards]");
  assert.equal(await backs.locator("[data-card-back]").count(), 7);
  assert.ok(await backs.evaluate(element => {
    const strip = element.getBoundingClientRect();
    const opponentMat = document.querySelector("[data-desktop-player-mat][data-side='opponent']").getBoundingClientRect();
    return Math.abs(strip.top) < 1 && strip.bottom < opponentMat.top
      && getComputedStyle(element).overflowY === "hidden"
      && [...element.querySelectorAll("[data-card-back]")].every(back => {
        const card = back.getBoundingClientRect();
        return Math.abs(card.bottom - strip.bottom) < 1 && Math.abs(strip.height * 2 - card.height) < 1;
      });
  }), "对手卡背应贴齐屏幕上沿，露出一半且留在对手场地外");
  for (const side of ["my", "opponent"]) {
    for (const zone of ["deck", "trash"]) {
      const pile = page.locator(`[data-desktop-player-mat][data-side="${side}"] [data-zone="${zone}"]`);
      assert.ok(await pile.evaluate((element, name) => {
        const label = element.parentElement.querySelector(`[data-pile-label="${name}"]`);
        return !!label && label.getBoundingClientRect().right < element.getBoundingClientRect().left;
      }, zone), `${side} 的 ${zone} 标签应在卡堆左边`);
    }
  }
  const allCostsVisible = () => page.waitForFunction(() => {
    const row = document.querySelector("[data-zone='hand'][data-zone-side='my']");
    if (!row) return false;
    const cards = [...row.querySelectorAll("[data-hand-order-id]")];
    const bounds = row.getBoundingClientRect();
    const mat = row.closest("[data-desktop-player-mat]");
    const matBounds = mat.getBoundingClientRect();
    const leader = mat.querySelector("[data-desktop-resource-row] [data-battle-card-id]").getBoundingClientRect();
    const handGap = cards[0]?.getBoundingClientRect().top - leader.bottom;
    const myField = mat.querySelector("[data-desktop-field-row] > div > [data-zone='field']").getBoundingClientRect();
    const opponentField = document.querySelector("[data-desktop-player-mat][data-side='opponent'] [data-desktop-field-row] > div > [data-zone='field']").getBoundingClientRect();
    const scale = matBounds.width / mat.offsetWidth;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const bottomGap = (matBounds.bottom - bounds.bottom) / scale;
    return cards.length === 17
      && handGap >= 6 && handGap <= 34
      && Math.abs(myField.height - opponentField.height) < 1
      && myField.height >= leader.height - 1
      && Math.abs(bottomGap - rem) < 2
      && bounds.bottom <= Math.min(matBounds.bottom, window.innerHeight) && bounds.right <= matBounds.right
      && cards[0].getBoundingClientRect().left - bounds.left < 16
      && bounds.right - cards[16].getBoundingClientRect().right < 16
      && cards.every((card, index) => {
        const cardBounds = card.getBoundingClientRect();
        if (index > 0) {
          const previous = cards[index - 1].getBoundingClientRect();
          if (Math.abs(cardBounds.bottom - previous.bottom) > 1
            || cardBounds.left <= previous.left || cardBounds.left >= previous.right) return false;
        }
        const cost = card.querySelector("[data-card-cost]");
        if (!cost || !/^\d+$/.test(cost.textContent.trim())) return false;
        const rect = cost.getBoundingClientRect();
        return [rect.left + 1, rect.right - 1].every(x =>
          cost.contains(document.elementFromPoint(x, rect.y + rect.height / 2)));
      });
  }, null, { timeout: 10_000 });
  await allCostsVisible();
  await verifyDesktopResourceAlignment(page, 2);
  if (process.env.GRANDUMI_SCREENSHOT_DIR) {
    await page.screenshot({ path: path.join(process.env.GRANDUMI_SCREENSHOT_DIR, `hand-17-${viewport.width}.png`) });
  }
  const savedSettings = await page.evaluate(() => localStorage.getItem("grandumi_settings"));
  try {
    await page.setViewportSize({ width: 1920, height: 720 });
    await allCostsVisible();
    await verifyDesktopResourceAlignment(page, 2);
    await page.setViewportSize(viewport);
    for (const cardSize of ["md", "lg"]) {
      await page.evaluate((size) => {
        const settings = JSON.parse(localStorage.getItem("grandumi_settings") || "{}");
        localStorage.setItem("grandumi_settings", JSON.stringify({ ...settings, cardSize: size }));
      }, cardSize);
      await page.reload({ waitUntil: "domcontentloaded" });
      await allCostsVisible();
      await verifyDesktopResourceAlignment(page, 2);
    }
  } finally {
    await page.setViewportSize(viewport);
    await page.evaluate((saved) => {
      if (saved === null) localStorage.removeItem("grandumi_settings");
      else localStorage.setItem("grandumi_settings", saved);
    }, savedSettings);
  }
  console.log(`电脑端 ${viewport.width}×${viewport.height} 默认、中档和大档的 17 张手牌费用逐张可见。`);
}
