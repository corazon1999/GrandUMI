# GrandUMI 网页 UI 设计规范（供 Stitch 参考）

> 本文件所有数值均取自当前代码库的**实际实现**（`src/components/home/Campaign.module.css`、`src/app/globals.css`），不是提案。
> Stitch 设计时请直接采用；如需偏离，请在设计稿上标注。

---

## 一、设计基调

**一句话**：纸质的克制 + 卡牌的分量。

GrandUMI 是一个 ONE PIECE 卡牌对战平台的玩家端网站。它的视觉身份来自**卡面美术本身**，界面只是承载卡牌的纸面。因此：

- **界面要退后，卡图要前置。** 界面用低饱和的中性色与细描边，不与卡图的浓烈色彩抢注意力。
- **纸张感而非玻璃感。** 白底（`--paper`）+ 极浅的灰紫衬底（`--wash`）+ 1px 细描边（`--rule`），不用毛玻璃、不用大投影、不用渐变填充。
- **强调只给一处。** 每屏只有一个视觉重心，用品牌紫（`--brand`）点到为止。其余靠字号、字重、留白建立层级，不靠颜色。
- **数据要能扫读。** 统计与列表页优先等宽数字（`tabular-nums`）、对齐、色阶，而不是装饰。

**不要做的事**：

- ❌ 不用深色背景做内容页（深色只用于导航栏与对局画面）
- ❌ 不用纯黑 `#000`、纯灰 `#ccc` 这类无色彩倾向的中性色
- ❌ 不用大面积渐变、发光、玻璃拟态
- ❌ 不用 emoji 当图标
- ❌ 不在同一层级混用实心图标与线性图标

---

## 二、色彩

### 亮色主题（默认）

| Token | 值 | 用途 |
|---|---|---|
| `--paper` | `#ffffff` | 卡片、面板、输入框底、白色表面 |
| `--wash` | `#f3f2f6` | 页面衬底、次级表面、分段控件凹槽 |
| `--ink` | `#201d29` | 主文字（近黑，带紫色倾向，非纯黑） |
| `--muted-ink` | `#55515e` | 次要文字、说明、占位符 |
| `--rule` | `#d8d5dd` | 描边、分割线（**统一 1px**） |
| `--brand` | `#563879` | 品牌紫。强调、选中态、链接 |
| `--brand-fill` | 同 `--brand` | 实心按钮底色 |
| `--brand-tint` | `color-mix(in srgb, var(--brand) 10%, var(--paper))` | 品牌色浅背景（hover、标记底） |
| `--cover` | `color-mix(in srgb, var(--brand-fill) 75%, #17131b)` | 深紫封面（深色横幅、强调块） |
| `--focus` | `#1763be` | 键盘焦点环 |
| `--night` | `#201b30` | 导航栏底色 |

### 暗色主题（`html[data-appearance="night"]`）

| Token | 值 |
|---|---|
| `--paper` | `#24212a` |
| `--wash` | `#19171e` |
| `--ink` | `#f4f0f6` |
| `--muted-ink` | `#c4bdcd` |
| `--rule` | `#514b5b` |
| `--brand` | `#d1b8ed`（亮紫，暗底上仍满足对比度） |
| `--brand-fill` | `#654984` |
| `--focus` | `#a9ceff` |

> 暗色不是把亮色反相。品牌色需要**提亮**（`#563879` → `#d1b8ed`），实心按钮底色需要**压暗**（`#563879` → `#654984`）。

### 卡牌六色（仅用于卡牌属性标识，不用于界面装饰）

| 色 | 值 |
|---|---|
| 红 | `#ef4444` |
| 绿 | `#22c55e` |
| 蓝 | `#3b82f6` |
| 紫 | `#8b5cf6` |
| 黑 | `#6b7280` |
| 黄 | `#eab308` |

### 数据可视化色阶

| Token | 值 | 用途 |
|---|---|---|
| `--heat-positive` | `#12a05c` | 胜率高、正向 |
| `--heat-negative` | `#d2455c` | 胜率低、负向 |

强度由 `color-mix(in oklch, <色> N%, transparent)` 的 N 值控制，连续渐变而非离散分档。

> ⚠️ **重要**：`--brand` 定义在 `.theme` 容器上，**不在 `:root`**。任何引用 `var(--brand)` 的 `color-mix` 若写在 `:root` 里会解析为空值导致整个 token 失效。热力色阶因此用独立色值。

---

## 三、字体

```css
font-family: Arial, Helvetica, sans-serif;
```

系统字体栈，**不加载 web font**。

- 正文基准 **16px**
- 行高：正文 `1.5`～`1.75`；标题 `1.25`～`1.35`
- 数字列一律 `font-variant-numeric: tabular-nums`
- 卡号、版本号等代码类信息可用 `ui-monospace, SFMono-Regular, Menlo, monospace`
- 大号统计数字可用 `Georgia, serif`（现有 `.metricValue` 用法）

### 字号缩放阶梯（关键机制）

站点不通过修改根字号缩放，而是用 `--app-font-scale` 系数，所有尺寸写成 `calc(Npx * var(--app-font-scale, 1))`：

