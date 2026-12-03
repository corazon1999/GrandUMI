# GrandUMI 管理站

独立 ASP.NET Core 应用。浏览器和后台数据接口使用同一来源，管理员会话由管理站单独签发。本站没有游戏 WebSocket 连接。

## 本机演练

在仓库根目录运行以下命令，打开 [管理工作台](http://127.0.0.1:4173/)。

```powershell
.\admin-web\start-local.ps1
```

构建和演练数据保存在 `E:\GrandUMI-Temp\admin-web-v1\`。案件、时间线和审计保存在演练 SQLite 库中，重启后可继续使用。可按昵称“海风”或示例 QQ 号 `10000001` 查询，通过案件详情接手分诊，再从审计记录查看结果。

## 接入本机业务数据

通过 `GRANDUMI_ADMIN_ACCOUNTS_DB`、`GRANDUMI_ADMIN_OPERATIONS_DB` 分别指定现有共享账号库和运营库的绝对路径。`GRANDUMI_ADMIN_TOURNAMENTS_DB` 可选，指向现有赛事库。运行 `.\admin-web\start-local.ps1 -Connected`，使用具备平台管理权限的账号及其密码登录。服务始终监听本机回环地址，两个模式分别启动。

业务模式提供账号、昵称及 QQ 反查、案件流转、限时处罚及撤销、赛事摘要、巡检和审计。账号查询、案件变更与处罚使用运营库的特权审计。运营库沿用游戏服务的初始化、过期证据清理和事务逻辑。共享账号库以只读模式打开，凭证或绑定版本变化会使独立后台会话失效。

公告页可保存本浏览器、本账号的草稿。规则页优先读取本环境的生效海克斯配置。实时广播、账号改绑、观战、赛事执裁、规则激活和版本部署使用现有游戏流程，待游戏后端支持独立管理会话后迁入。

系统运维提供维护状态、进行中房间数以及开启和关闭维护。变更由游戏后端执行，并使用同一套对局准入、广播、持久化与审计。开启后取消等待中的匹配、邀请和好友房，已开始的对局可以继续。操作前校验采样的节点与维护状态，界面会在提交后重新采样。

## 正式服

入口为 `https://admin.grand-umi.com`。独立的 `grandumi-admin.service` 从 `/opt/grandumi-admin/current` 启动，仅监听本机 4173。Nginx 终结 TLS。服务只接受指定主机，写请求需要同源标头；管理会话使用仅限本主机的安全 Cookie。

正式配置及 ACME 验证站点位于 `deploy/`。部署以独立 Linux 运行包为单位，记录 SHA-256，解包到 `/opt/grandumi-admin/releases/<摘要>/`，切换 `current` 后仅重启管理服务。回退时将该链接指回先前已验证的目录。游戏活动槽、数据库和主站网页各自沿用原发布过程。

维护控制要求游戏后端先发布支持 Unix 套接字的版本。正式后台按活动槽位连接 `/run/grandumi-game-a/admin.sock` 或 `/run/grandumi-game-b/admin.sock`。后端的 systemd 单元创建权限为 `0700` 的套接字父目录，TCP 端口拒绝维护接口。连接演练后端或测试后端时，可通过 `GRANDUMI_ADMIN_GAME_SOCKET` 指定对应的套接字。

本机验证可携带正式 Host 向管理服务请求 `/internal/ready`，就绪处理以只读方式核对共享账号、运营、赛事表。外部代理封闭该路径。公网验收包括严格 TLS、独立登录页、正式会话标识、未登录数据请求返回 401 和演练登录返回 404。生产写操作的回归使用隔离库测试。

隔离业务验证命令为 `py admin-web/tests/verify-connected.py <已构建的管理站 DLL> <新的验证目录>`。Windows 验证目录通过仓库的 `Get-GrandUmiTempDirectory` 获取父路径。
