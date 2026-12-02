"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import coverIsbns from "@/data/volumeCoverIsbns.json";
import styles from "./Campaign.module.css";

const TOTAL_VOLUMES = coverIsbns.length;
const INTERVAL_MS = 6000;

function adjacent(volume: number, offset: number) {
  return (volume - 1 + offset + TOTAL_VOLUMES) % TOTAL_VOLUMES + 1;
}

export default function VolumeCoverCarousel() {
  const [volume, setVolume] = useState(1);
  const [playing, setPlaying] = useState(true);
  const [inView, setInView] = useState(false);
  const [visibleTab, setVisibleTab] = useState(true);
  const [hovered, setHovered] = useState(false);
  const root = useRef<HTMLElement>(null);

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const syncMotion = () => setPlaying(!motion.matches);
    const syncVisibility = () => setVisibleTab(!document.hidden);
    syncMotion();
    syncVisibility();
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting));
    if (root.current) observer.observe(root.current);
    document.addEventListener("visibilitychange", syncVisibility);
    motion.addEventListener("change", syncMotion);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", syncVisibility);
      motion.removeEventListener("change", syncMotion);
    };
  }, []);

  useEffect(() => {
    if (!playing || !visibleTab || !inView || hovered) return;
    const timer = window.setInterval(() => setVolume(current => adjacent(current, 1)), INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [playing, visibleTab, inView, hovered]);

  function turn(offset: number) {
    setPlaying(false);
    setVolume(current => adjacent(current, offset));
  }

  return (
    <section ref={root} aria-label="航海王单行本封面" aria-roledescription="轮播"
      className={styles.coverGallery}
      onPointerEnter={event => { if (event.pointerType === "mouse") setHovered(true); }}
      onPointerLeave={() => setHovered(false)}
      onFocusCapture={event => { if (event.target.matches(":focus-visible")) setPlaying(false); }}
      onKeyDown={event => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          turn(event.key === "ArrowLeft" ? -1 : 1);
        }
      }}
    >
      <div className={styles.coverScene}>
        {([-1, 0, 1] as const).map(offset => {
          const number = adjacent(volume, offset);
          const active = offset === 0;
          return (
            <a key={number} className={styles.coverSlide} data-offset={offset}
              href={active ? `https://one-piece.com/comics/o${number}/index.html` : undefined}
              target={active ? "_blank" : undefined} rel={active ? "noopener noreferrer" : undefined}
              aria-label={active ? `查看《航海王》第 ${number} 卷官方书目（新窗口）` : undefined}
              aria-hidden={active ? undefined : true} tabIndex={active ? 0 : -1}
            >
              <img src={`/volume-covers/${coverIsbns[number - 1]}.webp`}
                alt={active ? `《航海王》日版单行本第 ${number} 卷封面` : ""}
                width={667} height={1040} decoding="async" draggable={false} />
            </a>
          );
        })}
      </div>
      <div className={styles.coverControls}>
        <button type="button" aria-label="上一卷" onClick={() => turn(-1)}><ChevronLeft aria-hidden="true" /></button>
        <span aria-live={playing ? "off" : "polite"} aria-atomic="true">
          第 <strong>{String(volume).padStart(2, "0")}</strong> 卷 <small>/ {TOTAL_VOLUMES}</small>
        </span>
        <button type="button" aria-label={playing ? "暂停轮播" : "播放轮播"} onClick={() => setPlaying(current => !current)}>
          {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
        </button>
        <button type="button" aria-label="下一卷" onClick={() => turn(1)}><ChevronRight aria-hidden="true" /></button>
      </div>
    </section>
  );
}
