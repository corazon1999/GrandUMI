"use client";

import Link from "next/link";
import { createLucideIcon, Flame, Leaf, Moon, Waves } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { loadCardSet } from "@/data/CardLoader";
import type { HomeUpdates } from "@/data/changelog";
import { selectHomeBatchCards } from "@/data/homeEditorial.mjs";
import { CLIENT_BUILD_COMMIT } from "@/lib/clientBuild";
import homeCatalog from "@/data/homeCatalog.generated.json";
import { useContentVersion } from "@/hooks/useCardArtVersion";
import HomeCardImage, { type HomeCardPreview } from "./HomeCardImage";
import VolumeCoverCarousel from "./VolumeCoverCarousel";
import HomeMarketPreview from "./HomeMarketPreview";
import { builderHref, HOME_COLORS, type HomeLocation } from "./homeLocation";
import styles from "./Campaign.module.css";

const FOCUS = styles.focus;
const CONTROL = "inline-flex min-h-11 items-center justify-center gap-2 text-sm font-bold " + styles.control;
const ACTION = CONTROL + " px-3";
const PRIMARY = CONTROL + " px-4 " + styles.primary;
const PANEL = "min-w-0 " + styles.panel;
const TwinRocks = createLucideIcon("TwinRocks", [
  ["path", { d: "M15.7 10.5 14 4.8H6.2C5.6 8.3 4 11.4 2 13.5l.4 4.8h8.2", key: "back" }],
  ["path", { d: "M10.4 15.5c1.5-1.3 2.4-3.1 3-5h5.4c.7 1.9 1.9 3.5 3.2 4.7l-.3 4.2H10.8z", key: "front" }],
]);
const Starlight = createLucideIcon("Starlight", [
  ["path", { d: "M9.5 3.5Q11 11.6 17.8 13.2Q11 14.8 9.5 23Q8 14.8 1.2 13.2Q8 11.6 9.5 3.5Z", fill: "currentColor", stroke: "none", key: "large" }],
  ["path", { d: "M18.8 1Q19.6 4.9 23.2 5.8Q19.6 6.7 18.8 10.6Q18 6.7 14.4 5.8Q18 4.9 18.8 1Z", fill: "currentColor", stroke: "none", key: "small" }],
]);
const COLOR_MARKS = { 红: Flame, 绿: Leaf, 蓝: Waves, 紫: Moon, 黑: TwinRocks, 黄: Starlight } as const;

interface HomeLandingProps {
  updates: HomeUpdates;
  playLabel: string;
  onNavigate: (next: HomeLocation) => void;
  onOpenChangelog: (id?: string) => void;
  onOpenFeedback: () => void;
}

function ColorShortcuts({ onNavigate }: Pick<HomeLandingProps, "onNavigate">) {
  return HOME_COLORS.map((color) => {
    const Icon = COLOR_MARKS[color];
    const label = "查看" + color + "色卡牌";
    return (
      <button
        key={color}
        type="button"
        data-card-color={color}
        aria-label={label}
        className={styles.control + " " + styles.chip + " inline-grid min-h-11 place-items-center hover:z-10 focus-visible:z-10"}
        onClick={() => onNavigate({ view: "catalog", catalog: { color } })}
      >
        <Icon size={22} strokeWidth={Icon === Moon ? 1.5 : 2.3} fill={Icon === Moon ? "currentColor" : "none"} aria-hidden="true" />
        <span aria-hidden="true" className={styles.colorHint}>{color}</span>
      </button>
    );
  });
}

function SectionHeading({ id, title, action }: {
  id: string;
  title: string;
  action: ReactNode;
}) {
  return (
    <div className={styles.headingRow + " mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-2 @[640px]:mb-4"}>
      <h2 id={id} className={styles.heading + " text-2xl tracking-tight @[900px]:text-3xl"}>{title}</h2>
      {action}
    </div>
  );
}

