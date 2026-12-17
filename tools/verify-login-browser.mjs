import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {installMetaStatsFixture} from "./meta-stats-browser-fixture.mjs";

const requireFromFrontend = createRequire(new URL("../opcgpro-web/package.json", import.meta.url));
const ts = requireFromFrontend("typescript");

/** 检查真实构建产物，防止依赖中的类静态初始化块再次使 Safari 16.0 整包解析失败。 */
export function assertSafari16Syntax(source, filename = "前端脚本") {
  const tree = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  function visit(node) {
    assert.ok(!ts.isClassStaticBlockDeclaration(node), `${filename} 含 Safari 16.0 不支持的类静态初始化块。`);
    ts.forEachChild(node, visit);
  }
  visit(tree);
}

/** 从牌池深处加卡，验证切换视图、误触导航、刷新和放弃草稿。 */
async function verifyBuilderRecovery(page) {
  const pool = page.locator("[data-pool-scroll]");
  const nav = page.locator("[data-deck-mobile-nav]");
  const search = page.getByRole("searchbox", { name: "搜索构筑牌池" });
  const read = () => page.evaluate(() => JSON.parse(localStorage.getItem("grandumi_builder_v1_guest")));
  const at = y => page.waitForFunction(top => document.querySelector("[data-pool-scroll]")?.scrollTop === top, y);
  // 验证副本没有派生卡图。只固定本次选画所需的 WebP 响应，保留真实地址及 AVIF 失败回退流程。
  const leaderArt = /\/cards-webp\/op01\/OP01-001(?:P|SP)?\.webp(?:\?.*)?$/;
  await page.route(leaderArt, route => route.fulfill({
    path: fileURLToPath(new URL("../opcgpro-web/public/sprites-thumb/OP01/OP01-001.webp", import.meta.url)),
    contentType: "image/webp",
  }));
  await page.getByRole("button", { name: "超限", exact: true }).tap();
  await search.fill("OP01-001");
  const leader = pool.getByRole("button", { name: /选择领航 .*OP01-001/ });
  const art = leader.locator("img");
  await art.waitFor();
  const originalArt = await art.getAttribute("src");
  assert.match(originalArt, /\/op01\/OP01-001\.webp(?:\?.*)?$/);
  assert.equal(await pool.getByRole("button", { name: /版本卡面$/ }).count(), 0, "触屏牌池不应有透明的切画热区");
  // 用触摸长按进入异画选择，再点卡图边缘选择领袖。
  await leader.dispatchEvent("pointerdown", { pointerType: "touch", isPrimary: true });
  const details = page.getByRole("dialog").filter({ has: page.locator("[data-card-info-image]") });
  await details.getByRole("button", { name: "下一张异画" }).tap();
  await details.getByRole("button", { name: "在牌池使用此卡面" }).tap();
  await details.waitFor({ state: "hidden" });
  await page.waitForFunction(src => {
    const img = document.querySelector("[data-pool-card-art] img");
    return img?.naturalWidth > 0 && img.getAttribute("src") !== src;
  }, originalArt);
  assert.match(await art.getAttribute("src"), /\/op01\/OP01-001(?:P|SP)\.webp(?:\?.*)?$/);
  await page.unroute(leaderArt);
  await page.waitForTimeout(750);
  const rect = await leader.boundingBox();
  await page.touchscreen.tap(rect.x + 7, rect.y + rect.height / 2);
  await pool.getByRole("button", { name: /^加入卡组/ }).first().waitFor();
  const start = await nav.boundingBox();
  assert.ok(await pool.evaluate(el => {
    const outer = el.closest("[data-deck-editor-page]");
    return outer.scrollHeight === outer.clientHeight && el.scrollHeight > el.clientHeight;
  }), "手机牌池只允许列表滚动");
  await pool.evaluate(el => { el.scrollTop = 780; });
  await nav.getByRole("tab", { name: /^卡组/ }).waitFor();
  await page.getByRole("button", { name: "回到顶部" }).waitFor();
  const picked = await pool.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const card = [...el.querySelectorAll("[data-pool-card-art]")].find(c => {
      const r = c.getBoundingClientRect();
      return r.top >= rect.top && r.bottom < rect.bottom;
    });
    return card?.getAttribute("aria-label");
  });
  assert.ok(picked);
  await pool.getByRole("button", { name: picked, exact: true }).tap();
  await nav.getByText("1/50", { exact: true }).waitFor();
  const saved = await read();
  assert.equal(saved.poolTop, 780);
  assert.equal(saved.recent, saved.entries[0].number);
  assert.equal((await nav.boundingBox()).y, start.y);
  await nav.getByRole("tab", { name: /^卡组/ }).tap();
  await page.locator("[data-deck-card-grid-item][data-recent]").getByText("刚加入").waitFor();
  await page.getByRole("textbox", { name: "卡组名称" }).fill("竖屏续编");
  await nav.getByRole("tab", { name: /牌池/ }).tap();
  await at(780);
  await page.locator("[data-site-navigation=bottom]").getByText("卡牌图鉴").tap();
  await page.locator("[data-resume-deck]").tap();
  await at(780);
  await page.reload();
  await at(780);
  assert.equal((await read()).name, "竖屏续编");
  await page.getByRole("button", { name: "回到顶部" }).tap();
  await at(0);
  await search.fill("OP01");
  await page.getByRole("button", { name: "展开或收起筛选" }).tap();
  await page.getByRole("button", { name: "费用", exact: true }).tap();
  await page.getByRole("group", { name: "费用筛选" }).getByRole("checkbox", { name: "2", exact: true }).check();
  await page.keyboard.press("Escape");
  await page.locator("[data-site-navigation=bottom]").getByText("主页", { exact: true }).tap();
  await page.locator("[data-resume-deck]").waitFor();
  await page.goBack();
  await search.waitFor();
  assert.equal(await search.inputValue(), "OP01");
  assert.deepEqual((await read()).filters.费用, ["2"]);
  await nav.getByRole("tab", { name: /^卡组/ }).tap();
  await page.getByRole("button", { name: "导入/导出", exact: true }).tap();
  page.once("dialog", dialog => dialog.dismiss());
  await page.getByRole("button", { name: "新建卡组", exact: true }).tap();
  assert.equal((await read()).name, "竖屏续编");
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "丢弃草稿" }).tap();
  await pool.getByRole("button", { name: /^选择领航/ }).first().waitFor();
  assert.equal(await read(), null);
}

