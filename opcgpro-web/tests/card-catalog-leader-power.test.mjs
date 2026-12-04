import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(
  new URL("../src/components/home/CardCatalogPanel.tsx", import.meta.url),
  "utf8",
);

test("图鉴只在领航卡的信息区显示生命值，旧数据缺少生命值时显示 5", () => {
  assert.match(source, /const life = card\.type === "Leader" \? \(card\.cost > 0 \? card\.cost : 5\) : null/);
  assert.match(source, /life !== null && \(\s*<span data-catalog-leader-life[^>]*>\s*生命 \{life\}/);
});
