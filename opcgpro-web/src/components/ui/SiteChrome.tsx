"use client";

import type { ReactNode } from "react";
import { FIELD_OUTLINE } from "./FormControls";

/**
 * 站点页面通用外壳构件。
 * 数值对齐 Stitch 参考稿（项目 5218067742491369923）：
 * 内容最大宽 1280px、左右留白 32px、区块纵向 py-10。
 */

/**
 * 站点页面通用外壳构件。
 * 宽度不再写死 1280：默认走 .stitch-container 流式容器，
 * 高密度工具台（图鉴/卡组/回放/管理）传 width="workbench" 走 .stitch-workbench。
 */
export function PageShell({
  children,
  className = "",
  width = "container",
}: {
  children: ReactNode;
  className?: string;
  width?: "container" | "workbench";
}) {
  const shell = width === "workbench" ? "stitch-workbench" : "stitch-container";
  return <div className={`${shell} px-4 sm:px-6 lg:px-page-margin ${className}`}>{children}</div>;
}

export function PageHeader({
  eyebrow,
  title,
  meta,
  actions,
}: {
  eyebrow?: string;
  title: string;
  meta?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-gutter-md">
      <div className="flex flex-col gap-1">
        {eyebrow && <p className="font-mono text-mono-sm uppercase tracking-widest text-on-surface-muted">{eyebrow}</p>}
        <div className="flex flex-wrap items-baseline gap-3">
          <h1 className="font-display text-headline-lg text-on-surface">{title}</h1>
          {meta}
        </div>
      </div>
      {actions}
    </div>
  );
}

/**
 * 主按钮：实色品牌底（对齐参考稿 button-primary：px-4 py-2 + label-md）。
 * 高度按指针设备分级：触摸设备保 44px 命中区，鼠标设备收到 36px，
 * 让 13px 的字不再陷在过高的壳里。
 */
export const BTN_PRIMARY =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[8px] bg-primary px-4 py-2 " +
  "text-label-md text-on-primary shadow-sm transition-colors duration-state-change pointer-fine:min-h-9 " +
  "hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary " +
  "disabled:cursor-not-allowed disabled:opacity-55";

/** 次按钮：白底细描边（对齐参考稿 secondary）。 */
export const BTN_SECONDARY =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[8px] border border-outline bg-surface px-4 py-2 " +
  "text-label-md text-on-surface shadow-sm transition-colors duration-state-change pointer-fine:min-h-9 " +
  "hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary " +
  "disabled:cursor-not-allowed disabled:opacity-55";

/**
 * 行内按钮：卡片动作条、标签页、列表行操作。
 * 与主/次按钮同一字阶（label-md），只压缩横向留白，避免「小字撑大按钮」。
 */
export const BTN_INLINE =
  "inline-flex min-h-11 items-center justify-center gap-1 whitespace-nowrap rounded-[6px] px-2.5 py-1.5 pointer-fine:min-h-9 " +
  "text-label-md transition-colors duration-state-change " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary " +
  "disabled:cursor-not-allowed disabled:opacity-55";

/**
 * 分段标签页：对齐 Stitch 参考稿的胶囊轨道。
 * 浅底全圆角槽，选中项由滑块铺品牌色并带滑动回弹，未选中只留字、不加框。
 * 触摸设备保 44px 命中区，指针设备收到 36px。
 */
export const TABLIST =
  "inline-flex max-w-full flex-wrap items-center gap-0.5 rounded-full bg-surface-background p-1";
export const TAB_BASE =
  "inline-flex min-h-11 relative z-[1] items-center justify-center gap-1 rounded-full px-4 text-label-md " +
  "transition-colors duration-300 ease-out pointer-fine:min-h-9 " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-55";
/** 选中底由 PillTabList 的滑块绘制，这里只负责字色，避免按钮自己的底色把滑动盖住。 */
export const TAB_ACTIVE = "text-on-primary";
export const TAB_IDLE = "text-on-surface-muted hover:text-on-surface";

/** 小号芯片：筛选条件与批次切换共用。 */
export const CHIP_IDLE =
  "inline-flex items-center gap-1 rounded-[6px] border border-outline bg-surface-background px-2.5 py-1 " +
  "font-mono text-mono-sm text-on-surface transition-colors duration-state-change " +
  "hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";
export const CHIP_ACTIVE =
  "inline-flex items-center gap-1 rounded-[6px] border border-primary bg-primary px-2.5 py-1 " +
  "font-mono text-mono-sm text-on-primary transition-colors duration-state-change " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

/** 纸面卡片容器。 */
export const PANEL = "rounded-[12px] border border-outline bg-surface shadow-sm";

/**
 * 表单控件样式常量。
 * 历史上这里是底线式样式，调用点一律引用 FIELD_UNDERLINE；
 * 现在值换成 FormControls 的微圆角框体，导出名保持不变以免破坏既有引用与测试。
 */
export const FIELD_UNDERLINE = FIELD_OUTLINE;

/** 胶囊搜索框外壳。 */
export const SEARCH_PILL =
  "flex items-center gap-2 rounded-full border border-outline-strong bg-surface px-3 py-1.5 shadow-sm " +
  "transition-colors focus-within:border-primary focus-within:ring-1 focus-within:ring-primary";

/** 缺省值统一占位符。 */
export const EMPTY = "—";