| 视口宽度 | `--app-font-scale` |
|---|---|
| < 1440px | `1` |
| ≥ 1440px | `1.02` |
| ≥ 1920px | `1.08` |
| ≥ 2240px | `1.18` |
| ≥ 2880px | `1.28` |

> 🔴 **红线**：`html` / `body` 的 `font-size` 必须恒为 `16px`。对局画面 `GameBoard` 用固定 `1280×720` 画布 + `transform: scale()`，内部上百处 rem 尺寸依赖根字号 16px，改根字号会让元素溢出画布。

**Stitch 设计稿请按 1920px 宽（scale = 1.08）出图。**

---

## 四、圆角（三档，不再增加）

| Token | 值 | 用途 |
|---|---|---|
| `--radius-control` | `8px` | 按钮、输入框、下拉、标签、分段控件 |
| `--radius-surface` | `12px` | 卡片、面板、表格容器、弹窗 |
| `--radius-pill` | `999px` | 胶囊、圆形徽标、头衔 |

> 此前存在 4/6/7/8/10/12px 六种规格，已统一收敛到这三档。新设计请不要引入第四种圆角。

---

## 五、控件高度

| Token | 值 | 用途 |
|---|---|---|
| `--control-sm` | `28px × scale` | 表格内小按钮、标签 |
| `--control-md` | `36px × scale` | 常规按钮、输入框、下拉 |
| `--control-lg` | `44px × scale` | 主操作按钮、弹窗底部按钮 |

移动端主操作不得小于 **44×44px**。

---

## 六、间距（4pt 栅格）

| Token | 值 |
|---|---|
| `--space-1` | `4px × scale` |
| `--space-2` | `8px × scale` |
| `--space-3` | `12px × scale` |
| `--space-4` | `16px × scale` |
| `--space-5` | `24px × scale` |
| `--space-6` | `32px × scale` |

页面左右留白：`--app-gutter` = `clamp(1rem, 2.5vw, 2rem)`

---

## 七、布局舞台（两级）

| Token | 值 | 2K 实测 | 用于 |
|---|---|---|---|
| `--app-stage-showcase` | `clamp(75rem, 84vw, 112rem)` | **1792px** | 首页主体、赛事大厅（阅读型、留白多） |
| `--app-stage-workspace` | `clamp(75rem, 94vw, 138rem)` | **2208px** | 图鉴、构筑、统计、对战大厅（工作台型、信息密度高） |

1080P 下分别为 **1613px** / **1805px**。

舞台一律 `margin-inline: auto` 居中。

> 已知不一致（待修复）：构筑页三个 tab 的内容宽度目前各不相同——编辑卡组约 1710px、我的卡组上限 1408px、卡组广场铺满 2560px。**新设计请统一采用 `--app-stage-workspace`。**

---

## 八、导航

- 顶栏高 **54px**（`--nav-height`），底色 `--night`
- 主导航 5 项：主页 / 卡牌图鉴 / 构建卡组 / 数据统计 / 对战
- 当前项用白色文字 + 浅底块标记，不用下划线
- 右侧：好友与聊天、个人中心、设置

---

## 九、视觉语言细则

### 描边
- 一律 `1px solid var(--rule)`；需要更淡时用 `color-mix(in srgb, var(--rule) N%, transparent)`
- 不用 `box-shadow` 模拟边框
- 分割线颜色可降至 `--rule` 的 60%～80%

### 阴影
- 极克制。仅用于：分段控件选中项、卡片 hover
- 参考值：`0 1px 2px rgb(23 19 27 / .10)`
- **不用大范围弥散阴影**

### 选中态
- 分段控件：选中项 `background: var(--paper)` + 细阴影；未选中透明
- 导航项：实底块 `--brand-fill` + 白字
- 卡片选中：`border-color: var(--brand)`

### 交互反馈
- hover 背景：`color-mix(in srgb, var(--wash) 55%, var(--paper))`
- 过渡时长 **140ms**，缓动默认
- 键盘焦点：`outline: 2px solid var(--focus)` + `outline-offset: 2px`

### 数据条
- 底纹用 `color-mix(in srgb, var(--brand) 14%, transparent)`，宽度按数值百分比
- 不遮挡文字，置于文字下层

---

## 十、响应式

必须验证的档位：

| 档位 | 尺寸 |
|---|---|
| 手机竖屏 | `390×844`、`360×780` |
| 笔记本 | `1440×900` |
| 1080P | `1920×1080` |
| 2K（实机） | `2560×1440` |

- 移动端不得出现横向滚动
- 容器查询（`@container`）优先于媒体查询；媒体查询只用于全局字号缩放
- 固定/悬浮控件需使用安全区变量（刘海、圆角、Home Indicator）

---

## 十一、Stitch 出图要求

1. **主要出图宽度 1920px**（scale=1.08），另附 390px 手机竖屏稿
2. 三个构筑页 tab（编辑卡组 / 我的卡组 / 卡组广场）请**用同一内容宽度**（`--app-stage-workspace`），并明确 tab 的位置语义
3. 标注使用的 token 名（如 `--radius-surface`），不要写死像素值
4. 亮色稿为主，暗色稿按第三节的暗色 token 单独出
5. 不要引入新的圆角档位、新的品牌色、web font
