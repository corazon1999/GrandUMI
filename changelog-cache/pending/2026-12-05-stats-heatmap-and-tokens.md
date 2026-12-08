# 数据统计视觉升级：对阵热力图、Leader 排行卡面与胜率条、全站设计令牌

- 日期：2026-12-05
- 分类：优化
- 影响范围：数据统计页（对阵一图流、环境排行）、全站设计令牌
- 状态：已完成

## 玩家可见说明

- **对阵一图流变成真正的热力图**：以前每格只有「绿 / 红 / 灰」四种固定底色，现在按胜率高低连续渐变——胜率越极端颜色越深，越接近 50% 越淡。一眼就能看出谁克制谁，不用逐格读数字。
  - 表格上方新增色阶图例：劣势（红）→ 均势（灰）→ 优势（绿）。
  - 样本不足 20 场的对局保持灰色并降低不透明度，提示「这个数字不可信」。
  - 镜像对局（同 Leader 内战）用中性淡紫色区分。
- **Leader 排行榜加了卡面缩略图**：每行领袖左侧显示卡图，不再只有文字，扫一眼就能认出是谁。
- **胜率列加了数据条**：数字下方有一条与胜率等长的淡紫色底纹，谁高谁低不需要逐个数字比较。
- 空状态文案改成引导式：「试着放宽最低出场数，或清空搜索关键词后再看一次。」

## 技术说明

### 一、建立设计令牌（`globals.css`）

此前全站圆角散落 6 种规格（4 / 6 / 7 / 8 / 10 / 12px），另有 50% 与 999px，视觉上无法形成统一语言。本轮在 `:root` 建立四组令牌：

```css
--radius-control: 8px;    /* 按钮、输入框、下拉、标签 */
--radius-surface: 12px;   /* 卡片、面板、表格容器、弹窗 */
--radius-pill: 999px;     /* 胶囊、圆形徽标 */

--control-sm/md/lg: calc(28/36/44px * var(--app-font-scale, 1))

--space-1..6: calc(4/8/12/16/24/32px * var(--app-font-scale, 1))

--heat-positive: #12a05c;
--heat-negative: #d2455c;
```

**踩到的一个坑**：最初把热力色写成 `color-mix(in oklch, var(--brand) 62%, #12a05c)`，实测在 `getComputedStyle(document.documentElement)` 上取到**空值**。原因是 `--brand` 定义在 `.theme` 容器（`Campaign.module.css`）而不是 `:root`，在根元素上解析失败导致整个 `color-mix` 失效，token 变空。改为独立色值后正常。

同理，行内自定义属性里也**不能嵌套 `var()`**：`--heat: color-mix(..., var(--heat-positive) ...)` 在行内设置后 computed value 会变空，`background: var(--heat)` 拿不到值。所以热力色相在 JS 里直接选 token 名拼进字符串，CSS 侧只消费 `--heat` 本身。

### 二、对阵热力图（`MetaMatchups.tsx` + `MetaStats.module.css`）

**数据逻辑零改动**：`shade` 的四档判定（up/down/even/low/mirror）、`onPair` 回调、`aria-label`、`pct()`、导出逻辑全部原样。

**视觉层新增**：

```ts
const heatable = !low && !p?.mirror && p?.rate != null;
const intensity = heatable ? Math.min(1, Math.abs(p.rate - 0.5) / 0.25) : 0;
// 混入比例 = intensity * 62%，即偏离 50% 越远颜色越浓
```

胜率偏离 50% 达到 ±25 个百分点时取满强度。CSS 侧 `background: var(--heat)` 消费，低样本与镜像另有中性底色。

图例用三个色块（负 / 中 / 正）表达色阶含义，`aria-hidden` 因为纯装饰。

### 三、Leader 排行增强（`MetaStatsWorkspace.tsx`）

- `CardLabel image={false}` → `image`：领袖列显示卡面缩略图（26×36px，随 `--app-font-scale` 缩放，`object-fit: cover` + 3px 圆角）
- 胜率 `<b>` 加 `data-winrate` 与行内 `--bar` 变量（值 = 胜率百分比），CSS 用 `::before` 画一条等长淡紫底纹（`color-mix(in srgb, var(--brand) 14%, transparent)`），`z-index: -1` 保证不遮挡文字

**功能逻辑零改动**：`go()` 跳转、`sorted` 计算、筛选与排序 state、`pct()` 格式化、`showChampions` 条件渲染全部原样。

### 四、其他

对阵矩阵空状态与筛选栏文案微调为引导式表达（纯文案）。

## 验证结果

- `npx tsc --noEmit` 通过（退出码 0）。
- 全量测试 `tests/*.test.mjs`：**180/185 通过**，5 项失败均为既有图片资源缺失（`public/cards-thumb` 等目录不存在），与改动前基线完全一致，无新增回归。
- **热力图实测**（注入 mock 数据，不改产品代码）：

| 视口 | 单元格 | 不同底色数 | 分档 | 图例 | caption 单行 |
|---|---|---|---|---|---|
| 2560×1440 | 100 | **19 种** | up 45 / down 45 / mirror 10 | 3 色块 | 是 |
| 1920×1080 | 100 | **19 种** | 同上 | 3 色块 | 是 |

  19 种不同底色证明是连续色阶而非离散四档。

- **Leader 排行实测**：

| 视口 | 行数 | 卡面缩略图 | 胜率数据条 |
|---|---|---|---|
| 2560×1440 | 10 | 31×42px | 10 条，`--bar=56%` → 实宽 42.3px |
| 1920×1080 | 10 | 28×39px | 10 条，`--bar=56%` → 实宽 38.7px |

- **令牌解析实测**：`--radius-control` = 8px、`--space-3` = `calc(12px * 1.08)`、`--heat-positive` = `#12a05c`，`color-mix(in oklch, var(--heat-positive) 50%, transparent)` 正确输出 `oklch(0.621432 0.150333 154.712 / 0.5)`。
- **功能零改动核验**：`MetaMatchups.tsx` 与 `MetaStatsWorkspace.tsx` 的完整 diff 已逐行审查——仅新增展示属性与样式，所有 state、回调、数据计算、props 签名、导出逻辑、无障碍标签全部原样。

## 说明

本轮目标是让数据统计页具备「卡牌游戏」而非「通用后台」的视觉身份：把数据和卡面美术绑在一起，用颜色与长度表达强弱，而不是让人逐格读数字。设计参考 `frontend-design` 技能的单一视觉重心与克制表达原则。

后续可继续的方向：环境演变时序图、每日对局趋势折线（当前是空盒子）。
