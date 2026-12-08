import type { DeckEntry } from "@/store/deckStore";
import type { CardData } from "@/types/card";
import { CARD_BACK_SRC, displaySrc } from "@/lib/sprite";

export const DECK_IMAGE_WIDTH = 1440;
export const DECK_IMAGE_COLUMNS = 7;
export const DECK_IMAGE_PORTRAIT_COLUMNS = 4;

const DESKTOP_LAYOUT = {
  width: DECK_IMAGE_WIDTH,
  columns: DECK_IMAGE_COLUMNS,
  margin: 42,
  gap: 16,
  cardsTop: 300,
  captionHeight: 44,
};
const PORTRAIT_LAYOUT = {
  width: 1080,
  columns: DECK_IMAGE_PORTRAIT_COLUMNS,
  margin: 32,
  gap: 16,
  cardsTop: 312,
  captionHeight: 62,
};
const INK = "#10263a";
const MUTED = "#48617c";
const BLUE = "#2469ae";
const LINE = "#cfdae6";

const FONT_FAMILY = '"Microsoft YaHei", "Noto Sans SC", Arial, sans-serif';

interface DeckImageOptions {
  deckName: string;
  leader: CardData;
  entries: DeckEntry[];
  portrait?: boolean;
}

export interface GeneratedDeckImage {
  blob: Blob;
  filename: string;
  width: number;
  height: number;
}

function roundedRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + r, y);
  context.arcTo(x + width, y, x + width, y + height, r);
  context.arcTo(x + width, y + height, x, y + height, r);
  context.arcTo(x, y + height, x, y, r);
  context.arcTo(x, y, x + width, y, r);
  context.closePath();
}

function drawContainedImage(
  context: CanvasRenderingContext2D, image: HTMLImageElement,
  x: number, y: number, width: number, height: number,
): void {
  const scale = Math.min(width / image.naturalWidth, height / image.naturalHeight);
  const w = image.naturalWidth * scale;
  const h = image.naturalHeight * scale;
  context.save();
  roundedRect(context, x, y, width, height, 8);
  context.clip();
  context.fillStyle = "#eaf0f5";
  context.fillRect(x, y, width, height);
  context.drawImage(image, x + (width - w) / 2, y + (height - h) / 2, w, h);
  context.restore();
}

function fitText(context: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (context.measureText(text).width <= maxWidth) return text;
  const characters = Array.from(text);
  while (characters.length && context.measureText(characters.join("") + "…").width > maxWidth) characters.pop();
  return characters.join("") + "…";
}

function drawHeader(
  context: CanvasRenderingContext2D, deckName: string, leader: CardData, image: HTMLImageElement,
): void {
  const { width, margin } = DESKTOP_LAYOUT;
  const right = width - margin;
  const textX = margin + 164;
  context.fillStyle = "#edf4fa";
  context.fillRect(0, 0, width, 226);
  context.fillStyle = BLUE;
  context.fillRect(0, 0, width, 7);
  drawContainedImage(context, image, margin, 24, 130, 182);
  context.textAlign = "right";
  context.fillStyle = INK;
  context.font = 'bold 38px Georgia, serif';
  context.fillText("GrandUMI", right, 67);
  const brandWidth = context.measureText("GrandUMI").width;
  context.textAlign = "left";
  context.fillStyle = BLUE;
  context.font = `650 23px ${FONT_FAMILY}`;
  context.fillText("卡组构筑", textX, 66);
  context.fillStyle = INK;
  context.font = `750 54px ${FONT_FAMILY}`;
  context.fillText(fitText(context, deckName.trim() || "未命名卡组", right - textX), textX, 135);
  context.fillStyle = MUTED;
  context.font = `550 27px ${FONT_FAMILY}`;
  context.fillText(fitText(context, `领袖  ${leader.name}  ·  ${leader.number}`, right - textX), textX, 185);
  context.fillStyle = LINE;
  context.fillRect(right - brandWidth, 82, brandWidth, 2);
}

function drawPortraitHeader(
  context: CanvasRenderingContext2D, deckName: string, leader: CardData, image: HTMLImageElement,
): void {
  const { width, margin } = PORTRAIT_LAYOUT;
  const right = width - margin;
  const textX = margin + 164;
  context.fillStyle = "#edf4fa";
  context.fillRect(0, 0, width, 232);
  context.fillStyle = BLUE;
  context.fillRect(0, 0, width, 6);
  drawContainedImage(context, image, margin, 24, 130, 182);
  context.textAlign = "right";
  context.fillStyle = INK;
  context.font = 'bold 44px Georgia, serif';
  context.fillText("GrandUMI", right, 57);
  context.textAlign = "left";
  context.font = `750 58px ${FONT_FAMILY}`;
  context.fillText(fitText(context, deckName.trim() || "未命名卡组", right - textX), textX, 119);
  context.fillStyle = MUTED;
  context.font = `550 32px ${FONT_FAMILY}`;
  context.fillText(fitText(context, `领袖  ${leader.name}  ·  ${leader.number}`, right - textX), textX, 162);
}

function imageCandidates(card: CardData): string[] {
  const rawSprite = card.sprite ?? CARD_BACK_SRC;
  return [...new Set([displaySrc(rawSprite), rawSprite, card.image, CARD_BACK_SRC].filter((source): source is string => !!source))];
}

function loadImageCandidate(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const absoluteUrl = new URL(source, window.location.href);
    if (absoluteUrl.origin !== window.location.origin) image.crossOrigin = "anonymous";
    image.decoding = "async";

    const timer = window.setTimeout(() => {
      image.src = "";
      reject(new Error(`卡图加载超时: ${source}`));
    }, 12_000);

    image.onload = () => {
      window.clearTimeout(timer);
      resolve(image);
    };
    image.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error(`卡图加载失败: ${source}`));
    };
    image.src = absoluteUrl.href;
  });
}

