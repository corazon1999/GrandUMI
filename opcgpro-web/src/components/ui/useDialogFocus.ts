"use client";

import { useEffect, useRef } from "react";

const stack: HTMLElement[] = [];

/** 弹层共用焦点边界，仅栈顶处理键盘，关窗后还原原来的焦点。 */
export function useDialogFocus(open: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root || !open) return;
    const previous = document.activeElement;
    stack.push(root);
    const items = () => Array.from(root.querySelectorAll<HTMLElement>(
      'button:enabled,input:enabled,textarea:enabled,select:enabled,a[href],[tabindex]:not([tabindex="-1"])'
    )).filter(item => item.tabIndex >= 0 && item.getClientRects().length > 0);
    const cycle = (event: KeyboardEvent) => {
      if (stack.at(-1) !== root || event.key !== "Tab") return;
      const list = items();
      const i = list.indexOf(document.activeElement as HTMLElement);
      event.preventDefault();
      const next = event.shiftKey ? (i <= 0 ? list.length - 1 : i - 1) : (i + 1) % list.length;
      list[next]?.focus();
    };
    const redirect = (event: FocusEvent) => {
      if (stack.at(-1) === root && !root.contains(event.target as Node)) items()[0]?.focus();
    };
    document.addEventListener("keydown", cycle, true);
    document.addEventListener("focusin", redirect, true);
    return () => {
      document.removeEventListener("keydown", cycle, true);
      document.removeEventListener("focusin", redirect, true);
      const top = stack.at(-1) === root;
      stack.splice(stack.indexOf(root), 1);
      if (top && previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, [open]);
  return ref;
}