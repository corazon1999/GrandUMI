"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import styles from "./OldPort.module.css";

export type PrimaryPage = "home" | "catalog" | "deck" | "stats" | "lobby";

export type PrimaryActions = Record<Exclude<PrimaryPage, "deck">, () => void> & { deck: string };

const entries = [
  { id: "home", label: "主页", path: "M3 11.5 12 4l9 7.5M6 10v10h12V10M10 20v-6h4v6" },
  { id: "catalog", label: "卡牌图鉴", path: "M12 6.5A12 12 0 0 0 3 5v13a12 12 0 0 1 9 2.5 12 12 0 0 1 9-2.5V5a12 12 0 0 0-9 1.5Zm0 0v14" },
  { id: "deck", label: "构建卡组", path: "M8 7h10a2 2 0 0 1 2 2v11H8zM5 17H4V4h12v1M11 11h6m-6 4h6" },
  { id: "stats", label: "数据统计", path: "M4 4v16h16M8 16v-4m5 4V7m5 9v-6" },
  { id: "lobby", label: "对战", path: "m5 4 4 1 10 10-3 3L6 8 5 4Zm9 11 5 5m-5-3 3-3M19 4l-4 1-3 3M8 12l-3 3 3 3 3-3m-1 0-5 5m2-6 3 3" },
] as const;

export function SiteNavigation({
  active,
  actions,
  placement,
  guest = false,
  oldPort = false,
}: {
  active?: PrimaryPage;
  actions: PrimaryActions;
  placement: "header" | "bottom";
  guest?: boolean;
  oldPort?: boolean;
}) {
  const bottom = placement === "bottom";
  return (
    <nav
      aria-label={guest ? "访客导航" : "主要导航"}
      data-site-navigation={placement}
      className={bottom
        ? "z-10 grid min-h-16 shrink-0 grid-cols-5 gap-1 border-t border-slate-800 bg-slate-900 px-2 py-1 @[1200px]:hidden " + (oldPort ? styles.header : "")
        : "hidden min-w-0 items-center gap-1 self-stretch @[1200px]:flex"}
    >
      {entries.map(({ id, label, path }) => {
        const action = actions[id];
        const current = active === id ? "page" as const : undefined;
        const layout = bottom
          ? "flex min-h-12 min-w-0 flex-col items-center justify-center gap-0.5 px-0.5 text-center text-[11px] leading-tight"
          : "inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap px-3 text-sm";
        const tone = id === "lobby"
          ? "bg-orange-400 text-slate-950 hover:bg-orange-300 aria-[current=page]:bg-orange-300"
          : "text-slate-300 hover:bg-slate-800 hover:text-white aria-[current=page]:bg-slate-800 aria-[current=page]:text-orange-200";
        const className = oldPort
          ? `${layout} ${styles.control} ${id === "lobby" ? styles.primary : ""} font-bold`
          : `${layout} ${tone} rounded-lg font-bold transition-colors focus-visible:outline-2 focus-visible:outline-orange-300`;
        const content = (
          <>
            <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={path} />
            </svg>
            <span>{label}</span>
            {oldPort && current && <span aria-hidden="true" className={styles.navMark + " " + styles.selectionMark} />}
          </>
        );

        return typeof action === "string"
          ? <Link key={id} href={action} aria-current={current} className={className}>{content}</Link>
          : <button key={id} type="button" onClick={action} aria-current={current} className={className}>{content}</button>;
      })}
    </nav>
  );
}

export function SiteHeader({ active, actions, guest = false, oldPort = false, children }: {
  active?: PrimaryPage;
  actions: PrimaryActions;
  guest?: boolean;
  oldPort?: boolean;
  children: ReactNode;
}) {
  return (
    <header data-site-header className={"z-20 shrink-0 border-b border-slate-800 bg-slate-950 " + (oldPort ? styles.header : "")}>
      <div className={"mx-auto flex min-h-16 max-w-[92rem] items-center gap-2 pl-3 pr-16 @[1200px]:gap-5 @[1200px]:pl-6 " + (oldPort ? styles.headerInner : "")}>
        <button type="button" onClick={actions.home} aria-label="返回首页" className={"flex min-h-11 shrink-0 items-center gap-2 font-black tracking-tight " + (oldPort ? styles.control + " " + styles.brand : "rounded-lg text-white focus-visible:outline-2 focus-visible:outline-orange-300")}>
          <span aria-hidden="true" className={"grid h-8 w-8 place-items-center text-sm " + (oldPort ? styles.brandMark : "rounded-[9px] bg-orange-400 text-slate-950")}>G</span>
          <span className="text-left leading-tight">
            <span className="block">GrandUMI</span>
            <span className={"block text-[10px] font-medium @[1200px]:hidden " + (oldPort ? styles.muted : "text-slate-400")}>TCG博弈智能AI研究项目</span>
          </span>
        </button>
        <SiteNavigation active={active} actions={actions} placement="header" guest={guest} oldPort={oldPort} />
        <div className="ml-auto flex shrink-0 items-center gap-1">{children}</div>
      </div>
    </header>
  );
}
