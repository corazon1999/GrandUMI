# 独立网关和房间分片实验

这里的程序只服务于隔离压测。现有游戏入口、准入上限和玩家库均不需要改动。测试账号使用固定密码，仅允许使用本工具创建的临时数据。避免把这些监听端口映射到现有站点。

## 实验范围

- 一个独立 .NET 网关负责握手、心跳、登录、账号接管、大厅人数和分配。完成握手或只待在大厅的客户端不占用游戏进程的 WebSocket。每名进入对局或观战的用户额外占用一条后端连接。转发时等待下游完成发送，大快照沿用原始字节。
- 每个子进程运行项目的游戏服务端入口，独占自己的玩家数据、对局状态、恢复日志和回放目录。网关预先生成虚拟账号并用 SQLite 备份 API 复制初始快照。网关的登录凭证与游戏进程使用的初始会话令牌分别处理。每组对照从新实例开始，一组内的四轮复用相同的隔离数据。账号仅保留最近十个会话，多次重复直连密码登录可能使分片的初始令牌失效。实验过程中不读取外部账号库。
- 只开放默认休闲匹配。网关优先补齐分片上的落单席位，其余按已分配席位数择少轮转。真正的入队、配对和卡组校验仍由各游戏进程负责。要形成全局匹配队列，还需处理入队失败、跨分片邀请和长时间多轮重排。
- 游戏进程通过 `IRoomPlacementDirectory` 登记真实房间编号和双方账号。SQLite 事务与唯一约束阻止覆盖其他节点的登记，终局仅允许属主移除。客户端不能指定节点。网关查表路由观战和重连，进程离线时拒绝将原房间转交给其他进程。
- 同机分片共用一份临时 SQLite 路由目录。没有跨主机的分布式目录、网关容灾、跨进程玩家数据合并或故障房间迁移。不能用本实验承接真实账号、天梯、赛事或好友功能。
- `/lab` 展示本机子进程和分配数，`/metrics` 汇总实际房间数、队列、丢弃、网关连接及后端连接。进程工作集求和含共享内存的重复计数。队列延迟是游戏进程累计直方图，不包括网关排队和公网传输。

## 本地复测

从仓库根目录使用 PowerShell 7.4 以上、.NET 10 和具有内置 WebSocket 的 Node.js 运行。网关占用首个端口，房间进程顺序使用随后的端口。每次启动均创建新目录。服务参数依次是端口、房间进程数和预置账号数。

```powershell
. .\ops\windows\GrandUmiTemp.ps1
$work = Get-GrandUmiTempDirectory -Category ("shard-lab-" + [guid]::NewGuid().ToString("N"))
$env:GRANDUMI_TEST_TEMP_ROOT = $env:TEMP = $env:TMP = $work
dotnet build tools/load/ShardLab -c Release --artifacts-path "$work\build"
$lab = "$work\build\bin\ShardLab\release\ShardLab.dll"
dotnet $lab check
dotnet $lab 18600 2 160
```

另一个终端按顺序运行，结束后用 Ctrl+C 停止实验进程，清理本轮临时目录。

```powershell
node tools/load/ShardLab/verify-edge.mjs 18600
$env:WS_URL = "ws://127.0.0.1:18600/ws"
$env:METRICS_URL = "http://127.0.0.1:18600/metrics"
$env:RUN_ID = "localprobe"
$env:CLIENTS = "100"
$env:DURATION_SECONDS = "38"
node tools/load/match-soak.mjs --active-local
```

## 跨机复测

仅适用于项目测试机，运行前确保当前本机使用 SSH 能够登录测试机。脚本以临时 systemd 服务启动实验，使用独立的低权限用户、私有临时目录、两个逻辑处理器的 CPU 配额和 2 GiB 内存上限。运行最长 30 分钟。临时 Nginx 只允许本轮 SSH 来源 IP，入口为 28641 端口的 WSS 与 HTTPS。证书通过 SSH 取回并交给 Node 校验。脚本不修改现有 Nginx、SSH 或防火墙配置。两条测试路径共用临时 TLS 入口。直连路径只访问首个游戏进程，分片路径经独立网关。

第一个 PowerShell 窗口执行以下命令，记下输出的会话编号并保持窗口运行。

```powershell
$session = [guid]::NewGuid()
$session
./tools/load/ShardLab/Measure-CrossHost.ps1 -Session $session -Mode Start -Shards 2 -Accounts 160
```

