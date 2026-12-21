// 对本机演练管理站运行，可选参数为端口。模型接口完全由浏览器拦截。
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
const require = createRequire(new URL("../../opcgpro-web/package.json", import.meta.url));
const { chromium } = require("playwright-core");
const { unzipSync } = require("fflate");

const base = "http://127.0.0.1:" + Number(process.argv[2] || 4173);
const browser = await chromium.launch({ executablePath: process.env.GRANDUMI_BROWSER_EXECUTABLE });
try {
  const tab = await browser.newPage({ viewport: { width: 1440, height: 920 } });
  tab.setDefaultTimeout(15000);
  const page = tab.frameLocator("iframe.card-studio");
  const button = name => page.getByRole("button", { name, exact: true });
  const download = async name => {
    const [file] = await Promise.all([tab.waitForEvent("download"), button(name).click()]);
    return readFile(await file.path());
  };
  const errors = [];
  tab.on("pageerror", e => errors.push(e.message));
  const paths = ["access","index.html","index.html?vision=1","studio.js","studio.css","sample.jpg","reference?number=EB06-034"];
  const protectedFiles = async status => {
    for (const path of paths) {
      const reply = await tab.request.get(base + "/api/work/card-translator/" + path);
      assert.equal(reply.status(), status, path);
      assert.equal(reply.headers()["cache-control"], "no-store");
    }
  };
  await protectedFiles(401);
  await tab.goto(base);
  await tab.getByRole("link", { name: "卡图翻译" }).click();
  await protectedFiles(200);
  const picker = page.getByLabel("选择卡图", { exact: true });
  const name = page.getByLabel("卡名", { exact: true });
  const effect = page.getByLabel("效果文字");
  const counter = page.getByLabel("反击值", { exact: true });
  const source = fileURLToPath(new URL("../card-translator/sample.jpg", import.meta.url));
  await name.waitFor();
  assert.equal(await page.getByText(/Codex|图片翻译|导入并翻译|从原图翻译|接口密钥/).count(), 0);
  assert.equal(await name.inputValue(), "");
  assert.ok(await button("导出图片").isDisabled());
  let reads = 0, queries = 0;
  tab.on("request", req => { if (req.url().includes("/reference?")) queries++; });
  await tab.evaluate(() => localStorage.setItem("grandumi:admin:card-translation:1:其他管理员:EB06-036",
    JSON.stringify({ name: "不得载入的历史译文", traits: "历史", effect: "旧卡文" })));
  await tab.route("http://127.0.0.1:17863/translate", async route => {
    const req = route.request();
    assert.equal(req.headers()["x-grandumi-vision"], "1");
    assert.equal(req.headers()["content-type"], "image/png");
    assert.equal(req.postDataBuffer().subarray(1, 4).toString(), "PNG");
    reads++;
    await route.fulfill({ json: {
      code: "EB06-036", name: "新卡测试", traits: "测试", effect: "【登场时】抽1张牌。",
      original: "テスト\nテスト\nカード1枚", counter: 0,
    } });
  });
  await picker.setInputFiles(source);
  await button("查看样例").waitFor();
  assert.equal(await name.inputValue(), "");
  assert.equal(await counter.getAttribute("placeholder"), "无");
  assert.equal(await page.locator("#card-code").inputValue(), "EB06-036");
  await name.fill("手填角色");
  await page.getByLabel("特征", { exact: true }).fill("测试特征");
  await effect.fill("摸1张牌。");
  await effect.evaluate(el => el.setSelectionRange(0, 0));
  await button("登场时").click();
  assert.equal(await effect.inputValue(), "【登场时】摸1张牌。");
  const plain = await download("导出图片");
  await effect.evaluate(el => { el.focus(); el.setSelectionRange(5, 8); });
  await button("加粗").click();
  assert.equal(await effect.inputValue(), "【登场时】摸1张牌。");
  const emphasized = await download("导出图片");
  assert.ok(!emphasized.equals(plain));
  await effect.press("Control+b");
  assert.ok((await download("导出图片")).equals(plain));
  await effect.press("Control+b");
  assert.ok((await download("导出图片")).equals(emphasized));
  await counter.fill("2000");
  const edited = await download("导出图片");
  assert.ok(!edited.equals(emphasized));
  await button("保存译文").click();
  await page.getByText(/已保存到本机/).waitFor();
  await picker.setInputFiles(source);
  await button("全部导出 ZIP").waitFor();
  assert.equal(await name.inputValue(), "");
  assert.ok(await button("清除加粗").isDisabled());
  await button("载入译稿").click();
  await page.getByText("已载入本机校对稿").waitFor();
  assert.equal(await counter.inputValue(), "2000");
  assert.equal(await name.inputValue(), "手填角色");
  assert.ok((await download("导出图片")).equals(edited));
  await counter.fill("");
  assert.ok((await download("导出图片")).equals(emphasized));
  await button("清除加粗").click();
  assert.ok((await download("导出图片")).equals(plain));
  await button("排版").click();
  await page.getByRole("slider", { name: /卡名字号/ }).press("ArrowLeft");
  assert.notDeepEqual(await download("导出图片"), plain);
  await button("恢复默认排版").click();
  await button("译文").click();
  const manual = unzipSync(await download("全部导出 ZIP"));
  assert.ok(edited.equals(manual["1-EB06-036-中文.png"]));
  assert.ok(plain.equals(manual["2-EB06-036-中文.png"]));
  assert.equal(queries, 0);
  assert.equal(reads, 0);
  await tab.goto(base + "/#card-translator?vision=1");
  await button("从原图翻译").click();
  await page.getByText(/Codex 已从原图翻译/).waitFor();
  const sample = await download("导出图片");
  assert.deepEqual([sample.readUInt32BE(16), sample.readUInt32BE(20)], [1187, 1658]);
  const [chooser] = await Promise.all([tab.waitForEvent("filechooser"), button("导入并翻译").click()]);
  await chooser.setFiles({
    name: "未命名.jpg", mimeType: "image/jpeg",
    buffer: await readFile(source),
  });
  await button("查看样例").waitFor();
  assert.equal(await page.getByLabel("卡号", { exact: true }).inputValue(), "EB06-036");
  await page.getByText(/Codex 已从原图翻译/).waitFor();
  assert.equal(await name.inputValue(), "新卡测试");
  assert.equal(queries, 0);
  assert.equal(reads, 2);
  assert.deepEqual(await download("导出图片"), sample);
  const previous = await effect.inputValue();
  await effect.fill(previous.repeat(70));
  await page.getByText(/卡文超出效果框/).waitFor();
  assert.ok(await button("导出图片").isDisabled());
  await effect.fill(previous);
  await name.fill("校对稿");
  await button("保存译文").click();
  await page.getByText(/已保存到本机/).waitFor();
  await picker.setInputFiles(source);
  await page.getByRole("button", { name: "全部导出 ZIP" }).waitFor();
  await button("载入译稿").click();
  await page.getByText("已载入本机校对稿").waitFor();
  assert.equal(await name.inputValue(), "校对稿");
  await page.locator("#card-code").fill("EB06-034");
  tab.once("dialog", dialog => dialog.dismiss());
  await button("查库").click();
  await button("查库").waitFor();
  await page.locator("#card-code:enabled").waitFor();
  assert.equal(await name.inputValue(), "校对稿");
  tab.once("dialog", dialog => dialog.accept());
  await button("查库").click();
  await page.getByText("已匹配 GrandUMI 中文卡库").waitFor();
  assert.equal(await name.inputValue(), "克罗卡斯");
  const zip = await download("全部导出 ZIP");
  assert.deepEqual(Object.keys(unzipSync(zip)), ["1-EB06-036-中文.png", "2-EB06-034-中文.png"]);

  let sent = 0;
  await tab.route("https://vision.invalid/**", async route => {
    const request = route.request();
    assert.equal(request.headers().authorization, "Bearer mock-token");
    assert.match(request.postDataJSON().messages[0].content[1].image_url.url, /^data:image\/jpeg;base64,/);
    const content = sent++ ? "{}" : JSON.stringify({ code: "EB06-036", name: "模型译名", traits: "特征", effect: "【攻击时】测试译文。" });
    await route.fulfill({ json: { choices: [{ message: { content } }] } });
  });
  await button("图片翻译").click();
  await page.getByLabel("翻译方式").selectOption("custom");
  await page.getByLabel("完整接口地址").fill("https://vision.invalid/v1/chat/completions");
  await page.getByLabel("模型名称").fill("test-vision");
  await page.getByLabel("接口密钥").fill("mock-token");
  assert.equal(sent, 0);
  await button("发送图片并翻译").click();
  await page.getByText(/卡号与初次识别不符/).waitFor();
  await button("图片翻译").click();
  await button("发送图片并翻译").click();
  await page.getByText(/译文格式不正确/).waitFor();
  await button("译文").click();
  assert.equal(await name.inputValue(), "模型译名");
  assert.equal(sent, 2);
  assert.ok(!await tab.evaluate(() => JSON.stringify(localStorage).includes("mock-token")));
  await tab.getByRole("button", {name:"退出"}).click();
  await tab.getByText("登录管理中心").waitFor();
  assert.equal(await tab.locator("iframe.card-studio").count(), 0);
  await protectedFiles(401);
  assert.deepEqual(errors, []);
  console.log("卡图翻译浏览器回归通过。");
} finally { await browser.close(); }
