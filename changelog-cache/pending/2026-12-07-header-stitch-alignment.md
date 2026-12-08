# 顶栏与 Stitch 参考稿对齐

- 日期：2026-12-07
- 分类：优化
- 影响范围：全站顶栏（首页、图鉴、构建卡组、数据统计、对战、赛事等所有使用 `SiteHeader` 的页面）
- 状态：已完成

## 玩家可见说明

- 顶栏恢复参考稿的深紫斜向渐变，左上偏深、右下偏亮，和设计稿一致。
- 顶栏换成参考稿的紧凑高度与间距，导航项更贴合、图标与文字更精致，当前页仍是白色胶囊高亮。
- 顶部左侧标志沿用现在的船轮图标，不再套白底色块。

## 技术说明

- `.header-gradient` 改为 Stitch 参考稿的 `135deg` 斜向渐变：深端 `color-mix(in srgb, var(--brand-accent) 34%, #0a0612)`、亮端 `var(--brand-accent)`。默认主题色下渲染约 `#241537 → #563879`，与参考稿 `<style>` 里的 `linear-gradient(135deg, #241536 0%, #563879 100%)` 一致；玩家改主题色仍是整条渐变跟着变，不写死色值。
- 导航项按参考稿实测值重写（`SiteNavigation.tsx` 的 `NAV_BASE/NAV_IDLE/NAV_CURRENT`）：`px-3 py-1.5`、`gap-1.5`、`rounded-[8px]`、`text-label-md`(13px/600/18px 行高)、图标 16px、容器 `gap-x-1`，与参考稿逐项实测一致（项高 30px、当前项 72×30、圆角 8px、间距 4px）。
- 桌面端顶栏内层高度从 `h-[4.25rem]` 收成参考稿的 `h-16`，品牌标题去掉 `@[1200px]:text-headline-lg` 覆写，回到参考稿的 `headline-md` 20px。
- header 边框恢复 `border-primary-dark`，与参考稿 `border-b border-primary-dark`（实测 `1px solid #241536`）一致。
- 品牌标志沿用项目现有 `ShipWheel` 图标（不用参考稿的 Material Symbols），去掉白底包裹块。
- 手机端导航保留 `min-h-11`（48px 实测）触控高度与底部横排布局，仅桌面端收成参考稿的紧凑尺寸。

## 验证结果

- `npx tsc --noEmit` 通过。
- 与 Stitch 参考稿 `html/06_*.html` 同宽 1280 渲染后逐项比对：header 高 64px、导航项内边距 `6px 12px`、圆角 8px、gap 6px、项高 30px、图标 16px、标签 13px/600、行高 18px，全部与参考稿实测相同。
- 渐变采样对比（883 宽）：参考稿 y=3 行 `(37,22,55)→(82,53,115)`，实现 `(36,23,54)→(79,52,112)`，端色与走向一致。
- 390×844 与 360×780 手机竖屏实测：导航项高 48px、无横向溢出、顶栏 113px。
- `tests/home-sidebar.test.mjs`、`tests/deck-editor-back-navigation.test.mjs` 通过。
- 当前分支 `ui-redesign` 工作区有大量无关改动，本次未提交、未推送、未部署。
