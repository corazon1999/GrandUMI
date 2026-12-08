"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface VirtualListOptions {
  itemCount: number;
  itemHeight: number;
  rowWidth: number;
  columns: number;
  gap: number;
  overscan?: number;
  leadingContentRef?: React.RefObject<HTMLDivElement | null>;
  getGridMetrics?: (width: number) => { columns: number; itemWidth: number; itemHeight: number };
}

interface VirtualListResult {
  containerRef: React.RefObject<HTMLDivElement | null>;
  totalHeight: number;
  startIndex: number;
  endIndex: number;
  columns: number;
  itemWidth: number;
  itemHeight: number;
  measured: boolean;
  /** 高速滚动时为 true，调用方可暂缓挂载新卡片图片，停稳后自动恢复。 */
  isFastScrolling: boolean;
  visibleItems: { index: number; row: number; col: number; isOverscan: boolean }[];
}

/** 超过该速度（px/ms，即 3200px/s）视为高速拖滚，暂缓新卡片拉图避免阻塞解码与带宽。 */
const FAST_SCROLL_VELOCITY_PX_PER_MS = 3.2;
/** 滚动停止后恢复加载图片的延迟（ms）。 */
const FAST_SCROLL_SETTLE_MS = 110;

/**
 * useVirtualList — 虚拟网格列表
 * 只渲染可视区域内的项目，大幅减少 DOM 节点数
 */
export function useVirtualList({
  itemCount,
  itemHeight,
  rowWidth,
  gap,
  overscan = 2,
  leadingContentRef,
  getGridMetrics,
}: VirtualListOptions): VirtualListResult {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const scrollFrameRef = useRef(0);
  const lastScrollRef = useRef<{ top: number; time: number }>({ top: 0, time: 0 });
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [isFastScrolling, setIsFastScrolling] = useState(false);
  const [leadingHeight, setLeadingHeight] = useState(0);
  const [containerSize, setContainerSize] = useState<{ width: number; height: number } | null>(null);

  // 根据容器宽度动态计算列数
  const width = containerSize?.width ?? rowWidth;
  const metrics = getGridMetrics?.(width);
  const effectiveColumns = metrics?.columns ?? Math.max(1, Math.floor((width + gap) / (rowWidth + gap)));
  const effectiveHeight = metrics?.itemHeight ?? itemHeight;
  const rowCount = Math.ceil(itemCount / effectiveColumns);
  const cellHeight = effectiveHeight + gap;
  const totalHeight = rowCount * cellHeight + gap;

  // 计算可视行范围
  const height = containerSize?.height ?? 600;
  const gridScrollTop = scrollTop - leadingHeight;
  const firstVisibleRow = Math.floor(gridScrollTop / cellHeight);
  const endVisibleRow = Math.ceil((gridScrollTop + height) / cellHeight);
  const startRow = Math.max(0, firstVisibleRow - overscan);
  const endRow = Math.min(rowCount, endVisibleRow + overscan);

  const startIndex = startRow * effectiveColumns;
  const endIndex = Math.min(itemCount, endRow * effectiveColumns);

  // 生成可见项列表
  const visibleItems: { index: number; row: number; col: number; isOverscan: boolean }[] = [];
  for (let i = startIndex; i < endIndex; i++) {
    const row = Math.floor(i / effectiveColumns);
    const col = i % effectiveColumns;
    const isOverscan = row < firstVisibleRow || row >= endVisibleRow;
    visibleItems.push({ index: i, row, col, isOverscan });
  }

  // 滚动事件按帧合并：一帧内只提交一次 scrollTop，避免高刷屏上每个 scroll 事件都触发整棵可见卡片重渲染。
  const handleScroll = useCallback(() => {
    if (scrollFrameRef.current) return;
    scrollFrameRef.current = requestAnimationFrame(() => {
      scrollFrameRef.current = 0;
      const el = containerRef.current;
      if (!el) return;
      const nextTop = el.scrollTop;
      const now = performance.now();
      const prev = lastScrollRef.current;
      if (prev.time > 0) {
        const dt = Math.max(1, now - prev.time);
        const velocity = Math.abs(nextTop - prev.top) / dt;
        if (velocity >= FAST_SCROLL_VELOCITY_PX_PER_MS) {
          setIsFastScrolling(true);
        }
      }
      lastScrollRef.current = { top: nextTop, time: now };
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
      settleTimerRef.current = setTimeout(() => {
        settleTimerRef.current = null;
        setIsFastScrolling(false);
      }, FAST_SCROLL_SETTLE_MS);
      setScrollTop(nextTop);
    });
  }, []);

  // 监听容器宽度变化 + 滚动
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (entry.target === el) setContainerSize({ width, height });
        else setLeadingHeight(height);
      }
    });
    ro.observe(el);
    if (leadingContentRef?.current) ro.observe(leadingContentRef.current);
    el.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", handleScroll);
      if (scrollFrameRef.current) cancelAnimationFrame(scrollFrameRef.current);
      scrollFrameRef.current = 0;
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    };
  }, [handleScroll, leadingContentRef]);

  return {
    containerRef,
    totalHeight,
    columns: effectiveColumns,
    itemWidth: metrics?.itemWidth ?? rowWidth,
    itemHeight: effectiveHeight,
    startIndex,
    endIndex,
    measured: Boolean(containerSize && containerSize.width > 0 && containerSize.height > 0),
    isFastScrolling,
    visibleItems,
  };
}
