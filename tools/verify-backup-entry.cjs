// 仅访问公开页面并完成匿名协议握手，不使用或提交玩家账号。
const assert = require("node:assert/strict");
const { createRequire } = require("node:module");
const { resolve } = require("node:path");
const { chromium } = createRequire(resolve(__dirname, "../opcgpro-web/package.json"))("playwright-core");

async function verify() {
  const primary = process.argv.includes("--primary");
  const host = primary ? "grand-umi.com" : "backup.grand-umi.com";
  const origin = "https://" + host;
  const direct = "wss://direct.grand-umi.com/ws";
  const browser = await chromium.launch({
    executablePath: process.env.GRANDUMI_BROWSER_EXECUTABLE,
    headless: true,
    args: ["--no-proxy-server", ...(primary ? [] : [
      "--host-resolver-rules=MAP grand-umi.com ~NOTFOUND, MAP assets.grand-umi.com ~NOTFOUND",
    ])],
  });
  try {
    const page = await browser.newPage({ locale: "zh-CN", viewport: { width: 1440, height: 900 } });
    const failed = new Set();
    const sockets = [];
    const rtts = [];
    let handshake = false;
    page.on("websocket", socket => {
      sockets.push(socket.url());
      const sent = new Map();
      socket.on("framesent", ({ payload }) => {
        const msg = JSON.parse(payload);
        if (msg.proto === "MsgPing") sent.set(msg.id, Date.now());
      });
      socket.on("framereceived", ({ payload }) => {
        const msg = JSON.parse(payload);
        if (msg.proto === "MsgSecret" && msg.result !== false) handshake = true;
        if (msg.proto === "MsgPing" && sent.has(msg.id)) rtts.push(Date.now() - sent.get(msg.id));
      });
    });
    page.on("request", request => {
      const url = new URL(request.url());
      if (!primary && ["grand-umi.com", "assets.grand-umi.com"].includes(url.hostname)) failed.add(url.pathname);
      if (url.pathname.includes("/_next/static/") && url.origin !== origin) failed.add(url.pathname);
    });
    page.on("response", response => {
      const url = new URL(response.url());
      if (url.origin === origin && response.status() >= 400) failed.add(url.pathname);
    });
    const manifest = page.waitForResponse(r => new URL(r.url()).pathname === "/network-endpoints.json");
    // 主站根地址会自动选线。对照检查固定进入主站，避免测到备用线路。
    const response = await page.goto(origin + (primary ? "/home" : "/"), { waitUntil: "domcontentloaded" });
    assert.equal(response.status(), 200);
    assert.equal(new URL(page.url()).origin, origin);
    assert.match(new URL(page.url()).pathname, /^\/ui\/[a-f0-9]{40}\/home$/);
    const config = await (await manifest).json();
    assert.ok(config.hosts.includes(host), "线路清单未覆盖访问域名");
    assert.equal(config.endpoints[0].url, direct);
    await page.locator("[data-guest-home]").waitFor();
    const imageHost = primary ? "assets.grand-umi.com" : host;
    await page.waitForFunction(expected => Array.from(document.images).some(img => {
      if (!img.complete || !img.naturalWidth || !img.currentSrc) return false;
      const url = new URL(img.currentSrc);
      return url.hostname === expected && /^\/cards(?:-thumb|-webp)?\//.test(url.pathname);
    }), imageHost);
    await page.getByRole("link", { name: "登录", exact: true }).click();
    await page.locator('form:has(#login-password) button[type="submit"]:enabled').waitFor();
    for (let i = 0; i < 100 && !rtts.length; i++) await page.waitForTimeout(100);
    assert.ok(handshake && rtts.length, "未收到游戏握手和心跳回应");
    assert.deepEqual(sockets, [direct]);
    const asset = await page.request.get(origin + "/sprites-thumb/CardBack.webp", { maxRedirects: 0 });
    assert.equal(asset.status(), 200);
    assert.match(asset.headers()["content-type"], /^image\/webp/);
    if (!primary) {
      // 空对象会在凭据格式检查处终止，不撤销会话。不允许其他来源代为提交。
      for (const [source, expected] of [[origin, 400], ["https://grand-umi.com", 403], [null, 403]]) {
        const result = await page.request.post(origin + "/backend/auth/logout", {
          headers: source ? { Origin: source } : {}, data: {}, maxRedirects: 0,
        });
        assert.equal(result.status(), expected, "备用站退出登录请求来源校验异常");
      }
    }
    assert.deepEqual([...failed], [], "存在失败的路径或依赖被屏蔽的域名");
    console.log("通过网页、登录框、卡图、卡背和游戏握手检查", page.url(), imageHost, sockets[0], "首个心跳往返毫秒", rtts[0]);
  } finally {
    await browser.close();
  }
}

verify().catch(error => { console.error("网页入口验证失败", error); process.exitCode = 1; });
