param(
  [string]$DestRoot = "C:\Users\aa\Backups\1-2-Player",
  [int]$KeepBundles = 14,
  [int]$KeepReleases = 3
)
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$toolsDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $toolsDir
Set-Location -LiteralPath $root

$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$bundleDir = Join-Path $DestRoot "bundles"
$repoDir = Join-Path $DestRoot "repo"
$releaseDir = Join-Path $DestRoot "releases"
$docDir = Join-Path $DestRoot "docs"
foreach ($d in @($DestRoot, $bundleDir, $repoDir, $releaseDir, $docDir)) {
  New-Item -ItemType Directory -Path $d -Force | Out-Null
}

$prevEap = $ErrorActionPreference
Write-Host ("[1/6] 生成 git bundle -> {0}" -f $bundleDir)
$bundle = Join-Path $bundleDir ("repo-{0}.bundle" -f $stamp)
& git bundle create $bundle --all | Out-Null
if ($LASTEXITCODE -ne 0) { throw "git bundle 失败" }
$ErrorActionPreference = "Continue"
$verifyLog = & git bundle verify $bundle 2>&1
$verifyCode = $LASTEXITCODE
$ErrorActionPreference = $prevEap
if ($verifyCode -ne 0) { throw "git bundle 自检失败" }

Write-Host ("[2/6] 同步镜像裸仓库 -> {0}" -f $repoDir)
$bare = Join-Path $repoDir "1-2-Player.git"
if (-not (Test-Path -LiteralPath $bare)) {
  & git init --bare $bare | Out-Null
}
$prevEap = $ErrorActionPreference
$ErrorActionPreference = "Continue"
$pushLog = & git push --mirror $bare 2>&1
$pushCode = $LASTEXITCODE
$ErrorActionPreference = $prevEap
if ($pushCode -ne 0) { throw ("git push --mirror 失败: " + ($pushLog -join " / ")) }

Write-Host "[3/6] 复制文档"
$docFiles = @(
  "AGENTS.md", "CHANGELOG.md", "README.md",
  "docs\需求文档.md", "docs\夜间开发报告.md", "docs\状态快照.md",
  "docs\外部agent派活说明.md", "docs\备份与恢复.md",
  "docs\内测招募公告.md", "docs\反馈回复模板.md",
  "docs\manual\使用说明.pdf"
)
foreach ($f in $docFiles) {
  $src = Join-Path $root $f
  if (Test-Path -LiteralPath $src) {
    $dst = Join-Path $docDir (Split-Path -Leaf $f)
    Copy-Item -LiteralPath $src -Destination $dst -Force
  }
}

Write-Host ("[4/6] 复制最近 {0} 个发布包" -f $KeepReleases)
$rels = Get-ChildItem -LiteralPath (Join-Path $root "release") -Filter "1-2-Player-*-win64.7z" -File |
        Sort-Object LastWriteTime -Descending | Select-Object -First $KeepReleases
foreach ($r in $rels) {
  Copy-Item -LiteralPath $r.FullName -Destination (Join-Path $releaseDir $r.Name) -Force
  $shaFile = $r.FullName + ".sha256.txt"
  if (Test-Path -LiteralPath $shaFile) {
    Copy-Item -LiteralPath $shaFile -Destination (Join-Path $releaseDir (Split-Path -Leaf $shaFile)) -Force
  }
}
$keepNames = $rels | ForEach-Object { $_.Name }
Get-ChildItem -LiteralPath $releaseDir -File | Where-Object {
  $_.Name -like "1-2-Player-*-win64.7z" -and $keepNames -notcontains $_.Name
} | Remove-Item -Force

Write-Host ("[5/6] 清理旧 bundle（保留 {0} 份）" -f $KeepBundles)
Get-ChildItem -LiteralPath $bundleDir -Filter "repo-*.bundle" -File |
  Sort-Object LastWriteTime -Descending | Select-Object -Skip $KeepBundles |
  Remove-Item -Force

Write-Host "[6/6] 写备份清单"
$manifest = [ordered]@{
  createdAt = (Get-Date).ToString("s")
  version   = (Get-Content -LiteralPath (Join-Path $root "package.json") -Raw | ConvertFrom-Json).version
  commit    = (& git rev-parse --short HEAD)
  tag       = (& git describe --tags --abbrev=0 2>$null)
  destRoot  = $DestRoot
  files     = @()
}
$all = Get-ChildItem -LiteralPath $DestRoot -Recurse -File | Where-Object { $_.Name -ne "备份清单.json" }
foreach ($f in $all) {
  $manifest.files += [ordered]@{
    path   = $f.FullName.Substring($DestRoot.Length).TrimStart("\")
    bytes  = $f.Length
    sha256 = (Get-FileHash -LiteralPath $f.FullName -Algorithm SHA256).Hash
  }
}
$manifestPath = Join-Path $DestRoot "备份清单.json"
[System.IO.File]::WriteAllText($manifestPath, ($manifest | ConvertTo-Json -Depth 6), (New-Object System.Text.UTF8Encoding($false)))

$bundles = (Get-ChildItem -LiteralPath $bundleDir -File | Measure-Object -Property Length -Sum).Sum / 1MB
$rels2 = (Get-ChildItem -LiteralPath $releaseDir -File | Measure-Object -Property Length -Sum).Sum / 1MB
$total = (Get-ChildItem -LiteralPath $DestRoot -Recurse -File | Measure-Object -Property Length -Sum).Sum / 1MB
Write-Host ""
Write-Host ("完成：{0}" -f $DestRoot)
Write-Host ("  bundle {0:N1} MB | 发布包 {1:N1} MB | 合计 {2:N1} MB" -f $bundles, $rels2, $total)
Write-Host ("  最新 bundle: {0}" -f (Split-Path -Leaf $bundle))
Write-Host ("  镜像仓: {0}" -f $bare)
Write-Host ("  清单: {0}" -f $manifestPath)
