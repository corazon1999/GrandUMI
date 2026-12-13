import type { CardData } from "@/types/card";
import { thumbSrc } from "@/lib/sprite";
import { TINTS, type TierList } from "./tierList";

async function artwork(card: CardData) {
  const image = new Image();
  image.crossOrigin = "anonymous";
  const timer = setTimeout(() => { image.src = ""; }, 10000);
  try {
    image.src = thumbSrc(card.sprites[0] || card.sprite);
    await image.decode();
    return image;
  } catch {
    return null;
  } finally { clearTimeout(timer); }
}

/** 与拖动区域共用档位、顺序和色板。无图时在对应位置保留卡名和编号。 */
export async function downloadTierPoster(list: TierList, cards: Map<string, CardData>, qr: SVGSVGElement) {
  const width = 1536, columns = 12, cell = 110, line = 170;
  // 海报中的二维码每个模块都占整数个像素。先固化二维码，避免等图期间玩家继续编辑导致链接与海报不符。
  const modules = qr.viewBox.baseVal.width;
  const qrSize = modules * Math.max(4, Math.floor(360 / modules));
  const source = qr.cloneNode(true) as SVGSVGElement;
  source.setAttribute("width", String(qrSize));
  source.setAttribute("height", String(qrSize));
  const qrImage = new Image();
  qrImage.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(source));
  await qrImage.decode();
  const header = Math.max(372, qrSize + 56);
  const heights = list.rows.map(row => Math.max(1, Math.ceil(row.cards.length / columns)) * line + 20);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = heights.reduce((h, row) => h + row, header + 32);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法创建画布");
  const codes = list.rows.flatMap(row => row.cards);
  const images = new Map(await Promise.all(codes.map(async code => [code, await artwork(cards.get(code)!)] as const)));
  const fill = (color: string, x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };
  const text = (value: string, x: number, y: number, size: number, max: number, color: string) => {
    ctx.fillStyle = color;
    ctx.font = "bold " + size + 'px "Microsoft YaHei", sans-serif';
    ctx.fillText(value, x, y, max);
  };
  const ink = "#221c32";
  fill(ink, 0, 0, width, canvas.height);
  const middle = header / 2, maxWidth = width - qrSize - 128;
  text("GrandUMI   /   玩家自制强度榜", 52, middle - 94, 32, maxWidth, "#d4c4ff");
  text(list.title || "我的强度榜", 52, middle + 8, 68, maxWidth, "#fff");
  text(codes.length + " 张卡牌　·　扫码查看并复制编辑 →", 52, middle + 92, 28, maxWidth, "#ffd470");
  ctx.drawImage(qrImage, width - qrSize - 32, (header - qrSize) / 2);
  ctx.textAlign = "center";
  let top = header;
  list.rows.forEach((row, index) => {
    fill("#fafafd", 28, top, width - 56, heights[index] - 6);
    fill(TINTS[index % TINTS.length], 28, top, 156, heights[index] - 6);
    const label = Array.from(row.label || String(index + 1));
    const parts = label.length > 5 ? [label.slice(0, 5), label.slice(5)] : [label];
    parts.forEach((part, i) => text(part.join(""), 106, top + heights[index] / 2 + 12 + (i - (parts.length - 1) / 2) * 40, label.length < 3 ? 54 : 34, 144, ink));
    row.cards.forEach((code, n) => {
      const x = 196 + (n % columns) * cell, y = top + 14 + Math.floor(n / columns) * line;
      const image = images.get(code);
      if (image) ctx.drawImage(image, x, y, 100, 140);
      else {
        fill("#ede8fa", x, y, 100, 140);
        text(cards.get(code)!.name, x + 50, y + 74, 18, 96, ink);
      }
      text(code, x + 50, y + 161, 17, 104, ink);
    });
    top += heights[index];
  });
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("浏览器无法生成图片");
  const link = document.createElement("a");
  link.download = (list.title || "强度榜").replace(/[<>:"/\\|?*\x00-\x1f]/g, "-") + ".png";
  link.href = URL.createObjectURL(blob);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  return [...images.values()].filter(image => !image).length;
}
