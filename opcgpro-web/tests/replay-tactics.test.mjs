import { test } from "node:test";
import assert from "node:assert/strict";
import { attackPlan, counterPlan, decisionFrame, decisionNote } from "../src/lib/replayTactics.ts";

test("千位反击严格超过且优先最少耗牌，同耗牌少溢出",()=>{
  assert.deepEqual(counterPlan([1000,1000,2000],1000),[2000]);
  assert.deepEqual(counterPlan([2000,2000,1000],2000),[2000,1000]);
  assert.equal(counterPlan([1000,1000],2000),undefined);
  assert.deepEqual(counterPlan([], -1000),[]);
});

test("有限咚优先提高攻击次数，预算内寻找最大反击压力",()=>{
  const line=attackPlan([3000,4000,5000],5000,3);
  assert.equal(line.hits,3);
  assert.equal(line.pressure,3000);
  assert.deepEqual(line.counts,[2,1,0]);
  assert.equal(attackPlan([3000,4000,5000],5000,2).hits,2);
  assert.equal(attackPlan([],5000,6).used,0);
});

test("屏蔽旁观、赛事、终局和非本人决策，战术推演不读取未知信息",()=>{
  const frame={tick:8,turnCount:3,openingStage:"Playing",viewerKind:"player",matchKind:"Ranked",
    phase:"Main",currentTurn:true,my:{handCardNumbers:["OP01-003"],handCount:1,costActive:2,fieldCards:[],
      handCardCounters:[2000],leaderCanAttack:true,leaderPower:5000,lifeCount:0},
    opponent:{leaderId:"A",leaderPower:6000,get handCardNumbers(){throw Error("禁止读取对方手牌");}},
    get replayHands(){throw Error("禁止读取终局信息");}};
  assert.ok(decisionFrame(frame));
  assert.match(decisionNote(frame),/1 击/);
  for(const patch of [{currentTurn:false},{isGameOver:true},{pendingPrompt:{}},{practice:{}},{matchKind:"Tournament"},
    {matchKind:"Hex"},{viewerKind:"spectator"}]) assert.equal(decisionFrame(Object.assign(Object.create(frame),patch)),false);
  const counter=Object.assign(Object.create(frame),{currentTurn:false,phase:"Counter",
    battle:{attackerCardId:"A",targetIsLeader:true,attackerBonus:0,defenderBonus:0}});
  assert.match(decisionNote(counter),/零生命.*最少用 1 张/);
})
