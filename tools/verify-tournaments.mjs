import assert from "node:assert/strict";
import path from "node:path";
import { verifyTournamentChatChannels } from "./verify-tournament-chat.mjs";

/** 通过玩家端真实入口验证赛事脚本加载失败和重试。 */
export async function verifyTournamentEntry(page, baseUrl) {
  let blockChunk = false;
  let listRequests = 0;
  const chunkResponse = Promise.withResolvers();
  await page.routeWebSocket("**", socket => socket.onMessage(data => {
    const message = JSON.parse(String(data));
    const send = value => socket.send(JSON.stringify(value));
    if (message.proto === "MsgSecret") {
      send({ proto: "MsgSecret", result: true });
      send({ proto: "MsgLogin", result: true, account: "tournament-entry", name: "赛事验证玩家",
        decks: [], authToken: "tournament-entry-token" });
    } else if (message.proto === "MsgPing") {
      send(message);
    } else if (message.proto === "MsgTournament" && message.action === "list") {
      listRequests++;
      send({ proto: "MsgTournament", result: true, requestId: message.requestId, items: [] });
    }
  }));
  await page.route("**/_next/static/chunks/*.js*", async route => {
    if (!blockChunk) return route.continue();
    const response = await route.fetch();
    if (!(await response.text()).includes("tournament-panel-header")) return route.fulfill({ response });
    await chunkResponse.promise;
    return route.fulfill({ status: 503, body: "模拟赛事脚本暂不可用" });
  });
  try {
    await page.goto(`${baseUrl}/home?view=lobby`, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "对战大厅", exact: true }).waitFor();
    const entry = page.getByRole("button", { name: "赛事", exact: true });
    blockChunk = true;
    await entry.click();
    await page.getByRole("status").filter({ hasText: "正在加载赛事页面…" }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get("view"), "tournaments");
    chunkResponse.resolve();
    await page.getByRole("alert").filter({ hasText: "赛事页面加载失败" }).waitFor();
    assert.equal(await entry.getAttribute("aria-current"), "page");
    assert.equal(await page.locator("html#__next_error__").count(), 0, "赛事脚本失败不得卸载大厅导航");
    assert.equal(listRequests, 0, "赛事页面未加载时不应请求列表");

    blockChunk = false;
    const documentRequest = page.waitForRequest(request => request.isNavigationRequest()
      && new URL(request.url()).searchParams.get("view") === "tournaments");
    await page.getByRole("link", { name: "重新加载赛事" }).click();
    await documentRequest;
    await page.getByRole("heading", { name: "赛事大厅", exact: true }).waitFor();
    await page.getByText("暂无赛事数据", { exact: true }).waitFor();
    assert.equal(listRequests, 1, "整页重试后应重新加载赛事列表");
    console.log("赛事入口回归通过：加载提示、脚本异常隔离与整页重试。");
  } finally {
    chunkResponse.resolve();
    await page.close();
  }
}

