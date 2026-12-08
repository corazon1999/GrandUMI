# 适配 1080P 与 2K 大屏响应式布局

- 日期：2026-12-05
- 分类：优化
- 影响范围：全站页面（首页、卡牌图鉴、构建卡组、数据统计、对战大厅、赛事大厅、顶部导航）
- 状态：已完成

## 玩家可见说明

- 修复在 2560×1440（2K）等大屏显示器上，页面内容被压缩在屏幕中央约一半宽度、两侧留出大片空白的问题。
- 内容区宽度改为随屏幕分辨率分档增长：1080P 下更舒展，2K 下显示更多卡牌列（图鉴从 4 列增至 6 列、构筑卡池 7 列），4K 下继续扩展。
- 大屏下标题、卡名、表格文字等字号同步适度放大，避免高分屏上文字显得过小。
- 卡牌图鉴右侧的领袖详情面板在大屏下改为贴顶跟随，滚动浏览卡牌时不再在下方拖出大片空白色块。
- 1280 宽笔记本、平板与手机竖屏（390×844）的原有布局保持不变。

## 技术说明

- 在 `opcgweb/src/app/globals.css` 末尾纯追加（+64 行 / -0 行）大屏设计系统层，定义三个响应式变量：
  - `--app-max`：<1440px 为 72rem、≥1440px 为 80rem、≥1920px 为 88rem、≥2240px 为 102rem、≥2880px 为 120rem
  - `--app-font-scale`：≥1920px 为 1.05、≥2240px 为 1.09
  - `--app-gutter`：随断点从 clamp(1rem, 2.5vw, 2rem) 递增到 3rem
- **关键约束：不修改 `html` / `body` 的 `font-size`。** 牌桌 `GameBoard.tsx` 使用固定 1280×720 画布加 scale-to-fit 缩放，内部有 117 处 rem 硬编码卡牌尺寸（如 `w-[4.5rem] h-[6.3rem]`），改动根字号会让牌桌元素溢出固定画布被裁切。字号缩放统一由各组件以 `calc(原值 * var(--app-font-scale))` 局部消费。实测 1280/1920/2560/3840 四档 `html` 计算字号恒为 16px。
- 各页面容器改为消费 `--app-max` 并保留下限：`SiteNavigation.module.css`（含齿轮右偏移公式）、`HomeLanding.module.css`（`--page-max`）、`CardCatalogPanel.module.css`、`Builder.module.css`、`MetaStats.module.css`、`Lobby.module.css`、`TournamentPanel.module.css`。
- `CardCatalogPanel` 新增自动列数阶梯（<1680 为 4 列、≥1680 为 5、≥2240 为 6、≥2880 为 7），用户手动选择列数后以手动值为准，不会被自动值覆盖；每行卡牌数选项保持 4/5/6/7/8 五档完整。
- `CardCatalogPanel` 两栏由固定 `800fr : 390fr` 改为 `minmax(0,1fr) clamp(23rem, 22vw, 27rem)`，大屏下详情面板 `position: sticky; top: 1.25rem` 贴顶跟随。
- `SearchResultPanel` 卡池列数由硬编码 4 改为按容器宽度自适应 4→8 列。
- 修复 `Builder.module.css` 中一条从未生效的 header 覆盖规则（`.page` 误写在 `:global()` 内导致选择器永不匹配，且特异性低于 `SiteNavigation`），改用 `data-deck-editor-page` 属性命中。
- 赛事卡片网格仅在 ≥2240px 提升为 4 列：实测 1080P 容器 1408px 下放 4 列会把单卡压到 318px，反而窄于 1280 时的 346px，故 1080P 保持 3 列并放大。
- 对战大厅 `Lobby.module.css` 补充 `@media (max-height: 800px)` 紧凑规则，防止大屏宽度规则在矮视口下把横幅撑高。

## 验证结果

- `npx tsc --noEmit` 通过（退出码 0）。
- 全量测试 `tests/*.test.mjs`：177/184 通过；7 项失败均为既有环境问题（缺失 `public/cards-thumb`、`public/cards` 图片资源，或 `GRANDUMI_TEST_TEMP_ROOT` 未设置），改动前后一致，未引入新失败。
- 四档分辨率 × 五个页面实测（2560×1440 / 1920×1080 / 1280×1024 / 390×844）：
  - 横滚条：全部 20 个组合 `scrollWidth === clientWidth`，无横向溢出。
  - 根字号：四档 `html` 与 `body` 计算值恒为 16px。
  - 内容容器宽度随视口变化，2K 下从改动前的 1216px 提升到 1632px，1080P 下为 1408px。
- 图鉴列数实测：2560 为 6 列、1920 为 5 列、1280 为 4 列、390 为 2 列。
- 构建卡组卡池列数实测：2560 为 7 列、1920 为 6 列、1280 为 4 列。
- 赛事卡片列数实测：2560 为 4 列、其余档位 3 列或 1 列。
- 手动列数优先级实测：2560 自动 6 列 → 手动点 8 列 → 窗口缩至 1960，仍保持 8 列且 `aria-pressed` 正确。
- 轮播组件 `VolumeCoverCarousel.tsx` 及其样式、主题变量定义 `Campaign.module.css`、`src/net`、`src/store`、`src/data` 均零改动。
