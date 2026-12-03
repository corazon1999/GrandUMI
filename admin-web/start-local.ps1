param([ValidateRange(1,65535)][int]$Port = 4173, [switch]$Connected)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '../ops/windows/GrandUmiTemp.ps1')
$buildRoot = Get-GrandUmiTempDirectory -Category 'admin-web-v1'
$env:TEMP = $buildRoot
$env:TMP = $buildRoot
$env:GRANDUMI_ADMIN_PORT = "$Port"
if ($Connected) {
    $env:GRANDUMI_ADMIN_MODE = 'connected'
} else {
    $env:GRANDUMI_ADMIN_MODE = 'demo'
    $env:GRANDUMI_ADMIN_DEMO_DIR = Join-Path $buildRoot 'demo'
}
Push-Location $PSScriptRoot
try {
    dotnet build GrandUmi.Admin.csproj --artifacts-path "$buildRoot/build" --nologo -p:NuGetAudit=false
    if ($LASTEXITCODE -ne 0) { throw '管理站构建失败' }
    dotnet "$buildRoot/build/bin/GrandUmi.Admin/debug/GrandUmi.Admin.dll"
} finally { Pop-Location }
