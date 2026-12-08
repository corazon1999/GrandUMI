# 修复卡牌图鉴弹数多选下拉面板被裁切

- 日期：2026-12-07
- 分类：修复
- 影响范围：卡牌图鉴筛选栏（弹数多选下拉面板）
- 状态：已完成

## 玩家可见说明

- 修复了在卡牌图鉴中点击“弹数”筛选按钮时，下拉多选面板被顶部筛选卡片边框裁切、无法完整显示的问题。

## 技术说明

- 移除 `opcgpro-web/src/components/home/Campaign.module.css` 中 `.catalogHeader` 的 `overflow: hidden`，并将顶部圆角裁切转移到 `.catalogTitle` 的左上/右上圆角（`border-radius: calc(.75rem - 1px) calc(.75rem - 1px) 0 0`）。
- 在 `opcgpro-web/src/components/home/CardCatalogPanel.tsx` 中为筛选 `<header>` 增加 `relative z-20`，确保下拉面板覆盖在下方卡牌网格之上；同时为移动端“弹数 / 排序”所在的双列容器增加 `relative`，使窄屏下 `max-[1023px]:static` 的 `<details>` 下拉面板仍紧贴该行下方展开。

## 验证结果

- 运行 `npm run build`（含 `prebuild` 卡表打包与 Next.js TypeScript/生产构建）：构建通过。
