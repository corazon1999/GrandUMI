import type { LogCardReference } from "@/types/net";

const CARD_NUMBER = /(?:OP|ST|EB|PRB|P)\d{0,2}-\d{3}/gi;
const CARD_NAME = /【[^】]+】|“[^”]+”|「[^」]+」/g;

/** 在本地化后的文本上定位卡牌，保持原文、标点和旧录像的卡号链接。 */
export function logCardTokens(category: string, content: string, cards: LogCardReference[] = []) {
  const named = cards.length > 0 && (category === "攻击" || category === "阻挡" || category === "咚");
  const tokens = [];
  let slot = 0;
  for (const match of content.matchAll(named ? CARD_NAME : CARD_NUMBER)) {
    const reference = cards.find((card) => card.slot === slot);
    slot++;
    const label = named ? match[0].slice(1, -1) : match[0];
    const number = named ? reference?.number : label.toUpperCase();
    if (!number) continue;
    tokens.push({
      index: match.index + (named ? 1 : 0),
      label,
      number,
      reference: reference?.number === number ? reference : undefined,
    });
  }
  return tokens;
}
