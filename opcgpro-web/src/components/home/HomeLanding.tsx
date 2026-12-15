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
import NewCardPreview from "./NewCardPreview";
import VolumeCoverCarousel from "./VolumeCoverCarousel";
import HomeMarketPreview from "./HomeMarketPreview";
import { builderHref, HOME_COLORS, type HomeLocation } from "./homeLocation";
import { publicSiteActions } from "./SiteNavigation";
import { InstallHint } from "./MobileDisplay";

const TwinRocks = createLucideIcon("TwinRocks", [
  ["path", { d: "M15.7 10.5 14 4.8H6.2C5.6 8.3 4 11.4 2 13.5l.4 4.8h8.2", key: "back" }],
  ["path", { d: "M10.4 15.5c1.5-1.3 2.4-3.1 3-5h5.4c.7 1.9 1.9 3.5 3.2 4.7l-.3 4.2H10.8z", key: "front" }],
]);
const Starlight = createLucideIcon("Starlight", [
  ["path", { d: "M9.5 3.5Q11 11.6 17.8 13.2Q11 14.8 9.5 23Q8 14.8 1.2 13.2Q8 11.6 9.5 3.5Z", fill: "currentColor", stroke: "none", key: "large" }],
  ["path", { d: "M18.8 1Q19.6 4.9 23.2 5.8Q19.6 6.7 18.8 10.6Q18 6.7 14.4 5.8Q18 4.9 18.8 1Z", fill: "currentColor", stroke: "none", key: "small" }],
]);
const COLOR_MARKS = { 红: Flame, 绿: Leaf, 蓝: Waves, 紫: Moon, 黑: TwinRocks, 黄: Starlight } as const;

/** 卡牌颜色 → 缩略色点（参考稿用 10px 圆点表达卡色）。 */
const COLOR_DOT: Record<string, string> = {
  红: "bg-tcg-red", 绿: "bg-tcg-green", 蓝: "bg-tcg-blue",
  紫: "bg-tcg-purple", 黑: "bg-tcg-black", 黄: "bg-tcg-yellow",
};

const COLOR_ICON: Record<string, string> = {
  红: "text-tcg-red", 绿: "text-tcg-green", 蓝: "text-tcg-blue",
  紫: "text-tcg-purple", 黑: "text-tcg-black", 黄: "text-tcg-yellow",
};

const SECONDARY_BUTTON =
  "inline-flex min-h-11 items-center gap-1.5 rounded bg-surface px-4 py-1.5 text-label-md text-on-surface " +
  "border border-outline shadow-sm transition-colors duration-state-change hover:bg-surface-subtle " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";
const PRIMARY_BUTTON =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded bg-primary px-6 py-2.5 text-label-lg text-on-primary " +
  "shadow-sm transition-colors duration-state-change hover:bg-primary-hover " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";
const GHOST_BUTTON =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded border border-outline-strong bg-surface px-6 py-2.5 " +
  "text-label-lg text-on-surface transition-colors duration-state-change hover:bg-surface-subtle " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";
const EYEBROW = "font-mono text-mono-sm uppercase tracking-widest text-on-surface-muted";
const SECTION_TITLE = "font-display text-headline-lg text-on-surface";

interface HomeLandingProps {
  restoring?: boolean;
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
        onClick={() => onNavigate({ view: "catalog", catalog: { color } })}
        className={
          "inline-flex min-h-11 items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-outline bg-surface px-1 py-1.5 text-on-surface hover:border-primary @[768px]:gap-1.5 @[768px]:px-3.5 " +
          "text-label-md transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        }
      >
        <Icon className={COLOR_ICON[color]} size={14} strokeWidth={color === "紫" ? 1.6 : 2.2} fill={color === "紫" ? "currentColor" : "none"} aria-hidden="true" />
        {color}
      </button>
    );
  });
}

