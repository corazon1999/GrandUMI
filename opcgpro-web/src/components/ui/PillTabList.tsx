"use client";

import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type PointerEvent,
  type ReactNode,
} from "react";
import { useReducedVisualEffects } from "@/hooks/useVisualEffects";
import { cn } from "@/lib/utils";
import { TABLIST } from "./SiteChrome";

const ACTIVE = '[aria-selected="true"], [aria-pressed="true"], [aria-current="page"]';
/** 带一点过冲的缓动：胶囊滑到位时轻轻回弹，而不是匀速挪过去。 */
const EASE = "cubic-bezier(0.22, 1.24, 0.36, 1)";
const TRAVEL = `transform 420ms ${EASE}, width 420ms ${EASE}, height 420ms ${EASE}, background-color 240ms ease-out`;

type Box = { x: number; y: number; w: number; h: number; fill: string };

/**
 * 胶囊轨道。选中底是单独一层，点击后滑到新项并轻微回弹；
 * 按下时胶囊略缩，松手弹回。减少动态效果时直接到位。
 * `data-pill-static` 的按钮自己着色，不带动这层滑块（例如可并存的「我的收藏」）。
 * `data-pill-fill` 给滑块换色，例如超限排位的品红。
 */
export function PillTabList({
  as: Tag = "div",
  bare = false,
  className,
  children,
  onPointerDown,
  onPointerUp,
  onPointerLeave,
  onPointerCancel,
  ...props
}: {
  as?: "div" | "nav";
  /** 调用方已经画了轨道时不再套 TABLIST。 */
  bare?: boolean;
  className?: string;
  children: ReactNode;
} & Omit<ComponentProps<"div">, "className" | "children">) {
  const rootRef = useRef<HTMLElement | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [pressed, setPressed] = useState(false);
  const [travel, setTravel] = useState(false);
  const reduced = useReducedVisualEffects();

  const measure = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    const active = [...root.querySelectorAll<HTMLElement>(ACTIVE)].find(
      (item) => !item.hasAttribute("data-pill-static"),
    );
    if (!active) {
      setBox(null);
      return;
    }
    const rootBox = root.getBoundingClientRect();
    const item = active.getBoundingClientRect();
    if (item.width < 1 || item.height < 1) return;
    const next: Box = {
      x: item.left - rootBox.left - root.clientLeft,
      y: item.top - rootBox.top - root.clientTop,
      w: item.width,
      h: item.height,
      fill: active.dataset.pillFill ?? "",
    };
    setBox((prev) =>
      prev &&
      prev.x === next.x &&
      prev.y === next.y &&
      prev.w === next.w &&
      prev.h === next.h &&
      prev.fill === next.fill
        ? prev
        : next,
    );
  }, []);

  const bind = useCallback((node: HTMLElement | null) => {
    rootRef.current = node;
    if (node) measure();
  }, [measure]);

  useLayoutEffect(() => {
    measure();
    const root = rootRef.current;
    if (!root) return;
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    for (const child of root.querySelectorAll<HTMLElement>("button, a")) observer.observe(child);
    const mutations = new MutationObserver(measure);
    mutations.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["aria-selected", "aria-pressed", "aria-current", "class", "data-pill-fill", "hidden"],
    });
    const frame = requestAnimationFrame(() => setTravel(true));
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      mutations.disconnect();
    };
  }, [measure]);

  const press = (event: PointerEvent<HTMLDivElement>) => {
    onPointerDown?.(event);
    const target = event.target;
    if (target instanceof Element && target.closest("button, a, [role='tab']")) setPressed(true);
  };

  const hostProps = {
    ...props,
    className: cn(!bare && TABLIST, "relative isolate", className),
    onPointerDown: press,
    onPointerUp: (event: PointerEvent<HTMLElement>) => {
      setPressed(false);
      onPointerUp?.(event as PointerEvent<HTMLDivElement>);
    },
    onPointerLeave: (event: PointerEvent<HTMLElement>) => {
      setPressed(false);
      onPointerLeave?.(event as PointerEvent<HTMLDivElement>);
    },
    onPointerCancel: (event: PointerEvent<HTMLElement>) => {
      setPressed(false);
      onPointerCancel?.(event as PointerEvent<HTMLDivElement>);
    },
    children: (
      <>
        {box && (
          <span
            aria-hidden="true"
            data-pill-indicator=""
            className="pointer-events-none absolute top-0 left-0 z-0 rounded-full bg-primary shadow-sm"
            style={{
              width: box.w,
              height: box.h,
              transform: `translate3d(${box.x}px, ${box.y}px, 0) scale(${pressed && !reduced ? 0.96 : 1})`,
              backgroundColor: box.fill || undefined,
              transition: reduced || !travel ? "none" : TRAVEL,
            }}
          />
        )}
        {children}
      </>
    ),
  };

  if (Tag === "nav") return <nav {...hostProps} ref={bind} />;
  return <div {...hostProps} ref={bind} />;
}
