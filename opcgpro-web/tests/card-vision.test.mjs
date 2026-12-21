import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import { test } from "node:test";
import { createReader } from "../../tools/card-vision.mjs";

test("视觉桥只接收管理站发送的卡图，不允许玩家站、指定模型参数或文件路径", async t => {
  let reads = 0;
  const server = createReader(async () => { reads++; return { ok: true }; });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const origin = "https://admin.grand-umi.com";
  const header = { host: "127.0.0.1:17863", origin, "Content-Type": "image/png", "X-GrandUMI-Vision": "1" };
  const png = Buffer.alloc(48);
  png.write("89504e470d0a1a0a", "hex");
  png.write("IHDR", 12);
  png.writeUInt32BE(693, 16);
  png.writeUInt32BE(969, 20);
  const send = (overrides = {}, body = png, path = "/translate", method = "POST") => new Promise((done, reject) => {
    const req = http.request({
      method, host: "127.0.0.1", port: server.address().port, path,
      headers: { ...header, "Content-Length": body.length, ...overrides },
    }, res => { res.resume(); done(res.statusCode); });
    req.on("error", reject);
    req.end(body);
  });
  assert.equal(await send({}, Buffer.alloc(0), "/translate", "OPTIONS"), 204);
  assert.equal(await send({ origin: "https://example.org" }), 403);
  assert.equal(await send({ origin: "https://test.grand-umi.com" }), 403);
  assert.equal(await send({ origin: "https://grand-umi.com" }), 403);
  assert.equal(await send({ origin: "http://127.0.0.1:3317" }), 403);
  assert.equal(await send({ host: "example.org" }), 403);
  assert.equal(await send({ "X-GrandUMI-Vision": "" }), 400);
  assert.equal(await send({}, png, "/translate?command=run"), 403);
  assert.equal(await send({}, Buffer.from('{"path":"x"}')), 400);
  assert.equal(reads, 0);
  assert.equal(await send(), 200);
  assert.equal(reads, 1);
});
