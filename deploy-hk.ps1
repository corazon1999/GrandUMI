# ============================================================
# deploy-hk.ps1 — GrandUMI 正式服 A/B 发布入口
# 用法：
#   .\deploy-hk.ps1 -Drained
#   .\deploy-hk.ps1 -Drained -Direct -ProofPath "E:\GrandUMI-Temp\...\verification-proof.json"
#   .\deploy-hk.ps1 -Emergency
#   .\deploy-hk.ps1 -Emergency -All   # 兼容参数；A/B 流程始终完整构建前后端
#
# -Drained 要求维护模式、房间、恢复队列和活动日志均已排空；-Emergency 才会跳过
# 在线房间排空等待。两种模式的目标提交仍必须满足：
# main/工作区/远端一致、更新日志已归档、
# 当前正式版是目标祖先、共享账号权威健康，以及 A/B 切槽与快照门禁。
# 默认流程要求测试服同提交完整验证；显式 -Direct 则使用本地完整九套件证明，
# 且不会读取或修改测试服状态。
# 本文件必须保持 UTF-8 with BOM，兼容 Windows PowerShell 5.1。
# ============================================================
param(
  [string]$Commit = "",
  [switch]$All,
  [switch]$Drained,
  [switch]$Emergency,
  [switch]$Direct,
  [string]$ProofPath = "",
  [string]$Server = "root@154.94.235.179"
)

$ErrorActionPreference = "Stop"
$repo = $PSScriptRoot
Set-Location $repo

function Die([string]$Message) {
  Write-Host $Message -ForegroundColor Red
  exit 1
}

function Assert-LastExitCode([string]$Message) {
  if ($LASTEXITCODE -ne 0) { Die $Message }
}

if ([bool]$Drained -eq [bool]$Emergency) {
  Die "正式服发布必须且只能显式选择 -Drained 或 -Emergency。"
}
if ($Direct -and -not $Drained) {
  Die "-Direct 只能与正常排空模式 -Drained 一起使用。"
}
if ($Direct -and -not $ProofPath) {
  Die "-Direct 必须显式提供 -ProofPath，且证明必须来自完整九套件验证。"
}
if (-not $Direct -and $ProofPath) {
  Die "-ProofPath 只能与显式 -Direct 一起使用，默认流程不会隐式跳过测试服门禁。"
}
if ($Server -ne "root@154.94.235.179") {
  Die "安全检查失败：正式服发布只允许 root@154.94.235.179。"
}
$directAddresses = @(Resolve-DnsName -Type A direct.grand-umi.com -ErrorAction Stop |
  Where-Object {
    $_.Section -eq "Answer" -and
    $_.Type -eq "A" -and
    $_.IPAddress -and
    [string]::Equals(
      ([string]$_.Name).TrimEnd([char]'.'),
      "direct.grand-umi.com",
      [StringComparison]::OrdinalIgnoreCase)
  } |
  ForEach-Object { $_.IPAddress } | Sort-Object -Unique)
if ($directAddresses.Count -ne 1 -or $directAddresses[0] -ne "154.94.235.179") {
  Die "安全检查失败：direct.grand-umi.com 必须独占解析到 154.94.235.179，当前为 $($directAddresses -join ', ')。"
}
if ($Commit) {
  Write-Host "提示：-Commit 自动暂存功能已停用；发布入口只接受已经提交且边界清晰的干净工作区。" -ForegroundColor Yellow
}
if ($All) {
  Write-Host "提示：当前 A/B 发布流程始终完整构建前后端，-All 仅为兼容旧命令保留。" -ForegroundColor Yellow
}

# Codex 自带的 Git 不一定在系统 PATH 中；优先用 PATH，其次寻找本机运行时。
$gitCommand = Get-Command git.exe -ErrorAction SilentlyContinue
$gitCandidates = @(
  @(
    $(if ($gitCommand) { $gitCommand.Source }),
    "$env:ProgramFiles\Git\cmd\git.exe",
    "$env:LOCALAPPDATA\Programs\Git\cmd\git.exe"
  ) | Where-Object { $_ -and (Test-Path -LiteralPath $_) }
)
if (-not $gitCandidates) {
  $codexGit = Get-ChildItem "$env:USERPROFILE\.cache\codex-runtimes" -Filter git.exe -Recurse -ErrorAction SilentlyContinue |
    Where-Object { $_.FullName -like '*\native\git\cmd\git.exe' } |
    Select-Object -First 1
  if ($codexGit) { $gitCandidates = @($codexGit.FullName) }
}
if (-not $gitCandidates) { Die "未找到 git.exe，请先安装 Git for Windows。" }
$git = $gitCandidates[0]
$ssh = (Get-Command ssh.exe -ErrorAction Stop).Source
$node = $null
$scp = $null
if ($Direct) {
  $node = (Get-Command node.exe -ErrorAction Stop).Source
  $scp = (Get-Command scp.exe -ErrorAction Stop).Source
}

