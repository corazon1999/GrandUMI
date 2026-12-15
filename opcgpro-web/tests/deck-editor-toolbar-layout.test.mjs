import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const readSource = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("全站顶栏内置设置入口，构筑工作区继承公告偏移", async () => {
  const [header, styles, guest, main, info] = await Promise.all([
    readSource("../src/components/home/SiteNavigation.tsx"),
    readSource("../src/app/globals.css"),
    readSource("../src/components/home/GuestHome.tsx"),
    readSource("../src/components/home/MainPanel.tsx"),
    readSource("../src/components/deck-editor/DeckInfoPanel.tsx"),
  ]);
  assert.match(header, /data-site-header/);
  assert.match(header, /onClick=\{openSettings\}[\s\S]*?data-layout-settings-trigger="header"/);
  assert.match(styles, /html:has\(\[data-site-header\]\) \[data-layout-settings-trigger="floating"\]\s*\{\s*display: none;/);
  assert.match(guest, /--global-announcement-height/);
  assert.match(main, /--global-announcement-height/);
  assert.match(info, /data-deck-toolbar-actions/);
});

test("卡组名、计数、校验和常用操作位于同一工具栏", async () => {
  const source = await readSource("../src/components/deck-editor/DeckInfoPanel.tsx");
  const toolbar = source.slice(source.indexOf("data-deck-toolbar-actions"), source.indexOf("{issues.length > 0"));
  for (const label of ["卡组名称", "{total}/{mainSize}", "{status}", "卡面异画", "构筑统计", "导入/导出", "分享", "打印", "保存卡组"]) {
    assert.ok(toolbar.includes(label), label);
  }
  assert.match(source, /还差 .*? 张/);
  assert.match(source, /多出 .*? 张/);
  assert.match(source, /仅限私人对战/);
  assert.match(source, /onClick=\{\(\) => locate\(cards\[0\]\)\}/);
  assert.match(toolbar, /onClick=\{handleSave\} disabled=\{!valid \|\| saveState === "saving"\}/);
});
