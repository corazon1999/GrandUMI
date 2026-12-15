import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const readSource = path => readFile(new URL(path, import.meta.url), "utf8");
const [exporter, panel] = await Promise.all([
  readSource("../src/lib/deckImageExport.ts"),
  readSource("../src/components/deck-editor/DeckInfoPanel.tsx"),
]);

test("领袖进入图首，主卡组按行展示卡号与持有数量", () => {
  assert.match(exporter, /drawHeader\(context, deckName, leader, leaderImage\)[\s\S]+entries\.forEach/);
  assert.match(exporter, /Math\.ceil\(entries\.length \/ columns\)/);
  assert.match(exporter, /entry\.count/);
  assert.match(exporter, /fillText\(card\.number/);
  assert.match(exporter, /fitText\(context, deckName/);
});

test("生成 PNG 前等待全部所选卡图加载", () => {
  assert.match(exporter, /displaySrc\(rawSprite\)/);
  assert.match(exporter, /Promise\.all\(entries\.map/);
  assert.match(exporter, /canvas\.toBlob/);
  assert.match(exporter, /"image\/png"/);
  assert.match(exporter, /filename: safeFilename/);
});

test("预览常驻工具栏，打印收入更多菜单，仅下载按钮保存当前预览图", () => {
  const toolbar = panel.slice(panel.indexOf("data-deck-toolbar-actions"), panel.indexOf("{issues.length > 0"));
  assert.match(toolbar, /onClick=\{handleImageExport\}[\s\S]*?"预览"[\s\S]*?<summary>[\s\S]*?更多[\s\S]*?打印<\/button>[\s\S]*?work\.save/);
  assert.equal(panel.match(/onClick=\{handleImageExport\}/g)?.length, 1);
  assert.match(toolbar, /!leader \|\| !total \|\| imageExportState === "exporting"/);
  assert.match(panel, /src=\{imagePreview\.url\}/);
  assert.match(panel, /downloadGeneratedDeckImage\(imagePreview\.url, imagePreview\.filename\)/);
  assert.match(panel, /onClick=\{handleImageDownload\} data-testid="deck-image-download"/);
});
