# 数据统计环境概览报表图表升级

- 日期：2026-12-08
- 分类：新增
- 影响范围：数据统计 · 环境概览（领袖使用率、领袖胜率、每日有效对局趋势图）
- 状态：已完成

## 玩家可见说明

- 「数据统计 · 环境概览」中的「领袖使用率」与「领袖胜率」升级为全宽左图右表卡片：左侧展示内嵌领航卡图的占比/胜率饼状图（「其他」采用海贼王熊猫人配图），右侧展示紧凑排行列表并支持双向悬停联动与点击直达 Leader 分析。
- 「每日有效对局」升级为带渐变面积填充、网格刻度、日均/峰值汇总与悬停日期数值提示的交互式趋势图。

## 技术说明

- 更新 `opcgpro-web/src/components/home/MetaRankCards.tsx` 与 `MetaStatsWorkspace.tsx`，复用 `LeaderUsagePieChart` 渲染 Top 10 使用率（含「其他」）与 Top 10 胜率饼图，移除旧进度条并保持左右等高布局。
- 更新 `opcgpro-web/src/components/home/MetaStatsParts.tsx` 的 `Trend` 组件，增加渐变面积路径、Y 轴刻度、X 轴日期标记及鼠标悬停指示线。

## 验证结果

- `npx tsc --noEmit` 与 `npm run build` 通过。
