# 三项 UI 精修：登录弹窗描边、构筑双滚动条、数据统计表单与表格

- 日期：2026-12-05
- 分类：优化
- 影响范围：登录/注册弹窗、构建卡组、数据统计（环境排行 / Leader 分析 / 对阵一图流）
- 状态：已完成

## 玩家可见说明

- **登录弹窗**：顶部那条 4px 深色粗线去掉了，四周统一为一条柔和细描边，圆角与阴影保留，看起来更干净。
- **构建卡组**：不再出现内外两层滚动条。工作台锁定在一屏内，只有卡池自己能上下滚，右侧卡组面板也不再冒出横向滚动条。
- **数据统计**：
  - 白卡（面板）顶部的 3px 黑色粗线去掉，改为四周统一的 1px 柔和边框 + 12px 圆角。
  - 筛选区不再是一排挤在边框里的扁平小按钮。搜索框独立成一块有质感的输入区；「最低出场数」做成一整条连体分段器；「排序」做成一组独立胶囊，两组在形态上就能分清；右侧「榜单前 30 · 当前 0 位 Leader」是柔和的只读文字，不与可点控件抢视觉。
  - 表格表头不再是浮在上面的灰色胶囊条，改成与表格一体的淡紫灰表头 + 底部 1px 分隔线，长表格滚动时表头吸顶。数字列右对齐并等宽，文本列左对齐，13 列表头与表体逐列严格对齐（实测偏差 0）。
  - 表格行之间只有 1px 细分隔线，鼠标移上去淡紫高亮。
  - 空状态改成居中的放大镜图标 + 引导文案，不再孤零零贴在左下角。
  - 三个 Tab 的表头语言与圆角统一。

## 技术说明

### 一、登录弹窗（`AuthPixel.module.css`）

移除 `.sheet:global([data-modal-dialog][data-paper-ui])` 的 `border-top: 4px solid var(--auth-cap)`，只保留 `border: 1px solid var(--auth-edge)` 与既有阴影。同时清掉随之失效的 `--auth-cap` 变量（两处定义：亮色与夜间主题各一）。

实测四档视口上下左右均为 `1px`，圆角 `12px`。

### 二、构建卡组双滚动条（`Builder.module.css`）

**根因有两处，与最初判断不同：**

1. **外层垂直滚动条**：`.workspace` 硬编码 `height: max(660px, calc(100dvh - 216px))`（1680px 以上为 `- 232px`）。上一轮字号放大后，实际需要扣除的高度在 2K 下是 307.34px（顶栏 101.75 + inner 上下 padding 37.76×2 + 标题 101.75 + 标题下边距 28.32），比硬编码的 232 少了 75.34px，导致 `.page` 溢出 45px。

2. **内层横向滚动条**：来源不是卡池，而是右栏 `.deckScroll` 里的装饰水印 `.watermark`。它用 `right: -45px; bottom: -44px` 做负偏移，负偏移区域被计入滚动容器的可滚动溢出区，把 `.deckScroll.scrollWidth` 从 679 撑到 724。实测隐藏该水印后 `scrollWidth` 立刻回到 694 = `clientWidth`。卡池 `.poolScroll` 在 1000~2560px 共 79 个宽度档位（步进 20px）扫描下全部 `scrollWidth == clientWidth`，不是溢出源。

**修复：**

- `.page`：`overflow: auto` → `overflow: hidden`
- `.inner`：`min-height: 100%` → `height: 100%; min-height: 0`
- `.heading` 加 `flex: none`
- `.workspace`：删掉两处 `calc(100dvh - 216px)` / `- 232px` 魔法数字，改为 `flex: 1 1 0; min-height: 0; height: auto`，由 flex 自动分配剩余高度
- `.watermark`：`right: -45px; bottom: -44px` → `right: 0; bottom: 0`（试过 `translate`，transform 同样会计入滚动溢出，故直接改定位）
- `.poolScroll` / `.deckScroll`：显式 `overflow-x: hidden` 作为硬保证
- 移动端 `@container (max-width: 767px)` 内新增 `.page { overflow-y: auto; overflow-x: hidden }`，保留手机端的整页纵向滚动

同时清掉 `Builder.module.css` 里 `.poolName` / `.poolNumber` 两段死 CSS（21 行，`SearchResultPanel.tsx` 在改动前就没有渲染这两个元素，卡名卡号一直走 `aria-label` 与 `alt`），以及 TSX 里恒为 0 的 `CAPTION_H` 常量。

### 三、数据统计（`MetaStats.module.css` / `MetaStatsParts.tsx` / `MetaStatsWorkspace.tsx`）

- **面板**：移除 `border-top: 3px solid var(--ink)`，改为 `border: 1px solid color-mix(in srgb, var(--rule) 62%, transparent)` + `border-radius: 12px`。
- **筛选栏**：新增独立 `.filterBar` 类，`grid-template-areas: "search stats" / "mins sort"` 两层布局。之所以新建类而不是改 `.controls`，是因为 `.page .controls`（特异性 0,2,0）会压过 `.controls`，直接改无效。
  - 搜索框：浅纸底、内嵌 CSS 绘制的放大镜、40px 高、8px 圆角
  - 最低出场数：`gap: 0` + `border-left` 逐项分隔的连体分段器，选中态 `inset 0 -2px var(--brand)` 下划线
  - 排序：`gap: 6px` + 全圆角独立胶囊
  - 统计标签：`muted-ink`，`align-self: center`，视觉权重低于可点控件
