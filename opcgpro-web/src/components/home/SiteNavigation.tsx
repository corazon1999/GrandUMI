"use client";

import Link from "next/link";
import { ShipWheel, Trophy } from "lucide-react";
import type { ReactNode } from "react";
import styles from "./Campaign.module.css";

type PublicPage = "home" | "catalog" | "deck" | "stats" | "lobby";
export type PrimaryPage = PublicPage | "tournaments";
export type PrimaryActions = Record<PublicPage, (() => void) | string> & { tournaments?: () => void };

export const publicSiteActions: PrimaryActions = {
  home: "/home",
  catalog: "/home?view=catalog",
  deck: "/home?view=builder",
  stats: "/home?view=stats",
  lobby: "/home?view=lobby",
};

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

function SiteNavigation({ active, actions, guest }: {
  active?: PrimaryPage;
  actions: PrimaryActions;
  guest: boolean;
}) {
  const entries = actions.tournaments ? playerEntries : publicEntries;
  return (
    <nav aria-label={guest ? "访客导航" : "主要导航"} data-site-navigation="header"
      className={styles.siteNav + (actions.tournaments ? " grid-cols-5 " : " grid-cols-4 ") + "col-span-2 row-start-2 grid min-w-0 gap-1 pb-1.5 @[1200px]:flex @[1200px]:items-center @[1200px]:self-stretch @[1200px]:pb-0"}>
      {entries.map(({ id, label, path }) => {
        const action = actions[id];
        const current = active === id ? "page" : undefined;
        const className = [
          "flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 whitespace-nowrap px-1 text-[11px] leading-tight font-bold @[1200px]:flex-row @[1200px]:gap-2 @[1200px]:px-3",
          styles.control,
          id === "home" ? "@[768px]:hidden" : "",
          id === "tournaments" ? styles.desktopTournament : "",
          id === "lobby" ? styles.primary : "",
        ].join(" ");
        const content = (
          <>
            <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 @[1200px]:h-5 @[1200px]:w-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={path} />
            </svg>
            <span>{label}</span>
            {current && <span aria-hidden="true" className={styles.navMark + " " + styles.selectionMark} />}
          </>
        );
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
      <ShipWheel aria-hidden="true" className={styles.brandMark + " h-8 w-8 shrink-0"} strokeWidth={1.7} />
      <span className="min-w-0 text-left leading-tight">
        <span className="block">GrandUMI</span>
        <span className={styles.muted + " block text-[9px] font-medium @[1200px]:hidden"}>TCG博弈智能AI研究项目</span>
      </span>
    </>
  );
  const label = styles.control + " " + styles.brand + " flex min-h-11 w-fit items-center gap-2 font-black tracking-tight";
  const homeCurrent = active === "home" ? "page" : undefined;
  return (
    <header data-site-header data-cover={active === "home"} className={styles.header + " sticky top-0 z-20 shrink-0 border-b"}>
      <div className={styles.headerInner + " mx-auto grid min-h-16 max-w-[117rem] grid-cols-[1fr_auto] items-center gap-x-2 gap-y-1 px-2 pt-1.5 @[1200px]:flex @[1200px]:gap-5 @[1200px]:pr-16 @[1200px]:pt-0"}>
        {typeof actions.home === "string"
          ? <Link href={actions.home} aria-label="返回首页" aria-current={homeCurrent} className={label}>{brand}</Link>
          : <button type="button" onClick={actions.home} aria-label="返回首页" aria-current={homeCurrent} className={label}>{brand}</button>}
        <SiteNavigation active={active} actions={actions} guest={guest} />
        <div className={styles.headerTools + " col-start-2 row-start-1 ml-auto flex min-h-12 shrink-0 items-center gap-1 pr-13 @[1200px]:pr-0"}>
          {actions.tournaments && <button type="button" aria-label="赛事" title="赛事" aria-current={active === "tournaments" ? "page" : undefined}
            onClick={actions.tournaments} className={styles.control + " inline-flex size-11 items-center justify-center @[768px]:hidden"}>
            <Trophy size={18} aria-hidden="true" />
          </button>}
          {children}
        </div>
      </div>
    </header>
  );
}