第二个窗口在提示就绪后运行。预置账号数需覆盖玩家、观众和大厅账号的总和。每轮结束应等待房间和连接清空。

```powershell
$session = [guid](Read-Host "输入第一个窗口中的会话编号")
$script = "./tools/load/ShardLab/Measure-CrossHost.ps1"
try {
    foreach ($direct in @($false, $true, $true, $false)) {
        & $script -Session $session -Mode Active -Clients 100 -Seconds 38 -Direct:$direct
    }
    foreach ($direct in @($false, $true)) {
        & $script -Session $session -Mode Ping -Clients 512 -Seconds 20 -Direct:$direct
    }
} finally {
    & $script -Session $session -Mode Stop
}
```

服务结束后核对临时服务及其运行目录均已回收。本地构建和验证证书位于 `E:\GrandUMI-Temp\shard-lab-<会话编号去掉连字符>`，可在该轮结束后清理。

## 2026-12-15 跨机结果

本机 Windows 客户端经公网 WSS 访问香港测试机的独立进程组。游戏代码基线为 `a1f688a8b`。两条路径使用同一临时 TLS 入口和总资源配额，直连也保留其余空闲进程。两种规模均按网关、直连、直连、网关的顺序运行。每轮使用同一批预置账号，动作选择与时机有随机性。50 局在全部就绪后运行 38 秒，100 局运行 40 秒。期间每轮断开并恢复 10% 的玩家。

| 局数 | 路径 | 全部开局（秒） | 动作样本 | 动作 P50 / P95 / P99（毫秒） | 全部开局后 P95 / P99（毫秒） | 集中清理（秒） |
|---:|---|---:|---:|---:|---:|---:|
| 50 | 两分片第 1 轮 | 23.14 | 1,081 | 71.97 / 165.59 / 927.41 | 未分段 | 1.919 |
| 50 | 直连第 1 轮 | 21.08 | 1,047 | 71.55 / 89.67 / 104.23 | 未分段 | 5.233 |
| 50 | 直连第 2 轮 | 22.35 | 1,043 | 72.01 / 116.59 / 584.47 | 未分段 | 5.976 |
| 50 | 两分片第 2 轮 | 19.43 | 1,042 | 71.28 / 88.17 / 128.88 | 未分段 | 1.924 |
| 100 | 四分片第 1 轮 | 38.43 | 2,239 | 78.65 / 413.05 / 1,312.90 | 107.80 / 136.56 | 2.959 |
| 100 | 直连第 1 轮 | 35.26 | 2,204 | 78.51 / 212.75 / 784.61 | 99.52 / 112.04 | 6.686 |
| 100 | 直连第 2 轮 | 37.40 | 2,212 | 77.87 / 118.03 / 383.70 | 100.18 / 114.32 | 7.141 |
| 100 | 四分片第 2 轮 | 36.67 | 2,276 | 77.98 / 308.52 / 909.53 | 97.05 / 112.76 | 3.229 |

- 全部开局时间包括分批建连、登录、匹配、选择先手和换牌。动作耗时从发送到对应请求编号的快照到达，包含公网往返。分段统计只计全部房间就绪后发起的动作。集中清理包括分批认输、等待 1 秒、分批关闭连接、轮询直到房间与连接归零。
- 两种分片规模均达到每进程 25 局。四分片组有 200 名对局玩家、60 名观众和 60 个大厅连接，网关连接 320 条，后端连接 260 条。两种规模共 8 轮，120 次断线恢复全部成功。队列丢弃采样均为零。四分片实验和直连对照的 400 局累计 33,125 条日志，房间编号唯一，逐局序号连续，每局仅一条终局记录且位于最后。
- 按两轮平均清理耗时，50 局从 5.60 秒降至 1.92 秒，100 局从 6.91 秒降至 3.09 秒。100 局的全程动作 P95 在两轮分片测试中都较高，全部开局后的 P95 在两条路径上接近。两轮短测不足以证明容量上限、持续吞吐增长或长时间稳定性。
- 同样的四进程环境中另测 512 条只握手和心跳的连接，间隔 2.5 秒，共 20 秒。网关和直连均收齐 4,096 次回包，握手耗时分别为 5.99 秒和 7.82 秒，心跳 P95 分别为 335.21 和 328.02 毫秒，P99 分别为 351.79 和 616.20 毫秒。网关组没有打开后端连接，直连组打开 512 条。此处为定时突发心跳，不能据此推算饱和吞吐。
- 排查过程中发现两个问题。第一版网关把握手或登录前到达的在线人数通知当作错误，现只跳过该通知并保留身份校验。临时 TLS 进程最初受 1,024 个文件描述符限制，512 条连接只成功 508 条。仅对临时服务设置 8,192 的限制后，复测已全部成功。上表均为修正后完成的对局。

