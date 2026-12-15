"use client";

import Link from "next/link";
import { Settings, ShipWheel, Trophy } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { draftKey, readDraft, onlyInMemory } from "@/data/deckDraft";
import { useNetStore } from "@/store/netStore";
import { DEFAULT_DAY_ACCENT } from "@/store/appearance";
import { useSettingsStore } from "@/store/settingsStore";
import { useOptionalLayoutSettings } from "./LayoutSettingsProvider";
import { HeaderFullscreenButton } from "./MobileDisplay";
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

type NavEntry = { readonly id: PrimaryPage; readonly label: string; readonly path: string };

/* 桌面顶栏入口：对齐 Stitch 参考稿的 px-3 py-1.5、gap-1.5、rounded(8px)、label-md 13px。
   桌面端导航收成紧凑高度，横向触控高度由底部 Tab 栏承担。 */
const NAV_BASE =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-[8px] px-2 py-1.5 " +
  "transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-on-primary " +
  "@[1200px]:min-h-0 @[1200px]:px-3";
const NAV_IDLE =
  NAV_BASE + " text-on-primary/90 hover:bg-on-primary/10 hover:text-on-primary";
const NAV_CURRENT =
  NAV_BASE + " bg-on-primary text-primary shadow-sm";

/* 底部 Tab 格：44px 触控高度，图标在上、12px 文案在下，等宽由父级 grid 决定。 */
const TAB_BASE =
  "flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 rounded-[8px] px-1 py-1 " +
  "transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";
const TAB_IDLE = TAB_BASE + " text-on-surface-muted hover:bg-surface-subtle hover:text-on-surface";
const TAB_CURRENT = TAB_BASE + " relative bg-primary-tint text-primary";

function NavItems({ entries, actions, active, variant }: {
  entries: ReadonlyArray<NavEntry>;
  actions: PrimaryActions;
  active?: PrimaryPage;
  variant: "header" | "bottom";
}) {
  return (
    <>
      {entries.map(({ id, label, path }) => {
        const action = actions[id];
        const current = active === id ? "page" : undefined;
        const content = (
          <>
            <svg
              viewBox="0 0 24 24"
              className={(variant === "bottom" ? "size-5" : "size-4") + " shrink-0"}
              fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
            >
              <path d={path} />
            </svg>
            <span className={variant === "bottom"
              ? "w-full truncate text-center text-xs font-semibold leading-4"
              : "whitespace-nowrap text-label-md leading-[18px]"}
            >{label}</span>
            {variant === "bottom" && current && (
              <span aria-hidden="true" className="absolute -top-1.5 h-0.5 w-6 rounded-full bg-current" />
            )}
          </>
        );
        const className = current
          ? (variant === "bottom" ? TAB_CURRENT : NAV_CURRENT)
          : (variant === "bottom" ? TAB_IDLE : NAV_IDLE);
        return typeof action === "string"
          ? <Link key={id} href={action} aria-current={current} className={className}>{content}</Link>
          : <button key={id} type="button" onClick={action} aria-current={current} className={className}>{content}</button>;
      })}
    </>
  );
}

function ResumeDraft({ open }: { open: () => void }) {
  const scope = useNetStore(s => draftKey(s.loggedIn ? s.account : ""));
  const [summary, setSummary] = useState("");
  useEffect(() => {
    const draft = readDraft(scope);
    setSummary(draft ? (draft.name || "未命名卡组") + " · " + draft.entries.reduce((n,e) => n + e.count, 0) + "/50" : "");
  }, [scope]);
  if (!summary) return null;
  return (
    <button type="button" onClick={open} data-resume-deck
      className="flex min-h-11 w-full shrink-0 items-center justify-between gap-3 border-t border-outline bg-primary-tint px-4 text-label-sm text-primary @[768px]:hidden">
      <span className="min-w-0 truncate">{onlyInMemory(scope) ? "临时草稿" : "本机草稿"} · {summary}</span>
      <span className="shrink-0 font-bold">继续组卡 →</span>
    </button>
  );
}

/* 底部 Tab 栏：作为 shell 的 flex 子元素排在内容之后，天生不遮挡主区，也不需要 z-index。
   安全区已由 shell 的外层内边距承担，这里不再叠加，否则 iOS 会多出一条空白。 */
export function SiteBottomNav({ active, actions, guest }: {
  active?: PrimaryPage;
  actions: PrimaryActions;
  guest: boolean;
}) {
  const entries = publicEntries;
  return (
    <>
    {(active === "home" || active === "catalog") && typeof actions.deck === "function" && <ResumeDraft open={actions.deck} />}
    <nav
      aria-label={guest ? "访客导航" : "主要导航"}
      data-site-navigation="bottom"
      style={{ gridTemplateColumns: `repeat(${entries.length}, minmax(0,1fr))` }}
      className="grid shrink-0 gap-0.5 border-t border-outline bg-surface px-1 py-1.5 @[768px]:hidden"
    >
      <NavItems entries={entries} actions={actions} active={active} variant="bottom" />
    </nav>
    </>
  );
}

