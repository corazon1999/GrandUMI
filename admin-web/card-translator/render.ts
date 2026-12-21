import { defaults, wrapEffect, type Translation } from "./model";
import { WIDTH, HEIGHT } from "./background";
import type { Draft } from "./translate";

const family = '"Noto Sans SC", "Microsoft YaHei", sans-serif';
const font = (weight: number, size: number) => weight + " " + size + "px " + family;

type Layout = typeof defaults;
export async function prepareFonts(text: Translation, layout: Layout) {
  const jobs: [number, string][] = [[layout.weight, text.effect], [700, text.name + "反击"], [500, text.traits + layout.signature]];
  if (text.bold) jobs.push([900, text.effect]);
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

function drawCounter(ctx: CanvasRenderingContext2D, hasCounter: boolean, value?: number) {
  ctx.save();
  if (!hasCounter) {
    // 原图没有反击栏时，仅在手动填写数值后加上整栏。
    ctx.fillStyle = "#242126";
    ctx.beginPath();
    ctx.moveTo(46, 522);
    ctx.lineTo(107, 578);
    ctx.lineTo(107, 948);
    ctx.lineTo(52, 995);
    ctx.lineTo(46, 980);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#ffe572";
    ctx.beginPath();
    ctx.moveTo(55, 897);
    ctx.lineTo(79, 901);
    ctx.lineTo(74, 913);
    ctx.lineTo(97, 924);
    ctx.lineTo(67, 918);
    ctx.lineTo(72, 907);
    ctx.closePath();
    ctx.fill();
  }
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = "center";
  ctx.fillStyle = "white";
  ctx.strokeStyle = "#18171aa8";
  ctx.lineWidth = 4;
  ctx.font = font(700, 32);
  ctx.strokeText("反击", -817, 87);
  ctx.fillText("反击", -817, 87);
  if (value) {
    ctx.font = "700 50px Arial, sans-serif";
    ctx.strokeText("+" + value, -661, 93, 142);
    ctx.fillText("+" + value, -661, 93, 142);
  }
  ctx.restore();
}

export function renderCard(canvas: HTMLCanvasElement, background: HTMLCanvasElement, draft: Draft, layout: Layout) {
  const { top, text, counter, hasCounter, counterValue } = draft;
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
    return wrapEffect(text.effect, max, (word, badge, bold, last) => {
      ctx.font = font(bold ? 900 : layout.weight, size);
      const width = ctx.measureText(word).width;
      if (!last) return width;
      return badge ? width + size * .68 : width + layout.tracking * size / 36;
    }, text.bold);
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
        if (word.badge && outline) {
          ctx.fillStyle = badgeColor(word.text);
          ctx.strokeStyle = "white";
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.roundRect(x, y - size * .55, word.width - size * .32, size * 1.1, size * .32);
          ctx.fill();
          ctx.stroke();
        } else {
          let left = x + (word.badge ? size * .2 : 0);
          for (const run of word.runs) {
            ctx.font = font(run.bold ? 900 : layout.weight, size);
            if (word.badge) {
              ctx.fillStyle = "white";
              const scale = (word.width - size * .72) / (word.width - size * .68);
              const width = ctx.measureText(run.text).width * scale;
              ctx.fillText(run.text, left, y + size * .35, width);
              left += width;
            } else {
              if (outline && layout.stroke) {
                ctx.strokeStyle = "white";
                ctx.lineWidth = layout.stroke * size / layout.size;
                ctx.strokeText(run.text, left, y + size * .36);
              } else if (!outline) {
                ctx.fillStyle = "#080808";
                ctx.fillText(run.text, left, y + size * .36);
              }
              left += run.width;
            }
          }
        }
        x += word.width;
      }
    }
  }
  ctx.restore();
  ctx.fillStyle = "white";
  ctx.font = '700 ' + layout.nameSize + 'px Arial, ' + family;
  centered(ctx, text.name, 1480, 953);
  ctx.font = font(500, layout.traitsSize);
  centered(ctx, text.traits, 1565, 587);
  if (counter && (hasCounter || counterValue)) drawCounter(ctx, hasCounter, counterValue);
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