export async function verifyTournamentSpectateReturn(page, baseUrl) {
  const now = Date.now();
  const summary = {
    id: "tournament-spectate-return", name: "观战返回验证赛", revision: 1,
    owner: "host", ownerName: "主办方", status: "swiss", capacity: 8, format: "standard",
    startsAt: now - 600_000, registrationOpensAt: now - 7_200_000, registrationClosesAt: now - 900_000,
    registered: 2, mine: false, canManage: false,
  };
  const table = {
    id: "return-table", number: 1, player0: "player-a", player1: "player-b",
    seated0: true, seated1: true, status: "playing", roomId: "return-room", startedAt: now - 300_000,
    extraTurnLimit: null, outcome: null, originalOutcome: null, reason: "", confirmed: false,
    confirmedBy: null, confirmedAt: null,
  };
  const detail = {
    ...summary, description: "", rewards: "", announcement: "", reviewReason: "", swissRounds: 3, cutSize: 4,
    managers: [], judges: [], rulesetId: "builtin", champion: null, canJudge: false, canReview: false, canEdit: false,
    mine: null, entrants: [], standings: [], appeals: [], audit: [],
    rounds: [{ number: 1, stage: "swiss", status: "live", publishedAt: now - 600_000, endReason: "", tables: [table] }],
  };
  let send;
  let leaves = 0;
  await page.routeWebSocket("**", socket => {
    send = value => socket.send(JSON.stringify(value));
    socket.onMessage(data => {
      const message = JSON.parse(String(data));
      if (message.proto === "MsgSecret") {
        send({ proto: "MsgSecret", result: true });
        send({ proto: "MsgLogin", result: true, account: "spectator", name: "观战验证玩家", decks: [] });
      } else if (message.proto === "MsgPing") {
        send(message);
      } else if (message.proto === "MsgTournament") {
        const response = { proto: "MsgTournament", result: true, requestId: message.requestId };
        if (message.action === "list") send({ ...response, items: [summary] });
        if (message.action === "detail" && message.id === summary.id) send({ ...response, tournament: detail });
      } else if (message.proto === "MsgPlayerList") {
        send({ proto: "MsgPlayerList", players: [
          { account: "ordinary-player", name: "普通对战选手", status: "playing", roomId: "ordinary-room", seatIndex: 0 },
        ] });
      } else if (message.proto === "MsgSpectateRoom") {
        send({ proto: "MsgSpectateRoom", result: true, roomId: message.roomId });
      } else if (message.proto === "MsgLeaveSpectate") {
        leaves++;
        send({ proto: "MsgLeaveSpectate", result: true });
      }
    });
  });
  try {
    await page.goto(baseUrl + "/home?view=tournaments", { waitUntil: "domcontentloaded" });
    await page.getByRole("article").filter({ hasText: summary.name }).getByRole("button", { name: "查看详情" }).click();
    const rounds = page.getByRole("tab", { name: "赛程", exact: true });
    await rounds.click();
    const watch = page.getByRole("button", { name: "观战本桌（隐藏手牌）" });
    const exit = page.getByRole("button", { name: "退出观战", exact: true });
    for (const bySettlement of [true, false]) {
      await watch.click();
      await exit.waitFor();
      if (bySettlement) {
        send({ proto: "MsgDuelOver", IsWin: false, Description: "观战验证对局结束" });
        await page.getByRole("button", { name: "返回大厅", exact: true }).click();
      } else {
        await exit.click();
      }
      await page.waitForURL(url => url.pathname.endsWith("/home"));
      const target = new URL(page.url());
      assert.equal(target.searchParams.get("view"), "tournaments", "赛事观战返回误入了对战大厅");
      assert.equal(target.searchParams.get("tournament"), summary.id, "应返回刚才观战的赛事");
      await page.getByRole("heading", { name: summary.name, exact: true }).waitFor();
      assert.equal(await rounds.getAttribute("aria-selected"), "true", "返回后应打开赛程");
      await watch.waitFor();
    }
    assert.equal(leaves, 2, "主动结束两次观战均应通知服务端");

    await watch.click();
    await exit.waitFor();
    send({ proto: "MsgSpectatorKicked", logStr: "观战验证结束" });
    await watch.waitFor();
    assert.equal(new URL(page.url()).searchParams.get("tournament"), summary.id);
    await page.getByRole("button", { name: "返回赛事大厅", exact: true }).click();
    await page.getByRole("heading", { name: "赛事大厅", exact: true }).waitFor();
    assert.equal(new URL(page.url()).searchParams.has("tournament"), false);

    await page.getByRole("button", { name: /查看 \d+ 名在线玩家/ }).click();
    await page.getByRole("dialog", { name: "在线玩家" }).getByRole("button", { name: "观战", exact: true }).click();
    await exit.click();
    await page.getByRole("heading", { name: "对战大厅", exact: true }).waitFor();
    assert.equal(new URL(page.url()).searchParams.has("tournament"), false, "普通观战不得沿用上次赛事");
    console.log("观战返回通过：赛事结算、提前退出和服务端结束均回到原赛程，普通观战回到对战大厅。");
  } finally {
    await page.close();
  }
}

