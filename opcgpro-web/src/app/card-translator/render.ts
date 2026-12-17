import { defaults, wrapEffect, type Translation } from "./model";
import { WIDTH, HEIGHT } from "./background";

const family = '"Noto Sans SC", "Microsoft YaHei", sans-serif';
const font = (weight: number, size: number) => weight + " " + size + "px " + family;

type Layout = typeof defaults;
export async function prepareFonts(text: Translation, layout: Layout) {
  const jobs = [[layout.weight, text.effect], [700, text.name], [500, text.traits + layout.signature]] as const;
  await Promise.allSettled(jobs.map(([weight, s]) => document.fonts.load(font(weight, 36), s)));
}

function badgeColor(word: string) {
  if (word === "启动主要") return "#0078a8";
  if (/每回合|每轮/.test(word)) return "#b42c52";
  if (/咚|主要|反击|触发/.test(word)) return "#cf6828";
  if (/速攻|阻挡|双重|贯通|放逐/.test(word)) return "#bc3832";
  return "#0078a8";
}

function centered(ctx: CanvasRenderingContext2D, value: string, y: number, max: number) {
  const m = ctx.measureText(value);
  ctx.fillText(value, WIDTH / 2 - Math.min(max, m.width) / 2, y + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2, max);
}

export function renderCard(canvas: HTMLCanvasElement, background: HTMLCanvasElement, top: number,
  text: Translation, layout: Layout, counter: boolean) {
  const ctx = canvas.getContext("2d")!;
  ctx.save();
  ctx.clearRect(0, 0, WIDTH, HEIGHT);
  ctx.drawImage(background, 0, 0);
  ctx.lineJoin = "round";
  ctx.textBaseline = "alphabetic";
  const startY = Math.round(top * HEIGHT / 969) + 36 + layout.offset;
  const max = WIDTH - 188;
  let size = layout.size, step = layout.leading;
  const typeset = () => {
    ctx.font = font(layout.weight, size);
    return wrapEffect(text.effect, max, (word, badge) => {
      const width = ctx.measureText(word).width;
      return badge ? width + size * .68 : width + size * .073;
    });
  };
  let rows = typeset();
  const fits = () => startY + (rows.length - 1) * step + size * 1.2 < 1355 &&
    rows.every(row => row.reduce((n, w) => n + w.width, 0) <= max);
  while (size > 19 && !fits()) {
    size--;
    step = Math.round(layout.leading * size / layout.size);
    rows = typeset();
  }
  const overflow = !fits();
  ctx.save();
  ctx.beginPath();
  ctx.rect(80, top * HEIGHT / 969, WIDTH - 160, 1357 - top * HEIGHT / 969);
  ctx.clip();
  for (const [index, row] of rows.entries()) {
    const y = startY + index * step + size * .53;
    // 先画整行白边再填色，防止相邻字符互相吃掉笔画。
    for (const outline of [true, false]) {
      let x = 94;
      for (const word of row) {
        if (word.badge) {
          const width = word.width - size * .32;
          if (outline) {
            ctx.fillStyle = badgeColor(word.text);
            ctx.strokeStyle = "white";
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.roundRect(x, y - size * .55, width, size * 1.1, size * .32);
            ctx.fill();
            ctx.stroke();
          } else {
            ctx.fillStyle = "white";
            ctx.fillText(word.text, x + size * .2, y + size * .35, width - size * .4);
          }
        } else if (outline && layout.stroke) {
          ctx.strokeStyle = "white";
          ctx.lineWidth = layout.stroke * size / layout.size;
          ctx.strokeText(word.text, x, y + size * .36);
        } else if (!outline) {
          ctx.fillStyle = "#080808";
          ctx.fillText(word.text, x, y + size * .36);
        }
        x += word.width;
      }
    }
  }
  ctx.restore();
  ctx.fillStyle = "white";
  ctx.font = '700 62px Arial, ' + family;
  centered(ctx, text.name, 1480, 953);
  ctx.font = font(500, 32);
  centered(ctx, text.traits, 1565, 587);
  if (counter) {
    ctx.save();
    ctx.translate(86, 862);
    ctx.rotate(-Math.PI / 2);
    ctx.font = font(700, 32);
    ctx.fillText("反击", 0, 0);
    ctx.restore();
  }
  if (layout.signature.trim()) {
    ctx.translate(1169, 880);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = "#161616";
    ctx.font = font(500, 22);
    ctx.fillText(layout.signature.trim(), 0, 0, 460);
  }
  ctx.restore();
  return { overflow, size, lines: rows.length };
}
