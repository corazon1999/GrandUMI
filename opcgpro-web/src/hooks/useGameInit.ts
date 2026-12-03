"use client";

import { useCallback, useEffect, useState } from "react";
import { useGameStore, type PlayerView, type PromptView } from "@/store/gameStore";
import { getCard, loadCardSet } from "@/data/CardLoader";
import { CARD_SET_PATHS } from "@/data/cardSets";

/** 只读取当前视角收到的卡号，包括观战获准公开的手牌与回放补全的区域。 */
function visibleNumbers(player: PlayerView | null) {
  if (!player) return [];
  return [
    player.leaderNumber, ...player.handCardNumbers, ...player.trashNumbers, ...player.lifeNumbers,
    ...player.fieldCards.map(card => card.number), ...player.stages.map(card => card.number),
    ...(player.lifeFaceUp ?? []).filter(card => card.faceUp).map(card => card.number),
  ];
}

function promptNumbers(prompt: PromptView | null) {
  const extra = prompt?.extra;
  if (!extra) return [];
  const choices = Array.isArray(extra.choiceCards) ? extra.choiceCards : [];
  const dons = Array.isArray(extra.donChoices) ? extra.donChoices : [];
  return [extra.sourceNumber, extra.lifeCardNumber, ...choices.map(card => card?.number),
    ...dons.map(don => don?.attachedToNumber)];
}

export function useGameInit() {
  const my = useGameStore(s => s.my);
  const opponent = useGameStore(s => s.opponent);
  const prompt = useGameStore(s => s.pendingPrompt);
  const reveal = useGameStore(s => s.reveal);
  const activations = useGameStore(s => s.effectActivationQueue);
  const roomId = useGameStore(s => s.roomId);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; ok: boolean } | null>(null);
  const retry = useCallback(() => { setResult(null); setAttempt(value => value + 1); }, []);

  const missing = new Set<string>();
  for (const number of [...visibleNumbers(my), ...visibleNumbers(opponent), ...promptNumbers(prompt),
    ...(reveal?.cardNumbers ?? []), ...activations.map(effect => effect.cardNumber)]) {
    if (typeof number !== "string" || !number || getCard(number)) continue;
    const set = number.split("-")[0];
    if (Object.hasOwn(CARD_SET_PATHS, set)) missing.add(set);
  }
  const sets = [...missing].sort().join(",");
  const key = `${roomId}:${sets}`;
  useEffect(() => {
    if (!sets) return;
    let cancelled = false;
    // 同一批卡集的连续快照复用请求；旧房间或已消失的选择框不能覆盖最新状态。
    Promise.all(sets.split(",").map(loadCardSet)).then(
      () => { if (!cancelled) setResult({ key, ok: true }); },
      () => { if (!cancelled) setResult({ key, ok: false }); },
    );
    return () => { cancelled = true; };
  }, [key, sets, attempt]);

  return {
    ready: Boolean(my && opponent && (!sets || (result?.key === key && result.ok))),
    loadError: sets && result?.key === key && !result.ok ? "卡牌资料加载失败，请检查网络后重试。" : null,
    retry,
  };
}
