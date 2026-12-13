import assert from "node:assert/strict";
import test from "node:test";
import { draftKey, readDraft, writeDraft, draftContent, parseDraft, onlyInMemory, sameSavedDeck } from "../src/data/deckDraft.ts";

const pick = { number: "OP01-006", sprite: "/cards/op01/OP01-006_01.png", name: "小玉" };
const sample = {
  ...draftContent("组到一半", {number:"OP01-001"}, [{card:pick, count:2}], true),
  source: "测试", panel:"cards", query:"OP01", filters:{费用:["1"]}, trigger:false,
  pickingLeader:false, recent:pick.number, poolTop:750, deckTop:18,
};

test("未满编也能恢复领袖、异画、筛选、最近加卡和两个位置，不复制卡牌详情", () => {
  const saved = parseDraft(JSON.stringify(sample));
  assert.deepEqual(saved, sample);
  assert.deepEqual(saved.entries, [{ number:pick.number, sprite:pick.sprite, count:2 }]);
  assert.equal(parseDraft("损坏的数据"), null);
  for (const bad of [{filters:{费用:1}}, {entries:[{...pick,count:-1}]}, {panel:"错误"}, {poolTop:-1}]) {
    assert.equal(parseDraft(JSON.stringify({...sample,...bad})), null);
  }
});

test("访客与同名账号隔离，暂存失败只能在当前页面内恢复，重试成功后清除临时副本", () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const data = new Map();
  let blocked = false;
  const guest = draftKey(""), account = draftKey("guest");
  Object.defineProperty(globalThis,"localStorage",{configurable:true, value:{
    getItem:k=>data.get(k) ?? null,
    setItem(k,v){if(blocked)throw new Error("容量已满");data.set(k,v);},
    removeItem:k=>data.delete(k),
  }});
  try {
    assert.equal(draftKey(" TEST "),draftKey("test"));
    assert.ok(writeDraft(guest,sample));
    assert.equal(readDraft(account),null);
    blocked=true;
    assert.equal(writeDraft(account,{...sample,name:"个人草稿"}),false);
    assert.ok(onlyInMemory(account));
    assert.equal(readDraft(account).name,"个人草稿");
    assert.equal(readDraft(guest).name,"组到一半");
    blocked=false;
    assert.ok(writeDraft(account,readDraft(account)));
    assert.equal(onlyInMemory(account),false);
    assert.ok(writeDraft(account,null));
    assert.equal(readDraft(account),null);
    assert.equal(data.size,1);
  } finally {
    if(previous)Object.defineProperty(globalThis,"localStorage",previous);
    else delete globalThis.localStorage;
  }
});

test("保存回包必须匹配名称、领袖、卡号数量及异画，乱序不影响确认", () => {
  const sent = {name:"测试",leader:"OP01-001",cards:["A","A","B"],spriteMap:{A:"版本二"}};
  assert.ok(sameSavedDeck(sent,{...sent,cards:["B","A","A"]}));
  for(const diff of [{name:"其他"}, {leader:"OP01-002"}, {cards:["A","B","B"]}, {spriteMap:{}}]){
    assert.equal(sameSavedDeck(sent,{...sent,...diff}),false);
  }
});
