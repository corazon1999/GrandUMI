import assert from "node:assert/strict";
import test from "node:test";
import { calculateLayoutScale, resolveGameLayout } from "../src/lib/gameLayout.ts";
import {
  LAYOUT_CANVAS_SIZES,
  LAYOUT_PREVIEW_OPTIONS,
  normalizeStoredLayoutPreviewMode,
} from "../src/lib/layoutSettings.ts";

test("布局设置只提供电脑和手机竖屏", () => {
  assert.deepEqual(
    LAYOUT_PREVIEW_OPTIONS.map((option) => option.value),
    ["desktop", "mobile-portrait"],
  );
  assert.deepEqual(LAYOUT_CANVAS_SIZES["mobile-landscape"], { width: 844, height: 390 });
});

test("旧手机横屏设置自动迁移为电脑布局", () => {
  assert.equal(normalizeStoredLayoutPreviewMode("mobile-landscape"), "desktop");
  assert.equal(normalizeStoredLayoutPreviewMode("mobile-portrait"), "mobile-portrait");
  assert.equal(normalizeStoredLayoutPreviewMode("desktop"), "desktop");
});

test("真实手机竖屏直接铺满可用视口", () => {
  assert.deepEqual(resolveGameLayout("desktop", true), {
    mode: "mobile-portrait",
    rotateQuarterTurn: false,
    edgeToEdge: true,
  });
});

test("电脑上的手动竖屏预览保留正向画布", () => {
  assert.deepEqual(resolveGameLayout("mobile-portrait", false), {
    mode: "mobile-portrait",
    rotateQuarterTurn: false,
    edgeToEdge: false,
  });
});

test("手机转横后退出竖屏预览，电脑默认使用原牌桌", () => {
  assert.equal(resolveGameLayout("mobile-portrait", false, true).mode, "desktop");
  assert.equal(resolveGameLayout("desktop", false).mode, "desktop");
  assert.equal(resolveGameLayout("mobile-portrait", true).edgeToEdge, true);
});

test("旋转后按交换宽高的视觉占位计算缩放", () => {
  assert.equal(calculateLayoutScale({
    hostWidth: 390,
    hostHeight: 844,
    canvasWidth: 844,
    canvasHeight: 390,
    rotateQuarterTurn: true,
    edgeToEdge: true,
  }), 1);

  assert.equal(calculateLayoutScale({
    hostWidth: 360,
    hostHeight: 780,
    canvasWidth: 844,
    canvasHeight: 390,
    rotateQuarterTurn: true,
    edgeToEdge: true,
  }), 360 / 390);
});
