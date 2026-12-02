"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import artwork from "@/data/volumeArtwork.json";
import styles from "./Campaign.module.css";

const SLIDE_MS = 20_000;
const FADE_MS = 450;
const PAN_MS = SLIDE_MS - FADE_MS;
// 每卷从约 30% 移至 70%，轮播放慢时保持相同取景范围。
const PAN_OFFSET_PERCENT = 19.9;
const ART_SIZES = "(max-width: 820px) max(100vw, 42rem), 100vw";
const artUrl = (index: number, width: number) => `/volume-art-hd/${width}/${artwork[index].isbn}.webp`;
const artSources = (index: number) => `${artUrl(index, 1024)} 1024w, ${artUrl(index, 2048)} 2048w`;

function ArtworkSlide({ index, canRotate, onNext }: {
  index: number;
  canRotate: boolean;
  onNext: (index: number) => void;
}) {
  const art = artwork[index];
  const volume = index + 1;
  const [loaded, setLoaded] = useState(false);
  const [panFinished, setPanFinished] = useState(false);
  const [next, setNext] = useState<number | null>(null);

  useEffect(() => {
    if (!canRotate || next !== null) return;
    let cancelled = false;
    let retry: number | undefined;
    let candidates: number[] = [];
    async function preload() {
      if (candidates.length === 0) {
        candidates = artwork.map((_, i) => i).filter(i => i !== index);
      }
      const draw = Math.floor(Math.random() * candidates.length);
      const [candidate] = candidates.splice(draw, 1);
      const image = new Image();
      image.sizes = ART_SIZES;
      image.srcset = artSources(candidate);
      image.src = artUrl(candidate, 2048);
      try {
        await image.decode();
        if (!cancelled) setNext(candidate);
      } catch {
        // 保留当前插画，下次从还没尝试的卷中重新抽取。
        if (!cancelled) retry = window.setTimeout(preload, SLIDE_MS);
      }
    }
    void preload();
    return () => {
      cancelled = true;
      window.clearTimeout(retry);
    };
  }, [index, canRotate, next]);

  return (
    <a className={styles.artWindow} href={`https://one-piece.com/comics/o${volume}/index.html`}
      target="_blank" rel="noopener noreferrer" aria-label={`查看《航海王》第 ${volume} 卷官方书目（新窗口）`}
      data-loaded={loaded} data-running={loaded && canRotate}
      style={{
        "--art-ratio": art.width / art.height,
        "--pan-duration": `${PAN_MS}ms`,
        "--pan-offset": `${PAN_OFFSET_PERCENT}%`,
        "--fade-duration": `${FADE_MS}ms`,
      } as CSSProperties}>
      <span className={styles.artLayer} data-exiting={panFinished && next !== null}
        onAnimationEnd={event => {
          if (event.target === event.currentTarget && panFinished && next !== null && canRotate) onNext(next);
        }}>
        <span className={styles.artCrop} onAnimationEnd={() => setPanFinished(true)}>
          <img sizes={ART_SIZES} srcSet={artSources(index)} src={artUrl(index, 2048)}
            alt={`《航海王》第 ${volume} 卷插画`} draggable={false}
            onLoad={() => setLoaded(true)} onError={() => { setLoaded(true); setPanFinished(true); }} />
        </span>
      </span>
    </a>
  );
}

export default function VolumeCoverCarousel() {
  const [index, setIndex] = useState<number | null>(null);
  const [canRotate, setCanRotate] = useState(false);
  const root = useRef<HTMLElement>(null);

  useEffect(() => {
    setIndex(Math.floor(Math.random() * artwork.length));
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

  return (
    <section ref={root} className={styles.coverGallery} aria-label="航海王单行本插画" aria-roledescription="轮播">
      {index === null
        ? <noscript><ArtworkSlide index={0} canRotate={false} onNext={setIndex} /></noscript>
        : <ArtworkSlide key={index} index={index} canRotate={canRotate} onNext={setIndex} />}
    </section>
  );
}
