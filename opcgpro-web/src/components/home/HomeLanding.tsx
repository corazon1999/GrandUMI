"use client";

import Image from "next/image";
import Link from "next/link";
import { createLucideIcon, Flame, Leaf, Moon, Sun, Waves } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { HomeUpdates } from "@/data/changelog";
import { CLIENT_BUILD_COMMIT } from "@/lib/clientBuild";
import homeCatalog from "@/data/homeCatalog.generated.json";
import HomeCardImage, { type HomeCardPreview } from "./HomeCardImage";
import HomeMarketPreview from "./HomeMarketPreview";
import { builderHref, HOME_COLORS, type HomeLocation } from "./homeLocation";
import styles from "./OldPort.module.css";

const FOCUS = styles.focus;
const CONTROL = "inline-flex min-h-11 items-center justify-center gap-2 text-sm font-bold " + styles.control;
const ACTION = CONTROL + " px-3";
const PRIMARY = CONTROL + " px-4 " + styles.primary;
const PANEL = "min-w-0 " + styles.panel;
const TwinRocks = createLucideIcon("TwinRocks", [
  ["path", { d: "M15.7 10.5 14 4.8H6.2C5.6 8.3 4 11.4 2 13.5l.4 4.8h8.2", key: "back" }],
  ["path", { d: "M10.4 15.5c1.5-1.3 2.4-3.1 3-5h5.4c.7 1.9 1.9 3.5 3.2 4.7l-.3 4.2H10.8z", key: "front" }],
]);
const COLOR_MARKS = { 红: Flame, 绿: Leaf, 蓝: Waves, 紫: Moon, 黑: TwinRocks, 黄: Sun } as const;

interface HomeLandingProps {
  updates: HomeUpdates;
  playLabel: string;
  onNavigate: (next: HomeLocation) => void;
  onOpenChangelog: (id?: string) => void;
  onOpenFeedback: () => void;
}

function ColorShortcuts({ onNavigate, showCounts = false }: Pick<HomeLandingProps, "onNavigate"> & { showCounts?: boolean }) {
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
        <span aria-hidden="true" className={styles.colorHint}>
          <span>{color}</span>
          {showCounts && <span>{homeCatalog.colorCounts[color] + " 张"}</span>}
        </span>
      </button>
    );
  });
}