export async function verifyTournaments(page, baseUrl, viewport) {
  await verifyTournamentSchedule(page, baseUrl, viewport);
  for (const mode of ["checkin", "checkedin"]) {
    await page.goto(`${baseUrl}/layout-verification/tournaments?view=${mode}`, { waitUntil: "domcontentloaded" });
    await page.locator('[data-tournament-layout-ready="true"]').waitFor();
    await page.getByRole("tab", { name: "报名·签到", exact: true }).click();
    await page.locator('[data-tournament-player-name="赛事选手1"]').waitFor();
    assert.match(await page.locator('[data-tournament-player-name="赛事选手1"]').innerText(), /QQ 1000000000/);
    assert.match(await page.locator('[data-tournament-player-name="赛事选手8"]').innerText(), /未绑定QQ/);
    if (mode === "checkin") {
      const sign = page.getByRole("button", { name: "签到", exact: true });
      assert.equal(await sign.isEnabled(), true, "开赛两小时前已报名的玩家也应可以签到。");
      await sign.click();
      const dialog = page.getByRole("dialog", { name: "确认赛事签到" });
      await dialog.waitFor();
      assert.match(await dialog.innerText(), /每次退赛会扣15信誉分/);
      const confirm = dialog.getByRole("button", { name: "我已了解，确认签到" });
      await confirm.click({ trial: true });
      const box = await confirm.boundingBox();
      if (process.env.GRANDUMI_TEST_TEMP_ROOT) await page.screenshot({ path: path.join(process.env.GRANDUMI_TEST_TEMP_ROOT, `tournaments-checkin-dialog-${viewport.width}.png`) });
      assert.ok(box && box.width >= 44 && box.height >= 44 && box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width + 1 && box.y + box.height <= viewport.height + 1, `签到确认按钮触控区不足或超出手机可视区：${JSON.stringify(box)}`);
      await dialog.getByRole("button", { name: "暂不签到" }).click();
      assert.equal(await page.getByRole("status").count(), 0, "取消二次说明不应提交签到。");
      await sign.click();
      await page.getByRole("dialog", { name: "确认赛事签到" }).getByRole("button", { name: "我已了解，确认签到" }).click();
      assert.match(await page.getByRole("status").innerText(), /布局预览不执行赛事操作/);
      await page.getByRole("dialog", { name: "确认赛事签到" }).getByRole("button", { name: "暂不签到" }).click();
    } else {
      assert.equal(await page.getByRole("button", { name: "已签到", exact: true }).isDisabled(), true);
      await page.getByRole("button", { name: "退出赛事", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "确认退出赛事" });
      assert.match(await dialog.innerText(), /退赛扣15信誉分：85 → 70分/);
      const confirm = dialog.getByRole("button", { name: "确认退赛", exact: true });
      await confirm.click({ trial: true });
      const box = await confirm.boundingBox();
      assert.ok(box && box.height >= 44 && box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width + 1 && box.y + box.height <= viewport.height + 1, "退赛扣分确认按钮应完整可点。");
      await dialog.getByRole("button", { name: "继续参赛" }).click();
      assert.equal(await page.getByRole("status").count(), 0, "取消退赛不得扣分或修改参赛状态。");
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, "签到及QQ显示导致页面横向溢出。");
    if (process.env.GRANDUMI_TEST_TEMP_ROOT) await page.screenshot({ path: path.join(process.env.GRANDUMI_TEST_TEMP_ROOT, `tournaments-${mode}-${viewport.width}.png`) });
  }
  await page.goto(`${baseUrl}/layout-verification/tournaments?view=host`, { waitUntil: "domcontentloaded" });
  await page.locator('[data-tournament-layout-ready="true"]').waitFor();
  await page.getByRole("tab", { name: "管理", exact: true }).click();
  await page.getByRole("button", { name: "立即开赛并公布对阵", exact: true }).click();
  const start = page.getByRole("dialog", { name: "确认立即开赛" });
  assert.match(await start.innerText(), /有效签到7\/8人/);
  assert.match(await start.innerText(), /3轮瑞士轮，前4名晋级/);
  const startButton = start.getByRole("button", { name: "确认开赛并锁定名单" });
  await startButton.click({ trial: true });
  const startBox = await startButton.boundingBox();
  assert.ok(startBox && startBox.height >= 44 && startBox.x >= 0 && startBox.y >= 0 && startBox.x + startBox.width <= viewport.width + 1 && startBox.y + startBox.height <= viewport.height + 1, "未满员开赛确认按钮应完整可点。");
  if (process.env.GRANDUMI_TEST_TEMP_ROOT) await page.screenshot({ path: path.join(process.env.GRANDUMI_TEST_TEMP_ROOT, `tournaments-start-${viewport.width}.png`) });
  await start.getByRole("button", { name: "暂不开赛" }).click();
  const schedule = page.getByRole("button", { name: "保存并通知参赛者" });
  await schedule.scrollIntoViewIfNeeded();
  assert.equal(await page.getByLabel("新的开赛时间").count(), 1, "仅举办者身份也应有调期开赛入口。");
  await page.getByRole("button", { name: "移出或代办退赛", exact: true }).first().click();
  const removal = page.getByRole("dialog", { name: "确认调整参赛资格" });
  assert.match(await removal.innerText(), /QQ 1000000000/);
  const removeButton = removal.getByRole("button", { name: "确认处理参赛资格" });
  assert.equal(await removeButton.isDisabled(), true, "缺少移出原因必须阻止提交。");
  await removal.getByLabel("移出或退赛原因").fill("违反赛事约定，经核实后移出");
  await removeButton.click({ trial: true });
  const removeBox = await removeButton.boundingBox();
  assert.ok(removeBox && removeBox.height >= 44 && removeBox.x >= 0 && removeBox.y >= 0 && removeBox.x + removeBox.width <= viewport.width + 1 && removeBox.y + removeBox.height <= viewport.height + 1, "移出确认按钮应完整可点。");
  await selectTournamentOption(page, removal.getByLabel("处理方式"), "选手申请，由工作人员代办退赛");
  assert.match(await removal.innerText(), /已签到者扣15信誉分/);
  if (process.env.GRANDUMI_TEST_TEMP_ROOT) await page.screenshot({ path: path.join(process.env.GRANDUMI_TEST_TEMP_ROOT, `tournaments-remove-${viewport.width}.png`) });
  await removal.getByRole("button", { name: "保留参赛资格" }).click();
  assert.equal(await page.getByRole("status").count(), 0, "取消移出不得执行写操作。");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, "名单及调期管理导致横向溢出。");
  await page.goto(`${baseUrl}/layout-verification/tournaments?view=bye`, { waitUntil: "domcontentloaded" });
  await page.locator('[data-tournament-layout-ready="true"]').waitFor();
  await page.getByRole("tab", { name: "赛程", exact: true }).click();
  assert.equal(await page.getByText("轮空胜", { exact: true }).count(), 1, "奇数人数应清楚显示唯一轮空结果。");
  if (process.env.GRANDUMI_TEST_TEMP_ROOT) await page.screenshot({ path: path.join(process.env.GRANDUMI_TEST_TEMP_ROOT, `tournaments-bye-${viewport.width}.png`) });
  for (const mode of ["live", "manual"]) {
    await page.goto(`${baseUrl}/layout-verification/tournaments?view=${mode}`, { waitUntil: "domcontentloaded" });
    await page.locator('[data-tournament-layout-ready="true"]').waitFor();
    await page.getByRole("heading", { name: "GrandUMI 社区周末挑战赛" }).waitFor();
    assert.match(await page.locator('[data-tournament-player-name="社区举办者"]').first().innerText(), /QQ 2000000000/);
    assert.match(await page.locator('[data-tournament-player-name="赛事裁判"]').innerText(), /QQ 3000000000/);
    for (const section of ["赛程", "积分"]) {
      await page.getByRole("tab", { name: section, exact: true }).click();
      assert.match(await page.locator('[data-tournament-player-name="赛事选手1"]').first().innerText(), /QQ 1000000000/);
      if (section === "赛程") {
        for (const label of ["观看回放", "下载录像"]) {
          const action = page.getByRole("button", { name: label, exact: true });
          assert.equal(await action.count(), mode === "manual" ? 1 : 0, "只对可回放的赛事桌显示录像入口");
          if (mode === "manual") {
            await action.click({ trial: true });
            const box = await action.boundingBox();
            assert.ok(box && box.width >= 44 && box.height >= 44, "赛事录像按钮触控区域不足");
          }
        }
      }
    }
    await page.getByRole("tab", { name: "管理", exact: true }).click();
    const next = page.getByRole("button", { name: "开启下一轮并公布对阵" });
    assert.equal(await next.isDisabled(), true, "未结算全部比赛桌时不得推进下一轮。");
    if (mode === "live") {
      const end = page.getByRole("button", { name: "结束当前瑞士轮", exact: true });
      await end.scrollIntoViewIfNeeded();
      const box = await end.boundingBox();
      assert.ok(box && box.width >= 44 && box.height >= 44, "结束本轮按钮触控区域不足。");
      await end.click();
      const dialog = page.getByRole("dialog", { name: "确认结束当前瑞士轮" });
      await dialog.waitFor();
      assert.match(await dialog.innerText(), /每桌都需要手动结算/);
      const confirm = dialog.getByRole("button", { name: "结束并手动结算" });
      assert.equal(await confirm.isDisabled(), true, "二次确认未填写原因时不应执行结束。");
      await dialog.getByRole("textbox", { name: "结束原因" }).fill("管理员决定提前结算本轮");
      assert.equal(await confirm.isEnabled(), true);
      const bounds = await confirm.boundingBox();
      assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= viewport.width + 1 && bounds.y + bounds.height <= viewport.height + 1, "二次确认按钮超出手机可视区。");
      await dialog.getByRole("button", { name: "继续本轮" }).click();
      await dialog.waitFor({ state: "hidden" });
      assert.equal(await page.getByRole("dialog").count(), 0, "取消确认不能结束轮次。");
    } else {
      assert.equal(await page.getByRole("button", { name: "确认本桌结果", exact: true }).count(), 4, "包括已自然结束的桌，都应有独立的手动确认操作。");
      const result = page.getByRole("button", { name: "确认本桌结果", exact: true }).first();
      await result.scrollIntoViewIfNeeded();
      const box = await result.boundingBox();
      assert.ok(box && box.width >= 44 && box.height >= 44, "逐桌确认触控区域不足。");
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    assert.equal(overflow, false, "赛事页面导致整页横向溢出。");
    if (process.env.GRANDUMI_TEST_TEMP_ROOT) await page.screenshot({ path: path.join(process.env.GRANDUMI_TEST_TEMP_ROOT, `tournaments-${mode}-${viewport.width}.png`) });
  }
  await page.goto(`${baseUrl}/layout-verification/tournaments?view=game`, { waitUntil: "domcontentloaded" });
  const clock = page.locator("[data-tournament-clock]");
  await clock.waitFor({ state: "visible" });
  // 等回合提示退场后检查常驻赛事时钟与操作区，截图不保留进场瞬态。
  await page.waitForTimeout(2400);
  assert.match(await page.locator('[data-player-nameplate="赛事选手甲"]').first().innerText(), /QQ 1000000000/);
  assert.match(await page.locator('[data-player-nameplate="赛事选手乙"]').first().innerText(), /QQ 1000000001/);
  assert.match(await clock.innerText(), /瑞士轮第1轮 · 第4桌/);
  assert.match(await clock.innerText(), /本桌 \d{2}:\d{2}/);
  assert.equal(await page.locator("[data-layout-rotated]").first().getAttribute("data-layout-rotated"), "false", "赛事对局不应自动旋转。");
  const box = await clock.boundingBox();
  assert.ok(box && box.x >= -1 && box.y >= -1 && box.x + box.width <= viewport.width + 1 && box.y + box.height <= viewport.height + 1, "赛事时钟超出视口。");
  const actions = await page.locator("[data-game-actions-panel]").boundingBox();
  assert.ok(actions && (box.x + box.width <= actions.x + 1 || actions.x + actions.width <= box.x + 1 || box.y + box.height <= actions.y + 1 || actions.y + actions.height <= box.y + 1), "赛事时钟与主要操作区重叠。");
  if (process.env.GRANDUMI_TEST_TEMP_ROOT) await page.screenshot({ path: path.join(process.env.GRANDUMI_TEST_TEMP_ROOT, `tournaments-game-${viewport.width}.png`) });
  await verifyTournamentTimeControls(page, baseUrl, viewport);
  await verifyTournamentChatChannels(page, baseUrl, viewport);
  await page.close();
}

