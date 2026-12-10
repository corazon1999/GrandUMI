import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const readSource = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("构筑页牌池与卡组网格使用响应式的 AVIF 卡图组件而非直接请求大图", async () => {
  const [art, search, info] = await Promise.all([
    readSource("../src/components/deck-editor/CardArtImage.tsx"),
    readSource("../src/components/deck-editor/SearchResultPanel.tsx"),
    readSource("../src/components/deck-editor/DeckInfoPanel.tsx"),
  ]);

  assert.match(art, /catalogImageSrcSet/);
  assert.match(art, /type="image\/avif"/);
  assert.match(search, /<CardArtImage/);
  assert.doesNotMatch(search, /from "next\/image"/);
  assert.match(info, /<CardArtImage/);
});

test("点击牌池卡牌加入卡组会触发飞入动画", async () => {
  const [search, info, flight] = await Promise.all([
    readSource("../src/components/deck-editor/SearchResultPanel.tsx"),
    readSource("../src/components/deck-editor/DeckInfoPanel.tsx"),
    readSource("../src/components/deck-editor/deckFlight.ts"),
  ]);

  assert.match(search, /launchDeckFlight\(/);
  assert.match(info, /playDeckFlightAnimation\(/);
  assert.match(flight, /grandumi:deck-fly/);
  assert.match(flight, /data-deck-card-number/);
});
