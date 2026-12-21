// 按日文标准角色卡的比例分析。在原尺寸上取样，高清输出时只替换有文字的局部。
const W = 693, H = 969;
export const WIDTH = 1187, HEIGHT = 1658;
const scale = HEIGHT / H;

export function createCanvas(width = WIDTH, height = HEIGHT) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export function detectPlate(image: CanvasImageSource) {
  const ctx = createCanvas(W, H).getContext("2d")!;
  ctx.drawImage(image, 0, 0, W, H);
  const pixels = ctx.getImageData(0, 0, W, H).data;
  let top = 589, best = 0;
  // 效果框上沿通常是横跨插画的亮度跳变，框内的灰度范围比插画窄。
  for (let y = 418; y < 730; y++) {
    let score = 0, light = 0, noisy = 0;
    for (let x = 58; x < 637; x += 3) {
      const i = (y * W + x) * 4;
      const inside = pixels[i + 1];
      if (inside >= 135) light++;
      if (Math.abs(inside - pixels[i + 1 + W * 8]) > 35) { noisy++; continue; }
      if (inside >= 143) score += Math.min(80, Math.max(0, Math.abs(inside - pixels[i + 1 - W * 8]) - 10));
    }
    if (light >= 184 && noisy < 17 && score > best) { top = y; best = score; }
  }
  return best > 2800 ? top : 589;
}

// 标准反击栏有两段白字和黄色闪电。只检测栏位，默认保留卡面印刷的数值。
export function detectCounter(image: CanvasImageSource) {
  const ctx = createCanvas(28, 205).getContext("2d")!;
  ctx.drawImage(image, -30, -340, W, H);
  const data = ctx.getImageData(0, 0, 28, 205).data;
  let digits = 0, label = 0, flash = 0;
  for (let i = 0; i < data.length; i += 4) {
    const y = Math.floor(i / (28 * 4));
    const r = data[i], g = data[i + 1], b = data[i + 2];
    if (Math.min(r, g, b) > 215) {
      if (y < 90) digits++;
      if (y >= 96 && y < 182) label++;
    }
    if (y >= 182 && r > 188 && g > 160 && b + 54 < g) flash++;
  }
  return digits > 150 && label > 70 && flash >= 10;
}