export async function verifyTournamentSchedule(page, baseUrl, viewport) {
  await page.goto(`${baseUrl}/layout-verification/tournaments?view=custom`, { waitUntil: "domcontentloaded" });
  await page.locator('[data-tournament-layout-ready="true"]').waitFor();
  assert.match(await page.getByRole("region", { name: "赛事系统" }).innerText(), /9轮瑞士轮 · 瑞士轮第1名直接夺冠/);
  await page.getByRole("tab", { name: "管理", exact: true }).click();
  await page.getByRole("button", { name: "立即开赛并公布对阵", exact: true }).click();
  const start = page.getByRole("dialog", { name: "确认立即开赛" });
  assert.match(await start.innerText(), /9轮瑞士轮，瑞士轮第1名直接夺冠/);
  await accessibleControl(page, start.getByRole("button", { name: "确认开赛并锁定名单" }));
  await start.getByRole("button", { name: "暂不开赛" }).click();
  await page.getByRole("button", { name: "修改申请并重新审核" }).click();
  const edit = page.getByRole("dialog", { name: "修改赛事并重新提交审核" });
  assert.match(await edit.getByLabel("人数规格").innerText(), /^64人/);
  assert.match(await edit.getByLabel("瑞士轮轮次").innerText(), /^9轮/);
  assert.match(await edit.getByLabel("出轮人数").innerText(), /^1人/);
  await edit.getByRole("button", { name: "关闭弹窗" }).click();
  await edit.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "返回赛事大厅" }).click();
  await page.getByRole("button", { name: "申请举办赛事", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "申请举办赛事" });
  const capacity = dialog.getByLabel("人数规格");
  const rounds = dialog.getByLabel("瑞士轮轮次");
  const cut = dialog.getByLabel("出轮人数");
  const format = dialog.getByLabel("比赛赛制");
  const bestOf = dialog.getByLabel("每桌局制");
  assert.match(await bestOf.innerText(), /^BO1/);
  await selectTournamentOption(page, format, /^纯单败/);
  await selectTournamentOption(page, bestOf, /^BO3/);
  assert.equal(await rounds.count(), 0);
  assert.equal(await cut.count(), 0);
  assert.match(await dialog.innerText(), /纯单败 · BO3/);
  assert.match(await dialog.innerText(), /上局败者选择先后手/);
  await selectTournamentOption(page, capacity, /^16人/);
  assert.match(await format.innerText(), /^纯单败/);
  assert.match(await bestOf.innerText(), /^BO3/);
  await selectTournamentOption(page, capacity, /^8人/);
  for (const control of [format, bestOf]) await accessibleControl(page, control);
  await selectTournamentOption(page, format, /^瑞士轮/);
  await selectTournamentOption(page, bestOf, /^BO1/);
  for (const [trigger, expected] of [
    [capacity, [8, 16, 32, 64, 128, 256]],
    [rounds, [3, 4, 5, 6, 7, 8, 9]],
    [cut, [1, 2, 4, 8, 16, 32]],
  ]) {
    await trigger.click();
    const options = page.getByRole("listbox").getByRole("option");
    assert.deepEqual((await options.allTextContents()).map(text => parseInt(text, 10)), expected);
    await page.keyboard.press("Escape");
  }
  assert.match(await rounds.innerText(), /^3轮/);
  assert.match(await cut.innerText(), /^4人/);
  for (const [count, recommendedRounds, recommendedCut] of [[16, 4, 4], [32, 5, 8], [64, 6, 8], [128, 7, 8], [256, 8, 16], [8, 3, 4]]) {
    await selectTournamentOption(page, rounds, /^9轮/);
    await selectTournamentOption(page, cut, /^1人/);
    await selectTournamentOption(page, capacity, new RegExp("^" + count + "人"));
    assert.match(await rounds.innerText(), new RegExp("^" + recommendedRounds + "轮"));
    assert.match(await cut.innerText(), new RegExp("^" + recommendedCut + "人"));
    assert.match(await capacity.innerText(), new RegExp("推荐" + recommendedRounds + "轮 / " + recommendedCut + "人出轮"));
  }
  await cut.click();
  assert.ok(await page.getByRole("option", { name: /^16人/ }).isDisabled());
  await page.keyboard.press("Escape");
  await selectTournamentOption(page, capacity, /^32人/);
  await selectTournamentOption(page, rounds, /^9轮/);
  await selectTournamentOption(page, cut, /^32人/);
  for (const control of [capacity, rounds, cut]) await accessibleControl(page, control);
  assert.equal(await dialog.evaluate(el => el.scrollWidth > el.clientWidth + 1), false, "赛事自定义表单不得横向溢出。");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, "赛事自定义表单不得撑宽手机页面。");
  if (process.env.GRANDUMI_TEST_TEMP_ROOT) await page.screenshot({ path: path.join(process.env.GRANDUMI_TEST_TEMP_ROOT, `tournaments-schedule-${viewport.width}.png`) });
  await accessibleControl(page, dialog.getByRole("button", { name: "提交申请", exact: true }));
  await dialog.getByRole("button", { name: "关闭弹窗" }).click();
  await dialog.waitFor({ state: "hidden" });
}

