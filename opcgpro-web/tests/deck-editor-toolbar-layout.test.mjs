import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const readSource = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("全站顶栏预留设置空间，构筑工作区继承公告偏移", async () => {
  const [header, guest, main, info] = await Promise.all([
    readSource("../src/components/home/SiteNavigation.tsx"),
    readSource("../src/components/home/GuestHome.tsx"),
    readSource("../src/components/home/MainPanel.tsx"),
    readSource("../src/components/deck-editor/DeckInfoPanel.tsx"),
  ]);
  assert.match(header, /data-site-header/);
  assert.match(header, /pr-16/);
  assert.match(guest, /--global-announcement-height/);
  assert.match(main, /--global-announcement-height/);
  assert.match(info, /data-deck-toolbar-heading[\s\S]*?className="[^"]*min-h-11/);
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
