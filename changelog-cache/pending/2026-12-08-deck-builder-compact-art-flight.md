# 优化构筑卡组页交互、卡面渲染与图片加载

- 日期：2026-12-08
- 分类：优化
- 影响范围：构筑卡组页（`DeckEditorWorkspace`、`SearchResultPanel`、`DeckInfoPanel`）
- 状态：已完成

## 玩家可见说明

- 缩小右侧卡牌池单卡尺寸，提升同屏可浏览的卡牌数量；点击卡面即可直接加入卡组或设为领袖。
- 左侧卡组列表改为按「角色 / 事件 / 舞台」分组的卡面网格展示，直观呈现已加入的卡牌与数量，搭配一体化分段式加减微调器与半透明角标，支持点击减卡、右键/长按查看详情。
- 新增并优化了点击卡牌加入卡组时的飞入跳转动画，可清晰看到卡牌从右侧牌池飞入左侧卡组对应位置。
- 构筑页卡面网格改用轻量级响应式 AVIF 缩略图加载，大幅减少页面首次加载的图片流量与等待时间，仅在悬停预览或查看详情时按需加载高清大图。

## 技术说明

- 新增 `opcgpro-web/src/components/deck-editor/CardArtImage.tsx`，通过 `catalogImageSrcSet` 按实际渲染宽度请求 `192/256/384` 三档 AVIF 派生图（缺失或慢加载时回退 WebP 与直连源）。
- 更新 `opcgpro-web/src/components/deck-editor/SearchResultPanel.tsx`：桌面端牌池固定 6 列紧凑网格（移动端 3–4 列）并收紧卡下文字高度，移除冗余按钮，改用 `CardArtImage` 与 `launchDeckFlight`。
- 更新 `opcgpro-web/src/components/deck-editor/DeckInfoPanel.tsx` 与 `DeckEditorWorkspace.tsx`：左侧卡组恢复分组卡面网格 `DeckCardGridItem` 渲染，桌面端右侧牌池支持独立吸顶滚动。
- 新增 `opcgpro-web/src/components/deck-editor/deckFlight.ts`，实现双帧测量目标卡位、弧线飞入及落点高亮动画，移动端牌池页签下可飞向「卡组」标签。
- 新增回归测试 `opcgpro-web/tests/deck-editor-card-art-and-flight.test.mjs`。

## 验证结果

- `npx tsc --noEmit` 通过。
- `node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test tests/deck-editor-*.test.mjs tests/deck-image-export.test.mjs` 全部 21 项测试通过。
- Playwright 实机验证（1600×1000 桌面端、390×844 移动端）：首屏牌池请求由 15 张 `cards-webp`（1.55 MB）优化为 36 张 `cards-thumb/catalog-v1/192` AVIF（371.9 KB，单张约 10.3 KB），点击加入卡组飞入动画正常触发。
