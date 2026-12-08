# 全局 UI 骨架对齐：2K/1080P 比例、字号缩放与页面舞台

- 日期：2026-12-05
- 分类：优化
- 影响范围：全站（顶部导航、首页、卡牌图鉴、构建卡组、数据统计、对战大厅、赛事大厅、好友列表、登录弹窗）
- 状态：已完成

## 玩家可见说明

- 2K 与 4K 显示器上文字和控件明显变大，不再需要凑近看。导航项、标题、正文、卡名、表格、按钮、输入框、弹窗统一按比例放大，不会出现「标题变大了但按钮还是很小」的割裂感。
- 超大屏不再把内容拉成一条过宽过扁的细长条。页面内容改为在舒适的宽度内居中展示，两侧留白随屏幕增大：
  - 首页与赛事大厅这类「展示阅读型」页面在 2K 下内容宽约 1792px；
  - 图鉴、构筑、统计、大厅这类「工作台型」页面在 2K 下约 2208px，右侧详情栏加宽、左侧卡牌区能容纳更多列。
- 顶部导航条背景、首页深紫英雄区与轮播插画、页脚背景仍然铺满整个屏幕宽度，只有内容本身居中。
- 首页「最近收录」的 7 张卡牌现在严格铺满整行，右侧不再留出约 40% 的空白。
- 首页英雄区的文案左边缘与下方卡牌区左边缘精确对齐，不再有左侧「孤岛感」，纵向高度也随字号一起放大。
- 1280 宽笔记本、平板与手机竖屏（390×844 / 360×780）完全保持原有显示效果。

## 技术说明

### 一、提高缩放梯度（`src/app/globals.css`）

`--app-font-scale` 由原来的 1 / 1.05 / 1.09 提高到：

| 断点 | 值 |
|---|---|
| < 1440px | 1 |
| ≥ 1440px | 1.02 |
| ≥ 1920px（1080P） | 1.08 |
| ≥ 2240px（2K） | 1.18 |
| ≥ 2880px（4K） | 1.28 |

**`html` / `body` 的 `font-size` 始终未改动**，实测六个视口下 computed 值恒为 `16px`。牌桌 `GameBoard.tsx` 使用固定 1280×720 画布加 `transform: scale()`，内部有 117 处 rem 硬编码卡牌尺寸，根字号必须保持 16px。所有字号缩放一律通过 `calc(基准值 * var(--app-font-scale, 1))` 在组件内局部消费。

### 二、差异化弹性舞台（新增两个变量）

```css
--app-stage-showcase: clamp(75rem, 84vw, 112rem);  /* 2K 实测 1792px */
--app-stage-workspace: clamp(75rem, 94vw, 138rem); /* 2K 实测 2208px */
```

- **展示/阅读型**（首页主体、赛事大厅）：`--app-stage-showcase`，避免超宽阅读疲劳。
- **工作台型**（图鉴、构筑、统计、大厅）：`--app-stage-workspace`，充分利用宽屏做多列布局与加宽侧栏。
- **全幅层保持 100%**：导航条背景、英雄区深紫背景与轮播插画、页脚背景仍铺满全屏，只有内容居中。

各页面接入方式：

| 文件 | 改法 |
|---|---|
| `HomeLanding.module.css` | 用共享 `--stage-inset`（`max(gutter, (100% - showcase)/2)`）同时驱动 `.hero` / `.wrap` / `.footerInner` 的左右 padding，使三者左边缘数学对齐；背景仍满宽 |
| `TournamentPanel.module.css` | `.wrap` 改 `max-width: var(--app-stage-showcase)` + `margin-inline: auto` |
| `CardCatalogPanel.module.css` | `.root` 改 `max-width: var(--app-stage-workspace)` + 居中（≥1680px） |
| `Builder.module.css` | `.inner` 改 `max-width: var(--app-stage-workspace)` + 居中 |
| `MetaStats.module.css` | `.analysis` 改 `max-width: var(--app-stage-workspace)` + 居中 |
| `Lobby.module.css` | `.content` 改 `max-width: var(--app-stage-workspace)` + 居中 |

### 三、全量字号与控件缩放

九个模块的样式文件全部改为 `calc(基准 * var(--app-font-scale, 1))` 单点消费，覆盖字号、行高、按钮/输入框高度、胶囊与核心间距：

`SiteNavigation.module.css`、`HomeLanding.module.css`、`HomeMarketCharts.module.css`、`CardCatalogPanel.module.css`、`Builder.module.css`、`MetaStats.module.css`、`Lobby.module.css`、`FriendRoster.module.css`、`TournamentPanel.module.css`、`AuthPixel.module.css`。

### 四、修复两个真实的「双重放大」缺陷

1. **`Builder.module.css`** 原有本地 `--builder-font-scale`（1680→1.05、2240→1.09），与全局 `--app-font-scale` 叠加消费，同一系数被乘两次；且那些断点规则只放大字号、不放大 padding 与行高，放大后必然裁字。已删除本地变量与相关断点，缩放下沉到基础规则单点消费，`font-size` / `line-height` / `padding` 三者同步。
2. **`MetaStats.module.css`** 末尾整段 `@media (min-width: 1920px)` 重复放大 rankCard、表格 th/td 的 padding 与字号，同样与全局层叠加。已删除该二次放大层。

修复 `.sampleValue` 的隐性裁切：原 `line-height: 1` 在 1.18 系数下数字字面框超出行盒（实测 `scrollHeight 46 > clientHeight 38`），改为 `line-height: 1.15` 后正常。

### 五、首页卡牌网格

