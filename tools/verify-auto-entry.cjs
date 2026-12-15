// 默认在浏览器内隔离模拟全部请求。--public 仅在获准验收正式入口时使用。
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { createRequire } = require("node:module");
const { resolve } = require("node:path");
const { chromium } = createRequire(resolve(__dirname, "../opcgpro-web/package.json"))("playwright-core");
const main = "https://grand-umi.com";
const backup = "https://backup.grand-umi.com";
const go = "https://go.grand-umi.com";
const images = "https://assets.grand-umi.com";
const version = "a".repeat(40);
const path = "/ui/" + version + "/home";
const read = name => readFileSync(resolve(__dirname, "../ops/server/grandumi-entry" + name), "utf8");
const html = read(".html");
const hash = createHash("sha256").update(html.split("<script>")[1].split("</script>")[0]).digest("base64");
const policy = read("-page.nginx").match(/Content-Security-Policy "([^"]+)"/)[1].replace("__SCRIPT_HASH__", hash);

async function simulate(browser, start, fault, target, width = 1280) {
  const page = await browser.newPage({ viewport: { width, height: width < 500 ? 780 : 800 } });
  const errors = [];
  const navigations = [];
  const probes = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.isNavigationRequest()) {
      navigations.push(req.url());
      if (url.pathname === "/" && navigations.length === 1) {
        return route.fulfill({ contentType: "text/html", body: html, headers: { "Content-Security-Policy": policy } });
      }
      return route.fulfill({ contentType: "text/html", body: "<title>目的站</title>" });
    }
    const image = url.pathname === "/sprites-thumb/CardBack.webp";
    probes.push([url.origin, url.pathname, req.method()]);
    if (req.headers().cookie || req.headers().authorization || req.headers().referer || url.search) errors.push("探测携带了私有信息");
    if (fault === "全超时" || (fault === "主站慢" && url.origin === main)) return;
    if (fault === "均失败" || (fault === "静态域断开" && url.origin === images)
      || (fault === "备用断开" && url.origin === backup)) return route.abort();
    const bad = url.origin === main;
    return route.fulfill({
      status: bad && fault === "主站错误" ? 503 : 200,
      headers: { "Access-Control-Allow-Origin": "*" },
      contentType: image ? "image/webp" : "application/json",
      body: image ? "" : JSON.stringify({ active: bad && fault === "版本异常" ? "https://example.invalid/" : version }),
    });
  });
  try {
    await page.context().addCookies([{ url: main, name: "probe_test", value: "1" }]);
    await page.goto(start, { waitUntil: "commit" });
    if (target === "手动") {
      await page.getByRole("link", { name: /备用站/ }).click();
      target = backup + "/home";
    }
    if (target) {
      await page.waitForURL(target, { waitUntil: "commit", timeout: 6500 });
      assert.equal(navigations.length, 2, "选线只能跳转一次");
      if (start.includes("#sign-in")) assert.equal(probes.length, 0);
    } else {
      await page.getByRole("button", { name: "重新检测" }).waitFor({ timeout: 6500 });
      assert.equal(navigations.length, 1);
      assert.equal(probes.length, 4);
      for (const control of await page.locator("a,button").all()) {
        const rect = await control.boundingBox();
        assert.ok(rect && rect.height >= 44 && rect.x >= 0 && rect.x + rect.width <= width && rect.y + rect.height <= 780);
      }
      if (process.env.GRANDUMI_ENTRY_PREVIEW && width === 360) {
        await page.screenshot({ path: process.env.GRANDUMI_ENTRY_PREVIEW });
      }
    }
    assert.deepEqual(errors, []);
    console.log("通过", fault, start, "→", target ?? "手动入口及重试");
  } finally {
    await page.close();
  }
}

async function checkPublic(browser, start, blocked, expected) {
  const page = await browser.newPage({ locale: "zh-CN" });
  try {
    const sockets = [];
    page.on("websocket", ws => sockets.push(ws.url()));
    if (blocked.length) await page.route("**/*", route =>
      blocked.includes(new URL(route.request().url()).origin) ? route.abort() : route.continue());
    const landing = await page.goto(start + "/", { waitUntil: "commit", timeout: 30000 });
    assert.equal(landing.status(), 200);
    await page.waitForURL(url => [main, backup].includes(url.origin) && /^\/ui\/[0-9a-f]{40}\/home$/.test(url.pathname),
      { waitUntil: "commit", timeout: 15000 });
    const origin = new URL(page.url()).origin;
    if (expected) assert.equal(origin, expected);
    await page.locator("[data-guest-home]").waitFor({ timeout: 45000 });
    await page.getByRole("link", { name: "登录", exact: true }).click();
    await page.locator('form:has(#login-password) button[type="submit"]:enabled').waitFor();
    assert.equal(sockets[0], "wss://direct.grand-umi.com/ws");
    console.log("公网选线和匿名握手通过", start, "屏蔽", blocked.join("、") || "无", "→", origin);
  } finally {
    await page.close();
  }
}

async function run() {
  const browser = await chromium.launch({ executablePath: process.env.GRANDUMI_BROWSER_EXECUTABLE,
    headless: true, args: ["--no-proxy-server"] });
  try {
    if (process.argv.includes("--public")) {
      await checkPublic(browser, main, []);
      await checkPublic(browser, go, [backup], main);
      await checkPublic(browser, go, [main, images], backup);
      await checkPublic(browser, main, [images], backup);
      return;
    }
    await simulate(browser, main + "/", "正常", main + path);
    await simulate(browser, go + "/", "备用断开", main + path);
    await simulate(browser, main + "/", "静态域断开", backup + path);
    await simulate(browser, go + "/", "主站错误", backup + path);
    await simulate(browser, go + "/", "主站慢", backup + path);
    await simulate(browser, go + "/?next=https://example.invalid/#private", "版本异常", backup + path);
    await simulate(browser, main + "/#sign-in", "保留回调", main + "/home#sign-in");
    await simulate(browser, go + "/", "全超时", "手动");
    await simulate(browser, go + "/", "均失败", null, 360);
    await simulate(browser, main + "/", "全超时", null, 390);
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error("自动选线验证失败", error); process.exitCode = 1; });
