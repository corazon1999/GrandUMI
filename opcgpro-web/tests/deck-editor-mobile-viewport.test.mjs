import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const readSource = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("构筑继承动态站内视口，并与顶栏共用安全区", async () => {
  const [workspace, frame, guest] = await Promise.all([
    readSource("../src/components/deck-editor/DeckEditorWorkspace.tsx"),
    readSource("../src/components/home/LayoutPreviewFrame.tsx"),
    readSource("../src/components/home/GuestHome.tsx"),
  ]);
  const css = await readSource("../src/components/deck-editor/Builder.module.css");
  assert.match(workspace, /data-deck-editor-page className=\{ui.page\}/);
  assert.match(css, /\.page\s*\{[^}]*height: 100%;[^}]*overflow: auto;/);
  assert.match(frame, /h-\[100dvh\]/);
  assert.match(guest, /--layout-safe-bottom/);
});

test("牌池、卡组和可折叠筛选共用同一构筑工作区", async () => {
  const source = await readSource("../src/components/deck-editor/DeckEditorWorkspace.tsx");
  const search = await readSource("../src/components/deck-editor/SearchPanel.tsx");
  for (const marker of ["data-deck-workspace", "data-deck-mobile-nav", "data-deck-card-pool", "data-deck-editor-panel"]) {
    assert.ok(source.includes(marker));
  }
  assert.match(search, /data-deck-search-panel/);
  assert.match(search, /aria-controls="deck-mobile-filters"/);
  assert.match(source, /mobilePanel === "deck"/);
});

test("手机端工具栏、加减与导入导出按钮具备触控高度", async () => {
  const css = await readSource("../src/components/deck-editor/Builder.module.css");
  assert.match(css, /@container \(max-width: 767px\)[\s\S]*?\.toolbar button, \.adjust, \.io button\s*\{ min-height: 44px/);
});
