import assert from "node:assert/strict";
import path from "node:path";

/** 通过真实对局页与WebSocket回包检查贴咚后的连续攻击操作。 */
export async function verifyDonAttack(page, baseUrl, viewport, lifecycle = false) {
  // 专项检查按钮和请求链，关闭演出以免回合横幅遮住截图。
  await page.addInitScript((confirmAttachDon) => localStorage.setItem("grandumi_settings", JSON.stringify({
    confirmAttachDon, animationSpeed: "off", visualEffectsEnabled: false, visualEffectsDefaultsVersion: 1,
  })), lifecycle);
  const player = (id) => ({ name: "贴咚验证玩家", cardBackId: "classic", spriteMap: {},
    leaderId: id, leaderNumber: "OP01-001", leaderPower: 5000, leaderAttachedDon: 0,
    leaderCanAttack: true, leaderTapped: false, leaderGainedKeywords: [],
    handCardIds: [], handCardNumbers: [], handCardCosts: [], handCardCounters: [], handCardCanPlay: [], handCount: 0,
    fieldCards: [], stages: [], trashNumbers: [], lifeNumbers: [], lifeFaceUp: [],
    deckCount: 30, lifeCount: 4, costActive: 4, costRest: 0, costAttached: 0, donDeckCount: 6, mulliganDone: true });
  const character = { id: "don-character", number: "OP01-016", isTapped: false,
    powerCurrent: 2000, cost: 1, attachedDon: 0, gainedKeywords: [], effectsNullified: false,
    turnPlayed: 1, canAttack: true, canActivateEffect: false, oncePerTurnEffectAvailable: false };
  const state = { proto: "MsgGameState", roomId: "don-attack-verification", tick: 1,
    my: { ...player("don-leader"), fieldCards: [{ ...character }] }, opponent: player("don-opponent"),
    viewerKind: "player", phase: "Main", currentTurn: true, turnCount: 3,
    firstPlayer: 0, firstPlayerChosen: true, openingStage: "Completed", mulliganBothDone: true,
    isGameOver: false, matchKind: "CasualStandard", pendingPrompt: null, battle: null };
  let socket;
  // 模拟较慢的首份快照，让竖屏牌桌先以空玩家数据挂载。
  let awaitingFirstState = !lifecycle && viewport.width < 600;
  const actions = [];
  const errors = [];
  const send = (lastAction, requestId) => socket.send(JSON.stringify({ ...state, tick: ++state.tick, lastAction, requestId }));
  page.on("pageerror", (error) => errors.push(error.message));
  await page.routeWebSocket("**/ws", (connection) => {
    socket = connection;
    connection.onMessage((raw) => {
      const message = JSON.parse(String(raw));
      if (message.proto === "MsgSecret") {
        connection.send(JSON.stringify({ proto: "MsgSecret", result: true }));
        connection.send(JSON.stringify({ proto: "MsgLogin", result: true, account: "don-fixture",
          name: "贴咚验证玩家", selectedDeckName: lifecycle ? "验证卡组" : undefined,
          decks: lifecycle ? [{name:"验证卡组",leader:"OP15-001",cards:Array(50).fill("OP15-003")}] : [], authToken: "don-fixture-token" }));
      } else if (message.proto === "MsgPing") connection.send(JSON.stringify(message));
      else if (message.proto === "MsgRequestState" && !awaitingFirstState) send("RequestState");
      else if (lifecycle && (message.proto === "MsgGameAction" || message.proto === "MsgBugReport" || message.proto === "MsgEnterBotMatch")) actions.push(message);
      else if (message.proto === "MsgGameAction" && message.action === "AttachDon") {
        actions.push(message);
        const { count, targetId } = message.data;
        state.my.costActive -= count;
        state.my.costAttached += count;
        if (targetId === "leader" || targetId === state.my.leaderId) {
          state.my.leaderAttachedDon += count;
          state.my.leaderPower += count * 1000;
        } else {
          state.my.fieldCards[0].attachedDon += count;
          state.my.fieldCards[0].powerCurrent += count * 1000;
        }
        Object.assign(state, { canUndoAttachDon: true, undoAttachDonOperationId: "don-undo",
          undoAttachDonCount: count, undoAttachDonDepth: 1 });
        send("AttachDon", message.requestId);
      } else if (message.proto === "MsgGameAction" && ["Attack", "PlayCard", "PlayCounter"].includes(message.action)) {
        actions.push(message);
        state.canUndoAttachDon = false;
        send(message.action, message.requestId);
      }
    });
  });
  const checkButton = async (button) => {
    await button.scrollIntoViewIfNeeded();
    await page.waitForFunction((element) => {
      const rect = element.getBoundingClientRect();
      return !element.disabled && element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    }, await button.elementHandle(), { timeout: 5000 });
    const box = await button.boundingBox();
    assert.ok(box && box.width >= 44 && box.height >= 44 && box.x >= -1 && box.y >= -1
      && box.x + box.width <= viewport.width + 1 && box.y + box.height <= viewport.height + 1,
    `贴咚后操作按钮越界或触控区不足：${JSON.stringify(box)}`);
    assert.ok(await button.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    }), "贴咚后操作按钮被聊天等常驻控件遮挡");
  };
  try {
    await page.goto(`${baseUrl}/home`, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "对战大厅", exact: true }).waitFor();
    if (lifecycle) {
      await page.locator('button[data-mode="practice"]').click();
      await page.getByRole("button",{name:"AI 对战",exact:true}).click();
      const startAI = page.getByRole("button", { name: "开始 AI 对战", exact: true });
      const box = await startAI.boundingBox();
      assert.ok(box && box.y >= 0 && box.y + box.height <= viewport.height && box.height >= 44, "AI 开局按钮应在首屏完整可见");
      await page.locator("summary").filter({ hasText: "更多设置" }).click();
      const timer = page.getByRole("checkbox",{name:"启用对局计时"});
      assert.equal(await timer.isChecked(), false);
      await page.getByRole("button",{name:"专家",exact:true}).click();
      assert.ok(await timer.isChecked() && await timer.isDisabled());
      await page.getByRole("button",{name:"开始 AI 对战",exact:true}).click();
      for (let retry=0;retry<40 && !actions.length;retry++) await page.waitForTimeout(50);
      assert.equal(actions[0]?.difficulty,"expert");
      assert.ok(actions[0].timed);
    }
    socket.send(JSON.stringify({ proto: "MsgMatchFound", queueKind: "casual", opponentName: "贴咚验证对手" }));
    socket.send(JSON.stringify({ proto: "MsgGameStart", MainDeck: "OP01-001" }));
    if (awaitingFirstState) {
      await page.locator("[data-portrait-board]").waitFor();
      await page.waitForFunction(() => !document.querySelector('[data-portrait-board] [data-zone="hand"]'));
      awaitingFirstState = false;
    }
    send("GameStart");
    await page.waitForURL(`${baseUrl}/game`);
    if (viewport.width < 600) await page.locator('[data-layout-preview="mobile-portrait"][data-layout-rotated="false"]').waitFor();
    if (lifecycle) {
      await verifyPendingAndDialogs(page, viewport, state, send, socket, actions);
      assert.deepEqual(errors, []);
      console.log("人机开局、操作回执和弹窗边界通过", viewport.width);
      return;
    }
    if (viewport.width < 600) await verifyPortraitBoard(page, viewport, state, character, send, checkButton);
    for (const target of ["don-leader", "don-character"]) {
      actions.length = 0;
      state.my = { ...player("don-leader"), fieldCards: [{ ...character }] };
      state.canUndoAttachDon = false;
      send("RequestState");
      await page.locator(`[data-battle-card-id="${target}"]`).click();
      const attack = page.getByRole("button", { name: "攻击", exact: true });
      await attack.waitFor();
      if (viewport.width < 600) {
        const picker = page.getByRole("button", { name: "贴咚", exact: true });
        await checkButton(picker);
        await picker.click();
      }
      const attach = page.locator('button[title="赋予 1 张咚!!"]');
      if (viewport.width < 600) await checkButton(attach);
      await attach.click();
      const undo = page.getByRole("button", { name: "撤回贴咚", exact: true });
      await undo.waitFor();
      await attack.waitFor();
      await checkButton(attack);
      await checkButton(undo);
      await page.screenshot({ path: path.join(process.env.GRANDUMI_TEST_TEMP_ROOT,
        `don-attack-${target}-${viewport.width}.png`) });
      await attack.click();
      await page.locator('[data-battle-card-id="don-opponent"]').click();
      await page.waitForFunction(() => document.querySelector('[data-game-context-actions]')
        && ![...document.querySelectorAll('button')].some((button) => button.textContent.trim() === "取消攻击"));
      const declared = actions.find((message) => message.action === "Attack");
      assert.equal(declared?.data.attackerId, target, "贴咚后攻击必须使用原选中的实例");
    }
    // 万雷反馈未包含实际出牌请求；核对零费双用途事件的主要确认链可以提交。
    state.my.handCardIds = ["don-event"];
    state.my.handCardNumbers = ["OP15-078"];
    state.my.handCardCosts = [0]; state.my.handCardCounters = [0];
    state.my.handCardCanPlay = [true]; state.my.handCount = 1;
    send("RequestState");
    await page.locator('[data-hand-order-id="don-event"]').click();
    await page.getByRole("button", { name: "出牌", exact: true }).click();
    const confirm = page.getByRole("button", { name: "确认打出", exact: true });
    await confirm.waitFor();
    await checkButton(page.getByRole("button", { name: "取消", exact: true }));
    await checkButton(confirm);
    await page.screenshot({ path: path.join(process.env.GRANDUMI_TEST_TEMP_ROOT, `event-main-confirm-${viewport.width}.png`) });
    await confirm.click();
    await confirm.waitFor({ state: "hidden" });
    assert.ok(actions.some((message) => message.action === "PlayCard" && message.data.handIndex === 0));
    state.phase = "Counter"; state.currentTurn = false;
    state.battle = { attackerPlayer: 1, attackerCardId: "don-opponent", targetIsLeader: true,
      targetCardId: null, blockerCardId: null, attackerBonus: 0, defenderBonus: 0 };
    send("Attack");
    await page.locator('[data-hand-order-id="don-event"]').click();
    await page.getByText("确认使用反击事件", { exact: true }).waitFor();
    await checkButton(confirm);
    await checkButton(page.getByRole("button", { name: "取消", exact: true }));
    await page.screenshot({ path: path.join(process.env.GRANDUMI_TEST_TEMP_ROOT, `event-counter-confirm-${viewport.width}.png`) });
    await confirm.click();
    await confirm.waitFor({ state: "hidden" });
    assert.ok(actions.some((message) => message.action === "PlayCounter" && message.data.handIndex === 0));
    // 生命费用由服务端统一判断，空生命和确认期间费用失效均不能提交反击事件。
    actions.length = 0;
    state.my.handCardNumbers = ["OP18-020"];
    state.my.handCardCosts = [1]; state.my.handCardCanCounter = [false];
    state.my.costActive = 1; state.my.lifeCount = 0;
    send("RequestState");
    const lifeEvent = page.locator('[data-hand-order-id="don-event"]');
    const waitPlayable = (expected) => page.waitForFunction((allowed) => {
      const card = document.querySelector('[data-hand-order-id="don-event"]');
      return card && card.classList.contains("ring-amber-400") === allowed;
    }, expected);
    await waitPlayable(false);
    await lifeEvent.click();
    assert.equal(await page.getByText("确认使用反击事件", { exact: true }).isVisible(), false,
      "无法支付生命费用时不得打开反击确认");
    assert.equal(actions.length, 0);
    state.my.handCardCanCounter = [true]; state.my.lifeCount = 1;
    send("RequestState"); await waitPlayable(true);
    await lifeEvent.click(); await confirm.waitFor();
    await checkButton(confirm);
    state.my.handCardCanCounter = [false]; state.my.lifeCount = 0;
    send("RequestState"); await waitPlayable(false);
    await confirm.click(); await confirm.waitFor({ state: "hidden" });
    assert.equal(actions.length, 0, "确认期间费用失效不能继续提交反击");
    state.my.handCardCanCounter = [true]; state.my.lifeCount = 2;
    send("RequestState"); await waitPlayable(true);
    await lifeEvent.click(); await confirm.waitFor();
    await checkButton(confirm);
    await checkButton(page.getByRole("button", { name: "取消", exact: true }));
    await page.screenshot({ path: path.join(process.env.GRANDUMI_TEST_TEMP_ROOT, `life-counter-${viewport.width}.png`) });
    await confirm.click(); await confirm.waitFor({ state: "hidden" });
    assert.ok(actions.some((message) => message.action === "PlayCounter" && message.data.handIndex === 0));
    assert.deepEqual(errors, []);
    console.log(`贴咚后领袖与角色连续攻击、零费主要及反击事件确认通过：${viewport.width}×${viewport.height}`);
    console.log(`生命费用反击事件可用性及过期确认检查通过：${viewport.width}×${viewport.height}`);
  } catch (error) {
    await page.screenshot({ path: path.join(process.env.GRANDUMI_TEST_TEMP_ROOT, `don-attack-failed-${viewport.width}.png`) });
    throw error;
  } finally {
    await page.close();
  }
}