async function selectTournamentOption(page, trigger, name) {
  await trigger.click();
  await page.getByRole("listbox").getByRole("option", { name, exact: true }).click();
}

async function accessibleControl(page, control) {
  await control.scrollIntoViewIfNeeded();
  const box = await control.boundingBox(); const viewport = page.viewportSize();
  assert.ok(box && box.width >= 44 && box.height >= 44 && box.x >= -1 && box.y >= -1
    && box.x + box.width <= viewport.width + 1 && box.y + box.height <= viewport.height + 1, "赛事管理按钮必须完整可见且触控区域至少44×44px。");
  assert.ok(await control.evaluate(element => {
    const rect = element.getBoundingClientRect();
    return element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
  }), "赛事管理按钮不得被遮挡。");
}

export async function verifyTournamentTimeControls(page, baseUrl, viewport) {
  for (const mode of ["overdue", "final"]) {
    await page.goto(`${baseUrl}/layout-verification/tournaments?view=${mode}`, { waitUntil: "domcontentloaded" });
    await page.locator('[data-tournament-layout-ready="true"]').waitFor();
    if (mode === "overdue") {
      await page.locator("[data-tournament-overdue-alert]").waitFor();
      await page.getByRole("button", { name: "处理超时对局", exact: true }).click();
    } else {
      assert.equal(await page.locator("[data-tournament-overdue-alert]").count(), 0, "不限时决赛不应产生超时提醒。");
      await page.getByRole("tab", { name: "管理", exact: true }).click();
      await page.getByText("决赛不限时", { exact: true }).waitFor();
    }
    const controls = page.locator('[data-tournament-table-controls="table-0"]');
    const modeSelect = controls.getByLabel("第1桌计时方式");
    assert.equal((await modeSelect.innerText()).trim(), mode === "final" ? "不限时" : "限时");
    const save = controls.getByRole("button", { name: "保存本桌计时", exact: true });
    assert.equal(await save.isDisabled(), true, "未填写调整时间原因不得提交。");
    await selectTournamentOption(page, modeSelect, "限时");
    await controls.getByLabel("第1桌剩余分钟").fill("10");
    await controls.getByLabel("第1桌调整计时原因").fill("管理员允许本桌继续十分钟");
    await accessibleControl(page, save);
    await save.click();
    assert.match(await page.getByRole("status").innerText(), /布局预览不执行赛事操作/);
    await selectTournamentOption(page, modeSelect, "不限时");
    assert.equal(await controls.getByLabel("第1桌剩余分钟").count(), 0, "不限时不应保留剩余分钟输入框。");
    await save.click();
    await controls.getByText("人工判定第1桌结果", { exact: true }).click();
    const decision = controls.getByRole("button", { name: "确认本桌判定", exact: true });
    assert.equal(await decision.isDisabled(), true, "缺少明确结果或原因不得人工判定。");
    await selectTournamentOption(page, controls.getByLabel("第1桌最终结果"), "双败");
    await controls.getByLabel("第1桌结算原因").fill("现场核实后由管理员人工判定双败");
    await accessibleControl(page, decision);
    assert.equal(await decision.isEnabled(), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, "单桌时间调整及判定导致页面横向溢出。");
    if (process.env.GRANDUMI_TEST_TEMP_ROOT) await page.screenshot({ path: path.join(process.env.GRANDUMI_TEST_TEMP_ROOT, `tournament-${mode}-management-${viewport.width}.png`) });
  }
  for (const mode of ["game-overdue", "game-final"]) {
    await page.goto(`${baseUrl}/layout-verification/tournaments?view=${mode}`, { waitUntil: "domcontentloaded" });
    const clock = page.locator("[data-tournament-clock]");
    await clock.waitFor();
    await page.locator("[data-layout-preview]").evaluate(frame => {
      for (const side of ["top", "right", "bottom", "left"]) frame.style.setProperty(`--layout-safe-${side}`, "12px");
    });
    await page.waitForTimeout(2400);
    assert.match(await clock.innerText(), mode === "game-final" ? /决赛[\s\S]*不限时/ : /已超时，等待管理员裁定/);
    const box = await clock.boundingBox(); const actions = await page.locator("[data-game-actions-panel]").boundingBox();
    assert.ok(box && box.x >= -1 && box.y >= -1 && box.x + box.width <= viewport.width + 1 && box.y + box.height <= viewport.height + 1, "超时或不限时赛事时钟超出视口。");
    assert.ok(actions && (box.x + box.width <= actions.x + 1 || actions.x + actions.width <= box.x + 1 || box.y + box.height <= actions.y + 1 || actions.y + actions.height <= box.y + 1), "赛事时钟与主要操作区重叠。");
    await accessibleControl(page, page.getByRole("button", { name: "结束回合", exact: true }));
    if (process.env.GRANDUMI_TEST_TEMP_ROOT) await page.screenshot({ path: path.join(process.env.GRANDUMI_TEST_TEMP_ROOT, `tournament-${mode}-${viewport.width}.png`) });
  }
  console.log(`赛事单桌计时、人工双败、超时提醒与不限时决赛通过：${viewport.width}×${viewport.height}`);
}
