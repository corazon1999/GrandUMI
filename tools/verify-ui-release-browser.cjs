// 对三个本地生产构建运行真实浏览器。使用模拟协议会话，可覆盖发布恰好发生在入场和选择中的情况。
const assert = require("node:assert/strict");
const { fork } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { createRequire } = require("node:module");

async function serveBuild(socket) {
  const { prepareRenderer } = require(path.resolve("scripts/ui-server.cjs"));
  const { render } = await prepareRenderer();
  http.createServer((req, res) => render(req, res)).listen(socket, () => process.send("就绪"));
}

function snapshot(name, tick = 1) {
  const player = n => ({
    name: n, cardBackId: "classic", spriteMap: {}, leaderId: n, leaderNumber: "OP15-001",
    leaderPower: 5000, leaderAttachedDon: 0, leaderGainedKeywords: [], handCardIds: [],
    handCardNumbers: [], handCardCosts: [], handCardCounters: [], handCount: 0, fieldCards: [],
    stages: [], trashNumbers: [], lifeNumbers: [], lifeFaceUp: [], deckCount: 50, lifeCount: 0,
    costActive: 0, costRest: 0, costAttached: 0, donDeckCount: 10, mulliganDone: false,
  });
  return { proto: "MsgGameState", roomId: "网页发布验证房间", tick,
    my: player(name), opponent: player("跨版本对手"), viewerKind: "player", phase: "Main",
    currentTurn: false, turnCount: 1, firstPlayer: 0, firstPlayerChosen: true, openingStage: "NotStarted",
    isGameOver: false, lastAction: "Resync", matchKind: "CasualWild" };
}

