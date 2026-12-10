# 统一全站桌面端 80vw 渲染宽度与紧凑标题栏

- 日期：2026-12-08
- 分类：优化
- 影响范围：全站非牌桌页面（首页、卡牌图鉴、数据统计、我的卡组等）容器宽度、大标题字号与标题栏高度
- 状态：已完成

## 玩家可见说明

- 桌面端页面主体渲染区域统一调整为屏幕宽度的 80%，并在宽屏下恢复标准基准字号，仅对大标题字体做自适应微调，小字号保持清晰不变。
- 收紧卡牌图鉴、数据统计与我的卡组等页面顶部大标题栏与筛选栏高度，让下方内容展示区更宽敞。
- 首页「环境速览」保持原版列表样式不变。

## 技术说明

- 更新 `opcgpro-web/src/app/stitch-theme.css`：取消 1920px+ 对根字号的强行放大，保持 16px 基准与小字号令牌不变；仅对 `--text-display-lg`、`--text-headline-lg`、`--text-headline-md` 使用 `clamp(...)` 按视口动态微调；1024px 以上将 `--app-stage-showcase` 与 `--app-stage-workspace` 统一设为 `80vw`。
- 更新 `opcgpro-web/src/components/home/Campaign.module.css`、`CardCatalogPanel.tsx`、`MetaStatsWorkspace.tsx` 与 `DeckChoosePanel.tsx`，统一使用 `80vw` 舞台容器并收紧顶部标题栏及筛选区高度。

## 验证结果

- `npx tsc --noEmit` 与 `npm run build` 通过。
- 本地 9222 端口页面（`/home`、`/home?view=catalog`、`/home?view=stats`）实机截图检查，确认 80% 宽度居中、大标题与标题栏紧凑、正文有效区域明显提升。
