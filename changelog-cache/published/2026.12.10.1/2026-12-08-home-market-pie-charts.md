# 首页环境速览加入领航卡图饼状图

- 日期：2026-12-08
- 分类：新增
- 影响范围：首页环境速览（领航使用率与领航胜率卡片）
- 状态：已完成

## 玩家可见说明

- 首页「环境速览」的「领航使用率」与「领航胜率」卡片升级为左图右表布局：左侧新增内嵌领航卡图的饼状图，并带外围颜色圆点与百分比引线标注；「其他」扇区与对应列表项采用海贼王熊猫人插画。
- 饼状图与右侧列表等高对齐，右侧去除冗余进度条并保留清晰的排名、领航头像、名称与占比/胜率及场次数据；鼠标悬停支持双向联动高亮与高清卡图预览，点击跳转对应领航统计详情。

## 技术说明

- 新增 `opcgpro-web/src/components/home/LeaderUsagePieChart.tsx` 与 `opcgpro-web/public/home-preview/pandaman-other.jpg`，使用纯 SVG `<clipPath>` 将领航卡图及熊猫人插画裁剪并聚焦对齐到各扇区（`viewBox 620x500`、`R=186`），外围引线按左右象限做垂直防碰撞避让。
- 更新 `opcgpro-web/src/components/home/HomeMarketPreview.tsx`，将「领航使用率」和「领航胜率」两张卡片调整为全宽卡片内左右各 6 栏等高布局，移除右侧列表进度条并通过 `h-full` + `flex-1` 撑满卡片高度。
- 更新 `opcgpro-web/src/app/stitch-theme.css`，将 1920px 与 2240px（2K）基准字号分别调整为 `16.5px` 与 `18px`，提升 2K 屏幕阅读清晰度。

## 验证结果

- `npx tsc --noEmit` 与 `npm run build` 通过。
