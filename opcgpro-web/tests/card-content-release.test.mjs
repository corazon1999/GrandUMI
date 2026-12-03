import assert from "node:assert/strict";
import { createHash, webcrypto } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

test("大厅热更及回退期间，旧房间仍能解析原图集；迟到的下载不会切回旧版", async () => {
  const source = await readFile(new URL("../src/lib/sprite.ts", import.meta.url), "utf8");
  const exports = {};
  const location = { pathname: "/home" };
  const pending = new Map();
  const card = "/cards/st01/ST01-001.png";
  const raw = JSON.stringify({ [card]: { thumb: "new.webp", display: "large.webp" } });
  const id = createHash("sha256").update(raw).digest("hex");
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022 } }).outputText, {
    exports, window: { location }, crypto: webcrypto, TextDecoder, process: { env: {} },
    require: () => ({ CARD_IMAGE_REVISIONS: {}, CARD_IMAGE_BASE_VERSION: "old" }),
    fetch: url => new Promise(resolve => pending.set(url, resolve)),
  });
  const old = exports.thumbSrc(card);
  const download = exports.selectCardContent("lobby", "新版", id);
  await exports.selectCardContent("lobby", "回退", "builtin");
  pending.get(`/card-assets/${id}.json`)(new Response(raw));
  await download;
  assert.equal(exports.thumbSrc(card), old);
  await exports.selectCardContent("lobby", "新版", id);
  assert.equal(exports.thumbSrc(card), "/card-assets/new.webp");
  location.pathname = "/game";
  await exports.selectCardContent("room", "开局版本", "builtin");
  assert.equal(exports.thumbSrc(card), old);
  await exports.selectCardContent("room", "下一局", id);
  assert.equal(exports.displaySrc(card), "/card-assets/large.webp");
  await exports.selectCardContent("lobby", "再次回退", "builtin");
  assert.equal(exports.currentContentVersion(), "下一局");
  const prefix = `/ui/${"a".repeat(40)}`;
  for (const route of ["/game", "/spectate", "/replay"]) {
    location.pathname = prefix + route;
    assert.equal(exports.currentContentVersion(), "下一局", route);
    assert.equal(exports.displaySrc(card), "/card-assets/large.webp", route);
  }
  location.pathname = prefix + "/home";
  assert.equal(exports.currentContentVersion(), "再次回退");
  assert.equal(exports.thumbSrc(card), old);
});
