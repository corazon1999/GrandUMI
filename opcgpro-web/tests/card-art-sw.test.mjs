import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import test from "node:test";

async function loadSwSandbox({ origin = "https://grand-umi.com", fetchImpl, rejectWrite = false } = {}) {
  const code = await readFile(new URL("../public/card-art-sw.js", import.meta.url), "utf8");
  const listeners = new Map();
  const store = new Map();
  let skipWaitingCalled = false;
  let claimCalled = false;

  function ensureCache(name) {
    if (!store.has(name)) store.set(name, new Map());
    const map = store.get(name);
    return {
      async match(key) { return map.get(key); },
      async put(key, value) {
        if (rejectWrite) throw new Error("缓存配额不足");
        map.set(key, value);
      },
      async delete(key) { return map.delete(key); },
      async keys() { return Array.from(map.keys()); },
    };
  }

  const caches = {
    async open(name) { return ensureCache(name); },
    async keys() { return Array.from(store.keys()); },
    async delete(name) { return store.delete(name); },
  };

  const self = {
    location: new URL(`${origin}/card-art-sw.js`),
    clients: { async claim() { claimCalled = true; } },
    skipWaiting() { skipWaitingCalled = true; },
    addEventListener(type, handler) { listeners.set(type, handler); },
  };

  const sandbox = {
    self,
    caches,
    URL,
    fetch: fetchImpl ?? (async () => ({ ok: true, status: 200, type: "cors", body: "img", clone() { return { ...this }; } })),
  };
  vm.runInNewContext(code, sandbox);

  return {
    listeners,
    store,
    get skipWaitingCalled() { return skipWaitingCalled; },
    get claimCalled() { return claimCalled; },
    dispatchFetch(url, method = "GET") {
      let responsePromise;
      listeners.get("fetch")({
        request: { url, method },
        respondWith(p) { responsePromise = p; },
      });
      return responsePromise;
    },
  };
}

test("Service Worker 仅拦截白名单域名的卡图请求，放行页面、API 与外部域名", async () => {
  const sw = await loadSwSandbox();

  assert.equal(sw.dispatchFetch("https://grand-umi.com/"), undefined);
  assert.equal(sw.dispatchFetch("https://grand-umi.com/backend/ready"), undefined);
  assert.equal(sw.dispatchFetch("https://assets.grand-umi.com/cards-thumb/catalog-v1/192/op01/OP01-001.avif"), undefined);
  assert.equal(sw.dispatchFetch("https://grand-umi.com/card-assets/0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef.json"), undefined);
  assert.equal(sw.dispatchFetch("https://evil.example/cards-thumb/catalog-v1/192/op01/OP01-001.avif"), undefined);
  assert.equal(sw.dispatchFetch("https://assets.grand-umi.com/cards-thumb/catalog-v1/192/op01/OP01-001.avif", "POST"), undefined);

  const hit = sw.dispatchFetch("https://assets.grand-umi.com/cards-thumb/catalog-v1/192/op01/OP01-001.avif?v=1");
  assert.ok(hit, "白名单 AVIF 卡图应被拦截处理");
  await hit;
});

test("卡图缓存写入失败时仍返回已经下载的图片", async () => {
  const sw = await loadSwSandbox({ rejectWrite: true });
  const response = await sw.dispatchFetch("https://assets.grand-umi.com/cards-thumb/catalog-v1/192/op01/OP01-001.avif?v=r6");
  assert.equal(response.body, "img");
});

test("跨源卡图使用 CORS 拉取并按路径归一化共享缓存，二次访问 0 网络请求", async () => {
  const calls = [];
  const sw = await loadSwSandbox({
    fetchImpl: async (input, init) => {
      calls.push({ input, init });
      return {
        ok: true,
        status: 200,
        type: "cors",
        tag: "avif-bytes",
        clone() { return { ...this }; },
      };
    },
  });

  const res1 = await sw.dispatchFetch("https://assets.grand-umi.com/cards-thumb/catalog-v1/192/op01/OP01-001.avif?v=r6");
  assert.equal(res1.tag, "avif-bytes");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.mode, "cors");
  assert.equal(calls[0].init.credentials, "omit");

  // 同一卡图切换至 direct 直连域时也应直接命中本地缓存，不再发网络请求
  const res2 = await sw.dispatchFetch("https://direct.grand-umi.com/cards-thumb/catalog-v1/192/op01/OP01-001.avif?v=r6");
  assert.equal(res2.tag, "avif-bytes");
  assert.equal(calls.length, 1);
});

test("非 200 响应不会写入持久化缓存", async () => {
  let fetchCount = 0;
  const sw = await loadSwSandbox({
    fetchImpl: async () => {
      fetchCount += 1;
      return { ok: false, status: 404, type: "cors", clone() { return { ...this }; } };
    },
  });

  await sw.dispatchFetch("https://assets.grand-umi.com/cards-thumb/catalog-v1/192/op99/OP99-999.avif?v=r6");
  await sw.dispatchFetch("https://assets.grand-umi.com/cards-thumb/catalog-v1/192/op99/OP99-999.avif?v=r6");
  assert.equal(fetchCount, 2, "404 响应不应被缓存");
});

test("激活新版本 Service Worker 时清理旧版卡图缓存且不影响其他缓存", async () => {
  const sw = await loadSwSandbox();
  sw.store.set("grandumi-card-art-v0", new Map([["old", {}]]));
  sw.store.set("other-cache", new Map([["keep", {}]]));

  let waitPromise;
  sw.listeners.get("activate")({
    waitUntil(p) { waitPromise = p; },
  });
  await waitPromise;

  assert.equal(sw.store.has("grandumi-card-art-v0"), false);
  assert.equal(sw.store.has("other-cache"), true);
  assert.equal(sw.claimCalled, true);
});