/** 密码选择器只使用模拟数据，不能触发真实密码管理器或自动提交。 */
async function verifyMobilePasswordPicker(page, panel, viewport) {
  const pick = panel.getByRole("button", { name: "使用已存密码" });
  const account = panel.locator("#login-account");
  const password = panel.locator("#login-password");
  const remember = panel.getByRole("checkbox", { name: "浏览器记住密码" });
  await pick.waitFor();
  await account.fill("manual-fixture");
  await password.fill("manual-password");
  if (!await page.evaluate(() => "PasswordCredential" in window)) {
    await pick.tap();
    assert.ok(await password.evaluate(el => document.activeElement === el));
    assert.equal(await remember.count(), 0);
    return false;
  }
  assert.ok(await remember.isChecked());
  assert.deepEqual(await page.evaluate(() => window.fixturePickerCalls), []);
  const logins = () => page.evaluate(() => window.guestFixtureRequests.filter(p => p === "MsgLogin").length);
  const before = await logins();
  for (const mode of ["none", "cancel"]) {
    await page.evaluate(value => { window.fixturePickerMode = value; }, mode);
    await pick.tap();
    await panel.getByRole("status").filter({ hasText: "轻点密码框" }).waitFor();
    assert.equal(await account.inputValue(), "manual-fixture");
    assert.equal(await password.inputValue(), "manual-password");
  }
  await page.evaluate(() => { window.fixturePickerMode = "delay"; });
  await pick.tap();
  await page.waitForFunction(() => !!window.finishFixturePicker);
  await account.fill("edited-fixture");
  await page.evaluate(() => window.finishFixturePicker());
  assert.equal(await account.inputValue(), "edited-fixture", "迟到的密码选择不能覆盖手动输入");
  assert.equal(await password.inputValue(), "manual-password");
  await panel.getByRole("button", { name: "显示密码" }).tap();
  await page.evaluate(() => {
    window.fixturePickerMode = "select";
    sessionStorage.setItem("grandumi_session_replaced_notice", "账号已在其他地方登录，请重新登录。");
  });
  await pick.tap();
  await page.waitForFunction(() => document.querySelector("#login-account")?.value === "unbound-fixture");
  assert.equal(await password.inputValue(), "safari16-fixture-password");
  assert.equal(await password.getAttribute("type"), "password");
  await panel.getByRole("alert").filter({ hasText: "账号已在其他地方登录" }).waitFor();
  assert.equal(await logins(), before);
  const calls = await page.evaluate(() => window.fixturePickerCalls);
  assert.deepEqual(calls, Array(4).fill([true, "required"]));
  if (viewport.width === 360) {
    await account.fill("another-fixture");
    assert.equal(await password.inputValue(), "", "切换账号应清除已选中的密码");
    // 模拟只能通过系统键盘进行自动填充的浏览器。
    await page.evaluate(() => { navigator.credentials.get = undefined; });
    await pick.tap();
    assert.ok(await password.evaluate(el => document.activeElement === el));
    await remember.uncheck();
    return false;
  }
  return true;
}

