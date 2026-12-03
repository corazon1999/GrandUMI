"use client";

import { useLayoutEffect } from "react";
import { useSettingsStore } from "@/store/settingsStore";

export default function AppearanceSync() {
  const mode = useSettingsStore((state) => state.appearanceMode);
  const accent = useSettingsStore((state) => state.dayAccent);

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.appearance = mode;
    root.style.setProperty("--day-accent", accent);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", mode === "night" ? "#19171e" : accent);
  }, [mode, accent]);

  return null;
}
