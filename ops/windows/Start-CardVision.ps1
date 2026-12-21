param([switch]$Dev, [switch]$NoBrowser, [switch]$Stop)

$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "GrandUmiTemp.ps1")
$scriptFile = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot "..\..\tools\card-vision.mjs")).Path
$health = "http://127.0.0.1:17863/health"

function Get-CardVisionStatus {
  try {
    $status = Invoke-RestMethod -Uri $health -TimeoutSec 2 -MaximumRedirection 0
    if ($status.service -eq "grandumi-card-vision") { return $status }
  } catch { return $null }
}
$status = Get-CardVisionStatus
if ($Stop) {
  if ($status) {
    $listener = Get-NetTCPConnection -State Listen -LocalAddress 127.0.0.1 -LocalPort 17863
    $service = Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)"
    if ($service.Name -ne "node.exe" -or !$service.CommandLine.Contains($scriptFile)) { throw "端口由其他程序占用。" }
    Stop-Process -Id $listener.OwningProcess
    Write-Host "卡图翻译服务已关闭。"
  }
  return
}
if (!$status) {
  $node = (Get-Command node.exe -ErrorAction Stop).Source
  $codex = Get-Command codex.exe -ErrorAction SilentlyContinue
  if ($codex) { $env:GRANDUMI_VISION_EXE = $codex.Source }
  else {
    $app = Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1
    if (!$app) { throw "未找到 Codex，请先安装并登录 Codex。" }
    $env:GRANDUMI_VISION_EXE = Join-Path $app.InstallLocation "app\resources\codex.exe"
  }
  $env:GRANDUMI_VISION_TEMP = Get-GrandUmiTempDirectory -Category "CardVision"
  $env:TEMP = $env:GRANDUMI_VISION_TEMP
  $env:TMP = $env:GRANDUMI_VISION_TEMP
  $arguments = @("--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", ('"' + $scriptFile + '"'))
  if ($Dev) { $arguments += "--dev" }
  $process = Start-Process -FilePath $node -ArgumentList $arguments -WorkingDirectory $env:GRANDUMI_VISION_TEMP -WindowStyle Hidden -PassThru
  for ($i = 0; $i -lt 12; $i++) {
    Start-Sleep -Milliseconds 250
    if ($process.HasExited) { break }
    $status = Get-CardVisionStatus
    if ($status) { break }
  }
  if (!$status) { throw "无法启动本机读图服务，请检查 Node.js 版本（推荐 24）及端口 17863。" }
}
if ($Dev -and !$status.dev) { throw "请先停止原有服务，再开启本地开发模式。" }
Write-Host "本机视觉翻译已就绪。请在卡图翻译页面使用「导入并翻译」。"
if (!$NoBrowser) { Start-Process "https://admin.grand-umi.com/#card-translator?vision=1" }
