"use client";

import Image from "next/image";
import Link from "next/link";
import { LATEST_CHANGELOG } from "@/data/changelog";
import { advanceImageFallback, displaySrc } from "@/lib/sprite";

const FEATURED_LEADERS = [
  { number: "ST37-001", name: "蒙奇·D·路飞" },
  { number: "ST38-001", name: "Mr.0（克洛克达尔）" },
  { number: "OP18-060", name: "军子宫" },
] as const;

const PRIMARY_ACTION = "inline-flex min-h-12 items-center justify-center rounded-xl bg-orange-400 px-4 text-sm font-bold text-slate-950 transition-colors hover:bg-orange-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-300";
const FEATURE_LINK = "group flex min-h-24 min-w-0 items-center justify-between gap-4 rounded-2xl border border-slate-700 bg-slate-900/80 px-4 py-3 text-left transition-colors hover:border-orange-400/70 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-300";

interface HomeLandingProps {
  playLabel: string;
  onPlay: () => void;
  onOpenCatalog: (query?: string) => void;
  onOpenStats: () => void;
  onOpenChangelog: () => void;
}

export default function HomeLanding({
  playLabel,
  onPlay,
  onOpenCatalog,
  onOpenStats,
  onOpenChangelog,
}: HomeLandingProps) {
  return (
    <div data-home-landing className="h-full min-h-0 min-w-0 overflow-y-auto overscroll-contain bg-slate-950">
      <div className="mx-auto max-w-7xl space-y-4 px-3 py-4 @[640px]:space-y-5 @[640px]:px-6 @[640px]:py-7">
        <section aria-labelledby="grandumi-home-title" className="relative isolate grid overflow-hidden rounded-[1.5rem] border border-slate-700 bg-[radial-gradient(ellipse_at_100%_42%,#60402b_0%,#1c2c41_44%,#101725_78%)] @[820px]:grid-cols-[minmax(0,1fr)_minmax(19rem,0.88fr)]">
          <div className="order-2 min-w-0 px-4 pb-4 pt-2 @[640px]:px-7 @[820px]:order-1 @[820px]:py-10 @[1100px]:px-10" data-home-hero-copy>
            <h1 id="grandumi-home-title" className="text-3xl font-black tracking-tight text-white @[640px]:text-5xl">
              在线卡牌对战
            </h1>
            <p className="mt-3 max-w-lg text-sm leading-6 text-slate-300 @[640px]:text-base">
              查阅卡牌和卡效，组出你的卡组，与好友切磋或在线匹配。
            </p>
            <form
              role="search"
              className="mt-5 flex max-w-lg items-center gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                const query = new FormData(event.currentTarget).get("query");
                onOpenCatalog(typeof query === "string" ? query.trim() : "");
              }}
            >
              <input
                type="search"
                name="query"
                aria-label="搜索卡名、卡号或关键词"
                placeholder="搜索卡名、卡号或关键词"
                className="h-12 min-w-0 flex-1 rounded-xl border border-slate-500 bg-slate-950/80 px-3 text-base text-white outline-none placeholder:text-slate-400 focus:border-orange-300 focus:ring-1 focus:ring-orange-300"
              />
              <button type="submit" className={PRIMARY_ACTION}>搜索</button>
            </form>
            <button
              type="button"
              onClick={onPlay}
              className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-bold text-orange-200 transition-colors hover:bg-orange-300/10 focus-visible:outline-2 focus-visible:outline-orange-300"
            >
              {playLabel}
              <span aria-hidden="true">→</span>
            </button>
          </div>

          <section aria-labelledby="grandumi-featured-leaders" className="order-1 min-w-0 self-center px-4 pb-2 pt-4 @[640px]:px-7 @[820px]:order-2 @[820px]:py-6 @[1100px]:px-10" data-home-hero-art>
            <h2 id="grandumi-featured-leaders" className="mb-2 text-sm font-bold text-orange-100">精选领航</h2>
            <ul className="mx-auto grid max-w-[25rem] grid-cols-3 gap-2 @[820px]:mx-0 @[640px]:gap-3">
              {FEATURED_LEADERS.map(({ number, name }, index) => {
                const source = `/cards/${number.split("-")[0].toLowerCase()}/${number}.png`;
                return (
                  <li key={number} className={index === 1 ? "min-w-0" : "min-w-0 pt-2 @[820px]:pt-4"}>
                    <button
                      type="button"
                      onClick={() => onOpenCatalog(number)}
                      className="group block w-full min-w-0 rounded-xl border border-white/20 bg-slate-950/80 p-1 text-left shadow-lg shadow-black/20 transition-colors hover:border-orange-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-300"
                    >
                      <Image
                        src={displaySrc(source)}
                        alt=""
                        width={128}
                        height={179}
                        className="aspect-[128/179] w-full rounded-lg bg-slate-900 object-cover"
                        onError={(event) => advanceImageFallback(event.currentTarget, [source])}
                      />
                      <span className="block truncate px-1 pt-1 text-xs font-bold text-slate-100" title={name}>{name}</span>
                      <span className="block px-1 pb-1 text-[11px] text-slate-300">{number}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        </section>

        <section aria-label="功能入口" className="grid grid-cols-1 gap-2 @[640px]:grid-cols-3 @[640px]:gap-3">
          <button type="button" onClick={() => onOpenCatalog()} aria-label="浏览卡牌图鉴" className={FEATURE_LINK}>
            <span className="min-w-0">
              <span className="block font-bold text-white">卡牌图鉴</span>
              <span className="mt-1 block text-sm leading-5 text-slate-300">按卡集、颜色和类型查卡</span>
            </span>
            <span aria-hidden="true" className="text-orange-200">→</span>
          </button>
          <Link href="/deck-editor" aria-label="打开卡组编辑器" className={FEATURE_LINK}>
            <span className="min-w-0">
              <span className="block font-bold text-white">构建卡组</span>
              <span className="mt-1 block text-sm leading-5 text-slate-300">选择领航，配牌或导入卡组码</span>
            </span>
            <span aria-hidden="true" className="text-orange-200">→</span>
          </Link>
          <button type="button" onClick={onOpenStats} aria-label="查看数据统计" className={FEATURE_LINK}>
            <span className="min-w-0">
              <span className="block font-bold text-white">数据统计</span>
              <span className="mt-1 block text-sm leading-5 text-slate-300">查看领航胜率、使用率和对阵</span>
            </span>
            <span aria-hidden="true" className="text-orange-200">→</span>
          </button>
        </section>

        <footer>
          <section aria-labelledby="grandumi-home-update" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-2xl border border-slate-800 bg-slate-900/60 px-4 py-3">
            <div className="min-w-0">
              <h2 id="grandumi-home-update" className="text-sm font-bold text-slate-200">最近更新 <time dateTime={LATEST_CHANGELOG.date} className="ml-2 font-normal text-slate-400">{LATEST_CHANGELOG.date}</time></h2>
              <p className="mt-1 text-sm text-slate-300">{LATEST_CHANGELOG.title}</p>
            </div>
            <button
              type="button"
              onClick={onOpenChangelog}
              className="min-h-11 rounded-xl border border-slate-600 px-3 text-sm font-semibold text-slate-200 transition-colors hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-orange-300"
            >
              查看版本详情
            </button>
          </section>
          <aside aria-label="项目免责声明" className="px-1 py-4 text-xs leading-5 text-slate-400">
            本项目为独立学术研究项目，与任何卡牌游戏的发行商、版权方或商标权利人均无隶属、授权或合作关系。相关商标、卡牌名称及美术素材归各自权利人所有。本平台不提供付费服务。
          </aside>
        </footer>
      </div>
    </div>
  );
}
