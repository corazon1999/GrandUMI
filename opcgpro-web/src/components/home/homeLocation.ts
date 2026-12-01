"use client";

import { useSearchParams } from "next/navigation";

export const HOME_COLORS = ["红", "绿", "蓝", "紫", "黑", "黄"] as const;
export type HomeColor = typeof HOME_COLORS[number];
export type HomeView = "home" | "catalog" | "stats" | "lobby" | "tournaments" | "deck" | "leaderboard" | "profile" | "history" | "admin";
export type HomeBattleMode = "match" | "friend" | "bot";

export interface HomeCatalogFilters {
  query?: string;
  sets?: string[];
  color?: HomeColor;
  leaders?: boolean;
  card?: string;
}

export interface HomeLocation {
  view: HomeView;
  catalog?: HomeCatalogFilters;
  leader?: string;
  matchups?: boolean;
  battleMode?: HomeBattleMode;
}

const VIEWS: readonly HomeView[] = ["home", "catalog", "stats", "lobby", "tournaments", "deck", "leaderboard", "profile", "history", "admin"];
const QUERY_KEYS = ["view", "q", "set", "color", "type", "card", "leader", "matchups", "mode"];
const CARD_NUMBER = /^[A-Z0-9]{1,8}-\d{3}$/;
const SET_NAME = /^(?:OP|ST|EB|PRB)\d{2}$|^P$/;

export function useHomeLocation(defaultView: "home" | "lobby") {
  const params = useSearchParams();
  const requestedView = params.get("view") as HomeView | null;
  const view = requestedView && VIEWS.includes(requestedView) ? requestedView : defaultView;
  const selectedColor = params.get("color") as HomeColor | null;
  const selectedCard = params.get("card") ?? "";
  const leader = params.get("leader") ?? "";
  const mode = params.get("mode");
  const sets = params.getAll("set").filter((set) => SET_NAME.test(set));
  const catalog: HomeCatalogFilters = {
    query: (params.get("q") ?? "").trim().slice(0, 150),
    sets: [...new Set(sets)].slice(0, 8),
    color: selectedColor && HOME_COLORS.includes(selectedColor) ? selectedColor : undefined,
    leaders: params.get("type") === "leader",
    card: CARD_NUMBER.test(selectedCard) ? selectedCard : undefined,
  };

  function open(next: HomeLocation, replace = false) {
    const url = new URL(window.location.href);
    for (const key of QUERY_KEYS) url.searchParams.delete(key);
    if (next.view !== "home" || defaultView !== "home") url.searchParams.set("view", next.view);
    if (next.view === "catalog") {
      if (next.catalog?.query) url.searchParams.set("q", next.catalog.query);
      for (const set of next.catalog?.sets ?? []) url.searchParams.append("set", set);
      if (next.catalog?.color) url.searchParams.set("color", next.catalog.color);
      if (next.catalog?.leaders) url.searchParams.set("type", "leader");
      if (next.catalog?.card) url.searchParams.set("card", next.catalog.card);
    }
    if (next.view === "stats") {
      if (next.leader) url.searchParams.set("leader", next.leader);
      if (next.matchups) url.searchParams.set("matchups", "1");
    }
    if (next.view === "lobby" && next.battleMode) url.searchParams.set("mode", next.battleMode);
    if (url.href !== window.location.href) {
      if (replace) window.history.replaceState(null, "", url);
      else window.history.pushState(null, "", url);
    }
  }

  const battleMode: HomeBattleMode = view === "lobby" && (mode === "friend" || mode === "bot") ? mode : "match";
  return {
    view, catalog, open,
    leader: view === "stats" && CARD_NUMBER.test(leader) ? leader : undefined,
    matchups: view === "stats" && params.get("matchups") === "1",
    battleMode,
  };
}