/** 在卡面上真正触摸滑动，验证滚动范围、点击和牌序，不能用赋值 scrollLeft 代替。 */
async function swipeHandToEdge(page, hand, count, toLast) {
  const ids = () => hand.locator("[data-hand-order-id]").evaluateAll(cards => cards.map(c => c.dataset.handOrderId));
  const before = await ids();
  assert.equal(before.length, count);
  const bounds = await hand.boundingBox();
  const cdp = await page.context().newCDPSession(page);
  try {
    for (let attempt = 0; attempt < 5; attempt++) {
      const point = t => ({
        x: bounds.x + bounds.width * (toLast ? 0.82 - 0.66 * t : 0.16 + 0.66 * t),
        y: bounds.y + bounds.height * 0.56,
      });
      for (let i = 0; i <= 10; i++) {
        await cdp.send("Input.dispatchTouchEvent", { type: i ? "touchMove" : "touchStart", touchPoints: [point(i / 10)] });
        await page.waitForTimeout(20);
      }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.waitForTimeout(250);
      if (await hand.evaluate((el, last) => last ? el.scrollLeft + el.clientWidth >= el.scrollWidth - 1 : el.scrollLeft <= 1, toLast)) break;
    }
  } finally {
    await cdp.detach();
  }
  assert.deepEqual(await ids(), before, "横滑不应改变手牌顺序");
  assert.equal(await hand.locator("[data-selected]").count(), 0, "横滑不得误选手牌");
  const edge = await hand.locator("[data-hand-order-id]").nth(toLast ? count - 1 : 0).boundingBox();
  assert.ok(edge.x >= bounds.x - 1 && edge.x + edge.width <= bounds.x + bounds.width + 1, "横滑后首尾手牌必须完整可见");
}

