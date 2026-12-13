import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { advancedChips, advancedOptions, createCardMatcher, originalLanguage } from "../src/lib/advancedCardSearch.ts";
import { parseDraft } from "../src/data/deckDraft.ts";

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const effects = read("../src/data/cardEffects.zh-CN.json");
const { manifest, cards } = read("../public/data/allCards.json");
const sample = number => {
  const raw = cards.find(card => card.number === number);
  return {
    ...raw, type: { 角色: "Character", 领航: "Leader", 事件: "Event", 舞台: "Stage" }[raw.type],
    keyWords: raw.keyWords.split(/[/,，]/), sprites: manifest[number],
    cost: Number(raw.cost), power: Number(raw.power), counter: Number(raw.counter.match(/\d+/)?.[0] ?? 0),
  };
};
const match = (filters, query = "") => createCardMatcher(query, filters, { effects });
const karoo = sample("OP18-004");
const leader = sample("OP18-001");
const event = sample("OP18-019");

test("搜索与详情共用正文和触发，热更正文优先，词段可同时包含与任意排除", () => {
  assert.ok(match({}, "７０００ 或更高时")(karoo));
  assert.ok(match({}, "op18-004")(karoo));
  assert.ok(match({}, "抽取1张卡牌")(sample("EB02-030")));
  assert.ok(match({ 效果包含: ["不可阻挡 | 速攻"] })(karoo));
  assert.ok(!match({ 效果包含: ["不可阻挡 | 攻击时"] })(karoo));
  assert.ok(!match({ 排除效果: ["KO时|抽取1张卡牌"] })(sample("EB02-030")));
  assert.ok(!match({ 效果包含: ["不可阻挡"] })({ ...karoo, effectEvent: "更新后的说明" }));
  assert.ok(match({}, "更新后的说明")({ ...karoo, effectEvent: "更新后的说明" }));
  assert.ok(!match({ 效果包含: ["卡鲁"] })(karoo));
});

test("区间含边界及零值，反向或非法区间不放宽，排除没有对应数值的类型", () => {
  const exact = { 费用区间: ["3", "3"], 战力区间: ["", "4000"], 反击区间: ["1000", ""] };
  assert.ok(match(exact)(karoo));
  assert.ok(!match({ ...exact, 费用区间: ["4", "3"] })(karoo));
  assert.ok(!match({ 费用区间: ["-1", ""] })(karoo));
  assert.ok(!match({ 费用区间: ["4", "4"] })(leader));
  assert.ok(!match({ 战力区间: ["0", "0"] })(event));
  assert.ok(match({ 战力区间: ["0", "0"] })(sample("OP18-005")));
  assert.ok(match({ 反击区间: ["0", "0"] })(sample("OP18-009")));
  assert.ok(!match({ 反击区间: ["0", "0"] })(leader));
});

test("复合特征支持任一或同时包含，按完整特征排除，类型与关键词相交", () => {
  const traits = { 特征: ["动物", "海军"] };
  assert.ok(match(traits)(karoo));
  assert.ok(!match({ ...traits, 特征匹配: ["全部"] })(karoo));
  const all = { 特征: ["动物", "阿拉巴斯坦王国"], 特征匹配: ["全部"] };
  assert.ok(match({ ...all, 排除特征: ["阿拉巴斯坦"] })(karoo));
  assert.ok(!match({ ...all, 排除特征: ["海军", "动物"] })(karoo));
  assert.ok(!match({ ...all, 排除类型: ["领袖", "事件"] })(leader));
  assert.ok(match({ ...all, 关键词: ["速攻", "阻挡者"] })(sample("OP18-009")));
  assert.ok(!match({ ...all, 关键词: ["速攻"] })(karoo), "条件获得的能力只命中正文");
});

test("按收录正画语言和独立异画路径匹配，热更与缓存版本不会混淆", () => {
  const jp = sample("EB06-058");
  assert.ok(match({ 异画版本: ["有异画"], 语言: ["简中"] })(karoo));
  assert.ok(match({ 异画版本: ["仅正画"], 语言: ["日文"] })(jp));
  assert.ok(!match({ 异画版本: ["有异画"] })({ ...jp, sprites: [jp.sprites[0], jp.sprites[0].split("?")[0]] }));
  assert.ok(createCardMatcher("", { 异画版本: ["有异画"] }, {
    artwork: card => ({ ...card, sprites: [...card.sprites, "/cards/eb06/EB06-058_02.png"] }),
  })(jp));
  assert.equal(originalLanguage({ ...jp, number: "ZZ99-001", image: "" }), "未标注");
  assert.deepEqual(new Set(advancedOptions([karoo, jp]).语言), new Set(["简中", "日文"]));
});

test("高级条件可进组卡草稿，相同条件恢复后继续命中，角标不把上下限算作两项", () => {
  const filters = { 费用区间: ["2", "4"], 特征: ["动物", "阿拉巴斯坦王国"], 特征匹配: ["全部"], 效果包含: ["速攻"] };
  const draft = parseDraft(JSON.stringify({ name: "测试", panel: "cards", source: "", leader: null, entries: [],
    recent: "", poolTop: 0, deckTop: 0, pickingLeader: false, extended: false, trigger: false, query: "", filters }));
  assert.deepEqual(draft.filters, filters);
  assert.equal(advancedChips(draft.filters).length, 3);
  assert.ok(match(draft.filters)(karoo));
});