Write-Host "===== [1/5] 校验本地 main 与工作区 =====" -ForegroundColor Cyan
$branch = (& $git branch --show-current).Trim()
Assert-LastExitCode "无法读取当前 Git 分支。"
if ($branch -ne "main") { Die "正式服发布必须从 main 分支执行，当前为 $branch。" }
$dirty = & $git status --porcelain
Assert-LastExitCode "无法读取工作区状态。"
if ($dirty) {
  & $git status --short
  Die "工作区存在未提交改动；正式发布入口不会自动暂存或提交。"
}

Write-Host "===== [2/5] 安全同步并精确推送 origin/main =====" -ForegroundColor Cyan
& $git fetch --prune origin main
Assert-LastExitCode "获取 origin/main 失败，未执行正式发布。"
$localHead = (& $git rev-parse HEAD).Trim()
Assert-LastExitCode "无法解析本地 HEAD。"
$originHead = (& $git rev-parse refs/remotes/origin/main).Trim()
Assert-LastExitCode "无法解析 origin/main。"

if ($localHead -ne $originHead) {
  & $git merge-base --is-ancestor $originHead $localHead
  $originIsAncestor = $LASTEXITCODE -eq 0
  & $git merge-base --is-ancestor $localHead $originHead
  $localIsAncestor = $LASTEXITCODE -eq 0
  if ($originIsAncestor) {
    Write-Host "本地 main 是 origin/main 的安全后继，将推送本地提交。"
  } elseif ($localIsAncestor) {
    & $git merge --ff-only refs/remotes/origin/main
    Assert-LastExitCode "本地 main 无法安全快进到 origin/main，已停止。"
    $localHead = (& $git rev-parse HEAD).Trim()
  } else {
    Die "本地 main 与 origin/main 已分叉，拒绝自动合并或覆盖。"
  }
}

$localHead = (& $git rev-parse HEAD).Trim()
Assert-LastExitCode "无法解析同步后的本地 HEAD。"
$targetTree = (& $git rev-parse "$localHead^{tree}").Trim()
Assert-LastExitCode "无法解析目标提交的 Git tree。"
if ($localHead -notmatch '^[0-9a-f]{40}$' -or $targetTree -notmatch '^[0-9a-f]{40}$') {
  Die "本地目标提交或 Git tree 格式无效。"
}

$pending = @(& $git ls-tree -r --name-only $localHead -- changelog-cache/pending |
  Where-Object { $_ -match '\.md$' })
Assert-LastExitCode "无法检查目标提交的更新日志归档状态。"
if ($pending.Count -gt 0) {
  Write-Host ($pending -join "`n") -ForegroundColor Yellow
  Die "目标提交仍有待发布更新日志记录，拒绝正式发布。"
}

