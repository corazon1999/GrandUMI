"use client";

import { motion, AnimatePresence, type Transition } from "framer-motion";
import { X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useContainerResponsive, useLayoutQuarterTurn } from "./ResponsiveScope";

interface Props {
  open: boolean;
  onClose?: () => void;
  title?: string;
  /** 标题上方的眉标（如 "RANKING · TOP USER RULES"），对齐参考稿三段式头部。 */
  eyebrow?: string;
  /** 标题右侧的补充说明文字。 */
  subtitle?: string;
  /** 底部动作区；传入后渲染带 border-t 的固定页脚，动作按钮放这里。 */
  footer?: React.ReactNode;
  children: React.ReactNode;
  /**
   * 弹窗宽度档位。全站只允许四档宽度，外加右侧抽屉一档，避免宽度发散：
   * - "sm"     460px  确认框、单列表单
   * - "md"     660px  常规内容弹窗（默认）
   * - "lg"     800px  卡牌详情、双栏内容
   * - "xl"     920px  图鉴筛选、卡组详情等宽内容
   * - "drawer" 460px  右侧抽屉（需 mobileSheet + desktopDrawer）
   * 历史调用点传入的 max-w-* 仍被采纳，但会自动映射到最接近的档位。
   */
  size?: ModalSize;
  /** @deprecated 改用 size；传入 max-w-* 时自动映射到最近档位。 */
  maxWidthClass?: string;
  /** 移动端使用底部抽屉。 */
  mobileSheet?: boolean;
  /** 使用底部抽屉的弹窗在宽屏上改为右侧抽屉。 */
  desktopDrawer?: boolean;
  /** 覆盖遮罩层级；默认保持既有 z-50，仅特殊全局浮层按需提高。 */
  layerClassName?: string;
}

export type ModalSize =
  | "sm" | "md" | "lg" | "xl" | "drawer"
  | "w440" | "w480" | "w520" | "w600" | "w620" | "w640" | "w680"
  | "w740" | "w780" | "w820" | "w880" | "w900" | "w1040";

/**
 * 宽度档位。参考稿 28 个弹窗用到 16 种宽度，这里按 px 直取，
 * 避免为每个弹窗发明新档位名；旧 5 档保留以兼容既有调用点。
 */
const MODAL_SIZE_WIDTH: Record<ModalSize, string> = {
  sm: "28.75rem",
  md: "41.25rem",
  lg: "50rem",
  xl: "57.5rem",
  drawer: "28.75rem",
  w440: "27.5rem",
  w480: "30rem",
  w520: "32.5rem",
  w600: "37.5rem",
  w620: "38.75rem",
  w640: "40rem",
  w680: "42.5rem",
  w740: "46.25rem",
  w780: "48.75rem",
  w820: "51.25rem",
  w880: "55rem",
  w900: "56.25rem",
  w1040: "65rem",
};

/** 把历史 max-w-* 映射到最近档位，让既有调用点自动收敛。 */
const LEGACY_WIDTH_TO_SIZE: [RegExp, ModalSize][] = [
  [/max-w-(3xs|2xs|xs|sm)\b|max-w-\[(2[0-9]|[34][0-9])rem\]|max-w-\[[45][0-9]{2}px\]/, "sm"],
  [/max-w-(md|lg)\b|max-w-\[[45][0-9]rem\]|max-w-\[6[0-9]{2}px\]/, "md"],
  [/max-w-(xl|2xl)\b|max-w-\[(5[0-9]|6[0-9])rem\]|max-w-\[7[0-9]{2}px\]/, "lg"],
  [/max-w-(3xl|4xl|5xl|6xl|7xl)\b|max-w-\[[7-9][0-9]rem\]|max-w-\[[89][0-9]{2}px\]/, "xl"],
];

