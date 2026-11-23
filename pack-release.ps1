# 生成内测发布包：先打包目录，再用 7-Zip 压成 7z（体积约为目录的 1/3）。
# 用法：powershell -NoProfile -ExecutionPolicy Bypass -File .\pack-release.ps1
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

Write-Host "[1/3] 打包应用目录"
& (Join-Path $root "pack-1-2-Player.ps1")
# robocopy 用 0-7 表示成功，>=8 才是错误
if ($LASTEXITCODE -ge 8) { throw "pack-1-2-Player.ps1 失败（robocopy 退出码 $LASTEXITCODE）" }

$ver = (Get-Content -LiteralPath (Join-Path $root "package.json") -Raw | ConvertFrom-Json).version
$releaseDir = Join-Path $root "release"
New-Item -ItemType Directory -Path $releaseDir -Force | Out-Null
$archive = Join-Path $releaseDir ("1-2-Player-{0}-win64.7z" -f $ver)
if (Test-Path -LiteralPath $archive) { Remove-Item -LiteralPath $archive -Force }

$sevenZip = "C:\Program Files\7-Zip\7z.exe"
if (-not (Test-Path -LiteralPath $sevenZip)) { throw "找不到 7-Zip：$sevenZip" }

Write-Host "[2/3] 压缩为 7z（LZMA2 最高压缩，需要几分钟）"
Push-Location (Join-Path $root "dist")
try {
  & $sevenZip a -t7z -mx=9 -mmt=on -m0=lzma2 $archive "1-2-Player" | Out-Null
} finally {
  Pop-Location
}
if ($LASTEXITCODE -ne 0) { throw "7z 压缩失败" }

Write-Host "[3/3] 完成"
$sizeMB = [math]::Round((Get-Item -LiteralPath $archive).Length / 1MB, 1)
$dirMB = [math]::Round((Get-ChildItem -LiteralPath (Join-Path $root "dist\1-2-Player") -Recurse -File | Measure-Object -Property Length -Sum).Sum / 1MB, 1)
Write-Host ("目录 {0} MB -> 发布包 {1} MB：{2}" -f $dirMB, $sizeMB, $archive)
