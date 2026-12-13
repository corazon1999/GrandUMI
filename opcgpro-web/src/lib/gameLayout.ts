import type {
  LayoutPreviewMode,
  SelectableLayoutPreviewMode,
} from "@/lib/layoutSettings";

export interface GameLayoutResolution {
  mode: LayoutPreviewMode;
  rotateQuarterTurn: boolean;
  edgeToEdge: boolean;
}

/** 真机按可用视口排版，电脑端可以用同一套组件预览竖屏。 */
export function resolveGameLayout(
  mode: SelectableLayoutPreviewMode,
  isPhonePortrait: boolean,
  isPhoneLandscape = false,
): GameLayoutResolution {
  return {
    mode: isPhonePortrait ? "mobile-portrait" : isPhoneLandscape ? "desktop" : mode,
    rotateQuarterTurn: false,
    edgeToEdge: isPhonePortrait,
  };
}

export function calculateLayoutScale({
  hostWidth,
  hostHeight,
  canvasWidth,
  canvasHeight,
  rotateQuarterTurn,
  edgeToEdge,
}: {
  hostWidth: number;
  hostHeight: number;
  canvasWidth: number;
  canvasHeight: number;
  rotateQuarterTurn: boolean;
  edgeToEdge: boolean;
}) {
  const margin = edgeToEdge ? 0 : 32;
  const availableWidth = Math.max(1, hostWidth - margin);
  const availableHeight = Math.max(1, hostHeight - margin);
  const footprintWidth = rotateQuarterTurn ? canvasHeight : canvasWidth;
  const footprintHeight = rotateQuarterTurn ? canvasWidth : canvasHeight;

  return Math.min(1, availableWidth / footprintWidth, availableHeight / footprintHeight);
}
