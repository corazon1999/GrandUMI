# 更新日志去掉时间轴，改为条目列表并修复日期与箭头重叠

- 日期：2026-12-05
- 分类：修复
- 影响范围：首页「最近更新 CHANGELOG」面板
- 状态：已完成

## 玩家可见说明

- 更新日志不再是「时间轴」样式。更新记录是按时间倒序排列的一堆条目，不是要一步步走的流程，之前那条贯穿竖线和圆点会让人误以为是操作步骤，现在去掉了。
- 修掉了日期上那条像删除线的横线。原因是日期和右侧箭头被排到了同一格子里互相压着，现在日期紧跟版本号显示在左侧，箭头单独靠在右侧。
- 每条记录变成三行清晰结构：`版本号 日期` → 标题 → 摘要，右侧一个进入箭头。

## 技术说明

上一轮把更新日志做成了竖向时间轴（贯穿轴线 + 节点圆点），带来三个问题：

### 1. 语义错误

更新日志是「按时间倒序堆叠的条目集合」，不是流程步骤。轴线与圆点（node + connector）是 stepper / timeline 的视觉语法，暗示「有先后顺序需要依次完成」，用在 changelog 上属于 false affordance（看起来像步骤，实际不是）。

**改法**：移除 `.updateDot` 元素（TSX 中删除）与 `.updateRow::before` 轴线（CSS 中删除），`.timeline` 从 `display: grid` 改为 `display: flex; flex-direction: column`。条目之间用 `border-bottom` 分隔。

### 2. 轴线穿模

轴线画在 `.updateRow::before` 上，`z-index` 未隔离，穿过圆点边界时产生视觉刺穿。

**改法**：直接去掉轴线，问题不再存在。

### 3. 日期上的「删除线」

最隐蔽的一个。原布局是 CSS Grid 三列：

```css
.updateRow { grid-template-columns: 24px minmax(0,1fr) auto; }
.updateMeta { grid-column: 2 / -1; grid-row: 1; }  /* 跨到最后一列 */
.updateLink { grid-column: 3;     grid-row: 1; }  /* 也在最后一列 */
```

`.updateMeta` 用 `2 / -1` **跨到了第 3 列**，而 `.updateLink` 恰好定位在第 3 列同一行——两者重叠，日期文字与箭头挤在一处，加上 `.updateItem` 的 1px `border-bottom`，视觉上就成了「日期被划了一条线」。

**改法**：

- `.updateRow` 改为 `display: flex; flex-direction: column`，不再有列冲突
- 日期从 `.updateMeta` 的右端移到版本号同组：`版本号 + 日期` 同一 flex 行，`justify-content: space-between` 移除
- `.updateLink` 改为 `position: absolute; right: .875rem; top: 50%; transform: translateY(-50%)`，脱离正常流，物理上不可能与日期重叠
- `.updateRow` 右侧 padding 增加到 `2.25rem`，给绝对定位的箭头留出空间

顺带清掉重构后变成死代码的 `.updateMetaMain`（TSX 里那层多余嵌套也一起压平）。

## 验证结果

- `npx tsc --noEmit` 通过（退出码 0）。
- 全量测试 `tests/*.test.mjs`：**180/185 通过**，5 项失败均为既有图片资源缺失，与改动前基线一致。
- 死引用核验：`updateDot` / `updateMetaMain` / `tl-node-track` / `tl-dot-size` / `tl-line` 全部 **0 处**。
- 布局实测：

| 视口 | 条目 | 圆点元素 | 轴线伪元素 | 日期↔箭头重叠 | 日期↔版本同行 | 日期装饰 |
|---|---|---|---|---|---|---|
| 2560×1440 | 3 | 已移除 | 无 | **否** | 是 | none |
| 1920×1080 | 3 | 已移除 | 无 | **否** | 是 | none |
| 390×844 | 3 | 已移除 | 无 | **否** | 是 | none |
| 360×780 | 3 | 已移除 | 无 | **否** | 是 | none |

- 位置实测（2K）：版本号 x=426、日期 x=547、箭头 x=2120——日期与箭头相距 1573px，不存在任何重叠。
- 四档视口均无横向滚动，`html` computed font-size 恒 `16px`。
- 页面加载确认真实数据正常拉取（15,221 场有效对局、Leader 排行、圆环图渲染正常）。