function SectionHeading({ id, eyebrow, title, meta, action }: {
  id: string;
  eyebrow: string;
  title: string;
  meta?: ReactNode;
  action: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-gutter-md">
      <div className="flex flex-col gap-1">
        <p className={EYEBROW}>{eyebrow}</p>
        <div className="flex flex-wrap items-baseline gap-3">
          <h2 id={id} className={SECTION_TITLE}>{title}</h2>
          {meta}
        </div>
      </div>
      {action}
    </div>
  );
}

/** 实体卡瓦片：5:7 卡面 + 轻微旋转错落，hover 回正抬升并叠加反光。 */
function MiniCard({ card, index, onClick }: { card: HomeCardPreview; index: number; onClick: () => void }) {
  // 倾斜只在多列网格里成立：移动端是横向卡带，旋转会顶出滑轨并被裁切。
  // 类名必须写字面量——Tailwind 扫的是源码文本，拼接出来的 @[480px]: 前缀不会被编译。
  const tilt = [
    "@[480px]:-rotate-2",
    "@[480px]:rotate-1 @[480px]:-translate-y-1",
    "@[480px]:-rotate-1",
    "@[480px]:rotate-2 @[480px]:-translate-y-1",
    "@[480px]:-rotate-2",
    "@[480px]:rotate-1 @[480px]:-translate-y-1",
    "@[480px]:-rotate-1",
  ][index % 7];
  return (
    <button type="button" onClick={onClick} aria-label={card.name + " " + card.number + " 详情"}
      className="group flex w-[44%] shrink-0 snap-start flex-col gap-2.5 text-left focus-visible:outline-none @[480px]:w-auto @[480px]:shrink">
      <span
        className={
          "physical-card relative block aspect-[128/179] w-full overflow-hidden rounded-[12px] " +
          "transition-transform duration-card-lift ease-card-lift group-hover:rotate-0 group-hover:-translate-y-1 " +
          tilt
        }
      >
        <HomeCardImage card={card} sizes="(min-width: 1024px) min(13vw, 15rem), (min-width: 640px) 24vw, 46vw"
          className="size-full object-contain" />
        <span aria-hidden="true" className="foil-sheen pointer-events-none absolute inset-0" />
      </span>
      <span className="flex items-start justify-between gap-1 px-0.5">
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-label-md text-on-surface transition-colors duration-state-change group-hover:text-primary">{card.name}</span>
          <span className="font-mono text-mono-sm text-on-surface-muted">{card.number}</span>
          {card.pending && <span className="text-label-sm text-warning">效果开发中</span>}
        </span>
        <span aria-hidden="true" className={"mt-1 size-2.5 shrink-0 rounded-full " + (COLOR_DOT[card.color] ?? "bg-outline-strong")} />
      </span>
    </button>
  );
}

