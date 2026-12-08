# 下拉菜单和复选框改为统一弹层

- 日期：2026-12-07
- 分类：优化
- 影响范围：图鉴、卡组、数据统计、赛事、云回放、管理站和举报窗口中的下拉选择
- 状态：已完成

## 玩家可见说明

- 筛选、排序、赛事设置和举报类型等下拉菜单改为站内统一样式，打开后不再被卡片或弹窗边缘挡住。
- 空选项（例如“请选择”“全部”）仍可正常选中，表单提交的值与原来一致。

## 技术说明

- 新增 `src/lib/utils.ts` 的 `cn`，以及 `src/components/ui/select.tsx`、`src/components/ui/checkbox.tsx`。
- `SelectField` 解析 `option` / `optgroup`，把空字符串映射为 `__RADIX_EMPTY__`，并用隐藏域按真实值参与 `FormData`。
- `CheckboxField` 改为 Radix Checkbox，保留 `checked`、`defaultChecked`、`onChange`、`disabled`、`id` 和 `label`。
- 列出的页面组件中的原生 `select` 已改为 `SelectField`。统计页 CSS 继续覆盖下拉触发按钮，避免被通用按钮样式改成 3px 圆角。

## 验证结果

- `npx tsc --noEmit` 通过。
- `GRANDUMI_TEST_TEMP_ROOT=E:\GrandUMI-Temp\tests` 下，`tests/deck-editor-*.test.mjs`、`tests/admin-*.test.mjs`、`tests/tournament-*.test.mjs`、`tests/cloud-replay.test.mjs`、`tests/operations-center.test.mjs`、`tests/player-report-ui.test.mjs`、`tests/deck-plaza.test.mjs` 全部通过（92 项）。
- 当前分支是 `ui-redesign`，工作区还有大量无关改动，因此没有提交、推送或部署。
