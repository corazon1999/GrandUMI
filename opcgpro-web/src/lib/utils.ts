import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * 本站的字号阶梯是 Tailwind v4 @theme 里的自定义令牌（--text-body-md 等），
 * tailwind-merge 默认只认识 text-xs/text-sm 这类内置字阶。
 * 不注册的话，`text-body-md text-on-surface` 会被它当成「两个文字颜色」，
 * 后一个把前一个删掉——表现就是底线式输入框的字号莫名其妙掉回 16px。
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [
        {
          text: [
            "display-lg",
            "display-lg-mobile",
            "headline-lg",
            "headline-md",
            "title-md",
            "body-md",
            "body-sm",
            "label-lg",
            "label-md",
            "label-sm",
            "mono-md",
            "mono-sm",
          ],
        },
      ],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
