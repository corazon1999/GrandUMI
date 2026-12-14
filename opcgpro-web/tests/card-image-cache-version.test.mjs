import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import { imageFingerprint, updateImageCacheState, verifyCardImageVersions } from "../scripts/build-card-image-versions.mjs";
import { CATALOG_IMAGE_VARIANTS } from "../src/lib/catalogImageVariants.mjs";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const sprite = readFileSync(new URL("../src/lib/sprite.ts", import.meta.url), "utf8");
const manifest = JSON.parse(readFileSync(new URL("../public/data/imageManifest.json", import.meta.url), "utf8"));
const versionSource = readFileSync(new URL("../src/data/dataVersion.ts", import.meta.url), "utf8");
const versionExports = {};
vm.runInNewContext(ts.transpileModule(versionSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports: versionExports });
const state = JSON.parse(readFileSync(new URL("../scripts/card-image-cache-state.json", import.meta.url), "utf8"));
function compiledSprite(dataVersion, revisions = state.revisions) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(sprite, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, {
    exports, URL, process: { env: { NEXT_PUBLIC_ASSET_ORIGIN: "https://assets.grand-umi.com" } },
    require: id => id.endsWith("/dataVersion") ? { ...versionExports, DATA_VERSION: dataVersion }
      : id.endsWith("catalogImageVariants.mjs") ? { CATALOG_IMAGE_VARIANTS }
      : { CARD_IMAGE_BASE_VERSION: state.baseVersion, CARD_IMAGE_REVISIONS: revisions },
  });
  return exports;
}

test("修改卡牌数据版本不会刷新基础或独立修订的卡图地址，并保留已下载的图片", () => {
  const before = compiledSprite("4dcda4b0421e");
  const after = compiledSprite("卡牌文字更新");
  for (const raw of Object.values(manifest).flat()) {
    const source = new URL(raw, "https://assets.grand-umi.com");
    if (!source.pathname.startsWith("/cards/")) {
      // 暂无卡面的公开卡使用现有卡背占位，不属于单卡图片修订。
      for (const variant of ["thumbSrc", "displaySrc"])
        assert.equal(after[variant](raw), before[variant](raw));
      continue;
    }
    const imagePath = source.pathname.slice("/cards/".length).replace(/\.(png|jpe?g)$/i, "");
    const expectedVersion = state.revisions[imagePath] ?? state.baseVersion;
    for (const variant of ["thumbSrc", "displaySrc"]) {
      assert.equal(after[variant](raw), before[variant](raw));
      const output = new URL(before[variant](raw));
      assert.equal(output.searchParams.get(source.search ? "r" : "v"), expectedVersion);
    }
  }
  assert.equal(before.thumbSrc("/cards/op01/OP01-001.png"), "https://assets.grand-umi.com/cards-thumb/op01/OP01-001.webp?v=4dcda4b0421e-r6");
  assert.equal(before.displaySrc("/cards/st38/ST38-001.png?v=dfb953209398"), "https://assets.grand-umi.com/cards-webp/st38/ST38-001.webp?v=dfb953209398&r=4dcda4b0421e-r6");
});

test("新卡的独立图片修订同时覆盖两档派生图并保留原图摘要", () => {
  const revisions = { ...state.revisions, "op18/OP18-010": "new-card-image-v1" };
  const compiled = compiledSprite("仅更新卡牌资料", revisions);
  for (const variant of ["thumbSrc", "displaySrc"]) {
    const plain = new URL(compiled[variant]("/cards/op18/OP18-010.png"));
    assert.equal(plain.searchParams.get("v"), "new-card-image-v1");
    const versioned = new URL(compiled[variant]("/cards/op18/OP18-010.png?v=original-digest"));
    assert.equal(versioned.searchParams.get("v"), "original-digest");
    assert.equal(versioned.searchParams.get("r"), "new-card-image-v1");
  }
});

