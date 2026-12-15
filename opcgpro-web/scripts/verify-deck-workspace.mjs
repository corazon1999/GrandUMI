import assert from "node:assert/strict";
import { chromium } from "playwright-core";

// 在本地运行中的组卡页上使用独立访客会话，不接触玩家账号或现有草稿。
const base = new URL(process.argv[2] || "http://127.0.0.1:3000");
assert.ok(["127.0.0.1", "localhost"].includes(base.hostname), "仅支持本地验证");
const browser = await chromium.launch({
  executablePath: process.env.GRANDUMI_BROWSER_EXECUTABLE || process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
});
try {
  const page = await browser.newPage({ viewport: { width: 1672, height: 941 }, serviceWorkers: "block" });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("dialog", dialog => dialog.accept());
  // 本地仓库只带部分旧卡缩略图。使用同源测试图片检验图片加载、飞入和导出流程。
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== base.origin) return route.abort();
    if (/^\/cards(-thumb|-webp)?\//.test(url.pathname)) {
      return route.continue({ url: new URL("/sprites-thumb/CardBack.webp", base).href });
    }
    if (url.pathname === "/backend/version") return route.fulfill({ status: 404 });
    return route.continue();
  });
  const by = selector => page.locator(selector);
  const button = name => page.getByRole("button", { name, exact: true });
  const ready = by("[data-deck-toolbar-actions]");
  const tile = id => by(`[data-deck-card-number="${id}"]`);
  const dialog = by('[role="dialog"]');
  const close = async () => {
    await button("关闭弹窗").click();
    await dialog.waitFor({ state: "hidden" });
  };
  const total = async n => ready.getByText(n + "/50", { exact: true }).waitFor();
  const entries = [[50,4],[54,4],[44,4],[52,4],[49,3],[43,4],[45,4],[48,4],[46,4],[51,4],[57,3],[58,2],[60,2]];
  const url = new URL("/home?view=builder&title=巴奇控制流", base);
  url.searchParams.set("build", ["OP09-042.1.0", ...entries.map(([i,n]) => `OP09-0${i}.${n}.0`)].join(","));
  await page.goto(url.href, { waitUntil: "domcontentloaded" });
  await ready.waitFor({ timeout: 30000 });
  const header = by("[data-site-header]");
  assert.deepEqual(await header.evaluate(el => {
    const style = getComputedStyle(el);
    return [style.backgroundImage, style.backgroundColor];
  }), ["none", "rgb(255, 255, 255)"], "默认日间配色应显示白色组卡顶栏");
  await total(46);
  assert.match(await ready.innerText(), /还差 4 张/);
  assert.equal(await by("[data-deck-card-grid] h3").count(), 4);
  assert.equal(await tile("OP09-049").locator("i").count(), 2);
  assert.equal(await tile("OP09-050").locator("i").count(), 3);
  const pool = by("[data-pool-scroll]");
  const deck = by("[data-deck-scroll]");
  const separator = page.getByRole("separator", { name: "调整卡牌池宽度" });
  for (const [width,height] of [[1050,730],[1366,768],[1672,941]]) {
    await page.setViewportSize({width,height});
    await by("[data-deck-statistics]").waitFor();
    assert.ok((await button("保存卡组").boundingBox()).height >= 36, "桌面保存按钮高度至少为 36 像素");
    const left = await pool.boundingBox();
    const right = await deck.boundingBox();
    assert.ok(left.x + left.width < right.x && right.x + right.width <= width, "左右栏不重叠");
    assert.ok(left.height > 130 && right.height > 130, "双栏卡表应可见");
    assert.ok(await by("[data-deck-editor-page]").evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  }
  await button("筛选4费，3张").click();
  await button("筛选类型·角色，39张").click();
  await by('[data-facet="费用"]').getByText("费用 · 4").waitFor();
  assert.match(await by('[data-facet="类型"]').innerText(), /角色/);
  assert.equal(await button("筛选4费，3张").getAttribute("aria-pressed"), "true");
  await button("清除筛选").click();
  for (const [title, key, value] of [
    ["10+费", "费用", "10+"], ["0费", "费用", "0"], ["颜色·蓝", "颜色", "蓝"],
    ["反击·无反击", "反击", "无反击"], ["特征·十字公会", "特征", "十字公会"], ["类型·舞台", "类型", "场地"],
  ]) {
    await by(`[aria-label^="筛选${title}，"]`).click();
    await by(`[data-facet="${key}"]`).getByText(key + " · " + value, { exact: true }).waitFor();
    await button("清除筛选").click();
  }
  await page.getByLabel("卡组排序").selectOption("费用");
  await deck.getByText("10+费 · 4").waitFor();
  await page.getByLabel("卡组排序").selectOption("类型");
  await by("[data-deck-leader-slot]").hover();
  await by("[data-deck-leader-slot]").getByText("更换领袖").click();
  await dialog.locator('input[type="search"]').fill("OP01-001");
  await dialog.getByText("OP01-001", { exact: true }).click();
  await button("确认更换").click();
  await dialog.waitFor({ state: "hidden" });
  await total(0);
  await button("撤销").click();
  await total(46);
  const card = tile("OP09-049");
  async function setCount(n) {
    await card.locator("[data-deck-card-art]").hover();
    await card.getByRole("button", {name: new RegExp("设为 " + n + " 张")}).click();
  }
  await setCount(1);
  await total(44);
  await page.keyboard.press("Control+z");
  await total(46);
  await page.keyboard.press("Control+y");
  await total(44);
  await button("撤销").click();
  await total(46);
  await setCount(4);
  await total(47);
  assert.ok(await button("重做").isDisabled());
  await button("版本对比").click();
  await dialog.getByText("主卡变动 · 1 种").waitFor();
  assert.match(await dialog.innerText(), /乔兹/);
  await button("标记当前版本").click();
  await dialog.getByText("主卡变动 · 0 种").waitFor();
  await close();
  await button("高级搜索").click();
  await dialog.waitFor();
  await close();
  await button("试抽").click();
  await button("开始模拟").click();
  await dialog.getByText(/手牌 \(5\)/).waitFor();
  await close();
  await button("分享").click();
  assert.match(await page.getByLabel("卡组分享链接").inputValue(), /OP09-049\.4\./);
  await close();
  await button("预览").click();
  await by("[data-testid=deck-image-download]").waitFor();
  await page.keyboard.press("Escape");
  await by("[data-testid=deck-image-download]").waitFor({state:"hidden"});
  const search = page.getByLabel("搜索构筑牌池");
  await search.fill("OP09-055");
  const add = by('[data-pool-card-art][aria-label*="OP09-055"]');
  for (let i = 0; i < 3; i++) await add.click();
  await total(50);
  await button("保存卡组").click();
  await button("已保存").waitFor();
  await by("summary").filter({hasText:"更多"}).click();
  await button("卡面异画").click();
  await dialog.waitFor();
  await close();
  await button("导入/导出").click();
  await button("导出卡组码").click();
  const code = await dialog.locator("textarea").inputValue();
  assert.match(code, /OP09-055/);
  await close();
  await setCount(2);
  await total(48);
  await button("版本对比").click();
  await dialog.locator("select").selectOption({label:"已保存 · 巴奇控制流"});
  await dialog.getByText("主卡变动 · 1 种").waitFor();
  await close();
  await search.fill("");
  await page.setViewportSize({width:1366,height:768});
  const box = await separator.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 60);
  await page.mouse.down();
  await page.mouse.move(box.x + 100, box.y + 60);
  await page.mouse.up();
  const ratio = Number(await separator.getAttribute("aria-valuenow"));
  assert.ok(ratio > 37);
  await page.waitForFunction(() => document.querySelector("[data-pool-scroll]").scrollHeight > 1000);
  await pool.evaluate(el => { el.scrollTop = 120; });
  await deck.evaluate(el => { el.scrollTop = 100; });
  assert.equal(await pool.evaluate(el => el.scrollTop), 120);
  assert.equal(await deck.evaluate(el => el.scrollTop), 100);
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("grandumi_builder_v1_guest"))?.deckTop === 100);
  await page.reload({ waitUntil: "domcontentloaded" });
  await total(48);
  assert.equal(Number(await separator.getAttribute("aria-valuenow")), ratio);
  await page.waitForFunction(() => document.querySelector("[data-deck-scroll]").scrollTop === 100);
  await page.waitForFunction(() => document.querySelector("[data-pool-scroll]").scrollTop === 120);
  await separator.dblclick();
  assert.equal(await separator.getAttribute("aria-valuenow"), "37");
  await button("导入/导出").click();
  await button("导入卡组").click();
  await page.getByRole("textbox", { name: "粘贴卡组码" }).fill(code);
  await button("导入").click();
  await total(50);
  await dialog.waitFor({state:"hidden"});
  await button("撤销").click();
  await total(48);
  assert.deepEqual(errors, []);
  console.log("组卡页桌面浏览器回归通过");
} finally {
  await browser.close();
}