/** 真实路由同时摆满双方角色，验证牌桌几何位置和常驻控件的实际命中。 */
async function verifyPortraitBoard(page, viewport, state, character, send, checkButton) {
  const board = page.locator("[data-portrait-board]");
  const original = { my: state.my, opponent: state.opponent };
  for (const side of ["my", "opponent"]) {
    const hand = side === "my" ? Array(12).fill("OP01-016") : [];
    state[side] = {
      ...original[side], handCount: side === "my" ? 12 : 7, handCardNumbers: hand,
      handCardIds: hand.map((_, i) => `portrait-hand-${i}`), handCardCanPlay: hand.map(() => true),
      fieldCards: Array.from({ length: 5 }, (_, i) => ({
        ...character, id: `${side}-field-${i}`, isTapped: i % 2 === 1, canActivateEffect: true,
      })),
    };
  }
  const hand = board.locator('[data-zone="hand"][data-zone-side="my"]').first();
  const fullHand = state.my;
  state.my = { ...fullHand, handCount: 9, handCardNumbers: fullHand.handCardNumbers.slice(0, 9),
    handCardIds: fullHand.handCardIds.slice(0, 9), handCardCanPlay: fullHand.handCardCanPlay.slice(0, 9) };
  state.currentTurn = false;
  send("RequestState");
  await hand.locator('[data-hand-order-id="portrait-hand-8"]').waitFor();
  await page.waitForFunction(() => document.querySelector('[data-scroll-hand]')?.scrollWidth > 0);
  await swipeHandToEdge(page, hand, 9, true);
  await swipeHandToEdge(page, hand, 9, false);
  state.my = fullHand;
  state.currentTurn = true;
  send("RequestState");
  const frame = page.locator("[data-layout-preview]");
  await frame.evaluate(element => {
    element.style.setProperty("--layout-safe-top", "32px");
    element.style.setProperty("--layout-safe-bottom", "20px");
  });
  const lastCard = board.locator('[data-battle-card-id="my-field-4"]');
  await lastCard.waitFor();
  await page.waitForFunction(() => {
    const hand = document.querySelector('[data-zone="hand"][data-zone-side="my"]');
    return hand && hand.scrollWidth > hand.clientWidth;
  });
  await page.waitForTimeout(700);
  const layout = await board.evaluate(root => {
    const box = element => element.getBoundingClientRect();
    const rows = [...root.querySelectorAll("[data-portrait-player]")].map(player =>
      [...player.querySelectorAll('[data-zone="field"][data-zone-card-id] [data-card-item]')].map(box));
    return {
      rows,
      hand: box(root.querySelector('[data-zone="hand"][data-zone-side="my"]')),
      actions: box(root.querySelector("[data-game-actions-panel]")),
      dock: box(document.querySelector("[data-game-control-dock]")),
      phase: box(root.querySelector("[data-turn]")),
      opponent: box(root.querySelector('[data-zone="hand"][data-zone-side="opponent"]')),
    };
  });
  assert.ok(layout.opponent.top >= 31 && layout.dock.bottom <= viewport.height - 19, "顶部或底部未避开安全区");
  assert.ok(layout.hand.bottom <= layout.actions.top + 1 && layout.actions.bottom <= layout.dock.top + 1,
    "手牌、出牌区或常驻按钮互相遮挡");
  for (const [side, cards] of layout.rows.entries()) {
    assert.equal(cards.length, 5);
    for (const [i, card] of cards.entries()) {
      assert.ok(card.left >= 0 && card.right <= viewport.width && (!i || cards[i - 1].right < card.left),
        "满场时横置角色越界或与相邻卡重叠");
      assert.ok(side ? card.top >= layout.phase.bottom : card.bottom <= layout.phase.top,
        "角色区不应覆盖阶段条");
    }
  }
  await lastCard.tap();
  for (const name of ["攻击", "启动效果", "贴咚", "结束回合"]) {
    await checkButton(page.getByRole("button", { name, exact: true }));
  }
  await page.getByRole("button", { name: "结束回合", exact: true }).tap();
  await checkButton(page.getByRole("button", { name: "确认结束", exact: true }));
  await page.getByRole("button", { name: "取消", exact: true }).tap();
  await page.getByRole("button", { name: "对战日志", exact: true }).tap();
  await page.getByRole("dialog", { name: "对战日志" }).waitFor();
  await page.getByRole("button", { name: "关闭弹窗" }).tap();
  await page.getByRole("dialog", { name: "对战日志" }).waitFor({ state: "hidden" });
  await swipeHandToEdge(page, hand, 12, true);
  await board.locator('[data-hand-order-id="portrait-hand-11"]').tap();
  await checkButton(page.getByRole("button", { name: "出牌", exact: true }));
  await page.screenshot({ path: path.join(process.env.GRANDUMI_TEST_TEMP_ROOT, `portrait-full-${viewport.width}.png`) });
  await frame.evaluate(element => {
    element.style.removeProperty("--layout-safe-top");
    element.style.removeProperty("--layout-safe-bottom");
  });
  await page.setViewportSize({ width: viewport.height, height: viewport.width });
  await page.locator("[data-desktop-player-mat]").first().waitFor();
  await page.setViewportSize(viewport);
  await lastCard.waitFor();
  await board.locator('[data-hand-order-id="portrait-hand-11"] [data-selected]').waitFor();
  Object.assign(state, original);
  send("RequestState");
  await lastCard.waitFor({ state: "detached" });
}