test("图鉴 AVIF 的宽度描述和缓存版本与发布资源一致", () => {
  const revisions = { "op18/OP18-010": "new-card-image-v1" };
  const raw = "/cards/op18/OP18-010.png?v=original-digest#detail";
  const before = compiledSprite("v1", revisions);
  const after = compiledSprite("v2", revisions);
  assert.equal(after.catalogImageSrcSet(raw), before.catalogImageSrcSet(raw));
  assert.deepEqual(before.catalogImageSrcSet(raw).split(", "), [192, 256, 384].map((width) =>
    `https://assets.grand-umi.com/cards-thumb/catalog-v1/${width}/op18/OP18-010.avif?v=original-digest&r=new-card-image-v1#detail ${width}w`,
  ));
  assert.equal(before.catalogImageSrcSet("https://example.com/remote.png"), undefined);
});

test("未登记原图的旧卡直接使用已有 WebP，不对源站或直连发起缺失的图鉴请求", () => {
  const client = compiledSprite("历史卡图");
  const cards = JSON.parse(readFileSync(new URL("../public/data/allCards.json", import.meta.url), "utf8")).cards;
  const expected = cards.filter(c => !manifest[c.number]?.length)
    .map(c => c.number.split("-")[0].toLowerCase() + "/" + c.number).sort();
  assert.deepEqual([...versionExports.WEBP_ONLY_CATALOG_PATHS], expected);
  for (const key of expected) {
    const raw = `/cards/${key}.png?v=123`;
    assert.equal(client.catalogImageSrcSet(raw), undefined);
    assert.equal(client.catalogImageSrcSet(raw, { direct: true }), undefined);
    assert.equal(new URL(client.displaySrc(raw)).pathname, `/cards-webp/${key}.webp`);
  }
  assert.ok(client.catalogImageSrcSet("/cards/op01/OP01-001.png")?.includes(".avif"));
});

test("仅修改一张图片时，其余图片继续使用原缓存", () => {
  const previous = { fingerprints: { "op01/OP01-001": "old", "op01/OP01-002": "same" }, revisions: {}, baseVersion: state.baseVersion };
  const next = updateImageCacheState(previous, { "op01/OP01-001": "new", "op01/OP01-002": "same" });
  assert.deepEqual(next.revisions, { "op01/OP01-001": "new" });
  const oldSprite = compiledSprite("v1");
  const newSprite = compiledSprite("v2", next.revisions);
  assert.notEqual(oldSprite.thumbSrc("/cards/op01/OP01-001.png"), newSprite.thumbSrc("/cards/op01/OP01-001.png"));
  assert.equal(oldSprite.thumbSrc("/cards/op01/OP01-002.png"), newSprite.thumbSrc("/cards/op01/OP01-002.png"));
});

test("缩略图或高清图改变都会得到新内容版本，片段不干扰缓存查询参数", () => {
  assert.notEqual(imageFingerprint(Buffer.from("ab"), Buffer.from("c")), imageFingerprint(Buffer.from("a"), Buffer.from("bc")));
  assert.notEqual(imageFingerprint(Buffer.from("a"), Buffer.from("b")), imageFingerprint(Buffer.from("a"), Buffer.from("c")));
  const compiled = compiledSprite("v1");
  assert.equal(compiled.thumbSrc("/cards/op01/OP01-001.png?v=abc#detail"), "https://assets.grand-umi.com/cards-thumb/op01/OP01-001.webp?v=abc&r=4dcda4b0421e-r6#detail");
});

test("所有卡图均有独立版本记录且生成物与记录一致", () => {
  const cardPaths = new Set(Object.values(manifest).flat()
    .filter(source => /^\/cards\/.+\.(?:png|jpe?g)(?:[?#].*)?$/i.test(source))
    .map(source => source.replace(/[?#].*$/, "")));
  assert.equal(verifyCardImageVersions(), cardPaths.size);
});