async function loadCardImage(card: CardData): Promise<HTMLImageElement> {
  let lastError: unknown;
  for (const source of imageCandidates(card)) {
    try {
      return await loadImageCandidate(source);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`无法加载卡图: ${card.number}`);
}

function drawCardCaption(
  context: CanvasRenderingContext2D,
  card: CardData,
  count: number,
  x: number,
  bottom: number,
  cardWidth: number,
): void {
  const baseline = bottom + 30;
  context.fillStyle = INK;
  context.font = `650 22px ${FONT_FAMILY}`;
  context.textAlign = "left";
  context.fillText(card.number, x + 2, baseline, cardWidth - 54);
  context.fillStyle = "#e6f0fa";
  roundedRect(context, x + cardWidth - 48, baseline - 25, 48, 32, 12);
  context.fill();
  context.fillStyle = BLUE;
  context.font = `700 20px ${FONT_FAMILY}`;
  context.textAlign = "center";
  context.fillText(`×${count}`, x + cardWidth - 24, baseline, 44);
}

function drawPortraitCardCaption(
  context: CanvasRenderingContext2D,
  card: CardData,
  count: number,
  x: number,
  bottom: number,
  cardWidth: number,
): void {
  const countFont = `800 44px ${FONT_FAMILY}`;
  const symbolFont = `700 30px ${FONT_FAMILY}`;
  const quantity = String(count);
  context.font = countFont;
  const countWidth = context.measureText(quantity).width;
  context.font = symbolFont;
  const symbolWidth = context.measureText("×").width;
  const labelWidth = symbolWidth + 4 + countWidth;
  const badgeWidth = Math.ceil(Math.max(82, labelWidth + 20));
  const badgeX = x + cardWidth - badgeWidth;
  const labelX = badgeX + (badgeWidth - labelWidth) / 2;
  const centerY = bottom + 32;

  context.save();
  context.textAlign = "left";
  context.textBaseline = "middle";
  context.font = `700 31px ${FONT_FAMILY}`;
  context.fillStyle = INK;
  context.fillText(card.number, x, centerY, badgeX - x - 8);
  context.fillStyle = count === 1 ? "#ece4f5" : "#51356f";
  roundedRect(context, badgeX, bottom + 4, badgeWidth, 56, 12);
  context.fill();
  context.fillStyle = count === 1 ? "#51356f" : "#ffffff";
  context.font = symbolFont;
  context.fillText("×", labelX, centerY);
  context.font = countFont;
  context.fillText(quantity, labelX + symbolWidth + 4, centerY);
  context.restore();
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("浏览器未能生成 PNG 图片"));
    }, "image/png");
  });
}

function safeFilename(deckName: string): string {
  const sanitized = deckName.trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-");
  return `${sanitized || "未命名卡组"}-一图流.png`;
}

export async function renderDeckImage({
  deckName,
  leader,
  entries,
  portrait = false,
}: DeckImageOptions): Promise<HTMLCanvasElement> {
  const { width, columns, margin, gap, cardsTop, captionHeight } = portrait ? PORTRAIT_LAYOUT : DESKTOP_LAYOUT;
  const cardWidth = Math.floor((width - margin * 2 - gap * (columns - 1)) / columns);
  const cardHeight = Math.round(cardWidth * 1.4);
  const rowHeight = cardHeight + captionHeight + gap;
  const rows = Math.ceil(entries.length / columns);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = cardsTop + rows * rowHeight - gap + margin;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("当前浏览器不支持图片导出");

  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  const [mainImages, leaderImage] = await Promise.all([
    Promise.all(entries.map((entry) => loadCardImage(entry.card))),
    loadCardImage(leader),
  ]);
  if (portrait) drawPortraitHeader(context, deckName, leader, leaderImage);
  else drawHeader(context, deckName, leader, leaderImage);

  const mainCount = entries.reduce((sum, entry) => sum + entry.count, 0);
  context.textAlign = "left";
  context.fillStyle = INK;
  context.font = `700 ${portrait ? 38 : 32}px ${FONT_FAMILY}`;
  context.fillText("主卡组", margin, cardsTop - 25);
  context.fillStyle = MUTED;
  context.textAlign = "right";
  context.font = `550 ${portrait ? 32 : 24}px ${FONT_FAMILY}`;
  const summary = `${entries.length} 种  ·  ${mainCount} 张`;
  context.fillText(summary, width - margin, cardsTop - 27);
  if (!portrait) {
    context.fillStyle = LINE;
    context.fillRect(margin + 120, 263, width - margin * 2 - 144 - context.measureText(summary).width, 2);
  }
  const drawCaption = portrait ? drawPortraitCardCaption : drawCardCaption;
  entries.forEach((entry, index) => {
    const x = margin + (index % columns) * (cardWidth + gap);
    const y = cardsTop + Math.floor(index / columns) * rowHeight;
    drawContainedImage(context, mainImages[index], x, y, cardWidth, cardHeight);
    drawCaption(context, entry.card, entry.count, x, y + cardHeight, cardWidth);
  });

  return canvas;
}

export async function generateDeckImage(options: DeckImageOptions): Promise<GeneratedDeckImage> {
  const canvas = await renderDeckImage(options);
  const blob = await canvasToBlob(canvas);
  return {
    blob,
    filename: safeFilename(options.deckName),
    width: canvas.width,
    height: canvas.height,
  };
}

export function downloadGeneratedDeckImage(url: string, filename: string): void {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}
