import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { isSubscriptOneHiddenByDefault } from "../opcgpro-web/src/lib/cardCatalogRules.mjs";
import { getHomeUpdates } from "../opcgpro-web/src/data/changelog.ts";
import {installMetaStatsFixture} from "./meta-stats-browser-fixture.mjs";

const sections = ["hero", "recent", "market", "updates"];
const eb06 = JSON.parse(await readFile(new URL("../opcgpro-web/public/data/EB06.json", import.meta.url), "utf8"));
const eb06Count = eb06.filter(card => !isSubscriptOneHiddenByDefault(card)).length;

/** 在发布构建中验证真实路由、页面密度和匿名组卡。 */
export async function verifyExpandedHome(browser, baseUrl, viewport) {
  const mobile = viewport.width < 640;
  const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile });
  try {
    await context.route("**/backend/auth/status", route => route.fulfill({ json: {} }));
    const statsCalls = await installMetaStatsFixture(context);
    const page = await context.newPage();
    const errors = [];
    const requests = [];
    page.on("pageerror", error => errors.push(error.message));
    const sample = (leaderNumber, games, wins) => ({
      leaderNumber, rank: null, games, wins, losses: games - wins, winRate: wins / games, usageRate: games / 2464,
      firstGames: 0, firstWinRate: null, secondGames: 0, secondWinRate: null, insufficientSample: games < 20,
    });
    const leaders = [
      sample("OP14-020", 540, 236), sample("ST38-001", 420, 180), sample("OP17-099", 300, 150),
      sample("OP18-001", 174, 110), sample("OP18-060", 110, 64), sample("OP05-060", 100, 59),
      sample("ST37-001", 99, 74), sample("OP01-003", 21, 9),
      sample("OP01-001", 160, 91), sample("OP01-002", 150, 81), sample("OP02-001", 140, 72),
      sample("OP03-001", 130, 61), sample("OP04-001", 120, 45),
    ];
    await page.routeWebSocket("**/ws", socket => socket.onMessage(data => {
      const msg = JSON.parse(String(data));
      requests.push(msg);
      if (msg.proto === "MsgSecret") socket.send(JSON.stringify({ ...msg, result: true }));
      if (msg.proto === "MsgPing") socket.send(JSON.stringify(msg));
      if (msg.proto === "MsgLogin") socket.send(JSON.stringify({ proto: "MsgLogin", account: msg.account, name: "首页验证", result: true, decks: [], authToken: "fixture" }));
      if (msg.proto === "MsgLeaderLeaderboard") {
        socket.send(JSON.stringify({
          ...msg, result: true, items: leaders, minimumGames: 20, totalMatches: 1232,
          generatedAtUtc: "2026-11-30T08:00:00Z",
        }));
      }
      if (msg.proto === "MsgLeaderMatchupMatrix") socket.send(JSON.stringify({
        ...msg, result: true, rows: [{ leaderNumber: leaders[0].leaderNumber, items: leaders }],
      }));
    }));
    // 首屏图片可能先于 React 接管就返回 404，必须仍能显示同一张卡的高清 WebP。
    await page.route("**/cards-thumb/catalog-v1/**/EB06-001.avif*", route => route.fulfill({ status: 404 }));
    await page.goto(baseUrl + "/home", { waitUntil: "load" });
    const landing = page.locator("[data-home-landing]");
    const section = name => landing.locator('[data-home-section="' + name + '"]');
    const nav = page.getByRole("navigation", { name: "访客导航" });
    await landing.getByRole("heading", { name: "卡查，构筑，对战" }).waitFor();
    const siteHeader = page.locator("[data-site-header]");
    const brand = siteHeader.getByRole("button", { name: "返回首页", exact: true });
    const headerTop = (await siteHeader.boundingBox()).y;
    assert.deepEqual(await landing.locator("[data-home-section]").evaluateAll(nodes => nodes.map(node => node.dataset.homeSection)), sections);
    const recent = section("recent");
    const batchTabs = recent.getByRole("group", { name: "切换收录批次" });
    const eb06Tab = batchTabs.getByRole("button", { name: "EB06 补充包" });
    assert.deepEqual(await batchTabs.getByRole("button").allTextContents(), ["EB06 补充包", "ST37 / ST38 预组", "OP18 主卡集"]);
    assert.equal(await eb06Tab.getAttribute("aria-pressed"), "true");
    await recent.getByText(`EB06 补充包 · 当前收录 ${eb06Count} 张`, { exact: true }).waitFor();
    assert.equal(await recent.locator("img").count(), eb06Count);
    const expectedUpdates = getHomeUpdates();
    assert.deepEqual(await section("updates").locator("article h3").allTextContents(), expectedUpdates.map(update => update.title));
    const first = (await section("recent").locator("img").first().boundingBox());
    const second = (await section("recent").locator("img").nth(1).boundingBox());
    assert.ok(first && second && second.x > first.x && Math.abs(first.y - second.y) <= 1);
    assert.ok(await section("recent").locator("img").evaluateAll(images => images.every(img => {
      const { width, height } = img.getBoundingClientRect();
      const style = getComputedStyle(img);
      return style.objectFit === "contain" && !style.contain.includes("size")
        && width > 0 && Math.abs(height - width * 179 / 128) <= 1;
    })), "最近收录的整张卡面应按卡位宽度等比显示");
    assert.equal(await landing.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
    const hero = section("hero");
    const gallery = hero.getByRole("region", { name: "航海王单行本插画" });
    const art = gallery.getByRole("img");
    await art.waitFor();
    await art.evaluate(img => img.decode());
    assert.equal(await gallery.locator("img").count(), 1, "横幅只应展示当前卷");
    assert.equal(await gallery.locator("button, [role=button]").count(), 0, "插画不应有播放或翻页控制");
    assert.ok(await art.evaluate(img => {
      const crop = img.parentElement;
      const frame = crop.getBoundingClientRect();
      const illustration = img.getBoundingClientRect();
      const banner = img.closest("a").getBoundingClientRect();
      const hero = img.closest("[data-home-section=hero]").getBoundingClientRect();
      return getComputedStyle(crop).overflow === "hidden"
        && img.currentSrc.includes("/volume-art-hd/")
        && Math.abs(frame.width - illustration.width) < 1 && Math.abs(frame.height - illustration.height) < 1
        && Math.abs(banner.left - hero.left) < 1 && Math.abs(banner.right - hero.right) < 1
        && frame.width >= banner.width - 1 && frame.height >= 2 * banner.height - 1;
    }), "裁好的插画应铺满横幅，并留足纵向取景空间");
    if (viewport.width === 1440) {
      // 单独固定抽样，让逐卷递增的回归也能被稳定检出。
      const playbackPage = await context.newPage();
      await playbackPage.addInitScript(() => { Math.random = () => 0.999; });
      await playbackPage.goto(baseUrl + "/home", { waitUntil: "domcontentloaded" });
      const playback = playbackPage.getByRole("region", { name: "航海王单行本插画" });
      const current = playback.locator('a[data-running="true"]');
      await current.waitFor();
      const pan = await current.evaluate(link => {
        const crop = link.querySelector("img").parentElement;
        const animation = crop.getAnimations()[0];
        const duration = animation.effect.getTiming().duration;
        const focusAt = time => {
          animation.currentTime = time;
          const frame = link.getBoundingClientRect();
          const art = crop.getBoundingClientRect();
          return (frame.top + frame.height / 2 - art.top) / art.height;
        };
        const start = focusAt(0);
        const end = focusAt(duration);
        const volume = Number(link.href.match(/\/o(\d+)\//)[1]);
        animation.finish();
        return { volume, duration, start, end };
      });
      const fadeOut = current.locator('[data-exiting="true"]');
      const fadeMs = await fadeOut.evaluate(layer => layer.getAnimations()[0].effect.getTiming().duration);
      assert.equal(pan.duration + fadeMs, 20_000, "一个换卷周期包含淡出时间");
      assert.ok(Math.abs(pan.end - pan.start - 0.398) < 0.001, "放慢轮播后仍应平移约四成画高");
      assert.ok(Math.abs(pan.start + pan.end - 1) < 0.001, "取景行程应关于画心对称");
      assert.equal(pan.volume, 90, "首卷也应随机抽取");
      await playback.getByRole("img", { name: `《航海王》第 ${pan.volume} 卷插画`, exact: true }).waitFor({ state: "detached" });
      await current.waitFor();
      const newVolume = Number((await current.getAttribute("href")).match(/\/o(\d+)\//)[1]);
      assert.equal(newVolume, 89, "排除第 90 卷后，本次固定抽样应抽到第 89 卷");
      assert.equal(await playback.locator("img").count(), 1, "淡出后应只保留新卷插画");
      await playbackPage.close();
    }
    assert.equal(await brand.getAttribute("aria-current"), "page");
    const homeTab = nav.getByRole("button", { name: "主页", exact: true });
    if (viewport.width < 768) {
      assert.equal(await homeTab.getAttribute("aria-current"), "page");
      assert.ok(await homeTab.locator("span[aria-hidden=true]").isVisible(), "底栏主页的选中标记应可见");
    } else {
      assert.equal(await homeTab.count(), 0, "顶部导航应通过站点标志返回主页");
    }
    assert.equal(await nav.locator(":not([aria-current]) > span[aria-hidden=true]").count(), 0);
    const colorMarks = { 红: "flame", 绿: "leaf", 蓝: "waves", 紫: "moon", 黑: "twin-rocks", 黄: "starlight" };
    assert.equal(await landing.locator("[data-card-color]").count(), 6);
    for (const [color, icon] of Object.entries(colorMarks)) {
      const button = hero.getByRole("button", { name: "查看" + color + "色卡牌", exact: true });
      assert.ok(await button.locator("svg.lucide-" + icon + "[aria-hidden=true]").isVisible(), color + "色筛选应显示对应徽记");
    }
    for (const control of [
      hero.getByRole("searchbox"),
      hero.getByRole("button", { name: "搜索", exact: true }),
      hero.getByRole("link", { name: /构建卡组/ }),
      hero.getByRole("button", { name: /登录开始对战/ }),
      nav.getByRole("button", { name: "对战", exact: true }),
    ]) {
      const box = await control.boundingBox();
      assert.ok(box && box.height >= 44 && box.width >= 44 && box.x >= -1 && box.y >= 0 && box.x + box.width <= viewport.width + 1 && box.y + box.height <= viewport.height + 1,
        "首页首屏操作越界 " + JSON.stringify(box));
    }
    if (!mobile && viewport.height >= 900) {
      await page.waitForFunction(img => img?.complete && img.naturalWidth > 0, await section("recent").locator("img").first().elementHandle());
    }
    const market = await section("market").boundingBox();
    if (market.y > viewport.height + 180) {
      assert.ok(!requests.some(request => request.proto === "MsgLeaderLeaderboard"), "环境速览接近可视区前应延迟取数");
    }
    await landing.evaluate(element => { element.scrollTop = 480; });
    assert.equal((await siteHeader.boundingBox()).y, headerTop, "滚动首页时主导航需要始终留在顶部");
    await landing.evaluate(element => { element.scrollTop = 0; });

    const missingVariant = recent.getByRole("button", { name: /EB06-001.*详情/ }).locator("img");
    await missingVariant.scrollIntoViewIfNeeded();
    await page.waitForFunction(image => image?.complete && image.naturalWidth > 0
      && image.currentSrc.includes("/cards-webp/eb06/EB06-001.webp"), await missingVariant.elementHandle());

    await hero.getByRole("button", { name: "查看蓝色卡牌" }).click();
    await page.waitForURL(url => url.searchParams.get("color") === "蓝");
    const catalog = page.locator("[data-card-catalog]");
    await catalog.getByRole("heading", { name: "卡牌图鉴", exact: true }).waitFor();
    const colorFilter = catalog.getByRole("button", { name: "颜色：蓝", exact: true });
    const resetFilters = catalog.getByRole("button", { name: "全部重置", exact: true });
    await colorFilter.waitFor();
    await resetFilters.click();
    await colorFilter.waitFor({ state: "hidden" });
    await resetFilters.waitFor({ state: "hidden" });
    await page.goBack();
    await section("recent").getByRole("button", { name: "ST37 / ST38 预组" }).click();
    await section("recent").getByRole("button", { name: /查看该批次全部卡牌/ }).click();
    await page.waitForURL(url => url.searchParams.get("view") === "catalog");
    assert.deepEqual(new URL(page.url()).searchParams.getAll("set"), ["ST37", "ST38"]);
    await page.getByRole("heading", { name: "卡牌图鉴", exact: true }).waitFor();
    await brand.click();
    await section("recent").getByRole("button", { name: "ST37 / ST38 预组" }).click();
    assert.equal(await section("recent").getByRole("button", { name: /ST38-003.*详情/ }).count(), 1);
    await section("recent").getByRole("button", { name: /ST38-003.*详情/ }).click();
    const card = page.getByRole("dialog");
    await card.getByRole("heading", { name: "Miss.全周日", exact: true }).waitFor();
    await card.getByRole("button", { name: "关闭弹窗" }).click();
    await card.waitFor({ state: "hidden" });
    await brand.click();

    await section("market").scrollIntoViewIfNeeded();
    await section("market").getByText("1,232", { exact: true }).waitFor();
    assert.ok(requests.some(request => request.proto === "MsgLeaderLeaderboard" && request.filterTier === "all"), "首页使用率应包含低场次领航");
    const usage = section("market").getByRole("region", { name: "领航使用率" });
    const win = section("market").getByRole("region", { name: "领航胜率" });
    assert.equal(await usage.getByRole("listitem").count(), 11);
    assert.match(await usage.getByRole("listitem").last().innerText(), /220 场.*3 名领航/);
    assert.equal(await win.getByRole("button").count(), 10);
    assert.equal(await win.getByRole("button", { pressed: true }).count(), 0);
    const arcs = win.locator("svg path");
    const lengths = await arcs.evaluateAll(paths => paths.map(path => path.getTotalLength()));
    assert.equal(lengths.length, 10);
    assert.ok(Math.abs(lengths[0] / lengths[1] - (110 / 174) / 0.59) < 0.001, "扇区大小应与实际胜率成正比");
    assert.equal(await win.getByText("74.7%", { exact: true }).count(), 0, "99 次出场不能入围");
    await win.getByRole("button", { name: /100 场/ }).click();
    assert.match(await win.getByRole("button", { pressed: true }).innerText(), /59.0%/);
    await win.getByText("负场 41", { exact: true }).waitFor();
    assert.equal(await arcs.count(), 10, "选择领航后仍应展示全部入榜领航");
    assert.equal(new URL(page.url()).searchParams.get("leader"), null, "选择胜率榜领航应停在首页");
    if (!mobile) {
      const hoverSlice = async (region, index) => {
        const path = region.locator("svg path").nth(index);
        await path.scrollIntoViewIfNeeded();
        const point = await path.evaluate(arc => {
          const p = arc.getPointAtLength(arc.getTotalLength() / 2).matrixTransform(arc.getScreenCTM());
          return { x: p.x, y: p.y };
        });
        await page.mouse.move(point.x, point.y);
        const preview = region.getByRole("tooltip");
        await preview.waitFor();
        return preview;
      };
      for (const [region, index, number, rate] of [
        [usage, 0, "OP14-020", "21.9%"], [usage, 9, "OP18-060", "4.5%"],
        [win, 0, "OP18-001", "63.2%"], [win, 1, "OP05-060", "59.0%"], [win, 9, "ST38-001", "42.9%"],
      ]) {
        const preview = await hoverSlice(region, index);
        await preview.getByText(number, { exact: true }).waitFor();
        assert.ok((await preview.innerText()).includes(rate), "扇区应显示对应领航的实际比率");
        const image = preview.locator("img");
        await page.waitForFunction(img => img.complete && img.naturalWidth > 0, await image.elementHandle());
        assert.ok((await image.evaluate(img => img.currentSrc)).includes(number), "扇区应显示对应领航的卡面");
      }
      const aggregate = await hoverSlice(usage, 10);
      assert.equal(await aggregate.locator("img").count(), 0);
      assert.match(await aggregate.innerText(), /220 场 · 8.9%/);
    }
    await usage.getByRole("button", { name: /米霍克/ }).click();
    await page.waitForURL(url => url.searchParams.get("leader") === "OP14-020");
    await page.getByRole("heading", { name: "数据统计" }).waitFor();
    await page.getByRole("heading",{name:"对阵分析"}).waitFor();
    const picker = page.getByRole("combobox", { name: "选择 Leader" });
    assert.match(await picker.getAttribute("placeholder"), /OP14-020/);
    const oldUrl = page.url();
    // 等各栏目完成首次取数，再统计搜索操作是否产生请求。
    await page.getByText("正在读取统计快照…", { exact: true }).first().waitFor({ state: "hidden" });
    const previousCalls = statsCalls.length;
    await picker.click();
    await picker.fill("路飞");
    const candidates = page.getByRole("option").and(page.locator("li"));
    assert.equal(await candidates.count(), 2);
    for (const candidate of await candidates.all()) assert.match(await candidate.innerText(), /路飞/);
    await picker.dispatchEvent("keydown", { key: "Enter", isComposing: true });
    assert.equal(await picker.getAttribute("aria-expanded"), "true", "输入法确认组词时应保留候选");
    await picker.fill("无此领航卡");
    await page.getByText("当前统计范围内没有匹配的 Leader").waitFor();
    assert.equal(await candidates.count(), 0);
    await picker.press("Escape");
    assert.equal(page.url(), oldUrl);
    assert.equal(statsCalls.length, previousCalls, "输入和取消只能过滤本地候选");
    assert.match(await picker.getAttribute("placeholder"), /OP14-020/);
    await picker.fill("路飞");
    await candidates.filter({ hasText: "OP05-060" }).click();
    await page.waitForURL(url => url.searchParams.get("leader") === "OP05-060");
    assert.equal(await picker.getAttribute("aria-expanded"), "false");
    await picker.fill("op01-003");
    await picker.press("Enter");
    await page.waitForURL(url => url.searchParams.get("leader") === "OP01-003");
    await brand.click();
    const log = page.getByRole("dialog", { name: "更新日志", exact: true });
    if (expectedUpdates.length > 0) {
      const update = expectedUpdates[1] ?? expectedUpdates[0];
      const card = section("updates").locator("article").filter({ has: page.getByRole("heading", { name: update.title, exact: true }) });
      await card.getByRole("button").click();
      await log.getByRole("heading", { name: update.title, exact: true }).waitFor();
      assert.equal(await log.locator("section").count(), 1);
    } else {
      await section("updates").getByText("近 30 天暂无更新。").waitFor();
      await section("updates").getByRole("button", { name: "近 30 天更新日志", exact: true }).click();
      await log.getByText("近 30 天暂无更新。").waitFor();
    }
    await log.getByRole("button", { name:"我知道了" }).click();
    await log.waitFor({ state: "hidden" });

    if (viewport.width === 1280) {
      const addition = { ...eb06[0], number: "EB06-999", name: "在线收录验证" };
      const contentRelease = "cc-" + "a".repeat(64);
      await page.route(/\/backend\/version(?:\?|$)/, route => {
        const catalog = new URL(route.request().url()).searchParams.get("catalog");
        return route.fulfill({ json: catalog ? [addition] : { contentRelease, artManifest: "builtin" } });
      });
      await eb06Tab.click();
      await recent.getByText(`EB06 补充包 · 当前收录 ${eb06Count + 1} 张`, { exact: true }).waitFor();
      await recent.getByRole("button", { name: /在线收录验证 EB06-999 详情/ }).click();
      const addedCard = page.getByRole("dialog", { name: "在线收录验证", exact: true });
      await addedCard.getByRole("button", { name: "关闭弹窗", exact: true }).click();
      await brand.click();
      await landing.waitFor();
    }

    // 旧模板分享链接仍可直接载入完整卡组。
    await page.goto(baseUrl + "/home?view=builder&new=1&template=green-mihawk");
    await page.waitForURL(url => url.pathname === "/home" && url.searchParams.get("view") === "builder" && url.searchParams.get("template") === "green-mihawk");
    await page.getByText("50/50", { exact: true }).waitFor();
    assert.equal(await page.getByRole("textbox", { name: "卡组名称" }).inputValue(), "绿色米霍克");
    const builder = page.locator("[data-deck-workspace]");
    const minus = builder.getByRole("button", { name: /^减少一张/ }).first();
    const plusLabel = (await minus.getAttribute("aria-label")).replace("减少一张", "增加一张");
    await minus.click();
    await builder.getByText("49/50", { exact: true }).waitFor();
    await builder.getByRole("button", { name: plusLabel, exact: true }).click();
    await builder.getByText("50/50", { exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, "/home");
    await builder.getByText(/OP14-020.*仅限私人对战/).waitFor();
    assert.ok(await builder.getByRole("button", { name: "保存卡组", exact: true }).isDisabled());
    await builder.getByRole("button", { name: "导入/导出", exact: true }).click();
    assert.ok(await builder.getByRole("button", { name: "保存私人对战卡组", exact: true }).isEnabled());
    assert.equal(await page.evaluate(() => localStorage.getItem("grandumi_guest_decks")), null, "预览模板不能自行覆盖或保存卡组");
    await page.goBack();
    await hero.getByRole("button", { name: /登录开始对战/ }).click();
    await page.waitForURL(url => url.searchParams.get("view") === "lobby");
    const login = page.getByRole("dialog", { name: "登录 GrandUMI" });
    await login.waitFor();
    if (viewport.width === 1440 || viewport.width === 390) {
      await login.getByLabel("邮箱", { exact: true }).fill("expanded-home-preview");
      await login.getByLabel("密码", { exact: true }).fill("test-preview-password");
      await login.getByRole("button", { name: "登录", exact: true }).click();
      await page.getByRole("heading", { name: "开始对战", exact: true }).waitFor();
      const banner = page.locator("[data-lobby-workspace] header");
      const illustration = banner.locator("section img");
      await illustration.evaluate(img => img.decode());
      assert.ok(await illustration.evaluate(img => {
        const gallery = img.closest("section");
        const frame = img.closest("[data-running]");
        return img.currentSrc.includes("/volume-art-hd/") && getComputedStyle(gallery).pointerEvents === "none"
          && getComputedStyle(gallery).maskImage.includes("linear-gradient")
          && getComputedStyle(frame).maskImage.includes("linear-gradient");
      }), "大厅高清插画应在水平与垂直边缘渐隐");
      assert.equal(await banner.locator("section :is(a, button)").count(), 0);
      await banner.getByRole("button", { name: /当前卡组/ }).click({ trial: true });
    }
    assert.deepEqual(errors, []);
    console.log("首页四个区块、固定顶栏、批次直达、统计与更新详情、模板链接和对战入口通过 " + viewport.width + "×" + viewport.height);
  } finally {
    await context.close();
  }
}
