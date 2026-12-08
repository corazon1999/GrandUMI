# 修复选中态标签文字看不清

- 日期：2026-12-07
- 分类：修复
- 影响范围：排行榜页的模式切换与视图切换、观战入口按钮（桌面端与手机竖屏）
- 状态：已完成

## 玩家可见说明

- 排行榜页「标准 / 超限」切换器选中后的那一个，底部仍是实色块，但文字改成了白色，不再出现深紫底上叠近黑字、几乎读不出来的情况。
- 「超限」选中态的品红底色加深到与「标准」深紫同一档视觉重量，两者并排时不再一个过亮一个过暗，切换时也不刺眼。
- 排行榜页的「日 / 周 / 总」周期切换、「排行榜 / 对阵一图流」视图切换，以及观战按钮，选中态与实色按钮的文字一并改为白色。

## 技术说明

- `opcgpro-web/src/components/home/LeaderLeaderboardPanel.tsx`：排位模式切换器两处（`rankedMode === "standard"` / `=== "wild"`）、周期切换一处、视图切换一处，选中分支的 `text-on-surface` 改为 `text-on-primary`。这些分支配的是实色填充（`bg-primary` / `bg-fuchsia-600`），`text-on-surface` 是纸面正文色 `#18181b`，属于令牌用错。
- 同上文件：`bg-fuchsia-600`（`#c800de`）改 `bg-fuchsia-800`（`#86198f`）。原底色配白字实测对比度只有 4.66:1，且与「标准」的深紫 9.39:1 差距过大；改后 8.36:1，两档视觉重量对齐。
- `opcgpro-web/src/components/home/SpectateJoinButton.tsx`：普通态与「进入观战」按钮的 `bg-purple-600` 配 `text-on-surface`，同样改为 `text-on-primary`。禁用态仍走 `disabled:bg-surface-subtle disabled:text-on-surface-muted`，未受影响。
- 未改动主题令牌。`--color-primary` 仍绑定玩家自定义的 `--day-accent`；默认主题下 `bg-primary` 配白字为 9.39:1，问题出在文字令牌选错，不在配色值本身。改令牌会连带夜间 `text-primary` 变暗，风险大于收益。

## 验证结果

- `npx tsc --noEmit`：无类型错误。
- `node --test tests/ranked-formats.test.mjs tests/ranking-tabs.test.mjs tests/spectator-controls.test.mjs tests/friends-spectate.test.mjs tests/mobile-leaderboard-scroll.test.mjs tests/faction-standings.test.mjs tests/rank-snapshot-state.test.mjs`：25/25 通过。
- 浏览器实测（Playwright + Chromium，读取计算样式后用 canvas 解析为 RGB，按 WCAG 相对亮度公式计算对比度）：
  - 修复前 `bg-primary` + `text-on-surface`：9.39 → **1.89:1**（不可读）。
  - 修复后 `bg-primary` + `text-on-primary`：**9.39:1**。
  - 修复前 `bg-fuchsia-600` + `text-on-surface`：**3.81:1**。
  - 修复后 `bg-fuchsia-800` + `text-on-primary`：**8.36:1**。
  - 整块卡片按截图同尺寸渲染复核，两档选中态均为白字实色底，并排视觉重量一致。
- 全站同类扫查：按 `className` 属性值做多行匹配，找「深色实色底 + `text-on-surface` 且无 `text-on-primary`」的组合，改后仅剩 4 处属于误报（`bg-primary-tint` 浅底、`hover:bg-primary` 悬停态、以及一个 `bg-surface` 的对照分支），无遗漏。
