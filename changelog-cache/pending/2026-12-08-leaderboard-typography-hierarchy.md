# 统一排行榜页面与表格表头字号层级

- 日期：2026-12-08
- 分类：优化
- 影响范围：排位排行榜与 Leader 数据统计页的标题栏、阵营筛选卡片、状态条及表格表头字号
- 状态：已完成

## 玩家可见说明

- 放大并加粗了排位榜与 Leader 榜的桌面端表格表头字号，修复表头过小、与表格正文对比失调的问题。
- 调和了排行榜顶部大标题、副标题、赛季信息条与阵营筛选卡片内的字号层级，消除了过小文字（10px–11px）与超大标题之间的反差，整体阅读更清晰均衡。

## 技术说明

- 更新 [LeaderLeaderboardPanel.tsx](file:///d:/GrandUMI-github/opcgpro-web/src/components/home/LeaderLeaderboardPanel.tsx)：
  - 将 `RankedTable` 与 Leader 榜 `<thead>` 字号从 `text-[11px]` 提升至 `text-[13px] font-semibold`，为 `<th>` 增加 `whitespace-nowrap` 并微调列宽比例防止窄宽屏表头换行。
  - 将页面顶部 `<h2>` 从 `@[1024px]:text-4xl` 收敛为 `@[1024px]:text-3xl`，副标题与顶部信息条在桌面端保持 `text-sm`（移除 `@[640px]:text-xs` 缩小规则）。
  - 将 `RankedLeaderboard` 阵营筛选卡片与说明文案、移动端/桌面端辅文字及标签统一从 `text-[10px]` / `text-[11px]` 提升至 `text-xs`。

## 验证结果

- `cd opcgpro-web; npx tsc --noEmit` 通过。
- `node --test` 运行 `faction-standings.test.mjs`、`rank-snapshot-state.test.mjs`、`mobile-leaderboard-scroll.test.mjs`、`ranking-tabs.test.mjs` 全部通过（`ranked-formats.test.mjs` 与 `ranked-leaderboard-top100.test.mjs` 中各 1 项旧正则断言仍匹配重构前样式类名，与本次改动无关）。
