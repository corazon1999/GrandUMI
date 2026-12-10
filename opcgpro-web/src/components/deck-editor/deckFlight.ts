"use client";

export interface DeckFlightPayload {
  number: string;
  src: string;
  source: HTMLElement;
  isLeader?: boolean;
}

/**
 * 派发加入卡组飞入动画事件。
 * 先在点击瞬间测量起点矩形，避免异步渲染后源元素位置变化。
 */
export function launchDeckFlight({ number, src, source, isLeader }: DeckFlightPayload): void {
  if (typeof window === "undefined" || !src) return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const fromRect = source.getBoundingClientRect();
  if (fromRect.width === 0 || fromRect.height === 0) return;

  window.dispatchEvent(
    new CustomEvent("grandumi:deck-fly", {
      detail: { number, src, fromRect, isLeader: Boolean(isLeader) },
    }),
  );
}

function findFlightTarget(number: string, isLeader?: boolean): HTMLElement | null {
  const target = isLeader
    ? (document.querySelector<HTMLElement>("[data-deck-leader-slot] [data-deck-leader-art]") ??
      document.querySelector<HTMLElement>("[data-deck-leader-slot]") ??
      document.querySelector<HTMLElement>("[data-deck-editor-panel] section"))
    : (document.querySelector<HTMLElement>(`[data-deck-card-number="${CSS.escape(number)}"] [data-deck-card-art]`) ??
      document.querySelector<HTMLElement>("[data-deck-card-grid]"));

  if (target) {
    const rect = target.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return target;
  }

  // 手机端当前停留在「牌池」标签页时，飞向顶部「卡组」切换标签。
  const mobileDeckTab = document.querySelector<HTMLElement>('[data-deck-mobile-nav] [role="tab"]:nth-child(2)');
  if (mobileDeckTab) {
    const rect = mobileDeckTab.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return mobileDeckTab;
  }

  return null;
}

export function playDeckFlightAnimation(detail: {
  number: string;
  src: string;
  fromRect: DOMRect;
  isLeader?: boolean;
}): void {
  if (typeof window === "undefined" || !detail?.fromRect || !detail.src) return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

  // 等待两次 rAF，确保首次加入的新卡已经在左侧卡组面板完成挂载与布局。
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      const targetEl = findFlightTarget(detail.number, detail.isLeader);
      if (!targetEl) return;

      const toRect = targetEl.getBoundingClientRect();
      if (toRect.width === 0 || toRect.height === 0) return;

      const flyer = document.createElement("img");
      flyer.src = detail.src;
      flyer.alt = "";
      flyer.setAttribute("aria-hidden", "true");
      Object.assign(flyer.style, {
        position: "fixed",
        left: `${detail.fromRect.left}px`,
        top: `${detail.fromRect.top}px`,
        width: `${detail.fromRect.width}px`,
        height: `${detail.fromRect.height}px`,
        objectFit: "cover",
        borderRadius: "8px",
        pointerEvents: "none",
        zIndex: "95",
        boxShadow: "0 18px 40px -8px rgba(23, 19, 27, 0.45)",
        transformOrigin: "top left",
        willChange: "transform, opacity",
      });
      document.body.appendChild(flyer);

      const dx = toRect.left - detail.fromRect.left;
      const dy = toRect.top - detail.fromRect.top;
      const sx = Math.max(0.22, toRect.width / Math.max(1, detail.fromRect.width));
      const sy = Math.max(0.22, toRect.height / Math.max(1, detail.fromRect.height));
      const midScaleX = Math.max(sx, (1 + sx) * 0.56);
      const midScaleY = Math.max(sy, (1 + sy) * 0.56);

      const anim = flyer.animate(
        [
          { transform: "translate3d(0, 0, 0) scale(1, 1)", opacity: 0.98 },
          {
            transform: `translate3d(${dx * 0.52}px, ${dy * 0.52 - 26}px, 0) scale(${midScaleX}, ${midScaleY})`,
            opacity: 0.94,
            offset: 0.52,
          },
          { transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`, opacity: 0.35 },
        ],
        { duration: 340, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" },
      );

      anim.finished.catch(() => {}).finally(() => {
        flyer.remove();
        targetEl.animate(
          [
            {
              transform: detail.isLeader ? "scale(1.1)" : "scale(1.08)",
              boxShadow: "0 0 0 3px rgba(91, 60, 196, 0.55)",
            },
            {
              transform: "scale(1)",
              boxShadow: "0 0 0 0 rgba(91, 60, 196, 0)",
            },
          ],
          { duration: 280, easing: "ease-out" },
        );
      });
    });
  });
}
