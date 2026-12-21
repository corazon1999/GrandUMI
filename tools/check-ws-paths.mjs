// 只做匿名握手与心跳。每个入口只保持一个连接，不尝试登录或发送对局动作。
import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";
import { setTimeout as wait } from "node:timers/promises";
import { Agent } from "node:https";

const require = createRequire(new URL("../opcgpro-web/package.json", import.meta.url));
const WebSocket = require("next/dist/compiled/ws");
const rounds = Number(process.argv.slice(2).find(arg => !arg.startsWith("--")) ?? 12);
if (!Number.isInteger(rounds) || rounds < 1 || rounds > 720) throw new Error("采样轮数应为 1 至 720 的整数");
const targets = [["test.grand-umi.com", 4]];
if (process.argv.includes("--production")) {
  targets.push(["direct.grand-umi.com", 4], ["grand-umi.com", 4], ["grand-umi.com", 6]);
}

function summary(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return { 数量: sorted.length, 中位数: sorted[Math.ceil(sorted.length / 2) - 1],
    P95: sorted[Math.ceil(sorted.length * .95) - 1], 最大值: sorted.at(-1) };
}

async function measure([host, family]) {
  const route = host + "/IPv" + family;
  const started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);
  const stages = {};
  const pending = new Map();
  const rtts = [], controls = [];
  let sent = 0, closed = null, error = null;
  const agent = new Agent({ family });
  const create = agent.createConnection.bind(agent);
  agent.createConnection = (options, done) => {
    const stream = create(options, done);
    stream.once("lookup", () => { stages.DNS = elapsed(); });
    stream.once("connect", () => { stages.TCP = elapsed(); });
    stream.once("secureConnect", () => { stages.TLS = elapsed(); });
    return stream;
  };
  const socket = new WebSocket("wss://" + host + "/ws", {
    family, agent, perMessageDeflate: false, handshakeTimeout: 12_000,
  });
  function record(id, dest) {
    const at = pending.get(id);
    if (at === undefined) return;
    pending.delete(id);
    const ms = elapsed() - at;
    dest.push(ms);
    if (ms > 1500) console.log(new Date().toISOString(), route, id, ms);
  }
  socket.on("error", e => { error = e.code || "连接错误"; });
  socket.on("close", code => { closed = code; });
  socket.on("open", () => {
    stages.升级 = elapsed();
    socket.send(JSON.stringify({ proto: "MsgSecret", vesion: "0.999", supportsStateDelta: true }));
  });
  socket.on("pong", data => record(data.toString(), controls));
  socket.on("message", data => {
    const msg = JSON.parse(data.toString());
    if (msg.proto === "MsgSecret" && msg.result === true) stages.协议 = elapsed();
    if (msg.proto === "MsgPing") record(msg.id, rtts);
  });
  while (!stages.协议 && closed === null && elapsed() < 15_000) await wait(100);
  console.log(route, "建连累计毫秒", stages, error);
  for (let i = 1; stages.协议 && socket.readyState === WebSocket.OPEN && i <= rounds; i++) {
    const at = elapsed();
    pending.set("ws-" + i, at);
    pending.set("app-" + i, at);
    socket.ping("ws-" + i);
    socket.send(JSON.stringify({ proto: "MsgPing", id: "app-" + i }));
    sent++;
    await wait(5_000);
  }
  if (pending.size && socket.readyState === WebSocket.OPEN) await wait(3_000);
  console.log(JSON.stringify({ 入口: route, 发出: sent, 控制帧毫秒: summary(controls),
    应用心跳毫秒: summary(rtts), 关闭码: closed, 错误: error, 历时毫秒: elapsed() }));
  if (sent !== rounds || rtts.length !== sent || controls.length !== sent || closed !== null) process.exitCode = 1;
  if (socket.readyState === WebSocket.OPEN) socket.close(1000);
  else if (socket.readyState === WebSocket.CONNECTING) socket.terminate();
  agent.destroy();
}

console.log("开始时间", new Date().toISOString());
await Promise.all(targets.map(measure));
