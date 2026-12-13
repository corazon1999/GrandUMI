"use client";

import { useId, useMemo } from "react";
import { displaySrc } from "@/lib/sprite";

const OTHER_PANDAMAN_SRC = "/home-preview/pandaman-other.jpg";
import type { HomeCardPreview } from "./HomeCardImage";

export interface LeaderPieItem {
  key: string;
  label: string;
  value: number;
  displayValue: string;
  isOther?: boolean;
  card?: HomeCardPreview;
}

interface PieSlice extends LeaderPieItem {
  ratio: number;
  startAngle: number;
  endAngle: number;
  midAngle: number;
  pathD: string;
  isFullCircle: boolean;
  imgX: number;
  imgY: number;
  imgW: number;
  imgH: number;
  edgeX: number;
  edgeY: number;
  elbowX: number;
  elbowY: number;
  side: "left" | "right";
  labelX: number;
  labelY: number;
}

const VIEW_W = 620;
const VIEW_H = 500;
const CX = VIEW_W / 2;
const CY = VIEW_H / 2;
const RADIUS = 186;
const MIN_LABEL_GAP = 26;
const LABEL_PAD_Y = 22;

const COLOR_DOT_MAP: Record<string, string> = {
  红: "#dc2626",
  绿: "#16a34a",
  蓝: "#2563eb",
  紫: "#9333ea",
  黑: "#334155",
  黄: "#eab308",
};

function primaryDotColor(color?: string): string | null {
  if (!color) return null;
  for (const ch of color) {
    if (COLOR_DOT_MAP[ch]) return COLOR_DOT_MAP[ch];
  }
  return null;
}

function truncateLabel(text: string, maxChars = 8): string {
  return text.length > maxChars ? `${text.slice(0, maxChars - 1)}…` : text;
}

