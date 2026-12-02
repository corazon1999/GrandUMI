import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(
  new URL("../src/components/home/LobbyPanel.tsx", import.meta.url),
  "utf8",
);

test("大厅展示平台用途声明，且声明位于可滚动内容区", () => {
  assert.match(source, /aria-label="平台声明"/);
  assert.match(source, /本平台仅供技术学习与交流使用，不提供商品、服务或任何商业交易，亦不参与或支持任何形式的商业行为。/);
  assert.match(source, /overflow-y-auto[\s\S]*aria-label="平台声明"/);
  assert.match(source, /text-xs leading-5/);
});

test("桌面大厅内容超高时顶部仍位于可滚动区域", async () => {
  const styles = await readFile(new URL("../src/components/home/Lobby.module.css", import.meta.url), "utf8");
  const scrollArea = source.match(/<div className="([^"]*overflow-y-auto[^"]*)">\s*<div className=\{styles.content\}>/);
  const css = styles.match(/\.content\s*\{([^}]+)\}/)?.[1];

  assert.ok(scrollArea, "标题、玩法与声明应共用大厅滚动容器");
  assert.doesNotMatch(scrollArea[1], /justify-center|items-center/);
  assert.match(css ?? "", /align-content:\s*start/);
});

test("对战大厅共用居中版心并为滚动条保留对称间距", async () => {
  const styles = await readFile(new URL("../src/components/home/Lobby.module.css", import.meta.url), "utf8");
  const content = styles.match(/\.content\s*\{([^}]+)\}/)?.[1] ?? "";

  assert.match(content, /max-width:\s*\d+(?:\.\d+)?rem/);
  assert.match(content, /margin-inline:\s*auto/);
  assert.match(source, /scrollbar-gutter:stable_both-edges/);
  assert.doesNotMatch(source, /<ChatPanel\b/);
});
