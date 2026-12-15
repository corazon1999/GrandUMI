"use client";

import { useLayoutEffect, useRef } from "react";
import { GripVertical } from "lucide-react";
import ui from "./Workbench.module.css";

const preference = "deckEditor_poolWidth";
const initial = 37;

export default function ColumnDivider() {
  const handle = useRef<HTMLDivElement>(null);
  function resize(value: number, save = false) {
    const divider = handle.current;
    const grid = divider?.parentElement;
    if (!divider || !grid) return;
    const ratio = Math.max(29, Math.min(50, Math.round(value)));
    grid.style.setProperty("--pool-width", ratio + "%");
    divider.setAttribute("aria-valuenow", String(ratio));
    if (save) {
      try { localStorage.setItem(preference, String(ratio)); } catch { /* 当次调整仍生效 */ }
    }
  }
  useLayoutEffect(() => {
    try {
      const value = Number(localStorage.getItem(preference));
      if (Number.isFinite(value) && value > 0) resize(value);
    } catch { /* 保留默认宽度 */ }
  }, []);
  return <div ref={handle} role="separator" tabIndex={0} aria-orientation="vertical"
    aria-label="调整卡牌池宽度" aria-valuemin={29} aria-valuemax={50} aria-valuenow={initial}
    className={ui.divider} title="拖动或使用方向键调整栏宽，双击恢复默认"
    onPointerDown={e => { if (e.button === 0) e.currentTarget.setPointerCapture(e.pointerId); }}
    onPointerMove={e => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      const box = e.currentTarget.parentElement!.getBoundingClientRect();
      resize((e.clientX - box.left - e.currentTarget.offsetWidth / 2) / box.width * 100);
    }}
    onLostPointerCapture={e => resize(Number(e.currentTarget.getAttribute("aria-valuenow")), true)}
    onDoubleClick={() => resize(initial, true)}
    onKeyDown={e => {
      const value = Number(e.currentTarget.getAttribute("aria-valuenow"));
      if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home") {
        e.preventDefault();
        resize(e.key === "Home" ? initial : value + (e.key === "ArrowLeft" ? -1 : 1), true);
      }
    }}>
    <span><GripVertical size={18}/></span>
  </div>;
}
