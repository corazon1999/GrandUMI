# 本地开发可直连环境后端与静态资源

- 日期：2026-12-05
- 分类：优化
- 影响范围：本地开发环境（`opcgpro-web` Web 端），不改变线上行为
- 状态：已完成

## 玩家可见说明

- 对线上玩家无影响，仅改善本地开发体验：本地起网页时可直接使用测试服或正式服的后端与卡图，不必先在本机跑游戏服务、也不必先把几百兆卡图下全。

## 技术说明

`next.config.ts` 增加 `GRANDUMI_DEV_ENV`（`local` / `test` / `production`）与 `GRANDUMI_DEV_BACKEND`（自定义地址）两个只读变量：

- 指向环境时，dev 模式的 `/backend/:path*` 与 `/card-assets/:path*` 反代到该环境，并把 `NEXT_PUBLIC_ASSET_ORIGIN` 设为该环境域名，让浏览器直接取卡图，避免 Next 中继整站图片。
- 不设变量或设为 `local` 时保留原有行为（仅 `127.0.0.1:8080` 的两条 rewrites）。
- 原 `/backend/version` 单条规则扩展为全路径，登录、找回密码、Graph 回跳等接口在本地不再 404。

新增 `src/lib/backendOrigin.ts` 统一浏览器侧后端地址；默认返回同源相对路径，只有显式配置 `NEXT_PUBLIC_BACKEND_ORIGIN` 才走跨域直连。

同时修正 `SiteNavigation.module.css` 中三条不含本地 class 的全局规则：Turbopack 会放过，但 webpack 构建按 CSS Modules 纯选择器约束直接报错。已把这三条移到 `globals.css`，选择器行为不变。

## 验证结果

- `npx tsc --noEmit` 通过。
- `next dev --webpack` 下 `/backend/version`、`/backend/auth/status` 均 200，返回测试服数据。
- 真实 Chromium 访问 `/home` 后打开登录弹窗成功（`[data-modal-dialog]` 计数 1），控制台无错误。
- 未设变量时 dev 仍走 `127.0.0.1:8080`，线上构建行为不变。
