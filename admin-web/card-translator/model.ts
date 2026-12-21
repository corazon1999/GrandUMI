export interface Translation {
  name: string;
  traits: string;
  effect: string;
  // 与文本框的 UTF-16 选区逐位对应，旧译稿和无加粗的译稿省略此字段。
  bold?: string;
}

function styled(text: Translation, effect: string, mask: string): Translation {
  const next = { ...text, effect };
  if (mask.includes("1")) next.bold = mask;
  else delete next.bold;
  return next;
}

export function toggleBold(text: Translation, start: number, end: number) {
  if (start >= end) return text;
  const mask = text.bold ?? "0".repeat(text.effect.length);
  const bit = mask.slice(start, end).includes("0") ? "1" : "0";
  return styled(text, text.effect, mask.slice(0, start) + bit.repeat(end - start) + mask.slice(end));
}

export function changeEffect(text: Translation, effect: string, caret: number) {
  const { effect: old, bold } = text;
  if (!bold || old === effect) return { ...text, effect };
  // 从输入后的光标向两侧对齐未改动的内容，避免连续相同的字错位。
  let tail = 0, head = 0;
  while (tail < effect.length - caret && tail < old.length && old.at(-1 - tail) === effect.at(-1 - tail)) tail++;
  while (head < caret && head < old.length - tail && old[head] === effect[head]) head++;
  const right = old.length - tail;
  const inside = bold[head - 1] === "1" && bold[right] === "1";
  return styled(text, effect, bold.slice(0, head) +
    (inside ? "1" : "0").repeat(effect.length - head - tail) + bold.slice(right));
}

export function boldRuns(value: string, mask = "") {
  const runs: { text: string; bold: boolean }[] = [];
  let start = 0;
  for (let i = 1; i <= value.length; i++) {
    if (i === value.length || mask[i] !== mask[start]) {
      runs.push({ text: value.slice(start, i), bold: mask[start] === "1" });
      start = i;
    }
  }
  return runs;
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
  const { name, traits, effect, bold } = (data || {}) as Translation;
  if (typeof name !== "string" || !name.trim() || name.length > 80 ||
      typeof traits !== "string" || traits.length > 120 || typeof effect !== "string" || effect.length > 1200)
    throw new Error("译文格式不正确，请检查卡名、特征和效果。");
  const text = { name: name.trim(), traits: traits.trim(), effect: effect.trim() };
  if (typeof bold !== "string" || bold.length !== effect.length || !/^[01]+$/.test(bold)) return text;
  const start = effect.length - effect.trimStart().length;
  return styled(text, text.effect, bold.slice(start, start + text.effect.length));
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

type Run = { text: string; bold: boolean; width: number };
export type Word = { text: string; badge: boolean; width: number; runs: Run[] };
export function wrapEffect(text: string, max: number,
  measure: (text: string, badge: boolean, bold: boolean, last: boolean) => number, mask = "") {
  const lines: Word[][] = [];
  let offset = text.length - text.trimStart().length;
  for (const paragraph of text.trim().split(/\n/)) {
    let line: Word[] = [], used = 0;
    // 标签、数字、咚!! 作为整体换行，避免把标点留在下一行行首。
    for (const match of paragraph.matchAll(/【[^】\n]+】|咚[!！]{2}|(?:最多|至少)\d+张|[+-]?\d+|[a-zA-Z]+|./gu)) {
      const part = match[0];
      const badge = part.startsWith("【") && part.endsWith("】");
      const word = badge ? part.slice(1, -1) : part;
      const start = offset + match.index + (badge ? 1 : 0);
      const runs = boldRuns(word, mask.slice(start, start + word.length)).map((run, i, all) => ({
        ...run, width: measure(run.text, badge, run.bold, i === all.length - 1),
      }));
      const width = runs.reduce((sum, run) => sum + run.width, 0);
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
      line.push({ text: word, badge, width, runs });
      used += width;
    }
    lines.push(line);
    offset += paragraph.length + 1;
  }
  return lines;
}
