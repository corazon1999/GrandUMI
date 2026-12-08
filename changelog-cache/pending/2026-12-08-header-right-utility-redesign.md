# 顶栏右侧工具区视觉重设计

- 日期：2026-12-08
- 分类：优化
- 影响范围：站点顶部导航栏右侧区域（在线人数、好友与聊天、个人中心、访客登录/注册与设置入口）
- 状态：已完成

## 玩家可见说明

- 重新设计顶栏右侧功能区：将「在线人数」与「好友与聊天」收拢为一体式暗玻璃胶囊，在线状态点增加柔和呼吸光效，并在桌面端同步展示图标以强化辨识度。
- 将「个人中心」升级为带迷你头像与细高光描边的半透明徽章，选中态与左侧主导航保持一致。
- 将右上角原本独立悬浮的白色大圆设置按钮自然融入顶栏右侧，与其余工具按钮统一 36px 高度、10px 圆角与间距，消除突兀白块感。

## 技术说明

- 更新 `opcgpro-web/src/components/home/LayoutSettingsProvider.tsx`：新增 `useOptionalLayoutSettings()`，并微调无顶栏页面的浮动设置按钮尺寸。
- 更新 `opcgpro-web/src/components/home/SiteNavigation.tsx`：在 `SiteHeader` 右侧直接集成设置按钮（hover 45° 旋转动效），挂载时调用 `suppressSettingsTrigger()`，并移除原先为浮动齿轮预留的 `pr-16`。
- 更新 `opcgpro-web/src/components/home/MainPanel.tsx`：重构右侧工具区为暗玻璃组合胶囊（在线人数 + 好友与聊天）+ 迷你头像个人中心胶囊，统一 `h-9`（36px）与 `rounded-[10px]` 几何比例。
- 更新 `opcgpro-web/src/components/home/GuestHome.tsx`：同步访客态「登录 / 注册」按钮为 `h-9 rounded-[10px]` 视觉语言。
- 更新 `opcgpro-web/src/app/globals.css`：新增 `html:has([data-site-header]) [data-layout-settings-trigger] { display: none; }`，消除首帧水合前浮动齿轮短暂叠加的闪烁。

## 验证结果

- `node --test tests/home-sidebar.test.mjs tests/friend-chat-tabs.test.mjs tests/feedback-ui-actions.test.mjs` 13 项全部通过。
- `npx tsc --noEmit` 通过。
- 浏览器实机访问 `http://localhost:3000/home`（1440×900）确认顶栏右侧按钮等高（36px）、间距均匀、设置按钮已自然融入顶栏无重叠；并已补齐首帧 CSS 防闪烁规则。
