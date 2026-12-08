# 全站可点击元素统一手型指针，并加入视图切换过渡动画

- 日期：2026-12-05
- 分类：优化
- 影响范围：全站（所有页面的按钮、链接、可点击容器、表单控件；首页各视图之间的切换）
- 状态：已完成

## 玩家可见说明

- 鼠标移到任何可以点的地方，指针都会变成手型，不再需要试探哪里能点。
- 切换导航（主页 / 卡牌图鉴 / 构建卡组 / 数据统计 / 对战）时，新页面会有一个轻微的淡入上移过渡，不再是生硬地瞬间替换。
- 禁用状态的按钮显示为禁止符号，文本框保持文本光标，可以拖动卡牌的地方显示抓手，加载中的按钮显示等待动画。
- 如果系统开启了「减少动态效果」，切换时不做位移动画，直接显示。

## 技术说明

### 全局鼠标指针层（`src/app/globals.css`）

项目此前没有任何全局 cursor 规则，全仓 202 个样式/组件文件里只有 10 个零散写了 `cursor: pointer`，实测五个页面共 355 个可点击元素中首页缺 28 个、构建卡组缺 44 个、图鉴与统计各缺 9 个。

新增全局指针层，用低特异性的 `:where()` 批量覆盖，不覆盖组件已有的具体类名规则：

- 可点击控件：`button`、`a[href]`、`summary`、`label[for]`，以及 `[role="button"|"tab"|"link"|"menuitem"|"option"|"switch"|"checkbox"|"radio"|"treeitem"|"gridcell"|"row"]` → `pointer`
- 挂了点击处理的容器：`[onclick]`、`[tabindex]:not([tabindex="-1"])`、`[data-clickable]` → `pointer`
- 表单按钮型 input（button/submit/reset/checkbox/radio/file）与 `select` → `pointer`
- 禁用态（`:disabled`、`[aria-disabled="true"]`）→ `not-allowed`，优先级高于上面的可点击规则
- 文本输入类（各类 text/search/email/password/textarea/contenteditable）→ `text`
- `[draggable="true"]` → `grab`，按下时 `grabbing`
- `[aria-busy="true"]`、`[data-cursor="wait"]` → `wait`

不使用 `*` 通配，避免把文字选择、表格原生行列拖拽等语义一起改掉。

实测结果：主页 37 个、图鉴 136 个、构建卡组 128 个、统计 40 个、赛事 14 个可点击元素，**cursor 缺失全部归零**，且没有禁用态被误改为手型。

### 视图切换过渡动画

首页各视图在同一路由内按 URL 参数切换（`?view=catalog` 等），不走 Next 路由跳转，所以不使用 Next 的 `viewTransition` 实验特性（当前 React 19.2.4 也未导出 `ViewTransition` 组件）。

新增 `src/hooks/useViewTransition.ts`：

- 用 `MutationObserver` 观察视图容器（`main` 的直接子节点）的子节点增删。视图切换时旧视图卸载、新视图挂载，必然触发观察回调。
- 触发后用 Web Animations API 播放 180ms 的 `opacity 0→1` + `translate3d(0, 8px, 0) → 0`，缓动 `cubic-bezier(0.22, 1, 0.36, 1)`。
- 首次挂载不播动画（进入页面不需要「切换感」）。
- 兜底：同时监听 `grandumi:homelocation` 自定义事件，覆盖子节点数量不变的极端情况。
- 尊重 `prefers-reduced-motion: reduce`，该偏好开启时不做任何动画。

**关键实现说明**：最初尝试「`view` 值变化 → `useEffect` 播放」，实测在连续切换时不稳定 —— React 会复用容器 DOM 节点，`useEffect` 的依赖变化不一定伴随重挂载，导致第二次之后的切换不播动画。改用 MutationObserver 观察真实 DOM 变化后，播放行为与 React 重渲染时机完全解耦，实测连续四次切换每次都正常播放（采样到 `opacity` 最低值为 0.000）。

接入点：`MainPanel.tsx` 与 `GuestHome.tsx` 的视图容器分别用 `ref={viewTransitionRef}` 挂载。

### 一并说明

`src/components/home/homeLocation.ts` 曾尝试改为 `router.push`（以为 `history.pushState` 不会通知 React），实测推翻了该假设：纯 `pushState` 能正常驱动 `useSearchParams` 更新视图，而 `router.push` 到同路径不同 query 在该版本下反而会被静默忽略。因此该文件最终**完全恢复原状（diff 为 0）**，导航逻辑未做任何功能改动。

## 验证结果

- `npx tsc --noEmit` 通过（退出码 0）。
- 全量测试 `tests/*.test.mjs`：177/184 通过。7 项失败均为既有环境问题（缺失 `public/cards-thumb`、`public/cards` 图片资源，或 `GRANDUMI_TEST_TEMP_ROOT` 未设置），与本次改动无关，失败清单与改动前完全一致。
- cursor 覆盖实测（1920×1080）：五个页面「缺 cursor:pointer」数量均为 **0**，可点击元素总数分别为 37 / 136 / 128 / 40 / 14。
- 动画实测：连续切换 卡牌图鉴 → 构建卡组 → 数据统计 → 主页，每次均播放，`getComputedStyle` 采样到 `opacity` 最低值 0.000；`prefers-reduced-motion` 分支为 `animation: none`。
- 未改动 `html` / `body` 的 `font-size`（牌桌固定 1280×720 画布依赖根字号恒为 16px）。
- 轮播组件 `VolumeCoverCarousel.tsx`、主题变量 `Campaign.module.css`、`src/net`、`src/store`、`src/data` 均零改动；`homeLocation.ts` 亦零改动。
