# 生成内测发布包：先打包目录，再用 7-Zip 压成 7z（体积约为目录的 1/3）。
# 用法：powershell -NoProfile -ExecutionPolicy Bypass -File .\pack-release.ps1
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location -LiteralPath $root

Write-Host "[1/4] 打包应用目录"
& (Join-Path $root "pack-1-2-Player.ps1")
if ($LASTEXITCODE -ge 8) { throw "pack-1-2-Player.ps1 失败（robocopy 退出码 $LASTEXITCODE）" }

$ver = (Get-Content -LiteralPath (Join-Path $root "package.json") -Raw | ConvertFrom-Json).version
$releaseDir = Join-Path $root "release"
New-Item -ItemType Directory -Path $releaseDir -Force | Out-Null
$archive = Join-Path $releaseDir ("1-2-Player-{0}-win64.7z" -f $ver)
if (Test-Path -LiteralPath $archive) { Remove-Item -LiteralPath $archive -Force }

$sevenZip = @(
  "$env:ProgramFiles\7-Zip\7z.exe",
  "${env:ProgramFiles(x86)}\7-Zip\7z.exe",
  "$env:LOCALAPPDATA\Programs\7-Zip\7z.exe"
) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $sevenZip) {
  $cmd = Get-Command 7z.exe -ErrorAction SilentlyContinue
  if ($cmd) { $sevenZip = $cmd.Source }
}
if (-not $sevenZip) { throw "找不到 7-Zip：请安装 7-Zip 或把 7z.exe 加入 PATH" }

Write-Host "[2/4] 压缩为 7z（LZMA2 最高压缩，需要几分钟）"
Push-Location -LiteralPath (Join-Path $root "dist")
try {
  & $sevenZip a -t7z -mx=9 -mmt=on -m0=lzma2 $archive "1-2-Player" | Out-Null
} finally {
  Pop-Location
}
if ($LASTEXITCODE -ne 0) { throw "7z 压缩失败" }

Write-Host "[3/4] 生成 SHA256 校验文件"
$hash = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash
$hashFile = $archive + ".sha256.txt"
[System.IO.File]::WriteAllText($hashFile, ($hash + "  " + (Split-Path -Leaf $archive) + [Environment]::NewLine), (New-Object System.Text.UTF8Encoding($false)))

Write-Host "[4/4] 完成"
$sizeMB = [math]::Round((Get-Item -LiteralPath $archive).Length / 1MB, 1)
$dirMB = [math]::Round((Get-ChildItem -LiteralPath (Join-Path $root "dist\1-2-Player") -Recurse -File | Measure-Object -Property Length -Sum).Sum / 1MB, 1)
Write-Host ("目录 {0} MB -> 发布包 {1} MB" -f $dirMB, $sizeMB)
Write-Host ("SHA256: {0}" -f $hash)
Write-Host ("文件: {0}" -f $archive)