/** 通过隔离连接验证访客首页、登录和注册，不使用真实账号。 */
export async function verifyLoginBrowser(browser, baseUrl, viewport) {
  for (const javaScriptEnabled of [false, true]) {
    const context = await browser.newContext({
      viewport, javaScriptEnabled, isMobile: viewport.width < 1024, hasTouch: viewport.width < 1024,
      serviceWorkers: "block",
    });
    try {
      const metaCalls=await installMetaStatsFixture(context, true);
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      const emailToken = "A".repeat(43);
      let emailSent = false;
      let googleExchanges = 0;
      let revokedSession = null;
      // 登录夹具只依赖站内资源，禁用脚本时也不会等待第三方卡图 CDN。
      const fixtureOrigin = new URL(baseUrl).origin;
      await context.route(url => url.origin !== fixtureOrigin, async route => {
        try {
          await route.abort();
        } catch (error) {
          // 页面切换可能已经取消同一个图片请求。
          if (!error.message.includes("Route is already handled!")) throw error;
        }
      });
      await context.route("**/backend/auth/**", async (route) => {
        const endpoint = new URL(route.request().url()).pathname;
        if (endpoint.endsWith("/status")) {
          await route.fulfill({ json: { email: true, google: true } });
        } else if (endpoint.endsWith("/recovery/start")) {
          assert.deepEqual(route.request().postDataJSON(), { contact: "123456789" });
          await route.fulfill({ status: 204 });
        } else if (endpoint.endsWith("/recovery/complete")) {
          assert.deepEqual(route.request().postDataJSON(), { token: "R".repeat(43), password: "fixture-new-password" });
          await route.fulfill({ status: 204 });
        } else if (endpoint.endsWith("/email/start")) {
          assert.equal(route.request().postDataJSON().email, "browser-fixture@example.test");
          emailSent = true;
          await route.fulfill({ status: 204 });
        } else if (endpoint.endsWith("/email/complete")) {
          assert.deepEqual(route.request().postDataJSON(), { token: emailToken, account: "email-fixture", password: "fixture-password" });
          await route.fulfill({ json: { account: "email-fixture", authToken: "fixture-email-token" } });
        } else if (endpoint.endsWith("/google/start")) {
          await route.fulfill({ status: 302, headers: { Location: "/home#google=complete" } });
        } else if (endpoint.endsWith("/google/complete")) {
          googleExchanges++;
          await route.fulfill({ json: { account: "google-fixture", authToken: "fixture-google-token" } });
        } else if (endpoint.endsWith("/logout")) {
          revokedSession = route.request().postDataJSON();
          await route.fulfill({ status: 204 });
        } else {
          await route.abort();
        }
      });
      await context.addInitScript(() => {
        if (sessionStorage.getItem("fixture-keyboard-only")) {
          sessionStorage.removeItem("fixture-keyboard-only");
          delete window.PasswordCredential;
        }
        if ("PasswordCredential" in window) {
          window.fixturePickerCalls = [];
          navigator.credentials.get = async options => {
            window.fixturePickerCalls.push([options.password, options.mediation]);
            if (window.fixturePickerMode === "cancel") throw new DOMException("取消选择", "NotAllowedError");
            const saved = { type: "password", id: "unbound-fixture", password: "safari16-fixture-password" };
            if (window.fixturePickerMode === "delay") {
              return new Promise(resolve => { window.finishFixturePicker = () => resolve(saved); });
            }
            return window.fixturePickerMode === "select" ? saved : null;
          };
          window.fixtureSavedAccounts = [];
          navigator.credentials.store = async credential => {
            window.fixtureSavedAccounts.push(credential.id);
            throw new DOMException("玩家选择不保存密码", "NotAllowedError");
          };
        }
        localStorage.setItem("grandumi_password:safari16-fixture", "旧版测试密码");
        const rememberedAccount = "remembered-guest-fixture";
        if (!localStorage.getItem("grandumi_account")) localStorage.setItem("grandumi_account", rememberedAccount);
        localStorage.setItem(`grandumi_decks_${rememberedAccount}`, JSON.stringify({ "账号卡组": { name: "账号卡组" } }));
        localStorage.setItem(`grandumi_selected_deck_${rememberedAccount}`, "账号卡组");
        window.guestFixtureRequests = [];
        const handshake = new Promise((resolve) => {
          window.releaseGuestHandshake = () => {
            sessionStorage.setItem("guest-fixture-handshake", "ready");
            resolve();
          };
          if (sessionStorage.getItem("guest-fixture-handshake")) resolve();
        });
        const leader = { leaderNumber: "OP01-001", rank: 1, games: 30, wins: 18, losses: 12, winRate: 0.6, usageRate: 0.2 };
        // 使用各代 WebKit 都支持的接口注入连接替身，杜绝向外部环境发送测试登录。
        class LoginSocket {
          constructor() {
            this.readyState = 0;
            setTimeout(() => {
              this.readyState = 1;
              if (this.onopen) this.onopen({});
            }, 0);
          }
          send(data) {
            const message = JSON.parse(data);
            window.guestFixtureRequests.push(message.proto);
            let reply;
            if (message.proto === "MsgSecret") {
              void handshake.then(() => this.onmessage?.({ data: JSON.stringify({ proto: "MsgSecret", result: true }) }));
              return;
            }
            if (message.proto === "MsgPing") reply = message;
            if (message.proto === "MsgSaveDeck") {
              reply = { proto: "MsgPlayerData", result: true, account: "safari16-fixture",
                displayName: "兼容性验证玩家", decks: [message.deck] };
            }
            if (message.proto === "MsgAckSeasonTitleNotice") {
              if (message.id === "title-grant") {
                reply = { proto: "MsgSeasonTitleNotices", notices: [
                  { id: "title-replace", title: "云赛事冠军 V", previousTitle: "云赛事冠军 I" },
                ] };
              } else if (message.id === "title-replace") {
                reply = { proto: "MsgSeasonTitleNotices", notices: [] };
              }
            }
            if (message.proto === "MsgLeaderLeaderboard") {
              reply = { ...message, result: true, totalMatches: message.period === "30d" ? 90 : 30, minimumGames: 20, items: [leader] };
            }
            if (message.proto === "MsgLeaderMatchups") {
              reply = { ...message, result: true, items: [{ ...leader, isMirror: true }] };
            }
            if (message.proto === "MsgLeaderMatchupMatrix") {
              reply = { ...message, result: true, rows: [{ leaderNumber: leader.leaderNumber, items: [leader] }] };
            }
            if (message.proto === "MsgLogin") {
              const account = message.account;
              if ("qq" in message) throw new Error("新版登录不得提交 QQ 号。");
              if (message.intent === "signIn" && message.password === "safari16-fixture-password"
                || account === "safari16-fixture" && message.resume && message.authToken === "fixture-session" && !("password" in message)
                || account === "email-fixture" && message.authToken === "fixture-email-token"
                || account === "google-fixture" && message.authToken === "fixture-google-token") {
                reply = { proto: "MsgLogin", result: true, account, name: "兼容性验证玩家", authToken: message.authToken, decks: [] };
                if (account === "safari16-fixture") {
                  reply.authToken = "fixture-session";
                  const saved = JSON.parse(localStorage.getItem("grandumi_guest_decks"))["访客测试卡组"];
                  reply.decks.push({ ...saved, name: "账号构筑 & 1" });
                }
              } else {
                reply = { proto: "MsgLogin", result: false, account, needsPassword: true, errorCode: "invalidCredentials", logStr: "旧服务端登录错误" };
              }
            }
            if (reply) setTimeout(() => {
              if (this.onmessage) this.onmessage({ data: JSON.stringify(reply) });
              if (reply.proto === "MsgLogin" && reply.result && reply.account === "google-fixture") {
                this.onmessage?.({ data: JSON.stringify({ proto: "MsgSeasonTitleNotices", notices: [
                  { id: "title-grant", title: "云赛事冠军 I", previousTitle: null },
                  { id: "title-replace", title: "云赛事冠军 V", previousTitle: "云赛事冠军 I" },
                ] }) });
              }
            }, 0);
          }
          close() { this.readyState = 3; }
        }
        LoginSocket.OPEN = 1;
        LoginSocket.CLOSED = 3;
        window.WebSocket = LoginSocket;
      });
      // 禁用脚本时，首屏标题可能早于样式表可见。等样式加载后再核对唯一可见的导航。
      await page.goto(baseUrl, { waitUntil: "load" });
      const guest = page.locator("[data-guest-home]");
      const panel = page.locator("[data-login-panel]");
      async function openFreshSignIn() {
        // 后面的用例从访客状态开始，清除上一段留下的同标签页会话。
        await page.evaluate(() => {
          sessionStorage.removeItem("grandumi_auth_account");
          sessionStorage.removeItem("grandumi_auth_token");
        });
        await page.goto(new URL("/home?view=lobby", baseUrl).href);
        await panel.waitFor();
      }
      await guest.getByRole("heading", { name: "卡查，构筑，对战" }).waitFor({ state: "visible" });
      assert.equal(await panel.count(), 0, "访客首屏不应打开登录面板。");
      const bottomNav = viewport.width < 768;
      const authMinimumHeight = bottomNav ? 44 : 36;
      const mobilePortrait = javaScriptEnabled && bottomNav;
      const settingsTrigger = page.locator("[data-layout-settings-trigger]");
      async function assertPortraitFillsViewport() {
        await page.waitForFunction(() => {
          const frame = document.querySelector('[data-layout-preview="mobile-portrait"][data-layout-rotated="false"]');
          if (!frame) return false;
          const rect = frame.getBoundingClientRect();
          return Math.abs(rect.left) < 1 && Math.abs(rect.top) < 1
            && Math.abs(rect.width - innerWidth) < 1 && Math.abs(rect.height - innerHeight) < 1;
        }, null, { timeout: 5_000 });
      }
      if (mobilePortrait) {
        await settingsTrigger.click();
        const settings = page.getByRole("dialog", { name: "设置", exact: true });
        await settings.getByRole("button", { name: "通用", exact: true }).click();
        const portraitOption = settings.getByRole("button", { name: /手机竖屏/ });
        await portraitOption.click();
        assert.equal(await portraitOption.getAttribute("aria-pressed"), "true");
        await page.keyboard.press("Escape");
        await settings.waitFor({ state: "hidden" });
        await assertPortraitFillsViewport();
        // 模拟浏览器工具栏展开后可用高度变小。
        await page.setViewportSize({ ...viewport, height: viewport.height - 120 });
        await assertPortraitFillsViewport();
        await page.setViewportSize(viewport);
        await assertPortraitFillsViewport();
      }
      const signIn = guest.getByRole("link", { name: bottomNav ? "登录或注册" : "登录", exact: true });
      const signUp = guest.getByRole("button", { name: "注册", exact: true });
      const authTabs = page.getByRole("tablist", { name: "认证方式", exact: true });
      const accountSignIn = authTabs.getByRole("tab", { name: "账号登录", exact: true });
      const emailSignUp = authTabs.getByRole("tab", { name: "邮箱注册", exact: true });
      const guestNav = guest.getByRole("navigation", { name: "访客导航" });
      assert.equal(await guestNav.getAttribute("data-site-navigation"), bottomNav ? "bottom" : "header");
      assert.deepEqual(await guestNav.locator(":scope > :visible").allTextContents(),
        [...(bottomNav ? ["主页"] : []), "卡牌图鉴", "构建卡组", "数据统计", "对战"]);
      const hero = guest.locator('[data-home-section="hero"]');
      assert.equal(await hero.locator("figure, [data-roger-card]").count(), 0, "首页搜索区仍渲染了展示面板。");
      const heroBox = await hero.boundingBox();
      const searchBox = await hero.getByRole("searchbox").boundingBox();
      assert.ok(heroBox && searchBox && searchBox.y < viewport.height / 2 && searchBox.width > 150, "查卡入口应在首屏上半部可用。");
      const homeTab = guest.getByRole("button", { name: "返回首页", exact: true });
      const returnHome = bottomNav ? guestNav.getByRole("button", { name: "主页", exact: true }) : homeTab;
      const deckLink = guestNav.getByRole("button", { name: "构建卡组" });
      const statsButton = guestNav.getByRole("button", { name: "数据统计" });
      async function assertVisibleTouchTarget(control, minimumHeight = 44) {
        await control.click({ trial: true });
        const box = await control.boundingBox();
        assert.ok(box && box.width >= 44 && box.height >= minimumHeight && box.x >= -1 && box.y >= -1
          && box.x + box.width <= viewport.width + 1 && box.y + box.height <= viewport.height + 1,
        `首页或登录控件超出视口或不足 44×${minimumHeight}：${JSON.stringify(box)}`);
      }
      if (bottomNav) {
        assert.equal(await signUp.isVisible(), false);
        const profile = await signIn.boundingBox();
        const gear = await settingsTrigger.boundingBox();
        assert.ok(profile && gear && profile.x >= viewport.width / 2 && profile.x + profile.width <= gear.x + 1,
          "个人入口应位于右上角设置按钮旁");
        const bar = await guestNav.boundingBox();
        assert.ok(bar && Math.abs(bar.y + bar.height - viewport.height) < 2, "主导航应固定在底部");
      }
      for (const control of [...(bottomNav ? [signIn] : [signIn, signUp]), homeTab]) {
        await assertVisibleTouchTarget(control);
      }
      const navMinimumHeight = viewport.width >= 1200 ? 30 : 44;
      for (const control of [
        ...(bottomNav ? [returnHome] : []),
        guestNav.getByRole("button", { name: "卡牌图鉴" }),
        deckLink,
        statsButton,
        guestNav.getByRole("button", { name: "对战", exact: true }),
      ]) {
        await assertVisibleTouchTarget(control, navMinimumHeight);
      }
      assert.equal(await homeTab.getAttribute("aria-current"), "page");
      if (viewport.width < 820) {
        assert.equal(await guestNav.getByRole("button", { name: "更新日志" }).count(), 0, "窄屏导航应保持一排。");
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "首页横向溢出。");
      if (!javaScriptEnabled) {
        const startBattle = hero.getByRole("link", { name: /登录开始对战/ });
        for (const entry of [startBattle, signIn]) {
          await entry.click();
          await page.waitForURL(url => url.searchParams.get("view") === "lobby");
          await guest.getByRole("status").filter({ hasText: "正在加载登录界面" }).waitFor({ state: "visible" });
          await page.goBack();
        }
      }
      if (javaScriptEnabled) {
        await guestNav.getByRole("button", { name: "卡牌图鉴", exact: true }).click();
        await guest.locator("main").getByText("卡牌图鉴", { exact: true }).waitFor({ state: "visible" });
        assert.equal(await panel.count(), 0);
        await statsButton.click();
        const stats = guest.getByTestId("stats-page-scroll");
        await stats.getByRole("heading", { name: "数据统计 · 环境概览" }).waitFor();
        await page.evaluate(() => window.releaseGuestHandshake());
        await stats.locator("summary").getByText(/^完整数据表/).click();
        const leaderRow = stats.locator("tbody").getByRole("button").filter({ hasText: "OP01-001" });
        await leaderRow.first().waitFor();
        const period = stats.getByRole("combobox", { name: "统计周期" });
        assert.equal((await period.innerText()).trim(), "近 30 天", "数据统计默认展示近 30 天");
        await stats.locator("header").getByText(/900 场有效对局/).waitFor();
        if(process.env.GRANDUMI_TEST_TEMP_ROOT)await page.screenshot({path:path.join(process.env.GRANDUMI_TEST_TEMP_ROOT,"stats-ranking-"+viewport.width+".png")});
        const rankingRows = stats.locator("tbody tr");
        assert.equal(await rankingRows.count(), 30);
        const minimum = stats.getByRole("combobox", { name: "最低出场数" });
        async function chooseStatsOption(trigger, label) {
          await trigger.click();
          await page.getByRole("option", { name: label, exact: true }).click();
        }
        await chooseStatsOption(minimum, "≥500 场");
        await stats.getByText("榜单前 30 · 当前 17 位 Leader").waitFor();
        await chooseStatsOption(minimum, "不限场数");
        await stats.getByText("榜单前 30 · 当前 30 位 Leader").waitFor();
        await leaderRow.first().click();
        const gallery = stats.getByRole("region", { name: "对阵分析" });
        const cards = stats.getByRole("region", { name: "常用单卡" });
        await gallery.getByRole("button", { name: "显示全部 33 位对手" }).click();
        assert.equal(await gallery.locator("button:has(img)").count(), 33);
        await gallery.getByRole("button", { name: "收起对手" }).click();
        assert.equal(await gallery.locator("button:has(img)").count(), 21);
        await gallery.getByLabel("搜索对手").fill("OP01-001");
        assert.equal(await gallery.locator("button:has(img)").count(), 1);
        await gallery.getByLabel("搜索对手").fill("");
        await cards.getByRole("button", { name: "显示全部 23 张单卡" }).click();
        assert.equal(await cards.getByRole("article").count(), 23);
        assert.match(await cards.getByRole("img").first().getAttribute("aria-label"), /4 张 · 2 份 · 66.7%/);
        await stats.getByRole("button",{name:"对阵",exact:true}).click();
        await stats.getByRole("button").filter({hasText:"OP01-001"}).first().click();
        await stats.getByRole("region",{name:"对阵详情"}).getByText("镜像场数").waitFor();
        await chooseStatsOption(period, "近 7 天");
        await stats.locator("header").getByText(/600 场有效对局/).waitFor();
        assert.equal(new URL(page.url()).searchParams.get("period"), "7d");
        assert.ok(!metaCalls.includes("matrix"),"仅查看榜单和详情时不得请求矩阵");
        const matrixButton = stats.getByRole("navigation", { name: "数据统计子导航" })
          .getByRole("button", { name: "对阵一图流", exact: true });
        await assertVisibleTouchTarget(matrixButton, viewport.width < 768 ? 44 : 36);
        await matrixButton.click();
        await stats.getByTestId("leader-matchup-matrix-scroll").getByRole("table").waitFor();
        assert.equal(await stats.getByRole("button", { name: "排行榜", exact: true }).count(), 0);
        assert.equal(await panel.count(), 0);

        // 检查页面实际引用的构建脚本是否兼容 Safari 16.0。
        for (const src of await page.locator("script[src]").evaluateAll(nodes => nodes.map(node => node.src))) {
          const response = await page.request.get(src);
          assert.ok(response.ok(), `登录脚本下载失败：${src}`);
          assertSafari16Syntax(await response.text(), src);
        }
        const header = guest.locator("[data-site-header]");
        await header.evaluate(node => { node.dataset.navigationFixture = "same-shell"; });
        await deckLink.click();
        await page.waitForURL(url => url.pathname === "/home" && url.searchParams.get("view") === "builder");
        assert.equal(await header.getAttribute("data-navigation-fixture"), "same-shell", "构筑必须复用站内导航和根会话");
        assert.equal(await page.getByRole("navigation", { name: "构建卡组", exact: true }).count(), 0);
        const mobileDeckEditor = viewport.width < 1024;
        const editor = page.locator("[data-deck-workspace]");
        await page.locator("[data-deck-workspace]").waitFor({ state: "visible" });
        assert.equal(await page.locator("[data-deck-mobile-nav]").isVisible(), mobileDeckEditor);
        const pool = page.locator("[data-pool-scroll]");
        const filters = page.locator("[data-deck-search-panel]");
        await pool.getByRole("button", { name: /^选择领航/ }).first().waitFor();
        if (viewport.width < 768) await verifyBuilderRecovery(page);
        await pool.evaluate(el => { el.scrollTop = el.scrollHeight; });
        await page.waitForFunction(() => {
          const scroll = document.querySelector("[data-pool-scroll]");
          const filter = document.querySelector("[data-deck-search-panel]").getBoundingClientRect();
          const frame = scroll.getBoundingClientRect();
          const tiles = scroll.firstElementChild;
          const lastTile = tiles?.lastElementChild;
          const tileBottom = lastTile?.getBoundingClientRect().bottom;
          return Math.abs(scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop) <= 1
            && scroll.scrollTop > 0 && filter.bottom <= frame.top
            && lastTile?.querySelector('[role="button"][aria-label^="选择领航"]')
            && tileBottom <= frame.bottom + 1;
        }).catch(async error => {
          const layout = await pool.evaluate(el => ({
            top: el.scrollTop,
            height: el.scrollHeight,
            clientHeight: el.clientHeight,
            filterBottom: document.querySelector("[data-deck-search-panel]").getBoundingClientRect().bottom,
            frame: el.getBoundingClientRect().toJSON(),
            last: el.firstElementChild?.lastElementChild?.getBoundingClientRect().toJSON(),
            card: el.firstElementChild?.lastElementChild?.querySelector('[role="button"]')?.getAttribute("aria-label"),
          }));
          throw new Error("牌池未滚动至可操作的最后一行：" + JSON.stringify(layout), { cause: error });
        });
        await pool.evaluate(el => { el.scrollTop = 0; });
        const toggleFilters = filters.getByRole("button", { name: "展开或收起筛选" });
        if (await toggleFilters.getAttribute("aria-expanded") === "false") await toggleFilters.click();
        await filters.getByRole("button", { name: "颜色" }).click();
        await filters.getByRole("group", { name: "颜色筛选" }).waitFor();
        await page.keyboard.press("Escape");
        // 这份旧卡组包含已轮换的 OP01 卡，按超限赛制验证游客导入与保存。
        await page.getByRole("button", { name: "超限", exact: true }).click();
        if (mobileDeckEditor) {
          const deckTab = page.locator("[data-deck-mobile-nav]").getByRole("tab", { name: /^卡组/ });
          await assertVisibleTouchTarget(deckTab);
          await deckTab.click();
        }
        await editor.getByRole("button", { name: "导入/导出", exact: true }).click();
        const deckIO = page.getByRole("dialog", { name: "导入 / 导出卡组", exact: true });
        await deckIO.getByRole("button", { name: "读取已保存", exact: true }).click();
        await deckIO.getByText("暂无保存的卡组").waitFor();
        const importButton = deckIO.getByRole("button", { name: "导入卡组", exact: true });
        await assertVisibleTouchTarget(importButton, viewport.width < 768 ? 44 : 36);
        await importButton.click();
        const quantities = [4, 4, 4, 4, 4, 4, 4, 3, 3, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1];
        const deckCode = ["领航: OP01-001", ...quantities.map((count, i) => (
          `${count} OP01-${String(i + 4).padStart(3, "0")}`
        ))].join("\n");
        const deckImport = page.getByRole("dialog", { name: "导入卡组", exact: true });
        await deckImport.getByPlaceholder(/^粘贴卡组码/).fill(deckCode);
        await deckImport.getByRole("button", { name: "导入", exact: true }).click();
        await deckImport.waitFor({ state: "hidden" });
        const deckName = editor.getByRole("textbox", { name: "卡组名称" });
        await deckName.fill("访客测试卡组");
        if (mobileDeckEditor) {
          const toolbar = editor.locator("[data-deck-toolbar-actions]");
          await editor.locator("[data-deck-card-grid-item]").last().waitFor();
          await toolbar.evaluate(node => { const scroll = node.closest("[data-deck-editor-page]"); scroll.scrollTop = scroll.scrollHeight; });
          await page.waitForFunction(() => {
            const toolbar = document.querySelector("[data-deck-toolbar-actions]");
            const scroll = toolbar.closest("[data-deck-editor-page]");
            const frame = scroll.getBoundingClientRect();
            const cards = scroll.querySelectorAll("[data-deck-card-grid-item]");
            const lastCard = cards[cards.length - 1]?.getBoundingClientRect();
            return scroll.scrollTop > 0 && toolbar.getBoundingClientRect().bottom <= frame.top
              && lastCard?.top >= frame.top && lastCard.bottom <= frame.bottom + 1;
          });
          await toolbar.evaluate(node => { node.closest("[data-deck-editor-page]").scrollTop = 0; });
        }
        // 固定卡图，在只含 Git 资源的验证副本中检查实际预览和下载。
        const artRoute = "**/cards-webp/**";
        await page.route(artRoute, route => route.fulfill({
          path: fileURLToPath(new URL("../opcgpro-web/public/deck-builder/don-1.webp", import.meta.url)),
          contentType: "image/webp",
        }));
        try {
          let filterBox;
          if (!mobileDeckEditor) {
            const filter = page.locator("[data-deck-search-panel]").getByRole("button", { name: "颜色" });
            await filter.click();
            filterBox = await filter.boundingBox();
          }
          const preview = editor.getByRole("button", { name: "预览", exact: true });
          await preview.click();
          const dialog = page.getByRole("dialog", { name: "卡组预览" });
          const image = dialog.locator("img");
          await image.waitFor();
          if (filterBox) {
            assert.ok(await dialog.evaluate((node, box) => node.contains(document.elementFromPoint(
              box.x + box.width / 2, box.y + box.height / 2,
            )), filterBox), "筛选栏必须在预览及其遮罩之下");
          }
          const portrait = viewport.width < 1024;
          const result = await image.evaluate(async (img, isPortrait) => {
            await img.decode();
            const { naturalWidth: width, naturalHeight: height } = img;
            const blob = await (await fetch(img.currentSrc)).arrayBuffer();
            const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", blob));
            const checksum = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
            if (!isPortrait) return { width, height, checksum };

            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext("2d");
            ctx.drawImage(img, 0, 0);
            const rowBadges = Array.from({ length: 5 }, (_, row) => {
              // 在徽标的文字上方取一行像素，以底色识别每排单张和多张徽标。
              const pixels = ctx.getImageData(0, 656 + row * 417, width, 1).data;
              const colors = [];
              let previous = "";
              for (let i = 0; i < pixels.length; i += 4) {
                const rgb = pixels.slice(i, i + 3).join(",");
                const color = rgb === "81,53,111" ? "多张" : rgb === "236,228,245" ? "单张" : "";
                if (color && color !== previous) colors.push(color);
                previous = color;
              }
              return colors;
            });
            const stage = img.parentElement;
            const bounds = img.getBoundingClientRect();
            const stageBounds = stage.getBoundingClientRect();
            return { width, height, checksum, rowBadges, fits: bounds.top >= stageBounds.top - 1 && bounds.bottom <= stageBounds.bottom + 1 };
          }, portrait);
          assert.deepEqual([result.width, result.height], portrait ? [1080, 2413] : [1440, 1262]);
          if (portrait) {
            assert.ok(result.fits, "手机应能一屏预览五排卡图。");
            assert.deepEqual(result.rowBadges.map(row => row.length), [4, 4, 4, 4, 3]);
            assert.equal(result.rowBadges.flat().filter(color => color === "单张").length, 4);
          }
          const close = dialog.getByRole("button", { name: "关闭一图流预览" });
          const downloadButton = dialog.getByTestId("deck-image-download");
          await assertVisibleTouchTarget(close);
          await assertVisibleTouchTarget(downloadButton);
          const [download] = await Promise.all([page.waitForEvent("download"), downloadButton.click()]);
          assert.equal(download.suggestedFilename(), "访客测试卡组-一图流.png");
          const savedHash = createHash("sha256");
          for await (const chunk of await download.createReadStream()) savedHash.update(chunk);
          assert.equal(savedHash.digest("hex"), result.checksum, "下载 PNG 必须与当前预览内容一致。");
          await download.delete();
          await page.keyboard.press("Escape");
          await dialog.waitFor({ state: "detached" });
          assert.ok(await preview.evaluate(node => node === document.activeElement), "Esc 关闭后应聚焦预览按钮");
          await page.keyboard.press("Enter");
          await close.click();
          await dialog.waitFor({ state: "detached" });
          assert.ok(await preview.evaluate(node => node === document.activeElement), "点关闭后应聚焦预览按钮");
        } finally {
          await page.unroute(artRoute);
        }
        const save = editor.getByRole("button", { name: "保存卡组", exact: true });
        await assertVisibleTouchTarget(save, viewport.width < 768 ? 44 : 36);
        await save.click();
        await editor.getByRole("button", { name: "已保存", exact: true }).waitFor();
        assert.equal(await page.evaluate(() => localStorage.getItem("grandumi_builder_v1_guest")), null);
        const sent = await page.evaluate(() => window.guestFixtureRequests);
        for (const section of ["board","overview","pairs","pair","matrix"]) assert.ok(metaCalls.includes(section));
        for (const proto of ["MsgLogin", "MsgRankSnapshot", "MsgSaveDeck"]) assert.ok(!sent.includes(proto));

        await page.reload();
        if (mobileDeckEditor) await page.locator("[data-deck-mobile-nav]").getByRole("tab", { name: /^卡组/ }).click();
        await editor.getByText("50/50", { exact: true }).waitFor();
        assert.equal(await deckName.inputValue(), "访客测试卡组");
        assert.ok(await page.evaluate(() => JSON.parse(localStorage.getItem("grandumi_decks_remembered-guest-fixture"))["账号卡组"]));
        await returnHome.click();
        await guest.getByRole("heading", { name: "卡查，构筑，对战" }).waitFor();
        const landing = guest.locator("[data-home-landing]");
        const search = landing.getByRole("searchbox", { name: "搜索卡名、卡号或关键词" });
        const searchButton = landing.getByRole("button", { name: "搜索", exact: true });
        await assertVisibleTouchTarget(search);
        await assertVisibleTouchTarget(searchButton);
        await search.fill(" ST38-001 ");
        await searchButton.click();
        const catalogSearch = guest.locator('main input[type="search"]:visible');
        await guest.getByRole("heading", { name: "卡牌图鉴", exact: true }).waitFor();
        assert.equal(await catalogSearch.inputValue(), "ST38-001");
        const catalogLeader = guest.locator("main").getByRole("button", { name: /ST38-001.*详情/ });
        const lifeBadge = catalogLeader.locator("[data-catalog-leader-life]");
        await lifeBadge.waitFor();
        assert.equal((await lifeBadge.textContent())?.trim(), "生命 4");
        const artBox = await catalogLeader.locator("[data-catalog-card-art]").boundingBox();
        const lifeBox = await lifeBadge.boundingBox();
        assert.ok(artBox && lifeBox && lifeBox.y >= artBox.y + artBox.height - 1, "领航生命值应位于卡图下方");
        await returnHome.click();
        const recent = landing.locator('[data-home-section="recent"]');
        await recent.getByRole("button", { name: /^EB06 补充包/ }).click();
        const featured = recent.getByRole("button", { name: /EB06-001.*详情/ });
        await featured.evaluate(card => card.scrollIntoView({ block: "center", behavior: "instant" }));
        await assertVisibleTouchTarget(featured);
        await featured.click();
        assert.equal(await catalogSearch.inputValue(), "EB06-001");
        const cardDetail = page.getByRole("dialog", { name: "蒙奇·D·路飞", exact: true });
        await cardDetail.waitFor();
        await cardDetail.getByRole("button", { name: "关闭弹窗" }).click();
        await cardDetail.waitFor({ state: "hidden" });
        await returnHome.click();
        const updateButton = landing.getByRole("button", { name: "近 30 天更新日志", exact: true });
        await updateButton.evaluate(button => button.scrollIntoView({ block: "center", behavior: "instant" }));
        await assertVisibleTouchTarget(updateButton);
        await updateButton.click();
        await page.getByRole("dialog", { name: "更新日志", exact: true }).getByRole("button", { name: "知道了", exact: true }).click();
        if (bottomNav) {
          await signIn.click();
          await assertVisibleTouchTarget(emailSignUp, authMinimumHeight);
          await emailSignUp.click();
        } else {
          await signUp.click();
        }
        const registration = page.getByRole("dialog", { name: "邮箱注册" });
        await registration.getByLabel("邮箱地址").waitFor();
        await assertVisibleTouchTarget(accountSignIn, authMinimumHeight);
        assert.equal(await emailSignUp.getAttribute("aria-selected"), "true");
        assert.equal(await registration.getByLabel("玩家账号").count(), 0);
        await page.keyboard.press("Escape");
        await registration.waitFor({ state: "hidden" });
        if (mobilePortrait) {
          // 模拟支持容器查询、但不支持 :has() 的旧浏览器及浏览器工具栏展开。
          await page.evaluate(() => {
            for (const sheet of document.styleSheets) {
              if (sheet.href && new URL(sheet.href).origin !== location.origin) continue;
              for (let index = sheet.cssRules.length - 1; index >= 0; index--) {
                const selector = sheet.cssRules[index].selectorText;
                if (selector?.includes(":has(") && selector.includes("[data-modal-dialog]")) sheet.deleteRule(index);
              }
            }
          });
          await page.addStyleTag({ content: 'body > div[style*="container-type"] { contain: layout; }' });
          await page.setViewportSize({ ...viewport, height: viewport.height - 160 });
        }
        await signIn.click();
        if (mobilePortrait) {
          const dialog = page.getByRole("dialog", { name: "登录 GrandUMI" });
          await dialog.waitFor({ state: "visible" });
          await page.waitForFunction(() => {
            const dialog = document.querySelector("[data-modal-dialog]");
            if (!dialog) return false;
            const { top, bottom, height } = dialog.getBoundingClientRect();
            return height > 160 && top >= 0 && bottom <= innerHeight && Math.abs(top + bottom - innerHeight) < 6;
          }, null, { timeout: 5_000 });
          const scrollRegion = dialog.locator("[data-modal-scroll-region]");
          assert.ok(await scrollRegion.evaluate(element => element.clientHeight > 0), "登录表单应有可见滚动区。");
          await panel.getByRole("button", { name: "登录", exact: true }).click({ trial: true });
          await page.setViewportSize(viewport);
        }
        const password = panel.getByLabel("密码", { exact: true });
        const picked = mobilePortrait && await verifyMobilePasswordPicker(page, panel, viewport);
        if (!mobilePortrait) assert.equal(await panel.getByRole("button", { name: "使用已存密码" }).count(), 0);
        if (!picked) {
          await panel.getByLabel("邮箱", { exact: true }).fill("unbound-fixture");
          await password.fill("safari16-fixture-password");
        }
        await panel.getByRole("button", { name: "登录", exact: true }).click();
        await page.getByRole("heading", { name: "对战大厅", exact: true }).waitFor();
        if (mobilePortrait) {
          assert.deepEqual(await page.evaluate(() => window.fixtureSavedAccounts ?? []), []);
          assert.ok(await page.evaluate(() => ![localStorage, sessionStorage].some(storage =>
            Object.values(storage).some(value => value.includes("safari16-fixture-password")))));
          await assertPortraitFillsViewport();
          await assertVisibleTouchTarget(settingsTrigger);
        }
        assert.equal(await page.getByLabel("绑定 QQ", { exact: true }).count(), 0);
        if (mobilePortrait) {
          await page.evaluate(() => sessionStorage.setItem("fixture-keyboard-only", "1"));
        }
        await openFreshSignIn();
        const dialog = page.getByRole("dialog", { name: "登录 GrandUMI" });
        await dialog.waitFor();
        if (mobilePortrait) {
          assert.equal(await panel.getByRole("checkbox", { name: "浏览器记住密码" }).count(), 0);
          await panel.getByRole("button", { name: "使用已存密码" }).tap();
          assert.ok(await password.evaluate(el => document.activeElement === el));
          await panel.getByRole("status").filter({ hasText: "轻点密码框" }).waitFor();
        }
        const signInAccount = panel.getByLabel("邮箱", { exact: true });
        for (const control of [signInAccount, password, panel.getByRole("button", { name: "登录", exact: true })]) {
          await assertVisibleTouchTarget(control, authMinimumHeight);
        }
        if (process.env.GRANDUMI_TEST_TEMP_ROOT) await page.screenshot({
          path: path.join(process.env.GRANDUMI_TEST_TEMP_ROOT, `login-${browser.browserType().name()}-${viewport.width}-dialog.png`),
        });
        await panel.getByRole("link", { name: "忘记密码？" }).click();
        await page.getByLabel("注册邮箱或绑定的 QQ 号").fill("123456789");
        await page.getByRole("button", { name: "发送重置链接" }).click();
        await page.getByRole("status").filter({ hasText: "若资料与账号匹配" }).waitFor();
        await page.goto(new URL("/recover#reset-password=" + "R".repeat(43), baseUrl).href);
        await page.getByLabel("新密码", { exact: true }).fill("fixture-new-password");
        await page.getByLabel("确认密码", { exact: true }).fill("fixture-new-password");
        await page.getByRole("button", { name: "设置新密码" }).click();
        await page.getByText("密码已更新，请使用新密码登录。").waitFor();
        await page.getByRole("link", { name: "返回登录" }).click();
        await signInAccount.fill("other-fixture");
        await password.fill("invalid-password");
        await panel.getByRole("button", { name: "登录", exact: true }).click();
        await panel.getByRole("alert").filter({ hasText: "账号或密码错误。" }).waitFor();
        assert.deepEqual(await page.evaluate(() => window.fixtureSavedAccounts ?? []), []);
        // 模拟密码管理器只写入 DOM、没有触发 React 输入事件的情况。
        await signInAccount.evaluate(input => { input.value = "safari16-fixture"; });
        await password.evaluate(input => { input.value = "safari16-fixture-password"; });
        await password.press("Enter");
        await page.getByRole("heading", { name: "对战大厅", exact: true }).waitFor({ state: "visible" });
        assert.equal(await page.evaluate(() => localStorage.getItem("grandumi_account")), "safari16-fixture");
        assert.equal(await page.evaluate(() => localStorage.getItem("grandumi_password:safari16-fixture")), null);
        if (await page.evaluate(() => "PasswordCredential" in window)) {
          await page.waitForFunction(() => window.fixtureSavedAccounts.includes("safari16-fixture"));
        }

        for (let i = 0; i < 3; i++) {
          await page.evaluate(() => sessionStorage.removeItem("guest-fixture-handshake"));
          await page.reload({ waitUntil: "domcontentloaded" });
          await page.getByRole("status").filter({ hasText: "正在恢复登录" }).waitFor();
          assert.equal(await signIn.count(), 0);
          assert.equal(await panel.count(), 0);
          await page.evaluate(() => window.releaseGuestHandshake());
          await page.getByRole("heading", { name: "对战大厅", exact: true }).waitFor();
        }

        const playerNav = page.getByRole("navigation", { name: "主要导航", exact: true });
        await playerNav.getByRole("button", { name: "构建卡组", exact: true }).click();
        const builderNav = page.getByRole("navigation", { name: "构建卡组", exact: true });
        const mine = builderNav.getByRole("button", { name: "我的卡组", exact: true });
        const editorName = page.getByRole("textbox", { name: "卡组名称" });
        if (mobileDeckEditor) await page.locator("[data-deck-mobile-nav]").getByRole("tab", { name: /^卡组/ }).click();
        await editorName.fill("未保存的构筑");
        await mine.click();
        const editAccountDeck = page.getByRole("link", { name: "编辑卡组 账号构筑 & 1", exact: true });
        await editAccountDeck.waitFor();
        assert.equal(await page.getByRole("link", { name: "编辑卡组 访客测试卡组" }).count(), 0);
        await page.goBack();
        assert.equal(await editorName.inputValue(), "未保存的构筑");
        await mine.click();
        const draftUrl = url => url.pathname === "/home" && url.searchParams.has("edit");
        let releaseDraftNavigation;
        const heldDraftNavigation = new Promise(resolve => { releaseDraftNavigation = resolve; });
        const holdDraftNavigation = async route => {
          if (route.request().headers().rsc !== "1") return route.fallback();
          await heldDraftNavigation;
          await route.abort();
        };
        // 列表内的编辑入口即使遇到迟迟未响应的页面请求也应立即切换。
        await page.route(draftUrl, holdDraftNavigation);
        try {
          for (const firstOpen of [true, false]) {
            let warning;
            page.once("dialog", async dialog => {
              warning = dialog.message();
              await dialog.accept();
            });
            await editAccountDeck.click();
            assert.match(warning, /丢弃.*本机草稿/);
            await page.waitForURL(url => url.searchParams.get("edit") === "账号构筑 & 1" && !url.searchParams.has("tab"), { timeout: 5_000 });
            await page.getByRole("button", { name: "超限", exact: true }).click();
            if (mobileDeckEditor) await page.locator("[data-deck-mobile-nav]").getByRole("tab", { name: /^卡组/ }).click();
            await editor.getByText("50/50", { exact: true }).waitFor();
            assert.equal(await editorName.inputValue(), "账号构筑 & 1");
            if (firstOpen) {
              await editorName.fill("再次编辑前的未保存修改");
              await mine.click();
            }
          }
        } finally {
          releaseDraftNavigation();
          await page.unroute(draftUrl, holdDraftNavigation);
        }
        await save.click();
        await editor.getByRole("button", { name: "已保存", exact: true }).waitFor();
        assert.equal(await page.evaluate(() => localStorage.getItem("grandumi_builder_v1_account:safari16-fixture")), null);
        const deckRequests = await page.evaluate(() => window.guestFixtureRequests);
        assert.ok(deckRequests.includes("MsgSaveDeck") && !deckRequests.includes("MsgSelectDeck"));

        await openFreshSignIn();
        await assertVisibleTouchTarget(emailSignUp, authMinimumHeight);
        await emailSignUp.click();
        const international = page.locator("[data-international-auth]");
        await international.getByLabel("邮箱地址").fill("browser-fixture@example.test");
        await assertVisibleTouchTarget(international.getByRole("button", { name: "发送验证邮件" }), authMinimumHeight);
        await international.getByRole("button", { name: "发送验证邮件" }).click();
        await international.getByRole("status").waitFor();
        assert.equal(emailSent, true);
        await page.goto(`${baseUrl}/home#verify-email=${emailToken}`);
        await page.getByRole("dialog", { name: "设置玩家账号" }).waitFor();
        await international.getByLabel("玩家账号").fill("email-fixture");
        await international.getByLabel("密码", { exact: true }).fill("fixture-password");
        await international.getByLabel("确认密码").fill("fixture-password");
        await assertVisibleTouchTarget(international.getByRole("button", { name: "创建账号", exact: true }), authMinimumHeight);
        await international.getByRole("button", { name: "创建账号", exact: true }).click();
        await page.getByRole("heading", { name: "对战大厅", exact: true }).waitFor();
        assert.equal(await page.evaluate(() => localStorage.getItem("grandumi_account")), "email-fixture");
        assert.equal(new URL(page.url()).hash, "", "邮箱验证票据应从地址栏清除。");

        await openFreshSignIn();
        const googleSignIn = panel.getByRole("link", { name: "使用 Google 账号继续", exact: true });
        await assertVisibleTouchTarget(googleSignIn, authMinimumHeight);
        await googleSignIn.click();
        await page.getByRole("heading", { name: "对战大厅", exact: true }).waitFor();
        assert.equal(await page.evaluate(() => localStorage.getItem("grandumi_account")), "google-fixture");
        assert.equal(googleExchanges, 1, "Google 回跳只能兑换一次登录票据。");
        const grant = page.getByRole("dialog", { name: "获得新称号" });
        await grant.getByText("云赛事冠军 I", { exact: true }).waitFor();
        const grantOk = grant.getByRole("button", { name: "知道了" });
        await assertVisibleTouchTarget(grantOk);
        await grantOk.click();
        const replacement = page.getByRole("dialog", { name: "称号已变更" });
        await replacement.locator('[data-season-honor="云赛事冠军 V"]').waitFor();
        await replacement.getByRole("button", { name: "知道了" }).click();
        await replacement.waitFor({ state: "hidden" });
        await page.getByRole("button", { name: "个人中心", exact: true }).click();
        const logout = page.getByRole("button", { name: "退出登录", exact: true });
        await assertVisibleTouchTarget(logout, authMinimumHeight);
        const revocation = page.waitForResponse(response => new URL(response.url()).pathname === "/backend/auth/logout");
        await logout.click();
        assert.equal((await revocation).status(), 204);
        assert.deepEqual(revokedSession, { account: "google-fixture", token: "fixture-google-token" });
        await guest.getByRole("heading", { name: "卡查，构筑，对战" }).waitFor();
        await page.waitForURL(url => url.pathname === "/home" && url.search === "");
        await page.reload({ waitUntil: "domcontentloaded" });
        await signIn.waitFor({ state: "visible" });
        assert.deepEqual(await page.evaluate(() => [
          sessionStorage.getItem("grandumi_auth_account"),
          sessionStorage.getItem("grandumi_auth_token"),
          localStorage.getItem("grandumi_account"),
        ]), [null, null, "google-fixture"]);
        assert.deepEqual(errors, [], "登录、进入大厅和退出登录出现浏览器异常。");
      }
      if (process.env.GRANDUMI_TEST_TEMP_ROOT) await page.screenshot({
        path: path.join(process.env.GRANDUMI_TEST_TEMP_ROOT,
          `login-${browser.browserType().name()}-${viewport.width}-${javaScriptEnabled ? "lobby" : "ssr"}.png`),
      });
      if (javaScriptEnabled && viewport.width >= 1024) {
        for (const [language, accountLabel, reason] of [
          ["en", "Email", "Incorrect account or password."],
          ["ja", "メールアドレス", "アカウントまたはパスワードが正しくありません。"],
        ]) {
          await page.evaluate(value => localStorage.setItem("grandumi_language", value), language);
          await openFreshSignIn();
          await panel.getByLabel(accountLabel, { exact: true }).fill("locale-fixture");
          await panel.locator("#login-password").fill("invalid-password");
          await panel.locator("#login-password").press("Enter");
          await panel.getByRole("alert").filter({ hasText: reason }).waitFor();
        }
      }
    } finally {
      await context.unrouteAll({ behavior: "wait" });
      await context.close();
    }
  }
}
