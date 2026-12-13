"use client";

import { useCallback, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { draftKey, onlyInMemory } from "@/data/deckDraft";
import { useNetStore } from "@/store/netStore";

export const HOME_COLORS = ["红", "绿", "蓝", "紫", "黑", "黄"] as const;
export type HomeColor = typeof HOME_COLORS[number];
export type HomeView = "home" | "catalog" | "stats" | "lobby" | "tournaments" | "deck" | "leaderboard" | "profile" | "history" | "admin" | "builder";
export type HomeBattleMode = "match" | "friend" | "bot" | "practice";

export interface HomeCatalogFilters {
  query?: string;
  sets?: string[];
  color?: HomeColor;
  leaders?: boolean;
  card?: string;
}

export interface DeckDraft {
  edit?: string;
  shared?: string;
  title?: string;
  extended?: boolean;
  fresh?: boolean;
  leader?: string;
  template?: string;
}

export function builderHref(draft: DeckDraft = {}) {
  const search = new URLSearchParams({ view: "builder" });
  if (draft.edit) search.set("edit", draft.edit);
  if (draft.fresh) search.set("new", "1");
  if (draft.leader) search.set("leader", draft.leader);
  if (draft.template) search.set("template", draft.template);
  return "/home?" + search;
}

export interface HomeLocation {
  view: HomeView;
  catalog?: HomeCatalogFilters;
  leader?: string;
  matchups?: boolean;
  battleMode?: HomeBattleMode;
  builder?: DeckDraft;
}

const VIEWS: readonly HomeView[] = ["home", "catalog", "stats", "lobby", "tournaments", "deck", "leaderboard", "profile", "history", "admin", "builder"];
const QUERY_KEYS = ["view", "q", "set", "color", "type", "card", "leader", "matchups", "mode", "new", "template", "edit",
  "build", "title", "extended", "don", "tab", "sub", "period", "era", "queue", "format", "level", "min", "sort", "mq", "opponent", "from", "pin", "tournament"];
const CARD_NUMBER = /^[A-Z0-9]{1,8}-\d{3}$/;
const SET_NAME = /^(?:OP|ST|EB|PRB)\d{2}$|^P$/;

export function useHomeLocation(defaultView: "home" | "lobby") {
  const params = useSearchParams();
  const requestedView = params.get("view") as HomeView | null;
  const view = requestedView === "leaderboard" ? "stats" : requestedView && VIEWS.includes(requestedView) ? requestedView : defaultView;
  useEffect(() => {
    if (requestedView !== "leaderboard") return;
    const url = new URL(window.location.href);
    url.searchParams.set("view", "stats");
    url.searchParams.set("tab", "players");
    window.history.replaceState(window.history.state, "", url);
  }, [requestedView]);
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

  const open = useCallback((next: HomeLocation, replace = false) => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("view") === "builder" && next.view !== "builder" && !replace) {
      const { loggedIn, account } = useNetStore.getState();
      if (onlyInMemory(draftKey(loggedIn ? account : "")) &&
          !window.confirm("本机暂存失败，刷新或关闭页面后草稿将丢失。仍要离开组卡吗？")) return;
    }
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
    if (next.view === "builder" && next.builder) {
      if (next.builder.edit) url.searchParams.set("edit", next.builder.edit);
      if (next.builder.fresh) url.searchParams.set("new", "1");
      if (next.builder.leader) url.searchParams.set("leader", next.builder.leader);
      if (next.builder.template) url.searchParams.set("template", next.builder.template);
    }
    if ((next.view === "lobby" || next.view === "deck") && next.battleMode) url.searchParams.set("mode", next.battleMode);
    if (url.href !== window.location.href) {
      if (replace) window.history.replaceState(null, "", url);
      else window.history.pushState(null, "", url);
    }
  }, [defaultView]);

  const battleMode: HomeBattleMode = (view === "lobby" || view === "deck") && (mode === "friend" || mode === "bot" || mode === "practice") ? mode : "match";
  const tournament = params.get("tournament") ?? "";
  return {
    view, catalog, open,
    tournamentId: view === "tournaments" && /^[a-zA-Z0-9_-]{1,64}$/.test(tournament) ? tournament : undefined,
    builder: view === "builder" ? {
      edit: params.get("edit") || undefined,
      shared: params.get("build") ?? undefined,
      title: params.get("title")?.slice(0, 80),
      extended: params.get("extended") === "1",
      fresh: params.get("new") === "1",
      leader: params.get("leader") ?? undefined,
      template: params.get("template") ?? undefined,
    } : undefined,
    leader: view === "stats" && CARD_NUMBER.test(leader) ? leader : undefined,
    matchups: view === "stats" && params.get("matchups") === "1",
    battleMode,
  };
}
