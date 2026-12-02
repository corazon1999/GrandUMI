"use client";

import { useEffect, useRef, useState } from "react";
import artwork from "@/data/volumeArtwork.json";
import styles from "./Campaign.module.css";

const INTERVAL_MS = 6000;
const coverUrl = (isbn: string) => `/volume-covers/${isbn}.webp`;

export default function VolumeCoverCarousel() {
  const [index, setIndex] = useState(0);
  const [canRotate, setCanRotate] = useState(false);
  const root = useRef<HTMLElement>(null);
  const art = artwork[index];
  const volume = index + 1;
  const ratio = art.width / art.height;

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let inView = false;
    const sync = () => setCanRotate(inView && !document.hidden && !motion.matches);
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      sync();
    });
    if (root.current) observer.observe(root.current);
    document.addEventListener("visibilitychange", sync);
    motion.addEventListener("change", sync);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", sync);
      motion.removeEventListener("change", sync);
    };
  }, []);

  useEffect(() => {
    if (!canRotate) return;
    let cancelled = false;
    let loading = false;
    let next = (index + 1) % artwork.length;
    const timer = window.setInterval(async () => {
      if (loading) return;
      loading = true;
      const candidate = next;
      next = (next + 1) % artwork.length;
      const image = new Image();
      image.src = coverUrl(artwork[candidate].isbn);
      try {
        await image.decode();
        if (!cancelled) setIndex(candidate);
      } catch {
        // 保留当前插画，下次换卷时继续尝试后续卷。
      } finally {
        loading = false;
      }
    }, INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [index, canRotate]);

  return (
    <section ref={root} className={styles.coverGallery} aria-label="航海王单行本插画" aria-roledescription="轮播">
      <a className={styles.artWindow} style={{ aspectRatio: ratio, width: `min(100cqw, ${100 * ratio}cqh)` }}
        href={`https://one-piece.com/comics/o${volume}/index.html`} target="_blank" rel="noopener noreferrer"
        aria-label={`查看《航海王》第 ${volume} 卷官方书目（新窗口）`}>
        <img key={art.isbn} src={coverUrl(art.isbn)} alt={`《航海王》第 ${volume} 卷插画`} draggable={false}
          style={{ width: `${100 * art.coverWidth / art.width}%`, left: `${-100 * art.left / art.width}%`, top: `${-100 * art.top / art.height}%` }} />
      </a>
    </section>
  );
}