export default function HomeLanding({ restoring, updates, playLabel, onNavigate, onOpenChangelog, onOpenFeedback }: HomeLandingProps) {
  const [batchIndex, setBatchIndex] = useState(0);
  const batch = homeCatalog.batches[batchIndex];
  const contentVersion = useContentVersion();
  const [loadedBatch, setLoadedBatch] = useState<{ id: string; count: number; cards: HomeCardPreview[]; counts: Record<string, number> }>();
  const recent = loadedBatch?.id === batch.id ? loadedBatch : batch;

  useEffect(() => {
    let active = true;
    void Promise.all(batch.sets.map(loadCardSet)).then((sets) => {
      if (!active) return;
      const { count, cards } = selectHomeBatchCards(batch, sets.flat());
      setLoadedBatch({
        id: batch.id,
        count,
        counts: Object.fromEntries(batch.sets.map((set, index) =>
          [set, selectHomeBatchCards({ sets: [set] }, sets[index]).count])),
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

  return (
    <div data-home-landing className="h-full min-h-0 min-w-0 overflow-y-auto overscroll-contain">
      {!restoring && <InstallHint />}
      {/* 1) HERO：全宽主视觉，插画整幅铺满，文字直接压在画面上 */}
      <section id="top" data-home-section="hero" aria-labelledby="grandumi-home-title"
        className="relative overflow-hidden border-b border-outline bg-surface">
        <VolumeCoverCarousel />
        {/* 插画上叠一层极淡的纸面渐变，只为压住多卷封面明暗差异，不做左右分割。 */}
        <div aria-hidden="true" className="hero-scrim pointer-events-none absolute inset-0" />
        {/* 内层容器整体不拦截指针：右半边露出的轮播链接仍可点击跳转官方卷书目。
            桌面在页边距基础上再右移 2.5% 视口宽，让文案避开插画左侧主体；移动端没有那半幅插画，
            百分比偏移只会把文案整体右推，所以只保留均等的 12px 内边距。 */}
        {/* 容器查询在级联里排在视口断点之后，所以 lg:py-14 / 2xl:py-16 会被 @[768px]:py-10 盖掉，
            桌面那两档必须用等值的容器查询重申一次，否则 1280 的 Hero 会比改动前矮 16px。 */}
        <div className="pointer-events-none relative z-10 w-full px-3 py-3 @[768px]:py-10 @[1024px]:py-14 @[1536px]:py-16 @[768px]:pr-page-margin @[768px]:pl-[calc(var(--spacing-page-margin,32px)+2.5%)] lg:py-14 2xl:py-16">
          <div className="hero-content pointer-events-auto flex max-w-xl flex-col gap-2 @[768px]:gap-5">
            <form role="search"
              className="flex items-center rounded-full border border-outline-strong bg-surface p-1 shadow-sm transition-colors focus-within:ring-2 focus-within:ring-primary"
              onSubmit={(event) => {
                event.preventDefault();
                const query = String(new FormData(event.currentTarget).get("query") ?? "").trim();
                onNavigate({ view: "catalog", catalog: { query } });
              }}>
              <svg viewBox="0 0 24 24" aria-hidden="true" className="ml-1.5 size-5 shrink-0 pl-1 text-primary" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <circle cx="11" cy="11" r="7" /><path d="m16.5 16.5 4 4" />
              </svg>
              <label htmlFor="grandumi-hero-search" className="sr-only">搜索卡名、卡号或关键词</label>
              <input id="grandumi-hero-search" type="search" name="query" maxLength={150}
                placeholder="搜索卡名、卡号或关键词"
                className="min-h-11 w-full min-w-0 flex-1 appearance-none border-0 bg-transparent py-1.5 text-body-md text-on-surface placeholder:text-on-surface-muted focus:ring-0 focus:outline-none [&::-webkit-search-cancel-button]:hidden" />
              <button type="submit"
                className="inline-flex min-h-11 shrink-0 items-center rounded-full bg-primary px-5 text-label-md text-on-primary shadow-sm transition-colors duration-state-change hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                搜索
              </button>
            </form>

            <div className="order-first flex flex-wrap items-baseline justify-between gap-1.5 @[768px]:order-none @[768px]:flex-col">
              <p className={EYEBROW + " hidden @[768px]:block"}>GrandUMI · One Piece Card Game</p>
              <h1 id="grandumi-home-title" className="hero-condensed font-display text-xl font-bold text-on-surface @[768px]:text-display-lg">
                卡查，构筑，对战
              </h1>
              <p className="rounded-md bg-surface/85 px-1 text-xs text-on-surface-muted tabular-nums @[768px]:bg-transparent @[768px]:px-0 @[768px]:text-label-lg">
                {homeCatalog.cardCount.toLocaleString("zh-CN")} 张卡牌 · {homeCatalog.setCount} 个卡集
              </p>
            </div>

            <div aria-label="按颜色搜卡" className="grid grid-cols-6 gap-1 @[768px]:flex @[768px]:gap-2 @[768px]:flex-wrap @[768px]:items-center">
              <ColorShortcuts onNavigate={onNavigate} />
            </div>

            {/* 移动端两列等宽，桌面回到自适应行。 */}
            <div className="grid grid-cols-2 gap-2 pt-1 @[768px]:flex @[768px]:flex-wrap @[768px]:items-center @[768px]:gap-3">
              <Link href="/study?tab=first" className={PRIMARY_BUTTON}>免登录试一手</Link>
              <Link href="/study" className={GHOST_BUTTON}>公开大厅</Link>
              <Link href={builderHref()} className={GHOST_BUTTON}>构建卡组 ↗</Link>
              <Link
                href={publicSiteActions.lobby}
                prefetch={false}
                onNavigate={(event) => { event.preventDefault(); onNavigate({ view: "lobby" }); }}
                className={GHOST_BUTTON}
              >
                {playLabel} →
              </Link>
            </div>
          </div>
        </div>
      </section>

      <main className="flex flex-1 flex-col">
        {/* 2) 最近收录：分段批次 + 5:7 实体卡梳 */}
        <section data-home-section="recent" aria-labelledby="home-recent-title" className="border-b border-outline bg-surface-background py-3 @[768px]:py-10">
          <div className="stitch-container flex flex-col gap-2 px-3 @[768px]:gap-6 @[768px]:px-page-margin">
            <div className="grid grid-cols-[1fr_auto] items-center gap-1 @[768px]:flex @[768px]:flex-wrap @[768px]:items-end @[768px]:justify-between @[768px]:gap-gutter-md">
              <div className="contents min-w-0 @[768px]:flex @[768px]:flex-row @[768px]:flex-wrap @[768px]:items-center @[768px]:gap-4">
                <div className="flex flex-col gap-1">
                  <p className={EYEBROW + " hidden @[768px]:block"}>New Arrivals</p>
                  <h2 id="home-recent-title" className={SECTION_TITLE}>最近收录</h2>
                </div>
                <div role="group" aria-label="切换收录批次"
                  className="order-last col-span-2 flex min-w-0 max-w-full @[768px]:order-none items-center gap-1 overflow-x-auto overscroll-x-contain rounded border border-outline bg-surface p-1 shadow-sm [scrollbar-width:none] @[768px]:mx-0 @[768px]:max-w-full @[768px]:flex-wrap @[768px]:overflow-visible">
                  {homeCatalog.batches.map((option, index) => (
                    <button key={option.id} type="button" aria-pressed={batchIndex === index} onClick={() => setBatchIndex(index)}
                      className={
                        "inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-[6px] px-3.5 text-label-md transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary " +
                        (batchIndex === index ? "bg-primary text-on-primary shadow-sm" : "text-on-surface-muted hover:text-on-surface")
                      }>
                      <span>{option.name}</span>
                      {index === batchIndex && <span> · {recent.count}</span>}
                    </button>
                  ))}
                </div>
              </div>
              <button type="button" onClick={() => onNavigate({ view: "catalog", catalog: { sets: batch.sets } })} aria-label="查看该批次全部卡牌" className="min-h-11 px-2 text-sm font-bold text-primary hover:underline">
                查看<span className="hidden @[600px]:inline">该批次</span>全部<span className="hidden @[600px]:inline">卡牌</span> ↗
              </button>
            </div>

            {/* 新卡预告与批次切换共用同一次卡表加载。 */}
            <div className="order-last grid gap-2 @[768px]:order-none">
              {batch.sets.map(set => <NewCardPreview key={set} set={set}
                count={loadedBatch?.id === batch.id ? loadedBatch.counts[set] : batch.sets.length === 1 ? batch.count : undefined}/>)}
            </div>

            {/* 移动端横向卡带（scrollW 由自身溢出滚动吸收）；480 起恢复多列网格，间距与倾斜也随之回来。 */}
            <div className={`flex snap-x snap-mandatory items-start gap-2.5 overflow-x-auto overscroll-x-contain pb-2 [scrollbar-width:none] @[480px]:mx-0 @[480px]:grid @[480px]:grid-cols-3 @[480px]:gap-3.5 @[480px]:overflow-visible @[480px]:px-0 @[720px]:grid-cols-5 @[1920px]:gap-5 ${recent.cards.length > 7 ? "@[1100px]:grid-cols-8" : "@[1100px]:grid-cols-7"}`}>
              {recent.cards.map((card, index) => (
                <MiniCard key={card.number} card={card} index={index} onClick={() => showCard(card.number)} />
              ))}
            </div>
          </div>
        </section>

        <HomeMarketPreview leaders={homeCatalog.leaders} onNavigate={onNavigate} />

        {/* 4) 最近更新：发丝分隔的版本行 */}
        <section data-home-section="updates" aria-labelledby="grandumi-home-update" className="border-b border-outline bg-surface-background py-5 @[768px]:py-10">
          <div className="stitch-container flex flex-col gap-4 px-3 @[768px]:gap-6 @[768px]:px-page-margin">
            <SectionHeading id="grandumi-home-update" eyebrow="Changelog" title="最近更新"
              action={<button type="button" onClick={() => onOpenChangelog()} className={SECONDARY_BUTTON}>近 30 天更新日志 <span aria-hidden="true">↗</span></button>} />
            <div className="divide-y divide-outline overflow-hidden rounded-[12px] border border-outline bg-surface shadow-sm">
              {updates.length === 0 && <p className="px-3 py-3 text-body-sm text-on-surface-muted @[768px]:px-6 @[768px]:py-4">近 30 天暂无更新。</p>}
              {updates.map((entry, index) => (
                <button key={entry.id} data-home-update={entry.id} type="button" onClick={() => onOpenChangelog(entry.id)}
                  aria-label={index === 0 ? "查看版本详情" : "查看" + entry.title}
                  className="group flex w-full items-center justify-between gap-2 px-3 py-3 text-left transition-colors duration-state-change hover:bg-surface-background/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary @[768px]:gap-gutter-md @[768px]:px-6 @[768px]:py-4">
                  <span className="flex min-w-0 flex-col gap-1.5">
                    <span className="flex flex-wrap items-center gap-2.5">
                      <span className={"rounded-[4px] border border-outline bg-surface-background px-2 py-0.5 font-mono text-mono-sm " + (index === 0 ? "text-primary" : "text-on-surface")} data-no-i18n>
                        v{entry.version}{CLIENT_BUILD_COMMIT !== "unknown" && `+${CLIENT_BUILD_COMMIT.slice(0, 8)}`}
                      </span>
                      <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">{entry.date.slice(5)}</span>
                    </span>
                    <span data-home-update-title className="break-words font-title text-title-md text-on-surface transition-colors group-hover:text-primary">{entry.title}</span>
                    <span className="line-clamp-1 text-body-sm text-on-surface-muted">{entry.items.join(" · ")}</span>
                  </span>
                  <span aria-hidden="true" className="shrink-0 text-label-lg text-on-surface-muted transition-colors group-hover:text-primary">→</span>
                </button>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* 5) 页脚：版权与免责左侧，反馈入口右侧 */}
      <footer className="border-t border-outline bg-surface">
        <div className="flex w-full flex-col items-start justify-between gap-3 px-3 py-5 @[768px]:flex-row @[768px]:items-center @[768px]:gap-gutter-md @[768px]:px-page-margin @[768px]:py-6">
          <div className="flex flex-col gap-1">
            <p className="text-body-sm text-on-surface-muted">© 2025 GrandUMI. All rights reserved.</p>
            <aside aria-label="项目免责声明" className="max-w-4xl text-body-sm text-on-surface-muted">
              本项目为独立学术研究项目，与任何卡牌游戏的发行商、版权方或商标权利人均无隶属、授权或合作关系。相关商标、卡牌名称及美术素材归各自权利人所有。本平台不提供付费服务。
            </aside>
          </div>
          <button type="button" onClick={onOpenFeedback}
            className="inline-flex min-h-11 shrink-0 items-center text-label-md text-primary transition-colors duration-state-change hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
            反馈问题
          </button>
        </div>
      </footer>
    </div>
  );
}
