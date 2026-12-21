import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { cardNumber, counterNumber, readTranslation, readVisionResult, wrapEffect } from "../../admin-web/card-translator/model.ts";

const example = { name: "测试角色", traits: "测试特征", effect: "【登场时】追加1张咚!!。\n【攻击时】咚!!卡组有咚!!的场合，力量为6000。" };

test("制图工具只由管理站提供，玩家端没有制图路由、图鉴链接或公开样例", () => {
  for (const path of ["../src/app/card-translator/page.tsx", "../public/card-translator/sample.jpg"])
    assert.equal(existsSync(new URL(path, import.meta.url)), false);
  const catalog = readFileSync(new URL("../src/components/home/CardCatalogPanel.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(catalog, /card-translator|卡图翻译/);
});

test("卡图文件名与手动输入均规范为卡号，不把普通流水号当作卡号", () => {
  for (const input of ["ＥＢ０６－０３６", "日文_eb06-036_01.jpg", "EB06036", "EB06.036", "EB06_036"])
    assert.equal(cardNumber(input), "EB06-036");
  assert.equal(cardNumber("ST01-017"), "ST01-017");
  assert.equal(cardNumber("P-123.jpg"), "P-123");
  assert.equal(cardNumber("PRB01-001"), "PRB01-001");
  for (const input of ["EB06-0361", "006-777", "ABC12-100", "EB06", "示例卡图.jpg"]) assert.equal(cardNumber(input), "");
});

test("模型或本机数据缺字段、字段类型错误或超长时拒绝覆盖，允许无效果角色", () => {
  for (const value of [null, {}, { ...example, name: " " }, { ...example, traits: 123 }, { ...example, effect: "字".repeat(1201) }])
    assert.throws(() => readTranslation(value), /译文格式/);
  assert.deepEqual(readTranslation({ name: " 角色 ", traits: "", effect: "", extra: "其他" }), { name: "角色", traits: "", effect: "" });
});

test("样例的两个时点分别生成标签，数字和咚!! 不会拆行，合并排版仍保留完整卡文", () => {
  const rows = wrapEffect(example.effect, 24, word => word.length);
  assert.deepEqual(rows.flat().filter(x => x.badge).map(x => x.text), ["登场时", "攻击时"]);
  assert.equal(rows.flat().filter(x => x.text === "咚!!").length, 3);
  assert.ok(rows.flat().some(x => x.text === "6000"));
  assert.equal(rows.flat().map(w => w.badge ? "【" + w.text + "】" : w.text).join(""), example.effect.replace("\n", ""));
  assert.ok(rows.every(row => row.reduce((n, w) => n + w.width, 0) <= 24));
  assert.equal(rows.find(row => row[0]?.text === "攻击时")[0].badge, true);
});

test("行首禁则保留中文句号以及用户主动分段", () => {
  const rows = wrapEffect("本回合中。\n\n【登场时】无效。", 4, () => 1);
  assert.deepEqual(rows.map(row => row.map(w => w.text).join("")), ["本回合", "中。", "", "登场时无效。"]);
});

test("手填反击值兼容加号、全角数字和空值，拒绝非法数值", () => {
  for (const input of ["+2000", " ２０００ ", "＋２０００"]) assert.equal(counterNumber(input), 2000);
  for (const input of ["", "0", "  "]) assert.equal(counterNumber(input), undefined);
  for (const input of ["-1", "一千", "1.2", "100000", "2e3"]) assert.throws(() => counterNumber(input), /反击值/);
});

test("手工录入的引号、句号和关键词标签不会在换行时丢失", () => {
  const lines = input => wrapEffect(input, 4, () => 1).map(row => row.map(w => w.text).join(""));
  assert.deepEqual(lines("登场卡「路飞」。"), ["登场卡", "「路", "飞」。"]);
  assert.deepEqual(lines("【攻击时】使其「无效」。"), ["攻击时使其", "「无", "效」。"]);
});

test("视觉结果区分反击与效果数值，识别错误提示复核，不猜测或补写缺失卡文", () => {
  const input = { code: "OP19-032", name: "测试角色", traits: "东海", original: "テスト\n東の海\nパワー1000のキャラ1枚まで", effect: "最多1张力量为1000的角色", counter: 2000 };
  const result = readVisionResult(input, true);
  assert.equal(result.counter, 2000);
  assert.equal(result.warning, false);
  assert.equal(readVisionResult({ ...input, effect: "最多1张力量为2000的角色" }, true).warning, true);
  assert.equal(readVisionResult({ ...input, effect: "最多1张力量为1000的角色，再抽1张牌" }, true).warning, true);
  for (const missing of [{ code: "" }, { original: "" }, { counter: -1 }, { counter: true }, { effect: "" }, { effect: "キャラ" }])
    assert.throws(() => readVisionResult({ ...input, ...missing }, true));
  assert.equal(readVisionResult(example, false).counter, undefined);
  assert.deepEqual(wrapEffect("登场最多1张", 4, w => w.length).map(row => row.map(w => w.text).join("")), ["登场", "最多1张"]);
});
