# 优化卡牌图鉴与登录认证界面视觉与交互

- 日期：2026-12-04
- 分类：优化
- 影响范围：卡牌图鉴页、登录/注册弹窗、找回密码页
- 状态：已完成

## 玩家可见说明

- 优化卡牌图鉴顶部筛选栏：收紧标题区占用空间，将颜色筛选升级为支持多选的 6 色快捷色标，新增排序切换与已选筛选条件标签（支持单项移除）。
- 优化图鉴卡面展示：移除遮挡原画左上/右上角的角标，改为卡片顶部颜色识别条，并将稀有度移至底部卡号右侧，提升卡面完整度与可读性。
- 统一登录、邮箱注册与找回密码界面：对齐站点紫罗兰纸面主题，新增“账号登录 / 邮箱注册”顶部分段切换、补全注册密码显隐按钮、优化服务器连接状态提示与找回密码页顶栏导航。

## 技术说明

- 更新 `opcgpro-web/src/components/home/CardCatalogPanel.tsx` 与 `opcgpro-web/src/components/home/Campaign.module.css`：统一筛选控件圆角与语义变量，为 `CardSetFilter` 增加外部点击及 `Escape` 关闭逻辑，并将桌面端与移动端筛选合并为单套响应式 DOM。
- 更新 `opcgpro-web/src/components/home/LoginPanel.tsx`、`opcgpro-web/src/components/home/InternationalAuthPanel.tsx`、`opcgpro-web/src/components/home/GuestHome.tsx` 与 `opcgpro-web/src/app/recover/page.tsx`：移除遗留橙色/深灰硬编码样式，改用 `--brand-fill`、`--paper`、`--wash`、`--rule` 与 `light-dark()` 警示色，并为 `recover` 页面补全 `@container` 与 `SiteHeader`。

## 验证结果

- `npx tsc --noEmit` 类型检查通过（退出码 0）。
- 本地 `localhost:3000` 联合 Chrome `9222` 实机验证：图鉴桌面端（`1440×900`）与手机竖屏（`390×844`）无横向溢出，登录弹窗与找回密码页按钮对比度、顶栏响应式及交互元素渲染正常。
