import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const readSource = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("手机触摸不会触发桌面悬停预览", async () => {
  const source = await readSource("../src/components/deck-editor/SearchResultPanel.tsx");

  assert.match(source, /onPointerEnter=\{\(e\) => \{/);
  assert.match(source, /if \(e\.pointerType === "mouse"\)/);
  assert.doesNotMatch(source, /onMouseEnter=\{\(e\) => onMouseEnter/);
});

test("手机长按打开详情且不会误添加卡牌", async () => {
  const source = await readSource("../src/components/deck-editor/SearchResultPanel.tsx");

  assert.match(source, /const TOUCH_LONG_PRESS_DELAY = 500/);
  assert.match(source, /suppressClickUntil\.current = Date\.now\(\) \+ TOUCH_CLICK_SUPPRESS_DURATION;\s+onLongPress\(\);/);
  assert.match(source, /if \(Date\.now\(\) < suppressClickUntil\.current\) \{\s+e\.preventDefault\(\);\s+e\.stopPropagation\(\);/);
  assert.match(source, /Math\.hypot\(deltaX, deltaY\) > TOUCH_MOVE_TOLERANCE/);
});

test("组牌页手机详情使用紧凑卡图且保留桌面尺寸", async () => {
  const [searchResult, cardInfo] = await Promise.all([
    readSource("../src/components/deck-editor/SearchResultPanel.tsx"),
    readSource("../src/components/game/CardInfoPanel.tsx"),
  ]);

  assert.match(searchResult, /<CardInfoPanel[\s\S]*?compactMobile\s*\/>/);
  assert.match(cardInfo, /w-\[min\(62cqw,14rem\)\] @\[640px\]:w-full @\[640px\]:max-w-\[22rem\]/);
  assert.match(cardInfo, /: "w-full max-w-\[22rem\]"/);
});

test("成功选定领航后清除搜索并退出领航模式", async () => {
  const source = await readSource("../src/components/deck-editor/SearchResultPanel.tsx");
  assert.match(source, /setLeader\(card\);[\s\S]*?leader\?\.number === card.number[\s\S]*?setSearchQuery\(""\);[\s\S]*?setFilterType\(""\);/);
});

test("卡面轻点或长按可查看详情，增减由独立按钮操作", async () => {
  const source = await readSource("../src/components/deck-editor/DeckInfoPanel.tsx");

  assert.match(source, /const TOUCH_LONG_PRESS_DELAY = 500/);
  assert.match(source, /if \(e\.pointerType === "mouse"\) \{\s+onMouseEnter\(card/);
  assert.match(source, /suppressClickUntil\.current = Date\.now\(\) \+ TOUCH_CLICK_SUPPRESS_DURATION;\s+onPreview\(card\);/);
  assert.match(source, /onClick=\{handleClick\}/);
  assert.match(source, /onAdd=\{addCard\}[\s\S]*?onClick=\{\(\) => onAdd\(card\)\}/);
  assert.match(source, /onRemove=\{removeCard\}[\s\S]*?onClick=\{\(\) => onRemove\(card.number\)\}/);
  assert.match(source, /<CardInfoPanel card=\{modal\} onClose=\{\(\) => setModal\(null\)\} compactMobile \/>/);
});

test("领袖与主卡连续铺图，卡牌堆叠保留编号、数量和独立调整按钮", async () => {
  const source = await readSource("../src/components/deck-editor/DeckInfoPanel.tsx");
  assert.match(source, /data-deck-card-list[\s\S]*?data-deck-leader-slot[\s\S]*?data-deck-leader-placeholder/);
  const artwork = await readSource("../src/components/deck-editor/DeckTools.tsx");
  assert.doesNotMatch(source + artwork, /DON!!|\/deck-builder\/don-/);
  assert.match(source, /<div data-deck-card-grid className=\{ui.deckGrid\}>[\s\S]*?\{ordered.map\([\s\S]*?<DeckCardGridItem\s/);
  assert.match(source, /Math\.min\(3, count - 1\)/);
  assert.match(source, /work\.quick[\s\S]*?setCardCount\(card.number, n\)/);
  assert.match(source, /data-deck-card-grid-item[\s\S]*?<CardArtImage [^>]+\/>\s*<\/button>[\s\S]*?>\{card.number\}<\/span>[\s\S]*?>×\{count\}<\/span>/);
});
