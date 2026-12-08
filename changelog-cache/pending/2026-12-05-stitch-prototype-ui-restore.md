# 按 Stitch 原型一比一还原全站界面

- 日期：2026-12-05
- 分类：优化
- 影响范围：顶部导航、首页、卡牌图鉴、构建卡组、数据统计、对战大厅、赛事大厅、登录/注册弹窗
- 状态：已完成

## 玩家可见说明

- 全站界面按新版设计稿重排，统一为浅紫白纸面配色：页面底色更亮、卡片改为白底细描边 + 顶部强调线 + 圆角的统一容器，层次与呼吸感明显提升。
- 顶部导航重做为横向渐变条，当前页改为浅色圆角高亮块；首页大标题、搜索框与色系筛选（现在直接显示颜色名）重新排布，搜索框改为白底内嵌深紫按钮。
- 首页"最近收录"改为独立白卡容器：标题与批次切换同行，卡面新增左上角稀有度角标、名称下方显示完整卡号与卡片色点（双色卡显示并排双点）；"环境速览""最近更新"改为等宽白卡双栏，更新日志改为时间线样式。
- 卡牌图鉴：筛选栏改为单行紧凑布局，右侧领袖详情面板改为深紫卡片（含卡图缩略、领袖信息、效果说明区与两个操作按钮）。
- 构建卡组：卡池与卡组栏改为左右分栏，右栏顶部深紫区显示卡组进度与保存入口，费用曲线与卡牌条目行重新排版。
- 数据统计：顶部改为深紫信息卡，样本量与五组筛选整合进同一张卡，排行与表格重新排版。
- 对战大厅与赛事大厅：匹配面板、状态筛选、赛事卡片网格按新版重排，状态用统一彩色标签区分。
- 登录/注册弹窗：改为白底圆角弹窗，顶部品牌行与分隔线、双 Tab 下划线切换、统一输入框与浅紫提示块。

## 技术说明

- 新增独立 CSS Module 承接新样式，避免直接改写被 28 个组件共用的 `Campaign.module.css`：`SiteNavigation.module.css`、`HomeLanding.module.css`、`CardCatalogPanel.module.css`、`TournamentPanel.module.css`、`AuthPixel.module.css`、`MetaStats.module.css`（重写）、`Builder.module.css`、`Lobby.module.css`、`FriendRoster.module.css`。
- 更新组件：`SiteNavigation.tsx`、`HomeLanding.tsx`、`HomeMarketPreview.tsx`、`CardCatalogPanel.tsx`、`DeckEditorWorkspace.tsx`、`DeckInfoPanel.tsx`、`SearchPanel.tsx`、`SearchResultPanel.tsx`、`LeaderLeaderboardPanel.tsx`、`MetaStatsWorkspace.tsx`、`MetaStatsParts.tsx`、`LobbyPanel.tsx`、`FriendRoster.tsx`、`TournamentPanel.tsx`、`LoginPanel.tsx`、`InternationalAuthPanel.tsx`、`GuestHome.tsx`、`Modal.tsx`。
- `Modal.tsx` 新增三个可选属性 `header` / `chromeless` / `dialogClassName`，均有默认值，其余 15 个调用方行为不变。
- 深紫与浅紫一律通过 `var(--brand)` / `var(--cover)` / `var(--cover-deep)` 与 `color-mix` 派生，未硬编码设计稿色值，保持既有主题（含每日强调色与夜间外观）联动。
- 构建卡组页将领袖切换与「标准/超限」分段上移至页头；`SearchPanel` 筛选区默认展开状态保持 `true` 原值。
- 卡牌图鉴每行卡牌数量选项保持 4/5/6/7/8 五档，默认值改为 4 列以匹配新设计稿。

## 验证结果

- `npx tsc --noEmit` 类型检查通过（退出码 0）。
- 全量测试 `tests/*.test.mjs`：177/184 通过；7 项失败均为既有环境问题（缺失 `public/cards-thumb`、`public/cards` 图片资源，或 `GRANDUMI_TEST_TEMP_ROOT` 未设置），与本次改动无关。
- 首页整页像素差异由 70.22% 降至 50.04%（均值差 60.39 → 26.94）；赛事大厅由 43.13% 降至 12.52%（均值差 30.57 → 15.83）。残余差异集中于卡面占位图与轮播插画，属预期。
- 逐元素几何实测：赛事大厅白容器、Tab、搜索框、卡片网格、卡片按钮与设计稿逐值一致；登录弹窗 448×455、品牌行 69px、Tab 行 49px、输入框 44px、提示块 62px、主按钮 42px 与设计稿一致。
- 手机竖屏 `390×844` 与 `360×780` 双档检查：各页无横向溢出，登录弹窗完整可见，主要按钮触控区不小于 44×44。
- 轮播组件 `VolumeCoverCarousel.tsx` 及其样式、主题变量定义、`src/net`、`src/store`、`src/data` 均零改动。
