"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import artwork from "@/data/volumeArtwork.json";
import styles from "./Campaign.module.css";

const SLIDE_MS = 20_000;
const FADE_MS = 450;
const PAN_MS = SLIDE_MS - FADE_MS;
// 每卷从约 30% 移至 70%，轮播放慢时保持相同取景范围。
const PAN_OFFSET_PERCENT = 19.9;
const PLACEMENTS = {
  home: {
    className: styles.coverGallery,
    sizes: "(max-width: 820px) max(100vw, 42rem), 100vw",
  },
  lobby: {
    className: styles.lobbyGallery,
    sizes: "(max-width: 38rem) max(90vw, 26rem), min(68vw, 41rem)",
  },
  deck: {
    className: styles.deckGallery,
    sizes: "max(min(57vw, 55rem), 28rem)",
  },
};
type Placement = keyof typeof PLACEMENTS;
const artUrl = (index: number, width: number) => `/volume-art-hd/${width}/${artwork[index].isbn}.webp`;
const artSources = (index: number, compact: boolean) => (compact ? [480, 640] : [1024, 2048])
  .map(width => `${artUrl(index, width)} ${width}w`).join(", ");

function ArtworkSlide({ index, placement, compact, canRotate, onNext }: {
  index: number;
  placement: Placement;
  compact: boolean;
  canRotate: boolean;
  onNext: (index: number) => void;
}) {
  const art = artwork[index];
  const volume = index + 1;
  const sizes = compact ? (placement === "home" ? "100vw" : "88vw") : PLACEMENTS[placement].sizes;
  const fallbackWidth = compact ? 640 : 2048;
  const Frame = placement === "home" ? "a" : "div";
  const link = placement === "home" ? {
    href: `https://one-piece.com/comics/o${volume}/index.html`,
    target: "_blank", rel: "noopener noreferrer",
    "aria-label": `查看《航海王》第 ${volume} 卷官方书目（新窗口）`,
  } : {};
  const [loaded, setLoaded] = useState(false);
  const [panFinished, setPanFinished] = useState(false);
  const [next, setNext] = useState<number | null>(null);

  useEffect(() => {
    if (!loaded || !canRotate || next !== null) return;
    let cancelled = false;
    let retry: number | undefined;
    let image: HTMLImageElement | undefined;
    let candidates: number[] = [];
    async function preload() {
      if (candidates.length === 0) {
        candidates = artwork.map((_, i) => i).filter(i => i !== index);
      }
      const draw = Math.floor(Math.random() * candidates.length);
      const [candidate] = candidates.splice(draw, 1);
      image = new Image();
      image.fetchPriority = "low";
      image.sizes = sizes;
      image.srcset = artSources(candidate, compact);
      image.src = artUrl(candidate, fallbackWidth);
      try {
        await image.decode();
        if (!cancelled) setNext(candidate);
      } catch {
        // 保留当前插画，下次从还没尝试的卷中重新抽取。
        if (!cancelled) retry = window.setTimeout(preload, SLIDE_MS);
      }
    }
    retry = window.setTimeout(preload, PAN_MS - 3_000);
    return () => {
      cancelled = true;
      window.clearTimeout(retry);
      if (image && !image.complete) {
        image.removeAttribute("src");
        image.removeAttribute("srcset");
      }
    };
  }, [index, compact, fallbackWidth, loaded, canRotate, next, sizes]);

  return (
    <Frame className={styles.artWindow} {...link}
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
          <img sizes={sizes} srcSet={artSources(index, compact)} src={artUrl(index, fallbackWidth)} decoding="async"
            alt={`《航海王》第 ${volume} 卷插画`} draggable={false}
            onLoad={() => setLoaded(true)} onError={() => { setLoaded(true); setPanFinished(true); }} />
        </span>
      </span>
    </Frame>
  );
}

export default function VolumeCoverCarousel({ placement = "home", paused = false }: { placement?: Placement; paused?: boolean }) {
  const [index, setIndex] = useState<number | null>(null);
  const [canRotate, setCanRotate] = useState(false);
  const [compact, setCompact] = useState(true);
  const root = useRef<HTMLElement>(null);

  useEffect(() => {
    setIndex(Math.floor(Math.random() * artwork.length));
    const viewport = window.matchMedia("(max-width: 820px), (pointer: coarse) and (max-height: 520px)");
    const updateSize = () => setCompact(viewport.matches);
    updateSize();
    viewport.addEventListener("change", updateSize);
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
      viewport.removeEventListener("change", updateSize);
      document.removeEventListener("visibilitychange", sync);
      motion.removeEventListener("change", sync);
    };
  }, []);

  return (
    <section ref={root} className={PLACEMENTS[placement].className}
      aria-label="航海王单行本插画" aria-roledescription="轮播" aria-hidden={placement !== "home" || undefined}>
      {index === null
        ? <noscript><ArtworkSlide placement={placement} index={0} compact canRotate={false} onNext={setIndex} /></noscript>
        : <ArtworkSlide placement={placement} key={index} index={index} compact={compact} canRotate={canRotate && !paused} onNext={setIndex} />}
    </section>
  );
}
