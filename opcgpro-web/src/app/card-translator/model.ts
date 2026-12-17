export interface Translation {
  name: string;
  traits: string;
  effect: string;
}

// 样例仅保存校对稿，沿用原图的费用、力量、卡号和插画。
export const example: Translation = {
  name: "司克帕·贾鹏",
  traits: "埃鲁巴夫/原罗杰海盗团",
  effect: "【登场时】我方场上存在被赋予中的咚!!的场合，从咚!!卡组追加最多1张休息状态的咚!!。之后，对方生命区最上方的最多1张卡牌加入其持有者的手牌。\n【攻击时】本回合中，对方最多1张力量不高于6000的角色效果无效。",
};
export const empty: Translation = { name: "", traits: "", effect: "" };
export const defaults = { size: 36, leading: 56, stroke: 8, offset: 0, signature: "", weight: 500 };

export function cardNumber(input: string) {
  const match = input.normalize("NFKC").toUpperCase().match(/(?:^|[^A-Z0-9])((?:OP|EB|ST|PRB)\d{2}|P)[-_.·\s]?(\d{3})(?!\d)/);
  return match ? match[1] + "-" + match[2] : "";
}

export function readTranslation(data: unknown): Translation {
  const { name, traits, effect } = (data || {}) as Translation;
  if (typeof name !== "string" || !name.trim() || name.length > 80 ||
      typeof traits !== "string" || traits.length > 120 || typeof effect !== "string" || effect.length > 1200)
    throw new Error("译文格式不正确，请检查卡名、特征和效果。");
  return { name: name.trim(), traits: traits.trim(), effect: effect.trim() };
}

export type Word = { text: string; badge: boolean; width: number };
export function wrapEffect(text: string, max: number, measure: (text: string, badge: boolean) => number) {
  const lines: Word[][] = [];
  for (const paragraph of text.trim().split(/\r?\n/)) {
    let line: Word[] = [], used = 0;
    // 标签、数字、咚!! 作为整体换行，避免把标点留在下一行行首。
    for (const part of paragraph.match(/【[^】\n]+】|咚[!！]{2}|[+-]?\d+|[a-zA-Z]+|./gu) || []) {
      const badge = part.startsWith("【") && part.endsWith("】");
      const word = badge ? part.slice(1, -1) : part;
      const width = measure(word, badge);
      if (line.length && used + width > max) {
        const carry = line.length > 1 && /^[，。！？、：；）》」】]/.test(part) ? line.pop() : undefined;
        lines.push(line);
        line = carry ? [carry] : [];
        used = carry?.width || 0;
      }
      line.push({ text: word, badge, width });
      used += width;
    }
    lines.push(line);
  }
  return lines;
}
