"use client";

import { useSyncExternalStore } from "react";
import { currentArtVersion, currentContentVersion, subscribeCardArt } from "@/lib/sprite";

export function useCardArtVersion() {
  return useSyncExternalStore(subscribeCardArt, () => currentContentVersion() + "/" + currentArtVersion(), () => "/builtin");
}

export function useContentVersion() {
  return useSyncExternalStore(subscribeCardArt, currentContentVersion, () => "");
}
