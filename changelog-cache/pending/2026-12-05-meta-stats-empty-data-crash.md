# 统计页在无数据时整页白屏修复

- 日期：2026-12-05
- 分类：修复
- 影响范围：数据统计页（Leader 分析、对阵图、常用单卡、趋势图）
- 状态：已完成

## 玩家可见说明

- 修复了统计页在所选范围内没有对局记录时整页失去响应的问题。
- 现在没有数据时会正常显示"当前范围暂无记录""该范围尚无完整牌表记录"等提示，页面其它位置仍可点击。

## 技术说明

统计接口在没有记录时会下发 `data: null`，或返回缺少 `cards` / `samples` / `builds` / `trend` 字段的对象，前端直接按数组和对象取值会抛运行时异常。React 在渲染期抛错后会卸载整棵组件树，导致页面变成 SSR 静态 HTML、所有点击都不再响应。

四处补上空值保护：

- `MetaLeaderGallery.tsx`：`MatchupGallery` 只在 `pairs` 为真实数组时过滤；`DeckGallery` 用 `cards ?? []` 和 `samples ?? 0` 兜底。
- `MetaLeaderAnalysis.tsx`：`DeckReport` 用 `builds?.length` 判断，遍历时用 `builds ?? []`。
- `MetaStatsParts.tsx`：`Trend` 用 `rows ?? []` 兜底。

## 验证结果

- `npx tsc --noEmit` 通过。
- 真实 Chromium（Playwright headless）访问 `/home?view=stats` 并切换各标签，控制台无异常，页面可交互。
- 修复前 dev 日志稳定复现三条 `Cannot read properties of undefined` 报错，修复后不再出现。
