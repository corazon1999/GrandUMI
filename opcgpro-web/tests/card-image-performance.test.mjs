import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { watchSlowImage } from "../src/lib/slowImageFallback.ts";

const readSource = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("多张图片共用单个 IntersectionObserver，避免每张卡片独立创建观察器", () => {
  const originalIO = globalThis.IntersectionObserver;
  let created = 0;
  const observed = new Set();
  let trigger;

  globalThis.IntersectionObserver = class FakeIntersectionObserver {
    constructor(callback) {
      created += 1;
      trigger = callback;
    }
    observe(el) { observed.add(el); }
    unobserve(el) { observed.delete(el); }
    disconnect() { observed.clear(); }
  };

  try {
    const img1 = Object.assign(new EventTarget(), {
      src: "https://assets.grand-umi.com/cards-thumb/op01/OP01-001.webp",
      complete: false,
      naturalWidth: 0,
      isConnected: true,
    });
    const img2 = Object.assign(new EventTarget(), {
      src: "https://assets.grand-umi.com/cards-thumb/op01/OP01-002.webp",
      complete: false,
      naturalWidth: 0,
      isConnected: true,
    });
    const timers = [];
    const cleanup1 = watchSlowImage({
      image: img1,
      source: img1.src,
      onSlow: () => {},
      schedule: (cb) => { timers.push(cb); return timers.length; },
      cancel: () => {},
    });
    const cleanup2 = watchSlowImage({
      image: img2,
      source: img2.src,
      onSlow: () => {},
      schedule: (cb) => { timers.push(cb); return timers.length; },
      cancel: () => {},
    });

    assert.equal(created, 1, "多张卡图应复用同一个共享 IntersectionObserver");
    assert.equal(observed.size, 2);

    trigger([{ target: img1, isIntersecting: true }]);
    assert.equal(timers.length, 1);
    assert.equal(observed.has(img1), false);
    assert.equal(observed.has(img2), true);

    cleanup1();
    cleanup2();
    assert.equal(observed.size, 0);
  } finally {
    globalThis.IntersectionObserver = originalIO;
  }
});

test("慢图回退到直连域时保持 AVIF 分档而非退化成 960px WebP 大图", async () => {
  const [sprite, catalog, deckArt] = await Promise.all([
    readSource("../src/lib/sprite.ts"),
    readSource("../src/components/home/CardCatalogPanel.tsx"),
    readSource("../src/components/deck-editor/CardArtImage.tsx"),
  ]);

  assert.match(sprite, /export function catalogImageSrcSet\(src: string, options\?: \{ direct\?: boolean \}\)/);
  assert.match(catalog, /catalogImageSrcSet\(rawSprite, \{ direct: useDirect \}\)/);
  assert.match(deckArt, /catalogImageSrcSet\(art, \{ direct: useDirect \}\)/);
});

test("虚拟网格具备高速滚动门控、overscan 降优先级与 GPU 合成优化", async () => {
  const [virtualList, catalog, search] = await Promise.all([
    readSource("../src/hooks/useVirtualList.ts"),
    readSource("../src/components/home/CardCatalogPanel.tsx"),
    readSource("../src/components/deck-editor/SearchResultPanel.tsx"),
  ]);

  assert.match(virtualList, /isFastScrolling/);
  assert.match(virtualList, /isOverscan/);
  assert.match(catalog, /translate3d\(/);
  assert.match(catalog, /contain: "layout style paint"/);
  assert.match(catalog, /fetchPriority=\{prioritize \? "high" : lowPriority \? "low" : undefined\}/);
  assert.match(search, /translate3d\(/);
  assert.match(search, /contain: "layout style paint"/);
  assert.match(search, /deferImage=\{isFastScrolling\}/);
  assert.match(search, /fetchPriority=\{lowPriority \? "low" : undefined\}/);
});

test("构筑页卡片列表使用 memo 与细粒度 store selector，且悬停复用已解码卡图", async () => {
  const [search, info, hover, layout] = await Promise.all([
    readSource("../src/components/deck-editor/SearchResultPanel.tsx"),
    readSource("../src/components/deck-editor/DeckInfoPanel.tsx"),
    readSource("../src/components/deck-editor/CardHoverPreview.tsx"),
    readSource("../src/app/layout.tsx"),
  ]);

  assert.match(search, /const CardGridItem = memo\(/);
  assert.doesNotMatch(search, /useDeckStore\(\)/);
  assert.match(info, /const DeckCardGridItem = memo\(/);
  assert.doesNotMatch(info, /useDeckStore\(\)/);
  assert.match(hover, /placeholderSrc \|\| thumbSrc\(rawSprite\)/);
  assert.match(layout, /rel="preconnect"/);
});
