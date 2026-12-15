// 仅访问回环上的隔离实验网关。运行时应没有其他客户端。
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

const port = Number(process.argv[2] || 18600);
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65527, "实验端口无效");
const base = "http://127.0.0.1:" + port;
const get = path => fetch(base + path, { signal: AbortSignal.timeout(4000), redirect: "error" });
assert.equal((await (await get("/lab")).json()).protocol, "grandumi-shard-lab-v1", "需要独立实验实例");
async function stats() {
  const text = await (await get("/metrics")).text();
  return Object.fromEntries([...text.matchAll(/^([a-z_]+) (\d+)$/gm)].map(m => [m[1], Number(m[2])]));
}

const before = await stats();
assert.equal(before.grandumi_connections, 0, "实验实例非空");
assert.equal(before.grandumi_rooms, 0, "仍有实验对局");

async function open() {
  const socket = new WebSocket(base.replace("http:", "ws:") + "/ws");
  socket.onerror = () => {};
  const events = [];
  socket.onmessage = e => events.push(JSON.parse(e.data));
  const send = data => socket.send(JSON.stringify(data));
  const until = async predicate => {
    const start = performance.now();
    while (!predicate()) {
      if (performance.now() - start > 5000) throw new Error("等待实验回包超时");
      await delay(10);
    }
  };
  await until(() => socket.readyState === WebSocket.OPEN);
  send({ proto: "MsgSecret", vesion: "0.999", supportsStateDelta: true });
  await until(() => events.length);
  assert.equal(events.shift().stateDeltaEnabled, true, "未协商增量");
  return { events, socket, send, until };
}

const login = { proto: "MsgLogin", account: "soak_localprobe_0", intent: "signIn" };
const one = await open();
let two;
try {
  for (let i = 0; i < 7; i++) one.send(i % 2 ? { id: String(i), proto: "MsgPing" } : { proto: "MsgPing", id: String(i) });
  one.send({ ...login, password: "invalid" });
  await one.until(() => one.events.some(m => m.proto === "MsgLogin"));
  assert.equal(one.events.pop().result, false, "错误密码被接受");
  assert.deepEqual(one.events.splice(0).map(m => m.id), ["0", "1", "2", "3", "4", "5"], "两种心跳路径应共享限频");
  one.send({ ...login, password: "load-test" });
  await one.until(() => one.events.length);
  const auth = one.events.shift();
  assert.ok(auth.result && auth.authToken, "登录失败");
  one.send({ proto: "MsgSpectateRoom", roomId: "not-a-room", viewPlayerIndex: 0 });
  await one.until(() => one.events.length);
  assert.equal(one.events.shift().result, false, "错误房间不应被路由");
  two = await open();
  two.send({ ...login, resume: true, authToken: auth.authToken });
  await two.until(() => two.events.length && one.socket.readyState === WebSocket.CLOSED);
  assert.equal(two.events.shift().result, true, "令牌重连失败");
  two.send({ proto: "MsgLobbyActivity" });
  await two.until(() => two.events.length);
  assert.equal(two.events.shift().modes.casual.rooms, 0, "大厅统计与房间目录不一致");
  const current = await stats();
  assert.equal(current.shard_lab_online, 1, "旧会话清理影响了新会话");
  assert.equal(current.shard_lab_upstreams, before.shard_lab_upstreams, "大厅请求不应连接游戏进程");
} finally {
  one.socket.close();
  two?.socket.close();
}
await one.until(asyncClosed);
function asyncClosed() { return !two || two.socket.readyState === WebSocket.CLOSED; }
await delay(200);
const after = await stats();
assert.equal(after.grandumi_connections, 0, "连接未清空");
assert.equal(after.shard_lab_online, 0, "账号占位未释放");
assert.equal(after.shard_lab_failures, before.shard_lab_failures, "出现网关异常");
console.log("网关验证通过，覆盖身份校验、心跳限频、未知房间、会话接管、大厅分流和清理。");
