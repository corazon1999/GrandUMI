type Span = { start: number; end: number };
type Glyph = { mask: number[]; aspect: number };
type Pixel = (x: number, y: number) => boolean;

function runs(length: number, active: (n: number) => boolean) {
  const found: Span[] = [];
  for (let i = 0; i < length; i++) {
    if (!active(i)) continue;
    const start = i;
    while (i + 1 < length && active(i + 1)) i++;
    found.push({ start, end: i + 1 });
  }
  return found;
}

function glyph(pixel: Pixel, left: number, right: number, height: number): Glyph | null {
  let x0 = right, y0 = height, x1 = 0, y1 = 0;
  for (let y = 0; y < height; y++) for (let x = left; x < right; x++) {
    if (!pixel(x, y)) continue;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x + 1);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y + 1);
  }
  const w = x1 - x0, h = y1 - y0;
  if (w < 2 || h < 3) return null;
  const mask = Array.from({ length: 12 * 16 }, (_, i) => Number(pixel(
    x0 + Math.floor((i % 12 + .5) * w / 12),
    y0 + Math.floor((Math.floor(i / 12) + .5) * h / 16),
  )));
  return { mask, aspect: w / h };
}

// 在浏览器里生成数字和卡集字母的字模，不依赖操作系统的日语识别包。
function alphabet() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const letters = new Map<string, Glyph[]>();
  for (const c of "0123456789OPEBST") {
    const variants: Glyph[] = [];
    for (const weight of [400, 700]) {
      ctx.clearRect(0, 0, 64, 64);
      ctx.font = weight + " 46px Arial, sans-serif";
      ctx.fillText(c, 3, 49);
      const data = ctx.getImageData(0, 0, 64, 64).data;
      variants.push(glyph((x, y) => data[(64 * y + x) * 4 + 3] > 100, 0, 64, 64)!);
    }
    letters.set(c, variants);
  }
  return letters;
}

let letters: ReturnType<typeof alphabet> | undefined;
function distance(sample: Glyph, char: string) {
  letters ??= alphabet();
  return Math.min(...letters.get(char)!.map(ref => {
    const mismatch = sample.mask.reduce((n, v, i) => n + Number(v !== ref.mask[i]), 0);
    return mismatch / ref.mask.length + .25 * Math.abs(ref.aspect - sample.aspect);
  }));
}

function recognizeCode(letters: Glyph[]) {
  const prefix = ["OP", "EB", "ST"].map(code => ({
    code, error: distance(letters[0], code[0]) + distance(letters[1], code[1]),
  })).sort((a, b) => a.error - b.error)[0];
  const digits = letters.slice(2).map(g =>
    Array.from("0123456789", code => ({ code, error: distance(g, code) })).sort((a, b) => a.error - b.error)[0]);
  const n = digits.map(d => d.code).join("");
  const error = prefix.error + digits.reduce((sum, d) => sum + d.error, 0);
  if (prefix.error > .6 || digits.some(d => d.error > .32) || error > 1.55 || n.startsWith("00")) return;
  return { code: prefix.code + n.slice(0, 2) + "-" + n.slice(2), error };
}

export function recognizeNumber(image: CanvasImageSource) {
  const canvas = document.createElement("canvas");
  canvas.width = 250;
  canvas.height = 62;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(image, -1015, -1813, 1386, 1938);
  const data = ctx.getImageData(0, 0, 250, 62).data;
  const votes = new Map<string, number>();
  // 标准卡号有四个前缀字符、短横线和三位流水号。多阈值兼容黑字、白字和压缩噪声。
  for (const threshold of [125,135,145,155,165,175,185,195,205,215,-45,-55,-65,-75,-85,-95,-105]) {
    const pixel = (x: number, y: number) => {
      const i = (y * 250 + x) * 4;
      const light = (data[i] + 2 * data[i + 1] + data[i + 2]) / 4;
      return threshold > 0 ? light > threshold : light < -threshold;
    };
    const spans = runs(250, x => {
      let count = 0;
      for (let y = 11; y < 52; y++) if (pixel(x, y)) count++;
      return count >= 2;
    });
    for (let i = 0; i + 7 < spans.length; i++) {
      const group = spans.slice(i, i + 8);
      const width = group[7].end - group[0].start;
      if (width < 115 || width > 160 || group[4].end - group[4].start > 11) continue;
      const samples = group.map(s => glyph((x, y) => pixel(x, y + 11), s.start, s.end, 41));
      if (samples.some(g => !g) || samples[4]!.aspect < 1) continue;
      const match = recognizeCode(samples.filter((g, index): g is Glyph => index !== 4 && !!g));
      if (match) {
        votes.set(match.code, (votes.get(match.code) ?? 0) + 1);
        break;
      }
    }
  }
  const [first, second] = [...votes].sort((a, b) => b[1] - a[1]);
  return first && first[1] >= 2 && first[1] > (second?.[1] || 0) ? first[0] : "";
}