function resolveModalSize(size: ModalSize | undefined, legacy?: string): ModalSize {
  if (size) return size;
  if (!legacy) return "md";
  for (const [pattern, mapped] of LEGACY_WIDTH_TO_SIZE) {
    if (pattern.test(legacy)) return mapped;
  }
  return "md";
}

const drawerTransition: Transition = {
  "--drawer-offset": { duration: 0.24, ease: "easeOut" },
};

export default function Modal({
  open,
  onClose,
  title,
  eyebrow,
  subtitle,
  footer,
  children,
  size,
  maxWidthClass,
  mobileSheet = false,
  desktopDrawer = false,
  layerClassName = "z-50",
}: Props) {
  const resolvedSize = resolveModalSize(size, maxWidthClass);
  const dialogWidth = MODAL_SIZE_WIDTH[resolvedSize];
  const titleId = useId();
  const viewportRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const containerResponsive = useContainerResponsive();
  const rotateQuarterTurn = useLayoutQuarterTurn();
  const useMobileSheet = mobileSheet && !rotateQuarterTurn;
  const useDesktopDrawer = useMobileSheet && desktopDrawer;
  const largeSheetClasses = containerResponsive
    ? `@[1024px]:items-center @[1024px]:p-4 ${useDesktopDrawer ? "@[1024px]:justify-end @[1024px]:overflow-clip" : "@[1024px]:justify-center"}`
    : `lg:items-center lg:p-4 ${useDesktopDrawer ? "lg:justify-end lg:overflow-clip" : "lg:justify-center"}`;
  const largeDialogClasses = containerResponsive
    ? "@[1024px]:w-[calc(100cqw-2rem)] @[1024px]:rounded-xl @[1024px]:border-b @[1024px]:p-6"
    : "lg:w-[calc(100vw-2rem)] lg:rounded-xl lg:border-b lg:p-6";
  // 宽屏用独立的横向位移覆盖通用弹窗变换，把面板完全移到右侧留白之外。
  const largeDrawerClasses = containerResponsive
    ? "@[1024px]:h-full @[1024px]:transform-none! motion-safe:@[1024px]:translate-x-[calc((100%_+_1rem)*var(--drawer-offset))]"
    : "lg:h-full lg:transform-none! motion-safe:lg:translate-x-[calc((100%_+_1rem)*var(--drawer-offset))]";
  const closedDialog = { scale: 0.9, y: 20, ...(useDesktopDrawer && { "--drawer-offset": 1 }) };
  const openDialog = { scale: 1, y: 0, ...(useDesktopDrawer && { "--drawer-offset": 0 }) };
  const mediumDialogPadding = containerResponsive ? "@[640px]:p-6" : "sm:p-6";

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;

    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    const previousModalCount = Number(document.body.dataset.modalOpenCount ?? "0");
    document.body.dataset.modalOpenCount = String(previousModalCount + 1);
    document.body.style.overflow = "hidden";

    const dialog = dialogRef.current;
    const focusFrame = requestAnimationFrame(() => dialog?.focus({ preventScroll: true }));

    const handleKeyDown = (event: KeyboardEvent) => {
      // 下拉选单等子控件可先处理按键，避免关闭整个弹窗。
      if (event.defaultPrevented) return;
      if (event.key === "Escape" && onCloseRef.current) {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialog) return;

      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      cancelAnimationFrame(focusFrame);
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      const nextModalCount = Math.max(0, Number(document.body.dataset.modalOpenCount ?? "1") - 1);
      if (nextModalCount === 0) delete document.body.dataset.modalOpenCount;
      else document.body.dataset.modalOpenCount = String(nextModalCount);
      previousFocus?.focus();
    };
  }, [open]);

  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    const root = viewportRef.current;
    const viewport = window.visualViewport;
    if (!mounted || !open || !root || !viewport) return;

    // 软键盘和浏览器工具栏可能只改变可见视口，布局视口仍保持原高度。
    const syncViewport = () => {
      root.style.top = `${viewport.offsetTop}px`;
      root.style.height = `${viewport.height}px`;
    };
    syncViewport();
    viewport.addEventListener("resize", syncViewport);
    viewport.addEventListener("scroll", syncViewport);
    return () => {
      viewport.removeEventListener("resize", syncViewport);
      viewport.removeEventListener("scroll", syncViewport);
    };
  }, [mounted, open]);

  const dialog = (
    <AnimatePresence>
      {open && (
        <motion.div
          className={`pointer-events-auto absolute inset-0 flex ${
            useMobileSheet
              ? `items-end justify-center px-0 pb-0 pt-[calc(1rem+var(--layout-safe-top,env(safe-area-inset-top)))] ${largeSheetClasses}`
              : "items-center justify-center px-[calc(1rem+var(--layout-safe-left,env(safe-area-inset-left)))] py-[calc(1rem+var(--layout-safe-top,env(safe-area-inset-top)))] [padding-bottom:calc(1rem+var(--layout-safe-bottom,env(safe-area-inset-bottom)))] [padding-right:calc(1rem+var(--layout-safe-right,env(safe-area-inset-right)))]"
          }`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <div
            className="absolute inset-0 bg-primary-dark/45 backdrop-blur-[2px]"
            onClick={onClose}
          />
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={title ? titleId : undefined}
            data-paper-ui
            data-modal-dialog
            data-modal-size={resolvedSize}
            tabIndex={-1}
            style={{ width: `min(${dialogWidth}, ${containerResponsive ? "calc(100cqw - 2rem)" : "calc(100vw - 2rem)"})` }}
            className={`relative z-10 flex min-h-0 max-h-full flex-col overflow-hidden border border-outline bg-surface text-on-surface shadow-xl outline-none ${
              useMobileSheet
                ? `w-full rounded-t-[16px] border-b-0 p-4 pb-[calc(1rem+var(--layout-safe-bottom,env(safe-area-inset-bottom)))] ${largeDialogClasses}`
                : `rounded-[12px] p-4 ${mediumDialogPadding}`
            } ${useDesktopDrawer ? largeDrawerClasses : ""}`}
            initial={closedDialog}
            animate={openDialog}
            exit={closedDialog}
            transition={useDesktopDrawer ? drawerTransition : undefined}
          >
            {title && (
              <header className="mb-4 shrink-0 border-b border-outline pb-3 pr-12">
                {eyebrow && (
                  <p className="mb-1 text-label-sm uppercase tracking-widest text-on-surface-muted">{eyebrow}</p>
                )}
                <h2 id={titleId} className="font-display text-headline-lg text-on-surface">
                  {title}
                  {subtitle && <span className="ml-3 font-body text-label-sm font-normal text-on-surface-muted">{subtitle}</span>}
                </h2>
              </header>
            )}
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="关闭弹窗"
                className="absolute right-2 top-2 flex size-12 items-center justify-center rounded-[6px] text-xl text-on-surface-muted transition-colors hover:bg-surface-subtle hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary"
              >
                <X aria-hidden="true" className="size-5" />
              </button>
            )}
            <div
              className="min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain pr-1 [scrollbar-gutter:stable]"
              data-modal-scroll-region
              tabIndex={0}
            >
              {children}
            </div>
            {footer && (
              <footer
                data-modal-footer
                className="mt-4 flex shrink-0 flex-wrap items-center justify-end gap-3 border-t border-outline pt-3"
              >
                {footer}
              </footer>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (!mounted) return null;
  // 门户根本身固定到视口并提供宽度查询。旧浏览器会让查询容器捕获固定定位的子元素，
  // 因此遮罩使用绝对定位填满这个根，避免落入页面末尾的零高容器。
  return createPortal(
    <div ref={viewportRef} className={`pointer-events-none fixed inset-0 h-dvh ${layerClassName}`} style={{ containerType: "inline-size" }}>
      {dialog}
    </div>,
    document.body,
  );
}
