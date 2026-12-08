"use client";

import Link from "next/link";
import { ShipWheel, Trophy } from "lucide-react";
import type { ReactNode } from "react";
import styles from "./Campaign.module.css";

type PublicPage = "home" | "catalog" | "deck" | "stats" | "lobby";
export type PrimaryPage = PublicPage | "tournaments";
export type PrimaryActions = Record<PublicPage, (() => void) | string> & { tournaments?: () => void };

export const publicSiteActions = {
  home: "/home",
  catalog: "/home?view=catalog",
  deck: "/home?view=builder",
  stats: "/home?view=stats",
  lobby: "/home?view=lobby",
} satisfies PrimaryActions;

const publicEntries = [
  { id: "home", label: "主页", path: "M3 11.5 12 4l9 7.5M6 10v10h12V10M10 20v-6h4v6" },
  { id: "catalog", label: "卡牌图鉴", path: "M12 6.5A12 12 0 0 0 3 5v13a12 12 0 0 1 9 2.5 12 12 0 0 1 9-2.5V5a12 12 0 0 0-9 1.5Zm0 0v14" },
  { id: "deck", label: "构建卡组", path: "M8 7h10a2 2 0 0 1 2 2v11H8zM5 17H4V4h12v1M11 11h6m-6 4h6" },
  { id: "stats", label: "数据统计", path: "M4 4v16h16M8 16v-4m5 4V7m5 9v-6" },
  { id: "lobby", label: "对战", path: "m5 4 4 1 10 10-3 3L6 8 5 4Zm9 11 5 5m-5-3 3-3M19 4l-4 1-3 3M8 12l-3 3 3 3 3-3m-1 0-5 5m2-6 3 3" },
] as const;

const playerEntries = [
  ...publicEntries,
  { id: "tournaments", label: "赛事", path: "M8 3h8v5a4 4 0 0 1-8 0V3ZM8 5H4v2a4 4 0 0 0 4 4m8-6h4v2a4 4 0 0 1-4 4m-4 1v6m-4 2h8" },
] as const;

/* 对齐 Stitch 参考稿：px-3 py-1.5、gap-1.5、rounded(8px)、label-md 13px/600、图标 16px。
   手机端导航仍是底部横排，保留 44px 触控高度；桌面端才收成参考稿的紧凑高度。 */
const NAV_BASE =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-[8px] px-2 py-1.5 " +
  "transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-on-primary " +
  "@[1200px]:min-h-0 @[1200px]:px-3";
const NAV_IDLE =
  NAV_BASE + " text-on-primary/90 hover:bg-on-primary/10 hover:text-on-primary";
const NAV_CURRENT =
  NAV_BASE + " bg-on-primary text-primary shadow-sm";

function SiteNavigation({ active, actions, guest }: {
  active?: PrimaryPage;
  actions: PrimaryActions;
  guest: boolean;
}) {
  const entries = actions.tournaments ? playerEntries : publicEntries;
  return (
    <nav
      aria-label={guest ? "访客导航" : "主要导航"}
      data-site-navigation="header"
      className={styles.siteNav + " col-span-2 row-start-2 grid w-full min-w-0 auto-cols-max grid-flow-col gap-0.5 overflow-x-auto pb-1.5 [scrollbar-width:none] @[1200px]:col-auto @[1200px]:flex @[1200px]:w-auto @[1200px]:items-center @[1200px]:self-stretch @[1200px]:gap-1 @[1200px]:overflow-visible @[1200px]:pb-0"}
    >
      {entries.map(({ id, label, path }) => {
        const action = actions[id];
        const current = active === id ? "page" : undefined;
        const content = (
          <>
            <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={path} />
            </svg>
            <span className="whitespace-nowrap text-[11px] font-semibold leading-[14px] @[1200px]:text-label-md @[1200px]:leading-[18px]">{label}</span>
            {current && <span aria-hidden="true" className={styles.navMark + " " + styles.selectionMark} />}
          </>
        );
        const className = [
          current ? NAV_CURRENT : NAV_IDLE,
          "relative flex-col @[1200px]:flex-row",
          id === "home" ? styles.mobileEntry : "",
          id === "tournaments" ? styles.desktopTournament : "",
        ].join(" ");
        return typeof action === "string"
          ? <Link key={id} href={action} aria-current={current} className={className}>{content}</Link>
          : <button key={id} type="button" onClick={action} aria-current={current} className={className}>{content}</button>;
      })}
    </nav>
  );
}

export function SiteHeader({ active, actions, guest = false, children }: {
  active?: PrimaryPage;
  actions: PrimaryActions;
  guest?: boolean;
  children?: ReactNode;
}) {
  const brand = (
    <>
      <ShipWheel aria-hidden="true" className={styles.brandMark + " size-8 shrink-0 @[1200px]:size-9"} strokeWidth={1.7} />
      <span className="min-w-0 text-left">
        <span className="block truncate font-display text-headline-md tracking-tight">GrandUMI</span>
        <span className="block truncate text-[9px] font-medium leading-tight text-on-primary/75 @[1200px]:hidden">TCG博弈智能AI研究项目</span>
      </span>
    </>
  );
  const brandClass =
    "flex min-h-11 w-fit min-w-0 max-w-full shrink items-center gap-2.5 rounded-md px-1 font-body " +
    "transition-colors duration-state-change aria-[current=page]:bg-[#ffffff18] " +
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-on-primary";
  const homeCurrent = active === "home" ? "page" : undefined;

  return (
    <header
      data-site-header
      data-cover={active === "home"}
      className="header-gradient sticky top-0 z-40 shrink-0 border-b border-primary-dark text-on-primary shadow-sm"
    >
      <div className={styles.siteHeaderLayout + " grid min-h-16 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-gutter-md gap-y-1 px-2 pt-1.5 @[1200px]:flex @[1200px]:h-16 @[1200px]:items-center @[1200px]:justify-start @[1200px]:gap-6 @[1200px]:py-0 @[1200px]:pr-16 @[1200px]:pl-page-margin @[1200px]:pt-0"}>
        {typeof actions.home === "string"
          ? <Link href={actions.home} aria-label="返回首页" aria-current={homeCurrent} className={brandClass}>{brand}</Link>
          : <button type="button" onClick={actions.home} aria-label="返回首页" aria-current={homeCurrent} className={brandClass}>{brand}</button>}
        <SiteNavigation active={active} actions={actions} guest={guest} />
        <div className={styles.headerTools + " col-start-2 row-start-1 ml-auto flex min-h-12 min-w-0 shrink items-center gap-1.5 pr-16 @[768px]:gap-3 @[1200px]:pr-0"}>
          {actions.tournaments && (
            <button type="button" aria-label="赛事" title="赛事"
              aria-current={active === "tournaments" ? "page" : undefined}
              onClick={actions.tournaments}
              className={styles.mobileEntry + " size-11 shrink-0 " + (active === "tournaments" ? NAV_CURRENT : NAV_IDLE)}>
              <Trophy size={18} aria-hidden="true" />
            </button>
          )}
          {children}
        </div>
      </div>
    </header>
  );
}