`HomeLanding.module.css` 大屏 `.cardGrid` 由 `repeat(auto-fill, minmax(...))` 改为 `repeat(7, minmax(0, 1fr))`，与固定的 7 张卡严格匹配。实测 1024~2560 全区间均为 7 列、单行、右侧余量 `0.0px`，填充率 `1.0000`。

`.cardArt` 的 `aspect-ratio: 5/7` 保持不变。

### 六、图鉴列数常量随字号联动

`CardCatalogPanel.tsx`：`CARD_COMFORT_WIDTH`（190）与 `CARD_METADATA_HEIGHT`（44）改为随 `--app-font-scale` 缩放；`autoDesktopColumns()` 在 ≥1680px 时按舞台宽度逐层扣除留白、详情栏、间距与内边距推算列数。`getGridMetrics` 的 `itemHeight = ceil(itemWidth * 179 / 128) + ceil(44 * scale)` 仍严格匹配 `.cardMedia` 的 `aspect-ratio: 128/179`。

`DENSITY_OPTIONS` 保持 `[4,5,6,7,8,9,10]` 七档完整，手动选择优先于自动值的逻辑不变。

### 七、测试更新

`tests/lobby-platform-notice.test.mjs` 第三条断言在上一轮被改成「`.content` 必须 `max-width: 100%` 且不居中」（流式铺满），与本轮改回舞台居中直接冲突。已更新为断言 `max-width: var(--app-stage-workspace)` 且 `margin-inline: auto`，测试名同步改为「对战大厅内容区使用居中舞台，并为滚动条保留对称间距」，保留 `scrollbar-gutter: stable_both-edges` 与「不内嵌 ChatPanel」两条真正的守护点。

## 验证结果

- `npx tsc --noEmit` 通过（退出码 0）。
- 全量测试 `tests/*.test.mjs`：**179/184 通过**（比上一轮的 177 多 2 项，因为补上了 `GRANDUMI_TEST_TEMP_ROOT` 环境变量后 `ui-release` 与 `card-playability` 转为通过）。剩余 5 项失败均为既有图片资源缺失（`public/cards-thumb/catalog-v1`、`public/cards` 等目录不存在），与本次改动无关。
- 统一验收（5 大视图 × 2 档分辨率，实测）：

| 断点 | 视图 | 视口 | 舞台宽 | 占比 | 横向滚动 | 根字号 | scale | 正文 | H1 |
|---|---|---|---|---|---|---|---|---|---|
| 2K | 首页 | 2560 | 1792 | 70.0% | 无 | 16px | 1.18 | 15.34px | 37.76px |
| 2K | 图鉴 | 2560 | 2085 | 81.5% | 无 | 16px | 1.18 | 15.34px | 37.76px |
| 2K | 构筑 | 2560 | 2128 | 83.1% | 无 | 16px | 1.18 | 15.34px | 37.76px |
| 2K | 统计 | 2560 | 2133 | 83.3% | 无 | 16px | 1.18 | 15.34px | — |
| 2K | 赛事 | 2560 | 1698 | 66.3% | 无 | 16px | 1.18 | 12.98px | 37.76px |
| 1080P | 首页 | 1920 | 1613 | 84.0% | 无 | 16px | 1.08 | 14.04px | 34.56px |
| 1080P | 图鉴 | 1920 | 1720 | 89.6% | 无 | 16px | 1.08 | 14.04px | 34.56px |
| 1080P | 构筑 | 1920 | 1725 | 89.8% | 无 | 16px | 1.08 | 14.04px | 34.56px |
| 1080P | 统计 | 1920 | 1736 | 90.4% | 无 | 16px | 1.08 | 14.04px | — |
| 1080P | 赛事 | 1920 | 1528 | 79.6% | 无 | 16px | 1.08 | 11.88px | 34.56px |

- 横向滚动条：10 个组合全部为 0。
- 根字号：10 个组合全部为 16px。
- 字号确实随 scale 放大：正文 15.34px@2K vs 14.04px@1080P（1.093×），H1 37.76px vs 34.56px（1.093×）。
- 首页 7 列网格：1024 / 1100 / 1200 / 1280 / 1440 / 1920 / 2560 全部 7 列单行，右侧余量 `0.0px`，hero 与 wrap 左边缘偏差 `0`。
- 图鉴虚拟列表：2K / 1080P / 1280 / 390 四档在起始、中段、末段三处均零重叠，行距与卡面高匹配。
- 图鉴列数 4~10 七档逐一点击均可用，`aria-pressed` 正确，手动选 10 列后缩到 1280 仍保持 10 列。
- 赛事卡片列数：2K 为 4 列（2239→3、2240→4 边界已验证），1080P 为 3 列，未回退。
- 文字裁切扫描（`scrollWidth > clientWidth`）：构筑、统计排行、统计 Leader 分析三页 × 四档视口全部为 0（仅排除设计上的 `text-overflow: ellipsis` 单行省略）。
- 弹窗：2K 下宽 528.63px、高 593.41px，不超视口；短视口 1024×600 / 2560×800 均 fit。
- 矮视口：`@media (max-height: 800px)` 紧凑横幅规则保留且置于所有宽度规则之后，2560×800 下 hero 收在 160px。
- 移动端 390×844 与 360×780：字号缩放系数为 1，`@container (max-width: 767px)` 与 `(max-width: 420px)` 断点内的固定字号保持原样，无退化。
- 禁区核验：`VolumeCoverCarousel.tsx`、`Campaign.module.css`、`src/net`、`src/store`、`src/data` 全部零改动；`html` / `body` 的 `font-size` 零改动。
