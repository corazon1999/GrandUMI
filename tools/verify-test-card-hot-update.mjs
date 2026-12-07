// 测试服专用。三个经过 prepare 的版本分别为初始版本、单卡修订、同一修订配新版卡图。
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { createHash, randomUUID } from "node:crypto";

const [baseline, rules, mixed] = process.argv.slice(2);
const password = process.env.GRANDUMI_SMOKE_PASSWORD;
if (!/^builtin-[a-f0-9]{40}$|^cc-[a-f0-9]{64}$/.test(baseline ?? "")
    || ![rules, mixed].every(id => /^cc-[a-f0-9]{64}$/.test(id)) || !password)
  throw new Error("需提供三个已登记的版本，并设置测试账号密码 GRANDUMI_SMOKE_PASSWORD");
const host = "https://test.grand-umi.com";
const deck = ["ST01-001", ...Array.from({ length: 50 }, (_, i) => "ST01-" + String(2 + Math.floor(i / 4)).padStart(3, "0"))].join("\n");
const players = [];
const pairs = [];
const remote = promisify(execFile);
async function version() {
  const response = await fetch(host + "/backend/version", { cache: "no-store" });
  assert.ok(response.ok);
  return response.json();
}
async function activate(target, expected) {
  await remote("ssh", ["-o", "BatchMode=yes", "root@154.94.235.179",
    "python3 /opt/grandumi-test/ops/server/test-card-content.py activate " + target + " " + expected], { timeout: 170000 });
  assert.equal((await version()).contentRelease, target);
}

class Player {
  constructor(account) {
    this.account = account;
    this.messages = [];
    this.connection = randomUUID();
    this.ws = new WebSocket("wss://test.grand-umi.com/ws");
    this.ws.addEventListener("message", event => {
      const message = JSON.parse(event.data);
      if (message.proto === "MsgGameState") this.state = message;
      this.messages.push(message);
    });
    this.ws.addEventListener("error", () => {});
    players.push(this);
  }
  send(proto, data = {}) {
    const cursor = this.messages.length;
    this.ws.send(JSON.stringify({ proto, ...data }));
    return cursor;
  }
  async wait(proto, cursor = 0, predicate = () => true) {
    for (let attempt = 0; attempt < 300; attempt++) {
      const messages = this.messages.slice(cursor);
      const match = messages.find(msg => msg.proto === proto && predicate(msg));
      if (match) {
        assert.notEqual(match.result, false, match.logStr ?? match.error ?? proto);
        return match;
      }
      const failure = messages.find(msg => msg.proto === "MsgActionRejected");
      if (failure) throw new Error(this.account + " " + failure.reason);
      if (this.ws.readyState > 1) throw new Error(this.account + " 连接中断");
      await delay(50);
    }
    throw new Error(this.account + " 等待 " + proto + " 超时，最近消息 " + this.messages.slice(-6).map(m => m.proto).join("、"));
  }
  async login() {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("连接超时")), 10000);
      this.ws.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
      this.ws.addEventListener("error", () => { clearTimeout(timer); reject(new Error("连接失败")); }, { once: true });
    });
    await this.wait("MsgSecret", this.send("MsgSecret", { vesion: "0.999", supportsStateDelta: false, supportsOpeningPreparation: false }));
    await this.wait("MsgLogin", this.send("MsgLogin", { account: this.account, password, clientInstanceId: this.connection, intent: "signIn" }));
    this.heartbeat = setInterval(() => {
      if (this.ws.readyState === 1) this.send("MsgPing", { id: randomUUID() });
    }, 8000);
  }
  action(action, data = {}) {
    return this.send("MsgGameAction", { action, data, requestId: randomUUID() });
  }
  snapshot() { return this.wait("MsgGameState", this.send("MsgRequestState")); }
  close() { clearInterval(this.heartbeat); this.ws.close(); }
}

async function openRoom(index, expected) {
  const pair = [new Player("test" + String(index).padStart(2, "0")), new Player("test" + String(index + 1).padStart(2, "0"))];
  const [a, b] = pair;
  pairs.push(pair);
  await Promise.all(pair.map(p => p.login()));
  const created = await a.wait("MsgCreateRoom", a.send("MsgCreateRoom", { deck, deckName: "单卡回归" }));
  await b.wait("MsgJoinRoom", b.send("MsgJoinRoom", { roomCode: created.roomCode, deck, deckName: "单卡回归" }));
  const cursors = pair.map(p => p.send("MsgFriendlyReady", { ready: true }));
  const snapshots = await Promise.all(pair.map((p,i) => p.wait("MsgGameState", cursors[i])));
  for (const s of snapshots) assert.equal(s.contentRelease, expected);
  assert.equal(snapshots[0].roomId, snapshots[1].roomId);
  for (const p of pair) p.send("MsgGamePrepared", { roomId: p.state.roomId });
  return pair;
}

