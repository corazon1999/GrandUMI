import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { cardLanguages, cardPrinting, officialCardPages, readingPreferences } from "../src/lib/cardReading.ts";
import { translateCardText } from "../src/lib/cardEffectTranslation.ts";
import { cardRulings } from "../src/lib/cardRulings.ts";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const effects = JSON.parse(await read("../src/data/cardEffects.zh-CN.json"));
const starter = JSON.parse(await read("../public/data/ST01.json"));
const manifest = JSON.parse(await read("../public/data/imageManifest.json"));

test("七语查询指向万代对应地区，手动搜索明确标记且不附加玩家信息", () => {
  const pages = officialCardPages("OP01-016");
  assert.equal(pages.length, 7);
  assert.deepEqual(pages.filter(p => p.manual).map(p => p.language), ["zh-CN", "ko"]);
  for (const page of pages) {
    const url = new URL(page.href);
    assert.equal(url.protocol, "https:");
    assert.match(url.hostname, /^(?:onepiece-cardgame\.kr|www\.onepiece-cardgame\.cn|(?:www|en|fr|asia-th|asia-tc)\.onepiece-cardgame\.com)$/);
    assert.deepEqual([...url.searchParams], page.manual ? [] : [["freewords", "OP01-016"], ["search", "true"]]);
  }
});

test("卡图、译文和叠字偏好彼此独立，损坏的本地记录回退到默认值", () => {
  const expected = { art: "ja", effect: "fr", overlay: true };
  assert.deepEqual(readingPreferences(expected), expected);
  assert.deepEqual(readingPreferences({ ...expected, effect: "__proto__" }), { ...expected, effect: "zh-CN" });
  assert.deepEqual(readingPreferences({ art: "XX", effect: "es", overlay: "true" }), readingPreferences(null));
  assert.deepEqual(readingPreferences(), { art: "zh", effect: "zh-CN", overlay: false });
});

test("资料中的再版只关联其对应图，跳过时间戳和缓存参数，不把同号异画算成同一印次", async () => {
  const raw = JSON.parse(await read("../public/data/OP01.json")).find(c => c.number === "OP01-016");
  const card = { ...raw, sprites: manifest[raw.number], printSet: raw.set };
  const base = cardPrinting(card, card.sprites[0]);
  const reprint = cardPrinting(card, "/cards/op01/OP01-016_07.png?v=abc");
  assert.equal(base.series, "OP01");
  assert.equal(base.source, undefined);
  assert.match(base.recorded, /PRBC-01/);
  assert.equal(reprint.source, raw.set);
  assert.equal(reprint.index, card.sprites.findIndex(sprite => sprite.includes("_07.png")));
  assert.equal(cardPrinting({ ...card, image: "/cards/eb02/EB02-001.png" }, card.sprites[0]).recorded, undefined);
  assert.equal(cardPrinting({ number: "ST24-004", sprites: [] }, "/cards/st24/ST24-004_01.png").source, "补充包【OPC-18】");
  assert.equal(cardPrinting({ number: "OP99-999", sprites: [] }, "/cards/op99/OP99-999.png").source, undefined);
});

test("奈美和佐罗七语均有正文，ST01 和收录问答的卡牌能完整显示日英译文", () => {
  for (const language of Object.keys(cardLanguages)) {
    for (const number of ["OP01-016", "OP01-001", "ST01-015"]) {
      const result = translateCardText(effects[number], language);
      assert.equal(result.language, language);
      assert.ok(result.text);
      if (language !== "zh-CN") assert.notEqual(result.text, effects[number]);
    }
  }
  const numbers = Object.keys(effects).filter(n => n.startsWith("ST01-") || cardRulings(n, "zh-CN").entries.length);
  for (const language of ["ja", "en"]) {
    for (const number of numbers) {
      assert.equal(translateCardText(effects[number], language).fallback, false, number);
    }
    for (const card of starter) {
      assert.equal(translateCardText(card.trigger.replace(/^【触发】\s*/, ""), language).fallback, false, card.number);
    }
  }
});

test("效果改版不套用旧译文，完整中文和独立触发均保留，区分无效果与缺失资料", () => {
  const changed = effects["OP01-016"] + "\n新条件";
  assert.deepEqual(translateCardText(changed, "en"), { text: changed, language: "zh-CN", fallback: true });
  assert.equal(translateCardText("", "en").text, "");
  assert.equal(translateCardText(undefined, "ja").text, undefined);
  assert.equal(translateCardText(effects["ST01-002"], "fr").fallback, true);
  assert.equal(translateCardText("此卡牌登场。", "fr").language, "fr");
  assert.match(translateCardText(effects["OP09-081"], "en").text, /\n\[Activate: Main\]/);
});

test("完整句型保留费用、力量、数量和目标限制，不吞掉新条件", () => {
  const cost = "将对方最多1张费用不高于4的角色KO。";
  assert.match(translateCardText(cost, "en").text, /up to 1 opposing Character costing 4 or less/);
  assert.match(translateCardText("将对方最多1张力量不高于4000的角色KO。", "en").text, /4000 or less power/);
  assert.equal(translateCardText(cost.replace("最多1张", "最多2张"), "en").fallback, true);
  assert.equal(translateCardText(cost.replace("对方", "己方"), "ja").fallback, true);
  assert.equal(translateCardText(cost + "之后，抽1张牌。", "fr").fallback, true);
});

test("对局叠字只挂在可见预览或大图，未匹配的异画仍走原卡图，按需中文词库不进入首屏", async () => {
  const item = await read("../src/components/ui/CardItem.tsx");
  const hover = await read("../src/components/deck-editor/CardHoverPreview.tsx");
  const zoom = await read("../src/components/ui/CardZoomOverlay.tsx");
  const hook = await read("../src/hooks/useCardReading.ts");
  const section = await read("../src/components/ui/CardEffectText.tsx");
  assert.match(item, /showFaceDown \|\| !card \|\| !cardIdentity/);
  assert.match(item, /card && !showFaceDown && \([\s\S]*?<CardZoomOverlay/);
  assert.match(hover, /inGame && <CardEffectOverlay card=\{card\} compact/);
  assert.match(zoom, /<CardEffectOverlay card=\{card\}/);
  assert.match(hook, /external \? local : nextCardImageSrc/);
  assert.match(section, /dynamic\(\(\) => import\("\.\/CardMainEffect"\)/);
  assert.match(section, /if \(!overlay\) return null/);
});
