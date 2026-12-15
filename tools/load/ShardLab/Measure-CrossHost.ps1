#Requires -Version 7.4
# 在测试主机启动独立的限额实验实例。只传本地构建产物，不复制玩家库。
[CmdletBinding()]
param(
    [Parameter(Mandatory)][guid]$Session,
    [ValidateSet("Start","Active","Ping","Stop")][string]$Mode = "Active",
    [ValidateRange(1,4)][int]$Shards = 2,
    [ValidateRange(2,400)][int]$Accounts = 160,
    [ValidateRange(2,800)][int]$Clients = 12,
    [ValidateRange(15,180)][int]$Seconds = 35,
    [switch]$Direct
)

$ErrorActionPreference = "Stop"
$repo = (Resolve-Path (Join-Path $PSScriptRoot "../../..")).Path
. (Join-Path $repo "ops/windows/GrandUmiTemp.ps1")
$work = Get-GrandUmiTempDirectory -Category "shard-lab-$($Session.ToString('N'))"
$slot = "grandumi-shardlab-" + $Session.ToString("N")
$remote = "root@154.94.235.179"
$options = @("-T","-o","BatchMode=yes","-o","ConnectTimeout=10","-o","ServerAliveInterval=15","-o","ServerAliveCountMax=3")
if ($Mode -eq "Stop") {
    & ssh.exe @options $remote "systemctl stop $slot.service"
    if ($LASTEXITCODE -ne 0) { throw "请检查本轮临时实例是否已自动到期。" }
    return
}

# 所有参数只应用于子进程，本次测试退出时恢复当前终端的环境。
$previous = @{}
foreach ($key in @("TEMP", "TMP", "GRANDUMI_TEST_TEMP_ROOT", "DOTNET_CLI_TELEMETRY_OPTOUT",
    "NODE_EXTRA_CA_CERTS", "WS_URL", "METRICS_URL", "CLIENTS", "DURATION_SECONDS", "RUN_ID",
    "SINGLE_ROOM_SPECTATORS", "CONNECT_BATCH", "PING_INTERVAL_MS")) {
    $previous[$key] = [Environment]::GetEnvironmentVariable($key)
}
try {
    if ($Mode -eq "Start") {
        if ((Get-PSDrive E).Free -lt 2GB) { throw "E 盘可用空间不足。" }
        $env:TEMP = $env:TMP = $env:GRANDUMI_TEST_TEMP_ROOT = $work
        $env:DOTNET_CLI_TELEMETRY_OPTOUT = "1"
        $clientAddress = [Net.IPAddress]::Parse(($(& ssh.exe @options $remote 'printf "%s" "$SSH_CONNECTION"') -split ' ')[0])
        if ($clientAddress.AddressFamily -ne [Net.Sockets.AddressFamily]::InterNetwork) { throw "需要固定的单个 IPv4 压测来源。" }
        & dotnet build "$PSScriptRoot/ShardLab.csproj" -c Release --artifacts-path "$work/build"
        if ($LASTEXITCODE -ne 0) { throw "构建实验程序失败。" }
        $bin = "$work/build/bin/ShardLab/release"
        & dotnet "$bin/ShardLab.dll" check
        if ($LASTEXITCODE -ne 0) { throw "房间目录自检失败。" }
        # 只取跨平台必需文件。临时服务以动态低权限用户运行，退出、失败或到时都回收运行目录。
        $files = @("ShardLab.dll","ShardLab.deps.json","ShardLab.runtimeconfig.json",
            "GrandUMIServer.dll","GrandUMIServer.deps.json","GrandUMIServer.runtimeconfig.json",
            "Microsoft.Data.Sqlite.dll","SQLitePCLRaw.batteries_v2.dll","SQLitePCLRaw.core.dll","SQLitePCLRaw.provider.e_sqlite3.dll",
            "runtimes/linux-x64","卡牌数据","Effects","Training",".grandumi-qq-access-enforcement-v1",".grandumi-shared-account-v1")
        $shell = (Get-Content -Raw -Encoding utf8 (Join-Path $PSScriptRoot "isolated.sh")).Replace("`r","")
        Set-Content -LiteralPath "$bin/isolated.sh" -Value $shell -Encoding utf8 -NoNewline
        $unit = "systemd-run --quiet --wait --collect --pipe --unit=$slot -p DynamicUser=yes -p PrivateTmp=yes -p LimitCORE=0 -p LimitNOFILE=8192 -p RuntimeDirectory=$slot -p CPUQuota=200% -p MemoryMax=2G -p TasksMax=320 -p Nice=10 -p RuntimeMaxSec=1800 -p IPAddressDeny=any -p IPAddressAllow=localhost -p IPAddressAllow=$clientAddress -p ProtectHome=yes -p NoNewPrivileges=yes"
        $run = 'umask 077 && cd "$(mktemp -d /tmp/grandumi-shardlab-XXXXXXXXXX)" && tar xzf - && exec /bin/bash isolated.sh'
        & tar.exe -C $bin -czf - @files isolated.sh | & ssh.exe @options $remote "$unit /bin/bash -c '$run $clientAddress $Shards $Accounts'"
        if ($LASTEXITCODE -ne 0) { throw "实验实例启动失败或运行已到期。" }
        return
    }

    if ($Mode -eq "Active" -and ($Clients % 2 -or $Clients -gt 250)) { throw "对局人数需要为不超过 250 的偶数。" }
    $handshake = & ssh.exe @options $remote "cd /run/$slot && cat endpoint cert"
    if ($LASTEXITCODE -ne 0 -or $handshake[0] -notmatch '^[0-9a-f]{32}$') { throw "实验入口尚未就绪。" }
    $path = if ($Direct) { "direct" } else { "edge" }
    $endpoint = "154.94.235.179:28641/$($handshake[0])/$path"
    $cert = Join-Path $work "lab.crt"
    $handshake[1..($handshake.Length-1)] | Set-Content -LiteralPath $cert -Encoding ascii
    if ($env:NODE_TLS_REJECT_UNAUTHORIZED -eq "0") { throw "压测必须校验服务证书。" }
    $env:NODE_EXTRA_CA_CERTS = $cert
    $env:WS_URL = "wss://$endpoint/ws"
    $env:METRICS_URL = "https://$endpoint/metrics"
    $env:CLIENTS = "$Clients"
    $env:DURATION_SECONDS = "$Seconds"
    $env:RUN_ID = "localprobe"
    $env:SINGLE_ROOM_SPECTATORS = "0"
    $env:CONNECT_BATCH = "32"
    $env:PING_INTERVAL_MS = "2500"
    Write-Output "跨机实验，路径 $path，客户端参数 $Clients，持续 $Seconds 秒。"
    if ($Mode -eq "Active") {
        & node "$repo/tools/load/match-soak.mjs" --active-shard-lab
    } else {
        & node "$repo/tools/load/ws-soak.mjs" | ForEach-Object { $_.Replace($endpoint, "隔离实验") }
    }
    if ($LASTEXITCODE -ne 0) { throw "跨机压测未通过，退出码 $LASTEXITCODE。" }
} finally {
    foreach ($pair in $previous.GetEnumerator()) {
        [Environment]::SetEnvironmentVariable($pair.Key, $pair.Value)
    }
}