function SectionHeading({ id, title, subtitle, action }: {
  id: string;
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className={styles.headingRow + " mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-2 @[640px]:mb-4"}>
      <div>
        <h2 id={id} className={styles.heading + " text-2xl tracking-tight @[900px]:text-3xl"}>{title}</h2>
        {subtitle && <p className={styles.muted + " mt-1 text-sm leading-5"}>{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

function MiniCard({ card, onClick }: { card: HomeCardPreview; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={card.name + " " + card.number + " 详情"} className={PANEL + " group flex h-full w-full flex-col overflow-hidden text-left " + FOCUS}>
      <HomeCardImage card={card} sizes="(min-width: 1024px) min(13vw, 15rem), (min-width: 640px) 24vw, 48vw" className="aspect-[128/179] w-full object-cover transition-[filter] group-hover:brightness-110" />
      <span className="block w-full truncate px-2.5 pt-2 text-sm font-bold" title={card.name}>{card.name}</span>
      <span className={styles.muted + " flex w-full justify-between gap-1 px-2.5 pb-2 text-xs"}>{card.number}<span className={styles.accent}>{card.rarity}</span></span>
      {card.pending && <span className={styles.accent + " mx-2.5 mb-2 line-clamp-1 text-xs"}>效果开发中</span>}
    </button>
  );
}

function FeeCurve({ curve }: { curve: number[] }) {
  const highest = Math.max(1, ...curve);
  return (
    <figure className={styles.inset + " px-2 pt-2 pb-1.5"}>
      <figcaption className="text-xs font-bold">费用曲线</figcaption>
      <div className="mt-1 grid h-14 grid-cols-6 gap-1.5">
        {curve.map((count, index) => (
          <div key={index} title={(index === 5 ? "5+" : index) + " 费，共 " + count + " 张"} className={styles.muted + " flex min-w-0 flex-col items-center justify-end gap-1 text-[10px] tabular-nums"}>
            <span className={styles.barTrack + " flex h-9 w-full items-end justify-center"}>
              <span className={styles.barFill + " w-full max-w-5"} style={{ height: (count / highest) * 100 + "%" }} />
            </span>
            <span>{index === 5 ? "5+" : index}</span>
          </div>
        ))}
      </div>
    </figure>
  );
}

const PLAY_MODES: readonly { title: string; description: string; destination: HomeLocation }[] = [
  { title: "排位与休闲", description: "选好卡组，和真人对手公开匹配。", destination: { view: "lobby", battleMode: "match" } },
  { title: "好友房", description: "创建房间或输入房间码，和好友约战。", destination: { view: "lobby", battleMode: "friend" } },
  { title: "AI 练习", description: "用自己的卡组和 AI 对局，先练熟出牌节奏。", destination: { view: "lobby", battleMode: "bot" } },
  { title: "赛事", description: "进入赛事区查看活动、赛程和报名。", destination: { view: "tournaments" } },
];

export default function HomeLanding({ updates, playLabel, onNavigate, onOpenChangelog, onOpenFeedback }: HomeLandingProps) {
  const [batchIndex, setBatchIndex] = useState(0);
  const batch = homeCatalog.batches[batchIndex];
  const browse = () => onNavigate({ view: "catalog" });
  const showCard = (number: string) => onNavigate({ view: "catalog", catalog: { query: number, card: number } });
  const play = () => onNavigate({ view: "lobby" });

  return (
    <div data-home-landing className={styles.landing + " h-full min-h-0 min-w-0 overflow-y-auto overscroll-contain"}>
      <div className={styles.content}>
        <section data-home-section="hero" aria-labelledby="grandumi-home-title" className={styles.hero + " relative isolate grid @[820px]:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]"}>
          <div data-home-hero-copy className={styles.heroCopy + " relative order-2 z-20 min-w-0 @[820px]:order-1 @[820px]:self-center"}>
            <h1 id="grandumi-home-title" className={styles.heroTitle + " text-[clamp(1.65rem,3.25cqw,4rem)] leading-[1.12] font-black tracking-tight"}>卡查，构筑，对战</h1>
            <div className={styles.heroCount + " mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold @[820px]:mt-3"} data-home-card-count>
              <span>{homeCatalog.cardCount.toLocaleString("zh-CN")} 张卡牌</span><span>{homeCatalog.setCount} 个卡集</span>
            </div>
            <form role="search" className={styles.searchForm + " mt-3 flex max-w-2xl gap-2 @[820px]:mt-5"} onSubmit={(event) => {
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
            <div aria-label="按颜色搜卡" className="mt-2 grid max-w-[29rem] grid-cols-6 gap-1.5 @[900px]:gap-2">
              <ColorShortcuts onNavigate={onNavigate} />
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link href={builderHref()} className={ACTION}>构建卡组 <span aria-hidden="true">↗</span></Link>
              <button type="button" onClick={play} className={ACTION}>{playLabel} <span aria-hidden="true">→</span></button>
            </div>
          </div>
          <figure data-home-hero-art aria-label="罗杰手举三张新领航" className={styles.heroArt + " relative order-1 min-w-0 @[820px]:order-2"}>
            <div className={styles.rogerScene}>
              <Image src="/home-preview/roger-leaders.webp?v=grip2" alt="" width={1200} height={800} unoptimized loading="eager" className={styles.rogerPortrait} />
              {homeCatalog.hero.map((card) => (
                <button key={card.number} type="button" data-roger-card={card.number} aria-label={card.name + " " + card.number + " 详情"} title={card.name} onClick={() => showCard(card.number)} className={styles.heldCard}>
                  {card.number === "EB06-001"
                    ? <Image src="/home-preview/eb06-001-reveal.webp" alt="" width={450} height={627} unoptimized loading="eager" className="block h-full w-full object-fill" />
                    : <HomeCardImage card={card} sizes="(min-width: 820px) min(11vw, 160px), min(22vw, 98px)" eager className="block h-full w-full object-fill" />}
                </button>
              ))}
              <p className={styles.rogerQuote}>想要我的财宝吗</p>
            </div>
          </figure>
        </section>

        <section data-home-section="explore" aria-labelledby="home-explore-title" className={styles.shelf + " px-3 pt-3 pb-3 @[820px]:px-4"}>
          <SectionHeading id="home-explore-title" title="探索卡库" action={<button type="button" aria-label="浏览卡牌图鉴" onClick={browse} className={ACTION}>打开图鉴 <span aria-hidden="true">↗</span></button>} />
          <div className="grid grid-cols-2 gap-2 @[820px]:grid-cols-4 @[820px]:gap-3">
            <article className={PANEL + " p-2.5 @[640px]:p-3"}>
              <h3 className="font-bold">按卡集</h3>
              <div className="mt-3 flex flex-wrap gap-1">
                {["OP18", "ST37", "ST38", "EB06"].map((set) => <button key={set} type="button" onClick={() => onNavigate({ view: "catalog", catalog: { sets: [set] } })} className={CONTROL + " px-2 text-xs"}>{set}</button>)}
              </div>
            </article>
            <article className={PANEL + " p-2.5 @[640px]:p-3"}>
              <h3 className="font-bold">按颜色</h3>
              <div className="mt-2 grid grid-cols-3 gap-1 @[1000px]:grid-cols-6">
                <ColorShortcuts onNavigate={onNavigate} showCounts />
              </div>
            </article>
            <button type="button" onClick={() => onNavigate({ view: "catalog", catalog: { leaders: true } })} className={PANEL + " relative flex min-h-[6.8rem] items-end overflow-hidden p-2.5 text-left font-bold @[640px]:p-3 " + FOCUS}>
              <span className={styles.inset + " relative z-10 px-2 py-1"}>按领航 <span aria-hidden="true">→</span></span>
              <HomeCardImage card={homeCatalog.hero[0]} className="pointer-events-none absolute -top-2 right-4 h-32 w-[5.5rem] rotate-12 rounded-md border border-white/20 object-cover opacity-65" />
            </button>
            <Link href={builderHref()} className={PANEL + " relative flex min-h-[6.8rem] items-end overflow-hidden p-2.5 text-left font-bold @[640px]:p-3 " + FOCUS}>
              <Image alt="" src="/home-preview/deck-editor.jpg" width={640} height={400} sizes="(max-width: 700px) 45vw, 300px" className="absolute inset-0 h-full w-full object-cover object-top opacity-50" />
              <span className={styles.inset + " relative z-10 px-2 py-1"}>构建卡组 <span aria-hidden="true">→</span></span>
            </Link>
          </div>
        </section>

        <section data-home-section="recent" aria-labelledby="home-recent-title" className={styles.shelf + " px-3 pt-3 pb-3 @[820px]:px-4"}>
          <SectionHeading id="home-recent-title" title="最近收录" action={<button type="button" onClick={() => onNavigate({ view: "catalog", catalog: { sets: batch.sets } })} className={ACTION}>查看该批次全部卡牌 <span aria-hidden="true">↗</span></button>} />
          <div role="group" aria-label="切换收录批次" className="mb-3 flex flex-wrap gap-1.5">
            {homeCatalog.batches.map((option, index) => <button key={option.id} type="button" aria-pressed={batchIndex === index} onClick={() => setBatchIndex(index)} className={ACTION}><span aria-hidden="true" className={styles.selectionMark} />{option.name}</button>)}
          </div>
          <p className={styles.muted + " mb-2 text-xs"}>{batch.name} · 当前收录 {batch.count} 张</p>
          <div className="grid grid-cols-2 gap-2 @[640px]:grid-cols-4 @[1024px]:grid-cols-7 @[1024px]:gap-3">
            {batch.cards.map((card) => <MiniCard key={card.number} card={card} onClick={() => showCard(card.number)} />)}
          </div>
        </section>

        <section data-home-section="leaders" aria-labelledby="home-featured-title">
          <SectionHeading id="home-featured-title" title="精选领航" subtitle="从不同颜色和打法中选择下一副牌的领航。" action={<button type="button" onClick={() => onNavigate({ view: "catalog", catalog: { leaders: true } })} className={ACTION}>查看全部领航 <span aria-hidden="true">↗</span></button>} />
          <div className="grid grid-cols-2 gap-2 @[640px]:grid-cols-3 @[1100px]:grid-cols-6 @[1100px]:gap-3">
            {homeCatalog.featured.map(({ card, approach, description }) => (
              <article key={card.number} className={PANEL + " flex flex-col overflow-hidden"}>
                <button type="button" onClick={() => showCard(card.number)} aria-label={card.name + " " + card.number + " 领航详情"} className={"block w-full overflow-hidden " + FOCUS}>
                  <HomeCardImage card={card} sizes="(min-width: 1100px) min(15vw, 18rem), (min-width: 640px) 32vw, 48vw" className="aspect-[128/179] w-full object-cover hover:brightness-110" />
                </button>
                <div className="flex flex-1 flex-col p-2.5">
                  <span className={styles.statAccent + " text-xs font-bold"}>{approach}</span>
                  <h3 className="mt-1 text-sm font-black">{card.name}</h3>
                  <p className="my-2 flex-1 text-xs leading-5 opacity-90">{description}</p>
                  <Link href={builderHref({ fresh: true, leader: card.number })} aria-label={"使用" + card.name + "组卡"} className={CONTROL + " w-full px-1 text-xs"}>以此为领航组卡</Link>
                </div>
              </article>
            ))}
          </div>
        </section>

        <HomeMarketPreview leaders={homeCatalog.leaders} onNavigate={onNavigate} />

        <section data-home-section="decks" aria-labelledby="home-templates-title">
          <SectionHeading id="home-templates-title" title="推荐卡组" subtitle="三套可直接载入的 50 张组卡示例。" />
          <div className="grid gap-3 @[930px]:grid-cols-3">
            {homeCatalog.templates.map((template) => (
              <article key={template.id} className={PANEL + " flex flex-col p-3 @[640px]:p-4"}>
                <div className="flex min-w-0 items-start gap-3">
                  <button type="button" onClick={() => showCard(template.leader.number)} aria-label={template.leader.name + " " + template.leader.number + " 详情"} className={"w-16 shrink-0 overflow-hidden rounded border " + styles.cardEdge + " " + FOCUS}>
                    <HomeCardImage card={template.leader} className="aspect-[128/179] w-full object-cover" />
                  </button>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-lg font-black">{template.title}</h3>
                    <p className={styles.accent + " mt-1 text-xs font-bold"}>{template.leader.color} · 主卡组 {template.total} 张</p>
                    <p className="mt-1 text-sm leading-5 opacity-90">{template.description}</p>
                  </div>
                </div>
                <div className="my-3 grid flex-1 grid-cols-2 items-end gap-2">
                  <div>
                    <p className={styles.muted + " mb-1 text-xs font-bold"}>核心卡</p>
                    <div className="grid grid-cols-3 gap-1">
                      {template.core.map((card) => <button key={card.number} type="button" onClick={() => showCard(card.number)} aria-label={card.name + " " + card.number + " 详情"} title={card.name} className={"min-h-11 min-w-0 overflow-hidden rounded border " + styles.cardEdge + " " + FOCUS}><HomeCardImage card={card} className="aspect-[128/179] w-full object-cover" /></button>)}
                    </div>
                  </div>
                  <FeeCurve curve={template.curve} />
                </div>
                <Link href={builderHref({ fresh: true, template: template.id })} aria-label={"用" + template.title + "开始组卡"} className={PRIMARY + " w-full"}>用这套开始组卡 <span aria-hidden="true">→</span></Link>
              </article>
            ))}
          </div>
        </section>

        <section data-home-section="play" aria-labelledby="home-play-title">
          <SectionHeading id="home-play-title" title="上桌对战" subtitle="选一种玩法，用自己的卡组打下一场。" />
          <div className="grid items-stretch gap-3 @[900px]:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <figure className={PANEL + " overflow-hidden"}>
              <Image src="/home-preview/battle.jpg" alt="GrandUMI 对局界面示例，展示双方区域、领航和可操作的手牌" width={1050} height={610} sizes="(max-width: 899px) 94vw, 55vw" className="aspect-[1050/610] w-full object-cover object-center" />
              <figcaption className={styles.muted + " px-3 py-2 text-xs"}>GrandUMI 牌桌预览</figcaption>
            </figure>
            <div className="grid grid-cols-2 gap-2 @[900px]:gap-3">
              {PLAY_MODES.map(({ title, description, destination }) => (
                <button type="button" key={title} onClick={() => onNavigate(destination)} className={PANEL + " min-h-24 p-2.5 text-left @[640px]:p-3 " + FOCUS}>
                  <span className="flex items-start justify-between gap-1 font-black">{title}<span aria-hidden="true" className={styles.accent}>↗</span></span>
                  <span className="mt-2 block text-xs leading-5 opacity-90">{description}</span>
                </button>
              ))}
            </div>
          </div>
          <div className={PANEL + " mt-3 flex flex-wrap items-center gap-2 p-3 @[640px]:p-4"}>
            <h3 className="mr-1 font-black">第一次玩？</h3>
            <button type="button" onClick={() => onNavigate({ view: "catalog", catalog: { leaders: true } })} className={ACTION}>选领航</button>
            <Link href={builderHref()} className={ACTION}>组一副牌</Link>
            <button type="button" onClick={() => onNavigate({ view: "lobby", battleMode: "bot" })} className={ACTION}>开一局 AI 练习</button>
          </div>
        </section>

        <footer data-home-section="updates">
          <section aria-labelledby="grandumi-home-update">
            <SectionHeading id="grandumi-home-update" title="最近更新" action={<button type="button" onClick={() => onOpenChangelog()} className={ACTION}>全部更新日志 <span aria-hidden="true">↗</span></button>} />
            <div className="grid gap-2 @[930px]:grid-cols-3 @[930px]:gap-3">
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
          <div className={PANEL + " mt-7 flex flex-wrap items-center justify-between gap-3 p-3 @[640px]:mt-9 @[640px]:p-5"}>
            <p className="font-black">准备好下一场了吗？</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={browse} className={ACTION}>打开图鉴</button>
              <Link href={builderHref()} className={ACTION}>构建卡组</Link>
              <button type="button" onClick={play} className={PRIMARY}>进入对战</button>
            </div>
          </div>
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
