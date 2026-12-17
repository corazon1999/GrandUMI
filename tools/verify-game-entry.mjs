import assert from "node:assert/strict";
import path from "node:path";

function snapshot() {
  const player = name => ({
    name, cardBackId: "classic", spriteMap: {}, leaderId: name, leaderNumber: "OP15-001",
    leaderPower: 5000, leaderAttachedDon: 0, leaderGainedKeywords: [],
    handCardIds: [], handCardNumbers: [], handCardCosts: [], handCardCounters: [], handCount: 0,
    fieldCards: [], stages: [], trashNumbers: [], lifeNumbers: [], lifeFaceUp: [],
    deckCount: 50, lifeCount: 0, costActive: 0, costRest: 0, costAttached: 0,
    donDeckCount: 10, mulliganDone: false,
  });
  return { proto: "MsgGameState", roomId: "entry-verification", tick: 1,
    my: player("入场验证玩家"), opponent: player("入场验证对手"), viewerKind: "player",
    phase: "Main", currentTurn: false, turnCount: 0, firstPlayer: -1, firstPlayerChosen: false,
    openingStage: "NotStarted", isGameOver: false, lastAction: "Resync", matchKind: "CasualWild",
    openingPreparationDeadlineUtc: new Date(Date.now() + 30_000).toISOString(),
  };
}

