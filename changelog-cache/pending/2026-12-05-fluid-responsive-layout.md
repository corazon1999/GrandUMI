# 全站改为流式响应式布局，适配 2K / 1080P 大屏

- 日期：2026-12-05
- 分类：优化
- 影响范围：全站页面（首页、卡牌图鉴、构建卡组、数据统计、对战大厅、赛事大厅、顶部导航）
- 状态：已完成

## 玩家可见说明

- 页面不再被压缩在屏幕中央的固定宽度区域内。内容区现在始终占满可用宽度，只保留跟随屏幕变化的左右留白。
- 顶部导航改为真正的两端对齐：品牌标识贴左、登录/注册与设置贴右，中间导航项均匀分布，宽度随屏幕铺满。
- 首页英雄区（轮播插画区）与下方内容区同步铺满整屏，不再出现左右两侧的大片留白。
- 卡牌图鉴在大屏上显示更多列（2K 下约 11 列），单张卡面保持合理尺寸而不会被拉大；每行卡牌数量可选档位从 5 档扩展到 7 档（4~10 列）。
- 构建卡组页的卡池区域同样跟随屏幕铺满，两栏比例随可用宽度自适应。
- 数据统计、赛事大厅、对战大厅的内容区均改为铺满宽度，赛事卡片在宽屏下自动增加列数。
- 1280 宽笔记本、平板与手机竖屏（390×844、360×780）的原有布局保持不变。

## 技术说明

- **全局层（`src/app/globals.css`）**：`--app-max` 由原来的断点阶梯（72/80/88/102/120rem）改为流式 `100%`，容器不再有固定宽度上限。`--app-gutter` 改为随视口增长的 `clamp()`，从 `clamp(1rem, 2.5vw, 2rem)` 逐步增加到 `clamp(3rem, 2.6vw, 5rem)`。`--app-font-scale` 保留（≥1920px 为 1.05、≥2240px 为 1.09）。
- **各页容器去上限**：
  - `HomeLanding.module.css`：`--page-max` 改为 `100%`，`--page-inset` 简化为 `var(--page-gutter)`，内容区不再居中限宽。
  - `CardCatalogPanel.module.css`：`.root` 去掉 `max-width: max(var(--app-max), 80rem)` 与 `margin-inline: auto`，改为 `max-width: 100%` + 跟随视口的 padding。
  - `Builder.module.css`：`.inner` 去掉 `min(100% - 64px, max(..., 1216px))`，改为 `width: 100%` + `clamp()` padding。
  - `MetaStats.module.css`：`.analysis` 去掉 `max-width: max(1550px, ...)`。
  - `Lobby.module.css`：`.content` 去掉 `max-width: 60rem` 与居中。
  - `TournamentPanel.module.css`：`.wrap` 去掉 `max-width: var(--app-max, 80rem)` 与居中。
- **顶部导航（`SiteNavigation.module.css`）**：`.inner` 去掉 `max-width: 80rem`，左右 padding 改为 `clamp(1.5rem, 2.4vw, 3rem)`，`min-height` 提到 64px。设置齿轮（fixed 定位）的右偏移同步改为 `clamp(1.5rem, 2.4vw, 3rem)`，与 header 右留白对齐；header 右 padding 相应改为 `calc(clamp(...) + 46px + 安全区)` 给齿轮留位。
- **卡牌网格流式列数**：
  - 图鉴 `autoDesktopColumns()` 改为按「单卡不超过 190px 舒适宽度」推导列数，宽度增量优先转成更多列而非拉伸单卡，上限 14 列。`DENSITY_OPTIONS` 从 `[4,5,6,7,8]` 扩展为 `[4,5,6,7,8,9,10]`，原有 5 档全部保留。用户手动选择列数后仍以手动值为准，不被自动值覆盖。
  - 首页 `.cardGrid` 在大屏改用 `repeat(auto-fill, minmax(...))`，列数随宽度自适应，避免卡牌数量不足时单卡被拉大。
- **测试更新**：`tests/lobby-platform-notice.test.mjs` 第三条断言原为「`.content` 必须有 `max-width: Nrem` 且 `margin-inline: auto`」，与新流式需求冲突。改为断言 `max-width: 100%` 且不再居中，同时保留「`scrollbar-gutter: stable_both-edges`」与「不内嵌 ChatPanel」这两条真正的守护点。测试名同步改为「对战大厅内容区流式铺满，并为滚动条保留对称间距」。
- **红线保持**：未改动 `html` / `body` 的 `font-size`。牌桌 `GameBoard.tsx` 使用固定 1280×720 画布加 `transform: scale()`，内部有 117 处 rem 硬编码卡牌尺寸，根字号必须恒为 16px。实测 2K/1080P/1440/1280/390/360 六档 `html` 计算字号全部为 16px。

## 验证结果

- `npx tsc --noEmit` 通过（退出码 0）。
- 全量测试 `tests/*.test.mjs`：177/184 通过。7 项失败均为既有环境问题（缺失 `public/cards-thumb`、`public/cards` 图片资源，或 `GRANDUMI_TEST_TEMP_ROOT` 未设置），与本次改动无关，改动前后失败清单完全一致。
- 六档分辨率 × 五个页面（共 30 个组合）实测：
  - 内容区宽度：全部等于视口宽度，**空白占比 0%**，不再有居中限宽造成的两侧留白。
  - 横向滚动条：30 个组合全部 `scrollWidth === clientWidth`，无横向溢出。
  - 根字号：六档 `html` 计算值恒为 16px。
- 2K（2560×1440）实测：图鉴约 11 列铺满、构建卡组卡池 8 列、首页卡牌网格随宽度自适应、导航两端对齐、英雄区与轮播铺满全屏。
- 移动端 390×844 与 360×780：布局未被改坏，图鉴仍为 2 列，底部 Tab 导航正常，无横向滚动。
- 轮播组件 `VolumeCoverCarousel.tsx` 及其样式、主题变量定义 `Campaign.module.css`、`src/net`、`src/store`、`src/data` 均零改动。
