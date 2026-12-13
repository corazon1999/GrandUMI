import type { PlayerView } from "@/store/gameStore";
import type { CardData } from "@/types/card";
import type { LogCardReference } from "@/types/net";

type PublicPlayer = Pick<PlayerView, "leaderId" | "leaderNumber" | "fieldCards" | "stages" | "trashNumbers">;
type PublicLog = { id: string; turn: number; tick: number; cards?: LogCardReference[] };

export type FeedbackCard = {
  number: string;
  position: string;
  id?: string;
  side?: "我方" | "对手";
  kind?: "领袖" | "角色" | "舞台";
  nullified?: boolean;
  turn?: number;
  tick?: number;
};

/** 固定打开反馈时的公开信息。回放即便已经揭示双方手牌和生命区，也不从中取卡。 */
export function captureFeedbackCards(state: {
  my: PublicPlayer | null;
  opponent: PublicPlayer | null;
  turnCount: number;
  tick: number;
  logLines: PublicLog[];
}) {
  const field: FeedbackCard[] = [];
  const trash: FeedbackCard[] = [];
  for (const [side, player] of [["我方", state.my], ["对手", state.opponent]] as const) {
    if (!player) continue;
    if (player.leaderNumber) {
      field.push({ side, kind: "领袖", number: player.leaderNumber, id: player.leaderId, position: side + "领袖" });
    }
    player.fieldCards.forEach(({ number, id, effectsNullified }, i) => {
      field.push({ side, kind: "角色", number, id, position: `${side}角色 ${i + 1}`, nullified: effectsNullified });
    });
    player.stages.forEach(({ number, id }, i) => {
      field.push({ side, kind: "舞台", number, id, position: `${side}舞台 ${i + 1}` });
    });
    for (const number of new Set(player.trashNumbers)) {
      trash.push({ side, number, position: side + "废弃区" });
    }
  }
  const history: FeedbackCard[] = [];
  const seen = new Set<string>();
  for (const line of [...state.logLines].reverse()) {
    for (const { id, number, slot } of line.cards ?? []) {
      const key = `${line.turn}:${id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      history.push({ id, number, tick: line.tick, turn: line.turn, position: `日志 ${line.id} · 第 ${slot + 1} 张` });
    }
  }
  return { field, trash, history, tick: state.tick, turn: state.turnCount };
}

export type EffectQuote = { kind: "效果" | "触发"; text: string };

/** 与卡牌大图一致，先用本局版本的卡面正文，空缺时使用项目已有的中文说明。 */
export function effectQuotes(card: Pick<CardData, "effectEvent" | "trigger"> | undefined, fallback?: string): EffectQuote[] {
  const result: EffectQuote[] = [];
  function add(kind: EffectQuote["kind"], text?: string) {
    for (const part of text?.match(/[^\r\n。！？]+[。！？]*/gu) ?? []) {
      const sentence = part.trim();
      if (sentence) result.push({ kind, text: sentence });
    }
  }
  add("效果", card?.effectEvent?.trim() || fallback);
  add("触发", card?.trigger);
  return result;
}

export type ProtectionHint = { source: FeedbackCard; quote: EffectQuote };

// 只给出可核对的原句，不在前端重做触发条件、时限或对象判定。
const PROTECTION = /(?:不会|无法|不能|不被|不受|免受)[^。！？]{0,32}(?:KO|离场|离开场上|回到手牌|返回手牌|放回卡组|退回手牌|成为.{0,6}对象|受到伤害|效果影响|效果的影响|休息状态)|(?:将要|即将)[^。！？]{0,24}(?:KO|离场|离开场上|受到伤害)[^。！？]*改为/iu;

export function possibleProtections(
  field: FeedbackCard[],
  target: FeedbackCard,
  quotesFor: (number: string) => EffectQuote[],
): ProtectionHint[] {
  const hints: ProtectionHint[] = [];
  for (const source of field) {
    if (source.nullified) continue;
    for (const quote of quotesFor(source.number)) {
      if (quote.kind !== "效果" || !PROTECTION.test(quote.text)) continue;
      if (target.kind && !quote.text.includes(target.kind) && !(target.kind === "领袖" && quote.text.includes("受到伤害"))) continue;
      const opposing = /对方(?:的|所有|全部|场上|至多|1张)*角色[^。！？]{0,16}(?:不会|不受|无法被|不能被)/u.test(quote.text);
      if (target.side && (source.side !== target.side) !== opposing) continue;
      if (source.id !== target.id && /此(?:角色|领袖|舞台)(?:卡牌)?(?:不会|不受|无法被|不能被|(?:因[^，。]{1,12})?将要)/u.test(quote.text)) continue;
      hints.push({ source, quote });
    }
  }
  return hints;
}

export function feedbackContextText(
  snapshot: { turn: number; tick: number },
  turn: number | null,
  card?: FeedbackCard,
  quote?: EffectQuote,
  hint?: ProtectionHint,
) {
  if (turn == null && !card) return "";
  const parts: string[] = [];
  if (turn != null) parts.push(turn === 0 ? "开局" : `第 ${turn} 回合`);
  const tick = card?.tick ?? (turn === snapshot.turn ? snapshot.tick : undefined);
  if (tick != null) parts.push(`快照 ${tick}`);
  const describe = (item: FeedbackCard) =>
    `${item.position} ${item.number}${item.id ? `（实例 ${item.id}）` : ""}`;
  if (card) {
    const origin = turn != null && turn !== snapshot.turn && card.side ? `取自第 ${snapshot.turn} 回合的` : "";
    parts.push(origin + describe(card));
  }
  const lines = [`【${parts.join(" · ")}】`];
  if (quote) lines.push(`${quote.kind}原句「${quote.text}」`);
  if (hint) lines.push(`可能的保护来源 · ${describe(hint.source)}「${hint.quote.text}」`);
  return lines.join("\n");
}

/** 保留原稿和完整引文，超出服务端字数上限时由界面提示用户精简。 */
export function appendFeedbackContext(draft: string, context: string) {
  const combined = draft && !draft.endsWith("\n") ? draft + "\n" + context : draft + context;
  return combined.length <= 4000 ? combined : null;
}
