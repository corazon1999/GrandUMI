import type { DeckEntry } from "@/store/deckStore";
import type { CardData } from "@/types/card";
import { CARD_BACK_SRC, displaySrc } from "@/lib/sprite";

export const DECK_IMAGE_WIDTH = 1440;
export const DECK_IMAGE_COLUMNS = 7;

const MARGIN = 42;
const GAP = 16;
const CARD_WIDTH = Math.floor((DECK_IMAGE_WIDTH - MARGIN * 2 - GAP * (DECK_IMAGE_COLUMNS - 1)) / DECK_IMAGE_COLUMNS);
const CARD_HEIGHT = Math.round(CARD_WIDTH * 1.4);
const CAPTION_HEIGHT = 44;
const CARDS_TOP = 300;
const ROW_HEIGHT = CARD_HEIGHT + CAPTION_HEIGHT + GAP;
const INK = "#10263a";
const MUTED = "#48617c";
const BLUE = "#2469ae";
const LINE = "#cfdae6";

const FONT_FAMILY = '"Microsoft YaHei", "Noto Sans SC", Arial, sans-serif';

interface DeckImageOptions {
  deckName: string;
  leader: CardData;
  entries: DeckEntry[];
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
  const right = DECK_IMAGE_WIDTH - MARGIN;
  const textX = MARGIN + 164;
  context.fillStyle = "#edf4fa";
  context.fillRect(0, 0, DECK_IMAGE_WIDTH, 226);
  context.fillStyle = BLUE;
  context.fillRect(0, 0, DECK_IMAGE_WIDTH, 7);
  drawContainedImage(context, image, MARGIN, 24, 130, 182);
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

function drawCard(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement,
  card: CardData,
  count: number,
  index: number,
): void {
  const x = MARGIN + (index % DECK_IMAGE_COLUMNS) * (CARD_WIDTH + GAP);
  const y = CARDS_TOP + Math.floor(index / DECK_IMAGE_COLUMNS) * ROW_HEIGHT;
  drawContainedImage(context, image, x, y, CARD_WIDTH, CARD_HEIGHT);
  const baseline = y + CARD_HEIGHT + 30;
  context.fillStyle = INK;
  context.font = `650 22px ${FONT_FAMILY}`;
  context.textAlign = "left";
  context.fillText(card.number, x + 2, baseline, CARD_WIDTH - 54);
  context.fillStyle = "#e6f0fa";
  roundedRect(context, x + CARD_WIDTH - 48, baseline - 25, 48, 32, 12);
  context.fill();
  context.fillStyle = BLUE;
  context.font = `700 20px ${FONT_FAMILY}`;
  context.textAlign = "center";
  context.fillText(`×${count}`, x + CARD_WIDTH - 24, baseline, 44);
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
}: DeckImageOptions): Promise<HTMLCanvasElement> {
  const rows = Math.ceil(entries.length / DECK_IMAGE_COLUMNS);
  const canvas = document.createElement("canvas");
  canvas.width = DECK_IMAGE_WIDTH;
  canvas.height = CARDS_TOP + rows * ROW_HEIGHT - GAP + MARGIN;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("当前浏览器不支持图片导出");

  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  const [mainImages, leaderImage] = await Promise.all([
    Promise.all(entries.map((entry) => loadCardImage(entry.card))),
    loadCardImage(leader),
  ]);
  drawHeader(context, deckName, leader, leaderImage);

  const mainCount = entries.reduce((sum, entry) => sum + entry.count, 0);
  context.textAlign = "left";
  context.fillStyle = INK;
  context.font = `700 32px ${FONT_FAMILY}`;
  context.fillText("主卡组", MARGIN, 275);
  context.fillStyle = MUTED;
  context.textAlign = "right";
  context.font = `550 24px ${FONT_FAMILY}`;
  const summary = `${entries.length} 种  ·  ${mainCount} 张`;
  context.fillText(summary, DECK_IMAGE_WIDTH - MARGIN, 273);
  context.fillStyle = LINE;
  context.fillRect(MARGIN + 120, 263, DECK_IMAGE_WIDTH - MARGIN * 2 - 144 - context.measureText(summary).width, 2);
  entries.forEach((entry, index) => drawCard(context, mainImages[index], entry.card, entry.count, index));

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