function MiniCard({ card, onClick }: { card: HomeCardPreview; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={card.name + " " + card.number + " 详情"} className={PANEL + " group flex h-full w-full flex-col overflow-hidden text-left " + FOCUS}>
      <HomeCardImage card={card} sizes="(min-width: 1024px) min(13vw, 15rem), (min-width: 640px) 24vw, 48vw" className="aspect-[128/179] w-full shrink-0 object-contain transition-[filter] group-hover:brightness-110" />
      <span className="block w-full truncate px-2.5 pt-2 text-sm font-bold" title={card.name}>{card.name}</span>
      <span className={styles.muted + " flex w-full justify-between gap-1 px-2.5 pb-2 text-xs"}>{card.number}<span className={styles.accent}>{card.rarity}</span></span>
      {card.pending && <span className={styles.accent + " mx-2.5 mb-2 line-clamp-1 text-xs"}>效果开发中</span>}
    </button>
  );
}

export default function HomeLanding({ updates, playLabel, onNavigate, onOpenChangelog, onOpenFeedback }: HomeLandingProps) {
  const [batchIndex, setBatchIndex] = useState(0);
  const batch = homeCatalog.batches[batchIndex];
  const contentVersion = useContentVersion();
  const [loadedBatch, setLoadedBatch] = useState<{ id: string; count: number; cards: HomeCardPreview[] }>();
  const recent = loadedBatch?.id === batch.id ? loadedBatch : batch;

  useEffect(() => {
    let active = true;
    void Promise.all(batch.sets.map(loadCardSet)).then((sets) => {
      if (!active) return;
      const { count, cards } = selectHomeBatchCards(batch, sets.flat());
      setLoadedBatch({
        id: batch.id,
        count,
        cards: cards.map((card) => ({
          number: card.number,
          name: card.name,
          color: card.color,
          rarity: card.rarity,
          image: card.sprites[0] ?? card.sprite,
          fallbackImage: card.image,
          pending: card.playability === "pending",
        })),
      });
    }).catch(() => { /* 资料暂不可用时保留已有预览。 */ });
    return () => { active = false; };
  }, [batch, contentVersion]);

  const showCard = (number: string) => onNavigate({ view: "catalog", catalog: { query: number, card: number } });
  const play = () => onNavigate({ view: "lobby" });

  return (
    <div data-home-landing className={styles.landing + " h-full min-h-0 min-w-0 overflow-y-auto overscroll-contain"}>
      <div className={styles.content}>
        <section data-home-section="hero" aria-labelledby="grandumi-home-title" className={styles.hero}>
          <VolumeCoverCarousel />
          <div className={styles.heroIntro}>
            <h1 id="grandumi-home-title" className={styles.heroTitle + " text-[clamp(1.65rem,3.25cqw,4rem)] leading-[1.12] font-black tracking-tight"}>卡查，构筑，对战</h1>
            <div className={styles.heroCount + " mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold @[820px]:mt-3"} data-home-card-count>
              <span>{homeCatalog.cardCount.toLocaleString("zh-CN")} 张卡牌</span><span>{homeCatalog.setCount} 个卡集</span>
            </div>
          </div>
          <form role="search" className={styles.searchForm + " flex min-w-0 gap-2"} onSubmit={(event) => {
            event.preventDefault();
            const query = String(new FormData(event.currentTarget).get("query") ?? "").trim();
            onNavigate({ view: "catalog", catalog: { query } });
          }}>
            <label className={styles.searchBox + " flex min-w-0 flex-1 items-center gap-3 px-3"}>
              <span aria-hidden="true" className={styles.searchIcon} />
              <input type="search" name="query" maxLength={150} aria-label="搜索卡名、卡号或关键词" placeholder="搜索卡名、卡号或关键词" className="h-[2.875rem] min-w-0 flex-1 text-base" />
            </label>
            <button type="submit" className={PRIMARY + " min-h-12"}>搜索</button>
          </form>
          <div aria-label="按颜色搜卡" className={styles.heroColors + " grid grid-cols-6 gap-1.5 @[900px]:gap-2"}>
            <ColorShortcuts onNavigate={onNavigate} />
          </div>
          <div className={styles.heroActions + " flex flex-wrap gap-2"}>
            <Link href={builderHref()} className={ACTION}>构建卡组 <span aria-hidden="true">↗</span></Link>
            <button type="button" onClick={play} className={ACTION}>{playLabel} <span aria-hidden="true">→</span></button>
          </div>
        </section>

        <section data-home-section="recent" aria-labelledby="home-recent-title" className={styles.shelf + " px-3 pt-3 pb-3 @[820px]:px-4"}>
          <SectionHeading id="home-recent-title" title="最近收录" action={<button type="button" onClick={() => onNavigate({ view: "catalog", catalog: { sets: batch.sets } })} className={ACTION}>查看该批次全部卡牌 <span aria-hidden="true">↗</span></button>} />
          <div role="group" aria-label="切换收录批次" className="mb-3 flex flex-wrap gap-1.5">
            {homeCatalog.batches.map((option, index) => <button key={option.id} type="button" aria-pressed={batchIndex === index} onClick={() => setBatchIndex(index)} className={ACTION}><span aria-hidden="true" className={styles.selectionMark} />{option.name}</button>)}
          </div>
          <p className={styles.muted + " mb-2 text-xs"}>{batch.name} · 当前收录 {recent.count} 张</p>
          <div className="grid grid-cols-2 gap-2 @[640px]:grid-cols-4 @[1024px]:grid-cols-7 @[1024px]:gap-3">
            {recent.cards.map((card) => <MiniCard key={card.number} card={card} onClick={() => showCard(card.number)} />)}
          </div>
        </section>

        <HomeMarketPreview leaders={homeCatalog.leaders} onNavigate={onNavigate} />

        <footer data-home-section="updates">
          <section aria-labelledby="grandumi-home-update">
            <SectionHeading id="grandumi-home-update" title="最近更新" action={<button type="button" onClick={() => onOpenChangelog()} className={ACTION}>近 30 天更新日志 <span aria-hidden="true">↗</span></button>} />
            <div className="grid gap-2 @[930px]:grid-cols-3 @[930px]:gap-3">
              {updates.length === 0 && <p className={styles.muted + " text-sm"}>近 30 天暂无更新。</p>}
              {updates.map((entry, index) => (
                <article key={entry.id} className={PANEL + " flex flex-col p-3 @[640px]:p-4"}>
                  {index === 0 && <span data-no-i18n className={styles.statAccent + " mb-1 select-all font-mono text-xs"}>v{entry.version}{CLIENT_BUILD_COMMIT !== "unknown" && `+${CLIENT_BUILD_COMMIT.slice(0, 8)}`}</span>}
                  <time dateTime={entry.date} className={styles.statAccent + " text-xs"}>{entry.date}</time>
                  <h3 className="mt-1 font-black">{entry.title}</h3>
                  <ul className="mt-2 flex-1 list-disc space-y-1 pl-4 text-xs leading-5 opacity-90">
                    {entry.items.map((item) => <li key={item} className="line-clamp-2">{item}</li>)}
                  </ul>
                  <button type="button" onClick={() => onOpenChangelog(entry.id)} aria-label={index === 0 ? "查看版本详情" : "查看" + entry.title} className={ACTION + " mt-3 self-start"}>查看更新 <span aria-hidden="true">→</span></button>
                </article>
              ))}
            </div>
          </section>
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
            <button type="button" onClick={onOpenFeedback} className={ACTION}>反馈问题</button>
            <aside aria-label="项目免责声明" className={styles.muted + " max-w-4xl grow px-1 text-xs leading-5"}>
              本项目为独立学术研究项目，与任何卡牌游戏的发行商、版权方或商标权利人均无隶属、授权或合作关系。相关商标、卡牌名称及美术素材归各自权利人所有。本平台不提供付费服务。
            </aside>
          </div>
        </footer>
      </div>
    </div>
  );
}
