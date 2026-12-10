"use client";

import { useEffect, useRef } from "react";

/**
 * 视图切换入场过渡。
 *
 * 首页各视图在同一路由内按 URL 参数切换，只重渲染子树，容器节点会被 React 复用，
 * 因此「靠 view 值变化播放 CSS 动画」并不可靠（连续切换时不一定重挂载）。
 * 这里直接观察容器的子节点变化：内容真的换了才播一次入场动画，
 * 与 React 的重渲染时机无关，行为稳定。
 *
 * 尊重系统「减少动态效果」偏好：该偏好开启时不做任何动画。
 */
export function useViewTransition<T extends HTMLElement = HTMLDivElement>(
  options: { distance?: number; duration?: number } = {}
) {
  const ref = useRef<T>(null);
  const { distance = 8, duration = 180 } = options;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    let skipFirst = true;
    let animation: Animation | null = null;

    const play = () => {
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
      if (typeof el.animate !== "function") return;
      animation?.cancel();
      animation = el.animate(
        [
          { opacity: 0, transform: `translate3d(0, ${distance}px, 0)` },
          { opacity: 1, transform: "translate3d(0, 0, 0)" },
        ],
        { duration, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "both" }
      );
      animation.finished.catch(() => {}).finally(() => animation?.cancel());
    };

    // 观察子节点增删：视图切换时旧视图卸载、新视图挂载，必然触发。
    const observer = new MutationObserver(() => {
      // 首次挂载不播：进入页面不需要「切换感」。
      if (skipFirst) {
        skipFirst = false;
        return;
      }
      play();
    });
    observer.observe(el, { childList: true });

    // 兜底：子节点数量不变的切换（极端情况）由自定义事件补触发。
    // 事件在 pushState 之后同步派发，此时 React 尚未提交新内容，
    // 所以延后到下一帧再播，动画才作用在新视图上而不是被随后的重渲染冲掉。
    const onNavigate = () => {
      if (skipFirst) {
        skipFirst = false;
        return;
      }
      requestAnimationFrame(() => requestAnimationFrame(play));
    };
    window.addEventListener("grandumi:homelocation", onNavigate);

    return () => {
      observer.disconnect();
      window.removeEventListener("grandumi:homelocation", onNavigate);
      animation?.cancel();
    };
  }, [distance, duration]);

  return ref;
}