- **表格**：仅作用于 `.tableWrap > table`，不波及 Leader 分析与矩阵表。
  - `table-layout: fixed` + 前三列显式宽度（名次 72px / 领袖 220px / 色系 84px，均乘 `--app-font-scale`），其余 10 列平分，表头表体共用同一套列轨道 → 逐列 x 坐标偏差实测 0
  - 表头 `position: sticky; top: 0`，容器 `overflow: clip`（裁圆角但不建立 scrollport，粘性才能相对 `.page` 生效）；窄屏媒体查询切回 `overflow-x: auto` + `position: static`
  - 表头底色 `color-mix(in srgb, var(--brand) 4%, var(--paper))` + 底部 1px 分隔线
  - 数字列 `font-variant-numeric: tabular-nums` 右对齐，文本列左对齐
  - 行间 1px 分隔线，删除斑马纹，hover 走 `brand 5%`
  - 窄屏给表格 `min-width: 1060px` 由容器横向滚动承载，避免 13 列被压成 0 宽导致文字全裁切
- **空状态**：`.emptyState` 居中，放大镜图标用纯 CSS（`::before` 镜圈 + `::after` 手柄）绘制，未新增图标资源。Trend 无样本时的裸 `<p>` 也改为 `figcaption` + 居中引导，包在 `.trend` 图框内。
- **矩阵表（对阵一图流）**：`.matrix` 补 `overflow: auto`，`table` 改 `width: max-content; min-width: 100%`。此前缺 `overflow`，在 flex/grid 容器里被压到内容最小宽（实测 101.766px），导致 `caption` 说明文字逐字竖排（实测 102×130）。修复后为 2072×45 单行。

## 验证结果

- `npx tsc --noEmit` 通过（退出码 0）。
- 全量测试 `tests/*.test.mjs`：**179/184 通过**，5 项失败均为既有图片资源缺失（`public/cards-thumb/catalog-v1` 等目录不存在），与本次改动无关，与上一轮基线一致。
- 更新 `tests/deck-editor-mobile-viewport.test.mjs`：原断言 `.page` 必须 `overflow: auto`，那正是本次要修的双滚动条前提。改为断言桌面端 `overflow: hidden` **且** 移动端 `@container (max-width: 767px)` 内 `overflow-y: auto` 两种形态并存，保留「动态站内视口 / 顶栏安全区」另两条守护点。
- **登录弹窗**实测（四档）：`borderTopWidth` = `borderRightWidth` = `borderBottomWidth` = `borderLeftWidth` = `1px`，圆角 `12px`。
- **构建卡组**实测：

| 视口 | `.page` sH/cH | `.page` sW/cW | `.poolScroll` sW/cW | 卡池 Y 滚动 | `.deckScroll` sW/cW | `html` 字号 | h1 |
|---|---|---|---|---|---|---|---|
| 2560×1440 | 1176/1176 | 1223/1223 | 826/826 | 0→400 | 1223/1223 | 16px | 37.76px |
| 1920×1080 | 838/838 | 989/989 | 663/663 | 0→400 | 989/989 | 16px | 34.56px |
| 1280×1024 | 799/799 | 657/657 | 422/422 | 0→400 | 657/657 | 16px | 32px |
| 390×844 | 726/726（文档 844/844） | 348/348 | 348/348 | 0→400 | — | 16px | 22px |

  桌面三档外层零垂直/水平滚动，卡池无 X 轴且 Y 轴可正常滚动。390 手机端文档级 `scrollHeight == clientHeight`，无页面级滚动；卡池 `scrollHeight 14325 / clientHeight 519` 是 2383 张卡的虚拟列表正常内容高。

- **数据统计**实测：

| 视口 | 面板 borderTop | 圆角 | 文档宽 | 筛选栏 | 环境排行空态居中偏移 | 矩阵 caption |
|---|---|---|---|---|---|---|
| 2560×1440 | 1px | 12px | 2560/2560 | grid 两行，167px 高 | 0.0px | 2072×45 单行 |
| 1920×1080 | 1px | 12px | 1920/1920 | 两行，153px | 0.0px | 1680×41 单行 |
| 1280×1024 | 1px | 12px | 1280/1280 | 两行，142px | 0.0px | — |
| 390×844 | 1px | 12px | 390/390 | 四行，358px | 0.0px | 338×38 单行 |

- 矩阵表 caption 修复前 102×130（逐字竖排）→ 修复后 2072×45（单行），三档均正常。
- 表格 `table-layout: fixed` 下 13 列逐列 x 坐标偏差实测 0，`font-variant-numeric: tabular-nums` 生效。
- 禁区核验：`VolumeCoverCarousel.tsx`、`Campaign.module.css`、`src/net`、`src/store`、`src/data`、图标全部零改动；`html` / `body` 字号四档实测恒 `16px`。

## 环境说明

本轮排查中发现一件与代码无关但会影响后续验证的事：Next 16 的 `allowedDevOrigins` 默认拦截跨源 dev 资源，用 `http://127.0.0.1:3000` 访问时页面**完全不 hydrate**（实测 React fiber 数 0、卡在「正在装载卡牌数据」），而 `http://localhost:3000` 一切正常（fiber 310）。本轮所有实测均以 `localhost` 进行。这不影响生产构建，但后续本地验证建议统一用 `localhost`，不要误判为功能故障。
