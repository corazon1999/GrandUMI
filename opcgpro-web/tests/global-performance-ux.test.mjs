import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const readSource = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("NetProvider 不再订阅整个 netStore，且大厅版本轮询改为 useEffect + 60s 降频", async () => {
  const [provider, useNet] = await Promise.all([
    readSource("../src/components/NetProvider.tsx"),
    readSource("../src/hooks/useNet.ts"),
  ]);

  assert.match(provider, /useNetBootstrap\(\)/);
  assert.doesNotMatch(provider, /useLayoutEffect/);
  assert.match(provider, /LOBBY_CONTENT_POLL_MS = 60_000/);
  assert.doesNotMatch(useNet, /useNetStore\(\)/);
});

test("构筑页搜索使用 useDeferredValue，且剩余组件均使用细粒度 store selector", async () => {
  const [searchResult, searchPanel, simulate, reconnect] = await Promise.all([
    readSource("../src/components/deck-editor/SearchResultPanel.tsx"),
    readSource("../src/components/deck-editor/SearchPanel.tsx"),
    readSource("../src/components/deck-editor/SimulatePanel.tsx"),
    readSource("../src/components/game/ReconnectOverlay.tsx"),
  ]);

  assert.match(searchResult, /useDeferredValue\(searchQuery\)/);
  assert.match(searchResult, /useDeferredValue\(filters\)/);
  assert.doesNotMatch(searchPanel, /useDeckStore\(\)/);
  assert.doesNotMatch(simulate, /useDeckStore\(\)/);
  assert.doesNotMatch(reconnect, /useNetStore\(\)/);
});

test("对局 CardItem 与 GameLog 行使用 memo，GameLog 向上翻看历史时不被强拉回底部，减弱特效禁用 backdrop-filter", async () => {
  const [cardItem, gameLog, globalsCss] = await Promise.all([
    readSource("../src/components/ui/CardItem.tsx"),
    readSource("../src/components/game/GameLog.tsx"),
    readSource("../src/app/globals.css"),
  ]);

  assert.match(cardItem, /export default memo\(function CardItem/);
  assert.match(gameLog, /const LogLineItem = memo\(/);
  assert.match(gameLog, /stickToBottomRef/);
  assert.match(globalsCss, /backdrop-filter:\s*none !important/);
});

test("卡组广场预览具备 LRU 缓存，MainPanel 低频面板按需加载，图鉴切页保留筛选状态", async () => {
  const [plaza, mainPanel, catalog] = await Promise.all([
    readSource("../src/components/home/DeckPlazaPanel.tsx"),
    readSource("../src/components/home/MainPanel.tsx"),
    readSource("../src/components/home/CardCatalogPanel.tsx"),
  ]);

  assert.match(plaza, /deckPreviewCache/);
  assert.match(plaza, /debouncedQuery/);
  assert.match(mainPanel, /const FriendsPanel = dynamic\(/);
  assert.match(mainPanel, /const LayoutPreviewFrame = dynamic\(/);
  assert.match(catalog, /persistedCatalogFilters/);
});
