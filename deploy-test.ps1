# 将当前 main 提交部署到 GrandUMI 测试服。
param(
  [switch]$All,
  [switch]$FrontendOnly,
  [string]$Server = "root@154.94.235.179"
)

$ErrorActionPreference = "Stop"
$repo = $PSScriptRoot
$script:proof = $null
Set-Location $repo
. (Join-Path $repo "ops\windows\GrandUmiTemp.ps1")

function Stop-WithError([string]$Message) {
  if ($script:proof -and (Test-Path -LiteralPath $script:proof)) {
    Remove-Item -LiteralPath $script:proof -Force -ErrorAction SilentlyContinue
  }
  Write-Host $Message -ForegroundColor Red
  exit 1
}
if ($FrontendOnly -and $All) { Stop-WithError "仅前端模式与全量部署不能同时使用。" }
if ($Server -ne "root@154.94.235.179") {
  Stop-WithError "安全检查失败：测试服部署只允许 root@154.94.235.179。"
}

$gitCommand = Get-Command git.exe -ErrorAction SilentlyContinue
if (-not $gitCommand) { Stop-WithError "未找到 git.exe。" }
$git = $gitCommand.Source
$ssh = (Get-Command ssh.exe -ErrorAction Stop).Source
$scp = (Get-Command scp.exe -ErrorAction Stop).Source

$branch = (& $git branch --show-current).Trim()
if ($branch -ne "main") { Stop-WithError "测试服发布必须从 main 分支执行，当前分支为 $branch。" }

$dirty = & $git status --porcelain
if ($dirty) {
  & $git status --short
  Stop-WithError "存在未提交改动。为避免夹带无关文件，请先完成或移走这些改动。"
}

& $git pull --ff-only origin main
if ($LASTEXITCODE -ne 0) { Stop-WithError "拉取 main 失败；必须先解决分支差异。" }
$target = (& $git rev-parse HEAD).Trim()
$short = $target.Substring(0, 12)
$deployTempDirectory = Get-GrandUmiTempDirectory -Category "Deploy"
$script:proof = Join-Path $deployTempDirectory "grandumi-test-$short.verify.json"
$proof = $script:proof
$remoteProof = "/tmp/grandumi-test-$short.verify.json"
if (Test-Path -LiteralPath $proof) { Remove-Item -LiteralPath $proof -Force }

# 验证必须先于推送和部署；证明同时绑定完整提交号、Git tree 与验证策略摘要。
& (Join-Path $repo "verify.ps1") -ExpectedCommit $target -ProofPath $proof
if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $proof)) {
  Stop-WithError "完整验证未通过或未生成证明，拒绝推送及部署测试服。"
}
$proofChecksum = (Get-FileHash -LiteralPath $proof -Algorithm SHA256).Hash.ToLowerInvariant()

& $git push origin main
if ($LASTEXITCODE -ne 0) { Stop-WithError "推送 main 失败，未部署测试服。" }

$serverHead = (& $ssh -o BatchMode=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=3 $Server "git -C /opt/grandumi-test rev-parse HEAD 2>/dev/null || true").Trim()
$hasServerHead = $serverHead -match '^[0-9a-f]{40}$'

if ($FrontendOnly -and -not $hasServerHead) { Stop-WithError "仅前端发布需要已安装基线的测试服。" }
$bundle = Join-Path $deployTempDirectory "grandumi-test-$short.bundle"
$remoteBundle = "/tmp/grandumi-test-$short.bundle"
try {
  if (Test-Path -LiteralPath $bundle) { Remove-Item -LiteralPath $bundle -Force }
  if ($hasServerHead) {
    & $git bundle create $bundle main "^$serverHead"
  }
  if (-not $hasServerHead -or $LASTEXITCODE -ne 0) {
    # 新服务器初次部署或远端提交不是当前 main 祖先时传输完整 main。
    & $git bundle create $bundle main
  }
  if ($LASTEXITCODE -ne 0) { Stop-WithError "创建测试服代码包失败。" }
  & $scp -o BatchMode=yes $bundle ($Server + ":" + $remoteBundle)
  if ($LASTEXITCODE -ne 0) { Stop-WithError "上传测试服代码包失败。" }
  if ($hasServerHead) {
    & $ssh -o BatchMode=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=3 $Server "git -C /opt/grandumi-test fetch '$remoteBundle' '+refs/heads/main:refs/remotes/origin/main' && rm -f '$remoteBundle'"
  } else {
    & $ssh -o BatchMode=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=3 $Server "mkdir -p /opt/grandumi-test && git -C /opt/grandumi-test init && git -C /opt/grandumi-test fetch '$remoteBundle' '+refs/heads/main:refs/remotes/origin/main' && git -C /opt/grandumi-test checkout --detach '$target' && rm -f '$remoteBundle'"
  }
  if ($LASTEXITCODE -ne 0) { Stop-WithError "测试服导入代码包失败。" }
  & $scp -o BatchMode=yes $proof ($Server + ":" + $remoteProof)
  if ($LASTEXITCODE -ne 0) { Stop-WithError "上传测试服验证证明失败。" }
} finally {
  if (Test-Path -LiteralPath $bundle) { Remove-Item -LiteralPath $bundle -Force }
}

$forceArg = if ($FrontendOnly) { "ui" } elseif ($All -or -not $hasServerHead) { "all" } else { "" }
# 直接执行目标提交中的脚本，避免部署脚本自身更新时仍运行远端旧版本。
if ($FrontendOnly) {
  & $ssh -o BatchMode=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=3 $Server "/usr/local/sbin/grandumi-ui-test-verified '$target' '$remoteProof' '$proofChecksum'"
} else {
  & $ssh -o BatchMode=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=3 $Server "git -C /opt/grandumi-test show '$target`:ops/server/deploy-test.sh' | bash -s -- '$target' '$forceArg' '$remoteProof' '$proofChecksum'"
}
if ($LASTEXITCODE -ne 0) { Stop-WithError "测试服部署失败，请检查服务器日志。" }

$code = & curl.exe -s --noproxy '*' -o NUL -w "%{http_code}" -L "https://test.grand-umi.com/"
if ($code -ne "200") { Stop-WithError "测试服外网验证失败，HTTP $code。" }
if (Test-Path -LiteralPath $proof) { Remove-Item -LiteralPath $proof -Force }
Write-Host "测试服部署成功：$target" -ForegroundColor Green
