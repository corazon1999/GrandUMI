import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL("../src/" + path, import.meta.url), "utf8");

test("旧构筑链接进入同一站内视图并保留模板、领航与新建参数", async () => {
  const page = await read("app/deck-editor/page.tsx");
  assert.match(page, /view: "builder"/);
  assert.match(page, /\["new", "leader", "template"\]/);
  assert.match(page, /redirect\("\/home\?" \+ query\)/);
});

test("访客和已登录站内视图使用同一构筑工作区与顶栏", async () => {
  for (const name of ["GuestHome", "MainPanel"]) {
    const page = await read("components/home/" + name + ".tsx");
    assert.match(page, /<SiteHeader/);
    assert.match(page, /view === "builder" && <DeckEditorWorkspace draft=\{destination.builder\}/);
  }
});
