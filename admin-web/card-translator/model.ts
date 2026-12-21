export interface Translation {
  name: string;
  traits: string;
  effect: string;
}

export const empty: Translation = { name: "", traits: "", effect: "" };
export const defaults = { size: 36, leading: 56, stroke: 8, offset: 0, signature: "", weight: 500,
  nameSize: 62, traitsSize: 32, tracking: 2 };

export function counterNumber(value: string) {
  const digits = value.normalize("NFKC").trim().replace(/^\+/, "");
  if (!digits || /^0+$/.test(digits)) return undefined;
  if (!/^\d{1,5}$/.test(digits)) throw new Error("反击值请输入 1 到 99999 的整数，留空沿用原图。");
  return Number(digits);
}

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

export function readVisionResult(value: unknown, strict: boolean) {
  const text = readTranslation(value);
  const fields = value as Record<string, unknown>;
  const original = typeof fields.original === "string" ? fields.original.trim() : "";
  const code = cardNumber(String(fields.code || ""));
  const raw = fields.counter;
  if (strict && (!code || !original || !/[ぁ-ヿ]/.test(original) || raw === undefined))
    throw new Error("未读到完整日文卡面，请使用清晰原图重试。");
  if (raw !== undefined && (!Number.isSafeInteger(raw) || Number(raw) < 0 || Number(raw) > 99999))
    throw new Error("反击值识别异常，请重新翻译。");
  if (original.length > 2400 || /[ぁ-んァ-ヺ]/.test(text.effect + text.name + text.traits))
    throw new Error("译文仍有未翻译的日文或原文过长，请重试。");
  const numbers = (s: string): string[] => s.normalize("NFKC").replace(/(\d),(?=\d{3})/g, "$1").match(/\d+/g) || [];
  const translated = numbers(text.effect);
  const sourceEffect = original.split("\n").slice(2).join("");
  if (strict && sourceEffect.trim() && !text.effect) throw new Error("原文含有效果但译文为空，请重新翻译。");
  const warning = numbers(sourceEffect).some(n => {
    const index = translated.indexOf(n);
    if (index < 0) return true;
    translated.splice(index, 1);
    return false;
  }) || (!!sourceEffect && translated.length > 0);
  return { code, original, text, counter: raw === undefined ? undefined : Number(raw), warning };
}

export type Word = { text: string; badge: boolean; width: number };
export function wrapEffect(text: string, max: number, measure: (text: string, badge: boolean) => number) {
  const lines: Word[][] = [];
  for (const paragraph of text.trim().split(/\r?\n/)) {
    let line: Word[] = [], used = 0;
    // 标签、数字、咚!! 作为整体换行，避免把标点留在下一行行首。
    for (const part of paragraph.match(/【[^】\n]+】|咚[!！]{2}|(?:最多|至少)\d+张|[+-]?\d+|[a-zA-Z]+|./gu) || []) {
      const badge = part.startsWith("【") && part.endsWith("】");
      const word = badge ? part.slice(1, -1) : part;
      const width = measure(word, badge);
      if (line.length && used + width > max) {
        const carry = [];
        let nextWidth = width;
        // 左引号不留在行尾，连着的右引号和句号一起挪到下一行。
        while (line.length > 1) {
          const last = line[line.length - 1];
          if (last.width + nextWidth > max ||
              (!/^[，。！？、：；）》」』】]/.test(carry[0]?.text || part) && !/^[（《「『]$/.test(last.text))) break;
          carry.unshift(line.pop()!);
          nextWidth += last.width;
        }
        lines.push(line);
        line = carry;
        used = nextWidth - width;
      }
      line.push({ text: word, badge, width });
      used += width;
    }
    lines.push(line);
  }
  return lines;
}