async function openEffect(pair) {
  const [a, b] = pair;
  const chooser = await Promise.any(pair.map(async p => { await p.wait("MsgGameState", 0, s => s.canChooseFirstPlayer); return p; }));
  chooser.action("ChooseFirstPlayer", { goFirst: true });
  await Promise.all(pair.map(p => p.wait("MsgGameState", 0, s => s.firstPlayerChosen)));
  for (const p of pair) p.action("Mulligan", { redraw: false });
  await Promise.all(pair.map(p => p.wait("MsgGameState", 0, s => s.mulliganBothDone && s.phase === "Main")));
  const actor = a.state.currentTurn ? a : b;
  const cursor = actor.action("UseEffect", { sourceId: actor.state.my.leaderId, effectKey: "main" });
  const message = await actor.wait("MsgGameState", cursor, s => s.pendingPrompt?.kind === "OwnLeaderOrCharacter");
  return { actor, prompt: message.pendingPrompt };
}

async function finishEffect({ actor, prompt }, expectedDon) {
  const cursor = actor.send("MsgPromptResponse", { promptId: prompt.promptId, chosen: [actor.state.my.leaderId], requestId: randomUUID() });
  const resolved = await actor.wait("MsgGameState", cursor, s => !s.pendingPrompt && !s.isGameOver
    && s.my.leaderActivatedUsedThisTurn && s.my.leaderAttachedDon === expectedDon);
  console.log(JSON.stringify({ room: resolved.roomId, prompt: prompt.text, leaderAttachedDon: resolved.my.leaderAttachedDon }));
}

async function confirmRoom(pair, id) {
  const states = await Promise.all(pair.map(p => p.snapshot()));
  for (const s of states) { assert.equal(s.contentRelease, id); assert.equal(s.isGameOver, false); }
  console.log(JSON.stringify({ room: states[0].roomId, release: id, rules: states[0].rulesetId, art: states[0].artManifest,
    connections: pair.map(p => p.connection) }));
}

let ownsRehearsal = false;
try {
  assert.equal((await version()).contentRelease, baseline);
  ownsRehearsal = true;
  const a = await openRoom(7, baseline);
  const first = await openEffect(a);
  await activate(rules, baseline);
  await confirmRoom(a, baseline);
  await finishEffect(first, 0);
  const b = await openRoom(9, rules);
  const second = await openEffect(b);
  assert.notEqual(second.prompt.text, first.prompt.text, "新版必须实际执行带修订文字的领袖效果");
  await activate(baseline, rules);
  await finishEffect(second, 1);
  await confirmRoom(b, rules);
  const c = await openRoom(11, baseline);
  const third = await openEffect(c);
  assert.equal(third.prompt.text, first.prompt.text);
  await finishEffect(third, 0);
  await activate(mixed, baseline);
  const d = await openRoom(13, mixed);
  const fourth = await openEffect(d);
  assert.equal(fourth.prompt.text, second.prompt.text);
  assert.notEqual(d[0].state.artManifest, "builtin");
  const art = d[0].state.artManifest;
  const media = await fetch(host + "/card-assets/" + art + ".json");
  assert.ok(media.ok);
  const bytes = Buffer.from(await media.arrayBuffer());
  assert.equal(createHash("sha256").update(bytes).digest("hex"), art);
  const variants = JSON.parse(bytes)["/cards/st01/ST01-001.png"];
  for (const file of Object.values(variants)) {
    const response = await fetch(host + "/card-assets/" + file);
    assert.ok(response.ok);
    assert.equal(createHash("sha256").update(Buffer.from(await response.arrayBuffer())).digest("hex"), file.split(".")[0]);
  }
  await activate(baseline, mixed);
  await finishEffect(fourth, 1);
  await Promise.all([confirmRoom(a, baseline), confirmRoom(b, rules), confirmRoom(c, baseline), confirmRoom(d, mixed)]);
  console.log("四局均在原连接完成操作，卡效提示与卡图摘要符合各自开局版本。");
} finally {
  try {
    const current = (await version()).contentRelease;
    if (ownsRehearsal && (current === rules || current === mixed)) await activate(baseline, current);
  } finally {
    for (const pair of pairs) {
      const p = pair.find(player => player.ws.readyState === 1 && player.state && !player.state.isGameOver);
      if (p) { const cursor = p.action("Surrender"); await p.wait("MsgGameState", cursor, s => s.isGameOver).catch(() => {}); }
      else { for (const player of pair) if (player.ws.readyState === 1) player.send("MsgFriendlyLeave"); }
    }
    for (const player of players) player.close();
  }
}