复测 100 局时，首个窗口改为 `-Shards 4 -Accounts 320`，第二个窗口改用 `-Clients 200 -Seconds 40`。

## 2026-12-15 本机 10 万条空闲连接

使用同一份 Release 游戏程序集，先测网关，再测直连。每条路径都新启进程，使用不同端口。Windows 回环地址上每批建立 1 万条连接，同时最多执行 256 个请求。握手完成后，每条连接每轮发送一条心跳，逐个核对返回编号，共五轮。客户端与服务端共用同一台机器。这里没有 TLS、登录、房间或观众。

| 路径 | 10 万握手（秒） | 五轮心跳耗时（秒） | 合计（秒） | 平均回包/秒 | 各轮 P95 范围（毫秒） | 工作集采样（MiB，初始 / 握手后 / 心跳最大值） |
|---|---:|---|---:|---:|---:|---:|
| 网关与两个空闲房间进程 | 34.00 | 18.264、15.253、8.872、8.764、9.476 | 60.629 | 8,247 | 70.14–156.19 | 277 / 1,750 / 1,787 |
| 单进程直连 | 41.20 | 52.926、44.558、38.856、40.398、39.836 | 216.574 | 2,309 | 339.22–431.67 | 104 / 1,709 / 1,798 |

两条路径均收到 50 万次回包，采样丢弃为零，最后连接数归零。网关在这轮中累计建立的后端连接数为零。用 50 万除以五轮总耗时，网关的心跳吞吐约为直连的 3.57 倍。两边均完成了探针支持的最大连接数。只各跑了一组，轮次间波动较大，尚未测出连接上限，不能推导活跃玩家容量或公网加速比例。

前期试跑时，完成 1 万连接后立即在同一个网关上发起 10 万连接出现过连接拒绝，原因尚未确定。更换端口和实例后通过。此结果未覆盖频繁断开、重新建连的持续压力。

### 本机复测命令

从新的 PowerShell 窗口运行，两个服务依次启动。完成一条路径的探测后，用 Ctrl+C 结束对应服务。先确认未设置外部账号、数据或其他游戏配置。

```powershell
. .\ops\windows\GrandUmiTemp.ps1
if (Get-ChildItem Env: | Where-Object { $_.Name -like "GRANDUMI_*" }) { throw "请在未加载游戏配置的终端中复测" }
$work = Get-GrandUmiTempDirectory -Category ("shard-lab-" + [guid]::NewGuid().ToString("N"))
$env:GRANDUMI_TEST_TEMP_ROOT = $env:TEMP = $env:TMP = $work
dotnet build tools/load/ShardLab -c Release --artifacts-path "$work\build"
dotnet build tools/load/ConcurrencyProbe -c Release --artifacts-path "$work\probe"
$bin = "$work\build\bin\ShardLab\release"
$work
dotnet "$bin\ShardLab.dll" 18610 2 32
```

用另一个窗口运行探针，记下上面输出的临时目录。

```powershell
$work = Read-Host "输入实验临时目录"
$env:GRANDUMI_TEST_TEMP_ROOT = $env:TEMP = $env:TMP = $work
$probe = "$work\probe\bin\ConcurrencyProbe\release\ConcurrencyProbe.dll"
dotnet $probe 18610 100000 5
```

停止网关后在第一个窗口启动直连服务。准入设置只用于这次独立对照，测试结束后关闭两个窗口并清理临时目录。

```powershell
$env:GRANDUMI_DATA_DIR = (New-Item -ItemType Directory "$work\raw-direct-data").FullName
$env:GRANDUMI_MAX_CONNECTIONS = "105000"
$env:GRANDUMI_NODE_ID = "shard-direct-local"
dotnet "$bin\GrandUMIServer.dll" 18620 > "$work\raw-direct.log" 2> "$work\raw-direct.err"
```

在探针窗口运行 `dotnet $probe 18620 100000 5`。