// 以黑字、注音和标签底色为起点覆盖四周的白边，不把浅色衣服或高光当成白色描边。
function repairPlate(ctx: CanvasRenderingContext2D, top: number, margin: number) {
  const w = 600, h = 794 - top - 4;
  const patch = ctx.getImageData(47, top + 4, w, h);
  const p = patch.data;
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) {
    const r = p[i * 4], g = p[i * 4 + 1], b = p[i * 4 + 2];
    if (r + g + b >= 375 && Math.max(r,g,b) - Math.min(r,g,b) < 72) continue;
    const x = i % w, y = Math.floor(i / w);
    for (let j = Math.max(0, y - margin); j <= Math.min(h - 1, y + margin); j++)
      mask.fill(1, j * w + Math.max(0, x - margin), j * w + Math.min(w, x + margin + 1));
  }
  const stride = w + 1;
  const sum = new Int32Array(stride * (h + 1) * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    for (let c = 0; c < 4; c++) {
      const j = ((y + 1) * stride + x + 1) * 4 + c;
      sum[j] = sum[j - 4] + sum[j - stride * 4] - sum[j - stride * 4 - 4]
        + (mask[i] ? 0 : c === 3 ? 1 : p[i * 4 + c]);
    }
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!mask[i]) continue;
    for (let radius = 7; radius <= 112; radius *= 2) {
      const l = Math.max(0, x - radius) * 4, r = Math.min(w, x + radius + 1) * 4;
      const a = Math.max(0, y - radius) * stride * 4, b = Math.min(h, y + radius + 1) * stride * 4;
      const area = (c: number) => sum[b+r+c] - sum[b+l+c] - sum[a+r+c] + sum[a+l+c];
      const count = area(3);
      if (count < 20 && radius < 112) continue;
      for (let c = 0; c < 3; c++) p[i * 4 + c] = count ? area(c) / count : 185;
      break;
    }
  }
  // 沿列找到字行上下最近的干净像素，顺着衣服、手臂等轮廓补色。
  for (let x = 0; x < w; x++) {
    for (let y = 1; y < h; y++) {
      if (!mask[y * w + x] || mask[(y - 1) * w + x]) continue;
      const first = y - 1;
      while (y < h && mask[y * w + x]) y++;
      if (y === h || y - first > 48) continue;
      const start = (first * w + x) * 4, end = (y * w + x) * 4;
      for (let row = first + 1; row < y; row++) {
        const t = (row - first) / (y - first);
        for (let c = 0; c < 3; c++) {
          const i = (row * w + x) * 4 + c;
          p[i] = p[i] * .35 + (p[start+c] * (1-t) + p[end+c] * t) * .65;
        }
      }
    }
  }
  // 从大到小平滑填补区，跨过原字的密集笔画，最后向原画边缘收敛。
  const pixels = new Uint32Array(mask.length);
  let count = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i]) pixels[count++] = i * 4;
  const copy = p.slice();
  for (const step of [5, 4, 3, 2, 2, 1, 1, 1]) {
    copy.set(p);
    for (let j = 0; j < count; j++) {
      const i = pixels[j], x = (i / 4) % w;
      const l = x < step ? i : i - step * 4, r = x + step >= w ? i : i + step * 4;
      const t = i < w * step * 4 ? i : i - w * step * 4;
      const b = i + w * step * 4 >= p.length ? i : i + w * step * 4;
      for (let c = 0; c < 3; c++)
        p[i+c] = (copy[i+c] * 2 + copy[l+c] + copy[r+c] + copy[t+c] + copy[b+c]) / 6;
    }
  }
  // 高清原图只叠加修补的笔画，其他像素不经过低分辨率画布。
  for (let i = 0; i < mask.length; i++) if (!mask[i]) p[i * 4 + 3] = 0;
  ctx.putImageData(patch, 47, top + 4);
  return Math.ceil((mask.lastIndexOf(1) + 1) / w);
}

// 沿每列从上下边缘插值，保留卡名栏的横向渐变和特征栏的凹槽。
function clearStrip(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  const patch = ctx.getImageData(x, y, w, h);
  const p = patch.data;
  const edge = (i: number, col: number) => {
    let value = 0;
    const from = Math.max(-4, -col), to = Math.min(4, w - col - 1);
    for (let k = from; k <= to; k++) value += p[i + 4 * k];
    return value / (to - from + 1);
  };
  for (let col = 0; col < w; col++) for (let c = 0; c < 3; c++) {
    const start = 4 * col + c, end = start + (h - 1) * w * 4;
    const upper = edge(start, col), lower = edge(end, col);
    for (let row = 1; row < h - 1; row++) {
      const t = row / (h - 1);
      p[start + row * w * 4] = upper * (1 - t) + lower * t;
    }
  }
  ctx.putImageData(patch, x, y);
}

export function makeBackground(image: CanvasImageSource, top: number, counter: boolean, replaceValue: boolean, margin: number) {
  const canvas = createCanvas();
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, WIDTH, HEIGHT);
  const surface = createCanvas(W, H);
  const raw = surface.getContext("2d", { willReadFrequently: true })!;
  raw.drawImage(image, 0, 0, W, H);
  const repairedHeight = repairPlate(raw, top, margin);
  clearStrip(raw, 57, 840, 580, 52);
  clearStrip(raw, 164, 900, 365, 25);
  const counterTop = replaceValue ? 342 : 434;
  if (counter) raw.drawImage(surface, 29, counterTop, 2, 523 - counterTop, 31, counterTop, 28, 523 - counterTop);
  ctx.save();
  ctx.scale(WIDTH / W, scale);
  ctx.beginPath();
  if (repairedHeight) ctx.roundRect(47, top + 4, 600, repairedHeight, 5);
  ctx.rect(57, 840, 580, 52);
  ctx.rect(164, 900, 365, 25);
  if (counter) ctx.rect(31, counterTop, 28, 523 - counterTop);
  ctx.clip();
  ctx.imageSmoothingQuality = "low";
  ctx.drawImage(surface, 0, 0);
  ctx.restore();
  return canvas;
}
