"use client";

import { Maximize, Minimize } from "lucide-react";
import GameOverlayPortal from "@/components/ui/GameOverlayPortal";
import { useLanguage } from "@/i18n/LanguageProvider";
import { useLayoutSettings } from "@/components/home/LayoutSettingsProvider";
import { useMobileDisplay } from "@/components/home/MobileDisplay";

export default function MobileFullscreenButton() {
  const { t } = useLanguage();
  const { settingsTriggerVisible } = useLayoutSettings();
  const { ready, standalone, mobile, fullscreen, helpOpen, toggleFullscreen } = useMobileDisplay();
  if (!ready || standalone || helpOpen || (mobile && fullscreen)) return null;

  const label = fullscreen ? t("退出全屏") : t("进入全屏");
  const Icon = fullscreen ? Minimize : Maximize;
  return (
    <GameOverlayPortal>
      <button
        type="button"
        onClick={toggleFullscreen}
        aria-label={label}
        data-game-fullscreen-trigger
        title={label}
        style={{
          right: "calc(0.625rem + var(--layout-safe-right, env(safe-area-inset-right)))",
          // 设置收入“更多”后使用空出的顶端位置，为侧边工具栏保留完整空间。
          top: settingsTriggerVisible
            ? "calc(3.875rem + var(--layout-safe-top, env(safe-area-inset-top)))"
            : "calc(0.625rem + var(--layout-safe-top, env(safe-area-inset-top)))",
        }}
        className="pointer-events-auto fixed z-[10000] flex h-12 w-12 items-center justify-center rounded-xl border border-gray-700/80 bg-gray-900/90 text-gray-300 shadow-lg backdrop-blur-md transition-colors hover:border-sky-400 hover:bg-gray-800 hover:text-white active:bg-gray-700 focus-visible:outline-2 focus-visible:outline-sky-400"
      >
        <Icon size={20} strokeWidth={1.8} aria-hidden="true" />
      </button>
    </GameOverlayPortal>
  );
}
