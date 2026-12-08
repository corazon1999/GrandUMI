# 优化卡牌图鉴滚动、搜索与列数自适应

- 日期：2026-12-07
- 分类：优化
- 影响范围：卡牌图鉴页（卡片网格滚动、搜索输入、每行卡牌数量切换、首屏加载）
- 状态：已完成

## 玩家可见说明

- 卡牌图鉴向下滚动更顺滑，快速甩动时不再短暂出现空白格。
- 在搜索框连打字时输入不再发涩，结果会稍后跟上，输入框保持即时响应。
- 每行卡牌数量随窗口宽度自动适配：窗口变窄时不再硬塞 8 列把卡面压成细条，桌面上点选 5/7/8 列的按钮仍按所选列数显示。
- 首屏优先加载最靠前的几张卡图，其余卡图随后补齐，打开图鉴时画面出得更快。
- 卡片网格左右留出少量内边距、底部增加间距，最后一行不再贴着容器边缘。

## 技术说明

- `opcgpro-web/src/hooks/useVirtualList.ts`：`scroll` 事件改为 `requestAnimationFrame` 合帧，一帧最多提交一次 `scrollTop`；卸载时取消待执行帧，避免卸载后仍触发 `setState`。
- `opcgpro-web/src/components/home/CardCatalogPanel.tsx`：
  - 抽出 `fontScale` state：`--app-font-scale` 只在 `resize` 时读取一次，`getGridMetrics` 不再在每次 render 里调用 `getComputedStyle`（原先滚动时每帧一次根元素样式解析）。
  - `getGridMetrics` 增加 `MIN_TILE = 96` 下限：手动列数只在 `width >= desktopColumns * MIN_TILE` 时生效，否则退回按 `TARGET_TILE` 反推的自适应列数。
  - `prioritize` 从整行 `row === 0` 收窄到 `row === 0 && col < 3`，避免首屏多张图同时抢占高优先级。
  - `overscan` 由 1 提升到 2，快速滚动时预留两行缓冲。
  - 搜索过滤改用 `useDeferredValue(query)`，全量 3000+ 张卡的过滤排序走可中断的低优先级渲染；`resetSignal` 同步改用 `deferredQuery`，保证筛选生效与回到顶部保持一致。
  - `CatalogCard` 包 `memo`，点击回调改为在卡片内部 `useCallback` 绑定，父级传入稳定的 `onSelect`（即 `setSelectedCard`），滚动只改位置时跳过整批卡片的 render。

## 验证结果

- `npx tsc --noEmit`：0 错误。
- `npx next build`（含 `prebuild` 卡表打包）：构建通过，34 条路由全部生成成功。
- 浏览器实机性能面板未运行：本会话无可用浏览器 provider，滚动流畅度为代码路径推演结论，未采集帧率数据。