function buildWedgePath(cx: number, cy: number, r: number, start: number, end: number): string {
  const x1 = cx + Math.cos(start) * r;
  const y1 = cy + Math.sin(start) * r;
  const x2 = cx + Math.cos(end) * r;
  const y2 = cy + Math.sin(end) * r;
  const largeArc = end - start > Math.PI ? 1 : 0;
  return `M ${cx.toFixed(2)} ${cy.toFixed(2)} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
}

function wedgeBounds(cx: number, cy: number, r: number, start: number, end: number) {
  const xs = [cx, cx + Math.cos(start) * r, cx + Math.cos(end) * r];
  const ys = [cy, cy + Math.sin(start) * r, cy + Math.sin(end) * r];
  const startStep = Math.ceil(start / (Math.PI / 2));
  const endStep = Math.floor(end / (Math.PI / 2));
  for (let k = startStep; k <= endStep; k++) {
    const angle = k * (Math.PI / 2);
    xs.push(cx + Math.cos(angle) * r);
    ys.push(cy + Math.sin(angle) * r);
  }
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
  };
}

function resolveVerticalCollisions(items: Array<{ idx: number; desiredY: number }>) {
  if (items.length === 0) return new Map<number, number>();
  const sorted = [...items].sort((a, b) => a.desiredY - b.desiredY);
  const ys = sorted.map((item) => Math.max(LABEL_PAD_Y, Math.min(VIEW_H - LABEL_PAD_Y, item.desiredY)));

  for (let i = 1; i < ys.length; i++) {
    if (ys[i] - ys[i - 1] < MIN_LABEL_GAP) {
      ys[i] = ys[i - 1] + MIN_LABEL_GAP;
    }
  }
  const maxY = VIEW_H - LABEL_PAD_Y;
  if (ys[ys.length - 1] > maxY) {
    ys[ys.length - 1] = maxY;
    for (let i = ys.length - 2; i >= 0; i--) {
      if (ys[i + 1] - ys[i] < MIN_LABEL_GAP) {
        ys[i] = ys[i + 1] - MIN_LABEL_GAP;
      }
    }
  }
  const result = new Map<number, number>();
  sorted.forEach((item, i) => result.set(item.idx, ys[i]));
  return result;
}

export default function LeaderUsagePieChart({
  items,
  ariaLabel,
  activeLeader,
  onHoverLeader,
  onSelectLeader,
}: {
  items: LeaderPieItem[];
  ariaLabel: string;
  activeLeader: string | null;
  onHoverLeader: (leaderNumber: string | null, card?: HomeCardPreview, targetEl?: HTMLElement, pointerType?: string) => void;
  onSelectLeader: (leaderNumber: string) => void;
}) {
  const uid = useId().replace(/:/g, "");

  const slices = useMemo<PieSlice[]>(() => {
    const valid = items.filter((item) => item.value > 0);
    const total = valid.reduce((sum, item) => sum + item.value, 0);
    if (total <= 0) return [];

    let cursor = -Math.PI / 2;
    const rawSlices = valid.map((entry) => {
      const ratio = entry.value / total;
      const sweep = ratio * Math.PI * 2;
      const startAngle = cursor;
      const endAngle = cursor + sweep;
      cursor = endAngle;
      const midAngle = (startAngle + endAngle) / 2;
      const isFullCircle = sweep >= Math.PI * 2 - 0.0005;
      const pathD = isFullCircle
        ? buildWedgePath(CX, CY, RADIUS, startAngle, startAngle + Math.PI)
        : buildWedgePath(CX, CY, RADIUS, startAngle, endAngle);

      const bounds = isFullCircle
        ? { minX: CX - RADIUS, maxX: CX + RADIUS, minY: CY - RADIUS, maxY: CY + RADIUS }
        : wedgeBounds(CX, CY, RADIUS, startAngle, endAngle);
      const boxW = bounds.maxX - bounds.minX;
      const boxH = bounds.maxY - bounds.minY;

      const anchorR = ratio > 0.3 ? RADIUS * 0.48 : RADIUS * 0.6;
      const anchorX = CX + Math.cos(midAngle) * anchorR;
      const anchorY = CY + Math.sin(midAngle) * anchorR;

      const minCoverW = Math.max(boxW * 1.08, RADIUS * 0.92);
      const minCoverH = Math.max(boxH * 1.15, minCoverW * 1.4);
      const imgW = Math.max(minCoverW, minCoverH / 1.4);
      const imgH = imgW * 1.4;

      const imgX = Math.max(bounds.maxX - imgW, Math.min(bounds.minX, anchorX - imgW / 2));
      const focusY = entry.isOther ? 0.28 : 0.34;
      const imgY = Math.max(bounds.maxY - imgH, Math.min(bounds.minY, anchorY - imgH * focusY));

      const cosM = Math.cos(midAngle);
      const sinM = Math.sin(midAngle);
      const side: "left" | "right" = cosM >= -0.02 ? "right" : "left";

      return {
        ...entry,
        isOther: Boolean(entry.isOther),
        ratio,
        startAngle,
        endAngle,
        midAngle,
        pathD,
        isFullCircle,
        imgX,
        imgY,
        imgW,
        imgH,
        edgeX: CX + cosM * (RADIUS + 2),
        edgeY: CY + sinM * (RADIUS + 2),
        elbowX: CX + cosM * (RADIUS + 16),
        elbowY: CY + sinM * (RADIUS + 16),
        side,
        labelX: side === "right" ? CX + RADIUS + 28 : CX - RADIUS - 28,
        labelY: CY + sinM * (RADIUS + 18),
      };
    });

    const leftItems = rawSlices
      .map((s, idx) => ({ idx, desiredY: s.labelY, side: s.side }))
      .filter((s) => s.side === "left");
    const rightItems = rawSlices
      .map((s, idx) => ({ idx, desiredY: s.labelY, side: s.side }))
      .filter((s) => s.side === "right");

    const leftY = resolveVerticalCollisions(leftItems);
    const rightY = resolveVerticalCollisions(rightItems);

    return rawSlices.map((slice, idx) => ({
      ...slice,
      labelY: (slice.side === "left" ? leftY.get(idx) : rightY.get(idx)) ?? slice.labelY,
    }));
  }, [items]);

  if (slices.length === 0) return null;

  return (
    <div className="relative w-full select-none max-sm:overflow-hidden">
      <svg
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        role="img"
        aria-label={ariaLabel}
        className="h-auto w-full overflow-visible max-sm:mx-[-8%] max-sm:w-[116%]"
      >
        <defs>
          {slices.map((slice, index) => (
            <clipPath key={slice.key} id={`${uid}-clip-${index}`}>
              {slice.isFullCircle ? <circle cx={CX} cy={CY} r={RADIUS} /> : <path d={slice.pathD} />}
            </clipPath>
          ))}
        </defs>

        {slices.map((slice, index) => {
          const isActive = activeLeader === slice.key;
          const isDimmed = activeLeader !== null && !isActive;
          const pop = isActive ? 6 : 0;
          const tx = Math.cos(slice.midAngle) * pop;
          const ty = Math.sin(slice.midAngle) * pop;
          const dotColor = primaryDotColor(slice.card?.color);
          const imageHref = slice.isOther
            ? OTHER_PANDAMAN_SRC
            : slice.card
              ? displaySrc(slice.card.image)
              : null;

          return (
            <g
              key={slice.key}
              transform={`translate(${tx.toFixed(2)}, ${ty.toFixed(2)})`}
              className="transition-[transform,opacity] duration-150 ease-out"
              style={{ opacity: isDimmed ? 0.55 : 1, cursor: slice.isOther ? "default" : "pointer" }}
              onPointerEnter={(e) => {
                if (slice.isOther) {
                  onHoverLeader(slice.key);
                  return;
                }
                onHoverLeader(slice.key, slice.card, e.currentTarget as unknown as HTMLElement, e.pointerType);
              }}
              onPointerLeave={() => onHoverLeader(null)}
              onClick={() => {
                if (!slice.isOther) onSelectLeader(slice.key);
              }}
            >
              <g clipPath={`url(#${uid}-clip-${index})`}>
                <rect
                  x={CX - RADIUS}
                  y={CY - RADIUS}
                  width={RADIUS * 2}
                  height={RADIUS * 2}
                  fill={dotColor ?? "var(--color-surface-subtle)"}
                  fillOpacity={0.22}
                />
                {imageHref && (
                  <image
                    href={imageHref}
                    x={slice.imgX}
                    y={slice.imgY}
                    width={slice.imgW}
                    height={slice.imgH}
                    preserveAspectRatio="xMidYMid slice"
                  />
                )}
                <rect
                  x={CX - RADIUS}
                  y={CY - RADIUS}
                  width={RADIUS * 2}
                  height={RADIUS * 2}
                  fill="#000"
                  fillOpacity={isActive ? 0.04 : 0.12}
                />
              </g>
              {slice.isFullCircle ? (
                <circle
                  cx={CX}
                  cy={CY}
                  r={RADIUS}
                  fill="none"
                  stroke={isActive ? "var(--color-primary)" : "var(--color-surface)"}
                  strokeWidth={isActive ? 2.5 : 2}
                />
              ) : (
                <path
                  d={slice.pathD}
                  fill="none"
                  stroke={isActive ? "var(--color-primary)" : "var(--color-surface)"}
                  strokeWidth={isActive ? 2.5 : 2}
                  strokeLinejoin="round"
                />
              )}
            </g>
          );
        })}

        <circle
          cx={CX}
          cy={CY}
          r={RADIUS}
          fill="none"
          stroke="var(--color-outline-strong)"
          strokeWidth={1}
          pointerEvents="none"
        />

        {slices.map((slice) => {
          const isActive = activeLeader === slice.key;
          const isDimmed = activeLeader !== null && !isActive;
          const dotColor = primaryDotColor(slice.card?.color);
          const textAnchor = slice.side === "right" ? "start" : "end";
          const lineEndX = slice.side === "right" ? slice.labelX - 5 : slice.labelX + 5;
          const shortName = truncateLabel(slice.label, 8);

          return (
            <g
              key={`${slice.key}-label`}
              className="hidden transition-opacity duration-150 sm:inline"
              style={{ opacity: isDimmed ? 0.45 : 1, cursor: slice.isOther ? "default" : "pointer" }}
              onPointerEnter={(e) => {
                if (slice.isOther) {
                  onHoverLeader(slice.key);
                  return;
                }
                onHoverLeader(slice.key, slice.card, e.currentTarget as unknown as HTMLElement, e.pointerType);
              }}
              onPointerLeave={() => onHoverLeader(null)}
              onClick={() => {
                if (!slice.isOther) onSelectLeader(slice.key);
              }}
            >
              <polyline
                points={`${slice.edgeX.toFixed(1)},${slice.edgeY.toFixed(1)} ${slice.elbowX.toFixed(1)},${slice.labelY.toFixed(1)} ${lineEndX.toFixed(1)},${slice.labelY.toFixed(1)}`}
                fill="none"
                stroke={isActive ? "var(--color-primary)" : "var(--color-outline-strong)"}
                strokeWidth={isActive ? 1.5 : 1}
              />
              {dotColor && <circle cx={lineEndX} cy={slice.labelY} r={2.5} fill={dotColor} />}
              <text
                x={slice.labelX}
                y={slice.labelY}
                textAnchor={textAnchor}
                dominantBaseline="central"
                fontSize="12.5"
                fontWeight={isActive ? 700 : 500}
                fill={isActive ? "var(--color-primary)" : "var(--color-on-surface)"}
              >
                {shortName}
                <tspan
                  dx="3"
                  fontFamily="var(--font-mono, ui-monospace, monospace)"
                  fontWeight={600}
                  fill={isActive ? "var(--color-primary)" : "var(--color-on-surface-muted)"}
                >
                  {slice.displayValue}
                </tspan>
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
