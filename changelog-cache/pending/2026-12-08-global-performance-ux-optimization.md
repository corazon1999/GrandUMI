# 全站性能优化与交互体验提升

- 日期：2026-12-08
- 分类：优化
- 影响范围：全站网络根组件（`NetProvider`、`useNet`）、构筑卡组页（`SearchResultPanel`、`SearchPanel`、`SimulatePanel`）、卡组广场（`DeckPlazaPanel`）、对局页（`CardItem`、`GameLog`、`ReconnectOverlay`、`globals.css`）、大厅与图鉴（`MainPanel`、`CardCatalogPanel`）
- 状态：已完成

## 玩家可见说明

- 减少全站后台轮询与无效界面重渲染，提升大厅、图鉴、构筑和对局整体响应速度。
- 优化构筑页搜索打字流畅度，连续输入时不再出现卡顿；图鉴切页后再返回会自动保留上次筛选条件与列数。
- 优化卡组广场筛选响应与一图流详情重复查看速度（已看过的卡组预览秒开）。
- 优化长对局体验：向上翻看历史对局日志时不再被新日志强制拉回底部；关闭视觉特效时同步关闭毛玻璃特效，低配设备与移动端更流畅。

## 技术说明

- `opcgpro-web/src/hooks/useNet.ts` 与 `NetProvider.tsx`：新增零订阅的 `useNetBootstrap()`，根组件不再订阅整个 `netStore`；`CardContentSubscription` 由 `useLayoutEffect` 改为 `useEffect`，大厅 `/backend/version` 轮询间隔调整为 60 秒（保留前台恢复即时检查）。
- `SearchResultPanel.tsx`：对 `searchQuery` 和 `filters` 应用 `useDeferredValue`；`SearchPanel.tsx`、`SimulatePanel.tsx`、`ReconnectOverlay.tsx` 移除无 selector 的 store 订阅。
- `DeckPlazaPanel.tsx`：仅对搜索词防抖（切换筛选/排序/翻页立即请求），并为 `DeckDetail` 一图流预览增加 12 份 LRU 内存缓存。
- `CardItem.tsx` 与 `GameLog.tsx`：`CardItem` 与单条日志 `LogLineItem` 使用 `React.memo` 避免重复正则解析与整批重渲染；`GameLog` 监听滚动位置仅在底部附近自动贴底。
- `globals.css`：`html:not([data-visual-effects="on"])` 同步禁用 `backdrop-filter`。
- `MainPanel.tsx` 将 `DeckChoosePanel`、`PlayerListPanel`、`FriendsPanel`、`FriendlyRoomPanel`、`LayoutPreviewFrame` 改为 `next/dynamic` 按需加载；`CardCatalogPanel.tsx` 增加会话级筛选状态记忆。
- 新增回归测试 `opcgpro-web/tests/global-performance-ux.test.mjs`。

## 验证结果

- `npx tsc --noEmit` 通过。
- 9 个相关测试文件共 41 项测试全部通过。