$resolvedProofPath = ""
$proofChecksum = ""
if ($Direct) {
  if (-not (Test-Path -LiteralPath $ProofPath -PathType Leaf)) {
    Die "Direct 完整验证证明不存在：$ProofPath"
  }
  $resolvedProofPath = (Resolve-Path -LiteralPath $ProofPath -ErrorAction Stop).Path
  $fullProofPath = [IO.Path]::GetFullPath($resolvedProofPath)
  if (-not $fullProofPath.StartsWith("E:\GrandUMI-Temp\", [StringComparison]::OrdinalIgnoreCase)) {
    Die "Direct 完整验证证明必须位于 E:\GrandUMI-Temp\ 下。"
  }
  $proofChecksum = (Get-FileHash -LiteralPath $resolvedProofPath -Algorithm SHA256).Hash.ToLowerInvariant()
  & $node "tools/verification-proof.mjs" verify `
    --proof $resolvedProofPath `
    --commit $localHead `
    --tree $targetTree `
    --checksum $proofChecksum `
    --require-complete
  Assert-LastExitCode "Direct 完整九套件验证证明无效，未推送或发布。"
  Write-Host "Direct 完整验证证明已在本地通过：$proofChecksum"
}

$verifiedHead = $localHead
$prePushHead = (& $git rev-parse HEAD).Trim()
Assert-LastExitCode "推送前无法再次解析本地 HEAD。"
$prePushDirty = & $git status --porcelain
Assert-LastExitCode "推送前无法再次读取工作区状态。"
if ($prePushHead -ne $verifiedHead -or $prePushDirty) {
  Die "本地提交或工作区在门禁通过后发生变化，拒绝推送未验证内容。"
}
& $git push origin "${verifiedHead}:refs/heads/main"
Assert-LastExitCode "推送 origin/main 失败，未执行正式发布。"
& $git fetch --prune origin main
Assert-LastExitCode "推送后的远端复核失败，未执行正式发布。"
$localHead = (& $git rev-parse HEAD).Trim()
$originHead = (& $git rev-parse refs/remotes/origin/main).Trim()
if ($localHead -ne $verifiedHead -or $originHead -ne $verifiedHead) {
  Die "推送后本地 HEAD 与 origin/main 不完全一致。"
}

Write-Host "===== [3/5] 固定远端仓库到同一目标提交（不修改工作树） =====" -ForegroundColor Cyan
$gitUrl = "https://github.com/corazon1999/GrandUMI.git"
$remoteFetch = "git -C /opt/grandumi fetch --force --prune '$gitUrl' 'refs/heads/main:refs/remotes/origin/main'"
& $ssh -o BatchMode=yes -o ConnectTimeout=15 -o ConnectionAttempts=1 -o ServerAliveInterval=30 -o ServerAliveCountMax=3 $Server $remoteFetch
Assert-LastExitCode "正式服无法获取远端 main，未执行构建或切槽。"
$serverMain = (& $ssh -o BatchMode=yes -o ConnectTimeout=15 -o ConnectionAttempts=1 -o ServerAliveInterval=30 -o ServerAliveCountMax=3 $Server "git -C /opt/grandumi rev-parse refs/remotes/origin/main").Trim()
Assert-LastExitCode "无法读取正式服仓库的 origin/main。"
if ($serverMain -ne $localHead) {
  Die "正式服仓库读取到的 main 与本地目标不一致：服务器 $serverMain，本地 $localHead。"
}

Write-Host "===== [4/5] 执行版本化 A/B 发布 =====" -ForegroundColor Cyan
$shortHead = $localHead.Substring(0, 12)
$nonce = [Guid]::NewGuid().ToString("N")
$remoteScript = "/run/grandumi-release-$shortHead-$nonce.sh"
$remoteProof = ""
$serverScriptPath = "ops/server/deploy-grandumi-production-emergency.sh"
$remoteMode = if ($Drained) { "--drained" } else { "--emergency" }
$remoteDirectArguments = ""
if ($Direct) {
  $uploadChecksum = (Get-FileHash -LiteralPath $resolvedProofPath -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($uploadChecksum -ne $proofChecksum) {
    Die "Direct 完整验证证明在本地校验后发生变化，拒绝上传。"
  }
  $remoteProof = "/run/grandumi-direct-proof-$shortHead-$nonce.json"
  & $scp -o BatchMode=yes -o ConnectTimeout=15 -o ConnectionAttempts=1 -o ServerAliveInterval=30 -o ServerAliveCountMax=3 $resolvedProofPath "${Server}:$remoteProof"
  Assert-LastExitCode "Direct 完整验证证明上传失败，未执行正式发布。"
  $remoteDirectArguments = " --direct-proof '$remoteProof' '$proofChecksum'"
}
$remoteDeploy = @"
set -Eeuo pipefail
script='$remoteScript'
proof='$remoteProof'
cleanup() {
  rm -f -- "`$script"
  if [[ -n "`$proof" ]]; then rm -f -- "`$proof"; fi
}
trap cleanup EXIT
if [[ -n "`$proof" ]]; then chmod 0600 "`$proof"; fi
git -C /opt/grandumi show '${localHead}:$serverScriptPath' > "`$script"
chmod 0700 "`$script"
GRANDUMI_PRODUCTION_IP=154.94.235.179 bash "`$script" '$remoteMode' '$localHead'$remoteDirectArguments
"@
# Windows PowerShell 的 here-string 使用 CRLF；ssh 会原样交给 Linux shell，首行的
# `pipefail\r` 会在任何远端门禁运行前失败。只归一化命令载荷，不修改目标提交内的脚本。
$remoteDeploy = $remoteDeploy.Replace("`r", "")
& $ssh -o BatchMode=yes -o ConnectTimeout=15 -o ConnectionAttempts=1 -o ServerAliveInterval=30 -o ServerAliveCountMax=3 $Server $remoteDeploy
Assert-LastExitCode "正式服版本化发布失败；请按服务器输出核对排空门禁、槽位、快照和共享账号状态。"

Write-Host "===== [5/5] 核验正式服版本、健康状态与直连顺序 =====" -ForegroundColor Cyan
$deployedHead = (& $ssh -o BatchMode=yes -o ConnectTimeout=15 -o ConnectionAttempts=1 -o ServerAliveInterval=30 -o ServerAliveCountMax=3 $Server "tr -d '\r\n' < /var/lib/grandumi-production-deployed").Trim()
Assert-LastExitCode "无法读取正式服已部署版本标记。"
if ($deployedHead -ne $localHead) {
  Die "正式服版本标记不一致：期望 $localHead，实际 $deployedHead。"
}

$domainMode = (& $ssh -o BatchMode=yes -o ConnectTimeout=15 -o ConnectionAttempts=1 -o ServerAliveInterval=30 -o ServerAliveCountMax=3 $Server "cat /etc/grandumi/primary-domain-mode").Trim()
Assert-LastExitCode "无法读取正式服主域模式。"
$primaryDomain = switch -Exact ($domainMode) {
  "root" { "grand-umi.com" }
  "legacy" { "grand-umi.com" }
  "ygo" { "ygo.grand-umi.com" }
  default { Die "正式服主域模式无效：$domainMode" }
}
$homeCode = & curl.exe -sS --noproxy '*' -o NUL -w "%{http_code}" -L "https://$primaryDomain/"
Assert-LastExitCode "正式服首页公网请求失败。"
if ($homeCode -ne "200") { Die "正式服首页公网验证失败：HTTP $homeCode。" }

$readyRaw = & curl.exe -fsS --noproxy '*' "https://$primaryDomain/backend/ready"
Assert-LastExitCode "正式服 /backend/ready 公网验证失败。"
$versionRaw = & curl.exe -fsS --noproxy '*' "https://$primaryDomain/backend/version"
Assert-LastExitCode "正式服 /backend/version 公网验证失败。"
$directReadyRaw = & curl.exe -fsS --noproxy '*' "https://direct.grand-umi.com/backend/ready"
Assert-LastExitCode "正式服低延迟直连 /backend/ready 验证失败。"
$endpointsRaw = & curl.exe -fsS --noproxy '*' "https://$primaryDomain/network-endpoints.json"
Assert-LastExitCode "正式服 WebSocket 端点清单读取失败。"
try {
  $ready = $readyRaw | ConvertFrom-Json
  $version = $versionRaw | ConvertFrom-Json
  $directReady = $directReadyRaw | ConvertFrom-Json
  $endpoints = $endpointsRaw | ConvertFrom-Json
} catch {
  Die "正式服公网状态返回了无效 JSON：$($_.Exception.Message)"
}
if ($ready.status -ne "ready" -or $ready.storage.healthy -ne $true) {
  Die "正式服主域后端未处于健康就绪状态。"
}
if ($directReady.status -ne "ready" -or $directReady.storage.healthy -ne $true) {
  Die "正式服低延迟直连后端未处于健康就绪状态。"
}
if ($version.commit -ne $localHead) {
  Die "正式服公网版本不一致：期望 $localHead，实际 $($version.commit)。"
}
$enabledEndpoints = @($endpoints.endpoints | Where-Object { $_.enabled } | ForEach-Object { $_.url })
if ($enabledEndpoints.Count -ne 2 -or
    $enabledEndpoints[0] -ne "wss://direct.grand-umi.com/ws" -or
    $enabledEndpoints[1] -ne "wss://$primaryDomain/ws") {
  Die "正式服 WebSocket 端点顺序不正确：$($enabledEndpoints -join ', ')。"
}

Write-Host "正式服发布并核验成功：$localHead" -ForegroundColor Green
Write-Host "首页 HTTP 200；主域与直连 ready；WebSocket 首选 wss://direct.grand-umi.com/ws。" -ForegroundColor Green
