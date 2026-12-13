import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { cardRulings } from "../src/lib/cardRulings.ts";

test("单卡问答精确按卡号关联，奈美的异卡号不共享裁定", () => {
  const nami = cardRulings(" op01-016 ", "zh-CN");
  assert.deepEqual(nami.entries.map(row => row.id), [116, 117, 118, 119]);
  assert.match(nami.entries[2].answer, /卡组已空/);
  assert.match(nami.entries[3].href, /freewords=OP01-016&search=true#:~:text=Q119$/);
  assert.equal(cardRulings("ST01-007", "zh-CN").entries.length, 1);
  assert.equal(cardRulings("OP01-016&tab=other", "en"), null);
  assert.equal(cardRulings("OP01-016P", "en"), null);
});

test("按界面语言选用可核验的问答摘要和出处，缺项显式保留原语言", () => {
  const nami = cardRulings("OP01-016", "en").entries;
  assert.equal(nami[3].language, "en");
  assert.match(nami[3].href, /qa_op01\.pdf\?20240405=#page=3$/);
  assert.equal(cardRulings("OP12-073", "ja").entries[0].language, "ja");
  const linlin = cardRulings("OP17-099", "en").entries[0];
  assert.equal(linlin.language, "ja");
  assert.equal(linlin.source, "ja");
  assert.equal(linlin.id, 1456);
  assert.equal(cardRulings("EB02-022", "ja").entries[0].language, "en");
  assert.deepEqual(cardRulings("P-001", "zh-CN").entries, []);
});

test("所有本地卡号都可直达万代问答，摘要逐条定位官方页码或编号", async () => {
  const dir = new URL("../public/data/", import.meta.url);
  let cards = 0, summaries = 0;
  for (const file of (await readdir(dir)).filter(name => /^(?:[A-Z]+\d{2}|P)\.json$/.test(name))) {
    for (const { number } of JSON.parse(await readFile(new URL(file, dir), "utf8"))) {
      const result = cardRulings(number, "zh-CN");
      assert.equal(result?.direct, `https://www.onepiece-cardgame.com/rules/qa.php?freewords=${number}&tab=cardqa&type=1`);
      cards++;
      summaries += result.entries.length;
      for (const language of ["zh-CN", "ja", "en"]) {
        for (const entry of cardRulings(number, language).entries) {
          assert.ok(entry.question && entry.answer);
          assert.match(entry.href, /^https:\/\/(www|asia-en|en)\.onepiece-cardgame\.com\//);
          assert.match(entry.href, /#(?:page=\d+|:~:text=Q\d+)$/);
        }
      }
    }
  }
  assert.ok(cards >= 3070);
  assert.ok(summaries >= 30);
});

test("图鉴、组卡和对局日志大图接入同一问答，按钮不会冒泡关闭大图", async () => {
  const source = name => readFile(new URL(`../src/components/${name}.tsx`, import.meta.url), "utf8");
  for (const name of ["game/CardInfoPanel", "ui/CardZoomOverlay"]) {
    assert.match(await source(name), /<CardRulings number=\{card.number\}/);
  }
  const panel = await source("ui/CardRulings");
  assert.match(panel, /onClick=\{event => event.stopPropagation\(\)\}/);
  assert.match(panel, /href=\{direct\}/);
  assert.match(panel, /entry.language !== locale/);
});