async function check(directories) {
  assert.equal(directories.length, 3, "参数应为三个不同的完整网页构建目录");
  const versions = directories.map(dir => {
    const file = path.join(dir, ".next", "required-server-files.json");
    const match = /^\/ui\/([0-9a-f]{40})$/.exec(JSON.parse(fs.readFileSync(file)).config.basePath);
    assert.ok(match, "构建必须包含版本路径");
    return match[1];
  });
  assert.equal(new Set(versions).size, 3, "三个构建号必须不同");
  const { gateway } = require(path.join(directories[0], "scripts/ui-server.cjs"));
  const { chromium } = createRequire(path.join(directories[0], "package.json"))("playwright-core");
  const state = fs.mkdtempSync(path.join(process.env.GRANDUMI_TEST_TEMP_ROOT, "ui-browser-"));
  fs.mkdirSync(path.join(state, "available"));
  const errors = [];
  const children = [];
  const sockets = new Map();
  const activate = version => {
    fs.writeFileSync(path.join(state, "active.next"), version);
    fs.renameSync(path.join(state, "active.next"), path.join(state, "active"));
  };
  let entry, browser;
  try {
    for (const [index, version] of versions.entries()) {
      const name = "ui-" + randomUUID();
      const socket = process.platform === "win32" ? "\\\\.\\pipe\\" + name : path.join(state, String(index) + ".sock");
      sockets.set(version, socket);
      const child = fork(__filename, ["worker", socket], { cwd: directories[index] });
      children.push(child);
      await Promise.race([once(child, "message"), once(child, "exit").then(() => { throw Error("网页构建启动失败"); })]);
      fs.writeFileSync(path.join(state, "available", version), "");
    }
    const [a, b, c] = versions;
    const render = (req, res) => {
      const upstream = http.request({ socketPath: sockets.get(a), path: req.url, method: req.method, headers: req.headers }, reply => {
        res.writeHead(reply.statusCode, reply.headers);
        reply.pipe(res);
      });
      upstream.on("error", () => res.destroy());
      req.pipe(upstream);
    };
    entry = http.createServer(gateway({ baseline: a, state, socketFor: id => sockets.get(id), render }));
    entry.listen(0, "127.0.0.1");
    await once(entry, "listening");
    const origin = "http://127.0.0.1:" + entry.address().port;
    browser = await chromium.launch({ executablePath: process.env.GRANDUMI_BROWSER_EXECUTABLE, headless: true });

    async function openTab(name, loggedIn) {
      const page = await browser.newPage({ viewport: { width: 1365, height: 880 } });
      const connections = [];
      const outgoing = [];
      page.on("pageerror", error => errors.push(error.message));
      page.on("response", response => {
        if (response.status() >= 400 && response.url().includes("/_next/static/")) errors.push(response.url());
      });
      await page.routeWebSocket("**", socket => {
        connections.push(socket);
        socket.onMessage(raw => {
          const msg = JSON.parse(String(raw));
          outgoing.push(msg);
          const send = m => socket.send(JSON.stringify(m));
          if (msg.proto === "MsgSecret") {
            send({ proto: "MsgSecret", result: true });
            if (loggedIn) send({ proto: "MsgLogin", result: true, account: name, name, decks: [], authToken: "本地模拟" });
          }
          if (msg.proto === "MsgSecret" && loggedIn && connections.length > 1) {
            setTimeout(() => send(snapshot(name, 5)), 200);
          }
          if (msg.proto === "MsgPing") send(msg);
          if (msg.proto === "MsgRequestState") send(snapshot(name));
        });
      });
      await page.goto(origin + "/home", { waitUntil: "domcontentloaded" });
      if (loggedIn) await page.getByRole("heading", { name: "开始对战", exact: true }).waitFor();
      else await page.getByRole("button", { name: "查看版本详情", exact: true }).waitFor();
      return { page, name, connections, outgoing, send: msg => connections.at(-1).send(JSON.stringify(msg)) };
    }

    activate(a);
    const players = [await openTab("网页玩家甲", true), await openTab("网页玩家乙", true)];
    const guest = await openTab("旧版访客", false);
    for (const tab of players) {
      tab.send({ proto: "MsgEnterMatch", result: true, queueKind: "casual" });
      tab.send({ proto: "MsgMatchFound", queueKind: "casual", opponentName: "跨版本对手" });
    }
    activate(b);
    for (const tab of players) {
      tab.send({ proto: "MsgGameStart", MainDeck: "OP15-001" });
      tab.send(snapshot(tab.name));
      await tab.page.waitForURL(origin + "/ui/" + a + "/game");
      await tab.page.locator("[data-player-name-text]:visible").filter({ hasText: "跨版本对手" }).first().waitFor();
    }
    const second = await openTab("新版访客", false);
    assert.ok(second.page.url().includes(b));
    const selecting = snapshot(players[0].name, 2);
    selecting.pendingPrompt = {
      promptId: "发布前的操作", operationId: "发布前的操作", kind: "Option", text: "保留这次选择",
      validChoices: ["0", "1"], minChoose: 1, maxChoose: 1, extra: { options: ["选择左边", "选择右边"] },
    };
    players[0].send(selecting);
    const choice = players[0].page.getByRole("button", { name: "选择右边" });
    await choice.waitFor();
    activate(c);
    assert.ok((await openTab("第三版访客", false)).page.url().includes(c));
    await guest.page.getByRole("button", { name: "查看版本详情" }).click();
    await guest.page.getByRole("dialog").first().waitFor();
    activate(b);
    assert.ok((await openTab("回退后的访客", false)).page.url().includes(b));
    await choice.click();
    await Promise.all(players.map(async tab => {
      const update = snapshot(tab.name, 3);
      update.opponent.name = "切换后仍能收包";
      tab.send(update);
      await tab.page.locator("[data-player-name-text]:visible").filter({ hasText: update.opponent.name }).first().waitFor();
      assert.equal(tab.connections.length, 1);
      assert.ok(tab.page.url().endsWith("/ui/" + a + "/game"));
    }));
    assert.ok(players[0].outgoing.some(m => m.proto === "MsgPromptResponse" && m.promptId === selecting.pendingPrompt.promptId && m.chosen[0] === "1"));
    const finishing = players[0];
    const end = snapshot(finishing.name, 4);
    end.isGameOver = true;
    end.winnerIsMe = true;
    finishing.send(end);
    await finishing.page.getByRole("button", { name: "返回大厅", exact: true }).click();
    await finishing.page.waitForURL(origin + "/ui/" + a + "/home");
    const upgrade = finishing.page.getByRole("button", { name: "界面已更新，点击使用新版" });
    await upgrade.waitFor();
    // 首次回大厅时可出现现有更新日志窗口，按玩家正常操作关闭。
    if (await finishing.page.getByRole("dialog").count()) await finishing.page.keyboard.press("Escape");
    await upgrade.click();
    await finishing.page.waitForURL(origin + "/ui/" + b + "/home");
    // 主动刷新用于单独验证重连；前面的断言已验证发布期间始终使用首次连接。
    const recovering = players[1];
    await recovering.page.reload({ waitUntil: "domcontentloaded" });
    await recovering.page.waitForURL(origin + "/ui/" + a + "/game");
    await recovering.page.locator("[data-player-name-text]:visible").filter({ hasText: "跨版本对手" }).first().waitFor();
    assert.equal(recovering.connections.length, 2);
    assert.deepEqual(errors, []);
    console.log("三版网页、两次发布、一次回退、原牌桌和原提示响应全部通过，发布期间连接均未重建，结算回厅升级及主动刷新恢复通过。");
  } finally {
    if (browser) await browser.close();
    if (entry) entry.close();
    for (const child of children) child.kill();
    fs.rmSync(state, { recursive: true, force: true });
  }
}

const args = process.argv.slice(2);
const task = args[0] === "worker" ? serveBuild(args[1]) : check(args.map(dir => path.resolve(dir)));
task.catch(error => { console.error(error); process.exitCode = 1; });
