"use client";

import Image from "next/image";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { CHANGELOG } from "@/data/changelog";
import homeCatalog from "@/data/homeCatalog.generated.json";
import HomeCardImage, { type HomeCardPreview } from "./HomeCardImage";
import HomeMarketPreview from "./HomeMarketPreview";
import { HOME_COLORS, type HomeColor, type HomeLocation } from "./homeLocation";

const COLOR_STYLE: Record<HomeColor, string> = {
  红: "border-rose-400/45 bg-rose-950/65 text-rose-200 hover:bg-rose-900",
  绿: "border-emerald-400/45 bg-emerald-950/65 text-emerald-200 hover:bg-emerald-900",
  蓝: "border-sky-400/45 bg-sky-950/65 text-sky-200 hover:bg-sky-900",
  紫: "border-violet-400/45 bg-violet-950/65 text-violet-200 hover:bg-violet-900",
  黑: "border-slate-500 bg-slate-900 text-slate-100 hover:bg-slate-800",
  黄: "border-amber-400/45 bg-amber-950/65 text-amber-200 hover:bg-amber-900",
};
const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-300";
const ACTION = "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-600 px-3 text-sm font-bold text-slate-100 transition-colors hover:border-orange-300/60 hover:bg-slate-800 " + FOCUS;
const PRIMARY = "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-orange-400 px-4 text-sm font-black text-slate-950 transition-colors hover:bg-orange-300 " + FOCUS;
const PANEL = "min-w-0 rounded-2xl border border-slate-800 bg-slate-900/85";

interface HomeLandingProps {
  playLabel: string;
  onNavigate: (next: HomeLocation) => void;
  onOpenChangelog: (id?: string) => void;
  onOpenFeedback: () => void;
}

