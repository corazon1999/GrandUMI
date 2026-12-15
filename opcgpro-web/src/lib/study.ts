import type { MsgGameState } from "../types/net";

export function openingOdds(total: number, a: number, b = 0, draws = 5) {
  if (total !== 50 || ![a,b,draws].every(Number.isInteger) || Math.min(a,b,draws) < 0 ||
      draws > total || a+b > total) return null;
  const miss = (copies: number) => {
    let p = 1;
    for (let i = 0; i < draws; i++) p *= Math.max(0, total-copies-i) / (total-i);
    return p;
  };
  const first = miss(a);
  return { one: 1-first, both: Math.max(0, 1-first-miss(b)+miss(a+b)), redraw: 1-first*first };
}

export const percent = (p: number) => (p*100).toFixed(1)+"%";
export const guardCards = [1000,1000,2000,2000];
export const needed = (power: number, attack: number) => Math.max(0, Math.floor((attack-power)/1000)+1)*1000;
export function passes(power: number, attack: number, values: number[]) {
  return power+values.reduce((a,b) => a+b,0) > attack;
}

// 相同攻防差值归为同类，错题隔一道再练，连续通过两次后降低优先级。
export const drills = [[0,1],[1,0],[0,2],[2,1],[1,3],[3,1],[2,2],[4,0],[0,4]];
export type Attempt = { key: number; ok: boolean };
export function nextDrill(history: Attempt[]) {
  const last = history.at(-1)?.key;
  const ranking = drills.map((_,key) => {
    const recent = history.filter(item => item.key === key).slice(-2);
    const score = key === last ? 4 : recent.some(item => !item.ok) ? 0 : recent.length+1;
    return { key, score, order: history.map(item => item.key).lastIndexOf(key) };
  }).sort((a,b) => a.score-b.score || a.order-b.order);
  return ranking[0].key;
}

// 只读原始录像中本方的防御窗口。观战、练习、阻挡与已结束的快照均不生成题。
export function defensePoint(s: MsgGameState) {
  const battle = s.battle;
  if (s.viewerKind !== "player" || s.practice || s.matchKind==="Tournament" || s.isGameOver || s.currentTurn ||
      s.phase !== "Counter" || !battle?.targetIsLeader || battle.blockerCardId) return null;
  const attacker = s.opponent.leaderId === battle.attackerCardId ? s.opponent.leaderPower :
    s.opponent.fieldCards.find(c => c.id === battle.attackerCardId)?.powerCurrent;
  if (attacker == null || !s.my.handCardCounters) return null;
  const attack = attacker+battle.attackerBonus;
  const power = s.my.leaderPower+battle.defenderBonus;
  if (![attack,power].every(Number.isFinite) || attack < power) return null;
  return { power, attack, counters: s.my.handCardCounters.filter(x => x>0), turn: s.turnCount, tick: s.tick };
}
