import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { parseCards, parseQuestions } from "../src/lib/officialReading.ts";

const read=async file=>JSON.parse(await readFile(new URL("../"+file,import.meta.url),"utf8"));

test("现有全部卡号具备七语正文及触发标记，原文变化不得沿用旧译文",async()=>{
  const {cards}=await read("public/data/allCards.json");
  const effects=await read("src/data/cardEffects.zh-CN.json");
  const index=await read("src/data/cardDirectory.json");
  const database=await read("src/data/cardTranslations.json");
  const languages=["ja","en","zh-TW","fr","th","ko"];
  // 核对力量面值，兼容外语常用的千分位空格和逗号。
  const power=raw=>[...new Set(raw.replace(/(?<=\d)[,\s\u00a0\u202f](?=\d{3})/gu,"").match(/\d{3,}/g) || [])].sort();
  const qa={qaja:new Set(),"qazh-TW":new Set()};
  for(const {number,trigger:printed} of cards) {
    const text=effects[number];
    const trigger=printed.replace(/^【触发】\s*/,"").trim();
    const row=database[number];
    assert.ok(index[number] && row,number);
    assert.equal(row.key,createHash("sha256").update([number,text,trigger].join("\n")).digest("hex").slice(0,20),number);
    for(const lang of languages) {
      const [a,b]=row.lines[lang];
      const msg=number+" "+lang;
      assert.equal(!!a.trim(),!!text,msg);
      assert.equal(!!b.trim(),!!trigger,msg);
      assert.deepEqual(power(a),power(text),msg+" 正文力量值");
      assert.deepEqual(power(b),power(trigger),msg+" 触发力量值");
      const page=index[number][lang];
      if(page) assert.match(page[0],lang==="ko"?/^\d+_\d+$/:/^\d{6}$/);
    }
    for(const source of Object.keys(qa)) for(const id of index[number][source] ?? []) {
      assert.ok(Number.isInteger(id) && !qa[source].has(id));
      qa[source].add(id);
    }
  }
  assert.ok(cards.length>=3070 && qa.qaja.size>=1499 && qa["qazh-TW"].size>=1433);
});

test("地区卡表隔离同号异画、韩文缺省闭合标签、触发与空效果",()=>{
  const doc='<dl class="modalCol" id="OP01-001_p1"><div class="cardName">异画</div><div class="text">-</div></dl>'+
    '<dl class="modalCol" id="OP01-001"><div class="cardName">甲</div><div class="text"><h3>正文</h3>第一行<br>第二行</div><div class="trigger">触发</div></dl>';
  assert.deepEqual(parseCards(doc).get("OP01-001"),{name:"甲",effect:"第一行\n第二行",trigger:"触发"});
  const ko='<button class="item"><p class="cardTrigger">乙<p class="cardNumber">P-033_P1<p class="cardText">-<p class="cardName">甲</button>';
  assert.deepEqual(parseCards(ko,true).get("P-033"),{name:"甲",effect:"",trigger:"乙"});
});

test("只按题目标题精确关联卡号，不从正文、商品和串号收录问答",()=>{
  const item='<div class="resultItem"><dt class="qaNum">Q<span>3</span></dt><dd class="qaTit">PRB01-001 甲</dd>'+
    '<dd class="qaDate">日期</dd><dl class="questions"><dd>OP01-001 &amp; 乙</dd></dl><dl class="answer"><dd><b>答复</b></dd></dl></div>';
  const data=parseQuestions(item+'js-area_cardqa'+item+item+item.replace("PRB01-001","PRB01-0011"));
  assert.equal(data.size,1);
  assert.deepEqual(data.get("PRB01-001"),[{id:3,date:"日期",question:"OP01-001 & 乙",answer:"答复"}]);
})
