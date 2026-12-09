"use client";

import { useEffect, useId, useRef, useState } from "react";
import { shouldShowDesktopCardHoverPreview } from "@/lib/cardHoverPlacement";
import { COLOR_STYLES, primaryDisplayColor } from "@/lib/colorMap";
import { CARD_BACK_SRC } from "@/lib/sprite";
import HomeCardImage, { type HomeCardPreview } from "./HomeCardImage";
import pandaman from "./pandaman.jpg";
import styles from "./HomeMarketPie.module.css";

export interface MarketSlice {
  id: string;
  card?: HomeCardPreview;
  rate: number;
  games: number;
  winRate?: number;
}

const percent = (value: number) => (100 * value).toFixed(1) + "%";
const nameOf = (slice: MarketSlice) => slice.id === "others" ? "其他" : slice.card?.name ?? slice.id;

function point(turn: number, radius: number) {
  const radians = turn * 2 * Math.PI;
  return { x: radius * Math.sin(radians), y: -radius * Math.cos(radians) };
}

function layoutSlices(slices: MarketSlice[], radius: number, height: number) {
  const total = slices.reduce((sum, slice) => sum + slice.rate, 0);
  let sum = 0;
  const layout = slices.map((slice, index) => {
    const start = total ? sum / total : index / slices.length;
    sum += slice.rate;
    const end = total ? sum / total : (index + 1) / slices.length;
    const mid = (start + end) / 2;
    const a = point(start, radius);
    const b = point(end, radius);
    const edge = point(mid, radius);
    const bend = point(mid, radius + 12);
    // 两段弧也能画出只有一名领航时的整圆。
    const arc = `A ${radius} ${radius} 0 0 1`;
    const path = `M 0 0 L ${a.x} ${a.y} ${arc} ${edge.x} ${edge.y} ${arc} ${b.x} ${b.y} Z`;
    // 取扇区经过的四个轴向极值，保证裁入的卡图铺满整块扇区。
    const bounds = [a, b, { x: 0, y: 0 }];
    for (let quarter = Math.ceil(start * 4); quarter <= end * 4; quarter++) {
      bounds.push(point(quarter / 4, radius));
    }
    const left = Math.min(...bounds.map(p => p.x));
    const top = Math.min(...bounds.map(p => p.y));
    const width = Math.max(...bounds.map(p => p.x)) - left;
    const artHeight = Math.max(...bounds.map(p => p.y)) - top;
    // 卡面人物通常在上半部。把这一点落在扇区中线上，并向四边扩展到足以覆盖扇区。
    const face = end - start === 1 ? { x: 0, y: 0 } : point(mid, radius * 0.68);
    const ratio = 5 / 7;
    const cardWidth = Math.max(2 * (face.x - left), 2 * (left + width - face.x),
      (face.y - top) * ratio / 0.3, (top + artHeight - face.y) * ratio / 0.7);
    const cardHeight = cardWidth / ratio;
    const cardFrame = { x: face.x - cardWidth / 2, y: face.y - cardHeight * 0.3, width: cardWidth, height: cardHeight };
    return { slice, path, edge, bend, right: mid < 0.5, y: bend.y, width, cardFrame };
  });

  // 同侧标签按圆周位置排开，再从底部回推，避免小扇区的引线与文字挤在一起。
  for (const right of [true, false]) {
    const side = layout.filter(item => item.right === right).sort((a, b) => a.y - b.y);
    const limit = height / 2 - 22;
    const gap = Math.min(25, 2 * limit / Math.max(1, side.length - 1));
    let floor = -limit;
    for (const item of side) {
      item.y = Math.max(item.y, floor);
      floor = item.y + gap;
    }
    let ceiling = limit;
    for (const item of side.reverse()) {
      item.y = Math.min(item.y, ceiling);
      ceiling = item.y - gap;
    }
  }
  return layout;
}