export function SiteHeader({ active, actions, guest = false, children }: {
  active?: PrimaryPage;
  actions: PrimaryActions;
  guest?: boolean;
  children?: ReactNode;
}) {
  const openSettings = useOptionalLayoutSettings()?.openSettings;
  const compactPlayer = Boolean(actions.tournaments);
  const defaultPalette = useSettingsStore(s => s.appearanceMode === "day" && s.dayAccent === DEFAULT_DAY_ACCENT);

  const entries = (actions.tournaments ? playerEntries : publicEntries).filter(({ id }) => id !== "home");
  const brand = (
    <>
      <ShipWheel aria-hidden="true" className={styles.brandMark + " size-8 shrink-0 @[1200px]:size-9"} strokeWidth={1.7} />
      <span className={"min-w-0 text-left" + (compactPlayer ? " hidden @[496px]:block" : "")}>
        <span className="block truncate font-display text-headline-md tracking-tight">GrandUMI</span>
        <span className="hidden truncate text-[9px] @[496px]:block font-medium leading-tight text-on-primary/75 @[1200px]:hidden">TCG博弈智能AI研究项目</span>
      </span>
    </>
  );
  const brandClass =
    "flex min-h-11 w-fit min-w-11 max-w-full shrink items-center justify-center gap-1.5 @[496px]:gap-2.5 rounded-md px-1 font-body " +
    "transition-colors duration-state-change aria-[current=page]:bg-[#ffffff18] " +
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-on-primary";
  const homeCurrent = active === "home" ? "page" : undefined;

  return (
    <header
      data-site-header
      data-cover={active === "home"}
      className={"sticky top-0 z-40 shrink-0 border-b shadow-sm " +
        (active === "deck" && defaultPalette ? styles.builderHeader : "header-gradient border-primary-dark text-on-primary")}
    >
      <div className={"relative flex h-14 min-w-0 items-center @[768px]:grid @[768px]:h-auto @[768px]:grid-cols-[minmax(0,1fr)_auto] @[768px]:py-1 @[1200px]:flex @[1200px]:h-16 @[1200px]:gap-6 @[1200px]:px-page-margin @[1200px]:py-0 " +
        (compactPlayer ? "gap-0 px-1 @[360px]:gap-1 @[496px]:gap-2 @[496px]:px-3" : "gap-1 px-1 @[496px]:gap-2 @[496px]:px-3")}>
        {typeof actions.home === "string"
          ? <Link href={actions.home} aria-label="返回首页" aria-current={homeCurrent} className={brandClass}>{brand}</Link>
          : <button type="button" onClick={actions.home} aria-label="返回首页" aria-current={homeCurrent} className={brandClass}>{brand}</button>}
        <nav
          aria-label={guest ? "访客导航" : "主要导航"}
          data-site-navigation="header"
          className="col-span-2 row-start-2 hidden min-w-0 items-center gap-1 @[768px]:flex"
        >
          <NavItems entries={entries} actions={actions} active={active} variant="header" />
        </nav>
        <div className={styles.headerActions + " col-start-2 row-start-1 ml-auto flex shrink-0 items-center " +
          (compactPlayer ? "gap-0 @[360px]:gap-1 @[496px]:gap-2" : "gap-0 @[496px]:gap-2")}>
          {actions.tournaments && (
            <button
              type="button"
              aria-label="赛事"
              title="赛事"
              aria-current={active === "tournaments" ? "page" : undefined}
              onClick={actions.tournaments}
              className={"size-11 shrink-0 @[768px]:hidden " + (active === "tournaments" ? NAV_CURRENT : NAV_IDLE)}
            >
              <Trophy size={18} aria-hidden="true" />
            </button>
          )}
          {children}
          <HeaderFullscreenButton />
          {openSettings && (
            <button
              type="button"
              onClick={openSettings}
              aria-label="打开设置"
              title="设置"
              data-layout-settings-trigger="header"
              className="group inline-flex size-11 shrink-0 items-center justify-center rounded-[10px] border border-on-primary/14 bg-black/18 text-on-primary/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-sm transition-all duration-state-change hover:border-on-primary/28 hover:bg-on-primary/14 hover:text-on-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-on-primary @[1200px]:size-9"
            >
              <Settings
                aria-hidden="true"
                className="size-[17px] transition-transform duration-300 ease-out group-hover:rotate-45"
                strokeWidth={1.8}
              />
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
