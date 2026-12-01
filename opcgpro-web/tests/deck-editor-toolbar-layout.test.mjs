import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const readSource = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("页面顶部为全局设置按钮预留空间，卡组工具栏可占满栏目", async () => {
  const page = await readSource("../src/app/deck-editor/page.tsx");
  const info = await readSource("../src/components/deck-editor/DeckInfoPanel.tsx");
  assert.match(page, /data-deck-desktop-header[^\n]+pr-16/);
  assert.match(page, /--layout-safe-right/);
  assert.match(info, /data-deck-toolbar-heading[\s\S]*?className="[^"]*min-h-11/);
  assert.doesNotMatch(info, /\bpr-16\b/);
});

test("系统广播出现时卡组编辑器为公告和手机安全区预留顶部空间", async () => {
  const page = await readSource("../src/app/deck-editor/page.tsx");

  assert.match(page, /data-deck-editor-page/);
  assert.match(page, /box-border/);
  assert.match(page, /--layout-safe-top/);
  assert.match(page, /--global-announcement-height/);
  assert.match(page, /paddingTop: "max\(/);
  assert.match(page, /height: "100dvh"/);
});

test("卡组操作按钮使用独立五列布局", async () => {
  const source = await readSource("../src/components/deck-editor/DeckInfoPanel.tsx");
  const actions = source.match(/data-deck-toolbar-actions[\s\S]*?className="([^"]+)"/);

  assert.ok(actions);
  assert.match(actions[1], /\bgrid\b/);
  assert.match(actions[1], /\bgrid-cols-5\b/);
  for (const label of ["新建", "读取", "清空", "导出", "导入"]) {
    assert.match(source, new RegExp(`>\\s*${label}\\s*<\\/button>`));
  }
});
