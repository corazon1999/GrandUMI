import { createCanvas, makeBackground } from "./background";
import { cardNumber, defaults } from "./model";
import { prepareFonts, renderCard } from "./render";
import type { Draft } from "./translate";

const formats = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" };
export type Format = keyof typeof formats;

function download(blob: Blob, name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

export async function exportImages(drafts: Draft[], layout: typeof defaults, format: Format, preview?: HTMLCanvasElement | null) {
  const entries: Record<string, Uint8Array> = {};
  // 单张直接编码校对中的画布，避免重新采样和重复加载字体。
  const visible = drafts.length === 1 ? preview : null;
  const canvas = visible || createCanvas();
  for (const [i, draft] of drafts.entries()) {
    const name = cardNumber(draft.code) || "卡图-" + (i + 1);
    if (!draft.text.name.trim()) throw new Error(name + " 缺少卡名，请先补全译文。");
    if (!visible) {
      await prepareFonts(draft.text, layout);
      const bg = makeBackground(draft.source, draft.top, draft.counter && draft.hasCounter, !!draft.counterValue, draft.margin);
      const { overflow } = renderCard(canvas, bg, draft, layout);
      if (overflow) throw new Error(name + " 卡文超出效果框，请调整排版。");
    }
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, formats[format], .96));
    if (!blob || blob.type !== formats[format]) throw new Error("浏览器无法导出此格式，请改用 PNG。");
    const filename = name + "-中文." + format;
    if (drafts.length === 1) return download(blob, filename);
    entries[(i + 1) + "-" + filename] = new Uint8Array(await blob.arrayBuffer());
  }
  const { zipSync } = await import("fflate");
  download(new Blob([new Uint8Array(zipSync(entries, { level: 0 }))], { type: "application/zip" }), "GrandUMI-中文卡图.zip");
}
