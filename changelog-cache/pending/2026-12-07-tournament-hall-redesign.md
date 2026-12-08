# 赛事大厅与赛事详情按设计原型重做

- 日期：2026-12-07
- 分类：优化
- 影响范围：赛事大厅列表、赛事详情五个页内栏目、申请举办赛事表单
- 状态：已完成

## 玩家可见说明

- 赛事大厅顶部新增四格概览，直接显示收录赛事总数、报名中、进行中和待审核的数量，不用逐个翻卡确认。
- 分类切换改为底色容器里的主色胶囊，右边搜索框实时显示命中场次；说明文案并入同一张筛选卡，页面高度更紧凑。
- 赛事卡片重新排版：名称与状态徽章同行，第二行是举办者、卡池和「我的赛事」标记，下面用两列对齐开赛时间与报名人数，再补一条报名进度条和剩余名额。卡片左边保留状态色带，颜色与文字同时表达阶段。
- 赛事详情顶部改为「返回 / 标题 + 状态徽章 / 赛制摘要」三行结构，下面一排信息格（日期、赛制、人数、地点）与页内标签，手机上也保持完整可读。
- 「介绍」栏改为左右双栏：左侧依次是赛事介绍、规则要点、对局规则，右侧是奖励结构、主办与人员；每块都带小标题和英文栏标，长文段落行距放宽。
- 「报名·签到」栏改为左侧报名与参赛名单、右侧我的状态与赛事信誉；参赛名单把签到状态、领航和退赛原因分开呈现，信誉分改为带进度的数值条。
- 「赛程」栏每轮用可折叠卡片，桌号与状态同行，甲乙双方左右对齐显示落座对勾，计时或结果单独一行。
- 「积分」栏换成带表头底色和斑马悬停的表格，窄屏横向滚动，不会再挤压换行。
- 「管理」栏改为左右双栏：左侧是轮次控制、单桌计时与人工判定、名单管理、逐桌结算、申诉裁定，右侧是赛事公告、取消赛事和操作记录；申请举办赛事表单改为「基本信息 / 时间安排 / 人员与说明」三段式。
- 赛事公告改为带图标和主色底的信息条，超时提醒改用警示色，我的当前对阵补上轮次状态胶囊和等宽计时。
- 夜间模式下赛事卡片、状态徽章和概览格改用深色底配提亮状态色，不再出现白底刺眼的对比。

## 技术说明

- `TournamentPanel` 大厅段重写：`PageHeader` 增加说明 meta；新增概览统计（`openRooms`/`liveRooms`/`reviewRooms`）；分类切换由按钮组改为 `role=tablist` + `aria-selected` 的胶囊；搜索框改为受控 `type=search` 并在右侧显示命中数。
- `TournamentSummaryCard` 重写为 `<article>` + `<header>` + `<dl>` 结构，新增 `role=progressbar` 的报名进度（含 `aria-valuetext`），移除重复的状态文字标签；`group-hover` 箭头位移只作用于按钮内部。
- 详情 hero 段：状态改用 `StatusBadge`（自带色点与底色），赛制摘要并入副标题行，页内导航由 `aria-pressed` 改为 `role=tab`/`aria-selected`，与全站 tab 语义一致。
- `CARD`/`CARD_HEADER` 常量改为可复用的双栏卡片骨架（标题 + 副标题 + 英文栏标），所有详情子面板统一引用。
- 报名、赛程、积分、管理四个栏目分别改为 12 栏网格或独立卡片；积分表补充 `<caption class="sr-only">`、`scope="col"` 和空数据行。
- `ApplicationForm`、`RoundControls`、`RescheduleForm`、`TableTimeEditor`、`ResultEditor`、`ReviewForm`、`AnnouncementForm`、`CancelForm`、`AppealForm`、`AppealResolution` 统一改用 `text-label-*`/`text-body-*` 令牌与 `INPUT`/`BUTTON` 常量，按钮增加 `type` 与 `min-h-11` 命中区。
- `globals.css` 的 `.tournament-status-card` / `.tournament-status-badge` / `.tournament-status-guide` 改为浅色纸面语义：白底、状态色描边与 25% 色带，去掉深色发光；新增 `html[data-appearance="night"]` 分支与 `prefers-reduced-motion` 降级。
- 详情读取中的占位改为骨架块，替代纯文字「正在读取赛事…」。

## 验证结果

- `npx tsc --noEmit` 通过。
- `npx next build` 通过。
- `node --test tests/tournament-status.test.mjs tests/tournament-client.test.mjs tests/tournament-clock.test.mjs` 共 15 项全部通过（含状态色语义、卡片色带与徽章断言）。
- 用 Playwright 在 1600×1200、1600×1600、1440×1100、390×844、360×780 实机截图核对大厅、详情介绍/报名/赛程/积分/管理、申请表单弹窗与夜间模式；390 与 360 两档 `document.scrollWidth` 等于视口宽度，无横向溢出；页面无 console/pageerror。
- 验证用的临时预览路由 `src/app/tmp-tournament-preview` 与 `E:\GrandUMI-Temp` 下的截图脚本已删除。
