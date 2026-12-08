import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

const [gamePort, adminPort, cardFile] = process.argv.slice(2);
const password = process.env.GRANDUMI_FIXTURE_PLAYER_PASSWORD;
const cookie = process.env.GRANDUMI_FIXTURE_ADMIN_COOKIE;
const origin = "http://127.0.0.1:" + adminPort;
const players = [];
const cards = JSON.parse(await readFile(cardFile, "utf8"));
const leader = cards.find(card => card.number === "OP15-001");
const body = cards.filter(card => card.type !== "领航" &&
  card.color.split("/").some(color => leader.color.split("/").includes(color)));
const main = body.flatMap(card => Array(4).fill(card.number)).slice(0, 50);
assert.equal(main.length, 50);
const deck = [leader.number, ...main].join("\n");

async function connect(account) {
  const socket = new WebSocket("ws://127.0.0.1:" + gamePort + "/ws");
  players.push(socket);
  const messages = [];
  socket.addEventListener("message", ({ data }) => messages.push(JSON.parse(data)));
  const send = (proto, fields = {}) => socket.send(JSON.stringify({ proto, ...fields }));
  async function expect(proto) {
    for (let attempt = 0; attempt < 240; attempt++) {
      const index = messages.findIndex(message => message.proto === proto);
      if (index >= 0) return messages.splice(index, 1)[0];
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    throw new Error("未收到配置同步测试所需回包 " + proto);
  }
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", () => reject(new Error("无法连接隔离游戏服")), { once: true });
  });
  send("MsgSecret");
  assert.equal((await expect("MsgSecret")).result, true);
  send("MsgLogin", { account, password, intent: "signIn" });
  assert.equal((await expect("MsgLogin")).result, true);
  return { send, expect };
}

async function publish(queue, name, allowedSets, bannedCards, revision, expectedStatus = 200) {
  const response = await fetch(origin + "/api/work/match-environment", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-GrandUMI-Admin": "1", Origin: origin, Cookie: cookie },
    body: JSON.stringify({ queue, name, allowedSets, bannedCards, expectedRevision: revision,
      nodeId: "admin-maintenance-fixture", requestId: randomUUID() }),
  });
  const payload = await response.json();
  assert.equal(response.status, expectedStatus, JSON.stringify(payload));
  return payload;
}

async function publishQuote(quote, expectedRevision, expectedStatus = 200) {
  const response = await fetch(origin + "/api/work/leader-intro-quotes", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-GrandUMI-Admin": "1", Origin: origin, Cookie: cookie },
    body: JSON.stringify({ number: leader.number, quote, expectedRevision,
      nodeId: "admin-maintenance-fixture", requestId: randomUUID() }),
  });
  const payload = await response.json();
  assert.equal(response.status, expectedStatus, JSON.stringify(payload));
  return payload;
}

try {
  const first = await connect("sail_021");
  assert.equal((await first.expect("MsgMatchEnvironment")).revision, 0);
  assert.deepEqual(await first.expect("MsgLeaderIntroQuotes"), { proto: "MsgLeaderIntroQuotes", revision: 0, quotes: {} });
  const quote = "下一回合，该我们出场了！";
  const publishedQuote = await publishQuote(quote, 0);
  assert.equal(publishedQuote.leaders.find(entry => entry.number === leader.number).quote, quote);
  const quoteMessage = { proto: "MsgLeaderIntroQuotes", revision: 1, quotes: { [leader.number]: quote } };
  assert.deepEqual(await first.expect("MsgLeaderIntroQuotes"), quoteMessage);
  await publishQuote("旧版本不得覆盖", 0, 409);
  first.send("MsgEnterMatch", { queueKind: "casualStandard", deck });
  const queued = await first.expect("MsgEnterMatch");
  assert.equal(queued.result, true, queued.logStr);

  await publish("casualStandard", "休闲新卡环境", ["op18"], [], 0);
  const casual = await first.expect("MsgMatchEnvironment");
  assert.equal(casual.revision, 1);
  assert.deepEqual(casual.queues.casualStandard.allowedSets, ["OP18"]);
  assert.equal(casual.queues.ranked.name, "标准排位");
  const cancelled = await first.expect("MsgEnterMatch");
  assert.equal(cancelled.result, false);
  assert.match(cancelled.logStr, /休闲新卡环境.*OP15/);

  await publish("ranked", "排位验证环境", [], [leader.number], 1);
  const ranked = await first.expect("MsgMatchEnvironment");
  assert.equal(ranked.revision, 2);
  assert.deepEqual(ranked.queues.ranked.bannedCards, [leader.number]);
  assert.equal(ranked.queues.casualStandard.name, "休闲新卡环境");
  await publish("ranked", "旧版本不得覆盖", [], [], 1, 409);

  first.send("MsgEnterMatch", { queueKind: "casualStandard", deck });
  const blocked = await first.expect("MsgEnterMatch");
  assert.equal(blocked.result, false);
  assert.match(blocked.logStr, /休闲新卡环境/);

  const second = await connect("sail_078");
  assert.equal((await second.expect("MsgMatchEnvironment")).revision, 2);
  assert.deepEqual(await second.expect("MsgLeaderIntroQuotes"), quoteMessage);
  first.send("MsgEnterMatch", { queueKind: "casual", deck });
  second.send("MsgEnterMatch", { queueKind: "casual", deck });
  assert.equal((await first.expect("MsgEnterMatch")).result, true);
  assert.equal((await second.expect("MsgEnterMatch")).result, true);
  await first.expect("MsgMatchFound");
  await second.expect("MsgMatchFound");
  const room = await first.expect("MsgGameState");

  await publish("casual", "超限新规则", [], [leader.number], 2);
  assert.equal((await first.expect("MsgMatchEnvironment")).revision, 3);
  await publishQuote("", 1);
  assert.deepEqual(await first.expect("MsgLeaderIntroQuotes"), { proto: "MsgLeaderIntroQuotes", revision: 2, quotes: {} });
  assert.deepEqual(await second.expect("MsgLeaderIntroQuotes"), { proto: "MsgLeaderIntroQuotes", revision: 2, quotes: {} });
  first.send("MsgRequestState");
  assert.equal((await first.expect("MsgGameState")).roomId, room.roomId);
  console.log("通过：排位和休闲独立配置、实时推送、重登读取、无效排队退出和已成立对局保留。");
  console.log("通过：领航台词实时发布、新登录读取、版本冲突及对局中恢复默认。");
} finally {
  for (const socket of players) socket.close();
}
