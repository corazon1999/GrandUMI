# 构筑页重做：分段式切换、一体化数量步进器、卡组广场与我的卡组统一纸质风格

- 日期：2026-12-06
- 分类：优化
- 影响范围：卡组构筑器、我的卡组、卡组广场
- 状态：已完成

## 玩家可见说明

- **顶部三个切换（编辑卡组 / 我的卡组 / 卡组广场）变大了**。以前是贴在导航下沿的一行细小文字，像面包屑，容易看漏；现在是一块独立的分段控件：灰色凹槽里三枚按钮，当前所在的那枚是白底带阴影，一眼能看出在哪一页。
- **卡牌数量的加减控件重做了**。以前是「−」「数字」「+」三个互不相连的小方块，每个只有 24px，不好点也不好读；现在合并成一块连通的步进器，两侧按钮 38px、中间数字放大加粗，数量到上限时数字变品牌色提示「满了」。
- **「卡组广场」不再是一个黑色页面**。它原来整页深色（深灰底白字橙色按钮），跟图鉴、统计数据、个人中心这些浅色页面完全是两套风格，切过去像换了个网站。现在统一成纸质白底 + 细描边 + 品牌紫按钮，和其它页面一致。
- 未登录时构筑页只显示「编辑卡组」一项；「我的卡组」「卡组广场」是账号数据，登录后才出现。

## 技术说明

### 一、切换控件（`PlayerCollection.module.css` `.subnav`）

原实现：

```css
.subnav { gap: 1.25rem; padding-inline: max(4%, ...); border-bottom: 1px solid var(--rule); }
.subnav button { min-height: 44px; border-bottom: 3px solid transparent; font-size: .9rem; }
```

两个问题：

1. `font-size: .9rem` 是固定值，**没有乘 `--app-font-scale`**，所以 2K/4K 下不随全站放大，相对更小。
2. `border-bottom` 下划线样式贴着导航栏，视觉上属于二级导航/面包屑语法，与旁边的主导航抢层级。

改为分段控件：`--wash` 凹槽 + `--radius-control` 圆角 + 选中项白底 `--paper` + 细阴影。字号 `calc(14px * var(--app-font-scale, 1))`、高度 `calc(36px * ...)`，全部接缩放。

单一项时（访客态）用 `[data-count="1"]` 收掉凹槽与边框，退化成一行轻量小标题——只有一项还画个凹槽是假的可切换暗示。

### 二、数量步进器（`Builder.module.css` `.entryOps`）

原实现是三个散件：24×24 方块、裸文本数字、24×24 方块，`gap: 6px` 分隔，都只有 `border-radius: 4px`。点击目标远低于 44px 建议值，且视觉上读不出「这是一个可调数量」。

改为一体化步进器：共享一个圆角外框（`overflow: hidden`），两侧按钮 32px、中间数字 `min-width: 34px` 配 `border-inline` 分隔线，形成连续控件。实测整块 118×40，两侧按钮 38×38（含内边距），中间数字字号 16.5px（原 12px）。

新增 `data-full` 属性：数量达上限时中间数字转为品牌色。TSX 里加的是 `data-full={full ? "true" : undefined}`，`full` 是组件原有变量，不新增状态。

同时把中间数字从 `aria-hidden="true"` 改为 `aria-label={当前 N 张}` —— 原来数量对读屏用户完全不可见。

### 三、卡组广场（`DeckPlazaPanel.tsx` + `PlayerCollection.module.css`）

原实现通篇是 Tailwind 深色类：`bg-gray-900`、`text-white`、`border-gray-800`、`bg-orange-500`。这与全站的纸质浅底视觉（`--paper` / `--ink` / `--brand`）是两套语言。

改为 CSS Module + 站点 token，新增 `.plaza*` 系列约 30 条规则。**JSX 里所有逻辑原样保留**：`query`/`color`/`sort`/`mineOnly`/`page` 这些 state、`useReport` 数据获取、`openPublish`/`submitPublish`/`deletePublication` 回调、`HomeRequest` 调用、`DeckDetail` 子组件全部未动，只替换了 `className`。

顺带补了无障碍：搜索框与两个下拉原先无 `aria-label`，现在有；点赞按钮的 `aria-pressed` 之外补了含当前赞数的 `aria-label`。

### 四、我的卡组字号接入缩放

`PlayerCollection.module.css` 里有 10 处硬编码 `rem` 字号（`.85rem` / `.8rem` / `.75rem` / `.68rem` / `.72rem` / `.78rem` / `1.25rem` 等），全部换算成 `calc(Npx * var(--app-font-scale, 1))`，与模块内既有的 `--fs` 体系一致。`.metricValue` 用的是 `clamp()` 已响应式，未改。

### 五、访客态补齐切换栏（`GuestHome.tsx` + `DeckChoosePanel.tsx`）

发现结构性不一致：登录后走 `MainPanel` → `DeckChoosePanel`（有切换栏），未登录走 `GuestHome` → **直接渲染 `DeckEditorWorkspace`，完全没有切换栏**。这是用户反馈「第二行 tab 展示不对」的直接原因之一——截图那个页面是访客态。

给 `DeckChoosePanel` 加 `guest` 参数，访客只渲染「编辑卡组」一项；`GuestHome` 改为用它包裹构筑器，两条路径视觉一致。

## 验证结果

- `npx tsc --noEmit` 通过（退出码 0）。
- 全量测试 `tests/*.test.mjs`：**180/185 通过**，5 项失败均为既有图片资源缺失，与改动前基线一致。
- 切换控件实测（登录态 Chrome 会话）：

| 项目 | 结果 |
|---|---|
| tab 数量 | 访客 1 项（`data-count="1"`），登录 3 项 |
| 字号 | 17.7px（2K，随 `--app-font-scale` 缩放，原固定 14.4px） |
| 按钮高度 | 42px |
| 圆角 | 8px（`--radius-control`） |

- 步进器实测（注入卡组数据）：

| 项目 | 改前 | 改后 |
|---|---|---|
| 整块尺寸 | 约 84×24 | **118×40** |
| 两侧按钮 | 24×24 | **38×38** |
| 中间数字字号 | 12px | **16.5px** |
| 圆角 | 4px | 8px（统一令牌） |
| 满编提示 | 无 | `data-full="true"` 数字转品牌色 |

- 卡组广场实测（2560×1440 / 1920×1080 / 390×844 三档）：头部底色 `rgb(255,255,255)`、深色 Tailwind 类**零残留**、无横向滚动、根字号恒 16px。
- 清理：临时验证页 `layout-verification/deck-plaza-probe` 与全部临时脚本已删除。

## 附带修复

- `src/app/layout-verification/probe-ui/page.tsx` 是上游合并带进来的孤儿文件，引用了已被移除的 `previewItems` prop，导致 `tsc` 报错。改为现存 prop `manual listStatuses`。
- `tests/leader-champion-titles.test.mjs` 断言 `PlayerListPanel.tsx` 里存在 Tailwind 类名 `flex min-w-0 flex-wrap items-start gap-1`，但该组件在更早的改造中已迁到 CSS Module（`styles.nameLine`）。这是**测试前提过时**而非功能回归（`.nameLine` 实现了等价的 `display:flex` + `flex-wrap:wrap` + `min-width:0`）。断言改为校验结构意图，并新增三条对 CSS 实际实现的校验，避免只改类名却丢布局。