export default function HomeMarketPie({ slices, onOpen, onPreview }: {
  slices: MarketSlice[];
  onOpen: (number: string) => void;
  onPreview: (card?: HomeCardPreview, rect?: DOMRect) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [active, setActive] = useState<string>();
  const prefix = useId();
  useEffect(() => {
    if (!root.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(root.current);
    return () => observer.disconnect();
  }, []);
  const radius = Math.min(188, width * 0.222);
  const height = Math.max(276, radius * 2.95);
  const labelStart = radius + (width < 420 ? 10 : 22);
  const layout = layoutSlices(slices, radius, height);
  const focused = slices.find(slice => slice.id === active);
  const detail = (slice: MarketSlice) => [
    nameOf(slice), percent(slice.rate), `${slice.games.toLocaleString("zh-CN")} 场`,
    ...(slice.winRate === undefined ? [] : ["胜率 " + percent(slice.winRate)]),
  ].join(" · ");
  const highlight = (slice?: MarketSlice, pointerType?: string) => {
    setActive(slice?.id);
    if (slice?.card && pointerType && shouldShowDesktopCardHoverPreview(pointerType)) {
      onPreview(slice.card, root.current?.getBoundingClientRect());
    } else {
      onPreview();
    }
  };

  return (
    <div ref={root} className={styles.chart} style={{ height }} onPointerLeave={() => highlight()}
      onKeyDown={event => { if (event.key === "Escape") highlight(); }}>
      <svg width="100%" height={height} viewBox={`${-width / 2} ${-height / 2} ${width} ${height}`} aria-hidden="true">
        <circle r={radius} className={styles.base} />
        {layout.map(({ slice, path, width: artWidth, cardFrame, edge, bend, y, right }, i) => {
          const clip = `${prefix}-${i}`;
          const endX = (right ? 1 : -1) * labelStart;
          const isOther = slice.id === "others";
          const pandaWidth = Math.min(radius * 1.35, artWidth * 1.6);
          const pandaHeight = pandaWidth * pandaman.height / pandaman.width;
          return <g key={slice.id} data-active={slice.id === active} data-muted={!!active && slice.id !== active}
            className={styles.sector}>
            <polyline points={`${edge.x},${edge.y} ${bend.x},${y} ${endX},${y}`} className={styles.line} />
            {slice.rate > 0 && <>
              <clipPath id={clip}><path d={path} /></clipPath>
              <g className={styles.art} pointerEvents="none" clipPath={`url(#${clip})`}>
                {isOther ? <>
                  <path d={path} fill="white" />
                  {/* 将面具中心对准扇区中线，让“其他”份额变化时也能看见熊猫人的脸。 */}
                  <foreignObject x={edge.x * 0.65 - pandaWidth * 0.48} y={edge.y * 0.65 - pandaHeight * 0.13}
                    width={pandaWidth} height={pandaHeight}>
                    <img src={pandaman.src} alt="" className={styles.panda} />
                  </foreignObject>
                  <path d={path} fill="var(--color-primary)" opacity=".045" />
                </> : <foreignObject {...cardFrame}>
                  {slice.card ? <HomeCardImage card={slice.card} eager sizes="220px" className={styles.image} /> :
                    <img src={CARD_BACK_SRC} alt="" className={styles.image} />}
                </foreignObject>}
              </g>
              <path d={path} className={styles.hit} data-leader={slice.id}
                onPointerEnter={event => highlight(slice, event.pointerType)} onPointerLeave={() => highlight()}
                onClick={() => { if (slice.id !== "others") onOpen(slice.id); }} />
            </>}
          </g>;
        })}
        <circle r={radius} fill="none" stroke="var(--color-outline-strong)" strokeWidth=".75" pointerEvents="none" />
      </svg>
      {layout.map(({ slice, y, right }) => {
        const color = COLOR_STYLES[primaryDisplayColor(slice.card?.color ?? "")]?.bg ?? "bg-primary";
        const props = {
          className: styles.label,
          style: { top: height / 2 + y, [right ? "left" : "right"]: width / 2 + labelStart, maxWidth: width / 2 - labelStart },
          "data-right": right, "data-active": active === slice.id, "data-muted": !!active && active !== slice.id,
          "aria-label": detail(slice),
          onPointerEnter: (event: React.PointerEvent) => highlight(slice, event.pointerType),
          onPointerLeave: () => highlight(), onFocus: () => highlight(slice), onBlur: () => highlight(),
        };
        const contents = <>
          <i className={styles.dot + " " + color} /><span className={styles.name}>{nameOf(slice)}</span>
          <strong>{percent(slice.rate)}</strong>
        </>;
        return slice.id === "others"
          ? <span key={slice.id} {...props} role="img" tabIndex={0}>{contents}</span>
          : <button key={slice.id} {...props} type="button" onClick={() => onOpen(slice.id)}>{contents}</button>;
      })}
      {focused && <div className={styles.detail} aria-hidden="true">{detail(focused)}</div>}
    </div>
  );
}