function SectionHeading({ id, title, subtitle, action }: {
  id: string;
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-1 @[640px]:mb-4">
      <div>
        <h2 id={id} className="text-2xl font-black tracking-tight text-white @[900px]:text-3xl">{title}</h2>
        {subtitle && <p className="mt-1 text-sm leading-5 text-slate-400">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

function MiniCard({ card, onClick }: { card: HomeCardPreview; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={card.name + " " + card.number + " 详情"} className={PANEL + " group flex h-full w-full flex-col overflow-hidden text-left transition-colors hover:border-orange-400/60 " + FOCUS}>
      <HomeCardImage card={card} className="aspect-[128/179] w-full bg-slate-950 object-cover transition-[filter] group-hover:brightness-110" />
      <span className="block w-full truncate px-2.5 pt-2 text-sm font-bold text-slate-100" title={card.name}>{card.name}</span>
      <span className="flex w-full justify-between gap-1 px-2.5 pb-2 text-xs text-slate-400">{card.number}<span className="text-orange-200">{card.rarity}</span></span>
      {card.pending && <span className="mx-2.5 mb-2 line-clamp-1 text-xs text-amber-200">效果开发中</span>}
    </button>
  );
}

function FeeCurve({ curve }: { curve: number[] }) {
  const highest = Math.max(1, ...curve);
  return (
    <figure className="rounded-lg border border-slate-800 bg-slate-950/60 px-2 pt-2 pb-1.5">
      <figcaption className="text-xs font-bold text-slate-300">费用曲线</figcaption>
      <div className="mt-1 grid h-14 grid-cols-6 gap-1.5">
        {curve.map((count, index) => (
          <div key={index} title={(index === 5 ? "5+" : index) + " 费，共 " + count + " 张"} className="flex min-w-0 flex-col items-center justify-end gap-1 text-[10px] tabular-nums text-slate-400">
            <span className="flex h-9 w-full items-end justify-center rounded-t bg-slate-900">
              <span className="w-full max-w-5 rounded-t bg-teal-400/70" style={{ height: (count / highest) * 100 + "%" }} />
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

const FAN_STYLE = [
  "z-10 -translate-x-[133%] translate-y-2 -rotate-12 @[820px]:translate-y-3",
  "z-20 -translate-x-1/2 -translate-y-2",
  "z-10 translate-x-[33%] translate-y-2 rotate-12 @[820px]:translate-y-3",
];

export default function HomeLanding({ playLabel, onNavigate, onOpenChangelog, onOpenFeedback }: HomeLandingProps) {
  const [batchIndex, setBatchIndex] = useState(0);
  const batch = homeCatalog.batches[batchIndex];
  const browse = () => onNavigate({ view: "catalog" });
  const showCard = (number: string) => onNavigate({ view: "catalog", catalog: { query: number, card: number } });
  const play = () => onNavigate({ view: "lobby" });

  return (
    <div data-home-landing className="h-full min-h-0 min-w-0 overflow-y-auto overscroll-contain bg-slate-950">
      <div className="mx-auto max-w-[90rem] space-y-9 px-3 pt-3 pb-7 @[640px]:px-6 @[640px]:pt-5 @[1100px]:space-y-11 @[1100px]:px-8">
        <section data-home-section="hero" aria-labelledby="grandumi-home-title" className="relative isolate grid overflow-hidden rounded-3xl border border-teal-100/20 bg-[radial-gradient(ellipse_at_87%_27%,#155357_0%,#15313d_29%,#152238_56%,#101927_82%)] @[820px]:min-h-[23rem] @[820px]:grid-cols-[minmax(0,1.12fr)_minmax(0,1fr)]">
          <div data-home-hero-copy className="order-2 z-20 min-w-0 px-4 pb-5 @[640px]:px-7 @[820px]:order-1 @[820px]:self-center @[820px]:py-7 @[1100px]:pl-10">
            <h1 id="grandumi-home-title" className="text-[clamp(1.8rem,4.2cqw,3.5rem)] leading-[1.12] font-black tracking-tight text-white">查卡、组卡，上桌对战</h1>
            <p className="mt-2 text-sm leading-5 text-slate-200 @[820px]:text-base">查卡效与异画，组出你的卡组，试试下一场怎么打。</p>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold text-teal-100 @[820px]:mt-3" data-home-card-count>
              <span>{homeCatalog.cardCount.toLocaleString("zh-CN")} 张卡牌</span><span>{homeCatalog.setCount} 个卡集</span>
            </div>
            <form role="search" className="mt-3 flex max-w-xl items-center gap-2 @[820px]:mt-5" onSubmit={(event) => {
              event.preventDefault();
              const query = String(new FormData(event.currentTarget).get("query") ?? "").trim();
              onNavigate({ view: "catalog", catalog: { query } });
            }}>
              <input type="search" name="query" maxLength={150} aria-label="搜索卡名、卡号或关键词" placeholder="搜索卡名、卡号或关键词" className="h-12 min-w-0 flex-1 rounded-lg border border-slate-500 bg-slate-950/80 px-3 text-base text-white outline-none placeholder:text-slate-400 focus:border-orange-300 focus:ring-1 focus:ring-orange-300" />
              <button type="submit" className={PRIMARY + " min-h-12"}>搜索</button>
            </form>
            <div aria-label="按颜色搜卡" className="mt-2 grid max-w-[24rem] grid-cols-6 gap-1.5">
              {HOME_COLORS.map((color) => <button key={color} type="button" className={"min-h-11 rounded-lg border text-sm font-bold " + COLOR_STYLE[color] + " " + FOCUS} aria-label={"查看" + color + "色卡牌"} onClick={() => onNavigate({ view: "catalog", catalog: { color } })}>{color}</button>)}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link href="/deck-editor" className={ACTION}>构建卡组 <span aria-hidden="true">↗</span></Link>
              <button type="button" onClick={play} className={ACTION + " border-orange-300/45 text-orange-100"}>{playLabel} <span aria-hidden="true">→</span></button>
            </div>
          </div>
          <div data-home-hero-art className="relative order-1 isolate h-[10.5rem] min-w-0 overflow-hidden @[640px]:h-[13.75rem] @[820px]:order-2 @[820px]:h-auto">
            <div aria-hidden="true" className="pointer-events-none absolute inset-[8%_3%_13%] opacity-40 [background-image:repeating-radial-gradient(ellipse_at_50%_44%,transparent_0_26px,rgba(151,224,218,0.18)_27px_28px,transparent_29px_42px)]" />
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-[18%] bottom-1/9 h-1/4 rounded-[100%] bg-orange-300/15 blur-2xl" />
            {homeCatalog.hero.map((card, index) => (
              <button key={card.number} type="button" aria-label={card.name + " " + card.number + " 详情"} title={card.name} onClick={() => showCard(card.number)} className={"absolute top-5 left-1/2 block w-[6.1rem] overflow-hidden rounded-xl border-2 border-white/20 bg-slate-950 shadow-xl shadow-black/50 transition-[filter] hover:brightness-110 @[640px]:top-7 @[640px]:w-[7.4rem] @[820px]:top-[16%] @[820px]:w-[clamp(7.7rem,11cqw,10.8rem)] " + FAN_STYLE[index] + " " + FOCUS}>
                <HomeCardImage card={card} large eager className="aspect-[128/179] w-full object-cover" />
              </button>
            ))}
          </div>
        </section>

        <section data-home-section="explore" aria-labelledby="home-explore-title">
          <SectionHeading id="home-explore-title" title="探索卡库" action={<button type="button" aria-label="浏览卡牌图鉴" onClick={browse} className={ACTION}>打开图鉴 <span aria-hidden="true">↗</span></button>} />
          <div className="grid grid-cols-2 gap-2 @[820px]:grid-cols-4 @[820px]:gap-3">
            <article className={PANEL + " p-2.5 @[640px]:p-3"}>
              <h3 className="font-bold text-white">按卡集</h3>
              <div className="mt-3 flex flex-wrap gap-1">
                {["OP18", "ST37", "ST38", "EB06"].map((set) => <button key={set} type="button" onClick={() => onNavigate({ view: "catalog", catalog: { sets: [set] } })} className={ACTION + " px-1.5 text-xs"}>{set}</button>)}
              </div>
            </article>
            <article className={PANEL + " p-2.5 @[640px]:p-3"}>
              <h3 className="font-bold text-white">按颜色</h3>
              <div className="mt-2 grid grid-cols-3 gap-1 @[1000px]:grid-cols-6">
                {HOME_COLORS.map((color) => <button key={color} type="button" title={homeCatalog.colorCounts[color] + " 张"} onClick={() => onNavigate({ view: "catalog", catalog: { color } })} className={"min-h-11 rounded-lg border text-xs font-bold " + COLOR_STYLE[color] + " " + FOCUS}>{color}</button>)}
              </div>
            </article>
            <button type="button" onClick={() => onNavigate({ view: "catalog", catalog: { leaders: true } })} className={PANEL + " relative flex min-h-[6.8rem] items-end overflow-hidden p-2.5 text-left font-bold text-white hover:border-orange-300/60 @[640px]:p-3 " + FOCUS}>
              <span className="relative z-10 rounded bg-slate-950/80 px-1">按领航 <span aria-hidden="true">→</span></span>
              <HomeCardImage card={homeCatalog.hero[0]} className="pointer-events-none absolute -top-2 right-4 h-32 w-[5.5rem] rotate-12 rounded-md border border-white/20 object-cover opacity-65" />
            </button>
            <Link href="/deck-editor" className={PANEL + " relative flex min-h-[6.8rem] items-end overflow-hidden p-2.5 text-left font-bold text-white hover:border-orange-300/60 @[640px]:p-3 " + FOCUS}>
              <Image alt="" src="/home-preview/deck-editor.jpg" width={640} height={400} sizes="(max-width: 700px) 45vw, 300px" className="absolute inset-0 h-full w-full object-cover object-top opacity-50" />
              <span className="relative z-10 rounded bg-slate-950/80 px-1">构建卡组 <span aria-hidden="true">→</span></span>
            </Link>
          </div>
        </section>

        <section data-home-section="recent" aria-labelledby="home-recent-title">
          <SectionHeading id="home-recent-title" title="最近收录" action={<button type="button" onClick={() => onNavigate({ view: "catalog", catalog: { sets: batch.sets } })} className={ACTION}>查看该批次全部卡牌 <span aria-hidden="true">↗</span></button>} />
          <div role="group" aria-label="切换收录批次" className="mb-3 flex flex-wrap gap-1.5">
            {homeCatalog.batches.map((option, index) => <button key={option.id} type="button" aria-pressed={batchIndex === index} onClick={() => setBatchIndex(index)} className={ACTION + " aria-pressed:border-teal-300/60 aria-pressed:bg-teal-300/10 aria-pressed:text-teal-100"}>{option.name}</button>)}
          </div>
          <p className="mb-2 text-xs text-slate-400">{batch.name} · 当前收录 {batch.count} 张</p>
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
                  <HomeCardImage card={card} className="aspect-[128/179] w-full bg-slate-950 object-cover hover:brightness-110" />
                </button>
                <div className="flex flex-1 flex-col p-2.5">
                  <span className="text-xs font-bold text-teal-200">{approach}</span>
                  <h3 className="mt-1 text-sm font-black text-white">{card.name}</h3>
                  <p className="my-2 flex-1 text-xs leading-5 text-slate-300">{description}</p>
                  <Link href={"/deck-editor?new=1&leader=" + card.number} aria-label={"使用" + card.name + "组卡"} className={ACTION + " w-full px-1 text-xs"}>以此为领航组卡</Link>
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
                  <button type="button" onClick={() => showCard(template.leader.number)} aria-label={template.leader.name + " " + template.leader.number + " 详情"} className={"w-16 shrink-0 overflow-hidden rounded-lg border border-slate-600 " + FOCUS}>
                    <HomeCardImage card={template.leader} className="aspect-[128/179] w-full object-cover" />
                  </button>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-lg font-black text-white">{template.title}</h3>
                    <p className="mt-1 text-xs font-bold text-orange-200">{template.leader.color} · 主卡组 {template.total} 张</p>
                    <p className="mt-1 text-sm leading-5 text-slate-300">{template.description}</p>
                  </div>
                </div>
                <div className="my-3 grid flex-1 grid-cols-2 items-end gap-2">
                  <div>
                    <p className="mb-1 text-xs font-bold text-slate-300">核心卡</p>
                    <div className="grid grid-cols-3 gap-1">
                      {template.core.map((card) => <button key={card.number} type="button" onClick={() => showCard(card.number)} aria-label={card.name + " " + card.number + " 详情"} title={card.name} className={"min-h-11 min-w-0 overflow-hidden rounded border border-slate-700 hover:border-orange-300 " + FOCUS}><HomeCardImage card={card} className="aspect-[128/179] w-full object-cover" /></button>)}
                    </div>
                  </div>
                  <FeeCurve curve={template.curve} />
                </div>
                <Link href={"/deck-editor?new=1&template=" + template.id} aria-label={"用" + template.title + "开始组卡"} className={PRIMARY + " w-full"}>用这套开始组卡 <span aria-hidden="true">→</span></Link>
              </article>
            ))}
          </div>
        </section>

        <section data-home-section="play" aria-labelledby="home-play-title">
          <SectionHeading id="home-play-title" title="上桌对战" subtitle="选一种玩法，用自己的卡组打下一场。" />
          <div className="grid items-stretch gap-3 @[900px]:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <figure className={PANEL + " overflow-hidden"}>
              <Image src="/home-preview/battle.jpg" alt="GrandUMI 对局界面示例，展示双方区域、领航和可操作的手牌" width={1050} height={610} sizes="(max-width: 899px) 94vw, 55vw" className="aspect-[1050/610] w-full bg-slate-950 object-cover object-center" />
              <figcaption className="px-3 py-2 text-xs text-slate-400">GrandUMI 牌桌预览</figcaption>
            </figure>
            <div className="grid grid-cols-2 gap-2 @[900px]:gap-3">
              {PLAY_MODES.map(({ title, description, destination }) => (
                <button type="button" key={title} onClick={() => onNavigate(destination)} className={PANEL + " min-h-24 p-2.5 text-left hover:border-orange-400/60 @[640px]:p-3 " + FOCUS}>
                  <span className="flex items-start justify-between gap-1 font-black text-white">{title}<span aria-hidden="true" className="text-orange-200">↗</span></span>
                  <span className="mt-2 block text-xs leading-5 text-slate-300">{description}</span>
                </button>
              ))}
            </div>
          </div>
          <div className={PANEL + " mt-3 flex flex-wrap items-center gap-2 p-3 @[640px]:p-4"}>
            <h3 className="mr-1 font-black text-white">第一次玩？</h3>
            <button type="button" onClick={() => onNavigate({ view: "catalog", catalog: { leaders: true } })} className={ACTION}>选领航</button>
            <Link href="/deck-editor" className={ACTION}>组一副牌</Link>
            <button type="button" onClick={() => onNavigate({ view: "lobby", battleMode: "bot" })} className={ACTION}>开一局 AI 练习</button>
          </div>
        </section>

        <footer data-home-section="updates">
          <section aria-labelledby="grandumi-home-update">
            <SectionHeading id="grandumi-home-update" title="最近更新" action={<button type="button" onClick={() => onOpenChangelog()} className={ACTION}>全部更新日志 <span aria-hidden="true">↗</span></button>} />
            <div className="grid gap-2 @[930px]:grid-cols-3 @[930px]:gap-3">
              {CHANGELOG.slice(0, 3).map((entry, index) => (
                <article key={entry.id} className={PANEL + " flex flex-col p-3 @[640px]:p-4"}>
                  <time dateTime={entry.date} className="text-xs text-teal-200">{entry.date}</time>
                  <h3 className="mt-1 font-black text-white">{entry.title}</h3>
                  <ul className="mt-2 flex-1 list-disc space-y-1 pl-4 text-xs leading-5 text-slate-300">
                    {entry.sections.map((section) => section.items[0]).filter(Boolean).slice(0, 2).map((item) => <li key={item} className="line-clamp-2">{item}</li>)}
                  </ul>
                  <button type="button" onClick={() => onOpenChangelog(entry.id)} aria-label={index === 0 ? "查看版本详情" : "查看" + entry.title} className={ACTION + " mt-3 self-start"}>查看更新 <span aria-hidden="true">→</span></button>
                </article>
              ))}
            </div>
          </section>
          <div className="mt-7 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-200/15 bg-linear-to-r from-teal-950/55 to-slate-900 p-3 @[640px]:mt-9 @[640px]:p-5">
            <p className="font-black text-white">准备好下一场了吗？</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={browse} className={ACTION}>打开图鉴</button>
              <Link href="/deck-editor" className={ACTION}>构建卡组</Link>
              <button type="button" onClick={play} className={PRIMARY}>进入对战</button>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
            <button type="button" onClick={onOpenFeedback} className="min-h-11 px-1 text-sm font-bold text-slate-300 hover:text-orange-200">反馈问题</button>
            <aside aria-label="项目免责声明" className="max-w-4xl grow px-1 text-xs leading-5 text-slate-400">
              本项目为独立学术研究项目，与任何卡牌游戏的发行商、版权方或商标权利人均无隶属、授权或合作关系。相关商标、卡牌名称及美术素材归各自权利人所有。本平台不提供付费服务。
            </aside>
          </div>
        </footer>
      </div>
    </div>
  );
}
