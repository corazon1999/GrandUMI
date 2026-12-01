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
  assert.match(workspace, /relative flex h-full min-h-0 flex-col overflow-hidden/);
  assert.match(frame, /h-\[100dvh\]/);
  assert.match(guest, /--layout-safe-bottom/);
});

test("牌池、卡组和可折叠筛选共用同一构筑工作区", async () => {
  const source = await readSource("../src/components/deck-editor/DeckEditorWorkspace.tsx");
  for (const marker of ["data-deck-workspace", "data-deck-mobile-nav", "data-deck-search-panel", "data-deck-card-pool", "data-deck-editor-panel"]) {
    assert.ok(source.includes(marker));
  }
  assert.match(source, /aria-controls="deck-mobile-filters"/);
  assert.match(source, /mobilePanel === "deck"/);
});

test("手机端底部主要操作按钮满足最小触控尺寸", async () => {
  const source = await readSource("../src/components/deck-editor/DeckInfoPanel.tsx");
  const exportButton = source.match(/onClick=\{handleImageExport\}[\s\S]*?className=\{`([^`]+)`\}/);
  const saveButton = source.match(/onClick=\{handleSave\}[\s\S]*?className=\{`([^`]+)`\}/);

  assert.ok(exportButton, "应找到一图流导出按钮");
  assert.ok(saveButton, "应找到保存卡组按钮");
  assert.match(exportButton[1], /\bmin-h-11\b/);
  assert.match(saveButton[1], /\bmin-h-11\b/);
});
