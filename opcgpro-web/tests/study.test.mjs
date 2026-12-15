import test from "node:test";
import assert from "node:assert/strict";
import { openingOdds, percent, passes, needed, guardCards, nextDrill, drills, defensePoint } from "../src/lib/study.ts";
import { matchesAlias } from "../src/lib/advancedCardSearch.ts";
import { HOME_DECK_TEMPLATES } from "../src/data/homeEditorial.mjs";
import { translateText } from "../src/i18n/core.mjs";
import { translateCardText } from "../src/lib/cardEffectTranslation.ts";
import texts from "../src/data/cardEffects.zh-CN.json" with { type:"json" };

test("构筑实验室使用不放回组合概率，检查主卡总数和换手",()=>{
  for (const t of HOME_DECK_TEMPLATES) assert.equal(t.entries.reduce((sum,[,n])=>sum+n,0),50);
  assert.deepEqual([2,3,4].map(n=>percent(openingOdds(50,n).one)),["19.2%","27.6%","35.3%"]);
  assert.equal(openingOdds(49,4),null);
  assert.equal(openingOdds(50,-1),null);
  assert.equal(openingOdds(50,26,25),null);
  assert.ok(Math.abs(openingOdds(50,1,1).both-5*4/(50*49))<1e-10);
  assert.ok(Math.abs(openingOdds(50,1).redraw-.19)<1e-10);
  assert.equal(openingOdds(50,50).one,1);
});

test("同力量不能防住，米霍克两种对阵须区分，所有教学题至少有一条通路",()=>{
  assert.equal(passes(5000,6000,[1000]),false);
  assert.equal(passes(6000,6000,[1000]),true);
  assert.equal(needed(5000,6000),2000);
  for (const [a,b] of drills) {
    assert.ok(Array.from({length:16},(_,mask)=>mask).some(mask=>
      passes(5000,5000+a*1000,guardCards.filter((_,i)=>mask&(1<<i))) &&
      passes(5000,5000+b*1000,guardCards.filter((_,i)=>!(mask&(1<<i))))));
  }
});

test("错题间隔、同条件重练与连续成功后降权",()=>{
  const rows = [{key:0,ok:false}];
  assert.equal(nextDrill(rows),1);
  rows.push({key:1,ok:true});
  assert.equal(nextDrill(rows),0);
  rows.push({key:0,ok:true},{key:2,ok:true});
  assert.equal(nextDrill(rows),0);
  rows.push({key:0,ok:true},{key:3,ok:true});
  assert.equal(nextDrill(rows),4);
});

test("决策只用原始本人防御帧，屏蔽观战、赛事、练习及私有信息",()=>{
  const frame={viewerKind:"player",phase:"Counter",currentTurn:false,isGameOver:false,tick:8,turnCount:3,
    battle:{targetIsLeader:true,attackerCardId:"A",attackerBonus:1000,defenderBonus:1000},
    my:{leaderPower:5000,handCardCounters:[0,1000,2000],handCardNumbers:["私有卡号"]},
    opponent:{name:"未公开",leaderId:"A",leaderPower:6000,fieldCards:[],handCardNumbers:["不可读"]}};
  assert.deepEqual(defensePoint(frame),{power:6000,attack:7000,counters:[1000,2000],turn:3,tick:8});
  for (const patch of [{viewerKind:"spectator"},{matchKind:"Tournament"},{currentTurn:true},{practice:{}},
    {phase:"Block"},{isGameOver:true},{battle:{...frame.battle,blockerCardId:"B"}},
    {battle:{...frame.battle,attackerCardId:"不存在"}}])
    assert.equal(defensePoint({...frame,...patch}),null);
});

test("跨语言常用别名与界面文字",()=>{
  for (const lang of ["ja","en"]) for(const n of ["020","028","032","033","039","119"])
    assert.equal(translateCardText(texts["OP14-"+n],lang).fallback,false);
  for (const lang of ["zh-TW","ko","fr","th"]) assert.equal(translateCardText(texts["OP14-039"],lang).fallback,false);
  assert.ok(matchesAlias("棺船","Coffin Boat"));
  assert.ok(matchesAlias("杰拉基尔·米霍克","ミホーク"));
  assert.ok(matchesAlias("罗罗诺亚·佐罗","索隆"));
  assert.ok(!matchesAlias("路飞","索隆"));
  for(const lang of ["en","ja"]) for(const word of ["公开大厅","决策训练","确认防守","起手挑战","卡库索引"])
    assert.notEqual(translateText(word,lang),word);
});