/** 使用真实大厅、WebSocket 消息处理和路由，模拟入场失败并确认回到原牌桌。 */
export async function verifyGameEntry(page, baseUrl, viewport) {
  for (const mode of ["storage-failure", "missing-start", "route-stall"]) {
    const current = await page.context().newPage();
    const errors = [];
    const sockets = [];
    let matched = false;
    let requests = 0;
    const submitted = [];
    let prepared = 0;
    let queueChecks = 0;
    const resources = [];
    current.on("request", request => resources.push(new URL(request.url()).pathname));
    let blockedRoute = false;
    let reloaded = false;
    let releaseRoute;
    const routeWait = new Promise(resolve => { releaseRoute = resolve; });
    current.on("pageerror", error => errors.push(error.message));
    if (mode === "storage-failure") await current.addInitScript(() => {
      // 缺少派生图时，首页多档图片回退可能占满默认的 250 条记录，挤掉后续对局卡集请求。
      performance.setResourceTimingBufferSize(2048);
      // 本场景验证演出中的准备与打断；共享上下文里的其他用例可能刚关闭了特效。
      const read = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key) {
        if (this === localStorage && key === "grandumi_settings") return null;
        return read.call(this, key);
      };
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === "myDeck") throw new DOMException("模拟会话存储已满", "QuotaExceededError");
        return original.call(this, key, value);
      };
    });
    if (mode === "route-stall") await current.route("**/game*", async route => {
      if (route.request().headers().rsc === "1" && !reloaded) {
        blockedRoute = true;
        await routeWait;
        await route.abort().catch(() => {});
      } else {
        if (route.request().isNavigationRequest()) {
          reloaded = true;
          releaseRoute();
        }
        await route.continue();
      }
    });
    await current.routeWebSocket("**", socket => {
      sockets.push(socket);
      socket.onMessage(data => {
        const message = JSON.parse(String(data));
        if (message.proto === "MsgSecret") {
          socket.send(JSON.stringify({ proto: "MsgSecret", result: true }));
          socket.send(JSON.stringify({ proto: "MsgLogin", result: true, account: "entry-fixture",
            name: "入场验证玩家", selectedDeckName: "验证卡组", decks: [{ name: "验证卡组", leader: "OP15-001",
              cards: Array(50).fill("OP15-003") }], authToken: "entry-fixture-token" }));
          if (matched) setTimeout(() => socket.send(JSON.stringify(snapshot())), 200);
        } else if (message.proto === "MsgPing") socket.send(JSON.stringify(message));
        else if (message.proto === "MsgEnterMatch") submitted.push(message);
        else if (message.proto === "MsgGamePrepared") prepared++;
        else if (message.proto === "MsgRequestState" && message.checkMatchQueue) {
          queueChecks++;
          socket.send(JSON.stringify({ proto: "MsgEnterMatch", result: true, queueStatusReply: true }));
        } else if (message.proto === "MsgRequestState") {
          requests++;
          socket.send(JSON.stringify(snapshot()));
        }
      });
    });
    try {
      await current.goto(`${baseUrl}/home`, { waitUntil: "domcontentloaded" });
      await current.getByRole("heading", { name: "对战大厅", exact: true }).waitFor({ state: "visible" });
      matched = true;
      const send = value => sockets.at(-1).send(JSON.stringify(value));
      if (mode === "storage-failure") {
        if (viewport.width >= 1200) {
          const social = current.getByRole("complementary", { name: "好友与聊天" });
          await social.waitFor();
          const [mainBox, socialBox] = await Promise.all([current.getByRole("main").boundingBox(), social.boundingBox()]);
          assert.ok(mainBox && socialBox && mainBox.x + mainBox.width <= socialBox.x + 1,
            "桌面好友栏应留出独立宽度，不能遮挡大厅控件");
        }
        const modes = current.getByRole("group", { name: "对战模式", exact: true });
        const modeIds = await modes.locator("button[data-mode]").evaluateAll(buttons => buttons.map(button => button.dataset.mode));
        assert.deepEqual(modeIds, ["ranked", "casual", "friend", "expansion", "practice", "hex"]);
        await modes.getByRole("button", { name: /^海克斯模式/ }).click();
        await current.getByRole("button", { name: "匹配规则", exact: true }).click();
        let rules = current.getByRole("dialog", { name: /^匹配规则/ });
        await rules.getByText(/海克斯使用全卡池，关闭禁卡表/).waitFor();
        await rules.getByRole("button", { name: "关闭", exact: true }).click();
        await rules.waitFor({ state: "hidden" });
        await modes.getByRole("button", { name: /^单人练习模式/ }).click();
        await current.getByRole("button", { name: "单人练习说明", exact: true }).click();
        rules = current.getByRole("dialog", { name: "单人练习说明", exact: true });
        await rules.getByText(/由你控制双方/).waitFor();
        await rules.getByRole("button", { name: "关闭", exact: true }).click();
        await rules.waitFor({ state: "hidden" });
        await modes.getByRole("button", { name: /^好友模式/ }).click();
        await current.getByRole("button", { name: "好友房规则", exact: true }).click();
        rules = current.getByRole("dialog", { name: /^好友房规则/ });
        const banList = rules.getByRole("checkbox", { name: "创建房间时应用禁卡表" });
        const applied = await banList.isChecked();
        await banList.setChecked(!applied);
        await rules.getByRole("button", { name: "取消", exact: true }).click();
        await rules.waitFor({ state: "hidden" });
        const friendSettings = current.getByRole("region", { name: "对战设置" });
        assert.equal(await friendSettings.getByRole("checkbox", { name: "创建房间时应用禁卡表" }).isChecked(), !applied);
        await modes.getByRole("button", { name: /^休闲模式/ }).click();

        send({ proto: "MsgLeaderIntroQuotes", revision: 2, quotes: { "OP15-001": "新世界，就从这场对局开始！" } });
        send({ proto: "MsgLeaderIntroQuotes", revision: 1, quotes: {} });
        const environment = (name, allowedSets = [], bannedCards = []) => ({ name, allowedSets, bannedCards });
        const queues = { ranked: environment("常规排位"), rankedWild: environment("超限排位"),
          casualStandard: environment("常规休闲"), casual: environment("超限休闲") };
        send({ proto: "MsgMatchEnvironment", revision: 1, queues });
        await current.getByText("当前环境 常规休闲", { exact: true }).waitFor();
        send({ proto: "MsgMatchEnvironment", revision: 2, queues: { ...queues,
          ranked: environment("周末排位"), casualStandard: environment("周末休闲", ["OP15"], ["OP15-002"]) } });
        await current.getByText("当前环境 周末休闲", { exact: true }).click();
        await current.getByText("OP15-002", { exact: true }).waitFor();
        send({ proto: "MsgMatchEnvironment", revision: 1, queues });
        await current.getByRole("button", { name: /^排位模式/ }).click();
        await current.getByText("当前环境 周末排位", { exact: true }).waitFor();
        await current.getByRole("button", { name: /^休闲模式/ }).click();
        await current.getByText("当前环境 周末休闲", { exact: true }).waitFor();
        const start = current.getByRole("button", { name: /^开始.*匹配$/ });
        await start.evaluate(button => { button.click(); button.click(); });
        await current.getByText("正在提交匹配…", { exact: true }).waitFor();
        await current.getByText(/^正在寻找.*对手/).waitFor();
        assert.equal(submitted.length, 1, "连续触摸只能提交一次");
        assert.equal(queueChecks, 1, "回执丢失后应核对原队列");
        if (viewport.width < 600) {
          const covers = resources.filter(url => url.includes("/volume-art-hd/"));
          assert.ok(covers.length > 0 && covers.every(url => /\/(480|640)\//.test(url)), "手机仅取小图");
        }
      } else send({ proto: "MsgEnterMatch", result: true, queueKind: "casual" });
      send({ proto: "MsgMatchFound", queueKind: "casual", opponentName: "入场验证对手" });
      await current.getByText("正在进入牌桌…", { exact: true }).waitFor({ state: "visible" });
      if (mode !== "missing-start") {
        send({ proto: "MsgGameStart", MainDeck: "OP15-001" });
        send(snapshot());
      }
      await current.waitForURL(`${baseUrl}/game`, { timeout: 30_000 });
      await current.locator(".layout-preview-route").waitFor({ state: "visible", timeout: 15_000 });
      await current.locator('[data-player-name-text]:visible').filter({ hasText: "入场验证对手" })
        .first().waitFor({ state: "visible", timeout: 15_000 });
      if (viewport.width < 600) await current.locator('[data-layout-preview="mobile-portrait"][data-layout-rotated="false"]').waitFor();
      const layout = await current.locator(".layout-preview-route").evaluate(element => {
        const box = element.getBoundingClientRect();
        return { x: box.x, y: box.y, right: box.right, bottom: box.bottom };
      });
      assert.ok(layout.x >= -1 && layout.y >= -1 && layout.right <= viewport.width + 1
        && layout.bottom <= viewport.height + 1, `${mode} 的牌桌超出视口：${JSON.stringify(layout)}`);
      if (mode === "missing-start") assert.ok(requests >= 1, "开局消息缺失后未补取房间状态。");
      if (mode === "route-stall") {
        assert.ok(blockedRoute, "未实际阻断客户端路由请求。");
        assert.ok(sockets.length >= 2, "路由停滞后没有通过整页加载恢复对局。");
      }
      assert.deepEqual(errors, [], `${mode} 入场出现浏览器异常。`);
      if (mode === "storage-failure") {
        const opening = current.getByRole("dialog", { name: "开场领航对决动画" });
        await opening.locator("blockquote", { hasText: "新世界，就从这场对局开始！" }).first().waitFor();
        const deadline = Date.now() + 4000;
        while (!prepared && Date.now() < deadline) await current.waitForTimeout(20);
        assert.equal(prepared, 1, "演出中资料齐备即应发送一次准备");
        assert.ok(await current.getByRole("dialog", { name: "开场领航对决动画" }).isVisible());
        send({ ...snapshot(), tick: 2, openingPreparationDeadlineUtc: null, canChooseFirstPlayer: true,
          startingDiceRolls: [{ my: 2, opponent: 2, tie: true }, { my: 6, opponent: 1, tie: false }],
          diceWinnerIsMe: true, startingPlayerChoiceDeadlineUtc: new Date(Date.now() + 60000).toISOString() });
        await current.getByRole("button", { name: "选择先手" }).click({ timeout: 1500 });
        assert.equal(await current.getByRole("dialog", { name: "开场领航对决动画" }).count(), 0);
        const later = snapshot();
        later.opponent.fieldCards = [{ id: "mobile-field", number: "ST02-004" }];
        send({ ...later, tick: 3, openingPreparationDeadlineUtc: null, firstPlayerChosen: true,
          pendingPrompt: { promptId: "mobile-choice", kind: "SelectCards", text: "选择卡牌", validChoices: ["candidate"],
            minChoose: 1, maxChoose: 1, extra: { choiceCards: [{ id: "candidate", number: "EB01-001" }] } } });
        await current.waitForFunction(() => ["ST02", "EB01"].every(set =>
          performance.getEntriesByType("resource").some(item => item.name.includes("/data/" + set + ".json"))));
        await current.waitForTimeout(2100);
        assert.ok(!resources.includes("/data/allCards.json"), "对局期间只按需加载卡集");
      }
      if (process.env.GRANDUMI_TEST_TEMP_ROOT) {
        await current.waitForTimeout(800);
        await current.screenshot({
          path: path.join(process.env.GRANDUMI_TEST_TEMP_ROOT, `game-entry-${mode}-${viewport.width}.png`),
        });
      }
    } catch (error) {
      if (process.env.GRANDUMI_TEST_TEMP_ROOT) await current.screenshot({
        path: path.join(process.env.GRANDUMI_TEST_TEMP_ROOT, `game-entry-failed-${mode}-${viewport.width}.png`),
      }).catch(() => {});
      throw new Error(`${mode} 入场验证失败，连接数 ${sockets.length}、补取状态 ${requests} 次、路径 ${current.url()}，浏览器异常：${errors.join("；")}；${error.message}`, { cause: error });
    } finally {
      releaseRoute();
      await current.close();
    }
  }
  await page.close();
}
