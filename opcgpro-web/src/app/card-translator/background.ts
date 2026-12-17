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

// 以黑字、注音和标签底色为起点覆盖四周的白边，不把浅色衣服或高光当成白色描边。
function repairPlate(ctx: CanvasRenderingContext2D, top: number) {
  const w = 600, h = 794 - top - 4;
  const patch = ctx.getImageData(47, top + 4, w, h);
  const p = patch.data;
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) {
    const r = p[i * 4], g = p[i * 4 + 1], b = p[i * 4 + 2];
    if (r + g + b >= 375 && Math.max(r,g,b) - Math.min(r,g,b) < 72) continue;
    const x = i % w, y = Math.floor(i / w);
    for (let j = Math.max(0, y - 4); j <= Math.min(h - 1, y + 4); j++)
      mask.fill(1, j * w + Math.max(0, x - 4), j * w + Math.min(w, x + 5));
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
  // 只对补过的部分做一次柔化，不模糊原来的插画和边缘。
  const restored = patch.data.slice();
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    const x = i % w, y = Math.floor(i / w);
    if (x < 3 || x >= w - 3 || y < 3 || y >= h - 3) continue;
    for (let c = 0; c < 3; c++) {
      let total = 0;
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++)
        total += restored[(i + dy * w + dx) * 4 + c];
      p[i * 4 + c] = total / 49;
    }
  }
  ctx.putImageData(patch, 47, top + 4);
  return Math.ceil((mask.lastIndexOf(1) + 1) / w);
}

// 沿每列从上下边缘插值，保留卡名栏的横向渐变和特征栏的凹槽。
function clearStrip(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  const patch = ctx.getImageData(x, y, w, h);
  const p = patch.data;
  const edge = (i: number) => {
    let value = 0;
    for (let k = -4; k <= 4; k++) value += p[i + 4 * k] ?? p[i];
    return value / 9;
  };
  for (let col = 0; col < w; col++) for (let c = 0; c < 3; c++) {
    const start = 4 * col + c, end = start + (h - 1) * w * 4;
    const upper = edge(start), lower = edge(end);
    for (let row = 1; row < h - 1; row++) {
      const t = row / (h - 1);
      p[start + row * w * 4] = upper * (1 - t) + lower * t;
    }
  }
  ctx.putImageData(patch, x, y);
}

export function makeBackground(image: CanvasImageSource, top: number, counter: boolean) {
  const canvas = createCanvas();
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, WIDTH, HEIGHT);
  const surface = createCanvas(W, H);
  const raw = surface.getContext("2d", { willReadFrequently: true })!;
  raw.drawImage(image, 0, 0, W, H);
  const repairedHeight = repairPlate(raw, top);
  clearStrip(raw, 57, 840, 580, 52);
  clearStrip(raw, 164, 900, 365, 25);
  if (counter) {
    // 横向采样反击栏左侧的卡色，只替换片假名，保留闪电和原有反击值。
    raw.drawImage(surface, 31, 434, 2, 89, 32, 434, 23, 89);
  }
  ctx.save();
  ctx.scale(WIDTH / W, scale);
  ctx.beginPath();
  if (repairedHeight) ctx.roundRect(47, top + 4, 600, repairedHeight, 5);
  ctx.rect(57, 840, 580, 52);
  ctx.rect(164, 900, 365, 25);
  if (counter) ctx.rect(32, 434, 23, 89);
  ctx.clip();
  ctx.drawImage(surface, 0, 0);
  ctx.restore();
  return canvas;
}
