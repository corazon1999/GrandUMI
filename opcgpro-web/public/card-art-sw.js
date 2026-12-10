/* eslint-disable no-restricted-globals */
// GrandUMI 卡图持久化缓存 Service Worker（仅拦截带版本号的不可变卡图资源）。

const CACHE_PREFIX = "grandumi-card-art-";
const CACHE_NAME = `${CACHE_PREFIX}v1`;
const MAX_ENTRIES = 3200;
const PRUNE_INTERVAL = 40;

const ALLOWED_HOSTS = new Set([
  self.location.hostname,
  "assets.grand-umi.com",
  "direct.grand-umi.com",
  "grand-umi.com",
]);

const CARD_ART_PATH_RE = /^\/(?:cards-thumb|cards-webp|sprites-thumb)\/.+\.(?:avif|webp)$/i;
const HOT_CARD_ART_PATH_RE = /^\/card-assets\/[a-f0-9]{64}\.(?:avif|webp)$/i;

let writesSincePrune = 0;

function isCacheableCardArtUrl(url) {
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  if (!ALLOWED_HOSTS.has(url.hostname)) return false;
  return HOT_CARD_ART_PATH_RE.test(url.pathname)
    || (CARD_ART_PATH_RE.test(url.pathname) && Boolean(url.searchParams.get("v") || url.searchParams.get("r")));
}

// 同一张卡图在主域、assets 域与 direct 直连域上路径和版本号一致，统一按同源路径+查询串做缓存键。
function normalizedCacheKey(url) {
  return new URL(`${url.pathname}${url.search}`, self.location.origin).href;
}

async function pruneCache(cache) {
  const keys = await cache.keys();
  if (keys.length <= MAX_ENTRIES) return;
  const excess = keys.length - MAX_ENTRIES;
  await Promise.all(keys.slice(0, excess).map((key) => cache.delete(key)));
}

async function handleCardArtFetch(request, url) {
  const key = normalizedCacheKey(url);
  let cache;
  try {
    cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(key);
    if (cached) return cached;
  } catch {
    cache = undefined;
  }

  const isCrossOrigin = url.origin !== self.location.origin;
  let response;
  try {
    // 跨源卡图显式以 CORS 模式拉取（源站已配 Access-Control-Allow-Origin: *），
    // 避免生成 opaque 响应导致无法校验 200 状态或触发 7MB/条的配额虚高。
    response = isCrossOrigin
      ? await fetch(request.url, { mode: "cors", credentials: "omit" })
      : await fetch(request);
  } catch {
    if (!isCrossOrigin) throw new Error("Card art fetch failed");
    return fetch(request);
  }

  if (cache && response.ok && (response.type === "basic" || response.type === "cors")) {
    try {
      await cache.put(key, response.clone());
      writesSincePrune += 1;
      if (writesSincePrune >= PRUNE_INTERVAL) {
        writesSincePrune = 0;
        await pruneCache(cache);
      }
    } catch {
      // 浏览器拒绝写入或配额用尽时，仍把已经下载的卡图返回给页面。
    }
  }

  return response;
}

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(
        names
          .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
          .map((name) => caches.delete(name)),
      ),
    ).catch(() => {}).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  if (!isCacheableCardArtUrl(url)) return;
  event.respondWith(handleCardArtFetch(request, url));
});
