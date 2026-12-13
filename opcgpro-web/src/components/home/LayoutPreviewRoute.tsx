"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { GamePortraitContext } from "@/components/ui/ResponsiveScope";
import portrait from "@/components/game/PortraitBoard.module.css";
import LayoutPreviewFrame from "./LayoutPreviewFrame";
import { useLayoutSettings } from "./LayoutSettingsProvider";
import { resolveGameLayout } from "@/lib/gameLayout";
import MobileFullscreenButton from "@/components/game/MobileFullscreenButton";

export default function LayoutPreviewRoute({ children }: { children: ReactNode }) {
  const { mode, setGameOverlayHost } = useLayoutSettings();
  const [orientation, setOrientation] = useState<"portrait" | "landscape" | null>(null);

  useEffect(() => {
    const query = window.matchMedia(
      "(orientation: portrait) and (max-width: 767px), (orientation: portrait) and (max-width: 1024px) and (pointer: coarse)",
    );
    const landscape = window.matchMedia("(orientation: landscape) and (max-height: 767px) and (pointer: coarse)");
    const update = () => setOrientation(query.matches ? "portrait" : landscape.matches ? "landscape" : null);

    update();
    query.addEventListener("change", update);
    landscape.addEventListener("change", update);
    return () => {
      query.removeEventListener("change", update);
      landscape.removeEventListener("change", update);
    };
  }, []);

  const layout = resolveGameLayout(mode, orientation === "portrait", orientation === "landscape");
  const isPortrait = layout.mode === "mobile-portrait";
  const setOverlayHost = useCallback(
    (host: HTMLDivElement | null) => {
      setGameOverlayHost(host, layout.rotateQuarterTurn);
    },
    [layout.rotateQuarterTurn, setGameOverlayHost],
  );

  return (
    <LayoutPreviewFrame
      mode={layout.mode}
      rotateQuarterTurn={layout.rotateQuarterTurn}
      edgeToEdge={layout.edgeToEdge}
      fillMobileViewport={layout.edgeToEdge}
    >
      <GamePortraitContext.Provider value={isPortrait}>
        <div data-stage="game" className={`layout-preview-route relative h-full w-full overflow-hidden ${isPortrait ? portrait.route : ""}`}>
          {children}
          <MobileFullscreenButton />
          <div
            ref={setOverlayHost}
            className="pointer-events-none absolute inset-0 z-[10000]"
          />
        </div>
      </GamePortraitContext.Provider>
    </LayoutPreviewFrame>
  );
}
