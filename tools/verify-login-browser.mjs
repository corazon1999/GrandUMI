import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";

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

/** 通过隔离连接验证访客首页、登录和注册，不使用真实账号。 */
export async function verifyLoginBrowser(browser, baseUrl, viewport) {
  for (const javaScriptEnabled of [false, true]) {
    const context = await browser.newContext({
      viewport, javaScriptEnabled, isMobile: viewport.width < 1024, hasTouch: viewport.width < 1024,
    });
    try {
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await context.addInitScript(() => {
        localStorage.setItem("grandumi_password:safari16-fixture", "旧版测试密码");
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
            let reply;
            if (message.proto === "MsgSecret") reply = { proto: "MsgSecret", result: true };
            if (message.proto === "MsgPing") reply = message;
            if (message.proto === "MsgLogin") {
              const account = message.account;
              if (message.intent === "register") {
                reply = { proto: "MsgLogin", result: false, account, needsQqBinding: true, authChallenge: true, authToken: "qt-fixture" };
              } else if (message.intent === "signIn" && message.password === "safari16-fixture-password"
                || message.qq === "123456789" && message.authToken === "qt-fixture") {
                reply = { proto: "MsgLogin", result: true, account, name: "兼容性验证玩家", decks: [] };
              } else {
                reply = { proto: "MsgLogin", result: false, account, needsPassword: true, logStr: "账号或密码错误。" };
              }
            }
            if (reply) setTimeout(() => {
              if (this.onmessage) this.onmessage({ data: JSON.stringify(reply) });
            }, 0);
          }
          close() { this.readyState = 3; }
        }
        LoginSocket.OPEN = 1;
        LoginSocket.CLOSED = 3;
        window.WebSocket = LoginSocket;
      });
      await page.goto(baseUrl, { waitUntil: "load" });
      const guest = page.locator("[data-guest-home]");
      const panel = page.locator("[data-login-panel]");
      await guest.getByRole("heading", { name: "在线卡牌对战" }).waitFor({ state: "visible" });
      assert.equal(await panel.count(), 0, "访客首屏不应打开登录面板。");
      const signIn = guest.getByRole("button", { name: "登录", exact: true });
      const signUp = guest.getByRole("button", { name: "注册", exact: true });
      async function assertVisibleTouchTarget(control) {
        await control.click({ trial: true });
        const box = await control.boundingBox();
        assert.ok(box && box.width >= 44 && box.height >= 44 && box.x >= -1 && box.y >= -1
          && box.x + box.width <= viewport.width + 1 && box.y + box.height <= viewport.height + 1,
        `首页或登录控件超出视口或不足 44×44：${JSON.stringify(box)}`);
      }
      for (const control of [signIn, signUp, guest.getByRole("button", { name: "浏览卡牌图鉴", exact: true })]) {
        await assertVisibleTouchTarget(control);
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "首页横向溢出。");
      if (javaScriptEnabled) {
        // 读取页面实际引用的构建脚本，而不是只检查源码或配置声明。
        for (const src of await page.locator("script[src]").evaluateAll(nodes => nodes.map(node => node.src))) {
          const response = await page.request.get(src);
          assert.ok(response.ok(), `登录脚本下载失败：${src}`);
          assertSafari16Syntax(await response.text(), src);
        }
        await guest.getByRole("button", { name: "浏览卡牌图鉴", exact: true }).click();
        await guest.locator("main").getByText("卡牌图鉴", { exact: true }).waitFor({ state: "visible" });
        assert.equal(await panel.count(), 0);
        await guest.locator("header").getByRole("button", { name: "返回首页" }).click();
        await signUp.click();
        await page.getByRole("dialog", { name: "创建 GrandUMI 账号" }).waitFor();
        await page.keyboard.press("Escape");
        await panel.waitFor({ state: "hidden" });
        await signUp.click();
        await assertVisibleTouchTarget(panel.getByLabel("确认密码"));
        const account = panel.getByLabel("玩家账号", { exact: true });
        const password = panel.getByLabel("密码", { exact: true });
        await account.fill("register-fixture");
        await password.fill("safari16-fixture-password");
        await panel.getByLabel("确认密码").fill("safari16-fixture-password");
        await panel.getByRole("button", { name: "创建账号", exact: true }).click();
        await panel.getByLabel("绑定 QQ", { exact: true }).waitFor();
        await assertVisibleTouchTarget(panel.getByRole("button", { name: "绑定 QQ 并登录" }));
        await panel.getByLabel("绑定 QQ", { exact: true }).fill("123456789");
        await panel.getByRole("button", { name: "绑定 QQ 并登录" }).click();
        await page.getByRole("heading", { name: "开始对战", exact: true }).waitFor();
        await page.goto(baseUrl, { waitUntil: "load" });
        await signIn.click();
        const dialog = page.getByRole("dialog", { name: "登录 GrandUMI" });
        await dialog.waitFor();
        for (const control of [account, password, panel.getByRole("button", { name: "登录", exact: true })]) {
          await assertVisibleTouchTarget(control);
        }
        if (process.env.GRANDUMI_TEST_TEMP_ROOT) await page.screenshot({
          path: path.join(process.env.GRANDUMI_TEST_TEMP_ROOT, `login-${browser.browserType().name()}-${viewport.width}-dialog.png`),
        });
        await panel.getByRole("button", { name: "忘记密码？" }).click();
        await panel.getByText("请联系管理员重置密码。").waitFor();
        await account.fill("safari16-fixture");
        await password.fill("invalid-password");
        await panel.getByRole("button", { name: "登录", exact: true }).click();
        await panel.getByRole("alert").filter({ hasText: "账号或密码错误。" }).waitFor();
        await password.fill("safari16-fixture-password");
        await password.press("Enter");
        await page.getByRole("heading", { name: "开始对战", exact: true }).waitFor({ state: "visible" });
        assert.equal(await page.evaluate(() => localStorage.getItem("grandumi_account")), "safari16-fixture");
        assert.equal(await page.evaluate(() => localStorage.getItem("grandumi_password:safari16-fixture")), null);
        assert.deepEqual(errors, [], "登录和进入大厅出现浏览器异常。");
      }
      if (process.env.GRANDUMI_TEST_TEMP_ROOT) await page.screenshot({
        path: path.join(process.env.GRANDUMI_TEST_TEMP_ROOT,
          `login-${browser.browserType().name()}-${viewport.width}-${javaScriptEnabled ? "lobby" : "ssr"}.png`),
      });
    } finally {
      await context.close();
    }
  }
}