async function verifyPendingAndDialogs(page, viewport, state, send, socket, actions) {
  const openFeedback = async () => {
    await page.getByRole("button", {name:"打开更多对局工具"}).click();
    await page.getByText("反馈 Bug / 建议", {exact:true}).click();
    await page.locator("[aria-modal=true] textarea").waitFor();
  };
  const close = async () => {
    await page.getByRole("button",{name:"关闭弹窗",exact:true}).click();
    await page.locator("[aria-modal=true] textarea").waitFor({state:"hidden"});
  };
  await openFeedback();
  const text = page.locator("[aria-modal=true] textarea");
  await text.fill("第一条测试反馈");
  await page.locator("[aria-modal=true]").getByRole("button",{name:"发送",exact:true}).click();
  await text.fill("回执之前补写的内容");
  await close();
  await openFeedback();
  const feedback = actions.find(m=>m.proto==="MsgBugReport");
  assert.ok(feedback.requestId);
  socket.send(JSON.stringify({proto:"MsgBugReport",requestId:feedback.requestId,result:true,feedbackId:"fixture"}));
  await page.waitForFunction(() => [...document.querySelectorAll("[aria-modal=true] button")].some(el => el.textContent.trim() === "发送" && !el.disabled), null, {timeout:5000});
  assert.equal(await text.inputValue(),"回执之前补写的内容");
  await text.focus();
  for (const key of ["Tab","Tab","Shift+Tab"]) {
    await page.keyboard.press(key);
    assert.ok(await page.evaluate(()=>!!document.activeElement.closest("[aria-modal=true]")));
  }
  await close();

  const dialog = page.locator('[aria-labelledby="attach-don-confirm-title"]');
  const attach = async () => {
    await page.locator('[data-battle-card-id="don-leader"]').click();
    if (viewport.width < 600) await page.getByRole("button",{name:"贴咚",exact:true}).click();
    await page.locator('button[title="赋予 1 张咚!!"]').click();
    await dialog.waitFor();
  };
  await attach();
  await page.keyboard.press("Tab");
  assert.ok(await page.evaluate(()=>!!document.activeElement.closest("[aria-modal=true]")));
  await dialog.getByRole("button",{name:"确认",exact:true}).click();
  const waiting = page.locator(".cursor-wait.fixed");
  await waiting.waitFor();
  send("PlayerDisconnected");
  await page.waitForTimeout(350);
  assert.ok(await waiting.isVisible(),"无关快照不能解锁已发送的动作");
  send("AttachDon",actions.find(m=>m.action==="AttachDon").requestId);
  await waiting.waitFor({state:"hidden"});
  await attach();
  Object.assign(state,{isGameOver:true,winnerIsMe:true,gameOverReason:"验证结束",currentTurn:false});
  send("GameOver");
  await dialog.waitFor({state:"hidden"});
  assert.equal(actions.filter(m=>m.action==="AttachDon").length,1);
}
